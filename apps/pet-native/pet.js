import * as THREE from 'three';
import { PRESETS, presetDog, readDogJSON, buildDog, disposeDog } from '@entropydrop/voxel-pet/dog';
import { readCatJSON, buildCat, disposeCat } from '@entropydrop/voxel-pet/cat';
import { lights, repaint, createDogPhysicsRig, createDogProximitySensor, createCatPlayer } from '@entropydrop/voxel-pet/desktop';
import { fitDesktop, projectPet } from './projection.js';

// Fixed studio isometric camera so 3-plane Blockbench lighting stays crisp in every facing direction.
const CAM_AZIMUTH = -0.785;
const CAM_ELEVATION = 0.21;
const CAM_DISTANCE = 12;

// Shortest arc between YAW_RIGHT (+0.26) and YAW_LEFT (-1.83) passes through YAW_FRONT (-0.785)
// so the dog always turns its face toward you!
const YAW_RIGHT = 0.26;
const YAW_THREE_QUARTER = -0.22;
const YAW_FRONT = -0.785;
const YAW_LEFT = -1.83;

const desktop = window.webkit?.messageHandlers?.voxelpup ?? window.voxelPetDesktop;
const IS_NATIVE_APP = Boolean(desktop);
const QUERY = new URLSearchParams(window.location.search);

const petStage = document.getElementById('pet-stage');
const canvas = document.getElementById('pet-canvas');
const fxLayer = document.getElementById('fx-layer');
const sandboxBar = document.getElementById('sandbox-bar');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  premultipliedAlpha: true,
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();

lights(scene,true,1024);

function createGroundShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  g.addColorStop(0, 'rgba(8, 22, 24, 0.56)');
  g.addColorStop(0.46, 'rgba(8, 22, 24, 0.28)');
  g.addColorStop(0.78, 'rgba(8, 22, 24, 0.07)');
  g.addColorStop(1, 'rgba(8, 22, 24, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.78 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.01;
  return mesh;
}

function createBoneProp() {
  const group = new THREE.Group();
  const matMain = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 1, metalness: 0 });
  const matTip = new THREE.MeshStandardMaterial({ color: 0xe7decb, roughness: 1, metalness: 0 });
  const unit = 1 / 6;

  const shaft = new THREE.Mesh(new THREE.BoxGeometry(3.2 * unit, 0.9 * unit, 0.9 * unit), matMain);
  shaft.castShadow = true;
  group.add(shaft);

  const knobGeo = new THREE.BoxGeometry(1.0 * unit, 1.0 * unit, 1.0 * unit);
  for (const sx of [-1.7, 1.7]) {
    for (const sz of [-0.45, 0.45]) {
      const knob = new THREE.Mesh(knobGeo, matTip);
      knob.position.set(sx * unit, 0, sz * unit);
      knob.castShadow = true;
      group.add(knob);
    }
  }
  group.position.set(0, 0.14, 1.72);
  group.rotation.y = 0.22;
  group.visible = false;
  return group;
}

const groundShadow = createGroundShadow();
scene.add(groundShadow);

const petRoot = new THREE.Group();
scene.add(petRoot);

const boneProp = createBoneProp();
petRoot.add(boneProp);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
const proximity = createDogProximitySensor();

let currentDog = presetDog('corgi');
let catPlayer = null;
if (QUERY.has('preset') && Object.hasOwn(PRESETS, QUERY.get('preset'))) {
  currentDog = presetDog(QUERY.get('preset'));
}

let model = null;
let bodyRig = null;
let physicsRig = null;
let currentAnim = QUERY.get('anim') || 'idle';
let currentFacingDir = QUERY.get('anim') ? 'front' : 'right';
let currentYaw = QUERY.get('anim') ? YAW_FRONT : YAW_RIGHT;
let targetYaw = currentYaw;
let yawVel = 0;
let treatTimer = 0;
let treatVisible = false;
let zzzAccum = 0;
let baseShadowScale = [2.2, 2.2];
let restHeight = 3;
let boneScale = 1;
let lastProjection = '';
let nextProjection = 0;
let dogCenterY = 0.85;
let renderW = 0;
let renderH = 0;
let lastTime = 0;

const cursorState = {
  ndcX: 0,
  ndcY: 0,
  inside: false,
  allowProximity: false,
};

const hostPhysics = {
  active: false,
  vxPx: 0,
  vyPx: 0,
  axPx: 0,
  ayPx: 0,
  isGrabbed: false,
  isAirborne: false,
};

function pixelsToIsotropicVoxels(px) {
  const h = canvas.clientHeight || 220;
  const worldPerPx = (camera.top - camera.bottom) / Math.max(60, h);
  const voxPerWorld = 1 / (model?.scale.y || (1 / 6));
  return px * worldPerPx * voxPerWorld;
}

function updateCamera(reset = false) {
  const w = canvas.clientWidth || petStage.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || petStage.clientHeight || window.innerHeight;
  if (!w || !h) return;
  // Keep the previous frame's pan for cursor hit tests until the next render.
  if (!reset && w === renderW && h === renderH) return;
  if (w !== renderW || h !== renderH) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderW = w;
    renderH = h;
  }
  const horiz = Math.cos(CAM_ELEVATION) * CAM_DISTANCE;
  const center = new THREE.Vector3(0, dogCenterY + 0.16, 0);
  camera.position.set(
    center.x + Math.sin(CAM_AZIMUTH) * horiz,
    center.y + Math.sin(CAM_ELEVATION) * CAM_DISTANCE,
    center.z + Math.cos(CAM_AZIMUTH) * horiz,
  );
  camera.lookAt(center);
  if (model) fitDesktop(camera, model, boneProp, w / h, restHeight);
  nextProjection = 0;
}

// Both hosts send the same per-species save format. Only the dog has a dynamic rig.
const felineMotion = { beg: 'listen', shake: 'bat', belly: 'roll', pant: 'yawn', eat: 'groom',
  grab: 'stretch', sniff: 'listen', nuzzle: 'knead', jump: 'happy', fetch: 'run' };
function setPet(species, config) {
  const cat = species === 'cat';
  const next = (cat ? readCatJSON : readDogJSON)(JSON.stringify(config));
  if (!next) return;
  const build = cat ? buildCat : buildDog;
  if (cat === Boolean(catPlayer) && repaint(model, next, build)) return;
  const prevSnap = physicsRig?.exportState();
  if (model) {
    petRoot.remove(model);
    catPlayer?.dispose();
    (catPlayer ? disposeCat : disposeDog)(model);
  }
  model = build(next);
  lastProjection = '';
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x, 0, -center.z);
  dogCenterY = size.y * 0.52;
  restHeight = Math.max(Math.hypot(size.x, size.z) * 1.04, size.y / 0.72);
  boneScale = model.scale.y * 6;
  baseShadowScale = [Math.max(size.x, size.z) * 1.05, Math.max(size.x, size.z) * 0.92];
  groundShadow.scale.set(baseShadowScale[0], baseShadowScale[1], 1);
  boneProp.position.set(0, 0.09 * boneScale, size.z * 0.5 + model.scale.y * 0.65);

  petRoot.add(model);
  bodyRig = model.getObjectByName('BodyRig');
  catPlayer = cat ? createCatPlayer(model) : null;
  physicsRig = cat ? null : createDogPhysicsRig(model);
  setAnimation(currentAnim);
  if (physicsRig && prevSnap) physicsRig.importState({ ...prevSnap, targetState: currentAnim });

  updateCamera(true);
}

function setAnimation(name, options) {
  currentAnim = name;
  if (name !== 'sleep') zzzAccum = 0;
  physicsRig?.setInteraction({ facing: currentFacingDir });
  physicsRig?.setState(name, options);
  catPlayer?.play(felineMotion[name] ?? name);
}

function setFacing(dir) {
  currentFacingDir = dir;
  if (dir === 'left') targetYaw = YAW_LEFT;
  else if (dir === 'front') targetYaw = YAW_FRONT;
  else if (dir === 'three-quarter') targetYaw = YAW_THREE_QUARTER;
  else targetYaw = YAW_RIGHT;
  physicsRig?.setInteraction({ facing: dir === 'left' ? 'left' : 'right' });
}

function setLookTarget(nx, ny) {
  physicsRig?.setLookTarget(nx, ny);
}

function setCursorNDC(ndcX, ndcY, inside, allowProximity = true) {
  cursorState.ndcX = ndcX;
  cursorState.ndcY = ndcY;
  cursorState.inside = Boolean(inside);
  cursorState.allowProximity = Boolean(allowProximity);
}

function showTreat(visible) {
  treatVisible = Boolean(visible);
  boneProp.visible = treatVisible;
  treatTimer = 0;
}

function notifyLanding(impactSpeedPx = 220) {
  const impactVox = Math.max(12, pixelsToIsotropicVoxels(Math.abs(impactSpeedPx)));
  physicsRig?.notifyLanding(impactVox);
}

let hopTime = 0;
function bounce() {
  if (catPlayer) {
    catPlayer.play('happy', { immediate: true });
    hopTime = .8;
  }
  physicsRig?.triggerHappyPet();
}

function setPhysicsState(vxPx, vyPx, axPx, ayPx, isGrabbed, isAirborne) {
  hostPhysics.active = true;
  hostPhysics.vxPx = vxPx;
  hostPhysics.vyPx = vyPx;
  hostPhysics.axPx = axPx;
  hostPhysics.ayPx = ayPx;
  hostPhysics.isGrabbed = Boolean(isGrabbed);
  hostPhysics.isAirborne = Boolean(isAirborne);
}

function spawnReaction(text = '♥', kind = 'heart') {
  const count = kind === 'heart' ? 3 : 1;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = kind === 'note' ? 'pet-particle note' : (kind === 'zzz' ? 'pet-particle zzz' : 'pet-particle');
    el.textContent = text;
    const dx = kind === 'heart' ? (i - 1) * 20 + (Math.random() * 10 - 5) : 0;
    el.style.setProperty('--dx', `${dx}px`);
    el.style.animationDelay = `${i * 90}ms`;
    fxLayer.append(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }
}

function announceProximityTrigger(action) {
  if (action === 'shake') spawnReaction('握手~ 🐾', 'note');
  else if (action === 'beg') spawnReaction('求抱抱~ ♥', 'note');
  else if (action === 'belly') spawnReaction('摸摸肚皮~ ♥', 'note');
  else if (action === 'roll') spawnReaction('开心打滚 ♪', 'note');
}

// ============================================================================
// Standalone Browser Interactive Physics Sandbox (when opened directly in web)
// ============================================================================
const sandbox = {
  enabled: !IS_NATIVE_APP && QUERY.get('embed') !== '1',
  fixedDemo: QUERY.has('anim'),
  mode: 'auto',
  size: 240,
  x: 160,
  y: 200,
  vx: 0,
  vy: 0,
  targetVx: 0,
  isGrabbed: false,
  isAirborne: false,
  proximityHold: false,
  stateTimer: 2.2,
  reactionTimer: 0,
  feedTimer: 0,
  rollTimer: 0,
  hasPointer: false,
  pointerX: 0,
  pointerY: 0,
  grabOffsetX: 0,
  grabOffsetY: 0,
  dragStartX: 0,
  dragStartY: 0,
  pointerDown: false,
  lastX: 160,
  lastY: 200,
  smoothDragVx: 0,
  smoothDragVy: 0,
  prevDragVx: 0,
  prevDragVy: 0,
};

function sandboxFloorY() {
  const footInset = sandbox.size * 0.16;
  return Math.max(40, window.innerHeight - 18 - sandbox.size + footInset);
}

function initStandaloneSandbox() {
  if (!sandbox.enabled) return;
  document.documentElement.classList.add('standalone-preview');

  if (sandbox.fixedDemo) {
    sandbox.x = Math.round((window.innerWidth - sandbox.size) * 0.5);
    sandbox.y = Math.round((window.innerHeight - sandbox.size) * 0.5);
    petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;
  } else {
    sandboxBar.hidden = false;
    sandbox.x = Math.round(Math.max(40, (window.innerWidth - sandbox.size) * 0.38));
    sandbox.y = sandboxFloorY();
    sandbox.lastX = sandbox.x;
    sandbox.lastY = sandbox.y;
    petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;
    pickNextSandboxAutoState();
  }

  const modeButtons = [...sandboxBar.querySelectorAll('button[data-pet-action]')];
  function syncModeButtons(activeAction) {
    for (const btn of modeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.petAction === activeAction));
    }
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      const action = btn.dataset.petAction;
      sandbox.fixedDemo = false;
      sandbox.proximityHold = false;
      proximity.reset();
      if (action === 'feed') {
        sandbox.feedTimer = 2.8;
        sandbox.rollTimer = 0;
        sandbox.targetVx = 0;
        setFacing('right');
        setAnimation('eat');
        showTreat(true);
        spawnReaction('🍖', 'note');
        return;
      }
      if (action === 'roll') {
        showTreat(false);
        sandbox.feedTimer = 0;
        sandbox.rollTimer = 1.38;
        sandbox.targetVx = 0;
        setFacing('three-quarter');
        setAnimation('roll');
        spawnReaction('开心打滚 ♪', 'note');
        return;
      }
      showTreat(false);
      sandbox.feedTimer = 0;
      sandbox.rollTimer = 0;
      sandbox.mode = action;
      syncModeButtons(action);
      if (action === 'auto') {
        pickNextSandboxAutoState();
      } else if (action === 'follow') {
        setAnimation('idle');
      } else if (action === 'beg') {
        sandbox.targetVx = 0;
        setFacing('three-quarter');
        setAnimation('beg');
        spawnReaction('求抱抱~ ♥', 'note');
      } else if (action === 'shake') {
        sandbox.targetVx = 0;
        setFacing('front');
        setAnimation('shake', { shakeSide: 1 });
        spawnReaction('握手~ 🐾', 'note');
      } else if (action === 'belly') {
        sandbox.targetVx = 0;
        setFacing('three-quarter');
        setAnimation('belly');
        spawnReaction('摸摸肚皮~ ♥', 'note');
      } else if (action === 'pant') {
        sandbox.targetVx = 0;
        setFacing('front');
        setAnimation('pant');
        spawnReaction('哈气~ ♥', 'note');
      } else if (action === 'sleep') {
        sandbox.targetVx = 0;
        setFacing('right');
        setAnimation('sleep');
      }
    });
  }

  window.addEventListener('pointermove', (e) => {
    sandbox.hasPointer = true;
    sandbox.pointerX = e.clientX;
    sandbox.pointerY = e.clientY;
    const cx = sandbox.x + sandbox.size * 0.5;
    const cy = sandbox.y + sandbox.size * 0.5;
    const dx = e.clientX - cx;
    const dy = cy - e.clientY;
    if (Math.hypot(dx, dy) < 560) {
      setLookTarget(dx / 240, dy / 220);
    } else {
      setLookTarget(0, 0);
    }

    if (sandbox.pointerDown) {
      const moved = Math.hypot(e.clientX - sandbox.dragStartX, e.clientY - sandbox.dragStartY);
      if (!sandbox.isGrabbed && moved > 5) {
        const wasBegging = currentAnim === 'beg';
        sandbox.isGrabbed = true;
        sandbox.isAirborne = true;
        sandbox.proximityHold = false;
        proximity.reset();
        sandbox.feedTimer = 0;
        showTreat(false);
        sandbox.lastX = sandbox.x;
        sandbox.lastY = sandbox.y;
        sandbox.smoothDragVx = 0;
        sandbox.smoothDragVy = 0;
        sandbox.prevDragVx = 0;
        sandbox.prevDragVy = 0;
        petStage.classList.add('is-grabbed');
        setFacing('front');
        setAnimation('grab');
        if (wasBegging) {
          spawnReaction('♥', 'heart');
          spawnReaction('抱到啦~ ♥', 'note');
        }
      }
      if (sandbox.isGrabbed) {
        sandbox.x = THREE.MathUtils.clamp(e.clientX - sandbox.grabOffsetX, -40, window.innerWidth - sandbox.size + 40);
        sandbox.y = THREE.MathUtils.clamp(e.clientY - sandbox.grabOffsetY, -40, sandboxFloorY() + 12);
      }
    }
  });

  petStage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    petStage.setPointerCapture(e.pointerId);
    sandbox.pointerDown = true;
    sandbox.dragStartX = e.clientX;
    sandbox.dragStartY = e.clientY;
    sandbox.grabOffsetX = e.clientX - sandbox.x;
    sandbox.grabOffsetY = e.clientY - sandbox.y;
  });

  function finishPointer(e) {
    if (!sandbox.pointerDown) return;
    sandbox.pointerDown = false;
    petStage.classList.remove('is-grabbed');

    if (sandbox.isGrabbed) {
      sandbox.isGrabbed = false;
      const floor = sandboxFloorY();
      sandbox.vx = THREE.MathUtils.clamp(sandbox.smoothDragVx * 0.42, -360, 360);
      sandbox.vy = THREE.MathUtils.clamp(-sandbox.smoothDragVy * 0.36, -420, 360);
      if (sandbox.y < floor - 6 || sandbox.vy > 40) {
        sandbox.isAirborne = true;
        setAnimation('idle');
      } else {
        sandbox.y = floor;
        sandbox.isAirborne = false;
        notifyLanding(180);
        spawnReaction('♥');
        resumeSandboxMode();
      }
    } else if (e && e.type === 'pointerup') {
      sandbox.proximityHold = false;
      proximity.reset();
      sandbox.reactionTimer = 1.9;
      sandbox.targetVx = 0;
      setFacing('front');
      setAnimation('happy');
      bounce();
      spawnReaction('♥');
    }
  }

  petStage.addEventListener('pointerup', finishPointer);
  petStage.addEventListener('pointercancel', finishPointer);
  document.addEventListener('mouseleave', () => {
    sandbox.hasPointer = false;
    setCursorNDC(0, 0, false, false);
  });
}

function resumeSandboxMode() {
  if (sandbox.fixedDemo) return;
  if (['pant', 'sleep', 'shake', 'beg', 'belly', 'roll'].includes(sandbox.mode)) {
    if (sandbox.mode === 'belly' || sandbox.mode === 'roll' || sandbox.mode === 'beg') setFacing('three-quarter');
    else if (sandbox.mode !== 'sleep') setFacing('front');
    setAnimation(sandbox.mode);
  } else {
    sandbox.stateTimer = 1.5;
    setAnimation('idle');
  }
}

function pickNextSandboxAutoState() {
  const minX = 12;
  const maxX = Math.max(40, window.innerWidth - sandbox.size - 12);
  const chooseRight = sandbox.x < minX + 110 ? true : (sandbox.x > maxX - 110 ? false : Math.random() > 0.5);
  const r = Math.random();

  // Never randomly trigger 'pant' at rest — dogs only pant naturally via staminaHeat after running!
  if (maxX - minX > 90 && r < 0.40) {
    const spd = 62 + Math.random() * 24;
    sandbox.targetVx = chooseRight ? spd : -spd;
    setFacing(chooseRight ? 'right' : 'left');
    setAnimation('walk');
    sandbox.stateTimer = 3.4 + Math.random() * 3.0;
  } else if (r < 0.60) {
    sandbox.targetVx = 0;
    setFacing(Math.random() > 0.4 ? 'front' : (chooseRight ? 'right' : 'left'));
    setAnimation('idle');
    sandbox.stateTimer = 2.8 + Math.random() * 2.4;
  } else if (r < 0.75) {
    sandbox.targetVx = 0;
    setFacing('front');
    setAnimation('sit');
    sandbox.stateTimer = 3.6 + Math.random() * 2.8;
  } else if (r < 0.82) {
    // Occasional spontaneous clingy "求抱抱" in auto mode!
    sandbox.targetVx = 0;
    setFacing('three-quarter');
    setAnimation('beg');
    spawnReaction('求抱抱~ ♥', 'note');
    sandbox.stateTimer = 2.6 + Math.random() * 1.2;
  } else if (maxX - minX > 90 && r < 0.94) {
    const spd = 152 + Math.random() * 34;
    sandbox.targetVx = chooseRight ? spd : -spd;
    setFacing(chooseRight ? 'right' : 'left');
    setAnimation('run');
    sandbox.stateTimer = 2.6 + Math.random() * 1.8;
  } else {
    sandbox.targetVx = 0;
    setFacing(chooseRight ? 'right' : 'left');
    setAnimation('sleep');
    sandbox.stateTimer = 5.5 + Math.random() * 3.5;
  }
}

function stepStandaloneSandbox(dt) {
  if (!sandbox.enabled || dt <= 0) return;

  if (sandbox.fixedDemo && !sandbox.isGrabbed && !sandbox.isAirborne) {
    sandbox.x = Math.round((window.innerWidth - sandbox.size) * 0.5);
    sandbox.y = Math.round((window.innerHeight - sandbox.size) * 0.5);
    petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;
    return;
  }

  const floor = sandboxFloorY();
  const minX = 8;
  const maxX = Math.max(24, window.innerWidth - sandbox.size - 8);

  if (sandbox.isGrabbed) {
    const instVx = (sandbox.x - sandbox.lastX) / Math.max(dt, 0.004);
    const instVyDown = (sandbox.y - sandbox.lastY) / Math.max(dt, 0.004);
    sandbox.lastX = sandbox.x;
    sandbox.lastY = sandbox.y;

    const alpha = Math.min(1, dt * 26);
    sandbox.smoothDragVx += (instVx - sandbox.smoothDragVx) * alpha;
    sandbox.smoothDragVy += (instVyDown - sandbox.smoothDragVy) * alpha;

    const axPx = (sandbox.smoothDragVx - sandbox.prevDragVx) / Math.max(dt, 0.004);
    const ayUpPx = -(sandbox.smoothDragVy - sandbox.prevDragVy) / Math.max(dt, 0.004);
    sandbox.prevDragVx = sandbox.smoothDragVx;
    sandbox.prevDragVy = sandbox.smoothDragVy;

    setPhysicsState(sandbox.smoothDragVx, -sandbox.smoothDragVy, axPx, ayUpPx, true, true);
    petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;
    return;
  }

  if (sandbox.isAirborne) {
    sandbox.vy -= 1480 * dt;
    sandbox.vx *= Math.pow(0.45, dt);
    sandbox.x = THREE.MathUtils.clamp(sandbox.x + sandbox.vx * dt, minX, maxX);
    sandbox.y -= sandbox.vy * dt;

    if (sandbox.y >= floor && sandbox.vy <= 0) {
      const impact = Math.abs(sandbox.vy);
      sandbox.y = floor;
      sandbox.vy = 0;
      sandbox.isAirborne = false;
      notifyLanding(impact);
      setPhysicsState(sandbox.vx, 0, 0, 0, false, false);
      spawnReaction('♥');
      resumeSandboxMode();
    } else {
      setPhysicsState(sandbox.vx, sandbox.vy, 0, -1480, false, true);
    }
    petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;
    return;
  }

  sandbox.y = floor;

  if (sandbox.proximityHold) {
    // Pause walking smoothly while shaking hands, rolling over, or getting belly rubs!
    sandbox.targetVx = 0;
  } else if (sandbox.rollTimer > 0) {
    sandbox.rollTimer -= dt;
    sandbox.targetVx = 0;
    if (sandbox.rollTimer <= 0) {
      resumeSandboxMode();
    }
  } else if (sandbox.feedTimer > 0) {
    sandbox.feedTimer -= dt;
    sandbox.targetVx = 0;
    if (sandbox.feedTimer <= 0) {
      showTreat(false);
      sandbox.reactionTimer = 1.4;
      setFacing('front');
      setAnimation('idle');
      spawnReaction('好香! ♥', 'note');
    }
  } else if (sandbox.reactionTimer > 0) {
    sandbox.reactionTimer -= dt;
    sandbox.targetVx = 0;
    if (sandbox.reactionTimer <= 0) {
      resumeSandboxMode();
    }
  } else if (sandbox.mode === 'auto') {
    sandbox.stateTimer -= dt;
    if (sandbox.stateTimer <= 0) {
      pickNextSandboxAutoState();
    }
  } else if (sandbox.mode === 'follow') {
    const cx = sandbox.x + sandbox.size * 0.5;
    const dx = sandbox.pointerX - cx;
    const dist = Math.abs(dx);
    if (dist < 78) {
      sandbox.targetVx = 0;
      if (Math.abs(sandbox.vx) < 8) {
        setFacing('front');
        setAnimation('sit');
      }
    } else {
      const dir = dx >= 0 ? 1 : -1;
      setFacing(dir > 0 ? 'right' : 'left');
      if (dist > 240) {
        sandbox.targetVx = dir * 168;
        setAnimation('run');
      } else {
        sandbox.targetVx = dir * THREE.MathUtils.lerp(42, 88, (dist - 78) / 162);
        setAnimation('walk');
      }
    }
  }

  const maxAccel = Math.abs(sandbox.targetVx) > Math.abs(sandbox.vx) ? 250 : 350;
  const dv = THREE.MathUtils.clamp(sandbox.targetVx - sandbox.vx, -maxAccel * dt, maxAccel * dt);
  sandbox.vx += dv;
  const axPx = dv / Math.max(dt, 0.004);

  if (Math.abs(sandbox.vx) > 0.2) {
    sandbox.x += sandbox.vx * dt;
    if (sandbox.x <= minX) {
      sandbox.x = minX;
      if (sandbox.mode === 'auto' && sandbox.targetVx < 0) {
        sandbox.targetVx = Math.abs(sandbox.targetVx);
        setFacing('right');
      } else {
        sandbox.vx = 0;
      }
    } else if (sandbox.x >= maxX) {
      sandbox.x = maxX;
      if (sandbox.mode === 'auto' && sandbox.targetVx > 0) {
        sandbox.targetVx = -Math.abs(sandbox.targetVx);
        setFacing('left');
      } else {
        sandbox.vx = 0;
      }
    }
  }

  setPhysicsState(sandbox.vx, 0, axPx, 0, false, false);
  petStage.style.transform = `translate3d(${sandbox.x}px, ${sandbox.y}px, 0)`;

  // Update NDC cursor continuously at 60Hz even when the pointer is held completely still on the dog!
  if (sandbox.hasPointer) {
    const ndcX = ((sandbox.pointerX - sandbox.x) / sandbox.size) * 2 - 1;
    const ndcY = -(((sandbox.pointerY - sandbox.y) / sandbox.size) * 2 - 1);
    const nearStage = Math.abs(ndcX) <= 1.28 && Math.abs(ndcY) <= 1.28;
    const allowProx = !sandbox.fixedDemo
      && !sandbox.pointerDown
      && !sandbox.isGrabbed
      && !sandbox.isAirborne
      && sandbox.feedTimer <= 0
      && sandbox.rollTimer <= 0
      && sandbox.reactionTimer <= 0
      && (sandbox.mode === 'auto' || sandbox.mode === 'follow')
      && currentAnim !== 'sleep';
    setCursorNDC(ndcX, ndcY, nearStage, allowProx);
  }
}

function tick(now) {
  requestAnimationFrame(tick);
  if (!model) return;
  const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : (1 / 60);
  lastTime = now;

  stepStandaloneSandbox(dt);
  updateCamera();

  // Smooth 2nd-order damped yaw turning through front
  const yawForce = 110 * (targetYaw - currentYaw) - 18.5 * yawVel;
  yawVel += yawForce * dt;
  currentYaw += yawVel * dt;
  petRoot.rotation.y = currentYaw;

  if (treatVisible) {
    treatTimer += dt;
    const shrink = THREE.MathUtils.clamp(1 - Math.max(0, treatTimer - 1.5) * 0.85, 0.25, 1);
    const wiggle = Math.sin(treatTimer * 24) * 0.08;
    boneProp.scale.setScalar(shrink * boneScale);
    boneProp.rotation.y = 0.22 + wiggle;
  }

  // Evaluate 3D anatomical proximity sensor (front paws -> handshake, belly -> belly-up/roll, nose -> sniff, crown -> nuzzle)
  const proxEnabled = cursorState.allowProximity && !hostPhysics.isGrabbed && !hostPhysics.isAirborne;
  const sense = proximity.update({
    model,
    camera,
    ndcX: cursorState.ndcX,
    ndcY: cursorState.ndcY,
    inside: cursorState.inside,
    enabled: proxEnabled,
    dt,
    onTrigger(action, side) {
      if (sandbox.enabled) {
        sandbox.proximityHold = true;
        sandbox.targetVx = 0;
      }
      if (action === 'shake') setFacing('front');
      else if (action === 'beg' || action === 'belly' || action === 'roll') {
        if (currentFacingDir === 'front') setFacing('three-quarter');
      }
      setAnimation(action, { shakeSide: side });
      announceProximityTrigger(action);
      desktop?.postMessage({
        type: 'proximityAction',
        active: true,
        action,
      });
    },
    onRelease() {
      if (sandbox.enabled) {
        sandbox.proximityHold = false;
        resumeSandboxMode();
      }
      desktop?.postMessage({
        type: 'proximityAction',
        active: false,
        action: '',
      });
    },
    onRubHeart() {
      spawnReaction('♥', 'heart');
      desktop?.postMessage({ type: 'rubAffinity' });
    },
  });

  physicsRig?.setInteraction({
    shakePawSide: sense.activeSide,
    rub: sense.rub,
    sniff: sense.sniff,
    nuzzle: sense.nuzzle,
    facing: currentFacingDir,
  });

  if (catPlayer) {
    if (hopTime > 0 && (hopTime -= dt) <= 0) setAnimation(currentAnim);
    catPlayer.update(dt);
  } else if (hostPhysics.active) {
    const isoVox = pixelsToIsotropicVoxels(1);
    const sinY = Math.sin(currentYaw);
    const cosY = Math.cos(currentYaw);
    const horizProj = Math.max(0.55, Math.abs(0.70710678 * (sinY + cosY)));
    const vxVox = (Math.abs(hostPhysics.vxPx) * isoVox) / horizProj;
    const vyVox = hostPhysics.vyPx * isoVox;
    const axScreenVox = hostPhysics.axPx * isoVox;
    const ayVox = hostPhysics.ayPx * isoVox;

    const axLocalX = axScreenVox * (0.70710678 * (cosY - sinY));
    const axLocalZ = axScreenVox * (0.70710678 * (sinY + cosY));

    physicsRig.setKinematics({
      externalSpeedDriven: true,
      vxVox,
      vyVox,
      axLocalX,
      axLocalZ,
      ayVox,
      yawRate: yawVel,
      isGrabbed: hostPhysics.isGrabbed,
      isAirborne: hostPhysics.isAirborne,
    });
  } else {
    physicsRig.setKinematics({ yawRate: yawVel });
  }

  physicsRig?.update(dt);

  if (currentAnim === 'sleep' && !hostPhysics.isGrabbed) {
    zzzAccum += dt;
    if (zzzAccum >= 1.25) {
      zzzAccum = 0;
      spawnReaction(Math.random() > 0.45 ? 'Z' : 'z', 'zzz');
    }
  }

  const restY = model.userData.rigMeta?.bodyRestY ?? 0;
  const lift = bodyRig ? Math.max(0, bodyRig.position.y - restY) : 0;
  const airFade = hostPhysics.isGrabbed || hostPhysics.isAirborne ? 0.26 : 1.0;
  const k = THREE.MathUtils.clamp(1 - lift * 0.14, 0.50, 1) * (hostPhysics.isGrabbed ? 0.72 : 1);
  groundShadow.scale.set(baseShadowScale[0] * k, baseShadowScale[1] * k, 1);
  groundShadow.material.opacity = 0.78 * k * airFade;

  if (renderW && renderH) fitDesktop(camera, model, boneProp, renderW / renderH, restHeight);
  if (IS_NATIVE_APP && now >= nextProjection) {
    nextProjection = now + (currentAnim === 'none' && Math.abs(currentYaw - targetYaw) < 0.001 ? 180 : 40);
    const projection = projectPet(camera, model);
    const key = projection.mask + JSON.stringify(projection.contacts);
    if (lastProjection !== key) {
      desktop.postMessage(projection);
      lastProjection = key;
    }
  }
  renderer.render(scene, camera);
}

window.__voxelPupPet = {
  setPet,
  setPreset(id) {
    if (Object.hasOwn(PRESETS, id)) setPet('dog', presetDog(id));
  },
  setAnimation,
  setFacing,
  setLookTarget,
  setCursorNDC,
  showTreat,
  bounce,
  setPhysicsState,
  notifyLanding,
  react(text, kind) {
    const resolved = kind === true ? 'note' : (kind || 'heart');
    spawnReaction(text, resolved);
  },
};

window.voxelPetDesktop?.subscribe(({ type, species, json, motion, direction }) => {
  if (type === 'pet') setPet(species, JSON.parse(json));
  if (type === 'motion') setAnimation(motion);
  if (type === 'face') setFacing(direction);
  if (type === 'tap') { bounce(); spawnReaction(); }
});
window.addEventListener('resize', updateCamera);
setPet('dog', currentDog);
initStandaloneSandbox();
requestAnimationFrame(tick);

desktop?.postMessage({ type: 'petReady' });

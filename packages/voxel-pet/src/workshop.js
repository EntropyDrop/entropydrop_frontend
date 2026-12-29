import * as THREE from 'three';
import { framePet, framePreview, standingBounds, INITIAL_AZIMUTH, INITIAL_ELEVATION } from './framing.js';
import { STAGE_STYLES, lights, createGrid, shadowFloor, createContactGroup, createShuffleReveal } from './studio.js';
import { repaint } from './voxel.js';
import { createExpressionOverlay } from './expressions.js';
import { createReactions } from './reactions.js';
import { createPoseController } from './frozen-pose.js';
import { createTapTracker, pickPetZone, TAP_DURATION } from './pet-touch.js';

const PORTRAIT = 1; // editor-only camera layer; the GLB rig is unchanged
const ZOOM_MIN = .5;
const ZOOM_MAX = 3.5;

export function createWorkshop(canvas, { onZoom, onCamera, onError, onNeckView, onFaceView, onPlayback, onGesture, initialAnimation = 'idle', interactive = false, wheelZoom = true },
    { build, dispose, createPlayer }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  lights(scene, true);
  scene.traverse(node => { if (node.isLight) node.layers.enable(PORTRAIT); });
  const grid = createGrid();
  const shadow = shadowFloor();
  const contact = createContactGroup(STAGE_STYLES.teal.contactOpacity, STAGE_STYLES.teal.pawOpacity);
  scene.add(grid, shadow, contact.group);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const pointers = new Map();
  const taps = createTapTracker();
  let press = null;
  let spaceDown = false;
  let reactions;
  let hoverDirty = false;
  let hoverCheckedAt = 0;
  let hoverZone = null;
  let lastMotion, lastFace, lastReady;
  let model;
  let player;
  let poses;
  let expressionOverlay = null;
  let randomTarget;
  let reveal;
  let neckView = false;
  let head;
  let portrait;
  let savedView = null;
  let trueScale = false;
  let customView = false;
  let hoverNdcX = 0;
  let hoverNdcY = 0;
  let hoverInside = false;
  let currentAnim = initialAnimation;
  let currentExpr = 'auto';
  let greetingFace;
  let backdrop = 'teal';
  let size;
  let center;
  let azimuth = INITIAL_AZIMUTH;
  let elevation = INITIAL_ELEVATION;
  let zoom = 1;
  let renderWidth = 0;
  let renderHeight = 0;
  let frameId = null;
  let expressionTimer;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastTick = 0;
  let contextLost = false;
  let paused = false;

  // The preview camera follows the user's selection. A temporary gesture
  // animates the player and face together without switching camera angles.
  const playing = () => currentAnim === 'auto' ? reactions.motion : currentAnim;
  const canReact = () => !paused && !poses?.current && currentAnim === 'auto' && !!player && !contextLost && !document.hidden &&
    !reveal?.quad.visible && !neckView && !savedView;

  function hand(pose) {
    if (pose === canvas.dataset.petHand) return;
    if (pose) canvas.dataset.petHand = pose;
    else delete canvas.dataset.petHand;
  }

  function clearHover() {
    hoverInside = hoverDirty = false;
    hoverZone = null;
    if (!press?.zone) hand();
  }

  function updateHover(now) {
    // Recheck a stationary cursor, too. An animated ear or paw may have
    // moved underneath it. Hover alone never starts a touch reaction.
    if (!hoverInside || pointers.size || (!hoverDirty && now - hoverCheckedAt < 80)) return;
    hoverDirty = false;
    hoverCheckedAt = now;
    hoverZone = pickPetZone(model, camera, hoverNdcX, hoverNdcY, true);
    const point = hoverZone === 'nose' || hoverZone === 'ear' || hoverZone === 'tail';
    hand(hoverZone ? (point ? 'point' : 'palm') : undefined);
  }

  function interact(zone, gesture) {
    if (!canReact()) return;
    // Give every deliberate touch feedback, even when its clip is already playing.
    if (press && !reducedMotion?.matches) onGesture?.(gesture, press.x, press.y);
    if (!reactions.interact(player, currentExpr, zone, gesture)) return;
    greetingFace = undefined;
    redraw();
  }

  function stroke() {
    if (!press?.zone || press.stroked) return;
    press.stroked = true;
    window.clearTimeout(press.timer);
    if (press.mouse) hand('stroke');
    interact(press.zone, 'stroke');
  }

  function clearPress() {
    window.clearTimeout(press?.timer);
    press = null;
    hand();
  }

  function cancelPointers() {
    spaceDown = false;
    taps.cancel();
    pointers.clear();
    clearPress();
    clearHover();
  }

  function interrupt() {
    cancelPointers();
    if (!poses?.current && currentAnim === 'auto') reactions?.reset(player);
  }

  function drawScene() {
    if (!poses?.current && expressionOverlay) expressionOverlay.withPose(() => renderer.render(scene, camera));
    else renderer.render(scene, camera);
  }

  function render(now = performance.now()) {
    frameId = null;
    if (!model || contextLost || document.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    if (width !== renderWidth || height !== renderHeight) {
      reveal?.clear();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderWidth = width;
      renderHeight = height;
    }

    const frozen = poses.current;
    const motionActive = !paused && !frozen && Boolean(player) && currentAnim !== 'none';
    const exprActive = !paused && !frozen && Boolean(expressionOverlay?.isAnimated());
    const dt = (motionActive || exprActive)
      ? (lastTick ? Math.min(motionActive ? .05 : 4, (now - lastTick) / 1000) : 1 / 60)
      : 0;
    if (motionActive) {
      if (dt > 0) {
        const automatic = currentAnim === 'auto';
        const sense = canReact() && !pointers.size && !reducedMotion?.matches;
        if (automatic) reactions.update(dt, player, currentExpr, sense);
        player.recordPose?.();
        player.update(dt, {
          model, camera, ndcX:hoverNdcX, ndcY:hoverNdcY, inside:hoverInside,
          managed: interactive || automatic, touching: !!hoverZone,
          enabled: automatic ? sense && reactions.resting
            : !interactive && currentAnim === 'idle' && pointers.size === 0,
        });
      }
      renderer.shadowMap.needsUpdate = true;
    }

    const progress = reveal?.advance(now) ?? 1;
    const [azimuth, tilt] = viewAngles();
    // Turn the incoming 3D view into its usual framing without changing
    // the player's pose, the saved zoom or the model's physical scale.
    const yaw = azimuth - .32 * (1 - progress);
    if (savedView) {
      framePet(camera, head, portrait.center, portrait.size, width / height, yaw, tilt, zoom, false, false);
    } else if (interactive && !neckView) {
      framePreview(camera, model, center, size, width / height, yaw, tilt, zoom, trueScale);
    } else {
      framePet(camera, model, center, size, width / height, yaw, tilt, neckView ? 1 : zoom, false, trueScale, player?.framing);
    }
    model.updateMatrixWorld(true);
    contact.update();
    updateHover(now);
    const actual = frozen?.motion ?? playing();
    if (frozen) {
      // Reproject the same expression for orbit/zoom without advancing a blink.
      expressionOverlay.drawFrozen(camera);
    } else {
      // A comparison can keep the pet's original eyes for the opening gesture.
      // Later interactions always use the selected expression or automatic match.
      if (reactions.resting) greetingFace = undefined;
      expressionOverlay?.setMode(greetingFace ?? currentExpr);
      // Automatic reactions already pair each motion with an expression.
      expressionOverlay?.update(dt, actual, currentAnim === 'auto' ? {} : player?.expressionContext?.(), camera);
    }
    const face = expressionOverlay?.getActiveExpression();
    const ready = canReact() && reactions.ready;
    if (actual !== lastMotion || face !== lastFace || ready !== lastReady) {
      lastMotion = actual;
      lastFace = face;
      lastReady = ready;
      onPlayback?.(actual, face, ready);
    }

    const faceActive = !paused && !frozen && expressionOverlay?.isAnimated();
    lastTick = motionActive || faceActive ? now : 0;
    drawScene();
    onCamera(yaw, tilt);

    if (motionActive || progress < 1) {
      frameId = requestAnimationFrame(render);
    } else if (faceActive) {
      // A still model only needs another draw when the next pixel changes.
      expressionTimer = window.setTimeout(redraw, Math.ceil(expressionOverlay.nextFrameIn() * 1000));
    }
  }

  function redraw() {
    window.clearTimeout(expressionTimer);
    if (frameId === null) frameId = requestAnimationFrame(render);
  }

  function motionPreferenceChanged() {
    if (reducedMotion.matches) {
      reveal?.clear();
      interrupt();
    }
    expressionOverlay?.setReducedMotion(reducedMotion.matches);
    redraw();
  }
  reducedMotion?.addEventListener('change', motionPreferenceChanged);

  function viewAngles() {
    if (neckView) return [-.35, .065];
    if (interactive || customView) return [azimuth,elevation];
    if (currentAnim === 'scratch') return [.76,.155];
    if (model?.name === 'VoxelCat') {
      // Show the seated plume and the raised paw on the open side of the face.
      if (model.userData.face === 'ragdoll') {
        if (currentAnim === 'sit' || currentAnim === 'shake') return [.24,.12];
        if (currentAnim === 'bat') return [.18,.16];
      }
      if (currentAnim === 'groom') return [.49,.095];
      if (currentAnim === 'stalk') return [-1.04,.225];
      if (currentAnim === 'bat') return [.95,.14];
      if (currentAnim === 'stretch') return [-.96,.15];
      if (currentAnim === 'listen') return [-.28,.17];
      if (currentAnim === 'roll') return [-.78,.12];
    }
    return [azimuth,elevation];
  }

  // Portrait zoom and orbit are independent of the full-body camera.
  function setFaceView(enabled) {
    if (Boolean(savedView) === enabled) return;
    if (enabled) {
      savedView = { azimuth, elevation, zoom, customView, neckView };
      azimuth = 0;
      elevation = .055;
      zoom = 1;
      customView = true;
      setNeckView(false);
    } else {
      ({ azimuth, elevation, zoom, customView } = savedView);
      setNeckView(savedView.neckView && model?.userData.accessory !== 'none');
      savedView = null;
    }
    // Hide crossing tails and cropped torsos in a portrait without moving
    // or reparenting the rig. Switching back shows the full pose at once.
    camera.layers.set(enabled ? PORTRAIT : 0);
    renderer.shadowMap.needsUpdate = true;
    onFaceView?.(enabled);
    redraw();
  }

  function setNeckView(enabled) {
    neckView = enabled;
    onNeckView?.(enabled);
    onZoom(Math.round((enabled ? 1 : zoom)*100));
    redraw();
  }

  function takeControl() {
    clearHover();
    reactions?.defer();
    reveal?.clear();
    [azimuth,elevation] = viewAngles();
    customView = true;
    if (neckView) {
      zoom = 1;
      setNeckView(false);
    }
  }

  function zoomTo(next) {
    zoom = THREE.MathUtils.clamp(next, ZOOM_MIN, ZOOM_MAX);
    onZoom(Math.round(zoom * 100));
    redraw();
  }

  function rotate(dx, dy) {
    takeControl();
    azimuth -= dx;
    elevation = THREE.MathUtils.clamp(elevation + dy, -0.12, 1.24);
    if (!poses?.current) player?.drag?.(dx, dy);
    redraw();
  }

  function reset() {
    cancelPointers();
    setFaceView(false);
    setNeckView(false);
    customView = false;
    azimuth = INITIAL_AZIMUTH;
    elevation = INITIAL_ELEVATION;
    zoomTo(1);
  }

  function setBackdrop(theme) {
    backdrop = theme;
    expressionOverlay?.setBackdrop(theme);
    const style = STAGE_STYLES[theme] ?? STAGE_STYLES.teal;
    grid.material.uniforms.uColor.value.copy(style.gridColor);
    grid.material.uniforms.uAlpha.value = style.gridAlpha;
    shadow.material.color.setHex(style.shadowColor);
    shadow.material.opacity = style.shadowOpacity;
    contact.setOpacity(style.contactOpacity, style.pawOpacity);
    redraw();
  }

  function setAnimation(name, { rest = 'idle', greeting } = {}) {
    if (poses?.current) return;
    cancelPointers();
    currentAnim = name;
    greetingFace = undefined;
    if (name === 'auto') {
      reactions?.reset(player, currentExpr, rest);
      if (greeting && canReact() && !reducedMotion?.matches) {
        reactions.touch(player, currentExpr, greeting.zone);
        if (currentExpr === 'auto') greetingFace = greeting.expression;
      }
    } else player?.play(name);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function setExpression(id) {
    if (poses?.current) return;
    if (currentAnim === 'none') lastTick = 0;
    if (currentAnim === 'auto' && id !== currentExpr) {
      cancelPointers();
      reactions?.reset(player, id);
    }
    currentExpr = id;
    greetingFace = undefined;
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function update(pet) {
    // React batches edits before this update. Only animate the requested
    // object, never an undo, a slider edit or a later species change.
    const randomized = pet === randomTarget;
    randomTarget = undefined;
    if (randomized && model && renderWidth && !reducedMotion?.matches && !contextLost && !document.hidden) {
      if (!reveal) {
        reveal = createShuffleReveal(renderer);
        scene.add(reveal.quad);
      }
      // WebGL discards the displayed buffer after compositing. Redraw just
      // before copying, including any partially completed previous reveal.
      drawScene();
      reveal.capture();
    } else {
      reveal?.clear();
    }
    if (randomized) {
      interrupt();
      reset();
    }
    clearHover();
    reactions?.defer();
    if (pet.accessory === 'none' && neckView) setNeckView(false);
    if (repaint(model,pet,build)) {
      expressionOverlay?.syncPalette(model, pet);
      redraw();
      return;
    }
    cancelPointers();
    const previous = player?.snapshot();
    const next = build(pet);
    if (expressionOverlay) {
      scene.remove(expressionOverlay.group);
      expressionOverlay.dispose();
      expressionOverlay = null;
    }
    if (model) {
      poses.dispose();
      player.dispose?.();
      scene.remove(model);
      dispose(model);
    }
    model = next;
    ({ size, center } = standingBounds(model));
    head = model.getObjectByName('HeadRig');
    portrait = standingBounds(head);
    head.traverse(node => node.layers.enable(PORTRAIT));
    contact.fit(model);
    scene.add(model);
    const kind = model.name === 'VoxelCat' ? 'cat' : 'dog';
    reactions ??= createReactions(kind);
    poses = createPoseController(model, createPlayer);
    player = createPlayer(model,playing(),previous);
    if (!previous && currentAnim === 'auto' && currentExpr !== 'auto') reactions.reset(player, currentExpr);
    expressionOverlay = createExpressionOverlay(model, {
      petKind: kind,
      options: pet,
    });
    expressionOverlay.group.traverse(node => node.layers.enable(PORTRAIT));
    expressionOverlay.setReducedMotion(Boolean(reducedMotion?.matches));
    expressionOverlay.setBackdrop(backdrop);
    // A new face starts on its key pose, even midway through a long hold
    // on the previous pet. Keep the body clock intact while it is moving.
    if (currentAnim === 'none') lastTick = 0;
    scene.add(expressionOverlay.group);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function refreshPose() {
    cancelPointers();
    reveal?.clear();
    lastTick = 0;
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function thumbnails(pets) {
    const thumbScene = new THREE.Scene();
    lights(thumbScene, false);
    const thumbContact = createContactGroup(0.42, 0.36);
    thumbScene.add(thumbContact.group);
    const thumbCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(1);
    renderer.setSize(320, 200, false);
    const previews = pets.map((pet) => {
      const thumbnail = build(pet);
      const view = standingBounds(thumbnail);
      thumbContact.fit(thumbnail);
      thumbScene.add(thumbnail);
      framePet(thumbCamera, thumbnail, view.center, view.size, 320 / 200, INITIAL_AZIMUTH, INITIAL_ELEVATION, 1, true);
      thumbContact.update();
      renderer.render(thumbScene, thumbCamera);
      const url = canvas.toDataURL();
      thumbScene.remove(thumbnail);
      dispose(thumbnail);
      return url;
    });
    thumbContact.dispose();
    renderer.shadowMap.enabled = true;
    renderWidth = renderHeight = 0;
    redraw();
    return previews;
  }

  const controller = new AbortController();
  const { signal } = controller;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointers.size >= 2) return;
    clearHover();
    reactions?.defer();
    // The first hit owns the gesture. A stroke never rotates the camera,
    // and a drag from empty space never pets a limb that crosses its path.
    if (!pointers.size) {
      const zone = !poses?.current && pointAt(event) && pickPetZone(model, camera, hoverNdcX, hoverNdcY, true);
      press = { zone, mouse: event.pointerType !== 'touch', stroked: false, x: event.clientX, y: event.clientY };
      if (zone) {
        if (press.mouse) hand('press');
        press.timer = window.setTimeout(stroke, TAP_DURATION);
      }
    } else clearPress();
    taps.down(event);
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }, { signal });

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    hoverNdcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    hoverNdcY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
    return true;
  }

  function hover(event) {
    if (poses?.current || event.pointerType === 'touch' || event.buttons || pointers.size || !pointAt(event)) return;
    hoverInside = hoverDirty = true;
    // Still poses have no frame loop. No need to repaint WebGL to change the cursor.
    if (frameId === null) updateHover(performance.now());
  }

  canvas.addEventListener('pointerenter', hover, { signal });
  canvas.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return hover(event);
    if (taps.move(event)) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
      const newDistance = Math.hypot(next.x - other.x, next.y - other.y);
      if (oldDistance > 5 && newDistance > 5) {
        takeControl();
        zoomTo((zoom * newDistance) / oldDistance);
      }
    } else if (press?.zone) {
      stroke();
    } else if (press) {
      rotate((next.x - previous.x) * 0.009, (next.y - previous.y) * 0.008);
    }
    pointers.set(event.pointerId, next);
  }, { signal });

  canvas.addEventListener('pointerup', (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (taps.up(event) && press?.zone && !press.stroked) interact(press.zone, 'tap');
    clearPress();
    hover(event);
  }, { signal });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, (event) => {
      if (pointers.has(event.pointerId)) cancelPointers();
    }, { signal });
  }
  canvas.addEventListener('pointerleave', clearHover, { signal });
  window.addEventListener('blur', cancelPointers, { signal });

  canvas.addEventListener('wheel', (event) => {
    if (!wheelZoom || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    clearPress();
    taps.cancel();
    takeControl();
    const units = [1, 16, canvas.clientHeight][event.deltaMode] ?? 1;
    zoomTo(zoom * Math.exp(THREE.MathUtils.clamp(-event.deltaY * units * 0.0017, -0.4, 0.4)));
    hover(event);
  }, { passive: false, signal });

  canvas.addEventListener('keydown', (event) => {
    if (['+', '=', '-'].includes(event.key)) takeControl();
    switch (event.key) {
      case 'ArrowLeft': rotate(-0.13, 0); break;
      case 'ArrowRight': rotate(0.13, 0); break;
      case 'ArrowUp': rotate(0, 0.13); break;
      case 'ArrowDown': rotate(0, -0.13); break;
      case '=':
      case '+': zoomTo(zoom + 0.15); break;
      case '-': zoomTo(zoom - 0.15); break;
      case 'Home': reset(); break;
      case 'Enter':
        if (!canReact() || pointers.size) return;
        if (!event.repeat) interact('head', 'tap');
        break;
      case ' ':
        if (!canReact() || pointers.size) return;
        if (!event.repeat) spaceDown = true;
        break;
      default: return;
    }
    event.preventDefault();
  }, { signal });
  canvas.addEventListener('keyup', (event) => {
    if (event.key !== ' ' || !spaceDown) return;
    spaceDown = false;
    if (!pointers.size) interact('head', 'stroke');
  }, { signal });
  canvas.addEventListener('blur', () => { spaceDown = false; }, { signal });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
    interrupt();
    reveal?.clear();
    onError('3D 预览暂时中断，正在等待浏览器恢复。');
  }, { signal });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    renderWidth = renderHeight = 0;
    renderer.shadowMap.needsUpdate = true;
    onError('');
    redraw();
  }, { signal });

  function onVisibility() {
    lastTick = 0;
    if (document.hidden) {
      reveal?.clear();
      interrupt();
    }
    if (!document.hidden) redraw();
  }
  document.addEventListener('visibilitychange', onVisibility);

  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  window.addEventListener('resize', redraw);
  return {
    prepareRandomize(pet) { randomTarget = pet; },
    update,
    thumbnails,
    reset,
    setBackdrop,
    setAnimation,
    setExpression,
    // Only remember a user-controlled orbit, never the framing chosen for an animation.
    getCustomView() {
      return customView ? { azimuth, elevation, zoom } : null;
    },
    setCamera(yaw, tilt, nextZoom = 1) {
      takeControl();
      azimuth = yaw;
      elevation = tilt;
      zoomTo(nextZoom);
    },
    freezePose() {
      if (!model || contextLost) return null;
      if (!poses.current) {
        poses.freeze(player, expressionOverlay, playing());
        refreshPose();
      }
      const [azimuth, elevation] = viewAngles();
      return { ...poses.current, camera:{ azimuth, elevation, zoom } };
    },
    seekPose(time) {
      if (!poses?.current) return;
      poses.seek(time, expressionOverlay);
      refreshPose();
    },
    readPose() { return poses?.current ? model : null; },
    restorePose(snapshot) {
      if (!model || !poses.restore(snapshot, player, expressionOverlay)) return false;
      ({ azimuth, elevation } = snapshot.camera);
      customView = true;
      zoomTo(snapshot.camera.zoom);
      refreshPose();
      return true;
    },
    resumePose() {
      if (!poses?.current) return;
      const { motion, time, timeline } = poses.current;
      const selected = poses.resume();
      if (selected) {
        player.dispose?.();
        player = selected;
        if (currentAnim === 'auto' && motion === reactions.motion) reactions.seek(time - timeline.time);
        else currentAnim = motion;
      }
      refreshPose();
    },
    setPaused(value) {
      if (paused === value) return;
      paused = value;
      lastTick = 0;
      if (paused) {
        cancelPointers();
        reveal?.clear();
      }
      redraw();
    },
    toggleGrid(visible) { grid.visible = visible; redraw(); },
    toggleScale(enabled) { setFaceView(false); trueScale = enabled; redraw(); },
    toggleFace() { setFaceView(!savedView); },
    toggleNeck() {
      const next = !neckView;
      setFaceView(false);
      setNeckView(next);
    },
    zoomBy(step) { takeControl(); zoomTo(zoom + step); },
    dispose() {
      controller.abort();
      cancelPointers();
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
      window.clearTimeout(expressionTimer);
      reducedMotion?.removeEventListener('change', motionPreferenceChanged);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', redraw);
      reveal?.dispose();
      if (expressionOverlay) {
        scene.remove(expressionOverlay.group);
        expressionOverlay.dispose();
        expressionOverlay = null;
      }
      if (model) {
        poses.dispose();
        poses = null;
        player?.dispose?.();
        scene.remove(model);
        dispose(model);
        model = null;
      }
      contact.dispose();
      renderer.dispose();
    },
  };
}

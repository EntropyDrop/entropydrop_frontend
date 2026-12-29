import * as THREE from 'three';
import { bakeSupport, kneadLift } from './support.js';
import { sampleBone, pulse, smoothstep01 } from './keyframes.js';
import { grooming } from './groom.js';
import { pounce } from './pounce.js';
import { addGestures } from './gestures.js';
import { animateTail } from './tail.js';

export const ANIMATION_OPTIONS = [
  ['idle', '待机', 'anim-idle'],
  ['walk', '猫步', 'anim-walk'],
  ['run', '奔跑', 'anim-run'],
  ['sit', '端坐', 'anim-sit'],
  ['loaf', '揣手趴', 'anim-loaf'],
  ['knead', '踩奶', 'anim-knead'],
  ['groom', '洗脸', 'anim-groom'],
  ['stretch', '伸懒腰', 'anim-stretch'],
  ['listen', '歪头听', 'anim-listen'],
  ['shake', '握手', 'anim-shake'],
  ['bat', '抬爪轻拍', 'anim-bat'],
  ['yawn', '打哈欠', 'anim-yawn'],
  ['roll', '翻肚打滚', 'anim-roll'],
  ['stalk', '摇屁股扑', 'anim-stalk'],
  ['sleep', '趴睡', 'anim-sleep'],
  ['happy', '扑跳', 'anim-happy'],
  ['none', '静止', 'anim-pause'],
];

function findBone(model, name) {
  return model.getObjectByName(name);
}

// Exact minimum Y (in model-local voxel space) across all transformed BoxGeometry parts.
export function createFloorProbe(model, root = model) {
  const parts = [];
  const local = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.geometry.type !== 'BoxGeometry') return;
    const { width, height, depth } = mesh.geometry.parameters;
    parts.push({ mesh, width, height, depth });
  });
  return (update = true) => {
    if (update) model.updateWorldMatrix(true, true);
    inverse.copy(model.matrixWorld).invert();
    let minY = Infinity;
    for (const { mesh, width, height, depth } of parts) {
      const m = local.multiplyMatrices(inverse, mesh.matrixWorld).elements;
      const extent = (width * Math.abs(m[1]) + height * Math.abs(m[5]) + depth * Math.abs(m[9])) * 0.5;
      minY = Math.min(minY, m[13] - extent);
    }
    return minY;
  };
}

// Bake ground contact onto a disposable clone so no preset ever clips below y = 0.
function bakeGround(model, clips) {
  const copy = model.clone();
  const body = copy.getObjectByName('BodyRig');
  if (!body) return;
  const restPos = body.userData.restPos ?? [body.position.x, body.position.y, body.position.z];
  const probeMinY = createFloorProbe(copy);
  const mixer = new THREE.AnimationMixer(copy);

  // Snapshot initial transforms (preserving static pose nodes like TailPose / EarPose / TailTipPose).
  const initialTransforms = [];
  copy.traverse((node) => {
    initialTransforms.push([node, node.position.clone(), node.quaternion.clone(), node.scale.clone()]);
  });
  function restoreInitial() {
    for (const [node, pos, quat, scale] of initialTransforms) {
      node.scale.copy(scale);
      node.position.copy(pos);
      node.quaternion.copy(quat);
    }
  }

  for (const clip of Object.values(clips)) {
    const grounded = ['Sit','Groom','Knead','Sleep','Loaf','Stretch','Listen','Shake','Bat','Yawn','Roll','Walk'].includes(clip.name);
    const trackIdx = clip.tracks.findIndex((t) => t.name === 'BodyRig.position');
    const track = trackIdx >= 0 ? clip.tracks[trackIdx] : null;
    const baseSteps = track ? track.times.length - 1 : 24;
    const steps = baseSteps * 2;
    const sub = 4;
    const times = [];
    const xs = [];
    const ys = [];
    const zs = [];
    const minAllowed = [];

    restoreInitial();
    bakeSupport(copy, mixer, clip, steps, createFloorProbe);

    const action = mixer.clipAction(clip).play();
    for (let i = 0; i <= steps * sub; i++) {
      const t = (clip.duration * i) / (steps * sub);
      mixer.setTime(t);
      const minY = probeMinY();
      const neededY = body.position.y - minY;
      minAllowed.push(neededY);
      if (i % sub === 0) {
        times.push(t);
        xs.push(body.position.x);
        ys.push(grounded ? neededY : Math.max(body.position.y, neededY));
        zs.push(body.position.z);
      }
    }

    // Lift interval endpoints if linear interpolation between keys dips below intermediate curved limb arcs.
    for (let i = 0; i < steps; i++) {
      let maxDeficit = 0;
      for (let k = 1; k < sub; k++) {
        const frac = k / sub;
        const chordY = ys[i] * (1 - frac) + ys[i + 1] * frac;
        const deficit = minAllowed[i * sub + k] - chordY;
        if (deficit > maxDeficit) maxDeficit = deficit;
      }
      if (maxDeficit > 0) {
        const bump = maxDeficit + 0.002;
        ys[i] += bump;
        ys[i + 1] += bump;
      }
    }

    // A seated wash has one fixed support height. Account for the whole
    // loop without letting per-interval safety bumps move the elbow.
    if (clip.name === 'Groom') ys.fill(Math.max(...minAllowed));
    const end = ys.length - 1;
    const loopY = Math.max(ys[0], ys[end]);
    ys[0] = loopY;
    ys[end] = loopY;
    xs[end] = xs[0];
    zs[end] = zs[0];

    action.stop();
    mixer.uncacheClip(clip);

    const values = [];
    let changed = track !== null;
    for (let i = 0; i <= steps; i++) {
      values.push(xs[i], ys[i], zs[i]);
      if (
        Math.abs(xs[i] - restPos[0]) > 1e-5 ||
        Math.abs(ys[i] - restPos[1]) > 1e-5 ||
        Math.abs(zs[i] - restPos[2]) > 1e-5
      ) {
        changed = true;
      }
    }
    if (changed) {
      const baked = new THREE.VectorKeyframeTrack('BodyRig.position', times, values);
      if (trackIdx >= 0) clip.tracks[trackIdx] = baked;
      else clip.tracks.push(baked);
    }
  }
  mixer.uncacheRoot(copy);
}

function getTailRest(tail) {
  switch (tail) {
    case 'fluffy':
      return { baseRx: -Math.PI * 0.25, tipRx: Math.PI * 0.22, scale: 1.0 };
    case 'curved':
      return { baseRx: -Math.PI * 0.62, tipRx: Math.PI * 0.44, scale: 1.0 };
    case 'bob':
      return { baseRx: -Math.PI * 0.24, tipRx: 0, scale: 0.55 };
    case 'curled-up':
      return { baseRx: 0, tipRx: 0, scale: 0.45 };
    default:
      return { baseRx: -Math.PI * 0.22, tipRx: Math.PI * 0.34, scale: 1.0 };
  }
}

export function buildCatAnimations(model, only = null) {
  const meta = model.userData.rigMeta ?? { legHeight: 4, frontLegZ: 3, backLegZ: -3, ears: 'pointed', tail: 'high' };
  const { legHeight, frontLegZ, backLegZ, ears, tail } = meta;
  const tailSpec = getTailRest(tail);
  const { blink = .58, tempo = 1, swish = 1 } = meta.character ?? {};
  const tailScale = tailSpec.scale * swish;
  const isFoldedEars = ears === 'folded';

  const body = findBone(model, 'BodyRig');
  const head = findBone(model, 'HeadRig');
  const earL = findBone(model, 'EarL');
  const earR = findBone(model, 'EarR');
  const tailRig = findBone(model, 'TailRig');
  const tailTip = findBone(model, 'TailTipRig');
  const legFL = findBone(model, 'LegFL');
  const legFR = findBone(model, 'LegFR');
  const legBL = findBone(model, 'LegBL');
  const legBR = findBone(model, 'LegBR');

  const wristL = findBone(model, 'WristL');
  const wristR = findBone(model, 'WristR');
  const chest = findBone(model, 'ChestRig');
  const loin = findBone(model, 'LoinRig');
  const lids = findBone(model, 'Eyelids');
  const span = Math.max(6, frontLegZ - backLegZ);
  // A fixed minimum incline would put a very short cat's shoulders higher
  // than its forelegs can reach when the haunches settle on the floor.
  const sitSinA = THREE.MathUtils.clamp((legHeight - 1.0) / span, .012, .44);
  const sitAlpha = Math.asin(sitSinA);
  const sitHipY = Math.max(0.85, legHeight - span * sitSinA);
  const sitDrop = -frontLegZ * sitSinA;
  function foldedLegAngle(height) {
    const offset = Math.atan2(1, legHeight);
    return Math.min(Math.PI / 2, offset + Math.acos(THREE.MathUtils.clamp(height / Math.hypot(legHeight, 1), 0, 1)));
  }
  const sitHindTuck = sitAlpha - foldedLegAngle(sitHipY);

  const tailLowRx = tail === 'bob'
    ? -0.22
    : (tail === 'curled-up' ? -0.26 : -1.68 - tailSpec.baseRx);
  const tipFlatRx = -tailSpec.tipRx * 0.90;
  const headRestY = head?.userData.restPos?.[1] ?? 3.5;

  const clips = {};

  // Idle (calm feline breathing, regal slow S-wave tail swish, crisp independent ear flicks)
  if (!only || only === 'idle') {
    const tracks = [];
    const dur = 3.2 / tempo;
    const steps = 32;
    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.sin(u * Math.PI * 2) * 0.12,
      rx: Math.sin(u * Math.PI * 2) * 0.012,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: Math.sin(u * Math.PI * 2) * 0.035,
      ry: Math.sin(u * Math.PI * 2) * 0.08,
      rz: Math.sin(u * Math.PI * 2 - 0.6) * 0.06,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => {
      const tw = pulse(u, 0.22, 0.08);
      return { rz: -tw * 0.26, rx: -tw * 0.12 };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const tw = pulse(u, 0.74, 0.08);
      return { rz: tw * 0.26, rx: -tw * 0.12 };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 2) * 0.26 * tailScale,
      rz: Math.sin(u * Math.PI * 2) * 0.14 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rz: Math.sin(u * Math.PI * 2 - 0.95) * 0.24 * tailScale,
      rx: Math.cos(u * Math.PI * 2 - 0.6) * 0.12 * tailScale,
    }));
    clips.idle = new THREE.AnimationClip('Idle', dur, tracks);
  }

  // Walk (graceful feline catwalk with smooth shoulder glide & sweeping tail)
  if (!only || only === 'walk') {
    const tracks = [];
    const dur = 0.92 / tempo;
    const steps = 24;
    const swing = Math.min(0.46, 0.24 + legHeight * 0.042);
    const bob = Math.min(0.30, 0.16 + legHeight * 0.025);
    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.abs(Math.sin(u * Math.PI * 2)) * bob,
      rz: Math.sin(u * Math.PI * 2) * 0.04,
      rx: Math.cos(u * Math.PI * 4) * 0.02,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -Math.abs(Math.sin(u * Math.PI * 2)) * 0.04 + 0.02,
      ry: -Math.sin(u * Math.PI * 2) * 0.04,
      rz: -Math.sin(u * Math.PI * 2) * 0.035,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: -Math.abs(Math.sin(u * Math.PI * 2)) * 0.07,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: Math.abs(Math.sin(u * Math.PI * 2)) * 0.07,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 2) * 0.30 * tailScale,
      rz: Math.sin(u * Math.PI * 2) * 0.15 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rz: Math.sin(u * Math.PI * 2 - 0.85) * 0.26 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2) * swing }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2) * swing }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({ rx: -Math.sin(u * Math.PI * 2) * swing }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: -Math.sin(u * Math.PI * 2) * swing }));
    clips.walk = new THREE.AnimationClip('Walk', dur, tracks);
  }

  // Run (lithe bounding feline sprint with streaming balance tail)
  if (!only || only === 'run') {
    const tracks = [];
    const dur = 0.54 / Math.sqrt(tempo);
    const steps = 24;
    const swing = Math.min(0.72, 0.36 + legHeight * 0.065);
    const hop = Math.min(1.05, 0.45 + legHeight * 0.11);
    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.max(0, Math.sin(u * Math.PI * 2)) * hop,
      rx: Math.sin(u * Math.PI * 2 + 0.42) * 0.16,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -Math.sin(u * Math.PI * 2 + 0.42) * 0.12 + 0.05,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: -0.18 - Math.max(0, Math.sin(u * Math.PI * 2)) * 0.14,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: -0.18 - Math.max(0, Math.sin(u * Math.PI * 2)) * 0.14,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: -0.26 * tailScale + Math.sin(u * Math.PI * 2) * 0.18 * tailScale,
      ry: Math.sin(u * Math.PI * 2) * 0.16 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rx: Math.sin(u * Math.PI * 2 - 0.7) * 0.24 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2) * swing }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2 + 0.38) * swing }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2 + Math.PI) * swing }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: Math.sin(u * Math.PI * 2 + Math.PI + 0.38) * swing }));
    clips.run = new THREE.AnimationClip('Run', dur, tracks);
  }

  // Sit (regal front-paw-grounded cat sit with slow majestic tail sweep)
  if (!only || only === 'sit') {
    const tracks = [];
    const dur = 2.8;
    const steps = 28;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: sitDrop + Math.sin(u * Math.PI * 2) * 0.07,
      rx: -sitAlpha,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: sitAlpha * 0.94 + Math.sin(u * Math.PI * 2) * 0.03,
      rz: 0.07 * Math.sin(u * Math.PI * 2),
      ry: 0.08 * Math.sin(u * Math.PI * 2),
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: -pulse(u, 0.30, 0.09) * 0.24,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: pulse(u, 0.70, 0.09) * 0.24,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: sitAlpha * 0.48,
      ry: Math.sin(u * Math.PI * 2) * 0.42 * tailScale,
      rz: Math.sin(u * Math.PI * 2) * 0.16 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rz: Math.sin(u * Math.PI * 2 - 0.9) * 0.30 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: sitAlpha }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: sitAlpha }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: sitHindTuck }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: sitHindTuck }));
    clips.sit = new THREE.AnimationClip('Sit', dur, tracks);
  }

  // Loaf ("揣手趴" — body lowered onto floor, all 4 legs tucked under silhouette, tail wrapped to flank)
  if (!only || only === 'loaf') {
    const tracks = [];
    const dur = 3.4;
    const steps = 32;
    const loafDrop = -(legHeight - 0.25);
    // Shorten the folded span so opposite feet meet without crossing.
    const tucked = Math.min(1, (frontLegZ - backLegZ - .62) / (2 * legHeight));
    const frontTuckDy = Math.min(0.85, 0.36 + legHeight * 0.08);
    const backTuckDy = Math.min(0.75, 0.30 + legHeight * 0.07);

    sampleBone(tracks, body, dur, steps, (u) => {
      const breath = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      return {
        dy: loafDrop + breath * 0.11,
        rx: 0.025 + breath * 0.015,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const breath = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      return {
        dy: .25 + breath * .04,
        dz: -0.36,
        rx: 0.07 + breath * 0.025,
        ry: Math.sin(u * Math.PI * 2) * 0.075,
        rz: Math.sin(u * Math.PI * 2 - 0.5) * 0.045,
      };
    });
    sampleBone(tracks, earL, dur, steps, (u) => {
      const tw = pulse(u, 0.28, 0.09);
      return { rz: -0.06 - tw * 0.22, rx: -tw * 0.10 };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const tw = pulse(u, 0.76, 0.09);
      return { rz: 0.06 + tw * 0.22, rx: -tw * 0.10 };
    });
    // Front paws fold backward neatly beneath the chest; hind legs fold forward snugly inside the loaf.
    sampleBone(tracks, legFL, dur, steps, () => ({ sy: tucked, dy: frontTuckDy, dz: .04, rx: 1.48, ry: 0.12 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ sy: tucked, dy: frontTuckDy, dz: .04, rx: 1.48, ry: -0.12 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ sy: tucked, dy: backTuckDy, dz: -.04, rx: -1.46, ry: 0.05 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ sy: tucked, dy: backTuckDy, dz: -.04, rx: -1.46, ry: -0.05 }));
    sampleBone(tracks,wristL,dur,steps,()=>({rx:.57,rz:.18}));
    sampleBone(tracks,wristR,dur,steps,()=>({rx:.57,rz:-.18}));
    sampleBone(tracks,chest,dur,steps,u=>({dy:.038-.038*Math.cos(u*Math.PI*2)}));
    clips.loaf = new THREE.AnimationClip('Loaf', dur, tracks);
  }

  // Knead ("踩奶" — lowered cozy stance, alternating rhythmic front-paw pressing, purring sway)
  if (!only || only === 'knead') {
    const tracks = [];
    const dur = 1.68 / tempo;
    const steps = 50;
    const stanceDrop = -Math.min(0.95, legHeight * 0.22);
    const bodyPitch = .028;
    const backHipY = Math.max(1.0, legHeight + stanceDrop - backLegZ * Math.sin(bodyPitch));
    const hindCrouch = -THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(backHipY / legHeight, 0.62, 1)), 0.18, 0.68);
    const liftMax = Math.min(1.10, 0.38 + legHeight * 0.17);

    // Flex at the elbow before extending the mitten. The other forepaw
    // presses through the wrist with the two haunches taking the load.
    function kneadSide(leg, elbow, wrist, side, offset) {
      const lift = u => kneadLift(u + offset);
      const press = u => pulse((u + offset) % 1, .61, .15);
      sampleBone(tracks, leg, dur, steps, u => ({
        dy: liftMax * lift(u), dz: .16 * lift(u),
        rx: .06 - .20 * lift(u) + .055 * press(u),
        rz: side * (.04 * press(u) - .10 * lift(u)),
      }));
      sampleBone(tracks, elbow, dur, steps, u => ({ rx: -.64 * lift(u) }));
      sampleBone(tracks, wrist, dur, steps, u => ({ rx: .77 * lift(u) - .17 * press(u) }));
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const sway = Math.sin(u * Math.PI * 2);
      const press = Math.sin(u * Math.PI * 4);
      return {
        dx: sway * 0.22,
        dy: stanceDrop - press * 0.08,
        rx: bodyPitch + press * 0.025,
        ry: sway * 0.04,
        rz: -sway * 0.065,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => ({
      dy: -.34 + .24 * (1 - smoothstep01((legHeight - 2) / 2)),
      rx: 0.26 + Math.sin(u * Math.PI * 4) * 0.045,
      ry: -Math.sin(u * Math.PI * 2) * 0.06,
      rz: Math.sin(u * Math.PI * 2) * 0.10,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: 0.04,
      rz: -0.10 + Math.sin(u * Math.PI * 2) * 0.06,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: 0.04,
      rz: 0.10 + Math.sin(u * Math.PI * 2) * 0.06,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.10 * tailScale,
      ry: Math.sin(u * Math.PI * 2) * 0.38 * tailScale,
      rz: Math.sin(u * Math.PI * 2) * 0.16 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rz: Math.sin(u * Math.PI * 2 - 0.9) * 0.34 * tailScale,
    }));
    kneadSide(legFR, findBone(model, 'ElbowR'), wristR, -1, 0);
    kneadSide(legFL, findBone(model, 'ElbowL'), wristL, 1, .5);
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: hindCrouch, rz: Math.sin(u * Math.PI * 2) * 0.04 }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: hindCrouch, rz: Math.sin(u * Math.PI * 2) * 0.04 }));
    sampleBone(tracks,chest,dur,steps,u=>({rz:-Math.sin(u*Math.PI*2)*.054}));
    clips.knead = new THREE.AnimationClip('Knead', dur, tracks);
  }

  const sit = { sitAlpha, sitDrop, sitHindTuck, tailScale, tempo };
  if (!only || only === 'groom') clips.groom = grooming(model, sit);
  addGestures(model, clips, only, sit);

  if (!only || only === 'stalk') {
    clips.stalk = pounce(model, { tempo, tailScale, tailLowRx, tipFlatRx });
  }

  // Sleep ("趴睡" — lowered flat on floor, head tilted onto paws, tail curled forward, slow deep breathing)
  if (!only || only === 'sleep') {
    const tracks = [];
    const dur = 3.8 / Math.sqrt(tempo);
    const steps = 36;
    const sleepDrop = -(legHeight - 0.15);
    const headDrop = -THREE.MathUtils.clamp(headRestY - 2.65, 0.45, 1.45);
    const pawTuckDy = Math.min(0.65, 0.28 + legHeight * 0.065);

    sampleBone(tracks, body, dur, steps, (u) => {
      const breath = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      return {
        dy: sleepDrop + breath * 0.14,
        rx: 0.035 + breath * 0.02,
        ry: -0.06,
        rz: 0.075 + breath * 0.012,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const breath = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      return {
        dy: headDrop + breath * 0.07,
        dz: 0.28,
        rx: 0.22 + breath * 0.03,
        ry: -0.34,
        rz: 0.30 + breath * 0.02,
      };
    });
    sampleBone(tracks, earL, dur, steps, (u) => {
      const dream = pulse(u, 0.62, 0.08);
      return {
        rz: -0.20 - dream * 0.16,
        rx: -0.12 - dream * 0.08,
      };
    });
    sampleBone(tracks, earR, dur, steps, () => ({
      rz: isFoldedEars ? 0.12 : 0.22,
      rx: -0.12,
    }));
    // Front paws stretched gently forward as a pillow; hind legs tucked warmly alongside the body.
    sampleBone(tracks, legFL, dur, steps, () => ({ dy: pawTuckDy, dz: .50, sz: .67, rx: -1.48, ry: -.13, rz: -.04 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ dy: pawTuckDy, dz: .50, sz: .67, rx: -1.48, ry: -.10, rz: -.04 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ dy: pawTuckDy * 0.9, dz: 0.20, rx: -1.46, ry: 0.14 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ dy: pawTuckDy * 0.9, dz: 0.20, rx: -1.46, ry: -0.16 }));
    sampleBone(tracks,chest,dur,steps,u=>({dy:.054-.054*Math.cos(u*Math.PI*2)}));
    sampleBone(tracks,loin,dur,steps,u=>({dy:.036-.036*Math.cos(u*Math.PI*2-.32)}));
    sampleBone(tracks,wristL,dur,steps,()=>({rx:-.02}));
    sampleBone(tracks,wristR,dur,steps,()=>({rx:-.02}));
    clips.sleep = new THREE.AnimationClip('Sleep', dur, tracks);
  }

  // Happy (playful feline pounce-hop with front paw batting & perked ears)
  if (!only || only === 'happy') {
    const tracks = [];
    const dur = 0.98 / Math.sqrt(tempo);
    const steps = 28;
    const crouchDepth = Math.min(0.85, legHeight * 0.24);
    const jumpPeak = Math.min(2.7, 1.55 + legHeight * 0.22);

    function pounceProfile(u) {
      if (u < 0.24) {
        const p = Math.sin((u / 0.24) * Math.PI);
        return { dy: -crouchDepth * p, air: 0, crouch: p };
      }
      if (u < 0.78) {
        const p = Math.sin(((u - 0.24) / 0.54) * Math.PI);
        return { dy: jumpPeak * p, air: p, crouch: 0 };
      }
      const p = Math.sin(((u - 0.78) / 0.22) * Math.PI);
      return { dy: -crouchDepth * 0.6 * p, air: 0, crouch: p * 0.6 };
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const { dy, air, crouch } = pounceProfile(u);
      return {
        dy,
        rx: -air * 0.18 + crouch * 0.14,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const { air, crouch } = pounceProfile(u);
      return {
        rx: -air * 0.10 + crouch * 0.12,
        rz: Math.sin(u * Math.PI * 2) * 0.07,
      };
    });
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: -pounceProfile(u).air * 0.20,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: pounceProfile(u).air * 0.20,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 4) * 0.36 * tailScale,
      rx: pounceProfile(u).air * 0.22 * tailScale,
    }));
    sampleBone(tracks, tailTip, dur, steps, (u) => ({
      rz: Math.sin(u * Math.PI * 4 - 0.8) * 0.32 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => {
      const { air, crouch } = pounceProfile(u);
      return { rx: -air * 0.68 + crouch * 0.28 };
    });
    sampleBone(tracks, legFR, dur, steps, (u) => {
      const { air, crouch } = pounceProfile(u);
      return { rx: -air * 0.42 + crouch * 0.28 };
    });
    sampleBone(tracks, legBL, dur, steps, (u) => {
      const { air, crouch } = pounceProfile(u);
      return { rx: air * 0.50 - crouch * 0.28 };
    });
    sampleBone(tracks, legBR, dur, steps, (u) => {
      const { air, crouch } = pounceProfile(u);
      return { rx: air * 0.42 - crouch * 0.28 };
    });
    clips.happy = new THREE.AnimationClip('Happy', dur, tracks);
  }

  for (const [id,clip] of Object.entries(clips)) {
    animateTail(model, id, clip, sitAlpha);
    // The blink is exported, including a full sleep closure and a slow blink
    // during the resting clips. There is no texture switching or runtime timer.
    if (clip.tracks.some(track => track.name === 'Eyelids.scale')) continue;
    sampleBone(clip.tracks,lids,clip.duration,64,u=>{
      const shut = id==='sleep' ? 1
        : id==='loaf' ? .42+.58*pulse(u,blink,.18)
        : id==='knead' ? .22+.58*pulse(u,blink,.22)
        : id==='idle' || id==='sit' ? pulse(u,blink,id==='sit'?.113:.075)
        : id==='happy' ? .86*pulse(u,.81,.082) : 0;
      return {sy:Math.max(.0001,shut) / lids.scale.y};
    });
    clip.resetDuration();
  }
  bakeGround(model, clips);
  return clips;
}

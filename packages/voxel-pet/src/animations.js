import * as THREE from 'three';
import { bakeSeatedPose } from './seated.js';
import { TONGUE_SEG_NAMES, createFloorProbe, evalTonguePose, poseFit, rollFold } from './pose_fit.js';

export const ANIMATION_OPTIONS = [
  ['idle', '待机', 'anim-idle'],
  ['walk', '散步', 'anim-walk'],
  ['run', '奔跑', 'anim-run'],
  ['sit', '坐下', 'anim-sit'],
  ['sleep', '趴睡', 'anim-sleep'],
  ['pant', '哈气', 'anim-pant'],
  ['eat', '进食', 'anim-eat'],
  ['beg', '求抱', 'anim-beg'],
  ['shake', '握手', 'anim-shake'],
  ['belly', '露肚皮', 'anim-belly'],
  ['roll', '打滚', 'anim-roll'],
  ['grab', '拎起', 'anim-grab'],
  ['happy', '欢跳', 'anim-happy'],
  ['bow', '伸懒腰', 'anim-bow'],
  ['shakeoff', '甩毛', 'anim-shakeoff'],
  ['tilt', '歪头', 'anim-tilt'],
  ['bark', '汪汪', 'anim-bark'],
  ['howl', '狼嚎', 'anim-howl'],
  ['scratch', '挠痒', 'anim-scratch'],
  ['dig', '刨地', 'anim-dig'],
  ['spin', '追尾巴', 'anim-spin'],
  ['sniff', '嗅探', 'anim-sniff'],
  ['playdead', '装死', 'anim-playdead'],
  ['sneeze', '打喷嚏', 'anim-sneeze'],
  ['guilty', '委屈', 'anim-guilty'],
  ['none', '静止', 'anim-pause'],
];

const EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const QUAT = new THREE.Quaternion();

function findBone(model, name) {
  return model.getObjectByName(name);
}

function sampleBone(tracks, bone, duration, steps, evalFn) {
  if (!bone) return;
  const [rx0, ry0, rz0] = bone.userData.restPos ?? [bone.position.x, bone.position.y, bone.position.z];
  const restQuat = bone.userData.restQuat ?? null;
  const [sx0, sy0, sz0] = bone.userData.restScale ?? [bone.scale.x, bone.scale.y, bone.scale.z];

  const times = [];
  const posValues = [];
  const quatValues = [];
  const scaleValues = [];
  let hasPos = false;
  let hasRot = false;
  let hasScale = false;
  let prevQ = null;

  for (let i = 0; i <= steps; i++) {
    const u = i === steps ? 0 : i / steps;
    const t = (i / steps) * duration;
    times.push(t);
    const {
      dx = 0, dy = 0, dz = 0,
      rx = 0, ry = 0, rz = 0,
      sx = sx0, sy = sy0, sz = sz0,
    } = evalFn(u) ?? {};

    if (dx || dy || dz) hasPos = true;
    if (rx || ry || rz) hasRot = true;
    if (Math.abs(sx - sx0) > 1e-5 || Math.abs(sy - sy0) > 1e-5 || Math.abs(sz - sz0) > 1e-5) {
      hasScale = true;
    }

    posValues.push(rx0 + dx, ry0 + dy, rz0 + dz);
    scaleValues.push(sx, sy, sz);

    EULER.set(rx, ry, rz, 'YXZ');
    QUAT.setFromEuler(EULER);
    if (restQuat) QUAT.premultiply(restQuat);
    if (prevQ && prevQ.dot(QUAT) < 0) QUAT.set(-QUAT.x, -QUAT.y, -QUAT.z, -QUAT.w);
    prevQ = QUAT.clone();
    quatValues.push(QUAT.x, QUAT.y, QUAT.z, QUAT.w);
  }

  if (hasPos) tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, posValues));
  if (hasRot) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, quatValues));
  if (hasScale) tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.scale`, times, scaleValues));
}

function pulse(u, center, width) {
  const d = Math.abs(u - center);
  const dist = Math.min(d, 1 - d);
  if (dist >= width) return 0;
  return Math.cos((dist / width) * (Math.PI / 2)) ** 2;
}

function windowEnv(u, in0, in1, out0, out1) {
  if (u <= in0 || u >= out1) return 0;
  if (u < in1) return THREE.MathUtils.smoothstep(u, in0, in1);
  if (u > out0) return 1 - THREE.MathUtils.smoothstep(u, out0, out1);
  return 1;
}

function evalTiltCurve(u) {
  if (u < 0.14) return -THREE.MathUtils.smoothstep(u, 0.0, 0.14);
  if (u < 0.42) return -1;
  if (u < 0.58) return -1 + 2 * THREE.MathUtils.smoothstep(u, 0.42, 0.58);
  if (u < 0.86) return 1;
  return 1 - THREE.MathUtils.smoothstep(u, 0.86, 1.0);
}

function evalDigLeg(u, phaseOffset, digAlpha, digFrontLift) {
  const a = ((u + phaseOffset) % 1) * Math.PI * 2;
  const swing = Math.cos(a) - 0.18 * Math.sin(a * 2);
  const rx = -digAlpha - 0.22 - swing * 0.54;
  const dy = digFrontLift + Math.max(0, -Math.sin(a)) * 0.38;
  return { rx, dy };
}

function evalSneezeCurves(u) {
  const inhale = windowEnv(u, 0.04, 0.34, 0.38, 0.42);
  const tremble = windowEnv(u, 0.24, 0.32, 0.37, 0.41) * Math.sin(u * Math.PI * 28);
  const snap = u <= 0.40 || u >= 0.58 ? 0
    : u < 0.45 ? THREE.MathUtils.smoothstep(u, 0.40, 0.45)
    : 1 - THREE.MathUtils.smoothstep(u, 0.45, 0.58);
  const recover = windowEnv(u, 0.55, 0.60, 0.65, 0.70) * Math.sin((u - 0.55) * Math.PI * 16);
  const lick = pulse(u, 0.78, 0.09);
  return { inhale, tremble, snap, recover, lick };
}

function evalAsymGaitLeg(u, phaseOffset, halfStride, legHeight, stanceFrac, clearHeight) {
  const p = (u + phaseOffset) % 1;
  if (p < stanceFrac) {
    const s = p / stanceFrac;
    const zPaw = halfStride * (1 - 2 * s);
    const rx = Math.asin(THREE.MathUtils.clamp(-zPaw / legHeight, -0.74, 0.74));
    const dy = -legHeight * (1 - Math.cos(rx)) * 0.45;
    return { rx, dy };
  }
  const w = (p - stanceFrac) / (1 - stanceFrac);
  const smooth = 0.5 - 0.5 * Math.cos(Math.PI * w);
  const zPaw = -halfStride + 2 * halfStride * smooth;
  const rx = Math.asin(THREE.MathUtils.clamp(-zPaw / legHeight, -0.74, 0.74)) + Math.sin(Math.PI * w) * 0.14;
  const dy = clearHeight * Math.pow(Math.sin(Math.PI * w), 0.85);
  return { rx, dy };
}

function eyelidScaleSample(amount) {
  if (amount <= 0.015) return { sx: 0.0001, sy: 0.0001, sz: 0.0001 };
  return { sx: 1, sy: THREE.MathUtils.clamp(amount, 0.02, 1), sz: 1 };
}

function evalBarrelRollAngle(u) {
  if (u <= 0.10) return 0;
  if (u >= 0.90) return Math.PI * 2;
  const t = (u - 0.10) / 0.80;
  const smooth = t * t * t * (t * (t * 6 - 15) + 10);
  return smooth * Math.PI * 2;
}

// Sample on a disposable hierarchy, so exporting can't change the editor pose.
// Retain the authored rotations. Inverted poses also settle the neck.
function bakeGround(model, clips) {
  const copy = model.clone();
  const body = copy.getObjectByName('BodyRig');
  const head = copy.getObjectByName('HeadRig');
  const lift = createFloorProbe(copy);
  const mixer = new THREE.AnimationMixer(copy);
  for (const clip of Object.values(clips)) {
    const track = clip.tracks.find((t) => t.name === 'BodyRig.position');
    if (!track) continue;
    const times = [];
    const values = [];
    // Sample between authored keys to catch the arcs of the ears and paws.
    const fast = [clips.roll, clips.shakeoff, clips.beg, clips.happy, clips.dig].includes(clip);
    const steps = (track.times.length - 1) * (fast ? 4 : 2);
    if (clip === clips.roll || clip === clips.belly || clip === clips.playdead) {
      // Bake the tuck first so ground sampling sees the interpolated neck
      // that a glTF player uses, including halfway between two keys.
      const pose = mixer.clipAction(clip).play();
      const headTimes = [], headValues = [];
      for (let i = 0; i <= steps; i++) {
        const t = clip.duration * i / steps;
        mixer.setTime(t);
        head.position.fromArray(head.userData.restPos);
        lift(true);
        headTimes.push(t);
        headValues.push(...head.position.toArray());
      }
      head.position.fromArray(head.userData.restPos);
      pose.stop();
      mixer.uncacheClip(clip);
      const headTrack = new THREE.VectorKeyframeTrack('HeadRig.position', headTimes, headValues);
      const headIdx = clip.tracks.findIndex((t) => t.name === 'HeadRig.position');
      if (headIdx >= 0) clip.tracks[headIdx] = headTrack;
      else clip.tracks.push(headTrack);
    }
    const action = mixer.clipAction(clip).play();
    const heights = [];
    const sub = fast ? 6 : 2;
    for (let i = 0; i <= steps * sub; i++) {
      const t = clip.duration * i / (steps * sub);
      mixer.setTime(t);
      const y = body.position.y + lift();
      heights.push(y);
      if (i % sub) continue;
      times.push(t);
      values.push(body.position.x, y, body.position.z);
    }
    // Root translation interpolates linearly while an ear or a tail sweeps
    // an arc. Its lowest point can switch corners well before the midpoint.
    for (let i = 0; i < steps; i++) {
      const start = heights[i * sub], end = heights[(i+1) * sub];
      let error = 0;
      for (let k = 1; k < sub; k++) {
        const chord = THREE.MathUtils.lerp(start, end, k / sub);
        error = Math.max(error, heights[i * sub + k] - chord);
      }
      if (error <= 1e-8) continue;
      for (const key of [i, i + 1]) {
        const y = key * 3 + 1;
        values[y] = Math.max(values[y], heights[key * sub] + error * 1.05);
      }
    }
    const end = values.length - 2;
    values[1] = values[end] = Math.max(values[1], values[end]);
    action.stop();
    mixer.uncacheClip(clip);
    clip.tracks[clip.tracks.indexOf(track)] = new THREE.VectorKeyframeTrack(track.name, times, values);
  }
}

// Photo previews request a single clip. Exporters receive the complete set.
export function buildDogAnimations(model, only = null) {
  const meta = model.userData.rigMeta ?? {
    legHeight: 4,
    frontLegZ: 3,
    backLegZ: -3,
    backHeight: 5.5,
    halfWidth: 3,
    muzzleDepth: 3,
    ears: 'upright',
    tail: 'long',
  };
  const {
    legHeight,
    muzzleDepth = 3,
    ears,
    habits,
  } = meta;
  const isFloppy = ears === 'floppy' || ears === 'long-floppy';
  const earSign = isFloppy ? 1 : -1;
  const earFwdSign = isFloppy ? -1 : 1;
  const fit = poseFit(meta);
  const { tempo = 1, attention = .065, wag = 1 } = meta.character ?? {};
  const tailScale = fit.wag * wag;
  const jawOpenUnit = THREE.MathUtils.clamp(0.60 / (muzzleDepth + 0.25), 0.14, 0.34);
  const previewTongue = habits?.previewTongue ?? 0.66;

  const body = findBone(model, 'BodyRig');
  const head = findBone(model, 'HeadRig');
  const jaw = findBone(model, 'JawRig');
  const tongue = findBone(model, 'TongueRig');
  const tongueSegs = TONGUE_SEG_NAMES.map((name) => findBone(model, name));
  const eyelidL = findBone(model, 'EyelidL');
  const eyelidR = findBone(model, 'EyelidR');
  const earL = findBone(model, 'EarL');
  const earR = findBone(model, 'EarR');
  const tailRig = findBone(model, 'TailRig');
  const legFL = findBone(model, 'LegFL');
  const legFR = findBone(model, 'LegFR');
  const legBL = findBone(model, 'LegBL');
  const legBR = findBone(model, 'LegBR');

  const { sitAlpha, sitDrop, sitHindTuck: hindTuck } = fit;

  const clips = {};

  // 1. Idle
  if (!only || only === 'idle') {
    const tracks = [];
    const dur = 3.2/tempo;
    const steps = 72;
    const firstEar = attention > 0 ? .22 : .68;
    const secondEar = .9 - firstEar;
    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.sin(u * Math.PI * 2) * 0.12,
      rx: Math.sin(u * Math.PI * 2) * 0.014,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: Math.sin(u * Math.PI * 2) * 0.036,
      ry: Math.sin(u * Math.PI * 2) * 0.055,
      rz: Math.sin(u * Math.PI * 2 - .5) * attention,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.54, 0.045)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const tw = pulse(u,firstEar,.077);
      return { rz: earSign * tw * 0.22, rx: tw * 0.08 };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const tw = pulse(u,secondEar,.077);
      return { rz: -earSign * tw * 0.22, rx: tw * 0.08 };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 6) * 0.30 * tailScale,
      rz: Math.sin(u * Math.PI * 6) * 0.08 * tailScale,
    }));
    clips.idle = new THREE.AnimationClip('Idle', dur, tracks);
  }

  // 2. Walk
  if (!only || only === 'walk') {
    const tracks = [];
    const dur = .88 / Math.sqrt(tempo);
    const steps = 32;
    const halfStride = legHeight * 0.34;
    const stanceFrac = 0.58;
    const clearH = Math.min(legHeight * 0.30, 0.24 + legHeight * 0.09);
    const bob = Math.min(0.34, 0.14 + legHeight * 0.035);

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.abs(Math.sin(u * Math.PI * 2)) * bob,
      rz: Math.sin(u * Math.PI * 2) * 0.032,
      ry: Math.sin(u * Math.PI * 2) * 0.022,
      rx: Math.cos(u * Math.PI * 4) * 0.022,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -Math.abs(Math.sin(u * Math.PI * 2)) * 0.05 + 0.025,
      ry: Math.sin(u * Math.PI * 2) * 0.04,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: earSign * Math.abs(Math.sin(u * Math.PI * 2)) * (isFloppy ? 0.20 : 0.09),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: -earSign * Math.abs(Math.sin(u * Math.PI * 2)) * (isFloppy ? 0.20 : 0.09),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 4) * 0.32 * tailScale,
      rx: Math.sin(u * Math.PI * 2) * 0.10 * tailScale,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => evalAsymGaitLeg(u, 0.00, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFL, dur, steps, (u) => evalAsymGaitLeg(u, 0.24, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legBR, dur, steps, (u) => evalAsymGaitLeg(u, 0.50, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFR, dur, steps, (u) => evalAsymGaitLeg(u, 0.74, halfStride, legHeight, stanceFrac, clearH));
    clips.walk = new THREE.AnimationClip('Walk', dur, tracks);
  }

  // 3. Run
  if (!only || only === 'run') {
    const tracks = [];
    const dur = .54 / Math.sqrt(tempo);
    const steps = 28;
    const halfStride = legHeight * 0.54;
    const stanceFrac = 0.39;
    const clearH = Math.min(legHeight * 0.34, 0.28 + legHeight * 0.11);
    const hop = Math.min(0.92, 0.38 + legHeight * 0.09);

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.max(0, Math.sin((u - 0.08) * Math.PI * 2)) * hop,
      rx: Math.sin((u + 0.18) * Math.PI * 2) * 0.14,
      rz: Math.sin(u * Math.PI * 2) * 0.024,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -Math.sin((u + 0.18) * Math.PI * 2) * 0.09 + 0.04,
      dy: Math.cos(u * Math.PI * 2) * 0.09,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: -0.20,
      rz: earSign * Math.max(0, Math.sin(u * Math.PI * 2)) * (isFloppy ? 0.32 : 0.13),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: -0.20,
      rz: -earSign * Math.max(0, Math.sin(u * Math.PI * 2)) * (isFloppy ? 0.32 : 0.13),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 4) * 0.26 * tailScale,
      rx: Math.sin(u * Math.PI * 2) * 0.16 * tailScale,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => evalAsymGaitLeg(u, 0.00, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legBR, dur, steps, (u) => evalAsymGaitLeg(u, 0.14, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFL, dur, steps, (u) => evalAsymGaitLeg(u, 0.50, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFR, dur, steps, (u) => evalAsymGaitLeg(u, 0.64, halfStride, legHeight, stanceFrac, clearH));
    clips.run = new THREE.AnimationClip('Run', dur, tracks);
  }

  // 4. Sit
  if (!only || only === 'sit') {
    const tracks = [];
    const dur = 2.6;
    const steps = 30;
    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: sitDrop + Math.sin(u * Math.PI * 2) * 0.08,
      rx: -sitAlpha,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: sitAlpha * 0.92 + Math.sin(u * Math.PI * 2) * 0.035,
      rz: 0.08 * Math.sin(u * Math.PI * 2),
      ry: 0.065 * Math.sin(u * Math.PI * 2),
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.48, 0.05)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({ rz: earSign * pulse(u, 0.32, 0.11) * 0.22 }));
    sampleBone(tracks, earR, dur, steps, (u) => ({ rz: -earSign * pulse(u, 0.68, 0.11) * 0.22 }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.sitTail,
      ry: Math.sin(u * Math.PI * 6) * 0.36 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: sitAlpha }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: sitAlpha }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: hindTuck, ry: fit.sitSplay }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: hindTuck, ry: -fit.sitSplay }));
    clips.sit = new THREE.AnimationClip('Sit', dur, tracks);
    bakeSeatedPose(model,clips.sit,steps,'sit');
  }

  // 5. Pant (breed-aware: mouth-only pant for Shiba/Poodle/Sighthound/Dachshund, gentle tongue drape for others)
  if (!only || only === 'pant') {
    const tracks = [];
    const dur = 2.0;
    const steps = 40;
    const flatDrop = muzzleDepth <= 1 ? -0.05 : 0;
    const over = THREE.MathUtils.clamp(previewTongue, 0, 1);
    const openBase = over > 0.05 ? 0.84 : 0.68;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.sin(u * Math.PI * 12) * 0.06,
      rx: Math.sin(u * Math.PI * 12) * 0.014,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -Math.sin(u * Math.PI * 12) * 0.018,
      rz: Math.sin(u * Math.PI * 2) * 0.06,
      ry: Math.sin(u * Math.PI * 2) * 0.04,
    }));
    sampleBone(tracks, jaw, dur, steps, (u) => {
      const asym = Math.sin(u * Math.PI * 12) + 0.22 * Math.sin(u * Math.PI * 24);
      const rx = (openBase + 0.12 * asym) * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return {
        dy: flatDrop,
        dz: -0.10 * open01,
        sx: 1 - 0.085 * open01,
        sy: 1,
        sz: 1,
        rx,
      };
    });
    const evalPantTongue = (u) => evalTonguePose({
      muzzleDepth,
      over,
      mode: 'drape',
      pantPhase: (u * 6) % 1,
      pantStrength: 1,
      sideDir: 1,
      sideSway: Math.sin(u * Math.PI * 2) * 0.06,
    });
    sampleBone(tracks, tongue, dur, steps, (u) => evalPantTongue(u).root);
    for (let k = 0; k < tongueSegs.length; k++) {
      sampleBone(tracks, tongueSegs[k], dur, steps, (u) => evalPantTongue(u).segs[k]);
    }
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.52, 0.06)));
    }
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 12) * 0.36 * tailScale,
    }));
    clips.pant = new THREE.AnimationClip('Pant', dur, tracks);
  }

  // 6. Shake (weight-shifted sit + extending left front paw with closed mouth)
  if (!only || only === 'shake') {
    const tracks = [];
    const dur = 2.2;
    const steps = 32;
    sampleBone(tracks, body, dur, steps, (u) => ({
      dx: -0.24,
      dy: sitDrop * 0.92 + Math.sin(u * Math.PI * 2) * 0.06,
      rx: -sitAlpha * 0.92,
      ry: 0.05,
      rz: 0.095,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: sitAlpha * 0.85,
      ry: 0.07,
      rz: -0.12 + Math.sin(u * Math.PI * 2) * 0.04,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.45, 0.055)));
    }
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.sitTail * 0.92,
      ry: Math.sin(u * Math.PI * 8) * 0.44 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({
      dy: 0.30,
      rx: -0.84 + Math.sin(u * Math.PI * 4) * 0.11,
      rz: -0.15,
    }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: sitAlpha * 0.92, rz: -0.08 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: hindTuck * 0.92, ry: fit.sitSplay * 0.92 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: hindTuck * 0.92, ry: -fit.sitSplay * 0.92 }));
    clips.shake = new THREE.AnimationClip('Shake', dur, tracks);
    bakeSeatedPose(model,clips.shake,steps,'shake');
  }

  // 6b. BegHug ("求抱抱 / 撒娇" — rear up on planted hind legs, airplane ears, pleading head tilt & clasping paws)
  if (!only || only === 'beg') {
    const tracks = [];
    const dur = 1.8;
    const steps = 36;
    const { begTheta, begDrop, begHindRx } = fit;

    sampleBone(tracks, body, dur, steps, (u) => {
      const sway = Math.sin(u * Math.PI * 2);
      const bounce = Math.max(0, Math.sin(u * Math.PI * 4)) * 0.16;
      return {
        dx: sway * 0.16,
        dy: begDrop + bounce,
        rx: -(begTheta + Math.sin(u * Math.PI * 4) * 0.035),
        ry: sway * 0.11,
        rz: Math.cos(u * Math.PI * 2) * 0.065,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: begTheta * 0.72,
      rz: Math.sin(u * Math.PI * 2) * 0.14,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(0.14 + pulse(u, 0.5, 0.06) * 0.85));
    }
    sampleBone(tracks, earL, dur, steps, () => ({
      rx: -0.26,
      rz: earSign * (isFloppy ? 0.22 : -0.36),
    }));
    sampleBone(tracks, earR, dur, steps, () => ({
      rx: -0.26,
      rz: -earSign * (isFloppy ? 0.22 : -0.36),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.begTail,
      ry: Math.sin(u * Math.PI * 12) * 0.50 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({
      dy: 0.26,
      rx: -0.46 + Math.sin(u * Math.PI * 4) * 0.24,
      rz: -(0.21 + Math.sin(u * Math.PI * 4) * 0.05),
    }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({
      dy: 0.26,
      rx: -0.46 + Math.sin(u * Math.PI * 4 + 0.42) * 0.24,
      rz: 0.21 + Math.sin(u * Math.PI * 4) * 0.05,
    }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: begHindRx, rz: 0.14 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: begHindRx, rz: -0.14 }));
    clips.beg = new THREE.AnimationClip('BegHug', dur, tracks);
  }

  // 7. BellyUp (lying comfortably on back with exposed tummy & playful wiggling paws)
  if (!only || only === 'belly') {
    const tracks = [];
    const dur = 2.4;
    const steps = 36;
    sampleBone(tracks, body, dur, steps, (u) => {
      const phi = -2.54 + Math.sin(u * Math.PI * 4) * 0.055;
      return {
        dx: -Math.sin(phi * 0.5) * 0.65,
        dy: -legHeight,
        rz: phi,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: 0.46 + Math.sin(u * Math.PI * 2) * 0.04,
      rz: Math.sin(u * Math.PI * 4) * 0.05,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => eyelidScaleSample(0.36));
    }
    sampleBone(tracks, earL, dur, steps, () => ({ rx: fit.rollEar, rz: 0.26 }));
    sampleBone(tracks, earR, dur, steps, () => ({ rx: fit.rollEar, rz: -0.26 }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.rollTail,
      ry: Math.sin(u * Math.PI * 8) * 0.08 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({
      dy: 0.18, rx: 0.44 + Math.sin(u * Math.PI * 6) * 0.15, rz: 0.16,
    }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({
      dy: 0.18, rx: 0.44 - Math.sin(u * Math.PI * 6) * 0.15, rz: -0.16,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({
      dy: 0.12, rx: -0.34 + Math.sin(u * Math.PI * 6 + 0.9) * 0.24, rz: 0.24,
    }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({
      dy: 0.12, rx: -0.34 - Math.sin(u * Math.PI * 6 + 0.9) * 0.24, rz: -0.24,
    }));
    clips.belly = new THREE.AnimationClip('BellyUp', dur, tracks);
  }

  // 8. RollOver (smooth 360 barrel roll on floor with clean upright settle)
  if (!only || only === 'roll') {
    const tracks = [];
    const dur = 1.45;
    const steps = 40;
    sampleBone(tracks, body, dur, steps, (u) => {
      const phi = -evalBarrelRollAngle(u);
      const env = u < 0.12
        ? Math.sin((u / 0.12) * (Math.PI / 2))
        : (u > 0.86 ? Math.cos(((u - 0.86) / 0.14) * (Math.PI / 2)) : 1);
      return {
        dx: (0.5 - 0.5 * Math.cos(phi)) * 0.62 * env,
        dy: -legHeight * env,
        rz: phi,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const phi = -evalBarrelRollAngle(u);
      const upside = Math.max(0, -Math.cos(phi));
      return { rx: upside * 0.46 };
    });
    for (const ear of [earL, earR]) {
      sampleBone(tracks, ear, dur, steps, (u) => ({
        rx: fit.rollEar * rollFold(evalBarrelRollAngle(u)),
      }));
    }
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.rollTail * rollFold(evalBarrelRollAngle(u)),
      ry: Math.sin(u * Math.PI * 6) * 0.34 * tailScale * (1 - 0.8 * rollFold(evalBarrelRollAngle(u))),
    }));
    for (const [leg, side, isF] of [[legFL, 1, true], [legFR, -1, true], [legBL, 1, false], [legBR, -1, false]]) {
      sampleBone(tracks, leg, dur, steps, (u) => {
        const env = u < 0.12
          ? Math.sin((u / 0.12) * (Math.PI / 2))
          : (u > 0.86 ? Math.cos(((u - 0.86) / 0.14) * (Math.PI / 2)) : 1);
        const pad = Math.sin(u * Math.PI * 4 + (side > 0 ? 0 : Math.PI)) * 0.18 * env;
        return {
          dy: 0.22 * env,
          rx: ((isF ? -1.18 : 1.18) + pad) * env,
          rz: side * 0.14 * env,
        };
      });
    }
    clips.roll = new THREE.AnimationClip('RollOver', dur, tracks);
  }

  // 9. Grab
  if (!only || only === 'grab') {
    const tracks = [];
    const dur = 2.4;
    const steps = 32;
    const grabLift = Math.min(2.1, 0.88 + legHeight * 0.22);

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: grabLift + Math.sin(u * Math.PI * 2) * 0.10,
      rx: -0.23 + Math.cos(u * Math.PI * 2) * 0.06,
      rz: Math.sin(u * Math.PI * 2) * 0.08,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: 0.21 - Math.cos(u * Math.PI * 2) * 0.04,
      rz: Math.sin(u * Math.PI * 2) * 0.06,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.36, 0.05)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({ rx: -0.10, rz: earSign * 0.10 + Math.sin(u * Math.PI * 2) * 0.05 }));
    sampleBone(tracks, earR, dur, steps, (u) => ({ rx: -0.10, rz: -earSign * 0.10 + Math.sin(u * Math.PI * 2) * 0.05 }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.28 * tailScale,
      ry: -Math.sin(u * Math.PI * 2) * 0.18 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({
      rx: 0.23 + Math.cos(u * Math.PI * 2) * 0.09 + Math.sin(u * Math.PI * 6) * 0.12,
      rz: 0.095 + Math.sin(u * Math.PI * 2) * 0.09,
    }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({
      rx: 0.23 + Math.cos(u * Math.PI * 2) * 0.09 - Math.sin(u * Math.PI * 6) * 0.12,
      rz: -0.095 + Math.sin(u * Math.PI * 2) * 0.09,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({
      rx: 0.39 + Math.cos(u * Math.PI * 2) * 0.12 + Math.sin(u * Math.PI * 6 + 0.7) * 0.10,
      rz: 0.085 + Math.sin(u * Math.PI * 2) * 0.10,
    }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({
      rx: 0.39 + Math.cos(u * Math.PI * 2) * 0.12 - Math.sin(u * Math.PI * 6 + 0.7) * 0.10,
      rz: -0.085 + Math.sin(u * Math.PI * 2) * 0.10,
    }));
    clips.grab = new THREE.AnimationClip('Grab', dur, tracks);
  }

  // 10. Happy
  if (!only || only === 'happy') {
    const tracks = [];
    const dur = 0.96;
    const steps = 28;
    const crouchDepth = Math.min(0.85, legHeight * 0.22);
    const jumpPeak = Math.min(2.6, 1.45 + legHeight * 0.20);

    function hopProfile(u) {
      if (u < 0.22) {
        const p = Math.sin((u / 0.22) * Math.PI);
        return { dy: -crouchDepth * p, air: 0, crouch: p };
      }
      if (u < 0.78) {
        const p = Math.sin(((u - 0.22) / 0.56) * Math.PI);
        return { dy: jumpPeak * p, air: p, crouch: 0 };
      }
      const p = Math.sin(((u - 0.78) / 0.22) * Math.PI);
      return { dy: -crouchDepth * 0.65 * p, air: 0, crouch: p * 0.65 };
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const { dy, air, crouch } = hopProfile(u);
      return { dy, rx: -air * 0.16 + crouch * 0.12, rz: Math.sin(u * Math.PI * 4) * 0.04 };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const { air, crouch } = hopProfile(u);
      return { rx: -air * 0.14 + crouch * 0.10, rz: Math.sin(u * Math.PI * 2) * 0.08 };
    });
    sampleBone(tracks, earL, dur, steps, (u) => ({ rz: earSign * hopProfile(u).air * (isFloppy ? 0.42 : 0.20) }));
    sampleBone(tracks, earR, dur, steps, (u) => ({ rz: -earSign * hopProfile(u).air * (isFloppy ? 0.42 : 0.20) }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 8) * 0.48 * tailScale,
      rx: Math.sin(u * Math.PI * 2) * 0.14 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({ rx: -hopProfile(u).air * 0.56 + hopProfile(u).crouch * 0.25 }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({ rx: -hopProfile(u).air * 0.44 + hopProfile(u).crouch * 0.25 }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: hopProfile(u).air * 0.46 - hopProfile(u).crouch * 0.25 }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: hopProfile(u).air * 0.36 - hopProfile(u).crouch * 0.25 }));
    clips.happy = new THREE.AnimationClip('Happy', dur, tracks);
  }

  // 11. Sleep
  if (!only || only === 'sleep') {
    const tracks = [];
    const dur = 3.6;
    const steps = 32;
    const lieDrop = fit.sleepDrop;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: lieDrop + Math.sin(u * Math.PI * 2) * 0.15,
      rx: 0.04 + Math.sin(u * Math.PI * 2) * 0.015,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      dy: -0.35 + Math.sin(u * Math.PI * 2) * 0.08,
      rx: fit.sleepDip + Math.sin(u * Math.PI * 2) * 0.03,
      rz: 0.14,
      ry: -0.06,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => ({ sx: 1, sy: 1, sz: 1 }));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: earSign * (isFloppy ? 0.18 : -0.14) + earSign * pulse(u, 0.42, 0.10) * 0.14,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: -earSign * (isFloppy ? 0.18 : -0.14) - earSign * pulse(u, 0.42, 0.10) * 0.14,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.18,
      ry: pulse(u, 0.72, 0.14) * 0.20 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: -1.61, rz: 0.08 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: -1.61, rz: -0.08 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: 1.52, rz: 0.10 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: 1.52, rz: -0.10 }));
    clips.sleep = new THREE.AnimationClip('Sleep', dur, tracks);
  }

  // 12. Eat
  if (!only || only === 'eat') {
    const tracks = [];
    const dur = 0.8;
    const steps = 20;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: -Math.min(0.45, legHeight * 0.12) + Math.sin(u * Math.PI * 4) * 0.08,
      rx: (0.12 + Math.sin(u * Math.PI * 4) * 0.03) * fit.eatDip,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: (0.36 + Math.sin(u * Math.PI * 4) * 0.16) * fit.eatDip,
      ry: Math.sin(u * Math.PI * 2) * 0.08,
    }));
    sampleBone(tracks, jaw, dur, steps, (u) => {
      const rx = (0.14 + 0.92 * Math.abs(Math.sin(u * Math.PI * 4))) * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return { dz: -0.10 * open01, sx: 1 - 0.085 * open01, sy: 1, sz: 1, rx };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => eyelidScaleSample(0.38));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rz: earSign * Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.24 : 0.12),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rz: -earSign * Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.24 : 0.12),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      ry: Math.sin(u * Math.PI * 6) * 0.48 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: -0.12 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: -0.12 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: 0.08 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: 0.08 }));
    clips.eat = new THREE.AnimationClip('Eat', dur, tracks);
  }

  // 13. Bow ("伸懒腰" — Play Bow / Stretch: chest low, forelegs extended forward, rump high, rapid happy wag)
  if (!only || only === 'bow') {
    const tracks = [];
    const dur = 2.4;
    const steps = 36;
    const { bowAlpha, bowDrop, bowFrontRx, bowHindRx, bowTail } = fit;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: bowDrop + Math.sin(u * Math.PI * 2) * 0.08,
      rx: bowAlpha + Math.sin(u * Math.PI * 2) * 0.025,
      rz: Math.sin(u * Math.PI * 4) * 0.024,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: -bowAlpha * 1.12 - 0.14 + Math.sin(u * Math.PI * 2) * 0.04,
      ry: Math.sin(u * Math.PI * 2) * 0.08,
      rz: Math.sin(u * Math.PI * 2) * 0.06,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.38, 0.05) + pulse(u, 0.76, 0.05)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: earFwdSign * 0.08,
      rz: earSign * (Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.18 : 0.08)),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: earFwdSign * 0.08,
      rz: -earSign * (Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.18 : 0.08)),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: bowTail,
      ry: Math.sin(u * Math.PI * 14) * 0.48 * tailScale,
      rz: Math.sin(u * Math.PI * 14) * 0.14 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({ rx: bowFrontRx - Math.sin(u * Math.PI * 2) * 0.04, rz: 0.08 }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({ rx: bowFrontRx - Math.sin(u * Math.PI * 2) * 0.04, rz: -0.08 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: bowHindRx, rz: 0.06 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: bowHindRx, rz: -0.06 }));
    clips.bow = new THREE.AnimationClip('PlayBow', dur, tracks);
  }

  // 14. ShakeOff ("甩毛" — high-frequency head roll wave propagating half-beat later to torso, ears & tail)
  if (!only || only === 'shakeoff') {
    const tracks = [];
    const dur = 1.5;
    const steps = 64;
    const shakeCycles = 7;

    function shakeState(u) {
      const env = windowEnv(u, 0.06, 0.16, 0.80, 0.92);
      const brace = windowEnv(u, 0.02, 0.12, 0.84, 0.96);
      const phase = u * Math.PI * 2 * shakeCycles;
      return { env, brace, phase };
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const { env, brace, phase } = shakeState(u);
      const bodyWave = Math.sin(phase - 1.05);
      return {
        dx: bodyWave * 0.20 * env,
        dy: -Math.min(0.26, legHeight * 0.08) * brace + Math.abs(bodyWave) * 0.09 * env,
        rx: 0.06 * brace,
        rz: bodyWave * 0.34 * env,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const { env, brace, phase } = shakeState(u);
      return {
        rx: 0.16 * brace,
        ry: Math.sin(phase - 0.3) * 0.15 * env,
        rz: Math.sin(phase) * 0.54 * env,
      };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => {
        const { brace } = shakeState(u);
        return eyelidScaleSample(Math.max(0.84 * brace, pulse(u, 0.95, 0.04)));
      });
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const { env, phase } = shakeState(u);
      const fling = Math.sin(phase - 1.45) * (isFloppy ? 0.66 : 0.36) * env;
      return {
        rx: -earFwdSign * 0.14 * env,
        rz: earSign * 0.24 * env + fling,
      };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const { env, phase } = shakeState(u);
      const fling = Math.sin(phase - 1.45) * (isFloppy ? 0.66 : 0.36) * env;
      return {
        rx: -earFwdSign * 0.14 * env,
        rz: -earSign * 0.24 * env + fling,
      };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => {
      const { env, phase } = shakeState(u);
      const whip = Math.sin(phase - 2.1);
      return {
        rx: 0.10 * env,
        ry: whip * 0.64 * tailScale * env,
        rz: whip * 0.26 * tailScale * env,
      };
    });
    for (const [leg, side, isF] of [[legFL, 1, true], [legFR, -1, true], [legBL, 1, false], [legBR, -1, false]]) {
      sampleBone(tracks, leg, dur, steps, (u) => {
        const { env, brace, phase } = shakeState(u);
        const bodyRz = Math.sin(phase - 1.05) * 0.34 * env;
        return {
          rx: (isF ? -0.10 : 0.10) * brace,
          rz: side * 0.10 * brace - bodyRz * 0.55,
        };
      });
    }
    clips.shakeoff = new THREE.AnimationClip('ShakeOff', dur, tracks);
  }

  // 15. Tilt ("歪头杀" — alert stance, slow deep head tilt left + asymmetric ear perk + blink, then switch right)
  if (!only || only === 'tilt') {
    const tracks = [];
    const dur = 3.6;
    const steps = 48;

    sampleBone(tracks, body, dur, steps, (u) => {
      const tilt = evalTiltCurve(u);
      return {
        dy: Math.sin(u * Math.PI * 2) * 0.09,
        rx: -0.025 + Math.sin(u * Math.PI * 2) * 0.012,
        rz: tilt * 0.045,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const tilt = evalTiltCurve(u);
      return {
        rx: -0.05 + Math.sin(u * Math.PI * 2) * 0.02,
        ry: -tilt * 0.11,
        rz: tilt * 0.46 + Math.sin(u * Math.PI * 4) * 0.02,
      };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(
        Math.max(pulse(u, 0.28, 0.042), pulse(u, 0.72, 0.042)),
      ));
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const tilt = evalTiltCurve(u);
      // When tilted right (tilt > 0), left ear is higher & perks up sharply; when tilted left, relaxes slightly outward.
      const perk = Math.max(0, tilt);
      const relax = Math.max(0, -tilt);
      return {
        rx: earFwdSign * (perk * 0.16 - relax * 0.08),
        rz: earSign * (-perk * (isFloppy ? 0.16 : 0.22) + relax * (isFloppy ? 0.28 : 0.26)),
      };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const tilt = evalTiltCurve(u);
      const perk = Math.max(0, -tilt);
      const relax = Math.max(0, tilt);
      return {
        rx: earFwdSign * (perk * 0.16 - relax * 0.08),
        rz: -earSign * (-perk * (isFloppy ? 0.16 : 0.22) + relax * (isFloppy ? 0.28 : 0.26)),
      };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.14,
      ry: Math.sin(u * Math.PI * 6) * 0.22 * tailScale,
    }));
    clips.tilt = new THREE.AnimationClip('HeadTilt', dur, tracks);
  }

  // 16. Bark ("汪汪" — brief forward bounce/lunge, rhythmic double-bark JawRig open/close, alert tail twitch)
  if (!only || only === 'bark') {
    const tracks = [];
    const dur = 1.8;
    const steps = 48;

    function barkProfile(u) {
      const ant = Math.min(1, pulse(u, 0.13, 0.07) + pulse(u, 0.41, 0.07));
      const burst = Math.min(1, pulse(u, 0.22, 0.10) + pulse(u, 0.50, 0.10));
      return { ant, burst };
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const { ant, burst } = barkProfile(u);
      return {
        dy: -Math.min(0.22, legHeight * 0.07) * ant + Math.min(0.42, 0.22 + legHeight * 0.04) * burst + Math.sin(u * Math.PI * 2) * 0.05,
        dz: -0.10 * ant + 0.34 * burst,
        rx: 0.07 * ant - 0.18 * burst,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const { ant, burst } = barkProfile(u);
      return {
        dz: 0.16 * burst,
        rx: 0.08 * ant - 0.22 * burst,
        rz: Math.sin(u * Math.PI * 2) * 0.03,
      };
    });
    sampleBone(tracks, jaw, dur, steps, (u) => {
      const { burst } = barkProfile(u);
      const rx = 1.18 * burst * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return { dz: -0.10 * open01, sx: 1 - 0.085 * open01, sy: 1, sz: 1, rx };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(
        Math.max(barkProfile(u).burst * 0.22, pulse(u, 0.80, 0.045)),
      ));
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const { burst } = barkProfile(u);
      return { rx: -earFwdSign * (0.16 + 0.14 * burst), rz: earSign * 0.12 * burst };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const { burst } = barkProfile(u);
      return { rx: -earFwdSign * (0.16 + 0.14 * burst), rz: -earSign * 0.12 * burst };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => {
      const { burst } = barkProfile(u);
      return {
        rx: 0.24 + 0.16 * burst,
        ry: (Math.sin(u * Math.PI * 10) * 0.16 + burst * 0.28 * Math.sin(u * Math.PI * 16)) * tailScale,
      };
    });
    sampleBone(tracks, legFL, dur, steps, (u) => {
      const { ant, burst } = barkProfile(u);
      return { dy: 0.18 * burst, rx: 0.10 * ant - 0.26 * burst };
    });
    sampleBone(tracks, legFR, dur, steps, (u) => {
      const { ant, burst } = barkProfile(u);
      return { dy: 0.18 * burst, rx: 0.10 * ant - 0.22 * burst };
    });
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: -0.08 * barkProfile(u).ant + 0.16 * barkProfile(u).burst }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: -0.08 * barkProfile(u).ant + 0.16 * barkProfile(u).burst }));
    clips.bark = new THREE.AnimationClip('Bark', dur, tracks);
  }

  // 17. Howl ("狼嚎" — seated/braced, head tilted steeply skyward, ears softly back, sustained open jaw & closed eyes)
  if (!only || only === 'howl') {
    const tracks = [];
    const dur = 3.4;
    const steps = 48;

    function howlEnv(u) {
      return windowEnv(u, 0.04, 0.20, 0.76, 0.94);
    }

    sampleBone(tracks, body, dur, steps, (u) => {
      const h = howlEnv(u);
      const pulseChest = Math.sin(u * Math.PI * 8) * 0.08 * h;
      return {
        dy: sitDrop * 0.92 + pulseChest + Math.sin(u * Math.PI * 2) * 0.05,
        rx: -sitAlpha * 0.92 - 0.05 * h - Math.sin(u * Math.PI * 8) * 0.015 * h,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const h = howlEnv(u);
      return {
        dy: 0.10 * h,
        dz: -0.14 * h,
        rx: sitAlpha * 0.92 - (0.28 + 0.60 * h) - Math.sin(u * Math.PI * 8) * 0.03 * h,
        rz: Math.sin(u * Math.PI * 4) * 0.03 * h,
      };
    });
    sampleBone(tracks, jaw, dur, steps, (u) => {
      const h = howlEnv(u);
      const rx = (0.14 + 0.84 * h + 0.08 * Math.sin(u * Math.PI * 10) * h) * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return { dz: -0.10 * open01, sx: 1 - 0.085 * open01, sy: 1, sz: 1, rx };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(0.16 + 0.84 * howlEnv(u)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const h = howlEnv(u);
      return { rx: -earFwdSign * (0.22 + 0.26 * h), rz: earSign * (0.18 * h) };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const h = howlEnv(u);
      return { rx: -earFwdSign * (0.22 + 0.26 * h), rz: -earSign * (0.18 * h) };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.sitTail * 0.92,
      ry: Math.sin(u * Math.PI * 2) * 0.12 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: sitAlpha * 0.92 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: sitAlpha * 0.92 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: hindTuck * 0.92, ry: fit.sitSplay * 0.92 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: hindTuck * 0.92, ry: -fit.sitSplay * 0.92 }));
    clips.howl = new THREE.AnimationClip('Howl', dur, tracks);
    bakeSeatedPose(model,clips.howl,steps,'howl');
  }

  // 18. Scratch ("挠痒" — tilted sit leaning right, head dipped to left hind paw rapid-pumping near ear base)
  if (!only || only === 'scratch') {
    const tracks = [];
    const dur = 1.6/Math.sqrt(tempo);
    const steps = 120;
    const { scratchAlpha, scratchDrop, scratchHindBraceRx, scratchHindRx, scratchReachZ, scratchSplay } = fit;
    const scratchCycles = 6;

    sampleBone(tracks, body, dur, steps, (u) => {
      const pump = Math.sin(u * Math.PI * 2 * scratchCycles);
      return {
        dx: -0.34,
        dy: scratchDrop + Math.abs(pump) * 0.05,
        rx: -scratchAlpha,
        ry: 0.06,
        rz: .043 + pump * .013,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const pump = Math.sin(u * Math.PI * 2 * scratchCycles);
      return {
        rx: scratchAlpha * .64 + .20 + pump * .03,
        ry: .61 + pump * .03,
        rz: -.49 + pump * .032,
      };
    });
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => eyelidScaleSample(.48));
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const pump = Math.sin(u * Math.PI * 2 * scratchCycles - 0.5);
      return {
        rx: -earFwdSign * 0.12,
        rz: earSign * (0.20 + pump * (isFloppy ? .108 : .13)),
      };
    });
    sampleBone(tracks, earR, dur, steps, () => ({
      rx: -earFwdSign * 0.06,
      rz: -earSign * 0.12,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.sitTail * 0.88,
      ry: Math.sin(u * Math.PI * 6) * 0.18 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, () => ({ rx: scratchAlpha + 0.08, rz: -0.10 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ rx: scratchAlpha, rz: -0.14 }));
    sampleBone(tracks, legBL, dur, steps, (u) => {
      const pump = Math.sin(u * Math.PI * 2 * scratchCycles);
      return {
        dy: Math.min(0.45, legHeight * 0.14),
        dz: scratchReachZ,
        rx: scratchHindRx + pump * .048,
        ry: scratchSplay,
        rz: 0.12,
      };
    });
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: scratchHindBraceRx, ry: -fit.sitSplay * 0.9 }));
    clips.scratch = new THREE.AnimationClip('ScratchEar', dur, tracks);
    bakeSeatedPose(model,clips.scratch,steps,'scratch');
  }

  // 19. Dig ("刨地" — front lowered, rump slightly raised, alternating rapid forepaw digging strokes)
  if (!only || only === 'dig') {
    const tracks = [];
    const dur = 0.84;
    const steps = 36;
    const { digAlpha, digDrop, digFrontLift } = fit;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: digDrop + Math.abs(Math.sin(u * Math.PI * 4)) * 0.10,
      rx: digAlpha + Math.sin(u * Math.PI * 4) * 0.04,
      rz: Math.sin(u * Math.PI * 4) * 0.05,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: 0.34 * fit.eatDip + 0.08 + Math.sin(u * Math.PI * 4) * 0.06,
      ry: Math.sin(u * Math.PI * 2) * 0.10,
      rz: -Math.sin(u * Math.PI * 4) * 0.04,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => eyelidScaleSample(0.22));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: earFwdSign * 0.10,
      rz: earSign * (0.10 + Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.28 : 0.12)),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: earFwdSign * 0.10,
      rz: -earSign * (0.10 + Math.abs(Math.sin(u * Math.PI * 4 + 0.5)) * (isFloppy ? 0.28 : 0.12)),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: fit.bowTail * 0.85,
      ry: Math.sin(u * Math.PI * 8) * 0.44 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => evalDigLeg(u * 2, 0.0, digAlpha, digFrontLift));
    sampleBone(tracks, legFR, dur, steps, (u) => evalDigLeg(u * 2, 0.5, digAlpha, digFrontLift));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: -digAlpha + 0.10, rz: 0.06 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: -digAlpha + 0.10, rz: -0.06 }));
    clips.dig = new THREE.AnimationClip('Dig', dur, tracks);
  }

  // 20. Spin ("追尾巴" — smooth 360° BodyRig yaw with zero wrap glitch, head looking toward rump, fast trot)
  if (!only || only === 'spin') {
    const tracks = [];
    const dur = 0.88;
    const steps = 48;
    const halfStride = legHeight * 0.36;
    const stanceFrac = 0.50;
    const clearH = Math.min(legHeight * 0.32, 0.24 + legHeight * 0.10);
    const bob = Math.min(0.28, 0.12 + legHeight * 0.03);

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: Math.abs(Math.sin(u * Math.PI * 4)) * bob,
      rx: Math.sin(u * Math.PI * 4) * 0.03,
      ry: -u * Math.PI * 2,
      rz: 0.075,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      rx: 0.08 + Math.sin(u * Math.PI * 4) * 0.03,
      ry: -0.82 + Math.sin(u * Math.PI * 4) * 0.08,
      rz: 0.14,
    }));
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: -earFwdSign * 0.12,
      rz: earSign * (0.10 + Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.24 : 0.10)),
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: -earFwdSign * 0.12,
      rz: -earSign * (0.10 + Math.abs(Math.sin(u * Math.PI * 4)) * (isFloppy ? 0.24 : 0.10)),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.16,
      ry: (-0.34 + Math.sin(u * Math.PI * 8) * 0.40) * tailScale,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => evalAsymGaitLeg((u * 2) % 1, 0.00, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFL, dur, steps, (u) => evalAsymGaitLeg((u * 2) % 1, 0.52, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legBR, dur, steps, (u) => evalAsymGaitLeg((u * 2) % 1, 0.50, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFR, dur, steps, (u) => evalAsymGaitLeg((u * 2) % 1, 0.02, halfStride, legHeight, stanceFrac, clearH));
    clips.spin = new THREE.AnimationClip('ChaseTail', dur, tracks);
  }

  // 21. Sniff ("嗅探" — torso pitched forward, head dipped low scanning left-right with slow creeping walk)
  if (!only || only === 'sniff') {
    const tracks = [];
    const dur = 1.7;
    const steps = 44;
    const halfStride = legHeight * 0.22;
    const stanceFrac = 0.66;
    const clearH = Math.min(legHeight * 0.20, 0.16 + legHeight * 0.06);
    const bob = Math.min(0.18, 0.08 + legHeight * 0.02);

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: -Math.min(0.28, legHeight * 0.08) + Math.abs(Math.sin(u * Math.PI * 2)) * bob,
      rx: fit.sniffAlpha + Math.cos(u * Math.PI * 4) * 0.018,
      ry: Math.sin(u * Math.PI * 2) * 0.04,
      rz: Math.sin(u * Math.PI * 2) * 0.024,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      dy: -0.18 * fit.eatDip,
      rx: 0.44 * fit.eatDip + 0.08 + Math.sin(u * Math.PI * 16) * 0.032,
      ry: Math.sin(u * Math.PI * 2) * 0.36,
      rz: Math.sin(u * Math.PI * 2) * 0.10,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(pulse(u, 0.62, 0.045)));
    }
    sampleBone(tracks, earL, dur, steps, (u) => ({
      rx: isFloppy ? 0.18 : 0.12,
      rz: earSign * (isFloppy ? 0.10 : 0.04) + Math.sin(u * Math.PI * 4) * 0.05,
    }));
    sampleBone(tracks, earR, dur, steps, (u) => ({
      rx: isFloppy ? 0.18 : 0.12,
      rz: -earSign * (isFloppy ? 0.10 : 0.04) + Math.sin(u * Math.PI * 4) * 0.05,
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => ({
      rx: 0.06,
      ry: Math.sin(u * Math.PI * 6) * 0.24 * tailScale,
    }));
    sampleBone(tracks, legBL, dur, steps, (u) => evalAsymGaitLeg(u, 0.00, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFL, dur, steps, (u) => {
      const g = evalAsymGaitLeg(u, 0.24, halfStride, legHeight, stanceFrac, clearH);
      return { rx: g.rx - fit.sniffAlpha, dy: g.dy + fit.sniffFrontLift };
    });
    sampleBone(tracks, legBR, dur, steps, (u) => evalAsymGaitLeg(u, 0.50, halfStride, legHeight, stanceFrac, clearH));
    sampleBone(tracks, legFR, dur, steps, (u) => {
      const g = evalAsymGaitLeg(u, 0.74, halfStride, legHeight, stanceFrac, clearH);
      return { rx: g.rx - fit.sniffAlpha, dy: g.dy + fit.sniffFrontLift };
    });
    clips.sniff = new THREE.AnimationClip('SniffGround', dur, tracks);
  }

  // 22. PlayDead ("装死" — side-lying flop rz ≈ -PI/2, brief leg stiffen then still, eyes closed, lolling tongue tip)
  if (!only || only === 'playdead') {
    const tracks = [];
    const dur = 3.4;
    const steps = 40;
    const flatDrop = muzzleDepth <= 1 ? -0.04 : 0;
    const over = 0.76;
    const playdeadTongue = evalTonguePose({
      muzzleDepth,
      over,
      mode: 'playdead',
      sideDir: 1,
    });

    sampleBone(tracks, body, dur, steps, (u) => {
      const stiff = pulse(u, 0.09, 0.08);
      return {
        dy: -legHeight + Math.sin(u * Math.PI * 2) * 0.015,
        rz: -Math.PI / 2 + stiff * 0.045,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const stiff = pulse(u, 0.09, 0.08);
      return {
        rx: 0.08 - stiff * 0.04,
        ry: -0.04,
        rz: 0.12,
      };
    });
    sampleBone(tracks, jaw, dur, steps, () => {
      const rx = 0.62 * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return { dy: flatDrop, dz: -0.10 * open01, sx: 1 - 0.085 * open01, sy: 1, sz: 1, rx };
    });
    sampleBone(tracks, tongue, dur, steps, () => playdeadTongue.root);
    for (let k = 0; k < tongueSegs.length; k++) {
      sampleBone(tracks, tongueSegs[k], dur, steps, () => playdeadTongue.segs[k]);
    }
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, () => ({ sx: 1, sy: 1, sz: 1 }));
    }
    // Floor-side EarL folds neatly up/back away from floor; top EarR drapes softly downward with gravity.
    sampleBone(tracks, earL, dur, steps, () => ({
      rx: isFloppy ? 0.52 : -0.78,
      rz: isFloppy ? -0.36 : 0.36,
    }));
    sampleBone(tracks, earR, dur, steps, () => ({
      rx: isFloppy ? 0.12 : -0.18,
      rz: isFloppy ? 0.22 : -0.28,
    }));
    sampleBone(tracks, tailRig, dur, steps, () => ({
      rx: fit.playdeadTail,
      ry: 0.14 * tailScale,
    }));
    sampleBone(tracks, legFL, dur, steps, (u) => ({ rx: -0.18 - 0.14 * pulse(u, 0.09, 0.08), rz: -0.08 }));
    sampleBone(tracks, legFR, dur, steps, (u) => ({ rx: 0.06 + 0.12 * pulse(u, 0.09, 0.08), rz: 0.10 }));
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: 0.16 + 0.12 * pulse(u, 0.09, 0.08), rz: -0.06 }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: -0.06 - 0.10 * pulse(u, 0.09, 0.08), rz: 0.12 }));
    clips.playdead = new THREE.AnimationClip('PlayDead', dur, tracks);
  }

  // 23. Sneeze ("打喷嚏" — slow inhale + squint -> sharp downward head snap + body recoil + ears flung forward -> nose lick)
  if (!only || only === 'sneeze') {
    const tracks = [];
    const dur = 2.4;
    const steps = 60;

    const sneezePitch = 0.14 * fit.eatDip;
    const sneezeFrontLift = Math.min(legHeight * 0.30, (meta.frontLegZ - meta.backLegZ) * Math.sin(sneezePitch));
    sampleBone(tracks, body, dur, steps, (u) => {
      const { inhale, snap } = evalSneezeCurves(u);
      return {
        dy: 0.14 * inhale - Math.min(0.36, legHeight * 0.12) * snap + Math.sin(u * Math.PI * 2) * 0.03,
        dz: -0.16 * inhale - 0.30 * snap,
        rx: -0.09 * inhale + sneezePitch * snap,
      };
    });
    sampleBone(tracks, head, dur, steps, (u) => {
      const { inhale, tremble, snap, recover } = evalSneezeCurves(u);
      return {
        dz: -0.14 * inhale + 0.34 * snap,
        rx: -0.34 * inhale + 0.56 * fit.eatDip * snap + tremble * 0.03,
        rz: tremble * 0.04 + recover * 0.12,
      };
    });
    sampleBone(tracks, jaw, dur, steps, (u) => {
      const { inhale, snap, lick } = evalSneezeCurves(u);
      const rx = (0.34 * inhale + 0.84 * snap + 0.50 * lick) * jawOpenUnit;
      const open01 = THREE.MathUtils.clamp(rx / jawOpenUnit, 0, 1);
      return { dz: -0.10 * open01, sx: 1 - 0.085 * open01, sy: 1, sz: 1, rx };
    });
    const evalSneezeTongue = (u) => {
      const { lick } = evalSneezeCurves(u);
      if (lick <= 0.02) return null;
      return evalTonguePose({
        muzzleDepth,
        mode: 'lick',
        lickEnv: lick,
        lickU: THREE.MathUtils.clamp((u - 0.69) / 0.18, 0, 1),
      });
    };
    sampleBone(tracks, tongue, dur, steps, (u) => {
      const p = evalSneezeTongue(u);
      return p ? p.root : { sx: 0.0001, sy: 0.0001, sz: 0.0001 };
    });
    for (let k = 0; k < tongueSegs.length; k++) {
      sampleBone(tracks, tongueSegs[k], dur, steps, (u) => {
        const p = evalSneezeTongue(u);
        return p ? p.segs[k] : {};
      });
    }
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => {
        const { inhale, snap } = evalSneezeCurves(u);
        return eyelidScaleSample(Math.max(0.88 * inhale, snap, pulse(u, 0.90, 0.04)));
      });
    }
    sampleBone(tracks, earL, dur, steps, (u) => {
      const { inhale, snap, recover } = evalSneezeCurves(u);
      return {
        rx: -earFwdSign * 0.24 * inhale + earFwdSign * 0.48 * snap,
        rz: earSign * (0.28 * snap) + recover * 0.18,
      };
    });
    sampleBone(tracks, earR, dur, steps, (u) => {
      const { inhale, snap, recover } = evalSneezeCurves(u);
      return {
        rx: -earFwdSign * 0.24 * inhale + earFwdSign * 0.48 * snap,
        rz: -earSign * (0.28 * snap) + recover * 0.18,
      };
    });
    sampleBone(tracks, tailRig, dur, steps, (u) => {
      const { inhale, snap } = evalSneezeCurves(u);
      return {
        rx: -0.10 * inhale + 0.30 * snap,
        ry: Math.sin(u * Math.PI * 4) * 0.14 * tailScale,
      };
    });
    sampleBone(tracks, legFL, dur, steps, (u) => {
      const { inhale, snap } = evalSneezeCurves(u);
      return { dy: sneezeFrontLift * snap, rx: 0.08 * inhale - 0.30 * snap, rz: 0.12 * snap };
    });
    sampleBone(tracks, legFR, dur, steps, (u) => {
      const { inhale, snap } = evalSneezeCurves(u);
      return { dy: sneezeFrontLift * snap, rx: 0.08 * inhale - 0.30 * snap, rz: -0.12 * snap };
    });
    sampleBone(tracks, legBL, dur, steps, (u) => ({ rx: -0.06 * evalSneezeCurves(u).inhale + 0.18 * evalSneezeCurves(u).snap }));
    sampleBone(tracks, legBR, dur, steps, (u) => ({ rx: -0.06 * evalSneezeCurves(u).inhale + 0.18 * evalSneezeCurves(u).snap }));
    clips.sneeze = new THREE.AnimationClip('Sneeze', dur, tracks);
  }

  // 24. Guilty ("委屈" — low crouched stance, airplane ears folded back, tail tucked low with slow hesitant wag, shy glances)
  if (!only || only === 'guilty') {
    const tracks = [];
    const dur = 3.4;
    const steps = 40;
    const { guiltyAlpha, guiltyCrouch, guiltyFrontLift, guiltyKnee, guiltyTail } = fit;

    sampleBone(tracks, body, dur, steps, (u) => ({
      dy: -guiltyCrouch + Math.sin(u * Math.PI * 2) * 0.05,
      rx: guiltyAlpha + Math.sin(u * Math.PI * 2) * 0.014,
      rz: Math.sin(u * Math.PI * 2) * 0.03,
    }));
    sampleBone(tracks, head, dur, steps, (u) => ({
      dy: -0.26 * fit.eatDip,
      rx: 0.24 * fit.eatDip + 0.04,
      ry: Math.sin(u * Math.PI * 2) * 0.28,
      rz: -Math.sin(u * Math.PI * 2) * 0.14,
    }));
    for (const lid of [eyelidL, eyelidR]) {
      sampleBone(tracks, lid, dur, steps, (u) => eyelidScaleSample(
        Math.min(1, 0.24 + Math.max(pulse(u, 0.35, 0.07), pulse(u, 0.78, 0.065)) * 0.76),
      ));
    }
    sampleBone(tracks, earL, dur, steps, () => ({
      rx: -earFwdSign * 0.48,
      rz: earSign * (isFloppy ? 0.16 : 0.44),
    }));
    sampleBone(tracks, earR, dur, steps, () => ({
      rx: -earFwdSign * 0.48,
      rz: -earSign * (isFloppy ? 0.16 : 0.44),
    }));
    sampleBone(tracks, tailRig, dur, steps, (u) => {
      const shyAmp = 0.45 + 0.55 * Math.sin(u * Math.PI * 2) ** 2;
      return {
        rx: guiltyTail,
        ry: Math.sin(u * Math.PI * 4) * 0.18 * shyAmp * tailScale,
      };
    });
    sampleBone(tracks, legFL, dur, steps, () => ({ dy: guiltyFrontLift, rx: -guiltyKnee - guiltyAlpha, rz: 0.08 }));
    sampleBone(tracks, legFR, dur, steps, () => ({ dy: guiltyFrontLift, rx: -guiltyKnee - guiltyAlpha, rz: -0.08 }));
    sampleBone(tracks, legBL, dur, steps, () => ({ rx: guiltyKnee - guiltyAlpha, rz: 0.08 }));
    sampleBone(tracks, legBR, dur, steps, () => ({ rx: guiltyKnee - guiltyAlpha, rz: -0.08 }));
    clips.guilty = new THREE.AnimationClip('Guilty', dur, tracks);
  }

  bakeGround(model, clips);
  return clips;
}

import * as THREE from 'three';

const EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const QUAT = new THREE.Quaternion();

export function sampleBone(tracks, bone, duration, steps, evalFn) {
  if (!bone) return;
  const [rx0, ry0, rz0] = bone.userData.restPos ?? [bone.position.x, bone.position.y, bone.position.z];
  const restQuat = bone.userData.restQuat ?? null;
  const times = [];
  const posValues = [];
  const quatValues = [];
  const scaleValues = [];
  let hasScale = false;
  let hasPos = false;
  let hasRot = false;
  let prevQ = null;

  for (let i = 0; i <= steps; i++) {
    const u = i === steps ? 0 : i / steps;
    const t = (i / steps) * duration;
    times.push(t);
    const { dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0, q, sy = 1, sz = 1 } = evalFn(u) ?? {};
    if (sy !== 1 || sz !== 1) hasScale = true;
    scaleValues.push(bone.scale.x,bone.scale.y * sy,bone.scale.z * sz);
    if (dx || dy || dz) hasPos = true;
    if (rx || ry || rz || q) hasRot = true;
    posValues.push(rx0 + dx, ry0 + dy, rz0 + dz);

    EULER.set(rx, ry, rz, 'YXZ');
    if (q) QUAT.copy(q);
    else QUAT.setFromEuler(EULER);
    if (restQuat) QUAT.premultiply(restQuat);
    if (prevQ && prevQ.dot(QUAT) < 0) QUAT.set(-QUAT.x, -QUAT.y, -QUAT.z, -QUAT.w);
    prevQ = QUAT.clone();
    quatValues.push(QUAT.x, QUAT.y, QUAT.z, QUAT.w);
  }

  if (hasScale) tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.scale`, times, scaleValues));
  if (hasPos) tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, posValues));
  if (hasRot) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, quatValues));
}

export function pulse(u, center, width) {
  const d = Math.abs(u - center);
  const dist = Math.min(d, 1 - d);
  if (dist >= width) return 0;
  return Math.cos((dist / width) * (Math.PI / 2)) ** 2;
}

export function smoothstep01(x) {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

// A rise, a hold, and a release. Use separate windows for e.g. an ear
// leading the turn of the head and the tail following the change of balance.
export function envelope(u, start, high, fall, end) {
  return smoothstep01((u - start) / (high - start)) * smoothstep01((end - u) / (end - fall));
}

export function makeClip(model, name, duration, steps) {
  const tracks = [];
  function key(part, pose, count = steps) {
    sampleBone(tracks, model.getObjectByName(part), duration, count, pose);
  }
  // Sample dependent joints together so a reach or a foot plant is solved
  // once per frame. sampleBone repeats frame zero at the loop seam.
  function keyPose(evaluate) {
    const frames = Array.from({ length: steps }, (_,i) => evaluate(i/steps));
    for (const part of Object.keys(frames[0])) {
      key(part, u => frames[Math.round(u*steps)][part]);
    }
  }
  return { key, keyPose, finish: () => new THREE.AnimationClip(name, duration, tracks) };
}

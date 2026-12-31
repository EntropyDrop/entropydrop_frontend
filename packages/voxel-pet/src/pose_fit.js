import * as THREE from 'three';

// Shared seamless multi-segment tongue geometry & lip-aware kinematics.
export const TONGUE_THICKNESS = 0.18;
export const TONGUE_SEG_LEN = 0.14;
export const TONGUE_SEG_COUNT = 6;
export const TONGUE_CAP_LEN = 0.09;
export const TONGUE_EXT_LEN = TONGUE_SEG_LEN * TONGUE_SEG_COUNT + TONGUE_CAP_LEN; // 0.93
export const TONGUE_SEG_NAMES = [
  'TongueMidRig',
  'TongueBendRig',
  'TongueArchRig',
  'TongueCurlRig',
  'TongueTipBaseRig',
  'TongueTipRig',
];

// Keep segment seams strictly watertight in BOTH bend directions:
// - rx >= 0 (downward drape): top edge is the hinge -> zero top gap, back tucks inside parent.
// - rx < 0  (upward lick):    shift pivot dynamically to the bottom edge -> zero bottom gap.
function tongueHingeOffset(rx, thickness = TONGUE_THICKNESS) {
  if (rx >= 0) return { dy: 0, dz: 0 };
  return {
    dy: -thickness * (1 - Math.cos(rx)),
    dz: thickness * Math.sin(rx),
  };
}

export function evalTonguePose({
  muzzleDepth = 3,
  over = 0,
  mode = 'drape',
  pantPhase = 0,
  pantStrength = 0,
  sideDir = 1,
  sideSway = 0,
  lickEnv = 0,
  lickU = 0,
  yawnEnv = 0,
} = {}) {
  const depth = Math.max(1, muzzleDepth);
  if (mode === 'lick') {
    const e = THREE.MathUtils.clamp(lickEnv, 0, 1);
    const extend = THREE.MathUtils.lerp(-0.14, 0.94, e);
    const dz = extend - TONGUE_EXT_LEN;
    const sweep = Math.sin(lickU * Math.PI * 2) * 0.11 * e;
    const segs = [];
    for (let k = 0; k < TONGUE_SEG_COUNT; k++) {
      const past = dz + k * TONGUE_SEG_LEN;
      const w = THREE.MathUtils.smoothstep(past, 0.03, 0.14);
      const rx = -0.25 * e * w;
      const off = tongueHingeOffset(rx);
      segs.push({ dy: off.dy, dz: off.dz, rx });
    }
    return {
      root: {
        dx: sweep * 0.24,
        dy: 0.015 * e,
        dz,
        rx: -0.025 * e,
        ry: sweep,
        rz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
      },
      segs,
    };
  }

  const o = THREE.MathUtils.clamp(over, 0, 1);
  const isPlaydead = mode === 'playdead';
  const isYawn = mode === 'yawn';
  const pantAsym = pantStrength > 0
    ? (Math.sin(pantPhase * Math.PI * 2) + 0.22 * Math.sin(pantPhase * Math.PI * 4)) * pantStrength
    : 0;

  const maxExtend = isPlaydead ? 0.94 : (isYawn ? 0.88 : 0.98);
  const extend = THREE.MathUtils.lerp(-0.14, maxExtend, o) + pantAsym * 0.020 * o;
  const dz = extend - TONGUE_EXT_LEN;

  // Keep TongueRig strictly level (rx = 0, rz = 0) on the lower jaw floor so it never cuts
  // into Lower jaw; apply gentle lateral offset/yaw safely within the mouth width.
  const lateralMag = isPlaydead
    ? sideDir * o
    : (isYawn ? 0 : (sideDir * 0.42 + sideSway) * o);
  const maxYaw = Math.min(isPlaydead ? 0.16 : 0.08, (isPlaydead ? 0.36 : 0.22) / depth);
  const rootRy = THREE.MathUtils.clamp(lateralMag * maxYaw, -maxYaw, maxYaw);
  const rootDx = isPlaydead ? lateralMag * 0.24 : lateralMag * 0.11;
  // Lip clearance margin guarantees bottom surface never clips the front-top corner of Lower jaw.
  const lipStart = 0.03 + 0.22 * Math.abs(rootRy);
  const lipFull = lipStart + 0.10;

  // Cap cumulative downward curl softly near ~72 deg so heavy panting drapes naturally without curling under the chin.
  const baseBend = isPlaydead ? 0.27 : (isYawn ? -0.16 * yawnEnv : 0.27);
  const segs = [];
  let accumRx = 0;
  for (let k = 0; k < TONGUE_SEG_COUNT; k++) {
    const past = dz + k * TONGUE_SEG_LEN;
    const w = THREE.MathUtils.smoothstep(past, lipStart, lipFull);
    const wave = (!isPlaydead && !isYawn && pantStrength > 0)
      ? Math.sin(pantPhase * Math.PI * 2 - 0.30 * (k + 1)) * (0.018 + 0.010 * k) * pantStrength * o
      : 0;
    const taper = k === TONGUE_SEG_COUNT - 1 ? 0.82 : (k === 0 ? 0.88 : 1.02);
    let rx = (baseBend * taper + wave) * w;
    if (baseBend > 0) {
      const room = Math.max(0, 1.24 - accumRx);
      rx = Math.min(rx, room);
      accumRx += Math.max(0, rx);
    }
    const off = tongueHingeOffset(rx);
    segs.push({ dy: off.dy, dz: off.dz, rx });
  }

  return {
    root: {
      dx: rootDx,
      dy: 0,
      dz,
      rx: 0,
      ry: rootRy,
      rz: 0,
      sx: 1,
      sy: 1,
      sz: 1,
    },
    segs,
  };
}

// Proportions shared by spring poses and GLB tracks. All lengths are model voxels.
export function poseFit({ legHeight, frontLegZ, backLegZ, tail, ears, noseLocalHead, headClearance = 2 }) {
  const span = frontLegZ - backLegZ;
  const sitSine = THREE.MathUtils.clamp((legHeight - 1.35) / span, 0.055, 0.52);
  const sitAlpha = Math.asin(sitSine);
  const hipY = legHeight - span * sitSine;
  const begTheta = THREE.MathUtils.clamp(1.12 - span * 0.022, 0.78, 1.02);
  const begHipY = 1.4 * Math.sin(begTheta) + 0.35;
  // A planted leg occupies legHeight*cos(pitch) plus a paw half-depth*sin(pitch).
  function foldedLeg(height) {
    const angle = Math.atan2(1, legHeight);
    return Math.min(Math.PI / 2, angle + Math.acos(THREE.MathUtils.clamp(height / Math.hypot(legHeight, 1), 0, 1)));
  }
  const droops = tail === 'bushy' || tail === 'whip';
  const curl = tail === 'curl' || tail === 'plume' || tail === 'button-curl';
  const reach = Math.max(4, noseLocalHead?.[2] ?? 7);
  const legReach = legHeight * Math.sin(foldedLeg(hipY));
  const sitSpace = span * Math.cos(sitAlpha);
  const sitSplay = THREE.MathUtils.clamp((legReach + 1.8 - sitSpace) / legHeight, 0, 0.56);
  const bowSine = THREE.MathUtils.clamp((legHeight - 1.48) / span, 0.10, 0.44);
  const bowAlpha = Math.asin(bowSine);
  const bowFrontHipY = Math.max(1.05, legHeight - span * bowSine);
  const digAlpha = Math.min(bowAlpha * 0.46, 0.20);
  const guiltyAlpha = 0.06;
  const guiltyCrouch = Math.min(legHeight * 0.28, 1.15);
  const guiltyFrontLift = Math.min(legHeight * 0.32, span * Math.sin(guiltyAlpha));
  const sniffAlpha = 0.12 * Math.min(1, Math.max(0.15, (headClearance + legHeight - 0.9) / (reach * 0.58 + frontLegZ * 0.16)));
  const sniffFrontLift = Math.min(legHeight * 0.30, span * Math.sin(sniffAlpha) * 0.92);
  const scratchAlpha = sitAlpha * 0.88;
  const scratchHipY = Math.max(0.9, legHeight - span * Math.sin(scratchAlpha));
  return {
    sitAlpha, sitDrop: -frontLegZ * sitSine, sitHindTuck: sitAlpha - foldedLeg(hipY),
    // On a short torso the folded hind paws must pass outside the front pair.
    sitSplay,
    begTheta, begDrop: begHipY - backLegZ * Math.sin(begTheta) - legHeight,
    begHindRx: begTheta - foldedLeg(begHipY),
    bowAlpha,
    bowDrop: backLegZ * bowSine,
    bowFrontRx: -bowAlpha - foldedLeg(bowFrontHipY),
    bowHindRx: -bowAlpha + 0.12,
    digAlpha,
    digDrop: backLegZ * Math.sin(digAlpha),
    digFrontLift: Math.min(legHeight * 0.36, span * Math.sin(digAlpha)),
    guiltyAlpha,
    guiltyCrouch,
    guiltyFrontLift,
    guiltyKnee: Math.min(0.46, Math.acos(THREE.MathUtils.clamp((legHeight - guiltyCrouch) / legHeight, 0.62, 1))),
    sniffAlpha,
    sniffFrontLift,
    scratchAlpha,
    scratchDrop: -frontLegZ * Math.sin(scratchAlpha),
    scratchHindBraceRx: scratchAlpha - foldedLeg(scratchHipY),
    scratchHindRx: -.63,
    scratchReachZ: Math.min(2.1, span * .24),
    scratchSplay: .13,
    sleepDrop: Math.min(0, 1.26 - legHeight),
    sleepDip: Math.min(0.24, headClearance / reach),
    eatDip: Math.min(1, Math.max(0.15, (headClearance + legHeight - 0.9) / (reach * 0.58 + frontLegZ * 0.16))),
    wag: tail === 'stub' || tail === 'button-curl' ? 0.65 : curl ? 0.55 : 1,
    sitTail: droops ? sitAlpha + 0.46 : sitAlpha * 0.42,
    begTail: droops ? begTheta + 0.78 : tail === 'otter' ? begTheta : begTheta * 0.48,
    bowTail: droops ? 0.52 : curl ? 0.12 : 0.34,
    guiltyTail: curl ? (tail === 'button-curl' ? -0.95 : -1.15) : droops ? -0.22 : -0.62,
    playdeadTail: curl ? -0.35 : droops ? 0.10 : -0.28,
    rollTail: curl ? (tail === 'button-curl' ? -1.95 : -2.57)
      : tail === 'long' || tail === 'pom' ? -1.08 : droops ? 0 : -0.42,
    // As the chin tucks, high ears lay forward along the crown. A semi-
    // upright ear already bends forward at its tip and needs less rotation.
    rollEar: { upright:1.05, 'small-upright':.94, semi:.52, bat:1.26 }[ears] ?? -.36,
  };
}

// Use the same joint limits for live poses, blended jumps and exported keys.
export function setJointEuler(euler, joint, rx, ry, rz) {
  const limits = joint.userData.rotationLimits;
  if (limits) {
    rx = THREE.MathUtils.clamp(rx, limits.minX, limits.maxX);
    rz = THREE.MathUtils.clamp(rz, limits.minZ, limits.maxZ);
  }
  return euler.set(rx, ry, rz, 'YXZ');
}

// A hanging ear can swing freely outwards. Once it reaches the cheek,
// redirect its remaining momentum behind the jaw instead of through it.
export function earSwing(floppy, side, rx, rz) {
  const inward = -side*rz;
  if (!floppy || inward <= 0) return { rx, rz };
  const cushion = .04*Math.tanh(inward/.04);
  return { rx:rx + .42*(inward-cushion), rz:-side*cushion };
}

// Fold projecting ears and tails before the back approaches the floor.
export function rollFold(phi) {
  return THREE.MathUtils.smoothstep(-Math.cos(phi), -0.6, 0.48);
}

// Exact lower support of every transformed box. Only use the vertical row of
// the transform, in the dog's local space, independent of scene zoom or yaw.
export function createFloorProbe(model, ignore = null) {
  const parts = [];
  const head = model.getObjectByName('HeadRig');
  const body = model.getObjectByName('BodyRig');
  const onHead = new Set();
  head.traverse((object) => onHead.add(object));
  const up = new THREE.Vector3();
  const local = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  model.traverse((mesh) => {
    if (!mesh.isMesh || mesh.geometry.type !== 'BoxGeometry' || ignore?.has(mesh)) return;
    const { width, height, depth } = mesh.geometry.parameters;
    parts.push({ mesh, width, height, depth, cranial: onHead.has(mesh) });
  });
  return (settleNeck = false) => {
    model.updateWorldMatrix(true, true);
    inverse.copy(model.matrixWorld).invert();
    let lift = 0, headLift = -Infinity;
    for (const { mesh, width, height, depth, cranial } of parts) {
      const m = local.multiplyMatrices(inverse, mesh.matrixWorld).elements;
      const extent = (width * Math.abs(m[1]) + height * Math.abs(m[5]) + depth * Math.abs(m[9])) * 0.5;
      if (cranial) headLift = Math.max(headLift, extent - m[13]);
      else lift = Math.max(lift, extent - m[13]);
    }
    // An upside-down dog relaxes its neck against the same floor as its
    // shoulders. Moving the entire model by the ear clearance would leave
    // smaller bodies suspended by the tips of their ears.
    const m = local.multiplyMatrices(inverse, body.matrixWorld).elements;
    if (settleNeck && m[5] < 0.24 && headLift > lift) {
      up.set(m[1], m[5], m[9]).normalize();
      const tuck = Math.min(4.3, headLift - lift) * THREE.MathUtils.smoothstep(-m[5], -0.24, 0.55);
      head.position.addScaledVector(up, tuck);
      headLift -= tuck;
    }
    return Math.max(lift, headLift);
  };
}

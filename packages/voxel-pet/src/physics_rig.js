import * as THREE from 'three';
import { createSeatedPose } from './seated.js';
import { createJumpHug, jumpHugDuration } from './hug.js';
import { TONGUE_SEG_NAMES, createFloorProbe, earSwing, evalTonguePose, poseFit, rollFold, setJointEuler } from './pose_fit.js';

const EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const QUAT = new THREE.Quaternion();
const LOOK_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const LOOK_QUAT = new THREE.Quaternion();

// Unconditionally stable semi-implicit 2nd-order spring-damper step.
function stepSpring(state, target, omega, zeta, dt) {
  const f = omega * omega * (target - state.x) - 2 * omega * zeta * state.v;
  state.v += f * dt;
  state.x += state.v * dt;
  return state.x;
}

function makeSpring(x = 0, v = 0) {
  return { x, v };
}

// Shortest circular interpolation on [0, 1) for seamless gait phase blending.
function lerpPhase(a, b, t) {
  const diff = ((b - a + 1.5) % 1) - 0.5;
  return (a + diff * t + 1) % 1;
}

// Canine footfall phase offsets [BL, FL, BR, FR]:
const PHASE_WALK = [0.0, 0.24, 0.5, 0.74];
const PHASE_TROT = [0.0, 0.52, 0.5, 0.02];
const PHASE_GALLOP = [0.0, 0.5, 0.14, 0.64];
const SPIN_SPEED = Math.PI * 2 / .88;

function applyJointPose(bone, dx, dy, dz, rx, ry, rz) {
  if (!bone) return;
  const [x0, y0, z0] = bone.userData.restPos ?? [0, 0, 0];
  bone.position.set(x0 + dx, y0 + dy, z0 + dz);
  setJointEuler(EULER, bone, rx, ry, rz);
  QUAT.setFromEuler(EULER);
  if (bone.userData.restQuat) {
    bone.quaternion.copy(bone.userData.restQuat).multiply(QUAT);
  } else {
    bone.quaternion.copy(QUAT);
  }
}

// Pure C2-smooth monotonic 0 -> 2*PI barrel roll curve (zero negative bounce, zero end discontinuity).
function evalBarrelRollAngle(u) {
  if (u <= 0.10) return 0;
  if (u >= 0.90) return Math.PI * 2;
  const t = (u - 0.10) / 0.80;
  const smooth = t * t * t * (t * (t * 6 - 15) + 10);
  return smooth * Math.PI * 2;
}

function wrapAnglePi(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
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

export function createDogPhysicsRig(model) {
  const meta = model.userData.rigMeta ?? {
    legHeight: 4,
    frontLegZ: 3,
    backLegZ: -3,
    backHeight: 5.5,
    halfWidth: 3,
    muzzleDepth: 3,
    ears: 'upright',
    tail: 'long',
    bodyRestY: 4,
  };
  const {
    legHeight,
    muzzleDepth = 3,
    ears,
    habits = {
      heatBuild: 0.17,
      heatCool: 0.14,
      mouthPantAt: 0.42,
      tongueOutAt: 0.70,
      maxTongue: 0.76,
      previewTongue: 0.66,
      lickInterval: [52, 86],
    },
  } = meta;
  const isFloppy = ears === 'floppy' || ears === 'long-floppy';
  const earSign = isFloppy ? 1 : -1;
  const earFwdSign = isFloppy ? -1 : 1;
  const fit = poseFit(meta);
  const floorLift = createFloorProbe(model);
  const seatedPose = createSeatedPose(model);
  const jumpHug = createJumpHug(model);
  const hugDuration = jumpHugDuration(meta);
  const { tempo = 1, attention = .065, wag = 1 } = meta.character ?? {};
  const tailScale = fit.wag * wag;

  // High-TMJ jaw rotation keeping lower jaw tucked under overhanging upper flews
  const jawOpenUnit = THREE.MathUtils.clamp(0.60 / (muzzleDepth + 0.25), 0.14, 0.34);

  // Per-animal random stream. Blinks and licks remain continuous even if the
  // user rebuilds the geometry just before the next blink is scheduled.
  let randomState = Math.floor(Math.random() * 0x100000000);
  function random() {
    randomState = (Math.imul(randomState,1664525) + 1013904223) >>> 0;
    return randomState / 0x100000000;
  }

  function sampleLickDelay(initial = false) {
    const [minS, maxS] = habits.lickInterval ?? [52, 86];
    const spanS = minS + random() * Math.max(5, maxS - minS);
    return initial ? spanS * (0.35 + random() * 0.5) : spanS;
  }

  const bones = {
    body: model.getObjectByName('BodyRig'),
    head: model.getObjectByName('HeadRig'),
    jaw: model.getObjectByName('JawRig'),
    tongue: model.getObjectByName('TongueRig'),
    tongueSegs: TONGUE_SEG_NAMES.map((name) => model.getObjectByName(name)),
    eyelidL: model.getObjectByName('EyelidL'),
    eyelidR: model.getObjectByName('EyelidR'),
    earL: model.getObjectByName('EarL'),
    earR: model.getObjectByName('EarR'),
    tail: model.getObjectByName('TailRig'),
    legBL: model.getObjectByName('LegBL'),
    legFL: model.getObjectByName('LegFL'),
    legBR: model.getObjectByName('LegBR'),
    legFR: model.getObjectByName('LegFR'),
  };
  const legBones = [bones.legBL, bones.legFL, bones.legBR, bones.legFR];
  const legSides = [1, 1, -1, -1]; // +1 = Left (+X), -1 = Right (-X)
  const legIsFront = [false, true, false, true];

  // Geometric ground-contact constants
  const {
    sitAlpha, sitDrop, sitHindTuck, sleepDrop, begTheta, begDrop, begHindRx,
    bowAlpha, bowDrop, bowFrontRx, bowHindRx,
    digAlpha, digDrop, digFrontLift,
    guiltyAlpha, guiltyCrouch, guiltyFrontLift, guiltyKnee,
    sniffAlpha, sniffFrontLift,
    scratchAlpha, scratchDrop, scratchHindBraceRx, scratchHindRx, scratchReachZ, scratchSplay,
  } = fit;
  const sneezePitch = 0.14 * fit.eatDip;
  const sneezeFrontLift = Math.min(legHeight * 0.30, ((meta.frontLegZ ?? 3) - (meta.backLegZ ?? -3)) * Math.sin(sneezePitch));
  const grabLift = Math.min(2.1, 0.88 + legHeight * 0.22);

  const walkSpeedNominal = (5.4 + legHeight * .52) * Math.sqrt(tempo);
  const runSpeedNominal = (14.5 + legHeight * 1.15) * Math.sqrt(tempo);

  let targetState = 'idle';
  let time = 0;

  // 2nd-order posture weight springs
  const spSit = makeSpring(0);
  const spSleep = makeSpring(0);
  const spGrab = makeSpring(0);
  const spAir = makeSpring(0);
  const spEat = makeSpring(0);
  const spHappy = makeSpring(0);
  const spShake = makeSpring(0);
  const spBeg = makeSpring(0);
  const spBelly = makeSpring(0);
  const spAbortRoll = makeSpring(0);
  const spSniff = makeSpring(0);
  const spNuzzle = makeSpring(0);
  const spBow = makeSpring(0);
  const spShakeoff = makeSpring(0);
  const spTilt = makeSpring(0);
  const spBark = makeSpring(0);
  const spHowl = makeSpring(0);
  const spScratch = makeSpring(0);
  const spDig = makeSpring(0);
  const spSpin = makeSpring(0);
  const spAbortSpin = makeSpring(0);
  const spGroundSniff = makeSpring(0);
  const spPlaydead = makeSpring(0);
  const spSneeze = makeSpring(0);
  const spGuilty = makeSpring(0);

  const postureSprings = [
    spSit, spSleep, spGrab, spAir, spEat, spHappy, spShake, spBeg, spBelly, spAbortRoll,
    spSniff, spNuzzle, spBow, spShakeoff, spTilt, spBark, spHowl, spScratch, spDig,
    spSpin, spAbortSpin, spGroundSniff, spPlaydead, spSneeze, spGuilty,
  ];

  // Body suspension, angular inertia, and grabbed double-pendulum springs
  const spSuspY = makeSpring(0);
  const spBodyPitch = makeSpring(0);
  const spBodyRoll = makeSpring(0);
  const spPendPitch = makeSpring(0);
  const spPendRoll = makeSpring(0);
  const spHeadPitch = makeSpring(0);
  const spHeadYaw = makeSpring(0);
  const spHeadRoll = makeSpring(0);
  const spEarL = makeSpring(0);
  const spEarR = makeSpring(0);
  const spTailY = makeSpring(0);
  const spTailX = makeSpring(0);

  const spLegRx = [makeSpring(0), makeSpring(0), makeSpring(0), makeSpring(0)];
  const spLegRz = [makeSpring(0), makeSpring(0), makeSpring(0), makeSpring(0)];
  const spLegDy = [makeSpring(0), makeSpring(0), makeSpring(0), makeSpring(0)];

  // Mouth, 3-segment smooth tongue, eyelids & gaze springs
  const spJaw = makeSpring(0);
  const spTongueOver = makeSpring(0);
  const spEyeClose = makeSpring(0);
  const spLookX = makeSpring(0);
  const spLookY = makeSpring(0);

  const dynamics = {
    spSniff, spNuzzle, spBodyPitch, spBodyRoll, spPendPitch, spPendRoll, spHeadPitch,
    spHeadYaw, spHeadRoll, spEarL, spEarR, spTailY, spTailX, spLookX, spLookY,
  };
  const legs = { spLegRx, spLegRz, spLegDy };

  let gaitPhase = 0;
  let gaitSpeed = 0;
  let wagPhase = 0;
  let breathPhase = 0;
  let pantPhase = 0;
  let happyPhase = 0;
  let begPhase = 0;
  let hugPhase = 0, hugBlend = 0;
  let bellyPhase = 0;
  let rollPhase = 0;
  let rollRunning = false;
  let rollCyclesCompleted = 0;
  let bowPhase = 0;
  let shakeoffPhase = 0;
  let tiltPhase = 0;
  let barkPhase = 0;
  let howlPhase = 0;
  let scratchPhase = 0;
  let digPhase = 0;
  let spinYaw = 0;
  let spinActive = false;
  let spinGaitPhase = 0;
  let sniffWalkPhase = 0;
  let playdeadStiffTimer = 0;
  let sneezePhase = 0;
  let guiltyPhase = 0;
  let staminaHeat = 0;
  let wasHeatPanting = false;
  let yawnTimer = 0;
  const yawnTotal = 1.15;
  let lickTimer = 0;
  const lickTotal = 0.42;
  let nextLickCheck = sampleLickDelay(true);
  let grabKick = 0;
  let tongueSide = 1;
  let shakeSide = 1; // +1 = Left front paw (LegFL), -1 = Right front paw (LegFR)
  let bellyRollSign = -1; // -1 tilts tummy toward camera on right/front facing; +1 on left facing
  let rubIntensity = 0; // smoothed 0..1 cursor rubbing vigor
  let targetRubIntensity = 0;

  // Stochastic natural blink state
  let nextBlinkIn = 1.4 + random() * 2.4;
  let blinkElapsed = -1;
  let blinkDuration = 0.19;
  let queuedDoubleBlink = false;
  let happySquintTimer = 0;

  // External 60Hz kinematics & proximity micro-interactions
  const kin = {
    externalSpeedDriven: false,
    vxVox: 0,
    vyVox: 0,
    axLocalX: 0,
    axLocalZ: 0,
    ayVox: 0,
    yawRate: 0,
    facingSign: -1, // -1 for right/front, +1 for left (ensures belly-up rolls toward viewer!)
    isGrabbed: false,
    isAirborne: false,
    lookX: 0,
    lookY: 0,
    hoverSniff: false,
    hoverNuzzle: false,
  };


  function reset() {
    model.traverse((node) => {
      if (!node.userData?.restPos) return;
      node.position.set(...node.userData.restPos);
      if (node.userData.restQuat) node.quaternion.copy(node.userData.restQuat);
      else node.quaternion.identity();
      if (node.userData.restScale) node.scale.set(...node.userData.restScale);
      else node.scale.set(1, 1, 1);
    });
  }

  function triggerLick() {
    if (yawnTimer <= 0 && lickTimer <= 0) {
      lickTimer = lickTotal;
    }
  }

  function setState(next, options = {}) {
    if (options.shakeSide) shakeSide = options.shakeSide > 0 ? 1 : -1;

    if (next === targetState) return;
    const prev = targetState;
    targetState = next;

    // Only update bellyRollSign when starting from upright so it can NEVER flip +1 <-> -1 mid-belly-rub or mid-roll!
    if ((next === 'belly' || next === 'roll' || next === 'playdead')
        && spBelly.x < 0.15 && spPlaydead.x < 0.15 && !rollRunning) {
      if (options.rollSign) bellyRollSign = options.rollSign > 0 ? 1 : -1;
      else bellyRollSign = kin.facingSign;
    }

    if (next === 'none') {
      hugPhase = hugBlend = 0;
      gaitSpeed = 0;
      rollRunning = false;
      rollPhase = 0;
      spinActive = false;
      spinYaw = 0;
      playdeadStiffTimer = 0;
      for (const sp of postureSprings) { sp.x = 0; sp.v = 0; }
      for (const sp of [spSuspY, spBodyPitch, spBodyRoll, spPendPitch, spPendRoll,
        spHeadPitch, spHeadYaw, spHeadRoll, spEarL, spEarR, spTailY, spTailX,
        spJaw, spTongueOver, spEyeClose, spLookX, spLookY,
        ...spLegRx, ...spLegRz, ...spLegDy]) {
        sp.x = 0;
        sp.v = 0;
      }
      reset();
      return;
    }

    if (next === 'sleep' && prev !== 'sleep') {
      yawnTimer = yawnTotal;
    } else if (next !== 'sleep') {
      yawnTimer = 0;
    }

    if ((prev === 'pant' || prev === 'eat') && next !== 'pant' && next !== 'sleep') {
      // Quick subtle chop/nose lick right after eating a treat or finishing panting
      triggerLick();
    }

    if (next === 'grab' && prev !== 'grab') {
      grabKick = 1.0;
      spSuspY.v += 2.2;
    }

    if (next === 'roll') {
      // If already lying belly-up or side-lying, continue rolling smoothly onto all fours!
      if (spBelly.x > 0.35) {
        rollPhase = 0.48;
        spBelly.x = 0;
        spBelly.v = 0;
      } else if (spPlaydead.x > 0.35) {
        rollPhase = 0.28;
        spPlaydead.x = 0;
        spPlaydead.v = 0;
      } else {
        rollPhase = 0;
      }
      rollRunning = true;
      rollCyclesCompleted = 0;
      spAbortRoll.x = 0;
      spAbortRoll.v = 0;
    }

    if (next === 'playdead' && prev !== 'playdead') playdeadStiffTimer = 0.45;
    if (next === 'shakeoff' && prev !== 'shakeoff') shakeoffPhase = 0;
    if (next === 'tilt' && prev !== 'tilt') tiltPhase = 0;
    if (next === 'bark' && prev !== 'bark') barkPhase = 0;
    if (next === 'howl' && prev !== 'howl') howlPhase = 0;
    if (next === 'sneeze' && prev !== 'sneeze') sneezePhase = 0;
    if (next === 'guilty' && prev !== 'guilty') guiltyPhase = 0;

    if (next === 'pant' || next === 'happy' || next === 'belly') {
      tongueSide = random() > 0.35 ? 1 : -1;
    }
  }

  function setKinematics(patch) {
    const wasGrabbed = kin.isGrabbed;
    Object.assign(kin, patch);
    if (kin.isGrabbed && !wasGrabbed) {
      grabKick = 1.0;
    }
  }

  function setInteraction({ shakePawSide, rub = 0, sniff = false, nuzzle = false, facing = null } = {}) {
    if (shakePawSide === 1 || shakePawSide === -1) shakeSide = shakePawSide;
    targetRubIntensity = THREE.MathUtils.clamp(rub, 0, 1);
    kin.hoverSniff = Boolean(sniff);
    kin.hoverNuzzle = Boolean(nuzzle);
    if (facing === 'left') kin.facingSign = 1;
    else if (facing === 'right' || facing === 'front') kin.facingSign = -1;
  }

  function setLookTarget(nx, ny) {
    kin.lookX = THREE.MathUtils.clamp(nx, -1, 1);
    kin.lookY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  function notifyLanding(impactSpeedVox = 14) {
    const impulse = THREE.MathUtils.clamp(impactSpeedVox * 0.16, 2.6, 13.5);
    spSuspY.v -= impulse;
    spHeadPitch.v += impulse * 0.24;
    spEarL.v += impulse * (isFloppy ? 0.55 : 0.28);
    spEarR.v += impulse * (isFloppy ? 0.55 : 0.28);
    spTailX.v += impulse * 0.32;
  }

  function addOrbitDragImpulse(dAzimuth, dElevation) {
    kin.axLocalX = THREE.MathUtils.clamp(kin.axLocalX + dAzimuth * 1650, -420, 420);
    kin.ayVox = THREE.MathUtils.clamp(kin.ayVox - dElevation * 1100, -320, 320);
  }

  function triggerHappyPet() {
    happySquintTimer = 1.3;
    spSuspY.v += 4.2;
  }

  function evalLegCycle(u, halfStride, stanceFrac, clearHeight) {
    if (u < stanceFrac) {
      const s = u / stanceFrac;
      const zPaw = halfStride * (1 - 2 * s);
      const sinRx = THREE.MathUtils.clamp(-zPaw / legHeight, -0.74, 0.74);
      const rx = Math.asin(sinRx);
      const dy = -legHeight * (1 - Math.cos(rx)) * 0.45;
      return { rx, dy };
    }
    const w = (u - stanceFrac) / (1 - stanceFrac);
    const smooth = 0.5 - 0.5 * Math.cos(Math.PI * w);
    const zPaw = -halfStride + 2 * halfStride * smooth;
    const sinRx = THREE.MathUtils.clamp(-zPaw / legHeight, -0.74, 0.74);
    const wristFold = Math.sin(Math.PI * w) * 0.14;
    const rx = Math.asin(sinRx) + wristFold;
    const dy = clearHeight * Math.pow(Math.sin(Math.PI * w), 0.85);
    return { rx, dy };
  }

  function stepSub(dt) {
    time += dt;

    const effectiveGrab = kin.isGrabbed || targetState === 'grab';
    const effectiveAir = !effectiveGrab && kin.isAirborne;
    const effectiveShake = !effectiveGrab && !effectiveAir && targetState === 'shake';
    const effectiveBeg = !effectiveGrab && !effectiveAir && targetState === 'beg';
    const effectiveHug = !effectiveGrab && !effectiveAir && targetState === 'hug';
    const effectiveBelly = !effectiveGrab && !effectiveAir && targetState === 'belly';
    const effectiveRoll = !effectiveGrab && !effectiveAir && targetState === 'roll';
    // Sitting hindquarters also engages naturally during handshake ('shake')!
    const effectiveSit = !effectiveGrab && !effectiveAir && (targetState === 'sit' || effectiveShake);
    const effectiveSleep = !effectiveGrab && !effectiveAir && targetState === 'sleep';
    const effectiveEat = !effectiveGrab && !effectiveAir && targetState === 'eat';
    const effectiveHappy = !effectiveGrab && !effectiveAir && targetState === 'happy';
    const effectiveBow = !effectiveGrab && !effectiveAir && targetState === 'bow';
    const effectiveShakeoff = !effectiveGrab && !effectiveAir && targetState === 'shakeoff';
    const effectiveTilt = !effectiveGrab && !effectiveAir && targetState === 'tilt';
    const effectiveBark = !effectiveGrab && !effectiveAir && targetState === 'bark';
    const effectiveHowl = !effectiveGrab && !effectiveAir && targetState === 'howl';
    const effectiveScratch = !effectiveGrab && !effectiveAir && targetState === 'scratch';
    const effectiveDig = !effectiveGrab && !effectiveAir && targetState === 'dig';
    const effectiveSpin = !effectiveGrab && !effectiveAir && targetState === 'spin';
    const effectiveGroundSniff = !effectiveGrab && !effectiveAir && targetState === 'sniff';
    const effectivePlaydead = !effectiveGrab && !effectiveAir && targetState === 'playdead';
    const effectiveSneeze = !effectiveGrab && !effectiveAir && targetState === 'sneeze';
    const effectiveGuilty = !effectiveGrab && !effectiveAir && targetState === 'guilty';
    const effectiveSniff = !effectiveGrab && !effectiveAir && !effectiveSleep && !effectiveBelly && !effectiveRoll
      && !effectiveBeg && !effectivePlaydead && !effectiveSpin && !effectiveGroundSniff && kin.hoverSniff;
    const effectiveNuzzle = !effectiveGrab && !effectiveAir && !effectiveSleep && !effectiveRoll
      && !effectivePlaydead && !effectiveSpin && kin.hoverNuzzle;

    // 1. 2nd-order posture blend weights
    const wSit = THREE.MathUtils.clamp(stepSpring(spSit, effectiveSit ? (effectiveShake ? 0.92 : 1) : 0, 14, 0.88, dt), 0, 1.08);
    const wSleep = THREE.MathUtils.clamp(stepSpring(spSleep, effectiveSleep ? 1 : 0, 10.5, 0.92, dt), 0, 1.05);
    const wGrab = THREE.MathUtils.clamp(stepSpring(spGrab, effectiveGrab ? 1 : 0, 18, 0.78, dt), 0, 1.08);
    const wAir = THREE.MathUtils.clamp(stepSpring(spAir, effectiveAir ? 1 : 0, 20, 0.85, dt), 0, 1.05);
    const wEat = THREE.MathUtils.clamp(stepSpring(spEat, effectiveEat ? 1 : 0, 16, 0.85, dt), 0, 1.08);
    const wHappy = THREE.MathUtils.clamp(stepSpring(spHappy, effectiveHappy ? 1 : 0, 16, 0.8, dt), 0, 1.1);
    const wShake = THREE.MathUtils.clamp(stepSpring(spShake, effectiveShake ? 1 : 0, 15, 0.82, dt), 0, 1.08);
    const wBeg = THREE.MathUtils.clamp(stepSpring(spBeg, effectiveBeg ? 1 : 0, 13.5, 0.82, dt), 0, 1.08);
    // Unhook a raised paw before rolling onto that side.
    const canRoll = 1 - THREE.MathUtils.smoothstep(spScratch.x,.30,.95);
    const wBelly = THREE.MathUtils.clamp(stepSpring(spBelly, effectiveBelly ? canRoll : 0, 11.5, 0.82, dt), 0, 1.06);
    const wSniff = THREE.MathUtils.clamp(stepSpring(spSniff, effectiveSniff ? 1 : 0, 16, 0.85, dt), 0, 1.05);
    const wNuzzle = THREE.MathUtils.clamp(stepSpring(spNuzzle, effectiveNuzzle ? 1 : 0, 15, 0.85, dt), 0, 1.05);
    const wBow = THREE.MathUtils.clamp(stepSpring(spBow, effectiveBow ? 1 : 0, 13.5, 0.84, dt), 0, 1.06);
    const wShakeoff = THREE.MathUtils.clamp(stepSpring(spShakeoff, effectiveShakeoff ? 1 : 0, 18, 0.84, dt), 0, 1.06);
    const wTilt = THREE.MathUtils.clamp(stepSpring(spTilt, effectiveTilt ? 1 : 0, 13, 0.86, dt), 0, 1.05);
    const wBark = THREE.MathUtils.clamp(stepSpring(spBark, effectiveBark ? 1 : 0, 18, 0.82, dt), 0, 1.06);
    const wHowl = THREE.MathUtils.clamp(stepSpring(spHowl, effectiveHowl ? 1 : 0, 12.5, 0.86, dt), 0, 1.06);
    const wScratch = THREE.MathUtils.clamp(stepSpring(spScratch, effectiveScratch ? 1 - .93*Math.min(1, Math.max(wSleep,wBelly,spPlaydead.x)) : 0, 9.4, 0.88, dt), 0, 1.06);
    const wDig = THREE.MathUtils.clamp(stepSpring(spDig, effectiveDig ? 1 : 0, 16, 0.84, dt), 0, 1.06);
    const wSpin = THREE.MathUtils.clamp(stepSpring(spSpin, effectiveSpin ? 1 : 0, 15, 0.85, dt), 0, 1.05);
    const wGroundSniff = THREE.MathUtils.clamp(stepSpring(spGroundSniff, effectiveGroundSniff ? 1 : 0, 14, 0.86, dt), 0, 1.05);
    const wPlaydead = THREE.MathUtils.clamp(stepSpring(spPlaydead, effectivePlaydead ? canRoll : 0, 13, 0.86, dt), 0, 1.04);
    const wSneeze = THREE.MathUtils.clamp(stepSpring(spSneeze, effectiveSneeze ? 1 : 0, 18, 0.84, dt), 0, 1.06);
    const wGuilty = THREE.MathUtils.clamp(stepSpring(spGuilty, effectiveGuilty ? 1 : 0, 13, 0.88, dt), 0, 1.05);

    // Self-completing 360 barrel roll: never multiply 2*PI by a decaying spring weight (which caused reverse-spin twitching!).
    // Instead, finish landing cleanly at rollPhase === 1.0 (where +-2*PI === 0 mod 2*PI and rollEnv === 0!).
    if (effectiveGrab && rollRunning) {
      // Only if picked up mid-roll: unwrap current angle into [-PI, PI] and damp shortest-way to 0
      const curU = Math.min(1, rollPhase);
      spAbortRoll.x = wrapAnglePi(bellyRollSign * evalBarrelRollAngle(curU));
      spAbortRoll.v = 0;
      rollRunning = false;
      rollPhase = 0;
    } else if (rollRunning) {
      rollPhase += dt / 1.32;
      if (rollPhase >= 1.0) {
        if (effectiveRoll) {
          // In looping editor preview, pause calmly upright for ~0.85s between rolls
          if (rollPhase >= 1.65) {
            rollPhase = 0;
            rollCyclesCompleted += 1;
          }
        } else {
          // One-shot roll finished cleanly at upright 2*PI === 0!
          rollRunning = false;
          rollPhase = 0;
          rollCyclesCompleted += 1;
        }
      }
    } else if (effectiveRoll) {
      rollRunning = true;
      rollPhase = 0;
    }

    const abortRollPhi = stepSpring(spAbortRoll, 0, 16, 0.9, dt);
    const rollU = rollRunning ? Math.min(1, rollPhase) : 0;
    const rollEnv = rollRunning && rollPhase < 1.0
      ? (rollU < 0.12
        ? Math.sin((rollU / 0.12) * (Math.PI / 2))
        : (rollU > 0.86 ? Math.cos(((rollU - 0.86) / 0.14) * (Math.PI / 2)) : 1))
      : 0;
    const wRoll = rollEnv;
    const groundRollMask = Math.max(0, 1 - wBelly - wRoll - wPlaydead);

    // Continuous 360-degree tail-chase yaw with zero wraparound discontinuity and shortest-arc exit settle.
    if (effectiveSpin) {
      if (!spinActive) {
        spinActive = true;
        // Keep any small settling angle from the previous turn in addition
        // to the new full turn, so a quick second tap also spins once.
        spinYaw = Math.PI * 2 + spAbortSpin.x;
        spAbortSpin.x = 0;
        spAbortSpin.v = 0;
      }
      const spinOmega = SPIN_SPEED * THREE.MathUtils.clamp(wSpin, 0.25, 1) * groundRollMask;
      if (spinOmega > 1e-4) {
        spinYaw -= spinOmega * dt;
        if (spinYaw < 0) spinYaw += Math.PI * 2;
        spinGaitPhase = (spinGaitPhase + spinOmega * dt / Math.PI) % 1;
      }
    } else if (spinActive) {
      spAbortSpin.x = wrapAnglePi(spinYaw);
      spAbortSpin.v = 0;
      spinActive = false;
      spinYaw = 0;
    }
    const abortSpinYaw = stepSpring(spAbortSpin, 0, 12, 0.88, dt);
    const activeSpinYaw = spinActive ? spinYaw : abortSpinYaw;

    // Cyclic phase integrators for expressive actions
    bowPhase = wBow > 0.01 ? (bowPhase + dt / 2.4) % 1 : 0;
    shakeoffPhase = wShakeoff > 0.01 ? (shakeoffPhase + dt / 1.5) % 1 : 0;
    tiltPhase = wTilt > 0.01 ? (tiltPhase + dt / 3.6) % 1 : 0;
    barkPhase = wBark > 0.01 ? (barkPhase + dt / 1.8) % 1 : 0;
    howlPhase = wHowl > 0.01 ? (howlPhase + dt / 3.4) % 1 : 0;
    scratchPhase = wScratch > 0.01 ? (scratchPhase + dt * Math.sqrt(tempo) / 1.6) % 1 : 0;
    digPhase = wDig > 0.01 ? (digPhase + dt / 0.84) % 1 : 0;
    sniffWalkPhase = wGroundSniff > 0.01 ? (sniffWalkPhase + dt / 1.7) % 1 : 0;
    sneezePhase = wSneeze > 0.01 ? (sneezePhase + dt / 2.4) % 1 : 0;
    guiltyPhase = wGuilty > 0.01 ? (guiltyPhase + dt / 3.4) % 1 : 0;
    if (playdeadStiffTimer > 0) playdeadStiffTimer = Math.max(0, playdeadStiffTimer - dt);

    const shakeoffEnv = windowEnv(shakeoffPhase, 0.06, 0.16, 0.80, 0.92);
    const shakeoffBrace = windowEnv(shakeoffPhase, 0.02, 0.12, 0.84, 0.96);
    const shakeoffWaveAngle = shakeoffPhase * Math.PI * 2 * 7;
    const shakeoffBodyWave = Math.sin(shakeoffWaveAngle - 1.05);
    const tiltVal = evalTiltCurve(tiltPhase);
    const barkAnt = Math.min(1, pulse(barkPhase, 0.13, 0.07) + pulse(barkPhase, 0.41, 0.07));
    const barkBurst = Math.min(1, pulse(barkPhase, 0.22, 0.10) + pulse(barkPhase, 0.50, 0.10));
    const howlEnvVal = windowEnv(howlPhase, 0.04, 0.20, 0.76, 0.94);
    const scratchPump = Math.sin(scratchPhase * Math.PI * 12);
    const sneezeCurves = evalSneezeCurves(sneezePhase);
    const playdeadStiff = playdeadStiffTimer > 0 ? Math.sin(Math.PI * (1 - playdeadStiffTimer / 0.45)) : 0;

    // 2. Physical locomotion speed & acceleration
    const immobilePose = effectiveGrab || effectiveAir || effectiveSit || effectiveBeg || effectiveHug || effectiveSleep
      || effectiveEat || effectiveBelly || effectiveRoll || rollRunning
      || effectiveBow || effectiveShakeoff || effectiveTilt || effectiveBark || effectiveHowl
      || effectiveScratch || effectiveDig || effectiveSpin || effectiveGroundSniff
      || effectivePlaydead || effectiveSneeze || effectiveGuilty;
    let desiredSpeed = 0;
    if (!immobilePose) {
      if (kin.externalSpeedDriven && Math.abs(kin.vxVox) > 0.08) {
        desiredSpeed = Math.abs(kin.vxVox);
      } else if (targetState === 'walk') {
        desiredSpeed = walkSpeedNominal;
      } else if (targetState === 'run') {
        desiredSpeed = runSpeedNominal;
      }
    }

    const maxAccel = desiredSpeed > gaitSpeed ? 34 : 44;
    const dv = THREE.MathUtils.clamp(desiredSpeed - gaitSpeed, -maxAccel * dt, maxAccel * dt);
    gaitSpeed = Math.max(0, gaitSpeed + dv);
    const fwdAccel = dv / Math.max(dt, 1e-4);

    // Stamina exertion builds ONLY from sustained running ("只有跑累了会吐"), never from idling/walking/petting!
    if (gaitSpeed > walkSpeedNominal * 1.35) {
      staminaHeat = Math.min(1, staminaHeat + dt * habits.heatBuild);
    } else {
      staminaHeat = Math.max(0, staminaHeat - dt * habits.heatCool);
    }

    const heatPantingNow = staminaHeat >= habits.mouthPantAt;
    if (wasHeatPanting && !heatPantingNow && !effectiveSleep) {
      // One subtle nose/lip lick as the dog finishes catching its breath and closes its mouth
      triggerLick();
    }
    wasHeatPanting = heatPantingNow;

    // Breed-specific occasional nose licking ("有些狗偶尔会舔自己的鼻子")
    if (lickTimer > 0) {
      lickTimer = Math.max(0, lickTimer - dt);
    } else if (!effectiveSleep && !effectiveEat && !heatPantingNow && targetState !== 'pant') {
      nextLickCheck -= dt * (effectiveSniff ? 4.0 : 1.0);
      if (nextLickCheck <= 0) {
        nextLickCheck = sampleLickDelay(false);
        triggerLick();
      }
    }

    if (yawnTimer > 0) yawnTimer = Math.max(0, yawnTimer - dt);
    if (happySquintTimer > 0) happySquintTimer = Math.max(0, happySquintTimer - dt);
    // Smoothly track targetRubIntensity across sub-steps without intra-frame sawtooth jumps!
    const rubRate = targetRubIntensity > rubIntensity ? 10.0 : 4.5;
    rubIntensity += (targetRubIntensity - rubIntensity) * Math.min(1, dt * rubRate);
    // Integrate belly-rub & clingy-begging phases monotonically (no time * variableFreq!)
    bellyPhase = (bellyPhase + (0.75 + rubIntensity * 1.15) * dt) % 1;
    if (wBeg > 0.01) {
      begPhase = (begPhase + (1.15 + rubIntensity * 0.45) * dt) % 1;
    } else {
      begPhase = 0;
    }

    if (!kin.externalSpeedDriven) {
      kin.axLocalX *= Math.exp(-12 * dt);
      kin.axLocalZ *= Math.exp(-12 * dt);
      kin.ayVox *= Math.exp(-12 * dt);
    }

    // 3. Stride-locked gait phase integration
    const speedNorm = THREE.MathUtils.clamp(gaitSpeed / runSpeedNominal, 0, 1.15);
    const speed01 = Math.min(1, speedNorm);
    const locoBlend = THREE.MathUtils.clamp(gaitSpeed / 1.45, 0, 1)
      * Math.max(0, 1 - wGrab - wSleep * 0.9 - wSit * 0.85 - wBeg * 0.95 - wBow - wHowl - wScratch - wDig - wSpin - wGroundSniff - wGuilty)
      * groundRollMask;

    const halfStride = legHeight * THREE.MathUtils.lerp(0.24, 0.56, Math.pow(speed01, 0.68));
    const stanceFrac = THREE.MathUtils.lerp(0.62, 0.38, speed01);
    const cycleLengthVox = Math.max(1.8, (2 * halfStride) / stanceFrac);
    if (gaitSpeed > 0.03) {
      gaitPhase = (gaitPhase + (gaitSpeed / cycleLengthVox) * dt) % 1;
    }

    const walkToTrot = THREE.MathUtils.smoothstep(speed01, 0.28, 0.58);
    const trotToGallop = THREE.MathUtils.smoothstep(speed01, 0.68, 0.92);

    // 4. Grabbed double-pendulum & torso suspension physics
    const previewSwayX = (!kin.externalSpeedDriven && effectiveGrab)
      ? Math.sin(time * 2.2) * 34 + Math.sin(time * 4.7) * 14
      : 0;
    const previewSwayZ = (!kin.externalSpeedDriven && effectiveGrab)
      ? Math.cos(time * 1.8) * 26
      : 0;

    const totalAx = kin.axLocalX + previewSwayX;
    const totalAz = kin.axLocalZ + previewSwayZ + fwdAccel * 2.2;

    const GRAVITY_VOX = 185;
    const pendRollTarget = -Math.atan(totalAx / GRAVITY_VOX) * 0.68;
    const pendPitchTarget = Math.atan(totalAz / GRAVITY_VOX) * 0.64;
    const pendRoll = stepSpring(spPendRoll, effectiveGrab ? pendRollTarget : 0, 13.5, 0.34, dt);
    const pendPitch = stepSpring(spPendPitch, effectiveGrab ? pendPitchTarget : 0, 13.0, 0.36, dt);

    const dragMag = Math.hypot(kin.axLocalX, kin.axLocalZ, kin.ayVox);
    const targetKick = effectiveGrab ? THREE.MathUtils.clamp(0.14 + (dragMag / GRAVITY_VOX) * 0.48, 0.14, 0.88) : 0;
    grabKick += (targetKick - grabKick) * Math.min(1, dt * (targetKick > grabKick ? 6.0 : 1.6));

    const groundWeight = Math.max(0, 1 - wGrab - wAir);
    const accelPitchTarget = THREE.MathUtils.clamp(-fwdAccel * 0.0042 - Math.atan(kin.axLocalZ / GRAVITY_VOX) * 0.18, -0.15, 0.17) * groundWeight * groundRollMask;
    const turnRollTarget = THREE.MathUtils.clamp(-kin.yawRate * 0.045 - Math.atan(kin.axLocalX / GRAVITY_VOX) * 0.18, -0.15, 0.15) * groundWeight * groundRollMask;
    const dynPitch = stepSpring(spBodyPitch, accelPitchTarget, 17, 0.62, dt);
    const dynRoll = stepSpring(spBodyRoll, turnRollTarget, 17, 0.65, dt);
    const suspY = stepSpring(spSuspY, 0, 19.5, 0.56, dt);

    // 5. Breed-Aware Breathing, Exertion Panting (Mouth-Only vs Tongue-Out), & Occasional Nose Licking
    const isPanting = !effectiveSleep && !effectiveEat && !effectiveBark && !effectiveHowl
      && !effectivePlaydead && !effectiveSneeze && yawnTimer <= 0 && (
      targetState === 'pant' || heatPantingNow
    );

    let pantOpenScale = 0;
    let overLipTarget = 0;
    if (isPanting) {
      if (targetState === 'pant') {
        // Explicit '哈气' preview reflects this breed's signature panting style:
        // Shiba / Poodle / Sighthound / Dachshund open mouth only (previewTongue === 0); others drape moderately
        pantOpenScale = habits.previewTongue > 0.05 ? 0.84 : 0.68;
        overLipTarget = habits.previewTongue;
      } else {
        // Real post-run / sprint fatigue:
        // Tier 1 (mouthPantAt .. tongueOutAt): open mouth only, tongue stays inside!
        // Tier 2 (>= tongueOutAt, truly winded): tongue extends according to breed's maxTongue!
        const mouthSpan = Math.max(0.12, habits.tongueOutAt - habits.mouthPantAt);
        const mildT = THREE.MathUtils.clamp((staminaHeat - habits.mouthPantAt) / mouthSpan, 0, 1);
        pantOpenScale = THREE.MathUtils.lerp(0.46, 0.76, mildT);
        if (staminaHeat >= habits.tongueOutAt) {
          const heavySpan = Math.max(0.08, 1 - habits.tongueOutAt);
          const heavyT = THREE.MathUtils.clamp((staminaHeat - habits.tongueOutAt) / heavySpan, 0, 1);
          pantOpenScale = THREE.MathUtils.lerp(0.76, 0.88, heavyT);
          overLipTarget = habits.maxTongue * heavyT;
        }
      }
    }

    const pantStrength = isPanting ? THREE.MathUtils.clamp(pantOpenScale / 0.84, 0.45, 1.0) : 0;
    const breathFreq = isPanting ? 2.75 : (effectiveSleep ? 0.34 : 0.62 + speed01 * 1.1);
    breathPhase = (breathPhase + breathFreq * tempo * dt) % 1;
    pantPhase = (pantPhase + 2.85 * dt) % 1;
    const breathWave = Math.sin(breathPhase * Math.PI * 2);
    const pantRaw = Math.sin(pantPhase * Math.PI * 2);
    const asymPantWave = pantRaw + 0.22 * Math.sin(pantPhase * Math.PI * 4);

    let jawTarget = 0;
    const lickU = lickTimer > 0 ? (1 - lickTimer / lickTotal) : 0;
    const lickEnv = lickTimer > 0 ? Math.sin(Math.PI * lickU) : 0;

    const sneezeLick = sneezeCurves.lick * wSneeze;
    if (yawnTimer > 0) {
      const p = 1 - yawnTimer / yawnTotal;
      const yawnEnv = Math.pow(Math.sin(Math.PI * p), 0.78);
      jawTarget = 1.38 * jawOpenUnit * yawnEnv;
      overLipTarget = 0.48 * yawnEnv;
    } else if (effectiveEat) {
      const chomp = Math.abs(Math.sin(time * 13.0));
      jawTarget = (0.12 + 0.92 * chomp) * jawOpenUnit;
      overLipTarget = 0;
    } else if (wPlaydead > 0.05) {
      jawTarget = 0.62 * jawOpenUnit * wPlaydead;
      overLipTarget = 0.76 * wPlaydead;
    } else if (wBark > 0.05) {
      jawTarget = 1.18 * barkBurst * jawOpenUnit * wBark;
      overLipTarget = 0;
    } else if (wHowl > 0.05) {
      jawTarget = (0.14 + 0.84 * howlEnvVal + 0.08 * Math.sin(howlPhase * Math.PI * 10) * howlEnvVal) * jawOpenUnit * wHowl;
      overLipTarget = 0;
    } else if (wSneeze > 0.05) {
      jawTarget = (0.34 * sneezeCurves.inhale + 0.84 * sneezeCurves.snap + 0.50 * sneezeCurves.lick) * jawOpenUnit * wSneeze;
      overLipTarget = 0;
    } else if (isPanting) {
      jawTarget = (pantOpenScale + 0.12 * pantStrength * asymPantWave) * jawOpenUnit;
    } else if (lickTimer > 0) {
      jawTarget = 0.50 * jawOpenUnit * lickEnv;
    }

    const jawAngle = Math.max(0, stepSpring(spJaw, jawTarget, (effectiveBark || effectiveSneeze) ? 34 : 22, 0.84, dt));
    const tongueOverLip = THREE.MathUtils.clamp(stepSpring(spTongueOver, overLipTarget, 13, 0.86, dt), 0, 1.0);

    // Stochastic Eyelid Blinking + Sleep Close + Happy/Nuzzle/Belly Squint
    let blinkPulse = 0;
    if (blinkElapsed >= 0) {
      blinkElapsed += dt;
      if (blinkElapsed >= blinkDuration) {
        blinkElapsed = -1;
        if (queuedDoubleBlink) {
          queuedDoubleBlink = false;
          nextBlinkIn = 0.11;
        } else {
          const baseWait = effectiveGrab ? 1.5 : 2.1;
          nextBlinkIn = baseWait + random() * 3.1;
        }
      } else {
        const u = blinkElapsed / blinkDuration;
        blinkPulse = u < 0.38
          ? Math.sin((u / 0.38) * (Math.PI / 2))
          : Math.cos(((u - 0.38) / 0.62) * (Math.PI / 2));
      }
    } else {
      nextBlinkIn -= dt;
      if (nextBlinkIn <= 0) {
        blinkElapsed = 0;
        blinkDuration = 0.17 + random() * 0.05;
        queuedDoubleBlink = random() < 0.24;
      }
    }

    const yawnSquint = yawnTimer > 0 ? Math.sin(Math.PI * (1 - yawnTimer / yawnTotal)) : 0;
    const happySquint = (happySquintTimer > 0 || effectiveEat) ? 0.40 : 0;
    const bellySquint = wBelly * (0.32 + rubIntensity * 0.42);
    const nuzzleSquint = wNuzzle * (0.64 + rubIntensity * 0.22);
    const begSweetSquint = wBeg * (0.14 + rubIntensity * 0.25);
    const shakeoffSquint = 0.84 * shakeoffBrace * wShakeoff;
    const howlClose = (0.16 + 0.84 * howlEnvVal) * wHowl;
    const scratchSquint = .48 * wScratch;
    const playdeadClose = wPlaydead;
    const sneezeSquint = Math.max(0.88 * sneezeCurves.inhale, sneezeCurves.snap) * wSneeze;
    const guiltySquint = 0.24 * wGuilty;
    const barkSquint = 0.22 * barkBurst * wBark;
    const digSquint = 0.22 * wDig;
    const eyeTarget = Math.max(
      wSleep, yawnSquint, blinkPulse, happySquint, bellySquint, nuzzleSquint, begSweetSquint,
      shakeoffSquint, howlClose, scratchSquint, playdeadClose, sneezeSquint, guiltySquint, barkSquint, digSquint,
    );
    const eyeClose = THREE.MathUtils.clamp(stepSpring(spEyeClose, eyeTarget, 42, 0.88, dt), 0, 1);

    // 6. Happy hop profile
    let happyDy = 0;
    let happyAir = 0;
    let happyCrouch = 0;
    if (wHappy > 0.01) {
      happyPhase = (happyPhase + 1.06 * dt) % 1;
      const u = happyPhase;
      const crouchDepth = Math.min(0.8, legHeight * 0.2);
      const jumpPeak = Math.min(2.4, 1.35 + legHeight * 0.2);
      if (u < 0.22) {
        const p = Math.sin((u / 0.22) * Math.PI);
        happyDy = -crouchDepth * p;
        happyCrouch = p;
      } else if (u < 0.78) {
        const p = Math.sin(((u - 0.22) / 0.56) * Math.PI);
        happyDy = jumpPeak * p;
        happyAir = p;
      } else {
        const p = Math.sin(((u - 0.78) / 0.22) * Math.PI);
        happyDy = -crouchDepth * 0.6 * p;
        happyCrouch = p * 0.6;
      }
    } else {
      happyPhase = 0;
    }

    // 7. Ground Belly-Up, Play-Dead Side Flop & 360 Barrel-Roll Kinematics (exact floor-flush support envelope!)
    const rawBarrelPhi = (rollRunning && rollPhase < 1.0)
      ? bellyRollSign * evalBarrelRollAngle(rollU)
      : abortRollPhi;

    // Belly-up target roll (~146 deg tilted toward camera!) + gentle happy rock driven by monotonic bellyPhase
    const bellyWiggle = Math.sin(bellyPhase * Math.PI * 2) * (0.035 + rubIntensity * 0.065);
    const bellyPhi = (bellyRollSign * 2.54 + bellyWiggle) * wBelly;
    // Play-dead side-lying flop (rz ≈ -PI/2 on default facing): distinct from belly-up!
    const playdeadPhi = (bellyRollSign * (Math.PI / 2) - bellyRollSign * playdeadStiff * 0.045) * wPlaydead;

    const activeGroundPhi = (rollRunning || Math.abs(abortRollPhi) > 0.005) ? rawBarrelPhi : (bellyPhi + playdeadPhi);
    const rollOrBellyBlend = Math.max(wBelly, rollEnv);
    const groundRollBlend = Math.max(rollOrBellyBlend, wPlaydead);
    // Lower into the roll/flop. The floor probe places the lowest posed voxel on the ground.
    const groundRollFloorDy = -legHeight * groundRollBlend;
    // Strict 2*PI-periodic lateral roll offset (0 at 0 deg, peaks at 180 deg belly-up, 0 at 360 deg!)
    const groundRollShiftX = -bellyRollSign * (0.5 - 0.5 * Math.cos(activeGroundPhi)) * 0.62 * rollOrBellyBlend;

    // 8. Compute Torso (BodyRig) composite physical transform
    const walkBobAmp = Math.min(0.36, 0.12 + legHeight * 0.04) * (1 - trotToGallop * 0.4);
    const gallopHopAmp = Math.min(0.92, 0.38 + legHeight * 0.09) * trotToGallop;
    const gaitVault = (Math.abs(Math.sin(gaitPhase * Math.PI * 2)) * walkBobAmp
      + Math.max(0, Math.sin((gaitPhase - 0.08) * Math.PI * 2)) * gallopHopAmp) * locoBlend;
    const gaitPitch = (Math.cos(gaitPhase * Math.PI * 4) * 0.022 * (1 - trotToGallop)
      + Math.sin((gaitPhase + 0.18) * Math.PI * 2) * 0.14 * trotToGallop) * locoBlend;
    const gaitRoll = Math.sin(gaitPhase * Math.PI * 2) * 0.032 * (1 - walkToTrot * 0.45) * locoBlend;
    const gaitYaw = Math.sin(gaitPhase * Math.PI * 2) * 0.024 * (1 - walkToTrot * 0.6) * locoBlend;

    const clampedSuspY = THREE.MathUtils.clamp(suspY, -legHeight * 0.48, legHeight * 0.75);
    const eatDrop = -Math.min(0.44, legHeight * 0.12) * wEat;
    const grabVertPull = -Math.atan(kin.ayVox / GRAVITY_VOX) * 0.32 * wGrab;
    const breathAmp = isPanting ? 0.06 : (effectiveSleep ? 0.14 : (effectivePlaydead ? 0.015 : 0.10));

    // Weight shift onto supporting foreleg during handshake ('shake') & clingy sway during 'beg' ("求抱抱 / 撒娇")
    const shakeShiftX = -shakeSide * 0.26 * wShake;
    const shakeLeanRz = shakeSide * 0.095 * wShake;
    const begSwayWave = Math.sin(begPhase * Math.PI * 2);
    const begPumpBounce = Math.max(0, Math.sin(begPhase * Math.PI * 4)) * 0.16 * wBeg;

    const shakeoffBodyRz = shakeoffBodyWave * 0.34 * shakeoffEnv * wShakeoff;
    const spinBob = Math.abs(Math.sin(spinGaitPhase * Math.PI * 2)) * Math.min(0.28, 0.12 + legHeight * 0.03) * wSpin;
    const sniffBob = (-Math.min(0.28, legHeight * 0.08)
      + Math.abs(Math.sin(sniffWalkPhase * Math.PI * 2)) * Math.min(0.18, 0.08 + legHeight * 0.02)) * wGroundSniff;
    const barkDy = (-Math.min(0.22, legHeight * 0.07) * barkAnt
      + Math.min(0.42, 0.22 + legHeight * 0.04) * barkBurst) * wBark;
    const sneezeDy = (0.14 * sneezeCurves.inhale
      - Math.min(0.36, legHeight * 0.12) * sneezeCurves.snap) * wSneeze;
    const shakeoffDy = (-Math.min(0.26, legHeight * 0.08) * shakeoffBrace
      + Math.abs(shakeoffBodyWave) * 0.09 * shakeoffEnv) * wShakeoff;

    const bodyDx = shakeShiftX
      + groundRollShiftX
      + begSwayWave * 0.16 * wBeg
      + shakeoffBodyWave * 0.20 * shakeoffEnv * wShakeoff
      - 0.34 * wScratch * groundRollMask;

    const bodyDz = ((-0.10 * barkAnt + 0.34 * barkBurst) * wBark
      + (-0.16 * sneezeCurves.inhale - 0.30 * sneezeCurves.snap) * wSneeze) * groundRollMask;

    const bodyDy = clampedSuspY * groundRollMask
      + gaitVault
      + sitDrop * wSit * groundRollMask
      + (sitDrop * 0.92 + Math.sin(howlPhase * Math.PI * 8) * 0.08 * howlEnvVal) * wHowl * groundRollMask
      + (scratchDrop + Math.abs(scratchPump) * 0.05) * wScratch * groundRollMask
      + (begDrop + begPumpBounce) * wBeg * groundRollMask
      + (bowDrop + Math.sin(bowPhase * Math.PI * 2) * 0.08) * wBow * groundRollMask
      + (digDrop + Math.abs(Math.sin(digPhase * Math.PI * 4)) * 0.10) * wDig * groundRollMask
      + (-guiltyCrouch) * wGuilty * groundRollMask
      + (spinBob + sniffBob + barkDy + sneezeDy + shakeoffDy) * groundRollMask
      + sleepDrop * wSleep * groundRollMask
      + groundRollFloorDy
      + (grabLift + grabVertPull) * wGrab
      + eatDrop
      + happyDy * wHappy
      + breathWave * breathAmp * (1 - locoBlend * 0.6);

    const bodyRx = dynPitch
      + gaitPitch
      - sitAlpha * wSit * groundRollMask
      - (sitAlpha * 0.92 + 0.05 * howlEnvVal + Math.sin(howlPhase * Math.PI * 8) * 0.015 * howlEnvVal) * wHowl * groundRollMask
      - scratchAlpha * wScratch * groundRollMask
      - (begTheta + Math.sin(begPhase * Math.PI * 4) * 0.035) * wBeg * groundRollMask
      + (bowAlpha + Math.sin(bowPhase * Math.PI * 2) * 0.025) * wBow * groundRollMask
      + (digAlpha + Math.sin(digPhase * Math.PI * 4) * 0.04) * wDig * groundRollMask
      + (0.06 * shakeoffBrace) * wShakeoff * groundRollMask
      + (-0.025) * wTilt * groundRollMask
      + (0.07 * barkAnt - 0.18 * barkBurst) * wBark * groundRollMask
      + (Math.sin(spinGaitPhase * Math.PI * 2) * 0.03) * wSpin * groundRollMask
      + (sniffAlpha + Math.cos(sniffWalkPhase * Math.PI * 4) * 0.018) * wGroundSniff * groundRollMask
      + (-0.09 * sneezeCurves.inhale + sneezePitch * sneezeCurves.snap) * wSneeze * groundRollMask
      + guiltyAlpha * wGuilty * groundRollMask
      + 0.04 * wSleep
      + 0.06 * wSniff
      + (-0.23 + pendPitch * 0.62) * wGrab
      + THREE.MathUtils.clamp(-kin.vyVox * 0.004, -0.14, 0.18) * wAir
      + (0.13 + Math.sin(time * 13.0) * 0.03) * wEat * fit.eatDip
      + (-happyAir * 0.16 + happyCrouch * 0.12) * wHappy
      + breathWave * (isPanting ? 0.014 : (effectivePlaydead ? 0 : 0.010));

    const bodyRz = dynRoll
      + gaitRoll
      + shakeLeanRz
      + Math.cos(begPhase * Math.PI * 2) * 0.065 * wBeg
      + Math.sin(bowPhase * Math.PI * 4) * 0.024 * wBow * groundRollMask
      + shakeoffBodyRz * groundRollMask
      + tiltVal * 0.045 * wTilt * groundRollMask
      + (.043 + scratchPump * .013) * wScratch * groundRollMask
      + Math.sin(digPhase * Math.PI * 4) * 0.05 * wDig * groundRollMask
      + 0.075 * wSpin * groundRollMask
      + Math.sin(sniffWalkPhase * Math.PI * 2) * 0.024 * wGroundSniff * groundRollMask
      + Math.sin(guiltyPhase * Math.PI * 2) * 0.03 * wGuilty * groundRollMask
      + activeGroundPhi
      + pendRoll * 0.68 * wGrab
      + Math.sin(happyPhase * Math.PI * 4) * 0.04 * wHappy;

    const bodyRy = gaitYaw
      + activeSpinYaw
      - pendRoll * 0.18 * wGrab
      + shakeSide * 0.05 * wShake
      + begSwayWave * 0.11 * wBeg
      + 0.06 * wScratch * groundRollMask
      + Math.sin(sniffWalkPhase * Math.PI * 2) * 0.04 * wGroundSniff * groundRollMask;

    applyJointPose(bones.body, bodyDx, bodyDy, bodyDz, bodyRx, bodyRy, bodyRz);

    // 9. Compute all 4 Legs (gait, sit, handshake paw lift, belly-up joyful air kicks, barrel roll tuck, scruff dangle)
    const clearHeight = Math.min(legHeight * 0.34, 0.24 + legHeight * 0.11 * (0.65 + 0.35 * speed01));
    const crouchCompression = Math.max(0, -clampedSuspY) * groundWeight * groundRollMask * (1 - wSleep) * (1 - wSit * 0.5);
    const cosKnee = THREE.MathUtils.clamp((legHeight - crouchCompression) / legHeight, 0.55, 1);
    const kneeFlexAngle = Math.acos(cosKnee);

    for (let i = 0; i < 4; i++) {
      const side = legSides[i];
      const isFront = legIsFront[i];

      const phaseOffset = lerpPhase(lerpPhase(PHASE_WALK[i], PHASE_TROT[i], walkToTrot), PHASE_GALLOP[i], trotToGallop);
      const legU = (gaitPhase + phaseOffset) % 1;
      const gaitLeg = evalLegCycle(legU, halfStride, stanceFrac, clearHeight);

      let targetRx = gaitLeg.rx * locoBlend;
      let targetRz = 0;
      let targetDy = gaitLeg.dy * locoBlend;

      targetRx += (isFront ? -1 : 1) * kneeFlexAngle * 0.85;
      targetRz += side * kneeFlexAngle * 0.12;

      // Sit pose
      if (wSit > 0.002) {
        targetRx += (isFront ? sitAlpha : sitHindTuck) * wSit * groundRollMask;
      }

      // Handshake ('shake'): offer selected front paw toward cursor while supporting front leg braces weight!
      if (wShake > 0.002 && isFront) {
        if (side === shakeSide) {
          const shakeBob = Math.sin(time * 5.2) * 0.11;
          const cursorFollowPitch = -THREE.MathUtils.clamp(kin.lookY, -0.6, 0.8) * 0.18;
          const offerRx = -0.84 + shakeBob + cursorFollowPitch;
          targetRx = THREE.MathUtils.lerp(targetRx, offerRx, Math.min(1, wShake));
          targetRz = THREE.MathUtils.lerp(targetRz, -shakeSide * 0.15, Math.min(1, wShake));
          targetDy = THREE.MathUtils.lerp(targetDy, 0.30, Math.min(1, wShake));
        } else {
          // Supporting front leg plants slightly inward under center of gravity
          targetRz += -shakeSide * 0.08 * wShake;
        }
      }

      // Beg for Hugs / Act Cute ('beg' — "求抱抱 / 撒娇"):
      // Hind legs plant solidly forward on the floor; both front paws clasp inward & pump eagerly upward ("拜拜求抱抱")!
      if (wBeg > 0.002) {
        if (isFront) {
          const pawPump = Math.sin(begPhase * Math.PI * 4 + (side > 0 ? 0 : 0.42)) * 0.24;
          const cursorReach = -THREE.MathUtils.clamp(kin.lookY, -0.3, 0.8) * 0.16;
          const begFrontRx = -0.46 + pawPump + cursorReach;
          const begFrontRz = -side * (0.21 + Math.sin(begPhase * Math.PI * 4) * 0.05);
          targetRx = THREE.MathUtils.lerp(targetRx, begFrontRx, Math.min(1, wBeg));
          targetRz = THREE.MathUtils.lerp(targetRz, begFrontRz, Math.min(1, wBeg));
          targetDy = THREE.MathUtils.lerp(targetDy, 0.26, Math.min(1, wBeg));
        } else {
          targetRx = THREE.MathUtils.lerp(targetRx, begHindRx, Math.min(1, wBeg));
          targetRz = THREE.MathUtils.lerp(targetRz, side * 0.14, Math.min(1, wBeg));
          targetDy = THREE.MathUtils.lerp(targetDy, 0, Math.min(1, wBeg));
        }
      }

      // Belly-Up ('belly'): paws folded & wiggling happily in the air (driven by monotonic bellyPhase — zero phase jump!)
      if (wBelly > 0.002) {
        const kickAmp = (isFront ? 0.11 : 0.16) + rubIntensity * (isFront ? 0.14 : 0.28);
        const kickWave = Math.sin(bellyPhase * Math.PI * 2 + (side > 0 ? 0 : Math.PI) + (isFront ? 0 : 0.9));
        const bellyLegRx = (isFront ? 0.44 : -0.34) + kickWave * kickAmp;
        const bellyLegRz = side * (isFront ? 0.16 : 0.24) + Math.cos(bellyPhase * Math.PI * 2 + side) * 0.05;
        targetRx = THREE.MathUtils.lerp(targetRx, bellyLegRx, Math.min(1, wBelly));
        targetRz = THREE.MathUtils.lerp(targetRz, bellyLegRz, Math.min(1, wBelly));
        targetDy = THREE.MathUtils.lerp(targetDy, isFront ? 0.18 : 0.12, Math.min(1, wBelly));
      }

      // 360 Barrel Roll ('roll'): tuck legs in cleanly & paddle smoothly over the top
      if (rollEnv > 0.002) {
        const paddle = Math.sin(rollU * Math.PI * 4 + (side > 0 ? 0 : Math.PI)) * 0.18 * rollEnv;
        const rollLegRx = (isFront ? -1.18 : 1.18) + paddle;
        const rollLegRz = side * 0.14;
        targetRx = THREE.MathUtils.lerp(targetRx, rollLegRx, rollEnv);
        targetRz = THREE.MathUtils.lerp(targetRz, rollLegRz, rollEnv);
        targetDy = THREE.MathUtils.lerp(targetDy, 0.22, rollEnv);
      }

      // Sleep sploot
      if (wSleep > 0.002) {
        targetRx += (isFront ? -1.61 : 1.52) * wSleep;
        targetRz += side * (isFront ? 0.08 : 0.10) * wSleep;
      }

      // Play Bow / Stretch ('bow')
      if (wBow > 0.002) {
        const bowLegRx = isFront ? (bowFrontRx - Math.sin(bowPhase * Math.PI * 2) * 0.04) : bowHindRx;
        targetRx = THREE.MathUtils.lerp(targetRx, bowLegRx, Math.min(1, wBow) * groundRollMask);
        targetRz = THREE.MathUtils.lerp(targetRz, side * (isFront ? 0.08 : 0.06), Math.min(1, wBow) * groundRollMask);
        targetDy = THREE.MathUtils.lerp(targetDy, 0, Math.min(1, wBow) * groundRollMask);
      }

      // Shake Off ('shakeoff'): planted wide stance stabilizing the rolling torso above
      if (wShakeoff > 0.002) {
        targetRx += (isFront ? -0.10 : 0.10) * shakeoffBrace * wShakeoff * groundRollMask;
        targetRz += (side * 0.10 * shakeoffBrace * wShakeoff - shakeoffBodyRz * 0.55) * groundRollMask;
      }

      // Bark ('bark'): brief front bounce & hind push
      if (wBark > 0.002) {
        if (isFront) {
          targetRx += (0.10 * barkAnt - (side > 0 ? 0.26 : 0.22) * barkBurst) * wBark * groundRollMask;
          targetDy += 0.18 * barkBurst * wBark * groundRollMask;
        } else {
          targetRx += (-0.08 * barkAnt + 0.16 * barkBurst) * wBark * groundRollMask;
        }
      }

      // Howl ('howl'): seated braced stance
      if (wHowl > 0.002) {
        targetRx = THREE.MathUtils.lerp(targetRx, isFront ? sitAlpha * 0.92 : sitHindTuck * 0.92, Math.min(1, wHowl) * groundRollMask);
      }

      // Scratch Ear ('scratch'): left hind leg raised & rapid-pumping near ear base
      if (wScratch > 0.002) {
        const wb = Math.min(1, wScratch) * groundRollMask;
        if (!isFront && side > 0) {
          targetRx = THREE.MathUtils.lerp(targetRx, scratchHindRx + scratchPump * .048, wb);
          targetRz = THREE.MathUtils.lerp(targetRz, 0.12, wb);
          targetDy = THREE.MathUtils.lerp(targetDy, Math.min(0.45, legHeight * 0.14), wb);
        } else if (!isFront) {
          targetRx = THREE.MathUtils.lerp(targetRx, scratchHindBraceRx, wb);
          targetRz = THREE.MathUtils.lerp(targetRz, 0, wb);
          targetDy = THREE.MathUtils.lerp(targetDy, 0, wb);
        } else if (side > 0) {
          targetRx = THREE.MathUtils.lerp(targetRx, scratchAlpha + 0.08, wb);
          targetRz = THREE.MathUtils.lerp(targetRz, -0.10, wb);
        } else {
          targetRx = THREE.MathUtils.lerp(targetRx, scratchAlpha, wb);
          targetRz = THREE.MathUtils.lerp(targetRz, -0.14, wb);
        }
      }

      // Dig ('dig'): alternating rapid forepaw digging strokes, braced hind legs
      if (wDig > 0.002) {
        const wd = Math.min(1, wDig) * groundRollMask;
        if (isFront) {
          const digLeg = evalDigLeg(digPhase * 2, side > 0 ? 0.0 : 0.5, digAlpha, digFrontLift);
          targetRx = THREE.MathUtils.lerp(targetRx, digLeg.rx, wd);
          targetDy = THREE.MathUtils.lerp(targetDy, digLeg.dy, wd);
        } else {
          targetRx = THREE.MathUtils.lerp(targetRx, -digAlpha + 0.10, wd);
          targetRz = THREE.MathUtils.lerp(targetRz, side * 0.06, wd);
        }
      }

      // Chase Tail ('spin'): fast trotting steps
      if (wSpin > 0.002) {
        const ws = Math.min(1, wSpin) * groundRollMask;
        const spinLeg = evalLegCycle((spinGaitPhase + PHASE_TROT[i]) % 1, legHeight * 0.36, 0.50, Math.min(legHeight * 0.32, 0.24 + legHeight * 0.10));
        targetRx = THREE.MathUtils.lerp(targetRx, spinLeg.rx, ws);
        targetDy = THREE.MathUtils.lerp(targetDy, spinLeg.dy, ws);
      }

      // Sniff Ground ('sniff'): slow creeping walk steps
      if (wGroundSniff > 0.002) {
        const wg = Math.min(1, wGroundSniff) * groundRollMask;
        const sniffLeg = evalLegCycle((sniffWalkPhase + PHASE_WALK[i]) % 1, legHeight * 0.22, 0.66, Math.min(legHeight * 0.20, 0.16 + legHeight * 0.06));
        targetRx = THREE.MathUtils.lerp(targetRx, isFront ? (sniffLeg.rx - sniffAlpha) : sniffLeg.rx, wg);
        targetDy = THREE.MathUtils.lerp(targetDy, isFront ? (sniffLeg.dy + sniffFrontLift) : sniffLeg.dy, wg);
      }

      // Play Dead ('playdead'): side-lying stiffened legs that settle totally still
      if (wPlaydead > 0.002) {
        const wp = Math.min(1, wPlaydead);
        const pdRx = isFront
          ? (side > 0 ? (-0.18 - 0.14 * playdeadStiff) : (0.06 + 0.12 * playdeadStiff))
          : (side > 0 ? (0.16 + 0.12 * playdeadStiff) : (-0.06 - 0.10 * playdeadStiff));
        const pdRz = isFront ? (side > 0 ? -0.08 : 0.10) : (side > 0 ? -0.06 : 0.12);
        targetRx = THREE.MathUtils.lerp(targetRx, pdRx, wp);
        targetRz = THREE.MathUtils.lerp(targetRz, pdRz, wp);
        targetDy = THREE.MathUtils.lerp(targetDy, 0, wp);
      }

      // Sneeze ('sneeze'): brief inhale brace -> front splay recoil
      if (wSneeze > 0.002) {
        if (isFront) {
          targetRx += (0.08 * sneezeCurves.inhale - 0.30 * sneezeCurves.snap) * wSneeze * groundRollMask;
          targetRz += side * 0.12 * sneezeCurves.snap * wSneeze * groundRollMask;
          targetDy += sneezeFrontLift * sneezeCurves.snap * wSneeze * groundRollMask;
        } else {
          targetRx += (-0.06 * sneezeCurves.inhale + 0.18 * sneezeCurves.snap) * wSneeze * groundRollMask;
        }
      }

      // Guilty ('guilty'): low crouched stance
      if (wGuilty > 0.002) {
        const wg = Math.min(1, wGuilty) * groundRollMask;
        targetRx = THREE.MathUtils.lerp(targetRx, isFront ? (-guiltyKnee - guiltyAlpha) : (guiltyKnee - guiltyAlpha), wg);
        targetRz = THREE.MathUtils.lerp(targetRz, side * 0.08, wg);
        targetDy = THREE.MathUtils.lerp(targetDy, isFront ? guiltyFrontLift : 0, wg);
      }

      // Eat crouch
      if (wEat > 0.002) {
        targetRx += (isFront ? -0.13 : 0.09) * wEat;
      }

      // Happy jump kick
      if (wHappy > 0.002) {
        const asym = side > 0 ? 1.0 : 0.82;
        targetRx += (isFront ? (-happyAir * 0.54 * asym + happyCrouch * 0.24) : (happyAir * 0.44 * asym - happyCrouch * 0.24)) * wHappy;
      }

      // Airborne freefall brace
      if (wAir > 0.002) {
        targetRx += (isFront ? -0.22 : 0.20) * wAir;
        targetRz += side * 0.09 * wAir;
      }

      // Grabbed scruff dangle
      if (wGrab > 0.002) {
        const paddleWave = Math.sin(time * 9.2 + (side > 0 ? 0 : Math.PI) + (isFront ? 0 : 0.7));
        const paddleAmp = grabKick * (isFront ? 0.26 : 0.22);
        const hangBase = isFront ? 0.23 : 0.39;
        const pendGain = isFront ? 0.92 : 1.18;
        const vertStretch = Math.atan(kin.ayVox / GRAVITY_VOX) * 0.16;

        const grabRx = hangBase + pendPitch * pendGain + paddleWave * paddleAmp + vertStretch;
        const grabRz = side * (isFront ? 0.095 : 0.085) + pendRoll * (isFront ? 0.78 : 0.88);
        targetRx = THREE.MathUtils.lerp(targetRx, grabRx, Math.min(1, wGrab));
        targetRz = THREE.MathUtils.lerp(targetRz, grabRz, Math.min(1, wGrab));
        targetDy = THREE.MathUtils.lerp(targetDy, 0, Math.min(1, wGrab));
      }

      const legOmega = (effectiveScratch || effectiveDig) ? 46 : 32;
      const rx = stepSpring(spLegRx[i], targetRx, legOmega, 0.84, dt);
      const rz = stepSpring(spLegRz[i], targetRz, 28, 0.84, dt);
      const dy = stepSpring(spLegDy[i], targetDy, 34, 0.86, dt);
      let splay = 0;
      let legDz = 0;
      if (!isFront) {
        splay = side * fit.sitSplay * (wSit + wHowl * 0.92) * groundRollMask;
        if (wScratch > 0.002) {
          const scratchLegY = side > 0 ? scratchSplay : -fit.sitSplay * 0.9;
          splay = THREE.MathUtils.lerp(splay, scratchLegY, Math.min(1, wScratch) * groundRollMask);
          if (side > 0) legDz = scratchReachZ * Math.min(1, wScratch) * groundRollMask;
        }
      }
      applyJointPose(legBones[i], 0, dy, legDz, rx, splay, rz);
    }

    // 10. Head, Neck Follow-Through, Curious Sniff, Affectionate Nuzzle & Cursor Gaze
    const yawnEnv = yawnTimer > 0 ? Math.sin(Math.PI * (1 - yawnTimer / yawnTotal)) : 0;
    const upsideDown = Math.max(0, -Math.cos(activeGroundPhi)) * rollOrBellyBlend;
    const fold = rollFold(activeGroundPhi) * rollOrBellyBlend;
    const sniffTwitch = Math.sin(time * 9.5) * 0.016 * wSniff;
    const nuzzleSway = Math.sin(time * 4.2) * (0.09 + rubIntensity * 0.08) * wNuzzle;
    const idleHeadMask = Math.max(0, 1 - locoBlend * 0.7 - wSleep - wTilt - wSpin - wScratch
      - wShakeoff - wHowl - wPlaydead - wSneeze - wGuilty - wGroundSniff - wBow - wBark - wDig);

    const headTargetRx = breathWave * 0.028 * (1 - wPlaydead)
      - gaitPitch * 0.55
      - Math.abs(Math.sin(gaitPhase * Math.PI * 2)) * 0.045 * locoBlend
      + sitAlpha * 0.92 * wSit * groundRollMask
      + (sitAlpha * 0.92 - (0.28 + 0.60 * howlEnvVal) - Math.sin(howlPhase * Math.PI * 8) * 0.03 * howlEnvVal) * wHowl * groundRollMask
      + (scratchAlpha * .64 + .20 + scratchPump * .03) * wScratch * groundRollMask
      + begTheta * 0.72 * wBeg * groundRollMask // gazes eagerly upward at you while standing on hind legs!
      + (-bowAlpha * 1.12 - 0.14 + Math.sin(bowPhase * Math.PI * 2) * 0.04) * wBow * groundRollMask
      + (0.16 * shakeoffBrace) * wShakeoff * groundRollMask
      + (-0.05 + Math.sin(tiltPhase * Math.PI * 2) * 0.02) * wTilt * groundRollMask
      + (0.08 * barkAnt - 0.22 * barkBurst) * wBark * groundRollMask
      + (0.34 * fit.eatDip + 0.08 + Math.sin(digPhase * Math.PI * 4) * 0.06) * wDig * groundRollMask
      + (0.08 + Math.sin(spinGaitPhase * Math.PI * 2) * 0.03) * wSpin * groundRollMask
      + (0.44 * fit.eatDip + 0.08 + Math.sin(sniffWalkPhase * Math.PI * 16) * 0.032) * wGroundSniff * groundRollMask
      + (0.08 - playdeadStiff * 0.04) * wPlaydead
      + (-0.34 * sneezeCurves.inhale + 0.56 * fit.eatDip * sneezeCurves.snap + sneezeCurves.tremble * 0.03) * wSneeze * groundRollMask
      + (0.24 * fit.eatDip + 0.04) * wGuilty * groundRollMask
      + fit.sleepDip * wSleep
      + 0.48 * upsideDown // curls chin & head upward toward chest so ears stay cleanly above the floor!
      + (-0.14 + sniffTwitch) * wSniff
      + 0.08 * wNuzzle
      + (0.21 - pendPitch * 0.38) * wGrab
      + (0.36 + Math.sin(time * 13.0) * 0.15) * wEat * fit.eatDip
      + (-happyAir * 0.14 + happyCrouch * 0.1) * wHappy
      - yawnEnv * 0.15
      - (isPanting ? asymPantWave * 0.018 * pantStrength : 0);

    const headTargetRy = Math.sin(time * 1.15 * tempo) * .045 * idleHeadMask
      + Math.sin(gaitPhase * Math.PI * 2) * 0.04 * (1 - trotToGallop) * locoBlend
      - 0.06 * wSleep
      + shakeSide * 0.07 * wShake
      + Math.sin(bowPhase * Math.PI * 2) * 0.08 * wBow * groundRollMask
      + Math.sin(shakeoffWaveAngle - 0.3) * 0.15 * shakeoffEnv * wShakeoff * groundRollMask
      - tiltVal * 0.11 * wTilt * groundRollMask
      + (.61 + scratchPump * .03) * wScratch * groundRollMask
      + Math.sin(digPhase * Math.PI * 2) * 0.10 * wDig * groundRollMask
      + (-0.82 + Math.sin(spinGaitPhase * Math.PI * 2) * 0.08) * wSpin * groundRollMask
      + Math.sin(sniffWalkPhase * Math.PI * 2) * 0.36 * wGroundSniff * groundRollMask
      + (bellyRollSign * 0.04) * wPlaydead
      + Math.sin(guiltyPhase * Math.PI * 2) * 0.28 * wGuilty * groundRollMask
      + nuzzleSway * 0.6
      + Math.sin(time * 6.5) * 0.07 * wEat
      + THREE.MathUtils.clamp(kin.yawRate * 0.045, -0.18, 0.18);

    const headTargetRz = Math.sin(time * 1.15 * tempo - .5) * attention * idleHeadMask
      + 0.14 * wSleep
      - shakeSide * 0.12 * wShake
      + Math.sin(begPhase * Math.PI * 2) * 0.14 * wBeg
      + Math.sin(bowPhase * Math.PI * 2) * 0.06 * wBow * groundRollMask
      + Math.sin(shakeoffWaveAngle) * 0.54 * shakeoffEnv * wShakeoff * groundRollMask
      + (tiltVal * 0.46 + Math.sin(tiltPhase * Math.PI * 4) * 0.02) * wTilt * groundRollMask
      + Math.sin(howlPhase * Math.PI * 4) * 0.03 * howlEnvVal * wHowl * groundRollMask
      + (-.49 + scratchPump * .032) * wScratch * groundRollMask
      - Math.sin(digPhase * Math.PI * 4) * 0.04 * wDig * groundRollMask
      + 0.14 * wSpin * groundRollMask
      + Math.sin(sniffWalkPhase * Math.PI * 2) * 0.10 * wGroundSniff * groundRollMask
      + (-bellyRollSign * 0.12) * wPlaydead
      + (sneezeCurves.tremble * 0.04 + sneezeCurves.recover * 0.12) * wSneeze * groundRollMask
      - Math.sin(guiltyPhase * Math.PI * 2) * 0.14 * wGuilty * groundRollMask
      + nuzzleSway
      + (Math.sin(time * 1.8) * 0.085 - pendRoll * 0.25) * wGrab
      + Math.sin(happyPhase * Math.PI * 2) * 0.08 * wHappy;

    const headDz = 0.26 * wSniff
      + 0.16 * barkBurst * wBark * groundRollMask
      - 0.14 * howlEnvVal * wHowl * groundRollMask
      + (-0.14 * sneezeCurves.inhale + 0.34 * sneezeCurves.snap) * wSneeze * groundRollMask;
    const headDy = -0.35 * wSleep
      + 0.10 * howlEnvVal * wHowl * groundRollMask
      - 0.18 * fit.eatDip * wGroundSniff * groundRollMask
      - 0.26 * fit.eatDip * wGuilty * groundRollMask
      + Math.cos(gaitPhase * Math.PI * 2) * 0.09 * trotToGallop * locoBlend;
    const headOmega = (effectiveShakeoff || effectiveSneeze) ? 48 : 18;
    const headZeta = effectiveShakeoff ? 0.58 : 0.68;
    const headRx = stepSpring(spHeadPitch, headTargetRx, headOmega, headZeta, dt);
    const headRy = stepSpring(spHeadYaw, headTargetRy, effectiveShakeoff ? 42 : 16, 0.72, dt);
    const headRz = stepSpring(spHeadRoll, headTargetRz, headOmega, headZeta, dt);

    applyJointPose(bones.head, 0, headDy, headDz, headRx, headRy, headRz);

    const lookWeight = Math.max(0, 1 - wSleep - wEat - groundRollBlend * 0.85 - locoBlend * 0.75
      - wSpin - wScratch - wShakeoff - wHowl - wSneeze);
    const lx = stepSpring(spLookX, kin.lookX * lookWeight, 14, 0.85, dt);
    const ly = stepSpring(spLookY, kin.lookY * lookWeight, 14, 0.85, dt);
    if (bones.head && (Math.abs(lx) > 0.002 || Math.abs(ly) > 0.002)) {
      LOOK_EULER.set(-ly * 0.17, lx * 0.28, lx * 0.05, 'YXZ');
      LOOK_QUAT.setFromEuler(LOOK_EULER);
      bones.head.quaternion.multiply(LOOK_QUAT);
    }

    // 11. Secondary Ear Physics
    const torsoVertVel = spSuspY.v + (effectiveAir ? kin.vyVox * 0.12 : 0) + (effectiveGrab ? (kin.ayVox / GRAVITY_VOX) * 4.5 : 0);
    const quietEars = effectiveSleep || effectivePlaydead || effectiveGuilty || effectiveTilt || effectiveScratch;
    const twitch = phase => quietEars ? 0 :
      .20 * THREE.MathUtils.smoothstep(Math.sin(time*tempo*2.69+phase),.78,1);
    const twitchL = twitch(attention > 0 ? 0 : 1.92);
    const twitchR = twitch(attention > 0 ? 1.81 : .08);
    const airDragLift = THREE.MathUtils.clamp(-torsoVertVel * (isFloppy ? 0.045 : 0.022), -0.36, 0.44);
    const gaitEarBounce = Math.abs(Math.sin(gaitPhase * Math.PI * 2)) * (isFloppy ? 0.24 : 0.1) * locoBlend;
    const sleepEarRelax = (isFloppy ? 0.18 : -0.14) * wSleep;
    const upsideDownEarFold = (isFloppy ? 0.32 : -0.46) * upsideDown;
    const nuzzleEarRelax = (isFloppy ? 0.16 : -0.20) * wNuzzle;
    // Classic affectionate "撒娇飞机耳" (airplane ears folded softly back/outward) during 'beg'!
    const begAirplaneEar = (isFloppy ? 0.22 : -0.36) * wBeg;

    const tiltPerkL = Math.max(0, tiltVal) * wTilt;
    const tiltRelaxL = Math.max(0, -tiltVal) * wTilt;
    const tiltPerkR = Math.max(0, -tiltVal) * wTilt;
    const tiltRelaxR = Math.max(0, tiltVal) * wTilt;
    const shakeoffEarFling = Math.sin(shakeoffWaveAngle - 1.45) * (isFloppy ? 0.66 : 0.36) * shakeoffEnv * wShakeoff;
    const scratchEarPump = Math.sin(scratchPhase * Math.PI * 12 - 0.5) * (isFloppy ? .108 : .13) * wScratch;

    const sharedEarOut = airDragLift + gaitEarBounce + sleepEarRelax + upsideDownEarFold + nuzzleEarRelax + begAirplaneEar
      + happyAir * (isFloppy ? 0.38 : 0.18) * wHappy
      + Math.abs(Math.sin(bowPhase * Math.PI * 4)) * (isFloppy ? 0.18 : 0.08) * wBow
      + 0.24 * shakeoffEnv * wShakeoff
      + 0.12 * barkBurst * wBark
      + 0.18 * howlEnvVal * wHowl
      + (0.10 + Math.abs(Math.sin(spinGaitPhase * Math.PI * 2)) * (isFloppy ? 0.24 : 0.10)) * wSpin
      + (isFloppy ? 0.10 : 0.04) * wGroundSniff
      + 0.28 * sneezeCurves.snap * wSneeze
      + (isFloppy ? 0.16 : 0.44) * wGuilty;

    const earLTarget = sharedEarOut + twitchL
      + (-tiltPerkL * (isFloppy ? 0.16 : 0.22) + tiltRelaxL * (isFloppy ? 0.28 : 0.26))
      + (0.20 * wScratch + scratchEarPump)
      + (0.10 + Math.abs(Math.sin(digPhase * Math.PI * 4)) * (isFloppy ? 0.28 : 0.12)) * wDig;
    const earRTarget = sharedEarOut + twitchR
      + (-tiltPerkR * (isFloppy ? 0.16 : 0.22) + tiltRelaxR * (isFloppy ? 0.28 : 0.26))
      + 0.12 * wScratch
      + (0.10 + Math.abs(Math.sin(digPhase * Math.PI * 4 + 0.5)) * (isFloppy ? 0.28 : 0.12)) * wDig;

    const earOmega = effectiveShakeoff ? 44 : (isFloppy ? 17 : 24);
    const earZeta = effectiveShakeoff ? 0.5 : (isFloppy ? 0.42 : 0.55);
    const earFlopL = stepSpring(spEarL, earLTarget, earOmega, earZeta, dt);
    const earFlopR = stepSpring(spEarR, earRTarget, earOmega, earZeta, dt);

    const earStreamBack = -0.22 * trotToGallop * locoBlend - 0.1 * wGrab
      + fit.rollEar * fold - 0.26 * wBeg + 0.14 * wSniff
      + earFwdSign * 0.08 * wBow
      - earFwdSign * 0.14 * shakeoffEnv * wShakeoff
      - earFwdSign * (0.16 + 0.14 * barkBurst) * wBark
      - earFwdSign * (0.22 + 0.26 * howlEnvVal) * wHowl
      + earFwdSign * 0.10 * wDig
      - earFwdSign * 0.12 * wSpin
      + (isFloppy ? 0.18 : 0.12) * wGroundSniff
      + (-earFwdSign * 0.24 * sneezeCurves.inhale + earFwdSign * 0.48 * sneezeCurves.snap) * wSneeze
      - earFwdSign * 0.48 * wGuilty;

    let earLRx = earStreamBack + twitchL * 0.3 + earFwdSign * (tiltPerkL * 0.16 - tiltRelaxL * 0.08) - earFwdSign * 0.12 * wScratch;
    let earRRx = earStreamBack + twitchR * 0.3 + earFwdSign * (tiltPerkR * 0.16 - tiltRelaxR * 0.08) - earFwdSign * 0.06 * wScratch;
    let earLRz = earSign * earFlopL + shakeoffEarFling + sneezeCurves.recover * 0.18 * wSneeze
      + Math.sin(sniffWalkPhase * Math.PI * 4) * 0.05 * wGroundSniff + pendRoll * 0.22 * wGrab;
    let earRRz = -earSign * earFlopR + shakeoffEarFling + sneezeCurves.recover * 0.18 * wSneeze
      + Math.sin(sniffWalkPhase * Math.PI * 4) * 0.05 * wGroundSniff + pendRoll * 0.22 * wGrab;

    if (wPlaydead > 0.002) {
      const wp = Math.min(1, wPlaydead);
      const floorRx = isFloppy ? 0.52 : -0.78;
      const floorRz = isFloppy ? -0.36 : 0.36;
      const topRx = isFloppy ? 0.12 : -0.18;
      const topRz = isFloppy ? 0.22 : -0.28;
      if (bellyRollSign <= 0) {
        earLRx = THREE.MathUtils.lerp(earLRx, floorRx, wp);
        earLRz = THREE.MathUtils.lerp(earLRz, floorRz, wp);
        earRRx = THREE.MathUtils.lerp(earRRx, topRx, wp);
        earRRz = THREE.MathUtils.lerp(earRRz, topRz, wp);
      } else {
        earRRx = THREE.MathUtils.lerp(earRRx, floorRx, wp);
        earRRz = THREE.MathUtils.lerp(earRRz, -floorRz, wp);
        earLRx = THREE.MathUtils.lerp(earLRx, topRx, wp);
        earLRz = THREE.MathUtils.lerp(earLRz, -topRz, wp);
      }
    }

    const leftEar = earSwing(isFloppy, 1, earLRx, earLRz);
    const rightEar = earSwing(isFloppy, -1, earRRx, earRRz);
    applyJointPose(bones.earL, 0, 0, 0, leftEar.rx, 0, leftEar.rz);
    applyJointPose(bones.earR, 0, 0, 0, rightEar.rx, 0, rightEar.rz);
    // Let the knee unfold through the roll's stationary lead-in. Multiplying
    // by rollEnv would fold a long shank twice as fast on exit.
    const crossed = THREE.MathUtils.smoothstep(rollU,.095,.26)
      * (1 - THREE.MathUtils.smoothstep(rollU,.74,.94));
    const retract = Math.max(crossed, THREE.MathUtils.smoothstep(wBelly+wPlaydead,.30,.98));

    // 12. Secondary Tail Physics
    const excitedSocial = effectiveHappy || effectiveEat || effectiveShake || effectiveBeg || effectiveBelly
      || effectiveNuzzle || effectiveBow || effectiveDig;
    const wagFreq = (effectiveSleep || effectivePlaydead)
      ? 0.35
      : (effectiveGuilty ? 1.15
        : (effectiveHowl ? 0.6
          : (effectiveBeg || effectiveBow ? 4.8 + rubIntensity * 1.0
            : (excitedSocial ? 4.0 + rubIntensity * 1.4
              : (effectiveTilt || effectiveGroundSniff ? 1.8
                : (isPanting || effectiveSniff ? 3.1
                  : (effectiveGrab ? 1.4 : 1.55 + speed01 * 1.6)))))));
    wagPhase = (wagPhase + wagFreq * tempo * dt) % 1;
    const guiltyShyAmp = 0.45 + 0.55 * Math.sin(guiltyPhase * Math.PI * 2) ** 2;
    const wagAmp = effectivePlaydead
      ? 0
      : (effectiveSleep
        ? (Math.sin(time * 0.9) > 0.85 ? 0.16 : 0.02)
        : (effectiveGuilty ? 0.18 * guiltyShyAmp
          : (effectiveHowl ? 0.12
            : (effectiveScratch ? 0.18
              : (effectiveTilt || effectiveGroundSniff ? 0.22
                : (effectiveBeg || effectiveBow ? 0.50
                  : (excitedSocial ? 0.46 : (isPanting || effectiveSniff ? 0.36 : (effectiveGrab ? 0.18 : 0.30)))))))));

    const shakeoffTailWhip = Math.sin(shakeoffWaveAngle - 2.1) * 0.64 * shakeoffEnv * wShakeoff;
    const spinTailY = (-0.34 + Math.sin(spinGaitPhase * Math.PI * 4) * 0.40) * wSpin;
    const barkTailTwitch = barkBurst * 0.28 * Math.sin(barkPhase * Math.PI * 16) * wBark;

    const tailTargetY = (Math.sin(wagPhase * Math.PI * 2) * wagAmp * Math.max(0, 1 - wSpin - wShakeoff * shakeoffEnv)
      + shakeoffTailWhip
      + spinTailY
      + barkTailTwitch
      + (-bellyRollSign * 0.14) * wPlaydead
      - THREE.MathUtils.clamp(kin.yawRate * 0.08, -0.32, 0.32)
      - pendRoll * 0.72 * wGrab) * tailScale;

    const tailTargetX = fit.sitTail * (wSit + wHowl * 0.92 + wScratch * 0.88) * groundRollMask
      + fit.begTail * wBeg * groundRollMask
      + fit.bowTail * (wBow + wDig * 0.85) * groundRollMask
      + fit.guiltyTail * wGuilty * groundRollMask
      + fit.playdeadTail * wPlaydead
      + (0.10 * shakeoffEnv * wShakeoff
        + 0.14 * wTilt
        + (0.24 + 0.16 * barkBurst) * wBark
        + 0.16 * wSpin
        + 0.06 * wGroundSniff
        + (-0.10 * sneezeCurves.inhale + 0.30 * sneezeCurves.snap) * wSneeze) * groundRollMask
      + 0.18 * wSleep
      + fit.rollTail * fold
      + ((0.28 + pendPitch * 0.55) * wGrab
      + Math.sin(gaitPhase * Math.PI * 2) * 0.14 * locoBlend
      + THREE.MathUtils.clamp(-torsoVertVel * 0.025, -0.22, 0.25)) * tailScale;

    const tailOmega = effectiveShakeoff ? 40 : 22;
    const tailRy = stepSpring(spTailY, tailTargetY, tailOmega, 0.52, dt);
    const tailRx = stepSpring(spTailX, tailTargetX, 18, 0.55, dt);
    const rollRx = THREE.MathUtils.lerp(tailRx, tailTargetX, fold);
    const rollRy = tailRy * (1 - 0.8 * fold);
    applyJointPose(bones.tail, 0, 0, 0, rollRx, rollRy, rollRy * (effectiveShakeoff ? 0.40 : 0.22));

    // 13. Apply Eyelids, Cheek-Hinged Lower Jaw, and Smooth 3-Segment Curved Tongue
    for (const lid of [bones.eyelidL, bones.eyelidR]) {
      if (!lid) continue;
      if (eyeClose <= 0.015) {
        lid.scale.set(0.0001, 0.0001, 0.0001);
      } else {
        lid.scale.set(1, THREE.MathUtils.clamp(eyeClose, 0.02, 1.0), 1);
      }
    }

    if (bones.jaw) {
      const open01 = THREE.MathUtils.clamp(jawAngle / jawOpenUnit, 0, 1);
      const flatDrop = muzzleDepth <= 1 ? -Math.min(0.08, jawAngle * 0.16) : 0;
      // Subtly tuck & narrow the lower jaw inside the overhanging upper flews as it opens (zero underbite!)
      const jawSetbackZ = -0.10 * open01;
      bones.jaw.scale.set(1 - 0.085 * open01, 1, 1);
      applyJointPose(bones.jaw, 0, flatDrop, jawSetbackZ, jawAngle, 0, 0);
    }

    if (bones.tongue) {
      const sneezeLickingNow = sneezeLick > 0.02 && wSneeze > 0.1;
      const isLickingNow = (lickTimer > 0 && !isPanting && yawnTimer <= 0 && !effectiveEat && wPlaydead < 0.1) || sneezeLickingNow;
      const activeLickEnv = sneezeLickingNow ? sneezeLick : lickEnv;
      const activeLickU = sneezeLickingNow ? THREE.MathUtils.clamp((sneezePhase - 0.69) / 0.18, 0, 1) : lickU;
      const showTongue = jawAngle > 0.035 && (isLickingNow || isPanting || yawnTimer > 0 || tongueOverLip > 0.02 || wPlaydead > 0.1);
      if (!showTongue) {
        // A hidden tongue must not retain the offset of the last yawn or lick.
        applyJointPose(bones.tongue,0,0,0,0,0,0);
        for (const segment of bones.tongueSegs) applyJointPose(segment,0,0,0,0,0,0);
        bones.tongue.scale.set(0.0001, 0.0001, 0.0001);
      } else {
        const mode = isLickingNow
          ? 'lick'
          : (wPlaydead > 0.25 ? 'playdead' : (yawnTimer > 0 ? 'yawn' : 'drape'));
        const pose = evalTonguePose({
          muzzleDepth,
          over: tongueOverLip,
          mode,
          pantPhase: isPanting ? pantPhase : 0,
          pantStrength: isPanting ? pantStrength : 0,
          sideDir: mode === 'playdead' ? -bellyRollSign : tongueSide,
          sideSway: Math.sin(time * 1.7) * 0.06,
          lickEnv: activeLickEnv,
          lickU: activeLickU,
          yawnEnv,
        });
        bones.tongue.scale.set(pose.root.sx, pose.root.sy, pose.root.sz);
        applyJointPose(
          bones.tongue,
          pose.root.dx, pose.root.dy, pose.root.dz,
          pose.root.rx, pose.root.ry, pose.root.rz,
        );
        for (let k = 0; k < bones.tongueSegs.length; k++) {
          const seg = pose.segs[k];
          applyJointPose(bones.tongueSegs[k], 0, seg.dy, seg.dz, seg.rx, 0, 0);
        }
      }
    }
    const onHaunches = (wSit + .08*wShake + wHowl + wScratch)*(1-retract);
    seatedPose(onHaunches,wScratch*(1-retract),scratchPhase,wShake,shakeSide);
    // Blend after the leg springs so neither paw lags the takeoff.
    if (effectiveHug || hugBlend > 0) {
      hugBlend = THREE.MathUtils.clamp(hugBlend + (effectiveHug ? dt : -dt)/.34,0,1);
      hugPhase = hugBlend ? (hugPhase + dt/hugDuration) % 1 : 0;
      jumpHug(hugPhase,THREE.MathUtils.smoothstep(hugBlend,0,1));
    }
  }

  function update(dtRaw) {
    if (targetState === 'none' || dtRaw <= 0) return;
    const dtClamped = Math.min(0.06, dtRaw);
    const steps = Math.max(1, Math.ceil(dtClamped / (1 / 120)));
    const h = dtClamped / steps;
    for (let s = 0; s < steps; s++) {
      stepSub(h);
    }
    bones.body.position.y += floorLift(true);
  }

  function exportState() {
    return {
      targetState,
      time,
      legHeight, muzzleDepth, randomState, nextLickCheck, rollCyclesCompleted, wasHeatPanting,
      nextBlinkIn, blinkElapsed, blinkDuration, queuedDoubleBlink, happySquintTimer,
      rubIntensity, targetRubIntensity,
      kin:{ ...kin },
      dynamics:Object.fromEntries(Object.entries(dynamics).map(([name,sp]) => [name,{...sp}])),
      legs:Object.fromEntries(Object.entries(legs).map(([name,limbs]) => [name,limbs.map(sp => ({...sp}))])),
      gaitPhase,
      gaitSpeed,
      wagPhase,
      breathPhase,
      pantPhase,
      happyPhase,
      begPhase,
      hugPhase, hugBlend,
      bellyPhase,
      rollPhase,
      rollRunning,
      bowPhase,
      shakeoffPhase,
      tiltPhase,
      barkPhase,
      howlPhase,
      scratchPhase,
      digPhase,
      spinYaw,
      spinActive,
      spinGaitPhase,
      sniffWalkPhase,
      playdeadStiffTimer,
      sneezePhase,
      guiltyPhase,
      staminaHeat,
      yawnTimer,
      lickTimer,
      grabKick,
      tongueSide,
      shakeSide,
      bellyRollSign,
      spSit: { ...spSit },
      spSleep: { ...spSleep },
      spGrab: { ...spGrab },
      spAir: { ...spAir },
      spEat: { ...spEat },
      spHappy: { ...spHappy },
      spShake: { ...spShake },
      spBeg: { ...spBeg },
      spBelly: { ...spBelly },
      spAbortRoll: { ...spAbortRoll },
      spBow: { ...spBow },
      spShakeoff: { ...spShakeoff },
      spTilt: { ...spTilt },
      spBark: { ...spBark },
      spHowl: { ...spHowl },
      spScratch: { ...spScratch },
      spDig: { ...spDig },
      spSpin: { ...spSpin },
      spAbortSpin: { ...spAbortSpin },
      spGroundSniff: { ...spGroundSniff },
      spPlaydead: { ...spPlaydead },
      spSneeze: { ...spSneeze },
      spGuilty: { ...spGuilty },
      spSuspY: { ...spSuspY },
      spJaw: { ...spJaw },
      spTongueOver: { ...spTongueOver },
      spEyeClose: { ...spEyeClose },
    };
  }

  function importState(snap) {
    if (!snap) return;
    targetState = snap.targetState ?? targetState;
    time = snap.time ?? 0;
    gaitPhase = snap.gaitPhase ?? 0;
    gaitSpeed = snap.gaitSpeed ?? 0;
    wagPhase = snap.wagPhase ?? 0;
    breathPhase = snap.breathPhase ?? 0;
    pantPhase = snap.pantPhase ?? 0;
    happyPhase = snap.happyPhase ?? 0;
    begPhase = snap.begPhase ?? 0;
    hugPhase = snap.hugPhase ?? 0;
    hugBlend = snap.hugBlend ?? 0;
    bellyPhase = snap.bellyPhase ?? 0;
    rollPhase = snap.rollPhase ?? 0;
    rollRunning = Boolean(snap.rollRunning);
    bowPhase = snap.bowPhase ?? 0;
    shakeoffPhase = snap.shakeoffPhase ?? 0;
    tiltPhase = snap.tiltPhase ?? 0;
    barkPhase = snap.barkPhase ?? 0;
    howlPhase = snap.howlPhase ?? 0;
    scratchPhase = snap.scratchPhase ?? 0;
    digPhase = snap.digPhase ?? 0;
    spinYaw = snap.spinYaw ?? 0;
    spinActive = Boolean(snap.spinActive);
    spinGaitPhase = snap.spinGaitPhase ?? 0;
    sniffWalkPhase = snap.sniffWalkPhase ?? 0;
    playdeadStiffTimer = snap.playdeadStiffTimer ?? 0;
    sneezePhase = snap.sneezePhase ?? 0;
    guiltyPhase = snap.guiltyPhase ?? 0;
    staminaHeat = snap.staminaHeat ?? 0;
    yawnTimer = snap.yawnTimer ?? 0;
    lickTimer = snap.lickTimer ?? 0;
    grabKick = snap.grabKick ?? 0;
    tongueSide = snap.tongueSide ?? 1;
    shakeSide = snap.shakeSide ?? 1;
    bellyRollSign = snap.bellyRollSign ?? -1;
    Object.assign(spSit, snap.spSit);
    Object.assign(spSleep, snap.spSleep);
    Object.assign(spGrab, snap.spGrab);
    Object.assign(spAir, snap.spAir);
    Object.assign(spEat, snap.spEat);
    Object.assign(spHappy, snap.spHappy);
    if (snap.spShake) Object.assign(spShake, snap.spShake);
    if (snap.spBeg) Object.assign(spBeg, snap.spBeg);
    if (snap.spBelly) Object.assign(spBelly, snap.spBelly);
    if (snap.spAbortRoll) Object.assign(spAbortRoll, snap.spAbortRoll);
    if (snap.spBow) Object.assign(spBow, snap.spBow);
    if (snap.spShakeoff) Object.assign(spShakeoff, snap.spShakeoff);
    if (snap.spTilt) Object.assign(spTilt, snap.spTilt);
    if (snap.spBark) Object.assign(spBark, snap.spBark);
    if (snap.spHowl) Object.assign(spHowl, snap.spHowl);
    if (snap.spScratch) Object.assign(spScratch, snap.spScratch);
    if (snap.spDig) Object.assign(spDig, snap.spDig);
    if (snap.spSpin) Object.assign(spSpin, snap.spSpin);
    if (snap.spAbortSpin) Object.assign(spAbortSpin, snap.spAbortSpin);
    if (snap.spGroundSniff) Object.assign(spGroundSniff, snap.spGroundSniff);
    if (snap.spPlaydead) Object.assign(spPlaydead, snap.spPlaydead);
    if (snap.spSneeze) Object.assign(spSneeze, snap.spSneeze);
    if (snap.spGuilty) Object.assign(spGuilty, snap.spGuilty);
    Object.assign(spSuspY, snap.spSuspY);
    Object.assign(spJaw, snap.spJaw);
    if (snap.spTongueOver) Object.assign(spTongueOver, snap.spTongueOver);
    Object.assign(spEyeClose, snap.spEyeClose);
    nextLickCheck = snap.nextLickCheck ?? nextLickCheck;
    randomState = snap.randomState ?? randomState;
    rollCyclesCompleted = snap.rollCyclesCompleted ?? 0;
    wasHeatPanting = snap.wasHeatPanting ?? false;
    nextBlinkIn = snap.nextBlinkIn ?? nextBlinkIn;
    blinkElapsed = snap.blinkElapsed ?? -1;
    blinkDuration = snap.blinkDuration ?? .19;
    queuedDoubleBlink = snap.queuedDoubleBlink ?? false;
    happySquintTimer = snap.happySquintTimer ?? 0;
    rubIntensity = snap.rubIntensity ?? 0;
    targetRubIntensity = snap.targetRubIntensity ?? 0;
    Object.assign(kin,snap.kin);
    for (const [name,sp] of Object.entries(dynamics)) Object.assign(sp,snap.dynamics?.[name]);
    for (const [name,limbs] of Object.entries(legs)) {
      limbs.forEach((sp,i) => Object.assign(sp,snap.legs?.[name]?.[i]));
    }
    // Re-evaluate on the new bind pose. Translate linear displacement and
    // velocity in leg units, leaving angular springs and phase untouched.
    const ratio = legHeight / (snap.legHeight || legHeight);
    for (const sp of [spSuspY,...spLegDy]) {
      sp.x *= ratio;
      sp.v *= ratio;
    }
    if (!kin.externalSpeedDriven) gaitSpeed *= ratio;
    if (snap.muzzleDepth && snap.muzzleDepth !== muzzleDepth) {
      const scale = jawOpenUnit / THREE.MathUtils.clamp(.60 / (snap.muzzleDepth + .25), .14, .34);
      spJaw.x *= scale;
      spJaw.v *= scale;
    }
    if (targetState === 'none') return reset();
    stepSub(0);
    bones.body.position.y += floorLift(true);
  }

  return {
    setState,
    getState: () => targetState,
    get time() { return time; },
    // Yaw counts down to zero. An ongoing roll may delay the first step.
    get spinSecondsLeft() { return spinActive && spinYaw > 0 ? spinYaw / SPIN_SPEED : Infinity; },
    get hugWeight() { return THREE.MathUtils.smoothstep(hugBlend,0,1); },
    getRollCycles: () => rollCyclesCompleted,
    setKinematics,
    setInteraction,
    setLookTarget,
    notifyLanding,
    addOrbitDragImpulse,
    triggerHappyPet,
    triggerLick,
    update,
    reset,
    exportState,
    importState,
  };
}

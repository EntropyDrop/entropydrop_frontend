import * as THREE from 'three';
import { pulse, sampleBone } from './keyframes.js';

// The torso supplies the broad gesture. These values control the smaller
// sideways wave, lift and last flick, in radians, for each activity.
const MOTION = {
  idle:    [.61, .22, .33],
  walk:    [.34, .11, .07],
  run:     [.14, .20, .06],
  sit:     [.57, .15, .37],
  groom:   [.36, .15, .21],
  knead:   [.28, .13, .11],
  stalk:   [.14, .09, .19],
  happy:   [.29, .23, .17],
  loaf:    [.10, .05, .22],
  sleep:   [.032,.014,.105],
  stretch: [.25, .14, .26],
  listen:  [.27, .08, .46],
  shake:   [.39, .15, .27],
  bat:     [.36, .19, .32],
  yawn:    [.24, .11, .20],
  roll:    [.17, .11, .16],
};

const Q = THREE.Quaternion;
const turn = 2 * Math.PI;

// Spread the original bend over the chain. Work in torso space first:
// summing equal local rotations would amplify the swing at every link.
// Then convert back to ordinary local rotations for the player and GLB.
export function animateTail(model, id, clip, sitAlpha) {
  const { tail, character, rearWidth } = model.userData.rigMeta;
  const [sway, lift, twitch] = MOTION[id];
  const root = model.getObjectByName('TailPose').quaternion;
  const tip = model.getObjectByName('TailTipPose')?.quaternion;
  const chain = ['TailRig','TailLow','TailMid','TailTipRig','TailEnd']
    .map(name => model.getObjectByName(name)).filter(Boolean);
  const drivers = new Map();
  clip.tracks = clip.tracks.filter(track => {
    if (track.name !== 'TailRig.quaternion' && track.name !== 'TailTipRig.quaternion' && track.name !== 'TailRig.position') return true;
    drivers.set(track.name, track.createInterpolant());
    return false;
  });
  const short = tail === 'bob', curl = tail === 'curled-up', plume = tail === 'fluffy';
  const weight = character.swish * (short ? .64 : curl ? .47 : plume ? .86 : 1);
  const resting = id === 'sleep' || id === 'loaf';
  const rolling = id === 'roll';
  const seated = plume && model.userData.face === 'ragdoll' && model.userData.body === 'fluffy'
    && (id === 'sit' || id === 'shake' || id === 'bat');
  const wrap = resting && !!tip;
  const follow = short ? .11 : plume ? .37 : .29;
  const delay = Math.min(.25, (id === 'stalk' ? follow*.43 : follow) / clip.duration);
  const flickAt = id === 'groom' ? .77 : id === 'listen' ? .34 : character.blink;
  const steps = Math.max(48, Math.ceil(clip.duration*28));
  const bands = [0, .08, .29, .78, 1];
  const times = new Map();
  const angles = new THREE.Euler();
  const rootKey = drivers.get('TailRig.quaternion');
  const socketKey = drivers.get('TailRig.position');
  const tipKey = drivers.get('TailTipRig.quaternion');
  const socket = chain[0].userData.restPos;
  const wrapY = Math.min(0, (plume ? 2.60 : 2.87) - socket[1]);
  const wide = THREE.MathUtils.clamp((rearWidth - 5) / 3, 0, 1);
  const thick = THREE.MathUtils.smoothstep(rearWidth, 6,8.7);
  const shallow = THREE.MathUtils.smoothstep(3.75-socket[1],0,1.65);
  // Move the pivot only within the attachment voxel.
  const baseZ = { bob:rolling ? -.54 : -.71, 'curled-up':resting ? -.27 : 0,
    fluffy:wrap ? -.79 : -.43, curved:-.43, high:-.27 };
  const back = wrap && !plume ? -.45-.21*thick : baseZ[tail];
  // The seated plume runs along the floor, curling towards the visible hip.
  // Cancel the torso's incline so the long section stays level at all lengths.
  const level = seated && new Q().setFromAxisAngle(new THREE.Vector3(1,0,0), sitAlpha);

  // Smooth abrupt changes of direction at take-off and landing. Interpolate
  // cyclically, so the first frame has the same history as the last.
  function drive(track, t) {
    if (!track) return new Q();
    const span = Math.min(clip.duration*.045, id === 'stalk' ? .057 : .034);
    const before = new Q().fromArray(track.evaluate((t+clip.duration-span)%clip.duration));
    const after = new Q().fromArray(track.evaluate((t+span)%clip.duration));
    return new Q().fromArray(track.evaluate(t)).slerp(before.slerp(after,.5),.5).normalize();
  }

  function guide(j, t) {
    if (seated) {
      const yaw = [.48,1.16,1.48,2.12,2.72][j];
      const down = [.80,.65,.477,.004,.279][j];
      return new Q().setFromEuler(angles.set(-Math.PI/2-down,-yaw,0,'YXZ'));
    }
    // Follow the outside of the folded haunch before turning forward.
    // The plume needs more clearance along the corner than a thin tail.
    if (wrap) {
      const yaw = [.48, 1.13, 1.49, (plume ? 1.69 : 1.92) - .31*wide - .12*thick, 2.86 - .49*wide - .75*thick][j];
      const down = (plume ? [.36,.41,.37,.21,.04] : [.52,.53,.45,.21,.04])[j];
      return new Q().setFromEuler(angles.set(-Math.PI/2-down*(1-.36*shallow), yaw, 0, 'YXZ'));
    }
    if (resting && curl) return new Q().setFromEuler(angles.set(-1.45, .16+.44*j, 0, 'YXZ'));
    if (resting && short) return new Q().setFromEuler(angles.set(-1.42, .22+.14*j, 0, 'YXZ'));
    if (rolling) return new Q().setFromEuler(angles.set(-Math.PI/2-(curl ? .37 : .058), -.08, 0, 'YXZ'));
    const q = drive(rootKey, t).multiply(root);
    if (tip && j) {
      const bend = drive(tipKey,t).multiply(tip);
      q.multiply(new Q().slerp(bend,bands[j]));
    }
    return q;
  }

  function pose(u) {
    if (times.has(u)) return times.get(u);
    const rotations = [];
    const previous = new Q();
    for (let j = 0; j < chain.length; ++j) {
      const s = j / (chain.length - 1);
      const phase = u - s * delay;
      const t = ((phase + 1) % 1) * clip.duration;
      const absolute = guide(j, t);
      const a = turn * (phase - .19*s);
      const swing = Math.sin(a - .24*Math.cos(a));
      const beat = (u + (1-s)*delay) % 1;
      const flick = pulse(beat, flickAt, .084) - .61*pulse(beat, (flickAt+.115)%1, .103);
      const side = weight * (sway*s*swing + twitch*s*s*s*flick);
      const pitch = weight * lift * s * Math.sin(a - 1.36);
      if (seated) angles.set(0, .35*side, 0);
      else angles.set(pitch, .54*side, side, 'YXZ');
      absolute.premultiply(new Q().setFromEuler(angles));
      if (seated) absolute.premultiply(level);
      if (!seated && !resting && !curl && !rolling && j < 2) {
        // Keep the first bend behind the rump, even at the inward extreme.
        const dir = new THREE.Vector3(0,1,0).applyQuaternion(absolute);
        const depth = short ? .76 : plume ? .59 : .42;
        if (dir.z > -depth-.08) {
          const margin = Math.max(0,.08-depth-dir.z);
          const z = -depth - margin*margin/.32;
          const target = dir.clone().setZ(0).setLength(Math.sqrt(1-z*z)).setZ(z);
          absolute.premultiply(new Q().setFromUnitVectors(dir,target));
        }
      }
      const local = previous.clone().invert().multiply(absolute);
      if (!j) local.multiply(root.clone().invert());
      if (chain[j].name === 'TailTipRig') local.multiply(tip.clone().invert());
      rotations.push(local.normalize());
      previous.copy(absolute);
    }
    times.set(u,rotations);
    return rotations;
  }

  chain.forEach((part,i) => {
    sampleBone(clip.tracks, part, clip.duration, steps, u => ({
      q:pose(u)[i],
      // The root follows the pelvis with no delay. Only the bends trail it.
      dx:!i && socketKey ? socketKey.evaluate(u*clip.duration)[0]-socket[0] : 0,
      dy:i ? 0 : rolling ? -.35 : wrap ? wrapY : 0,
      dz:i ? 0 : back,
    }));
  });
}

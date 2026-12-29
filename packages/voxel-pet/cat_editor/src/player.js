import * as THREE from 'three';
import { ANIMATION_OPTIONS, buildCatAnimations, createFloorProbe } from './animations.js';
import { grab } from './gestures.js';
import { packPose, unpackPose, validPose } from '../../src/frozen-pose.js';

const snapshot = node => ({
  position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(),
});

function copyPose(node, pose) {
  node.position.copy(pose.position);
  node.quaternion.copy(pose.quaternion);
  node.scale.copy(pose.scale);
}

// Swap the reaching arm and its baked support tracks in the private mixer.
// Reflection across X changes translation X and rotation axes Y/Z. The
// asymmetric tail keeps its fitted curl, and the painted mesh never flips.
const mirrored = new Map([['batR', 'bat'], ['shakeR', 'shake']]);

function rightPawClip(left) {
  const clip = left.clone();
  for (const track of clip.tracks) {
    if (track.name.startsWith('Tail')) continue;
    track.name = track.name.replace(/[LR](?=\.)/, side => side === 'L' ? 'R' : 'L');
    const { values } = track;
    if (track.name.endsWith('.position')) {
      for (let i = 0; i < values.length; i += 3) values[i] *= -1;
    } else if (track.name.endsWith('.quaternion')) {
      for (let i = 0; i < values.length; i += 4) {
        values[i + 1] *= -1;
        values[i + 2] *= -1;
      }
    }
  }
  return clip;
}

// Baked clips have safe endpoints, but a leg folding forward after a backward tuck
// swings through vertical. Retract *that limb* at the shoulder, not the whole cat.
function createSupportSolver(model) {
  const body = model.getObjectByName('BodyRig');
  const length = model.userData.rigMeta.legHeight;
  const branches = ['LegFL', 'LegFR', 'LegBL', 'LegBR', 'HeadRig', 'TailRig'].map(name => {
    const joint = model.getObjectByName(name);
    return { joint, probe: createFloorProbe(model, joint), leg: name.startsWith('Leg') };
  });
  const floor = createFloorProbe(model);
  const up = new THREE.Vector3();
  const inv = new THREE.Quaternion();

  return (reaching) => {
    model.updateWorldMatrix(true,true);
    up.set(0,1,0).applyQuaternion(inv.copy(body.quaternion).invert());
    for (const { joint, probe, leg } of branches) {
      let depth = -probe(false);
      if (depth <= 0) continue;
      if (leg && depth > .36 && !(reaching && joint.name === 'LegFL')) {
        // Fold through the belly, leaving the wrist and elbow attached. The
        // compression is temporary and is never fed back into the source clip.
        joint.scale.y *= Math.max(.32, 1 - (depth-.36) / Math.max(1,length));
        joint.updateWorldMatrix(false,true);
        depth = -probe(false);
      }
      if (depth > 0) joint.position.addScaledVector(up, depth);
    }
    const lift = Math.max(0,-floor());
    body.position.y += lift;
    return lift;
  };
}

// Sample only the mixer's private rig, before the first frame is shown.
// Per-part bounds let a fixed camera include every ear and tail position
// without the empty corners of a single box around the entire cat.
function washBounds(target, mixer, action) {
  const meshes = [];
  target.traverse(part => {
    if (!part.isMesh) return;
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    meshes.push(part);
  });
  const boxes = meshes.map(() => new THREE.Box3());
  const box = new THREE.Box3();
  const duration = action.getClip().duration;
  for (let i=0; i<48; i++) {
    action.time = duration*i/48;
    mixer.update(0);
    target.updateMatrixWorld(true);
    meshes.forEach((mesh,j) => boxes[j].union(box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld)));
  }
  return { boxes, weight:0 };
}

// The mixer owns an unmodified target rig. The displayed pose may be corrected
// or interrupted at any frame without baking offsets into future actions.
export function createCatPlayer(model) {
  const cache = new Map();
  const head = model.getObjectByName('HeadRig');
  const short = THREE.MathUtils.smoothstep(3.45-model.userData.rigMeta.legHeight,0,2.25);
  const liftTime = .41 + .025*model.userData.rigMeta.legHeight;
  const parts = [];
  let target, mixer, action, solve, unroll, wash;
  let initialFraming = 0;
  let interrupted;
  let active = 'none', elapsed = 0, duration = 0, reaching = false;
  function prepare() {
    target = model.clone();
    mixer = new THREE.AnimationMixer(target);
    solve = createSupportSolver(model);
    model.traverse(node => {
      if (!node.userData.restPos) return;
      parts.push({ node, end: target.getObjectByName(node.name), rest: snapshot(node), start: snapshot(node) });
    });
  }

  function update(dt) {
    if (!action) return 0;
    if (unroll) {
      // Follow the baked contact arc onto the flank before cross-fading.
      // A straight interpolation from upside down cuts through the floor.
      const u = (unroll.elapsed += dt) / unroll.duration;
      action.time = THREE.MathUtils.lerp(unroll.from,unroll.to,THREE.MathUtils.smoothstep(u,0,1));
      mixer.update(0);
      for (const { node, end } of parts) copyPose(node,end);
      if (u >= 1) {
        const { name, time } = unroll;
        unroll = null;
        startClip(name,false,time);
      }
      return 0;
    }
    // Finish lifting the forepaw before the head starts to rub against it.
    const pause = active === 'groom' ? Math.max(0,duration-elapsed) : 0;
    mixer.update(Math.max(0,dt-pause));
    elapsed += dt;
    const t = duration ? THREE.MathUtils.smoothstep(elapsed,0,duration) : 1;
    if (wash) wash.weight = THREE.MathUtils.lerp(initialFraming,active === 'groom' ? 1 : 0,t);
    for (const { node, end, start } of parts) {
      if (t >= 1) {
        copyPose(node,end);
        continue;
      }
      const blend = active === 'sleep' && node.name === 'Eyelids' ? Math.min(1,t*2) : t;
      node.position.lerpVectors(start.position,end.position,blend);
      node.quaternion.slerpQuaternions(start.quaternion,end.quaternion,blend);
      node.scale.lerpVectors(start.scale,end.scale,blend);
    }
    if (reaching && t < 1) {
      const arch = 4*t*(1-t);
      head.position.y += short*.97*arch;
      head.position.x -= .19*arch;
      head.position.z -= .24*arch;
    }
    if (t < 1) return solve(reaching);
    return 0;
  }

  function play(name, { immediate = false, time = 0, shakeSide = 1 } = {}) {
    // Grab is a pointer gesture, kept out of the button list and GLB clips.
    if (name !== 'grab' && !ANIMATION_OPTIONS.some(([id]) => id === name)) name = 'none';
    if (shakeSide === -1 && mirrored.has(name + 'R')) name += 'R';
    if (active === name && !unroll && !immediate) return;
    if (name === 'grab') {
      interrupted = { name:active, time:action?.time ?? 0 };
    } else if (interrupted) {
      if (name === interrupted.name) time = interrupted.time;
      interrupted = null;
    }
    unroll = null;
    if (active === 'roll' && name !== 'roll' && name !== 'none' && !immediate && elapsed >= duration) {
      const length = action.getClip().duration;
      const phase = action.time / length;
      if (phase > .26 && phase < .76) {
        const to = (phase < .5 ? .26 : .76)*length;
        unroll = { from:action.time, to, elapsed:0, name, time,
          duration:Math.min(.36,.09+Math.abs(to-action.time)*.4) };
        return;
      }
    }
    startClip(name,immediate,time);
  }

  function clipFor(name) {
    if (mirrored.has(name) && !cache.has(name)) cache.set(name, rightPawClip(clipFor(mirrored.get(name))));
    if (!cache.has(name)) {
      // An interrupted roll still owns the mixer. Bake the queued action
      // from rest without disturbing the arc back to the floor.
      const source = unroll ? target.clone() : target;
      if (unroll) for (const { node, rest } of parts) copyPose(source.getObjectByName(node.name),rest);
      cache.set(name, name === 'grab' ? grab(source) : buildCatAnimations(source,name)[name]);
    }
    return cache.get(name);
  }

  function startClip(name, immediate, time) {
    if (!target) prepare();
    mixer.stopAllAction();
    action = null;
    for (const { node, end, start, rest } of parts) {
      copyPose(start,node);
      copyPose(end,rest);
      if (name === 'none') copyPose(node,rest);
    }
    initialFraming = wash?.weight ?? 0;
    elapsed = 0;
    // Allow a little longer to unroll the wrist from under the chest before
    // reaching the cheek. Direct cuts to static still restore the exact rig.
    reaching = active === 'groom' || name === 'groom';
    duration = immediate ? 0 : reaching ? liftTime : active === 'none' ? .16 : .22;
    active = name;
    if (name === 'none') {
      if (wash) wash.weight = 0;
      return;
    }
    const clip = clipFor(name);
    action = mixer.clipAction(clip).reset().play();
    if (name === 'groom') wash ??= washBounds(target,mixer,action);
    action.time = time % clip.duration;
    update(0);
  }

  function dispose() {
    mixer?.stopAllAction();
    if (target) mixer.uncacheRoot(target);
    cache.clear();
  }
  return {
    play, update, dispose,
    poseTimeline() {
      const motion = mirrored.get(active) ?? active;
      if (!action) return { motion, time:0, duration:0 };
      // An interrupted roll is still showing its own arc, not the queued
      // action. On the first loop preserve the entrance blend as well.
      const period = action.getClip().duration;
      const lift = active === 'groom' ? duration : 0;
      const first = !unroll && elapsed < period + lift;
      return {
        motion, time:first && lift ? Math.min(lift,elapsed) + action.time : action.time,
        duration:period + (first ? lift : 0), shakeSide:mirrored.has(active) ? -1 : 1,
        blend:first ? duration : 0, reaching, start:packPose(parts.map(p => p.start)),
      };
    },
    validTimeline({ motion, shakeSide, blend, reaching, start }) {
      return (motion === 'grab' || ANIMATION_OPTIONS.some(([name]) => name === motion && name !== 'none')) &&
        (shakeSide === 1 || shakeSide === -1) && typeof reaching === 'boolean' &&
        Number.isFinite(blend) && blend >= 0 && blend <= 2 && validPose(parts, start);
    },
    samplePose(timeline, time) {
      duration = timeline.blend;
      reaching = timeline.reaching;
      unpackPose(parts.map(p => p.start), timeline.start);
      elapsed = time;
      const period = action.getClip().duration;
      action.time = Math.max(0, time - (active === 'groom' ? duration : 0)) % period;
      update(0);
    },
    get reactionDuration() {
      const name = unroll?.name ?? active;
      if (!action || name === 'idle') return 0;
      // Only the wash holds frame zero while the forepaw lifts. All other
      // clips advance during the entrance blend. Finish on a loop seam.
      const pause = name === 'groom' ? (unroll ? liftTime : duration) : 0;
      const lead = (unroll?.duration ?? 0) + pause;
      const period = clipFor(name).duration;
      return lead + period * Math.ceil((3.1 - lead) / period);
    },
    get framing() { return wash?.weight ? wash : null; },
    get shakeSide() { return mirrored.has(unroll?.name ?? active) ? -1 : 1; },
    get time() { return action?.time ?? 0; },
  };
}

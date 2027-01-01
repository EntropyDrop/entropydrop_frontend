import { Box3 } from 'three';
import { createJumpHug, jumpHugDuration } from './hug.js';
import { createDogPhysicsRig } from './physics_rig.js';
import { createDogProximitySensor } from './proximity_sensor.js';

// Live gestures use the phase integrators in physics_rig, independently
// of the exported clips. Sustained poses can settle after a short hold.
const periods = {
  bow:2.4, shakeoff:1.5, tilt:3.6, bark:1.8, howl:3.4, dig:.84,
  sniff:1.7, sneeze:2.4, guilty:3.4, beg:1/1.15, belly:1/.75,
};

function reactionSeconds(name, meta) {
  if (name === 'idle' || name === 'none') return 0;
  // Release during the final landing so the fading springs don't start
  // a fresh crouch. The roll pauses upright for .65 turns between rolls.
  if (name === 'hug') return 2 * jumpHugDuration(meta) - .16;
  if (name === 'happy') return 3.9 / 1.06;
  if (name === 'roll') return (1.65 + 1) * 1.32 + .04;
  if (name === 'spin') return .10 + 4 * .88; // initial acceleration, then four turns
  const period = name === 'scratch' ? 1.6 / Math.sqrt(meta.character?.tempo ?? 1) : periods[name];
  return period ? period * Math.ceil(3.1 / period) : 3.6;
}

// Reserve the full leap once during the crouch. Following the current
// bounding box would move the floor and hide the height of the jump.
function jumpBounds(model) {
  const target = model.clone();
  const meshes = [];
  target.traverse(node => {
    if (node.userData.restPos) {
      const rest = model.getObjectByName(node.name).userData;
      node.position.fromArray(rest.restPos);
      node.quaternion.copy(rest.restQuat);
      node.scale.fromArray(rest.restScale);
    }
    if (node.isMesh) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      meshes.push(node);
    }
  });
  const pose = createJumpHug(target);
  const boxes = meshes.map(() => new Box3());
  const bounds = new Box3();
  for (let i=0; i<50; i++) {
    pose(i/50,1);
    target.updateMatrixWorld(true);
    meshes.forEach((mesh,j) => boxes[j].union(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld)));
  }
  return { boxes, weight:0 };
}

// Imported checkpoints end up in physics springs. Only accept the finite,
// scalar state exported by this rig, including all of its nested limb arrays.
function sameStateShape(value, template) {
  if (typeof template === 'number') return Number.isFinite(value);
  if (typeof template !== 'object') return typeof value === typeof template;
  return value && typeof value === 'object' && Array.isArray(value) === Array.isArray(template)
    && Object.keys(value).length === Object.keys(template).length
    && Object.keys(template).every(key => Object.hasOwn(value, key) && sameStateShape(value[key], template[key]));
}

export function createPlayer(model, initial, previous) {
  const rig = createDogPhysicsRig(model);
  const neutral = { nuzzle:false, rub:0, sniff:false, activeAction:null };
  let proximity;
  let requested = initial;
  let lastContext = neutral;
  let jump;
  rig.setState(initial);
  if (previous) rig.importState({ ...previous, targetState:initial });

  // The live dog uses spring physics and stochastic blinks, not the exported
  // GLB clips. Keep a bounded set of checkpoints for the current gesture.
  let timeline;
  const future = [];
  function recordPose() {
    if (future.length) future.length = 0;
    const motion = rig.getState();
    if (motion !== timeline?.motion || rig.time - timeline.frames[0].time >= timeline.duration) {
      const duration = motion === 'idle' ? 3.6 : reactionSeconds(motion, model.userData.rigMeta);
      timeline = { motion, duration, frames:[rig.exportState()] };
    } else if (rig.time - timeline.frames.at(-1).time >= .4) {
      timeline.frames.push(rig.exportState());
    }
  }

  return {
    recordPose,
    poseTimeline() {
      recordPose();
      const frames = [...timeline.frames, rig.exportState()];
      return { ...timeline, frames, time:rig.time - frames[0].time };
    },
    validTimeline({ motion, duration, frames }) {
      const template = rig.exportState();
      return Array.isArray(frames) && frames.length > 0 && frames.length <= 32 &&
        frames.every(state => sameStateShape(state, template) && state.targetState === motion &&
          state.time >= frames[0].time && state.time - frames[0].time <= duration);
    },
    samplePose(saved, time) {
      const end = saved.frames[0].time + time;
      const frames = saved.frames.filter(frame => frame.time <= end);
      let frame = frames.at(-1);
      if (frames.length === saved.frames.length) {
        // Past the capture point, simulate each .4s interval just once. The
        // physics step clamps deltas above .06, so advance in eight steps.
        const count = Math.floor((end - frame.time) / .4);
        while (future.length < count) {
          rig.importState(future.at(-1) ?? frame);
          for (let i = 0; i < 8; i++) rig.update(.05);
          future.push(rig.exportState());
        }
        if (count) frame = future[count - 1];
        // The last checkpoint is the moment of capture, not a regular interval.
        if (frames.length > 1) frames.pop();
        frames.push(...future.slice(0, count));
      }
      rig.importState(frame);
      for (let dt = end - frame.time; dt > 0; dt -= .05) rig.update(Math.min(dt, .05));
      timeline = { motion:saved.motion, duration:saved.duration, frames };
    },
    get reactionDuration() { return reactionSeconds(requested,model.userData.rigMeta); },
    get spinSecondsLeft() { return rig.spinSecondsLeft; },
    get framing() {
      if (!rig.hugWeight) return null;
      jump ??= jumpBounds(model);
      jump.weight = rig.hugWeight;
      return jump;
    },
    snapshot:rig.exportState,
    drag:rig.addOrbitDragImpulse,
    expressionContext: () => lastContext,
    play(name, options) {
      requested = name;
      proximity = null;
      lastContext = neutral;
      rig.setState(name, options);
      if ((name === 'grab' || name === 'sit') && options?.immediate) {
        // Start with the settled pose. The rig caps each
        // integration step at 60 ms, so advance it in small increments.
        for (let i = 0; i < 6; i++) rig.update(.05);
      }
    },
    update(dt, pointer) {
      const tracking = pointer.enabled && pointer.inside;
      rig.setLookTarget(tracking ? pointer.ndcX * .7 : 0, tracking ? pointer.ndcY * .7 : 0);
      let context = neutral;
      // Only sample strokes on the visible surface. The shared controller
      // handles whole-body gestures while the rig keeps its local nose motion.
      if (pointer.enabled && (!pointer.managed || (tracking && pointer.touching))) {
        proximity ??= createDogProximitySensor();
        const sense = proximity.update({ ...pointer, dt });
        const activeAction = sense.activeAction;
        if (activeAction && activeAction !== lastContext.activeAction) {
          rig.setState(activeAction, { shakeSide:sense.activeSide });
        }
        context = { activeAction, rub:sense.rub, nuzzle:sense.nuzzle, sniff:sense.sniff };
      } else {
        proximity = null;
      }
      if (lastContext.activeAction && !context.activeAction) rig.setState(requested);
      lastContext = context;
      rig.setInteraction(context);
      rig.update(dt);
    },
  };
}

import { Box3 } from 'three';
import { buildDog, disposeDog } from './model.js';
import { createJumpHug, jumpHugDuration } from './hug.js';
import { createDogPhysicsRig } from './physics_rig.js';
import { createDogProximitySensor } from './proximity_sensor.js';
import { createWorkshop } from './workshop.js';

export { framePet as frameDog } from './framing.js';
export { createContactGroup, lights } from './studio.js';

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

export function createPlayer(model, initial, previous) {
  const rig = createDogPhysicsRig(model);
  const neutral = { nuzzle:false, rub:0, sniff:false, activeAction:null };
  let proximity;
  let requested = initial;
  let lastContext = neutral;
  let jump;
  rig.setState(initial);
  if (previous) rig.importState({ ...previous, targetState:initial });

  return {
    get reactionDuration() { return reactionSeconds(requested,model.userData.rigMeta); },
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

export function createViewport(canvas,options) {
  return createWorkshop(canvas, options, { build:buildDog, dispose:disposeDog, createPlayer });
}

import { buildDog, disposeDog } from './model.js';
import { createDogPhysicsRig } from './physics_rig.js';
import { createDogProximitySensor } from './proximity_sensor.js';
import { createWorkshop } from './workshop.js';

export { framePet as frameDog } from './framing.js';
export { createContactGroup, lights } from './studio.js';

export function createPlayer(model, initial, previous) {
  const rig = createDogPhysicsRig(model);
  const proximity = createDogProximitySensor();
  let lastContext = { nuzzle: false, rub: 0, sniff: false };
  rig.setState(initial);
  if (previous) rig.importState({ ...previous, targetState:initial });

  return {
    snapshot:rig.exportState,
    drag:rig.addOrbitDragImpulse,
    expressionContext: () => lastContext,
    play(name) {
      proximity.reset();
      lastContext = { nuzzle: false, rub: 0, sniff: false };
      rig.setState(name);
    },
    update(dt, pointer) {
      const sense = proximity.update({
        ...pointer, dt,
        onTrigger: (action, side) => rig.setState(action, { shakeSide:side }),
        onRelease: () => { if (pointer.enabled) rig.setState('idle'); },
      });
      const tracking = pointer.enabled && pointer.inside;
      rig.setLookTarget(tracking ? pointer.ndcX * .7 : 0, tracking ? pointer.ndcY * .7 : 0);
      lastContext = pointer.enabled
        ? { nuzzle: sense.nuzzle, rub: sense.rub, sniff: sense.sniff }
        : { nuzzle: false, rub: 0, sniff: false };
      rig.setInteraction(pointer.enabled ? {
        shakePawSide:sense.activeSide, rub:sense.rub, sniff:sense.sniff, nuzzle:sense.nuzzle,
      } : { rub:0, sniff:false, nuzzle:false });
      rig.update(dt);
    },
  };
}

export function createViewport(canvas,options) {
  return createWorkshop(canvas, options, { build:buildDog, dispose:disposeDog, createPlayer });
}

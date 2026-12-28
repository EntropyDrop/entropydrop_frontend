import { createWorkshop } from '../../src/workshop.js';
import { buildCat, disposeCat } from './model.js';
import { createCatPlayer } from './player.js';

export { lights } from '../../src/studio.js';

export function createPlayer(model,initial,previous) {
  const player = createCatPlayer(model);
  player.play(initial,{ immediate:true, time:previous?.time ?? 0, shakeSide:previous?.shakeSide });
  return {
    play:player.play,
    update:player.update,
    poseTimeline:player.poseTimeline,
    validTimeline:player.validTimeline,
    samplePose:player.samplePose,
    get reactionDuration() { return player.reactionDuration; },
    get framing() { return player.framing; },
    snapshot:() => ({ time:player.time, shakeSide:player.shakeSide }),
    dispose:player.dispose,
  };
}

export function createViewport(canvas,options) {
  return createWorkshop(canvas, options, { build:buildCat, dispose:disposeCat, createPlayer });
}

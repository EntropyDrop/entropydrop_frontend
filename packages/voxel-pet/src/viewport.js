import { buildDog, disposeDog } from './model.js';
import { createPlayer } from './player.js';
import { createWorkshop } from './workshop.js';

export { createPlayer };
export { framePet as frameDog } from './framing.js';
export { createContactGroup, lights } from './studio.js';

export function createViewport(canvas,options) {
  return createWorkshop(canvas, options, { build:buildDog, dispose:disposeDog, createPlayer });
}

export {
  PRESETS,
  SHAPE_OPTIONS,
  OPTIONAL_SHAPES,
  COAT_OPTIONS,
  BREED_HABITS,
  presetDog,
  randomDog,
  selectOption,
  usesTrim,
  readDogJSON,
  normalizeDog,
  getBreedHabits,
} from '../config.js';
export {
  MARK_REGIONS,
  MARK_SWATCHES,
  gridSize,
  nativeMap,
  protectedCell,
  pigment,
} from '../markings.js';
export {
  CM_PER_UNIT,
  getBreedUnitScale,
  shoulderHeightCm,
  buildDog,
  disposeDog,
} from '../model.js';
export { encodeDogGLB, exportDogGLB } from '../dog-export.js';
export { ANIMATION_OPTIONS, buildDogAnimations } from '../animations.js';
export { createViewport, createPlayer } from '../viewport.js';
export { icon } from '../icons.js';

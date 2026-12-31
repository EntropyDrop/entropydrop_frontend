export {
  PRESETS,
  SHAPE_OPTIONS,
  COAT_OPTIONS,
  OPTIONAL_COLORS,
  OPTIONAL_PATTERNS,
  presetCat,
  randomCat,
  distinctColors,
} from '../../cat_editor/src/config.js';
export { buildCat, disposeCat } from '../../cat_editor/src/model.js';
export { ANIMATION_OPTIONS, buildCatAnimations } from '../../cat_editor/src/animations.js';
export { createViewport, createPlayer } from '../../cat_editor/src/viewport.js';
export { encodeCatGLB } from '../../cat_editor/src/cat-export.js';
export { icon } from '../../cat_editor/src/icons.js';

export { normalizeCat, readCatJSON } from '../../cat_editor/src/normalize.js';

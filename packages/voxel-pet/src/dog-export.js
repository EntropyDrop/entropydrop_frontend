import { CM_PER_UNIT, buildDog, disposeDog } from './model.js';
import { buildDogAnimations } from './animations.js';

// Bake in studio coordinates, then convert once at the (unanimated) model root.
// Keep mesh names, local tracks and the node hierarchy stable for existing importers.
export async function encodeDogGLB(model, { studioUnits = false } = {}) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const animations = Object.values(buildDogAnimations(model));
  const scale = model.scale.clone();
  try {
    if (!studioUnits) model.scale.multiplyScalar(CM_PER_UNIT / 100);
    return await new GLTFExporter().parseAsync(model, { binary: true, animations });
  } finally {
    model.scale.copy(scale);
    model.updateMatrixWorld(true);
  }
}

export async function exportDogGLB(dog, options) {
  const model = buildDog(dog);
  try {
    return await encodeDogGLB(model, options);
  } finally {
    disposeDog(model);
  }
}

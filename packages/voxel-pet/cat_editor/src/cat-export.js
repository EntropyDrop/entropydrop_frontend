import { buildCat, disposeCat } from './model.js';
import { buildCatAnimations } from './animations.js';

// Export a rigged VoxelCat GLB with all baked animations.
// Accepts either a cat configuration object (builds & disposes cleanly) or an existing cat model.
export async function encodeCatGLB(catOrModel) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const isModel = Boolean(catOrModel?.isObject3D);
  const model = isModel ? catOrModel : buildCat(catOrModel);
  try {
    const animations = Object.values(buildCatAnimations(model));
    return await new GLTFExporter().parseAsync(model, { binary: true, animations });
  } finally {
    if (!isModel) disposeCat(model);
  }
}

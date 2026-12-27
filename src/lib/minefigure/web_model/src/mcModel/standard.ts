import * as THREE from 'three';
import type { Vec3 } from '../types/index.js';

// Both Standard sizes have the same physical clearance at elbows and knees.
export const STANDARD_SPLIT_GAP = 0.01;

// Scale the solid, decor and socket datum together before cutting fixed-mm holes.
// The feet stay at z = -14 (the assembly shift adds -4). Cute repositions its
// head after CSG, so it scales about the original head centre instead.
export function bodyScale(position: Vec3, scale = 1, pivotZ = -14) {
  const transform = new THREE.Matrix4().makeScale(scale, scale, scale)
    .setPosition(0, 0, pivotZ * (1 - scale));
  return {
    center: new THREE.Vector3(...position).applyMatrix4(transform).toArray() as Vec3,
    apply(geometries: THREE.BufferGeometry[]) {
      if (scale !== 1) for (const geometry of geometries) geometry.applyMatrix4(transform);
    },
  };
}

/** Centre of the unsplit part, shared by the solid, joints and sticker preview. */
export function standardPartOrigin(partIndex: number, isSlim = false, modelScale = 1): Vec3 {
  const armY = isSlim ? 5.5 : 6;
  const origins: Vec3[] = [
    [0, 0, 14], [0, 0, 4],        // Head, torso
    [0, armY, 4], [0, -armY, 4],  // Left and right arms
    [0, 2, -8], [0, -2, -8],      // Left and right legs
  ];
  const position = origins[partIndex];
  if (!position) throw new RangeError(`Unknown Standard part index ${partIndex}`);
  return modelScale === 1 ? position : bodyScale(position, modelScale).center;
}

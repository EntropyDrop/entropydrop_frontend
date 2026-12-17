/** Add a fixed amount to each face's width/height without changing its cut graph. */
export const DEFAULT_CUT_SIZE_COMPENSATION_MM = 0.1;
export const MAX_CUT_SIZE_COMPENSATION_MM = 0.5;

export function normalizeCutSizeCompensationMm(value = DEFAULT_CUT_SIZE_COMPENSATION_MM) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_CUT_SIZE_COMPENSATION_MM
      || Math.abs(value * 20 - Math.round(value * 20)) > 1e-6) {
    throw new Error('切割尺寸补偿（宽高增量）须为 0–0.5 mm，步长 0.05 mm');
  }
  return Math.round(value * 20) / 20;
}

/** Centered affine resize in final page pixels; invert for material lookups. */
export function createCutterResizeTransform(points, increase) {
  if (!Number.isFinite(increase) || increase < 0) throw new Error('刀路宽高增量必须为非负数');
  const identity = { forward: point => point, inverse: point => point };
  if (increase === 0) return identity;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('刀路包含无效坐标，无法进行尺寸补偿');
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (left === Infinity) return identity;
  const width = right - left, height = bottom - top;
  if (!(width > 0 && height > 0)) throw new Error('贴纸刀路须具有有效宽高才能进行尺寸补偿');
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const sx = (width + increase) / width, sy = (height + increase) / height;
  return {
    forward: ([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy],
    inverse: ([x, y]) => [cx + (x - cx) / sx, cy + (y - cy) / sy],
  };
}

/**
 * Resize a face's unpunched core/decor cuts together, preserving shared edges.
 * Assembly circles must be clipped afterwards at their original size/position.
 */
export function resizeCutterPaths(paths, increase) {
  const transform = createCutterResizeTransform(paths.flatMap(path => path.points), increase);
  if (increase === 0 || !paths.length) return paths;
  return paths.map(path => ({
    ...path,
    points: path.points.map(transform.forward),
  }));
}

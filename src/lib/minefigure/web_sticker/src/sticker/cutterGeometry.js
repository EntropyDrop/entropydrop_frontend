/** Preserve analytic cut geometry independently of the printed raster image. */
import { createCanvas } from './skinHelper.js';
import { resizeCanvasNearest, rotateCanvas90, cropCanvasPixels } from './rasterTransform.js';
import { getUntaperedCuteTorsoCanvas, mapCuteTorsoStickerPoint } from './characterShape.js';
import { getAssemblyCutterSource } from './assemblySettings.js';
import { traceCutterPaths, traceCutterPathsWithCircularHoles } from './vectorTracer.js';
import { resizeCutterPaths } from './cutSizeCompensation.js';

function excludeDecorPixels(core, decor) {
  const ctx = core.getContext('2d');
  const pixels = ctx.getImageData(0, 0, core.width, core.height);
  const outer = decor.getContext('2d').getImageData(0, 0, core.width, core.height).data;
  for (let i = 3; i < pixels.data.length; i += 4) {
    if (outer[i] > 128) pixels.data[i] = 0;
  }
  ctx.putImageData(pixels, 0, 0);
}

/** Resize unpunched masks, then clip against unchanged assembly circles. */
export function traceAssemblyHoleCutterPaths(canvases, width, height, {
  rotate = false, exclusiveCore = false, scale, cropRect = [0, 0, width, height], sizeCompensationPixels = 0,
} = {}) {
  const originals = canvases.map(getAssemblyCutterSource);
  if (!originals.every(Boolean)) return null;
  const faceWidth = rotate ? height : width, faceHeight = rotate ? width : height;
  const physicalScale = scale ?? faceWidth / originals[0].canvas.width;
  const [cropX, cropY, cropWidth, cropHeight] = cropRect;
  const sources = originals.map(({ canvas }) => {
    const scaled = resizeCanvasNearest(canvas, faceWidth, faceHeight);
    const full = rotate ? rotateCanvas90(scaled) : scaled;
    const cropped = cropCanvasPixels(full, cropX, cropY, cropWidth, cropHeight);
    if (full !== scaled) full.width = full.height = 1;
    scaled.width = scaled.height = 1;
    return cropped;
  });
  try {
    if (exclusiveCore) excludeDecorPixels(sources[0], sources[1]);
    const reserve = sizeCompensationPixels / 2;
    const circles = originals[0].circles.map(({ cx, cy, radius }) => ({
      cx: (rotate ? cy : cx) * physicalScale - cropX,
      cy: (rotate ? faceWidth - cx * physicalScale : cy * physicalScale) - cropY,
      radius: radius * physicalScale,
    })).filter(({ cx, cy, radius }) => cx + radius > -reserve && cx - radius < cropWidth + reserve
      && cy + radius > -reserve && cy - radius < cropHeight + reserve);
    // A4 uses 20 px/mm; circle chord error is at most 0.005 mm.
    return traceCutterPathsWithCircularHoles(sources, circles, { tolerance: 0.1, sizeCompensationPixels });
  } finally {
    for (const source of sources) source.width = source.height = 1;
  }
}

export function traceCuteTorsoCutterPaths(canvases, width, height, { rotate = false, exclusiveCore = false, sizeCompensationPixels = 0 } = {}) {
  const sources = canvases.map(getUntaperedCuteTorsoCanvas);
  if (!sources.every(Boolean)) return null;
  const sourceWidth = sources[0].width;
  const sourceHeight = sources[0].height;
  if (exclusiveCore) {
    // Match merged printing: an opaque decor pixel owns its area, including
    // alphaThreshold=1 where the legacy core can also fill that source pixel.
    const core = createCanvas(sourceWidth, sourceHeight);
    core.getContext('2d').drawImage(sources[0], 0, 0);
    excludeDecorPixels(core, sources[1]);
    sources[0] = core;
  }
  try {
    // Merge and validate each unique edge in the original rectangular face.
    // Every source segment is horizontal/vertical, so transforming its endpoints
    // exactly represents the entire segment, including shared junctions.
    const faceWidth = rotate ? height : width;
    const faceHeight = rotate ? width : height;
    const mapPoint = point => {
      const [x, y] = mapCuteTorsoStickerPoint(point, sourceWidth, sourceHeight, faceWidth, faceHeight);
      return rotate ? [y, faceWidth - x] : [x, y];
    };
    const paths = traceCutterPaths(sources, { traceScale: 1, ordered: false });
    // Resize after tapering/unfolding, using the actual face's width and height.
    return resizeCutterPaths(paths.map(({ points, closed }) => ({
      closed,
      points: points.map(mapPoint),
    })), sizeCompensationPixels);
  } finally {
    if (exclusiveCore) sources[0].width = sources[0].height = 1;
  }
}

export function translateCutterPaths(paths, x, y) {
  return paths.map(({ points, closed }) => ({
    closed, points: points.map(([px, py]) => [px + x, py + y]),
  }));
}

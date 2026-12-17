/** Experimental A4 layout: print core/decor together, cut their masks separately. */

import { createCanvas, resolveVoxelConsistency } from './skinHelper.js';
import { cropCanvasPixels } from './rasterTransform.js';
import { PART_PIXELS_PER_UNIT, assemblyFaceSize } from '../../../shared/assemblySettings.js';
import { generateParts, disposeStickerParts, pasteWithDilate } from './stickerCore.js';
import { DEFAULT_PRINT_BLEED_MM, normalizePrintBleedMm, PRINT_PIXELS_PER_MM } from './printBleed.js';
import { DEFAULT_CUT_SIZE_COMPENSATION_MM, normalizeCutSizeCompensationMm } from './cutSizeCompensation.js';
import { traceCutterPaths } from './vectorTracer.js';
import { PAGE_WIDTH, PAGE_HEIGHT, PADDING, SAFE_WIDTH, scaleImage } from './pageComposer.js';
import { renderSkinPreview } from './previewRenderer.js';
import { normalizeAssemblySettings, shouldSplitLimb } from './assemblySettings.js';
import { traceAssemblyHoleCutterPaths, traceCuteTorsoCutterPaths, translateCutterPaths } from './cutterGeometry.js';

const GROUP_GAP = 80;
const FACE_GAP = 40;
const ROW_GAP = 56;
const INSET = 32;
const TITLE_HEIGHT = 80;
const LABEL_HEIGHT = 50;
const SPLIT_GAP = 20;
const COMPACT_GROUP_INSET = 16;
const COMPACT_GROUP_TITLE_HEIGHT = 64;
const FACE_LABEL_FONT_SIZE = 40;
// Match Minefigure's 10 mm side inset and 20 mm top/bottom no-cut areas,
// with another 2.1 mm reserved vertically for blade compensation and rounding.
const COMPACT_PADDING = PADDING + 40;
const COMPACT_WIDTH = PAGE_WIDTH - COMPACT_PADDING * 2;
const CUT_SAFE_LEFT = 8 * PRINT_PIXELS_PER_MM;
const CUT_SAFE_RIGHT = 202 * PRINT_PIXELS_PER_MM;
const CUT_SAFE_TOP = 20 * PRINT_PIXELS_PER_MM;
const CUT_SAFE_BOTTOM = 277 * PRINT_PIXELS_PER_MM;
const FACE_LABELS = ['Top', 'Bottom', 'Front', 'Back', 'Left', 'Right'];
// Read each limb pair from left to right as seen in the Front guide.
const PARTS = [
  { index: 0, title: 'HEAD', rows: [[2, 3, 4], [5, 0, 1]] },
  { index: 1, title: 'TORSO', rows: [[2, 3, 4, 5], [0, 1]] },
  { index: 3, title: 'RIGHT ARM', rows: [[2, 3, 4, 5], [0, 1]] },
  { index: 2, title: 'LEFT ARM', rows: [[2, 3, 4, 5], [0, 1]] },
  { index: 5, title: 'RIGHT LEG', rows: [[2, 3, 4, 5], [0, 1]] },
  { index: 4, title: 'LEFT LEG', rows: [[2, 3, 4, 5], [0, 1]] },
];

export const STICKER_FONT_FAMILY = '"Fusion-Pixel-Zh-Hans", monospace';

function printSpacing(bleedMm, cutSizeCompensationMm) {
  const bleedPixels = Math.round(bleedMm * PRINT_PIXELS_PER_MM);
  const sizeCompensationPixels = cutSizeCompensationMm * PRINT_PIXELS_PER_MM;
  // Centered resizing adds half of the total width/height increment per side.
  const outlineReservePixels = sizeCompensationPixels / 2;
  const marginPixels = Math.max(bleedPixels, outlineReservePixels);
  return {
    bleedPixels, sizeCompensationPixels, outlineReservePixels,
    faceGap: Math.max(FACE_GAP, marginPixels * 2 + 8),
    rowGap: Math.max(ROW_GAP, marginPixels * 2 + 8),
    splitGap: Math.max(SPLIT_GAP, marginPixels * 2 + 8),
    inset: Math.max(INSET, marginPixels + 2),
    compactInset: Math.max(COMPACT_GROUP_INSET, marginPixels + 2),
    labelHeight: Math.max(LABEL_HEIGHT, FACE_LABEL_FONT_SIZE + marginPixels + 4),
  };
}

// MessageChannel yields to input/rendering without background timer throttling.
async function yieldToPage(signal) {
  await new Promise(resolve => {
    if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
  signal?.throwIfAborted();
}

function disposeFaceImages(groups) {
  const canvases = new Set(groups.flatMap(group => group.rows.flatMap(row =>
    row.faces.flatMap(face => face.pieces.flatMap(piece => [piece.image, piece.coreImage, piece.decorImage])))));
  for (const canvas of canvases) if (canvas) canvas.width = canvas.height = 1;
}

function text(ctx, value, x, y, size, { align = 'left' } = {}) {
  ctx.save();
  ctx.font = `${Math.max(12, Math.round(size / 12) * 12)}px ${STICKER_FONT_FAMILY}`;
  ctx.fillStyle = '#25364a';
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillText(value, Math.round(x), Math.round(y));
  ctx.restore();
}

function crop(canvas, y, height) {
  return cropCanvasPixels(canvas, 0, y, canvas.width, height);
}

function createLayoutConfig(preview = false, bleedMm = DEFAULT_PRINT_BLEED_MM, cutSizeCompensationMm = DEFAULT_CUT_SIZE_COMPENSATION_MM) {
  const scale = preview ? 0.2 : 1;
  const spacing = printSpacing(bleedMm, cutSizeCompensationMm);
  const cutTopFull = Math.ceil((20 + 2.1) * PRINT_PIXELS_PER_MM + spacing.outlineReservePixels);
  const cutBottomFull = Math.floor((297 - 20 - 2.1) * PRINT_PIXELS_PER_MM - spacing.outlineReservePixels);
  return {
    preview: !!preview,
    scale,
    pageWidth: Math.round(PAGE_WIDTH * scale),
    pageHeight: Math.round(PAGE_HEIGHT * scale),
    padding: Math.round(PADDING * scale),
    safeWidth: Math.round(SAFE_WIDTH * scale),
    groupGap: Math.round(GROUP_GAP * scale),
    faceGap: Math.round(spacing.faceGap * scale),
    rowGap: Math.round(spacing.rowGap * scale),
    inset: Math.round(spacing.inset * scale),
    titleHeight: Math.round(TITLE_HEIGHT * scale),
    labelHeight: Math.round(spacing.labelHeight * scale),
    compactPadding: Math.round(COMPACT_PADDING * scale),
    compactWidth: Math.round(COMPACT_WIDTH * scale),
    compactGroupInset: Math.round(spacing.compactInset * scale),
    compactGroupTitleHeight: Math.round(COMPACT_GROUP_TITLE_HEIGHT * scale),
    cutTop: Math.ceil(cutTopFull * scale),
    cutBottom: Math.floor(cutBottomFull * scale),
    splitGap: Math.round(spacing.splitGap * scale),
    bleedPixels: preview ? 0 : spacing.bleedPixels,
    sizeCompensationPixels: preview ? 0 : spacing.sizeCompensationPixels,
    outlineReservePixels: preview ? 0 : spacing.outlineReservePixels,
  };
}

function combineFace(parts, partIndex, faceIndex, scale, split, layoutConfig) {
  const key = `${partIndex}/${faceIndex}`;
  const decor = parts[`${key}/0`];
  const core = parts[`${key}/core`];
  if (!decor || !core || decor.width !== core.width || decor.height !== core.height) {
    throw new Error(`部件 ${key} 的内外层尺寸不一致，无法合并`);
  }

  if (layoutConfig?.preview) {
    const combined = createCanvas(decor.width, decor.height);
    const ctx = combined.getContext('2d');
    ctx.drawImage(core, 0, 0);
    ctx.drawImage(decor, 0, 0);
    const image = scaleImage(combined, scale);
    combined.width = combined.height = 1;
    if (!split || faceIndex < 2) {
      return { faceIndex, width: image.width, height: image.height, pieces: [{ image, y: 0 }] };
    }
    const half = Math.floor(image.height / 2);
    const upper = crop(image, 0, half);
    const lower = crop(image, half + 1, image.height - half - 1);
    image.width = image.height = 1;
    return {
      faceIndex, width: upper.width, height: upper.height + layoutConfig.splitGap + lower.height,
      pieces: [
        { image: upper, y: 0 },
        { image: lower, y: half + layoutConfig.splitGap },
      ],
    };
  }

  const coreImage = scaleImage(core, scale);
  const decorImage = scaleImage(decor, scale);
  // Assign printed pixels to one layer. In particular, alphaThreshold=1 can
  // produce a legacy core beneath opaque decor; it must not be cut twice.
  const coreCtx = coreImage.getContext('2d');
  const corePixels = coreCtx.getImageData(0, 0, coreImage.width, coreImage.height);
  const decorPixels = decorImage.getContext('2d').getImageData(0, 0, decorImage.width, decorImage.height).data;
  for (let i = 3; i < corePixels.data.length; i += 4) {
    if (decorPixels[i] > 128) corePixels.data[i] = 0;
  }
  coreCtx.putImageData(corePixels, 0, 0);

  const width = coreImage.width;
  const height = coreImage.height;
  const sizeCompensationPixels = layoutConfig?.sizeCompensationPixels ?? 0;

  if (!split || faceIndex < 2) {
    const vectorPaths = traceCuteTorsoCutterPaths([core, decor], width, height, { exclusiveCore: true, sizeCompensationPixels })
      ?? traceAssemblyHoleCutterPaths([core, decor], width, height, { exclusiveCore: true, scale, sizeCompensationPixels });
    return { faceIndex, width, height, pieces: [{ coreImage, decorImage, vectorPaths, y: 0 }] };
  }

  // Equivalent to the legacy rotate90 + splitLimb, displayed upright: omit
  // the same single center row and preserve each half's size.
  const half = Math.floor(height / 2);
  const lowerHeight = height - half - 1;
  const upperCore = crop(coreImage, 0, half);
  const upperDecor = crop(decorImage, 0, half);
  const lowerCore = crop(coreImage, half + 1, lowerHeight);
  const lowerDecor = crop(decorImage, half + 1, lowerHeight);
  coreImage.width = coreImage.height = 1;
  decorImage.width = decorImage.height = 1;
  const splitGap = layoutConfig?.splitGap ?? SPLIT_GAP;
  return {
    faceIndex, width, height: half + splitGap + lowerHeight,
    pieces: [
      {
        coreImage: upperCore, decorImage: upperDecor, y: 0,
        vectorPaths: traceAssemblyHoleCutterPaths([core, decor], width, height,
          { exclusiveCore: true, scale, cropRect: [0, 0, width, half], sizeCompensationPixels }),
      },
      {
        coreImage: lowerCore, decorImage: lowerDecor, y: half + splitGap,
        vectorPaths: traceAssemblyHoleCutterPaths([core, decor], width, height,
          { exclusiveCore: true, scale, cropRect: [0, half + 1, width, lowerHeight], sizeCompensationPixels }),
      },
    ],
  };
}

function prepareGroup(part, parts, scale, width, layoutConfig, allowReflow = false) {
  const faceGap = layoutConfig?.faceGap ?? FACE_GAP;
  const inset = layoutConfig?.inset ?? INSET;
  const labelHeight = layoutConfig?.labelHeight ?? LABEL_HEIGHT;
  const titleHeight = layoutConfig?.titleHeight ?? TITLE_HEIGHT;
  const rowGap = layoutConfig?.rowGap ?? ROW_GAP;
  let faceRows = part.rows;
  const faceWidth = face => Math.floor(parts[`${part.index}/${face}/0`].width * scale);
  const maxWidth = width - inset * 2;
  if (allowReflow && faceRows.some(row => row.reduce((sum, face) => sum + faceWidth(face), 0) + faceGap * (row.length - 1) > maxWidth)) {
    faceRows = [[]];
    let occupiedWidth = 0;
    for (const face of part.rows.flat()) {
      let row = faceRows[faceRows.length - 1];
      if (row.length && occupiedWidth + faceGap + faceWidth(face) > maxWidth) {
        row = [];
        faceRows.push(row);
        occupiedWidth = 0;
      }
      occupiedWidth += (row.length ? faceGap : 0) + faceWidth(face);
      row.push(face);
    }
  }
  const rows = faceRows.map((indices) => {
    const faces = indices.map((face) => combineFace(parts, part.index, face, scale, part.split, layoutConfig));
    const rowWidth = faces.reduce((sum, face) => sum + face.width, 0) + faceGap * (faces.length - 1);
    if (rowWidth > width - inset * 2) throw new Error(`${part.title} 超出 A4 布局，已保留原尺寸并停止生成`);
    return { faces, width: rowWidth, height: Math.max(...faces.map((face) => face.height)) + labelHeight };
  });
  return {
    ...part, rows, width,
    height: titleHeight + rows.reduce((sum, row) => sum + row.height, 0) + rowGap * (rows.length - 1) + inset,
  };
}

/** Keep all six faces inside the same part border, as in Minefigure cute10. */
function prepareCompactPart(group, maxHeight, layoutConfig) {
  const { compactWidth, compactGroupInset, compactGroupTitleHeight, faceGap, rowGap, labelHeight } = layoutConfig;
  const faces = group.rows.flatMap(row => row.faces);
  const byIndex = new Map(faces.map(face => [face.faceIndex, face]));
  const preferredRows = group.index === 0 ? [[2, 3, 4], [5, 0, 1]]
    : group.index === 1 ? [[2, 4], [3, 5], [0, 1]]
      : [[2, 3], [4, 5], [0, 1]];
  const patterns = [preferredRows, [[2, 3, 4], [5, 0, 1]], [[2, 3, 4, 5, 0, 1]]];
  for (const pattern of patterns) {
    const rows = pattern.map(indices => {
      const rowFaces = indices.map(index => byIndex.get(index));
      return {
        faces: rowFaces,
        width: rowFaces.reduce((sum, face) => sum + face.width, 0) + faceGap * (rowFaces.length - 1),
        height: Math.max(...rowFaces.map(face => face.height)) + labelHeight,
      };
    });
    const width = Math.max(...rows.map(row => row.width)) + compactGroupInset * 2;
    const height = compactGroupTitleHeight + rows.reduce((sum, row) => sum + row.height, 0)
      + rowGap * (rows.length - 1) + compactGroupInset;
    if (width <= compactWidth && height <= maxHeight) return { title: group.title, rows, width, height };
  }
  throw new Error(`${group.title} 的六面分区无法放入 A4 切割安全区；部件尺寸保持不变`);
}

/** Pack complete parts at their existing scale, including split-piece gaps. */
function prepareCompactSheet(groups, startY, maxBottom, layoutConfig) {
  const { compactWidth, faceGap, rowGap } = layoutConfig;
  const ordered = groups.map(group => prepareCompactPart(group, maxBottom - startY, layoutConfig));
  const compactRows = [];
  for (const item of ordered) {
    let bestRow = null;
    let bestWaste = Infinity;
    for (const row of compactRows) {
      const width = row.width + faceGap + item.width;
      const waste = compactWidth - width;
      if (waste >= 0 && waste < bestWaste) {
        bestRow = row;
        bestWaste = waste;
      }
    }
    if (!bestRow) {
      bestRow = { items: [], width: 0, height: item.height };
      compactRows.push(bestRow);
    }
    bestRow.width += (bestRow.items.length ? faceGap : 0) + item.width;
    bestRow.height = Math.max(bestRow.height, item.height);
    bestRow.items.push(item);
  }
  const groupsBottom = startY + compactRows.reduce((sum, row) => sum + row.height, 0)
    + rowGap * Math.max(0, compactRows.length - 1);
  // This storefront exports a single A4 for its fixed model presets. Never
  // silently fall back to scattered faces or omit parts when a sheet cannot fit.
  if (groupsBottom > maxBottom) throw new Error('部件六面分区超出单张 A4 切割安全区；实际尺寸保持不变');
  return { compactRows, groupsBottom };
}

function drawFace(printCtx, face, x, y, vectorPaths, layoutConfig) {
  for (const piece of face.pieces) {
    const pieceY = y + piece.y;
    if (layoutConfig.preview) {
      // Screen previews only need the face colors and socket holes. Print bleed
      // and independent cutter masks are generated when an export is requested.
      printCtx.fillStyle = '#f0f0f0';
      printCtx.fillRect(x, pieceY, piece.image.width, piece.image.height);
      printCtx.drawImage(piece.image, x, pieceY);
      continue;
    }
    // Dilate the layers separately so outer colors win along shared edges,
    // including where their bleeds overlap. Paint the gray backing only once;
    // an opaque backing on the outer pass would erase the inner artwork.
    pasteWithDilate(printCtx, piece.coreImage, [x, pieceY], layoutConfig.bleedPixels, [240, 240, 240, 255]);
    pasteWithDilate(printCtx, piece.decorImage, [x, pieceY], layoutConfig.bleedPixels);
    if (piece.vectorPaths) {
      vectorPaths.push(...translateCutterPaths(piece.vectorPaths, x, pieceY));
    } else if (piece.coreImage && piece.decorImage) {
      // Trace each face individually with exact per-face cut size compensation.
      const paths = traceCutterPaths([piece.coreImage, piece.decorImage], {
        traceScale: 1, sizeCompensationPixels: layoutConfig.sizeCompensationPixels, ordered: false,
      });
      vectorPaths.push(...translateCutterPaths(paths, x, pieceY));
    }
  }
}

function drawGroup(printCtx, group, x, y, height, vectorPaths, layoutConfig) {
  const scale = layoutConfig?.scale ?? 1;
  const inset = layoutConfig?.inset ?? INSET;
  const titleHeight = layoutConfig?.titleHeight ?? TITLE_HEIGHT;
  const labelHeight = layoutConfig?.labelHeight ?? LABEL_HEIGHT;
  const faceGap = layoutConfig?.faceGap ?? FACE_GAP;
  const rowGap = layoutConfig?.rowGap ?? ROW_GAP;

  printCtx.save();
  printCtx.strokeStyle = '#d4dde6';
  printCtx.lineWidth = Math.max(1, Math.round(2 * scale));
  printCtx.strokeRect(x, y, group.width, height);
  printCtx.restore();
  text(printCtx, group.title, x + inset, y + Math.round(14 * scale), Math.round(58 * scale));

  let rowY = y + titleHeight;
  for (const row of group.rows) {
    let faceX = x + Math.floor((group.width - row.width) / 2);
    for (const face of row.faces) {
      text(printCtx, FACE_LABELS[face.faceIndex], faceX + face.width / 2, rowY, Math.round(40 * scale), { align: 'center' });
      drawFace(printCtx, face, faceX, rowY + labelHeight, vectorPaths, layoutConfig);
      faceX += face.width + faceGap;
    }
    rowY += row.height + rowGap;
  }
}

function drawCompactItem(printCtx, item, x, y, vectorPaths, layoutConfig) {
  const { scale, compactGroupTitleHeight, labelHeight, faceGap, rowGap } = layoutConfig;
  // Borders and labels are printed only; masks and vectors share face positions.
  printCtx.save();
  printCtx.strokeStyle = '#d4dde6';
  printCtx.lineWidth = Math.max(1, Math.round(2 * scale));
  printCtx.strokeRect(x, y, item.width, item.height);
  printCtx.restore();
  text(printCtx, item.title, x + item.width / 2, y + Math.round(10 * scale), 42 * scale, { align: 'center' });
  let rowY = y + compactGroupTitleHeight;
  for (const row of item.rows) {
    let faceX = x + Math.floor((item.width - row.width) / 2);
    for (const face of row.faces) {
      text(printCtx, FACE_LABELS[face.faceIndex], faceX + face.width / 2, rowY, 34 * scale, { align: 'center' });
      drawFace(printCtx, face, faceX, rowY + labelHeight, vectorPaths, layoutConfig);
      faceX += face.width + faceGap;
    }
    rowY += row.height + rowGap;
  }
}

function drawCharacterGuides(ctx, skin, groupsBottom, cuteMode, layoutConfig) {
  const scale = layoutConfig?.scale ?? 1;
  const pageHeight = layoutConfig?.pageHeight ?? PAGE_HEIGHT;
  const padding = layoutConfig?.padding ?? PADDING;
  const rowGap = layoutConfig?.rowGap ?? ROW_GAP;
  const faceGap = layoutConfig?.faceGap ?? FACE_GAP;
  const groupGap = layoutConfig?.groupGap ?? GROUP_GAP;
  const pageWidth = layoutConfig?.pageWidth ?? PAGE_WIDTH;

  const labelHeight = Math.round(116 * scale);
  const height = Math.min(Math.round(1000 * scale), pageHeight - padding - groupsBottom - rowGap - labelHeight);
  if (height < Math.round(320 * scale)) throw new Error('A4 下方没有足够空间放置完整角色参考图');
  const width = Math.round(height * 0.56);
  const y = pageHeight - padding - height - labelHeight;
  const views = [
    { label: 'Front', direction: [0.35, 0.18, 1], screenLeft: 'RIGHT', screenRight: 'LEFT' },
    { label: 'Back', direction: [-0.35, 0.18, -1], screenLeft: 'LEFT', screenRight: 'RIGHT' },
  ];
  for (const [index, view] of views.entries()) {
    const x = padding + index * (width + faceGap);
    const image = renderSkinPreview({
      skin, outputSize: [width, height], camFront: view.direction,
      coreOpacity: 1, decorOpacity: 1, fitToBounds: true, unlit: true, cuteMode, voxelMode: true,
    });
    ctx.drawImage(image, x, y);
    const sideSize = Math.min(Math.round(40 * scale), Math.floor(width / 7));
    text(ctx, view.screenLeft, x + width / 4, y + height + Math.round(10 * scale), sideSize, { align: 'center' });
    text(ctx, view.screenRight, x + width * 3 / 4, y + height + Math.round(10 * scale), sideSize, { align: 'center' });
    text(ctx, view.label, x + width / 2, y + height + Math.round(64 * scale), Math.round(40 * scale), { align: 'center' });
  }
  const infoX = padding + 2 * (width + faceGap) + groupGap;
  return { x: infoX, y, width: pageWidth - padding - infoX, height: height + labelHeight };
}

/**
 * Pure deterministic A4 layout coordinates matching `composeMergedPages` exactly,
 * usable by both 2D exports and the 3D print assembly preview without rasterizing canvases.
 */
export function computeMergedSheetLayout({
  isSlim = false,
  cuteMode = true,
  modelScale = 1.5,
  bleedMm: inputBleed = DEFAULT_PRINT_BLEED_MM,
  cutSizeCompensationMm: inputCompensation = DEFAULT_CUT_SIZE_COMPENSATION_MM,
  assemblySettings: inputSettings,
} = {}) {
  const bleedMm = normalizePrintBleedMm(inputBleed);
  const cutSizeCompensationMm = normalizeCutSizeCompensationMm(inputCompensation);
  const assemblySettings = normalizeAssemblySettings(inputSettings, cuteMode, modelScale);
  const layoutConfig = createLayoutConfig(false, bleedMm, cutSizeCompensationMm);
  const scale = 542 / (9 * PART_PIXELS_PER_UNIT);
  const groupWidth = Math.floor((layoutConfig.safeWidth - layoutConfig.groupGap) / 2);
  const maxWidth = groupWidth - layoutConfig.inset * 2;
  const allowReflow = modelScale > 1 || bleedMm > DEFAULT_PRINT_BLEED_MM || cutSizeCompensationMm > 0;

  const groups = PARTS.map(part => {
    const split = shouldSplitLimb(part.index, assemblySettings);
    const faceSize = faceIndex => {
      const raw = assemblyFaceSize(part.index, faceIndex, isSlim, cuteMode, modelScale);
      const width = Math.max(1, Math.floor(raw.width * scale));
      const fullHeight = Math.max(1, Math.floor(raw.height * scale));
      if (!split || faceIndex < 2) {
        return { faceIndex, width, height: fullHeight, split: false, upperHeight: fullHeight, lowerHeight: 0 };
      }
      const half = Math.floor(fullHeight / 2);
      const lowerHeight = fullHeight - half - 1;
      return { faceIndex, width, height: half + layoutConfig.splitGap + lowerHeight, split: true, upperHeight: half, lowerHeight };
    };

    let faceRows = part.rows;
    if (allowReflow && faceRows.some(row => row.reduce((sum, f) => sum + faceSize(f).width, 0) + layoutConfig.faceGap * (row.length - 1) > maxWidth)) {
      faceRows = [[]];
      let occupiedWidth = 0;
      for (const face of part.rows.flat()) {
        let row = faceRows[faceRows.length - 1];
        const fw = faceSize(face).width;
        if (row.length && occupiedWidth + layoutConfig.faceGap + fw > maxWidth) {
          row = [];
          faceRows.push(row);
          occupiedWidth = 0;
        }
        occupiedWidth += (row.length ? layoutConfig.faceGap : 0) + fw;
        row.push(face);
      }
    }

    const rows = faceRows.map(indices => {
      const faces = indices.map(faceSize);
      const rowWidth = faces.reduce((sum, face) => sum + face.width, 0) + layoutConfig.faceGap * (faces.length - 1);
      return { faces, width: rowWidth, height: Math.max(...faces.map(face => face.height)) + layoutConfig.labelHeight };
    });

    return {
      ...part,
      split,
      rows,
      width: groupWidth,
      height: layoutConfig.titleHeight + rows.reduce((sum, row) => sum + row.height, 0) + layoutConfig.rowGap * (rows.length - 1) + layoutConfig.inset,
    };
  });

  const rowHeights = [0, 2, 4].map(index => Math.max(groups[index].height, groups[index + 1].height));
  const compact = cuteMode && modelScale > 1;
  const startY = compact
    ? Math.max(layoutConfig.compactPadding + Math.round(80 * layoutConfig.scale), layoutConfig.cutTop - layoutConfig.compactGroupTitleHeight - layoutConfig.labelHeight)
    : Math.max(layoutConfig.padding + Math.round(180 * layoutConfig.scale), layoutConfig.cutTop - layoutConfig.titleHeight - layoutConfig.labelHeight);
  const maxBottom = Math.min(layoutConfig.cutBottom,
    layoutConfig.pageHeight - layoutConfig.compactPadding - layoutConfig.rowGap - Math.round(436 * layoutConfig.scale));
  const compactSheet = compact ? prepareCompactSheet(groups, startY, maxBottom, layoutConfig) : null;
  const groupsBottom = compactSheet?.groupsBottom ?? startY + rowHeights.reduce((sum, height) => sum + height, 0) + layoutConfig.groupGap * 2;

  const placedGroups = [];
  const faces = [];
  const faceMap = new Map();

  const recordBox = (partIndex, title, rows, x, y, boxWidth, boxHeight, isCompactBox) => {
    const titleOffset = isCompactBox ? layoutConfig.compactGroupTitleHeight : layoutConfig.titleHeight;
    const groupEntry = {
      partIndex,
      title,
      x,
      y,
      width: boxWidth,
      height: boxHeight,
      titleX: isCompactBox ? x + boxWidth / 2 : x + layoutConfig.inset,
      titleY: y + Math.round((isCompactBox ? 10 : 14) * layoutConfig.scale),
      titleSize: Math.round((isCompactBox ? 42 : 58) * layoutConfig.scale),
      titleAlign: isCompactBox ? 'center' : 'left',
      faces: [],
    };
    let rowY = y + titleOffset;
    for (const row of rows) {
      let faceX = x + Math.floor((boxWidth - row.width) / 2);
      for (const face of row.faces) {
        const slotY = rowY + layoutConfig.labelHeight;
        const pieces = face.split
          ? [
              {
                kind: 'upper',
                x: faceX,
                y: slotY,
                width: face.width,
                height: face.upperHeight,
                centerX: faceX + face.width / 2,
                centerY: slotY + face.upperHeight / 2,
              },
              {
                kind: 'lower',
                x: faceX,
                y: slotY + face.upperHeight + layoutConfig.splitGap,
                width: face.width,
                height: face.lowerHeight,
                centerX: faceX + face.width / 2,
                centerY: slotY + face.upperHeight + layoutConfig.splitGap + face.lowerHeight / 2,
              },
            ]
          : [
              {
                kind: 'whole',
                x: faceX,
                y: slotY,
                width: face.width,
                height: face.height,
                centerX: faceX + face.width / 2,
                centerY: slotY + face.height / 2,
              },
            ];
        const slot = {
          partIndex,
          faceIndex: face.faceIndex,
          label: FACE_LABELS[face.faceIndex],
          labelX: faceX + face.width / 2,
          labelY: rowY,
          labelSize: Math.round((isCompactBox ? 34 : 40) * layoutConfig.scale),
          x: faceX,
          y: slotY,
          width: face.width,
          height: face.height,
          centerX: faceX + face.width / 2,
          centerY: slotY + face.height / 2,
          split: face.split,
          pieces,
        };
        groupEntry.faces.push(slot);
        faces.push(slot);
        faceMap.set(`${partIndex}/${face.faceIndex}`, slot);
        faceX += face.width + layoutConfig.faceGap;
      }
      rowY += row.height + layoutConfig.rowGap;
    }
    placedGroups.push(groupEntry);
  };

  if (compactSheet) {
    let rowY = startY;
    for (const row of compactSheet.compactRows) {
      let boxX = layoutConfig.compactPadding + Math.floor((layoutConfig.compactWidth - row.width) / 2);
      for (const item of row.items) {
        const partIndex = PARTS.find(p => p.title === item.title)?.index ?? 0;
        recordBox(partIndex, item.title, item.rows, boxX, rowY, item.width, item.height, true);
        boxX += item.width + layoutConfig.faceGap;
      }
      rowY += row.height + layoutConfig.rowGap;
    }
  } else {
    let rowY = startY;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const group = groups[row * 2 + col];
        const boxX = layoutConfig.padding + col * (groupWidth + layoutConfig.groupGap);
        recordBox(group.index, group.title, group.rows, boxX, rowY, group.width, rowHeights[row], false);
      }
      rowY += rowHeights[row] + layoutConfig.groupGap;
    }
  }

  const infoY = groupsBottom + layoutConfig.rowGap;
  return {
    pageWidth: layoutConfig.pageWidth,
    pageHeight: layoutConfig.pageHeight,
    pixelsPerModelUnit: 542 / 9,
    compact,
    groups: placedGroups,
    faces,
    faceMap,
    groupsBottom,
    infoArea: {
      x: layoutConfig.padding,
      y: infoY,
      width: layoutConfig.safeWidth,
      height: layoutConfig.pageHeight - layoutConfig.padding - infoY,
    },
  };
}

/** Preserve physical sticker scale, fixed-size sockets, outer-first bleed and compensated cutter paths. */
export async function composeMergedPages(skin, {
  alphaThreshold = 0.5,
  cuteMode = false,
  modelScale = 1,
  bleedMm: inputBleed = DEFAULT_PRINT_BLEED_MM,
  cutSizeCompensationMm: inputCompensation = DEFAULT_CUT_SIZE_COMPENSATION_MM,
  assemblySettings: inputSettings,
  preview = false,
  signal,
} = {}, onProgress = null) {
  signal?.throwIfAborted();
  const bleedMm = normalizePrintBleedMm(inputBleed);
  const cutSizeCompensationMm = normalizeCutSizeCompensationMm(inputCompensation);
  const assemblySettings = normalizeAssemblySettings(inputSettings, cuteMode, modelScale);
  const layoutConfig = createLayoutConfig(preview, bleedMm, cutSizeCompensationMm);
  onProgress?.(5, preview ? '正在快速生成预览贴纸...' : '正在准备内外层合并实验模式...');
  resolveVoxelConsistency(skin);
  const rasterScale = preview ? 0.2 : 1;
  const parts = generateParts(skin, alphaThreshold, { cuteMode, modelScale, assemblySettings, outerOnly: true, rasterScale });
  const scale = (542 * layoutConfig.scale) / (9 * PART_PIXELS_PER_UNIT * rasterScale);
  const groupWidth = Math.floor((layoutConfig.safeWidth - layoutConfig.groupGap) / 2);
  const allowReflow = modelScale > 1 || bleedMm > DEFAULT_PRINT_BLEED_MM || cutSizeCompensationMm > 0;
  const groups = [];
  try {
    for (const [index, part] of PARTS.entries()) {
      await yieldToPage(signal);
      onProgress?.(5 + (index + 1) / PARTS.length * 10, '正在准备贴纸部件...');
      signal?.throwIfAborted();
      groups.push(prepareGroup({ ...part, split: shouldSplitLimb(part.index, assemblySettings) }, parts, scale, groupWidth, layoutConfig, allowReflow));
    }
  } catch (error) {
    disposeFaceImages(groups);
    throw error;
  } finally {
    disposeStickerParts(parts);
  }
  const pageCanvases = [];
  let complete = false;
  try {
    const rowHeights = [0, 2, 4].map((index) => Math.max(groups[index].height, groups[index + 1].height));
    const compact = cuteMode && modelScale > 1;
    const startY = compact
      ? Math.max(layoutConfig.compactPadding + Math.round(80 * layoutConfig.scale), layoutConfig.cutTop - layoutConfig.compactGroupTitleHeight - layoutConfig.labelHeight)
      : Math.max(layoutConfig.padding + Math.round(180 * layoutConfig.scale), layoutConfig.cutTop - layoutConfig.titleHeight - layoutConfig.labelHeight);
    const maxBottom = Math.min(layoutConfig.cutBottom,
      layoutConfig.pageHeight - layoutConfig.compactPadding - layoutConfig.rowGap - Math.round(436 * layoutConfig.scale));
    const compactSheet = compact ? prepareCompactSheet(groups, startY, maxBottom, layoutConfig) : null;
    const groupsBottom = compactSheet?.groupsBottom ?? startY + rowHeights.reduce((sum, height) => sum + height, 0) + layoutConfig.groupGap * 2;
    if (groupsBottom > maxBottom) {
      throw new Error('合并后的部件超出单张 A4，已保留实际尺寸并停止生成');
    }

    const pageCanvas = createCanvas(layoutConfig.pageWidth, layoutConfig.pageHeight);
    pageCanvases.push(pageCanvas);
    const vectorPaths = [];
    const printCtx = pageCanvas.getContext('2d');
    printCtx.fillStyle = '#ffffff';
    printCtx.fillRect(0, 0, layoutConfig.pageWidth, layoutConfig.pageHeight);

    if (compactSheet) {
      let rowY = startY;
      for (const [index, row] of compactSheet.compactRows.entries()) {
        onProgress?.(20 + index / compactSheet.compactRows.length * 65, '正在排版 CUTE-10cm 贴纸...');
        await yieldToPage(signal);
        let faceX = layoutConfig.compactPadding + Math.floor((layoutConfig.compactWidth - row.width) / 2);
        for (const item of row.items) {
          drawCompactItem(printCtx, item, faceX, rowY, vectorPaths, layoutConfig);
          faceX += item.width + layoutConfig.faceGap;
        }
        rowY += row.height + layoutConfig.rowGap;
      }
    } else {
      let rowY = startY;
      for (let row = 0; row < 3; row++) {
        onProgress?.(20 + row * 20, preview ? '正在排版预览贴纸...' : `正在排版合并贴纸：第 ${row + 1} / 3 组...`);
        await yieldToPage(signal);
        for (let col = 0; col < 2; col++) {
          drawGroup(printCtx, groups[row * 2 + col], layoutConfig.padding + col * (groupWidth + layoutConfig.groupGap), rowY, rowHeights[row], vectorPaths, layoutConfig);
        }
        rowY += rowHeights[row] + layoutConfig.groupGap;
      }
    }

    if (!preview && cutSizeCompensationMm > 0) {
      for (const path of vectorPaths) for (const [x, y] of path.points) {
        if (x < CUT_SAFE_LEFT || x > CUT_SAFE_RIGHT || y < CUT_SAFE_TOP || y > CUT_SAFE_BOTTOM) {
          throw new Error(`尺寸补偿后的刀路 (${(x / PRINT_PIXELS_PER_MM).toFixed(3)}, ${(y / PRINT_PIXELS_PER_MM).toFixed(3)}) mm 超出切割安全区，请减小补偿或调整排版`);
        }
      }
    }

    if (!preview) {
      onProgress?.(90, '正在渲染完整角色正面与背面参考图...');
      await yieldToPage(signal);
    }
    const infoY = groupsBottom + layoutConfig.rowGap;
    const infoArea = preview
      ? { x: layoutConfig.padding, y: infoY, width: layoutConfig.safeWidth, height: layoutConfig.pageHeight - layoutConfig.padding - infoY }
      : drawCharacterGuides(printCtx, skin, groupsBottom, cuteMode, layoutConfig);
    onProgress?.(100, preview ? '预览贴纸已生成' : '合并完成：全部部件已排入 1 张 A4！');
    signal?.throwIfAborted();
    complete = true;
    return [{
      pageIdx: 0,
      pageCanvas,
      cutterCanvas: null,
      cutterLayers: [],
      cutterTraceOptions: { vectorPaths },
      vectorCutterPaths: preview ? null : vectorPaths,
      cutterViewBox: [layoutConfig.pageWidth, layoutConfig.pageHeight],
      infoArea,
      layoutMode: 'merged',
      cuteMode,
      modelScale,
      bleedMm,
      cutSizeCompensationMm,
      assemblySettings,
      title: `A4 1 · 全部部件（${cuteMode ? 'Cute · ' : ''}实验）`,
      faceCount: 36,
      isPreview: !!preview,
    }];
  } finally {
    disposeFaceImages(groups);
    if (!complete) for (const canvas of pageCanvases) canvas.width = canvas.height = 1;
  }
}

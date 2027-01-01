/** Experimental A4 layout: print core/decor together, cut their masks separately. */

import { createCanvas, resolveVoxelConsistency } from './skinHelper.js';
import { cropCanvasPixels, resizeCanvasNearest } from './rasterTransform.js';
import { PART_PIXELS_PER_UNIT, assemblyFaceSize } from '../../../shared/assemblySettings.js';
import { generateParts, disposeStickerParts, pasteWithDilate } from './stickerCore.js';
import { DEFAULT_PRINT_BLEED_MM, normalizePrintBleedMm, PRINT_PIXELS_PER_MM } from './printBleed.js';
import { DEFAULT_CUT_SIZE_COMPENSATION_MM, normalizeCutSizeCompensationMm } from './cutSizeCompensation.js';
import { traceCutterPaths } from './vectorTracer.js';
import { PAGE_WIDTH, PAGE_HEIGHT, PADDING, SAFE_WIDTH, scaleImage } from './pageComposer.js';
import { renderSkinPreview } from './previewRenderer.js';
import { normalizeAssemblySettings, shouldSplitLimb } from './assemblySettings.js';
import { traceAssemblyHoleCutterPaths, traceCuteTorsoCutterPaths, translateCutterPaths } from './cutterGeometry.js';

const PRINT_SCALE = 542 / (9 * PART_PIXELS_PER_UNIT);
const PREVIEW_SCALE = 0.2;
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
const GUIDE_LABEL_HEIGHT = 116;
const MIN_GUIDE_HEIGHT = 320;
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

function printSpacing(bleedMm, cutSizeCompensationMm, largeStandard) {
  const bleedPixels = Math.round(bleedMm * PRINT_PIXELS_PER_MM);
  const sizeCompensationPixels = cutSizeCompensationMm * PRINT_PIXELS_PER_MM;
  // Centered resizing adds half of the total width/height increment per side.
  const outlineReservePixels = sizeCompensationPixels / 2;
  const marginPixels = Math.max(bleedPixels, outlineReservePixels);
  return {
    bleedPixels, sizeCompensationPixels, outlineReservePixels,
    faceGap: Math.max(largeStandard ? SPLIT_GAP : FACE_GAP, marginPixels * 2 + 8),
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

// Always pack at print resolution. Rounding a thumbnail before packing shifts
// the outer columns of the wide STD-13cm rows and can change which parts fit.
function createLayoutConfig(bleedMm, cutSizeCompensationMm, cuteMode, modelScale) {
  const compact = modelScale > 1;
  const largeStandard = !cuteMode && compact;
  const spacing = printSpacing(bleedMm, cutSizeCompensationMm, largeStandard);
  return {
    ...spacing, compact, largeStandard,
    pageWidth: PAGE_WIDTH, pageHeight: PAGE_HEIGHT, padding: PADDING, safeWidth: SAFE_WIDTH,
    groupGap: GROUP_GAP, titleHeight: TITLE_HEIGHT,
    compactPadding: COMPACT_PADDING, compactWidth: COMPACT_WIDTH,
    compactGroupInset: spacing.compactInset, compactGroupTitleHeight: COMPACT_GROUP_TITLE_HEIGHT,
    cutTop: Math.ceil((20 + 2.1) * PRINT_PIXELS_PER_MM + spacing.outlineReservePixels),
    cutBottom: Math.floor((297 - 20 - 2.1) * PRINT_PIXELS_PER_MM - spacing.outlineReservePixels),
  };
}

/** Keep all six faces inside the same part border, at their physical scale. */
function prepareCompactPart(group, maxHeight, layoutConfig) {
  const { compactWidth, compactGroupInset, compactGroupTitleHeight, faceGap, rowGap, labelHeight } = layoutConfig;
  const faces = group.rows.flatMap(row => row.faces);
  const byIndex = new Map(faces.map(face => [face.faceIndex, face]));
  let preferredRows = group.index === 0 ? [[2, 3, 4], [5, 0, 1]]
    : group.index === 1 ? [[2, 4], [3, 5], [0, 1]]
      : [[2, 3], [4, 5], [0, 1]];
  if (layoutConfig.largeStandard) {
    // STD-13cm keeps the full 12-row limbs. Stack the end faces in a fifth
    // column so the two arms and the two legs each fit side by side.
    preferredRows = group.index === 0 ? [[2, 3], [4, 5], [0, 1]]
      : group.index === 1 ? [[2, 4, 0], [3, 5, 1]]
        : [[2, 3, 4, 5, [0, 1]]];
  }
  const patterns = [preferredRows, [[2, 3, 4], [5, 0, 1]], [[2, 3, 4, 5, 0, 1]]];
  for (const pattern of patterns) {
    const rows = pattern.map(indices => {
      const columns = indices.map(index => {
        const stack = (Array.isArray(index) ? index : [index]).map(id => byIndex.get(id));
        return {
          stack, width: Math.max(...stack.map(face => face.width)),
          height: stack.reduce((sum, face) => sum + face.height + labelHeight, 0) + rowGap * (stack.length - 1),
        };
      });
      return {
        columns,
        width: columns.reduce((sum, column) => sum + column.width, 0) + faceGap * (columns.length - 1),
        height: Math.max(...columns.map(column => column.height)),
      };
    });
    const width = Math.max(...rows.map(row => row.width)) + compactGroupInset * 2;
    const height = compactGroupTitleHeight + rows.reduce((sum, row) => sum + row.height, 0)
      + rowGap * (rows.length - 1) + compactGroupInset;
    if (width <= compactWidth && height <= maxHeight) return { index: group.index, title: group.title, rows, width, height };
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

// PNG, SVG and the 3D peel animation must use the same column and label offsets.
function* placedFaces(rows, x, y, width, layoutConfig) {
  const { labelHeight, faceGap, rowGap } = layoutConfig;
  for (const row of rows) {
    let columnX = x + Math.floor((width - row.width) / 2);
    const columns = row.columns ?? row.faces.map(face => ({ stack: [face], width: face.width }));
    for (const column of columns) {
      let labelY = y;
      for (const face of column.stack) {
        const faceX = columnX + Math.floor((column.width - face.width) / 2);
        yield { face, faceX, labelY, slotY: labelY + labelHeight };
        labelY += face.height + labelHeight + rowGap;
      }
      columnX += column.width + faceGap;
    }
    y += row.height + rowGap;
  }
}

// Keep the preview lightweight. Scale each absolute slot once, and omit the
// centre row between split halves just as the full-resolution cutter does.
function drawPreviewFace(ctx, slot, core, decor) {
  const combined = createCanvas(decor.width, decor.height);
  const layers = combined.getContext('2d');
  layers.drawImage(core, 0, 0);
  layers.drawImage(decor, 0, 0);
  const width = Math.floor(slot.width * PREVIEW_SCALE);
  const heights = slot.pieces.map(piece => Math.floor(piece.height * PREVIEW_SCALE));
  const image = resizeCanvasNearest(combined, width, slot.split ? heights[0] + heights[1] + 1 : heights[0]);
  combined.width = combined.height = 1;
  try {
    ctx.fillStyle = '#f0f0f0';
    for (const [index, piece] of slot.pieces.entries()) {
      const x = Math.round(piece.x * PREVIEW_SCALE);
      const y = Math.round(piece.y * PREVIEW_SCALE);
      const tile = slot.split ? crop(image, index ? heights[0] + 1 : 0, heights[index]) : image;
      ctx.fillRect(x, y, width, tile.height);
      ctx.drawImage(tile, x, y);
      if (tile !== image) tile.width = tile.height = 1;
    }
  } finally {
    image.width = image.height = 1;
  }
}

function drawPrintFace(ctx, slot, core, decor, vectorPaths, { bleedPixels, sizeCompensationPixels }) {
  const coreImage = scaleImage(core, PRINT_SCALE);
  const decorImage = scaleImage(decor, PRINT_SCALE);
  try {
    const { width, height } = coreImage;
    const expectedHeight = slot.split ? slot.pieces[0].height + slot.pieces[1].height + 1 : slot.height;
    if (width !== slot.width || height !== expectedHeight) throw new Error('贴纸尺寸与 A4 排版不一致');

    // An opaque decor pixel owns its area and must not be cut twice.
    const coreCtx = coreImage.getContext('2d');
    const corePixels = coreCtx.getImageData(0, 0, width, height);
    const decorPixels = decorImage.getContext('2d').getImageData(0, 0, width, height).data;
    for (let i = 3; i < corePixels.data.length; i += 4) {
      if (decorPixels[i] > 128) corePixels.data[i] = 0;
    }
    coreCtx.putImageData(corePixels, 0, 0);

    for (const piece of slot.pieces) {
      const y = piece.kind === 'lower' ? height - piece.height : 0;
      const inner = slot.split ? crop(coreImage, y, piece.height) : coreImage;
      const outer = slot.split ? crop(decorImage, y, piece.height) : decorImage;
      try {
        // The outer layer wins wherever the two print bleeds overlap.
        const offset = [piece.x, piece.y];
        pasteWithDilate(ctx, inner, offset, bleedPixels, [240, 240, 240, 255]);
        pasteWithDilate(ctx, outer, offset, bleedPixels);

        const paths = traceCuteTorsoCutterPaths([core, decor], width, height, { exclusiveCore: true, sizeCompensationPixels })
          ?? traceAssemblyHoleCutterPaths([core, decor], width, height, {
            exclusiveCore: true, scale: PRINT_SCALE, cropRect: [0, y, width, piece.height], sizeCompensationPixels,
          })
          ?? traceCutterPaths([inner, outer], { traceScale: 1, sizeCompensationPixels, ordered: false });
        vectorPaths.push(...translateCutterPaths(paths, piece.x, piece.y));
      } finally {
        if (slot.split) {
          inner.width = inner.height = 1;
          outer.width = outer.height = 1;
        }
      }
    }
  } finally {
    coreImage.width = coreImage.height = 1;
    decorImage.width = decorImage.height = 1;
  }
}

function drawGroup(ctx, group, parts, vectorPaths, layoutConfig, preview) {
  const scale = preview ? PREVIEW_SCALE : 1;
  ctx.save();
  ctx.strokeStyle = '#d4dde6';
  ctx.lineWidth = Math.max(1, Math.round(2 * scale));
  ctx.strokeRect(Math.round(group.x * scale), Math.round(group.y * scale),
    Math.round(group.width * scale), Math.round(group.height * scale));
  ctx.restore();
  text(ctx, group.title, group.titleX * scale, group.titleY * scale, group.titleSize * scale, { align: group.titleAlign });
  for (const slot of group.faces) {
    const key = `${group.partIndex}/${slot.faceIndex}`;
    const decor = parts[`${key}/0`];
    const core = parts[`${key}/core`];
    if (!decor || !core || decor.width !== core.width || decor.height !== core.height) {
      throw new Error(`部件 ${key} 的内外层尺寸不一致，无法合并`);
    }
    text(ctx, slot.label, slot.labelX * scale, slot.labelY * scale, slot.labelSize * scale, { align: 'center' });
    if (preview) drawPreviewFace(ctx, slot, core, decor);
    else drawPrintFace(ctx, slot, core, decor, vectorPaths, layoutConfig);
  }
}

// Character guides are printed only on the full-resolution sheet.
function drawCharacterGuides(ctx, skin, groupsBottom, cuteMode, { rowGap, faceGap }, headOuterScale) {
  const height = Math.min(1000, PAGE_HEIGHT - PADDING - groupsBottom - rowGap - GUIDE_LABEL_HEIGHT);
  if (height < MIN_GUIDE_HEIGHT) throw new Error('A4 下方没有足够空间放置完整角色参考图');
  const width = Math.round(height * 0.56);
  const y = PAGE_HEIGHT - PADDING - height - GUIDE_LABEL_HEIGHT;
  const views = [
    { label: 'Front', direction: [0.35, 0.18, 1], screenLeft: 'RIGHT', screenRight: 'LEFT' },
    { label: 'Back', direction: [-0.35, 0.18, -1], screenLeft: 'LEFT', screenRight: 'RIGHT' },
  ];
  for (const [index, view] of views.entries()) {
    const x = PADDING + index * (width + faceGap);
    const image = renderSkinPreview({
      skin, headOuterScale, outputSize: [width, height], camFront: view.direction,
      coreOpacity: 1, decorOpacity: 1, fitToBounds: true, unlit: true, cuteMode, voxelMode: true,
    });
    ctx.drawImage(image, x, y);
    const sideSize = Math.min(40, Math.floor(width / 7));
    text(ctx, view.screenLeft, x + width / 4, y + height + 10, sideSize, { align: 'center' });
    text(ctx, view.screenRight, x + width * 3 / 4, y + height + 10, sideSize, { align: 'center' });
    text(ctx, view.label, x + width / 2, y + height + 64, 40, { align: 'center' });
  }
  const infoX = PADDING + 2 * (width + faceGap) + GROUP_GAP;
  return { x: infoX, y, width: PAGE_WIDTH - PADDING - infoX, height: height + GUIDE_LABEL_HEIGHT };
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
  const layoutConfig = createLayoutConfig(bleedMm, cutSizeCompensationMm, cuteMode, modelScale);
  return layoutSheet(isSlim, cuteMode, modelScale, assemblySettings, layoutConfig);
}

function layoutSheet(isSlim, cuteMode, modelScale, assemblySettings, layoutConfig) {
  const groupWidth = Math.floor((layoutConfig.safeWidth - layoutConfig.groupGap) / 2);
  const maxWidth = groupWidth - layoutConfig.inset * 2;
  const allowReflow = modelScale > 1 || layoutConfig.bleedPixels > DEFAULT_PRINT_BLEED_MM * PRINT_PIXELS_PER_MM || layoutConfig.sizeCompensationPixels > 0;

  const groups = PARTS.map(part => {
    const split = shouldSplitLimb(part.index, assemblySettings);
    const faceSize = faceIndex => {
      const raw = assemblyFaceSize(part.index, faceIndex, isSlim, cuteMode, modelScale, assemblySettings.headOuterScale);
      const width = Math.max(1, Math.floor(raw.width * PRINT_SCALE));
      const fullHeight = Math.max(1, Math.floor(raw.height * PRINT_SCALE));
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
      if (rowWidth > maxWidth) throw new Error(`${part.title} 超出 A4 布局，已保留原尺寸并停止生成`);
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
  const { compact } = layoutConfig;
  const startY = compact
    ? Math.max(layoutConfig.compactPadding + 80, layoutConfig.cutTop - layoutConfig.compactGroupTitleHeight - layoutConfig.labelHeight)
    : Math.max(layoutConfig.padding + 180, layoutConfig.cutTop - layoutConfig.titleHeight - layoutConfig.labelHeight);
  const maxBottom = Math.min(layoutConfig.cutBottom,
    layoutConfig.pageHeight - layoutConfig.compactPadding - layoutConfig.rowGap - MIN_GUIDE_HEIGHT - GUIDE_LABEL_HEIGHT);
  const compactSheet = compact ? prepareCompactSheet(groups, startY, maxBottom, layoutConfig) : null;
  const groupsBottom = compactSheet?.groupsBottom ?? startY + rowHeights.reduce((sum, height) => sum + height, 0) + layoutConfig.groupGap * 2;

  if (groupsBottom > maxBottom) throw new Error('合并后的部件超出单张 A4，已保留实际尺寸并停止生成');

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
      titleY: y + (isCompactBox ? 10 : 14),
      titleSize: (isCompactBox ? 42 : 58),
      titleAlign: isCompactBox ? 'center' : 'left',
      faces: [],
    };
    for (const { face, faceX, labelY, slotY } of placedFaces(rows, x, y + titleOffset, boxWidth, layoutConfig)) {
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
        labelY,
        labelSize: (isCompactBox ? 34 : 40),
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
    }
    placedGroups.push(groupEntry);
  };

  if (compactSheet) {
    let rowY = startY;
    for (const row of compactSheet.compactRows) {
      let boxX = layoutConfig.compactPadding + Math.floor((layoutConfig.compactWidth - row.width) / 2);
      for (const item of row.items) {
        recordBox(item.index, item.title, item.rows, boxX, rowY, item.width, item.height, true);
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
  const layoutConfig = createLayoutConfig(bleedMm, cutSizeCompensationMm, cuteMode, modelScale);
  const layout = layoutSheet(skin.isSlim, cuteMode, modelScale, assemblySettings, layoutConfig);
  onProgress?.(5, preview ? '正在快速生成预览贴纸...' : '正在准备内外层合并实验模式...');
  resolveVoxelConsistency(skin);
  const rasterScale = preview ? PREVIEW_SCALE : 1;
  const parts = generateParts(skin, alphaThreshold, { cuteMode, modelScale, assemblySettings, outerOnly: true, rasterScale });
  let pageCanvas;
  let complete = false;
  try {
    onProgress?.(15, '正在准备贴纸部件...');
    await yieldToPage(signal);
    pageCanvas = createCanvas(Math.round(PAGE_WIDTH * rasterScale), Math.round(PAGE_HEIGHT * rasterScale));
    const vectorPaths = [];
    const printCtx = pageCanvas.getContext('2d');
    printCtx.fillStyle = '#ffffff';
    printCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

    // Release each enlarged face as soon as its artwork and paths are drawn.
    for (const [index, group] of layout.groups.entries()) {
      onProgress?.(20 + index / layout.groups.length * 65, '正在排版六面贴纸...');
      await yieldToPage(signal);
      drawGroup(printCtx, group, parts, vectorPaths, layoutConfig, preview);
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
    const infoArea = preview
      ? {
        x: Math.round(layout.infoArea.x * rasterScale), y: Math.round(layout.infoArea.y * rasterScale),
        width: Math.round(layout.infoArea.width * rasterScale), height: Math.floor(layout.infoArea.height * rasterScale),
      }
      : drawCharacterGuides(printCtx, skin, layout.groupsBottom, cuteMode, layoutConfig, assemblySettings.headOuterScale);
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
      cutterViewBox: [pageCanvas.width, pageCanvas.height],
      infoArea,
      layoutMode: 'merged',
      cuteMode,
      modelScale,
      bleedMm,
      cutSizeCompensationMm,
      assemblySettings,
      title: `A4 1 · 全部部件（${layoutConfig.largeStandard ? 'std13cm · ' : cuteMode ? 'Cute · ' : ''}实验）`,
      faceCount: layout.faces.length,
      isPreview: !!preview,
    }];
  } finally {
    disposeStickerParts(parts);
    if (!complete && pageCanvas) pageCanvas.width = pageCanvas.height = 1;
  }
}

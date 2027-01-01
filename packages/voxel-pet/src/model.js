import * as THREE from 'three';
import { DOG_CHARACTERS } from './dog-character.js';
import { createVoxelParts } from './voxel.js';
import { EAR_FALLBACKS, PRESETS, getBreedHabits, usesTrim } from './config.js';
import { cloneMarkingMap, createMarkingResolver, nativeMap, sanitizeMarks } from './markings.js';
import {
  TONGUE_CAP_LEN,
  TONGUE_SEG_COUNT,
  TONGUE_SEG_LEN,
  TONGUE_SEG_NAMES,
  TONGUE_THICKNESS,
} from './pose_fit.js';

// Keep atlas dimensions integral. Fine scale on meshes preserves continuous proportions.
// World scale is 3 units = 1 meter (1 unit = 100/3 cm) so large dogs stay near the studio
// baseline while every breed's real-world relative shoulder height matches AKC/FCI standards.
const MODEL_SCALE = 1 / 6;
export const CM_PER_UNIT = 100 / 3;
const HEAD_W = 6;
const HEAD_H = 5;

const BODY = {
  compact: {
    rearW: 6, rearH: 5, rearD: 7,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 3, paw: 2, headD: 5, lift: 1.9, haunchH: 3,
  },
  long: {
    rearW: 6, rearH: 5, rearD: 9,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 3, paw: 2, headD: 5, lift: 2, haunchH: 3,
  },
  balanced: {
    rearW: 6, rearH: 5, rearD: 6,
    maneW: 6, maneH: 5, maneD: 5,
    leg: 5, paw: 2, headD: 5, lift: 2.2, haunchH: 3,
  },
  stocky: {
    rearW: 7, rearH: 6, rearD: 6,
    maneW: 7, maneH: 6, maneD: 5,
    leg: 5, paw: 2, headD: 5, lift: 2, haunchH: 4,
  },
  slim: {
    rearW: 4, rearH: 4, rearD: 7,
    maneW: 4, maneH: 6, maneD: 6,
    leg: 7, paw: 1, headD: 6, lift: 2.5, haunchH: 4,
    tuck: 2,
  },
  'low-slung': {
    rearW: 5, rearH: 4, rearD: 11,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 2, paw: 2, headD: 5, lift: 2.1, haunchH: 2,
  },
  toy: {
    rearW: 4, rearH: 4, rearD: 6,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 4, paw: 1, headD: 4, lift: 2.7, haunchH: 2,
  },
};

const MUZZLE_SPEC = {
  flat: { w: 4, h: 2, d: 1 },
  short: { w: 3, h: 2, d: 2 },
  regular: { w: 3, h: 2, d: 3 },
  long: { w: 3, h: 2, d: 4 },
};

const FACE_RIGHT = 0; // +X (x=0 is +Z front, x=cols-1 is -Z rear)
const FACE_LEFT = 1;  // -X (x=0 is -Z rear, x=cols-1 is +Z front)
const FACE_TOP = 2;   // +Y (y=0 is -Z rear, y=rows-1 is +Z front)
const FACE_BOTTOM = 3;
const FACE_FRONT = 4; // +Z (x=0 is -X, x=cols-1 is +X)
const FACE_BACK = 5;  // -Z

// 6x5 front face masks: c = coat, a = accent, t = third colour
const FACE_MASKS = {
  bicolor: [
    'ccaacc',
    'ccaacc',
    'ccaacc',
    'caaaac',
    'aaaaaa',
  ],
  shiba: [
    'cccccc',
    'caccac',
    'cccccc',
    'caaaac',
    'aaaaaa',
  ],
  husky: [
    'ccaacc',
    'caaaac',
    'ccaacc',
    'aaaaaa',
    'aaaaaa',
  ],
  mask: [
    'cccccc',
    'aaccaa',
    'cccccc',
    'caaaac',
    'caaaac',
  ],
  saddle: [
    'cccccc',
    'aaccaa',
    'cccccc',
    'caaaac',
    'ccaacc',
  ],
  points: ['cccccc', 'caccac', 'cccccc', 'acaaca', 'caaaac'],
  tricolor: ['ccttcc', 'ccttcc', 'ccttcc', 'cttttc', 'tttttt'],
  merle: ['aactca', 'aattcc', 'ccttcc', 'cttttc', 'tttttt'],
  patches: ['aaaccc', 'aacccc', 'aacccc', 'accccc', 'cccccc'],
};

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

// 6-tone hue-shifted pixel-art ramp: [hi2, hi1, base, mid, sh1, sh2]
function palette(hex) {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi).map((c) => Number.parseInt(c, 16));
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  let shifts;
  if (lum < 0.17) {
    shifts = [
      [36, 38, 43],
      [24, 25, 28],
      [12, 13, 15],
      [6, 6, 8],
      [0, 0, 0],
      [-8, -8, -7],
    ];
  } else if (lum > 0.82) {
    shifts = [
      [10, 10, 10],
      [2, 2, 3],
      [-6, -5, -4],
      [-20, -18, -15],
      [-34, -31, -27],
      [-50, -46, -40],
    ];
  } else {
    shifts = [
      [26, 22, 14],
      [13, 11, 6],
      [0, 0, 0],
      [-12, -14, -14],
      [-24, -27, -25],
      [-39, -42, -37],
    ];
  }

  return shifts.map(([dr, dg, db]) => `rgb(${clampByte(r + dr)},${clampByte(g + dg)},${clampByte(b + db)})`);
}

function hash2d(x, y, seed) {
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 17, 668265263) + Math.imul(seed + 11, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) % 100;
}

// Organic Minecraft/Blockbench fur mottling with subtle vertical tuft grouping and baked AO.
function furShade(ramp, x, y, cols, rows, side, seed, ao = 0) {
  const tuft = hash2d(x, Math.floor(y / 2), seed + side * 7);
  const fine = hash2d(x * 3 + side, y * 5 + side, seed * 13 + 3);
  const blend = tuft * 0.62 + fine * 0.38;

  let level = 2;
  if (blend < 15) level = 0;
  else if (blend < 36) level = 1;
  else if (blend < 64) level = 2;
  else if (blend < 86) level = 3;
  else level = 4;

  if (side === FACE_TOP) {
    if (y > 0 && y < rows - 1 && x > 0 && x < cols - 1 && blend < 52) level = Math.max(0, level - 1);
  } else if (side === FACE_BOTTOM) {
    level = Math.min(5, level + 1);
  } else {
    if (y === 0 && blend < 58) level = Math.max(0, level - 1);
    if (y === rows - 1 && rows >= 3 && blend > 48) level = Math.min(5, level + 1);
  }

  const idx = Math.max(0, Math.min(5, level + ao));
  return ramp[idx];
}

function sideFrontDist(side, x, cols) {
  if (side === FACE_RIGHT) return x;
  if (side === FACE_LEFT) return cols - 1 - x;
  return -1;
}

// Natural irregular Dalmatian spot clusters (1x1, 1x2, 2x1) with crisp white separation.
function spotted(x, y, seed) {
  const h = hash2d(x, y, seed * 19 + 5);
  if (h < 17) return true;
  if (hash2d(x - 1, y, seed * 19 + 5) < 9 && hash2d(x, y, seed * 31 + 7) < 52) return true;
  if (hash2d(x, y - 1, seed * 19 + 5) < 9 && hash2d(x, y, seed * 43 + 11) < 46) return true;
  return false;
}

function shoulderVoxels(body, legScale = 100, bodyScale = 100) {
  const spec = BODY[body] ?? BODY.balanced;
  const fat = bodyScale / 100;
  const fatHFactor = 1 + (fat - 1) * 0.48;
  const legHeight = spec.leg * legScale / 100;
  const bellyDroop = fat > 1 ? Math.min(legHeight * 0.38, (fat - 1) * 1.4) : 0;
  const tuck = spec.tuck ?? 0;
  return legHeight + tuck - bellyDroop * (tuck ? 0.5 : 1) + spec.rearH * fatHFactor;
}

export function getBreedUnitScale(dog) {
  const preset = PRESETS[dog?.preset];
  if (!preset?.heightCm) return MODEL_SCALE;
  const baseSh = shoulderVoxels(preset.body, preset.legScale, preset.bodyScale);
  return (preset.heightCm / CM_PER_UNIT) / baseSh;
}

export function shoulderHeightCm(dog) {
  return shoulderVoxels(dog.body,dog.legScale,dog.bodyScale) * getBreedUnitScale(dog) * CM_PER_UNIT;
}

export function buildDog(dog, { paintOn } = {}) {
  const { box: rawBox, fittedBox: rawFittedBox, joint, taperEar } = createVoxelParts(paintOn);
  const model = new THREE.Group();
  model.name = 'VoxelPup';
  const unitScale = getBreedUnitScale(dog);
  model.scale.setScalar(unitScale);

  const spec = BODY[dog.body] ?? BODY.balanced;
  const { maneD, leg, paw, headD, haunchH, tuck = 0 } = spec;
  // Add length between the hips and shoulders. Keep the leg sockets, tail
  // and neck on the ends of the new torso, without stretching the paws.
  const longer = dog.bodyLength === 'long';
  const longToy = longer && dog.body === 'toy';
  const rearD = spec.rearD + (longToy ? 3 : longer ? 2 : 0);
  const hasMane = spec.maneW > 0;
  const totalBodyD = rearD + maneD;

  // Chubbiness (bodyScale 70% - 145%): integer voxel girth + subtle fine interpolation for crisp pixels.
  const fat = (dog.bodyScale ?? 100) / 100;
  const fatHFactor = 1 + (fat - 1) * 0.48;
  const targetRearW = spec.rearW * fat;
  const rearW = Math.max(3, Math.round(targetRearW));
  const rearFineX = targetRearW / rearW;
  const rearH = Math.max(3, Math.round(spec.rearH * fatHFactor));
  const rearFineY = (spec.rearH * fatHFactor) / rearH;

  const targetManeW = hasMane ? spec.maneW * fat : 0;
  const maneW = hasMane ? (spec.maneW === spec.rearW ? rearW : Math.max(3, Math.round(targetManeW))) : 0;
  const maneFineX = hasMane ? targetManeW / maneW : 1;

  const effRearW = rearW * rearFineX;
  const effRearH = rearH * rearFineY;
  const effManeW = hasMane ? maneW * maneFineX : effRearW;

  const coat = palette(dog.coat);
  const cleanMarks = sanitizeMarks(dog.marks);
  const accent = palette(dog.accent);
  const trim = palette(dog.trim ?? '#eef0f2');
  const cloth = palette(dog.accessoryColor);
  const noseColor = dog.nose ?? '#17171b';
  const nose = palette(noseColor);
  const id = dog.preset;
  const character = DOG_CHARACTERS[id] ?? DOG_CHARACTERS.corgi;
  const scleraColor = '#ffffff';

  const legHeight = leg * (dog.legScale ?? 100) / 100;
  // Even a one-voxel shin needs separate coat and sock rows.
  const legRows = Math.max(2, Math.round(legHeight));
  const rear = -Math.floor(totalBodyD / 2);
  const midZ = rear + rearD;
  const front = rear + totalBodyD;

  // Slightly lower belly droop when extra chubby (> 110%) while keeping ground clearance.
  const bellyDroop = fat > 1 ? Math.min(legHeight * 0.38, (fat - 1) * 1.4) : 0;
  const rearBottom = legHeight + tuck - bellyDroop * (tuck ? 0.5 : 1);
  const rearTop = rearBottom + effRearH;
  const maneBottom = hasMane ? (tuck ? legHeight - bellyDroop * 0.6 : rearBottom) : rearBottom;
  const targetManeH = hasMane ? (tuck ? rearTop - maneBottom : effRearH) : 0;
  const maneH = hasMane ? (tuck ? Math.max(4, Math.round(targetManeH)) : rearH) : 0;
  const maneFineY = hasMane ? (tuck ? targetManeH / maneH : rearFineY) : 1;
  const effManeH = hasMane ? maneH * maneFineY : effRearH;
  const maneTop = hasMane ? maneBottom + effManeH : rearTop;
  const shoulderTop = Math.max(rearTop, maneTop);

  // Keep more of the curls, hanging ears and full cheeks on fluffy toy dogs.
  const headScale = !longToy ? 1 : dog.fur === 'curly' ? .94 : dog.fur === 'plush' ? .91 : .84;
  const headRise = dog.headHeight === 'tall' ? (dog.head === 'wide' ? 1.34 : 1.18) : 1;
  const headWidth = (dog.head === 'wide' ? 7.2 : dog.head === 'narrow' ? 4.8 : HEAD_W) * headScale;
  // A neck bridges a fixed seam so changing girth never shifts the head a whole voxel.
  const headBase = Math.max(legHeight + 0.9, shoulderTop - HEAD_H + spec.lift);
  const headTop = headBase + HEAD_H;
  const headRear = front;
  const headFront = headRear + headD;
  const neckWidth = Math.min(headWidth * 0.88, effManeW * 0.92);
  const neckFront = front + 1.75;

  const hound = dog.faceStyle === 'hound';
  const bulldog = dog.faceStyle === 'bulldog';
  const chihuahua = dog.faceStyle === 'chihuahua';
  const butterfly = dog.earStyle === 'butterfly';
  const ears = Object.hasOwn(EAR_FALLBACKS, dog.earStyle) ? EAR_FALLBACKS[dog.earStyle] : dog.ears;
  // Older butterfly saves used the underlying ears for fur details.
  const furEars = butterfly ? dog.ears : ears;
  const muzzleSpec = MUZZLE_SPEC[dog.muzzle] ?? MUZZLE_SPEC.regular;
  // Shorten the chihuahua's snout while retaining all four native paint
  // grids. The jaw, tongue and touch target share one physical reach.
  const reach = chihuahua ? Math.max(1, muzzleSpec.d * .55) : muzzleSpec.d;
  const snoutDepth = reach / muzzleSpec.d;
  const snoutWidth = chihuahua ? 2.45 / muzzleSpec.w : hound ? 1.1 : 1;
  const insetNose = hound || bulldog || chihuahua;
  const noseWidth = chihuahua ? .91 : muzzleSpec.w === 4 ? 2 : hound ? 1.5 : 1;
  const noseHeight = insetNose ? 1 : 1.08;
  const noseOffset = insetNose ? .04 : .14;
  const pattern = dog.pattern;
  const paleBib = chihuahua && pattern === 'bicolor';
  const pink = palette(paleBib && dog.earStyle === 'pointed' ? '#b5837b' : '#dd9e96');
  // Shade at the inner ends of the eyebrows without raising a ridge.
  const faceShadow = (x, y) => {
    if (bulldog && y === 1 && (x === 1 || x === 4)) return 2;
    return y === 4 ? 1 : 0;
  };
  const threeTone = usesTrim(pattern);
  const muzzleFur = hound && pattern === 'saddle' ? coat
    : threeTone ? trim : ['mask', 'saddle', 'bicolor', 'shiba', 'husky', 'points'].includes(pattern) ? accent : coat;

  const feathered = dog.fur === 'feathered';
  const plush = dog.fur === 'plush';
  const curly = dog.fur === 'curly';
  const dropEars = ears === 'floppy' || ears === 'long-floppy';
  const ruff = feathered || plush;
  const neckY = maneBottom - legHeight + 0.16;
  const neckH = headBase - legHeight + 2.5 - neckY;
  const ruffScale = THREE.MathUtils.clamp(effManeW / 6.5, 0.62, 1.0);
  const plushVolume = (id === 'pomeranian' ? 2.02 : 1.45) * ruffScale;
  const plushBottom = Math.max(0.32, maneBottom - plushVolume * 0.36);
  const featheredBottom = Math.max(0.32, maneBottom);
  const bibBottom = plush ? plushBottom - legHeight : feathered ? featheredBottom - legHeight : neckY;

  const resolveMark = (dog.marks || dog.markingMap)
    ? createMarkingResolver(dog, { chestWidth: neckWidth, throat: headBase - legHeight, bibBottom })
    : null;

  let box = rawBox;
  let fittedBox = rawFittedBox;
  let wrapPaint = (name, effW, effH, effD, posY, basePaint) => basePaint;
  if (resolveMark) {
    const paletteCache = new Map();
    const getMarkPalette = (hex) => {
      let ramp = paletteCache.get(hex);
      if (!ramp) {
        ramp = palette(hex);
        paletteCache.set(hex, ramp);
      }
      return ramp;
    };
    const markSeed = (name) => {
      if (name === 'Head') return 44;
      if (name === 'Rear torso' || name === 'Torso') return 18;
      if (name === 'Shoulders') return 24;
      if (name === 'Chest') return 27;
      if (name === 'Neck ruff') return 25;
      if (name === 'Breast feathering') return 26;
      if (name === 'Ruff mantle') return 29;
      if (name === 'Front leg R') return 30;
      if (name === 'Front leg L') return 32;
      if (name === 'Back leg R') return 38;
      if (name === 'Back leg L') return 40;
      if (name === 'Cheek ruff R') return 45;
      if (name === 'Cheek ruff L') return 47;
      if (name.startsWith('Bushy brow ') || name.startsWith('Beard ')) return 53;
      if (name.startsWith('Cuff ')) return name.endsWith('R') ? 51 : 53;
      if (name.endsWith(' R')) return 67;
      if (name.endsWith(' L')) return 69;
      return 17;
    };
    const shadeOverride = (name, hex, side, x, y, cols, rows) => {
      if (name === 'Collar tag') return hex;
      const ramp = getMarkPalette(hex);
      if (name === 'Head') {
        const seed = side === FACE_FRONT ? 41 : 44;
        const ao = side === FACE_FRONT ? faceShadow(x, y) : 0;
        return furShade(ramp, x, y, cols, rows, side, seed, ao);
      }
      if (name.startsWith('Eyelid mesh ')) {
        const eyeStartCol = name.endsWith(' R') ? 0 : 4;
        const col = Math.min(5, eyeStartCol + Math.min(1, x));
        return furShade(ramp, col, 1, HEAD_W, HEAD_H, FACE_FRONT, 41, 0);
      }
      if (name === 'Upper muzzle' || name === 'Upper lip' || name === 'Lower jaw') {
        const isCenter = muzzleSpec.w === 4 ? (x === 1 || x === 2) : x === 1;
        const fDist = sideFrontDist(side, x, cols);
        let ao = 0;
        if (side === FACE_BOTTOM) ao = 1;
        else if (fDist === cols - 1 && cols >= 2) ao = 1;
        else if (name !== 'Upper muzzle' && side === FACE_FRONT && isCenter) ao = insetNose ? 3 : 1;
        return furShade(ramp, x, y, cols, rows, side, 17, ao);
      }
      const vertical = side !== FACE_TOP && side !== FACE_BOTTOM;
      const ao = ((name.includes('leg') || name === 'Chest' || name === 'Breast feathering') && vertical && y === 0) ? 1 : 0;
      return furShade(ramp, x, y, cols, rows, side, markSeed(name), ao);
    };
    wrapPaint = (name, effW, effH, effD, posY, basePaint) => {
      const meshInfo = { name, effW, effH, effD, posY };
      return (side, x, y, cols, rows) => {
        const override = resolveMark(meshInfo, side, x, y, cols, rows);
        if (override) return shadeOverride(name, override, side, x, y, cols, rows);
        return basePaint(side, x, y, cols, rows);
      };
    };
    box = (name, size, origin, paint, parent, scale) => {
      const effW = size[0] * (scale ? scale[0] : 1);
      const effH = size[1] * (scale ? scale[1] : 1);
      const effD = size[2] * (scale ? scale[2] : 1);
      const posY = origin[1] + effH / 2;
      return rawBox(name, size, origin, wrapPaint(name, effW, effH, effD, posY, paint), parent, scale);
    };
    fittedBox = (name, dimensions, origin, paint, parent) => {
      const posY = origin[1] + dimensions[1] / 2;
      return rawFittedBox(name, dimensions, origin, wrapPaint(name, dimensions[0], dimensions[1], dimensions[2], posY, paint), parent);
    };
  }

  function fur(part, seed, bodySide = 0) {
    const hindLeg = part === 'hind-leg';
    if (hindLeg) part = 'leg';
    return (side, x, y, cols, rows) => {
      const vertical = side !== FACE_TOP && side !== FACE_BOTTOM;
      const fDist = sideFrontDist(side, x, cols);
      let ramp = coat;
      let ao = 0;

      if (part === 'leg' && vertical && y === 0) ao = 1;
      if (part === 'chest' && vertical && y === 0) ao = 1;

      if (threeTone) {
        // A continuous blaze, bib and socks with either a saddle or broken merle patches.
        if (part === 'chest' || part === 'tail-tip') ramp = trim;
        else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y >= Math.floor(rows * 0.4))) ramp = trim;
        } else if (part === 'head') {
          if ((side === FACE_TOP && x >= 2 && x <= 3 && y >= rows - 2) ||
              side === FACE_BOTTOM || (fDist >= 0 && y >= rows - 2 && fDist <= 1)) ramp = trim;
        } else if (part === 'rear' || part === 'mane') {
          if (side === FACE_BOTTOM || (vertical && y >= rows - 1) ||
              (part === 'mane' && side === FACE_FRONT && y >= 1)) ramp = trim;
          else if (pattern === 'tricolor') {
            const rearPanel = part === 'rear';
            const along = side === FACE_TOP ? y : cols-fDist-1;
            const inset = Math.abs(x+.5-cols/2);
            const narrow = rearPanel ? Math.max(0,2-along) : Math.max(0,along-1);
            const top = side === FACE_TOP && inset <= cols*.5-narrow*.82 && narrow < 3;
            const flank = fDist >= 0 && y < Math.round(rows*.58)-narrow;
            if (top || flank || (rearPanel && side === FACE_BACK && y < 2 && inset < cols*.34)) ramp = accent;
          }
        }
        if (ramp === coat && pattern === 'merle') {
          const patch = hash2d(Math.floor(x / 2), Math.floor(y / 2), seed + side);
          if (patch < 28 || hash2d(x, y, seed + side) < 11) ramp = accent;
        }
      } else if (pattern === 'points') {
        if (part === 'leg' && (side === FACE_BOTTOM || (vertical && y >= Math.floor(rows * 0.5)))) ramp = accent;
        if (part === 'head' && fDist >= 0 && fDist < 2 && y === 3) ramp = accent;
        if (part === 'chest' && y >= (id === 'rottweiler' ? rows-2 : 1) &&
            (x < cols / 3 || x >= cols * 2 / 3)) ramp = accent;
        if (part === 'mane' && side === FACE_FRONT && y >= rows - 2 && Math.abs(x + 0.5 - cols / 2) > 0.8) ramp = accent;
      } else if (pattern === 'patches') {
        if (part === 'ear' && bodySide < 0) ramp = accent;
        if (part === 'head' && ((side === FACE_LEFT && fDist <= 2 && y < 4) ||
            (side === FACE_TOP && x < 3 && y >= rows - 3))) ramp = accent;
        if (part === 'rear' || part === 'mane') {
          const z = side === FACE_TOP ? y : cols - 1 - fDist;
          const patchZ = part === 'rear' ? 1 : rows - 2;
          const patchSide = part === 'rear' ? FACE_LEFT : FACE_RIGHT;
          if ((side === FACE_TOP && Math.abs(z - patchZ) <= 2 && (patchSide === FACE_LEFT ? x < cols * 0.65 : x >= cols * 0.55)) ||
              (side === patchSide && Math.abs(z - (part === 'rear' ? 1 : cols - 2)) + y * 0.7 < 3) ||
              (part === 'rear' && side === FACE_BACK && x >= cols / 2 && y < 3)) ramp = accent;
        }
      } else if (pattern === 'brindle') {
        const stripe = fDist >= 0 ? fDist + Math.floor(y / 2) : (side === FACE_TOP ? rows - 1 - y : x);
        if (part !== 'chest' && side !== FACE_BOTTOM && stripe % 3 === 1 && hash2d(x, y, seed) > 19) ramp = accent;
      } else if (pattern === 'spots') {
        if (part === 'ear') {
          ramp = accent;
        } else if (part === 'leg') {
          if (vertical && spotted(x, y, seed + side * 3)) ramp = accent;
        } else if ((part === 'rear' || part === 'mane') && fDist >= 0) {
          // Sparse offset islands on either flank. Keep two full-height breaks
          // in the coat so markings stay separate at 96px desktop sizes.
          const z = (part === 'rear' ? 0 : rearD) + cols-1-fDist;
          const row = Math.floor((y+.5)*5/rows);
          const left = side === FACE_LEFT;
          const islands = left ? ['...#....#..','.##..#.....','.....#..##.','..#....#...','....#.....#']
            : ['...#..#....','.#....##.#.','.#..#......','....#...#..','..#...#....'];
          if (islands[row][z%11] === '#') ramp = accent;
        } else if (part !== 'chest' && spotted(x, y, seed + side * 5)) {
          ramp = accent;
        }
      } else if (pattern === 'saddle') {
        if (part === 'rear') {
          const jagged = hash2d(x, 0, seed + side) % 2;
          const saddleFlank = vertical && side !== FACE_FRONT && y < Math.ceil(rows * 0.52) + jagged;
          if (side === FACE_TOP || saddleFlank) ramp = accent;
        } else if (part === 'mane') {
          if (side === FACE_TOP && y < Math.ceil(rows * 0.45)) ramp = accent;
          else if (fDist >= Math.floor(cols * 0.55) && y < Math.ceil(rows * 0.48)) ramp = accent;
        } else if (part === 'ear') {
          if (side === FACE_BACK || y === 0) ramp = accent;
        } else if (part === 'tail') {
          if (side === FACE_FRONT || (vertical && y >= rows - 2)) ramp = accent;
        }
      } else if (pattern === 'mask') {
        if (part === 'ear') {
          if (y >= rows - 2 || side === FACE_FRONT || side === FACE_TOP) ramp = accent;
        }
      } else if (pattern === 'husky') {
        if (part === 'chest' || part === 'leg' || part === 'tail-tip' || part === 'tail-inner') {
          ramp = accent;
        } else if (part === 'mane') {
          const jag = (x + side) % 2;
          if (side === FACE_FRONT) {
            if (y >= 1) ramp = accent;
          } else if (side === FACE_BOTTOM) {
            ramp = accent;
          } else if (fDist >= 0) {
            const whiteRise = fDist <= 1 ? rows - 3 : rows - 2 + jag;
            if (y >= whiteRise) ramp = accent;
          }
        } else if (part === 'rear') {
          const jag = (x + 1) % 2;
          if (side === FACE_BOTTOM || (vertical && side !== FACE_BACK && y >= rows - 1 - jag)) ramp = accent;
        } else if (part === 'haunch') {
          if (vertical && y >= rows - 1) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_TOP && (x === 2 || x === 3) && y >= rows - 2) ramp = accent;
          else if (side === FACE_BOTTOM) ramp = accent;
          else if (fDist >= 0 && ((fDist <= 1 && y >= 2) || (fDist <= 2 && y >= 3) || y >= rows - 1)) ramp = accent;
        } else if (part === 'tail') {
          if (side === FACE_BACK || (fDist === cols - 1 && vertical)) ramp = accent;
        }
      } else if (pattern === 'shiba') {
        if (part === 'chest') {
          ramp = accent;
        } else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y >= Math.max(1, rows - 2))) ramp = accent;
        } else if (part === 'mane' || part === 'rear') {
          const jag = hash2d(x, 3, seed + side) % 2;
          if (side === FACE_BOTTOM || (side === FACE_FRONT && y >= 1)) ramp = accent;
          else if (fDist >= 0 && y >= rows - 1 - jag) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_BOTTOM) ramp = accent;
          else if (fDist >= 0 && ((fDist <= 1 && y >= 2) || y >= rows - 2)) ramp = accent;
        } else if (part === 'tail-inner' || part === 'tail-tip') {
          ramp = accent;
        } else if (part === 'tail') {
          if (side === FACE_TOP || side === FACE_FRONT) ramp = accent;
          else if (fDist === 0 && vertical) ramp = accent;
        }
      } else if (paleBib) {
        // A pale muzzle and bib do not imply a forehead stripe, high socks
        // or patches along the flanks. Local paint overrides this default.
        const toes = hindLeg && (side === FACE_BOTTOM || (y === rows - 1 && (side === FACE_FRONT || fDist === 0)));
        if (toes || part === 'chest' || (part === 'rear' && (side === FACE_BOTTOM || side === FACE_FRONT)) ||
            (part === 'head' && side === FACE_BOTTOM)) ramp = accent;
      } else if (pattern === 'bicolor') {
        if (part === 'chest') {
          ramp = accent;
        } else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y >= Math.ceil(rows * 0.45))) ramp = accent;
        } else if (part === 'mane' || part === 'rear') {
          const jag = hash2d(x, 5, seed + side) % 2;
          if (side === FACE_BOTTOM || (side === FACE_FRONT && y >= 1)) ramp = accent;
          else if (fDist >= 0 && y >= rows - 1 - jag) ramp = accent;
        } else if (part === 'haunch') {
          if (side === FACE_BOTTOM || (vertical && y >= rows - 1 && x % 2 === 0)) ramp = accent;
        } else if (part === 'head') {
          const blaze = side === FACE_TOP && (x === 2 || x === 3) && y >= rows - 3;
          if (blaze || side === FACE_BOTTOM) ramp = accent;
          else if (fDist >= 0 && ((fDist <= 1 && y >= 3) || y >= rows - 1)) ramp = accent;
        } else if (part === 'tail-tip' || part === 'tail-inner') {
          ramp = accent;
        } else if (part === 'tail' && dog.tail === 'stub') {
          if (side === FACE_TOP || (vertical && y < Math.min(2, rows - 1))) ramp = accent;
        }
      }

      if (part === 'leg' && vertical && y === rows-1) {
        if (id === 'dachshund') return ramp[0];
        if (id === 'rottweiler') return ramp[1];
        if (id === 'sighthound') return coat[1];
        if (id === 'poodle' || id === 'bichon') return coat[3];
      }
      if (part === 'rear' && id === 'dachshund' && y === rows-1 && vertical) return coat[1];
      if (id === 'samoyed' && (part === 'mane' || part === 'chest')) {
        if (seed === 29) return coat[3];
        if (seed === 25 && (side === FACE_FRONT || y === rows-1)) return coat[4];
      }
      if (id === 'rottweiler' && part === 'chest' && ramp === coat) return coat[4];
      return furShade(ramp, x, y, cols, rows, side, seed, ao);
    };
  }

  const headFur = fur('head', 44);
  function paintHead(side, x, y, cols, rows) {
    if (side !== FACE_FRONT) return headFur(side, x, y, cols, rows);

    // Leave a fur-colored gap between the mask and the hanging ear.
    if (dog.earStyle === 'button' && pattern === 'mask' && y === 1 && (x === 0 || x === 5)) return coat[2];
    if (y === 2 && (x === 0 || x === 5)) return chihuahua ? coat[2] : scleraColor;
    if (y === 2 && (x === 1 || x === 4)) {
      return x === 4 && dog.eyeMode === 'split' ? dog.leftEye ?? dog.eyes : dog.eyes;
    }

    // The regular saddle and patch masks put extra markings directly
    // under the eyes. Keep this row continuous with the stylized muzzle.
    const plainCheek = y >= 3 && ((hound && pattern === 'saddle') || (bulldog && pattern === 'patches'));
    const mask = plainCheek ? null : FACE_MASKS[pattern];
    let ramp = coat;
    if (pattern === 'brindle') return headFur(side, x, y, cols, rows);
    if (paleBib) {
      if ((y === 1 || y === 3) && (x === 1 || x === 4)) return coat[0];
      if (y === 4 && x >= 1 && x <= 4) ramp = accent;
    } else if (mask) {
      if (mask[y][x] === 'a') ramp = accent;
      if (mask[y][x] === 't') ramp = trim;
    } else if (pattern === 'spots') {
      const eyeBridge = (y === 1 || y === 2) && (x === 2 || x === 3);
      if (!eyeBridge && ((y === 1 && (x === 0 || x === 1 || x === 4 || x === 5)) || (y === 0 && x === 1) || (y === 3 && x === 0))) {
        ramp = accent;
      }
    }

    const ao = faceShadow(x, y);
    return furShade(ramp, x, y, cols, rows, side, 41, ao);
  }

  function paintMuzzle(side, x, y, cols, rows) {
    const darkSnout = pattern === 'mask' || pattern === 'saddle';
    const ramp = muzzleFur;

    const isCenter = muzzleSpec.w === 4 ? (x === 1 || x === 2) : x === 1;
    if (side === FACE_FRONT && y === 0 && isCenter) return noseColor;
    if (side === FACE_TOP && y === rows - 1 && isCenter) return nose[1];

    if ((pattern === 'shiba' || pattern === 'points') && side === FACE_TOP && y < rows - 1) {
      return furShade(coat, x, y, cols, rows, side, 19, 0);
    }

    const fDist = sideFrontDist(side, x, cols);
    let ao = 0;
    if (side === FACE_BOTTOM) ao = 1;
    else if (fDist === cols - 1 && cols >= 2) ao = 1;
    else if (side === FACE_FRONT && y === 1 && isCenter) ao = insetNose ? 3 : darkSnout ? 0 : 1;

    return furShade(ramp, x, y, cols, rows, side, 17, ao);
  }

  // Root skeletal body rig pivoted at torso base [0, legHeight, 0]
  const bodyRig = joint('BodyRig', [0, legHeight, 0], model);

  // 1. Torso & Shoulders/Mane (children of BodyRig)
  if (hasMane) {
    box('Rear torso', [rearW, rearH, rearD], [0, rearBottom - legHeight, rear], fur('rear', 18), bodyRig, [rearFineX, rearFineY, 1]);
    box('Shoulders', [maneW, maneH, maneD], [0, maneBottom - legHeight, midZ], fur('mane', 24), bodyRig, [maneFineX, maneFineY, 1]);
  } else {
    box('Torso', [rearW, rearH, rearD], [0, rearBottom - legHeight, rear], fur('rear', 18), bodyRig, [rearFineX, rearFineY, 1]);
  }
  fittedBox('Chest', [neckWidth, neckH, 2.25], [0, neckY, neckFront - 2.25], fur('chest', 27), bodyRig);

  if (plush) {
    const volume = plushVolume;
    const ruffDepth = 2.65 * ruffScale;
    const topLift = 0.52 * ruffScale;
    const bottom = plushBottom;
    fittedBox('Neck ruff', [effManeW + volume, maneTop - bottom + topLift, ruffDepth],
      [0, bottom - legHeight, front - ruffDepth + 0.07], fur('mane', 25), bodyRig);
    fittedBox('Breast feathering', [neckWidth + 0.24, neckH * 0.62, 1.48 * ruffScale],
      [0, bottom - legHeight, front + 0.04], fur('chest', 26), bodyRig);
    // A second, narrower tier blends the plush ruff smoothly into the back.
    const y = maneBottom - legHeight + 0.28;
    fittedBox('Ruff mantle', [effManeW + volume * 0.52, effManeH + 0.16, 1.35 * ruffScale],
      [0, y, front - ruffDepth - 1.15 * ruffScale], fur('mane', 29), bodyRig);
  } else if (feathered) {
    // Keep chest feathering tucked inside the torso width instead of expanding an outer ruff ring.
    const bottom = featheredBottom;
    fittedBox('Breast feathering', [Math.min(neckWidth + 0.2, effManeW - 0.1), neckH * 0.62, 1.45],
      [0, bottom - legHeight, front + 0.02], fur('chest', 26), bodyRig);
  }

  // 2. Four Articulated Legs (hip pivots at top of each leg, hanging down from 0 to -legHeight)
  const pawPositions = [];
  const frontLegZ = front - 1.5;
  const backLegZ = rear + 1.5;

  // Keep super-chubby loaves cute with slightly tucked stance rather than overly splayed legs.
  const stanceW = Math.min(effRearW, spec.rearW + (effRearW - spec.rearW) * 0.72);
  const frontStanceW = hasMane ? Math.min(effManeW, spec.maneW + (effManeW - spec.maneW) * 0.72) : stanceW;
  const pawX = (width) => Math.max(paw * 0.55, (width - paw) / 2 - 0.12);
  const legScale = [1, (legHeight + 0.26) / legRows, 1];

  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    const fx = side * pawX(frontStanceW);
    const bx = side * pawX(stanceW);

    const legF = joint(`LegF${suffix}`, [fx, 0, frontLegZ], bodyRig);
    box(`Front leg ${suffix}`, [paw, legRows, 2], [0, -legHeight, -1], fur('leg', 31 + side), legF, legScale);

    const legB = joint(`LegB${suffix}`, [bx, 0, backLegZ], bodyRig);
    const hock = joint(`HockB${suffix}`,[0,0,0],legB);
    box(`Back leg ${suffix}`,[paw,legRows,2],[0,-legHeight,-1],fur('hind-leg',39+side),hock,legScale);
    // In a standing pose the folded upper segment nests inside the leg.
    // A seated scratch opens the knee without stretching the paw to the ear.
    const thigh = joint(`ThighB${suffix}`,[0,0,0],legB);
    fittedBox(`Upper thigh ${suffix}`,[paw*.96,1,1.67],[0,-.91,-.835],fur('haunch',55+side),thigh);

    pawPositions.push([fx, frontLegZ], [bx, backLegZ]);

    // The thigh overlaps both the shin and raised belly, including on the slim rig.
    const hipOuter = effRearW / 2 + (ruff ? 0.76 : 0.48);
    const hipInner = Math.max(0.15, Math.abs(bx) - paw * 0.39);
    const hipY = -Math.min(legHeight * 0.44, ruff ? 1.45 : 1);
    fittedBox(`Haunch ${suffix}`, [hipOuter - hipInner, haunchH + (ruff ? 0.5 : 0), 2.85],
      [side * (hipOuter + hipInner) / 2 - bx, hipY, -1.38], fur('haunch', 47 + side), legB);
    if (tuck) {
      // Stay connected to the raised loin as the hind leg swings into sit or sleep.
      fittedBox(`Hip ${suffix}`, [1.3, tuck + 0.8, 2.3],
        [bx, -0.35, backLegZ - 1.1], fur('haunch', 47 + side), bodyRig);
    }
    if (curly) {
      for (const [limb, limbX] of [[legF, Math.abs(fx)], [hock, Math.abs(bx)]]) {
        // Puff poodle/bichon ankle bracelets outward & front-to-back while keeping a clean inner gap.
        const innerMax = Math.max(0.1, limbX - paw / 2 - 0.14);
        const outerOverhang = id === 'bichon' ? .42 : .34;
        const innerOverhang = Math.min(0.24, innerMax);
        const cuffW = paw + innerOverhang + outerOverhang;
        const cuffOffsetX = side * (outerOverhang - innerOverhang) / 2;
        const cuffH = Math.min(id === 'poodle' ? 1.31 : 1.45,legHeight*.32);
        fittedBox(`Cuff ${limb === hock ? legB.name : limb.name}`, [cuffW,cuffH,2.54],
          [cuffOffsetX,-legHeight+Math.min(.85,legHeight*.21),-1.27], fur('leg', 52 + side), limb);
      }
    } else if (feathered) {
      const fringe = Math.min(2.3, legHeight * 0.56);
      fittedBox(`Foreleg feathering ${suffix}`, [paw * 0.88, fringe, 0.98],
        [0, -fringe + 0.08, -1.86], fur('leg', 52 + side), legF);
    }
  }

  // 3. Articulated Head Rig (neck hinge pivot inside BodyRig)
  const headPivotY = headBase - legHeight + HEAD_H * 0.42;
  const headPivotZ = headRear + 1.2;
  // Resize the entire head around the neck seam. Local texel positions,
  // eyelids and animated joints continue to share the same coordinate system.
  const scaleY = headScale * headRise;
  const headRig = joint('HeadRig', [0, headPivotY + (scaleY - 1) * HEAD_H * .42,
    headPivotZ + (headScale - 1) * 1.2], bodyRig);
  headRig.scale.x = headWidth / HEAD_W;
  headRig.scale.y = scaleY;
  headRig.scale.z = headScale;
  const headRelBottom = headBase - legHeight - headPivotY;
  const headRelRear = headRear - headPivotZ;
  const headRelFront = headFront - headPivotZ;
  const headRelTop = headTop - legHeight - headPivotY;

  box('Head', [HEAD_W, HEAD_H, headD], [0, headRelBottom, headRelRear], paintHead, headRig);
  // Leave the taller poodle cut for drop ears. On top-mounted ears the
  // lowest tier supports the hinges and the upper curls fit between them.
  const headInvX = HEAD_W / headWidth;
  const earLift = curly && !dropEars ? .56 : 0;
  let crownHeight = .15;
  if (curly) {
    const tall = dropEars && dog.head === 'narrow';
    const crownW = tall ? 6.68 : dropEars ? 6.83 : 6.58;
    const crownH = tall ? 1.19 : .98;
    const crownD = headD + (tall ? .32 : .16);
    const knotW = tall ? 5.13 : dropEars ? 5.39 : furEars === 'folded' ? 4 : 3.56;
    const knotH = tall ? .87 : dropEars ? .73 : .63;
    const knotY = tall ? .58 : .412;
    const tuftY = knotY + knotH - (tall ? .11 : .082);
    const tuftH = tall ? .79 : .46;
    const tuftW = tall ? 3.50 : dropEars ? 3.77 : knotW - 1.16;
    fittedBox('Curly crown', [crownW, crownH, crownD],
      [0, headRelTop - (tall ? .52 : .48), headRelRear - (crownD - headD) / 2], headFur, headRig);
    fittedBox('Topknot', [knotW, knotH, headD - (dropEars ? .32 : .94)],
      [0, headRelTop + knotY, headRelRear + .14], fur('head',45), headRig);
    fittedBox('Crown tuft', [tuftW, tuftH, headD - (dropEars ? .95 : 1.66)],
      [tall ? .15 : 0, headRelTop + tuftY, headRelRear + .56], fur('head',42), headRig);
    crownHeight = tuftY + tuftH;
  }
  const furnishings = (side, x, y, cols, rows) => furShade(muzzleFur, x, y, cols, rows, side, 53);
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    if (plush || curly) {
      const pom = id === 'pomeranian';
      const cheekW = pom ? 1.42 : curly ? .99 : 1.06;
      const cheekH = pom ? 2.18 : curly ? 2.25 : 2.38;
      const cheekD = curly ? 2.39 : 2.28;
      const cheekX = (pom ? 3.12 : curly ? 2.97 : 3.04) - (dropEars ? (pom ? .32 : .14) : 0);
      const cheekFur = fur('head',46+side);
      const cheek = (face,x,y,w,h) => {
        if (id === 'samoyed') return coat[face === FACE_FRONT ? 0 : 1];
        if (pom && face === FACE_FRONT) return y === 0 ? coat[1] : muzzleFur[1];
        return cheekFur(face,x,y,w,h);
      };
      fittedBox(`Cheek ruff ${suffix}`,[cheekW,cheekH,cheekD],
        [side*cheekX,headRelBottom+.22,headRelFront-cheekD-.1],cheek,headRig);
      fittedBox(`Cheek ruff tip ${suffix}`,[cheekW+.13,.81,1.62],
        [side*(cheekX-.45),headRelBottom-.30,headRelFront-1.87],cheek,headRig);
    }
    if (dog.fur === 'wire') {
      const brow = fittedBox(`Bushy brow ${suffix}`,[1.96,.58,.71],
        [side*1.92,headRelBottom+3.36,headRelFront-.23],furnishings,headRig);
      brow.rotation.z = side*.113;
      // Leave a window under the whiskers for the pendant or bib. Short
      // legs provide less space to lower the collar towards the chest.
      const beardDrop = dog.accessory === 'none' ? 1.16 : THREE.MathUtils.clamp((headBase - 2.8) * .28, -.22, .34);
      const beardX = side * (muzzleSpec.w / 2 + .42);
      fittedBox(`Beard ${suffix}`, [1.16, 1.68 + beardDrop, reach + .1],
        [beardX, headRelBottom - beardDrop, headRelFront - .26], furnishings, headRig);
      if (dog.accessory !== 'none' && muzzleSpec.d > 1) {
        const depth = Math.min(1.54, reach * .46);
        const tip = headWidth > HEAD_W ? .2 : .42;
        fittedBox(`Beard tip ${suffix}`, [1.12, tip + .12, depth],
          [beardX, headRelBottom - beardDrop - tip, headRelFront + reach - .22 - depth], furnishings, headRig);
      }
    }
  }

  // 3b. Crisp 3D Voxel Eyelids (pivoted at top edge of each 2x1 eye for natural blinking & sleeping)
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    const eyeStartCol = side < 0 ? 0 : 4;
    // The expression overlay covers one eye row. Enlarge the iris within
    // that row so expressions and closed lids both hide it completely.
    const eyeX = chihuahua ? 1.7 : 1.5;
    const irisDepth = chihuahua ? .009 : 0;
    if (chihuahua) {
      const iris = side > 0 && dog.eyeMode === 'split' ? dog.leftEye ?? dog.eyes : dog.eyes;
      fittedBox(`Iris ${suffix}`, [1.36, 1, irisDepth],
        [side * eyeX, headRelBottom + 2, headRelFront], () => iris, headRig).castShadow = false;
    }
    const glint = fittedBox(`Eye glint ${suffix}`, [0.25, 0.25, 0.012],
      [side * eyeX - 0.18, headRelBottom + 2.6, headRelFront + irisDepth], () => '#f1f7ff', headRig);
    glint.castShadow = false;
    const lidRig = joint(`Eyelid${suffix}`, [side * 2, headRelBottom + 3.01, headRelFront + irisDepth + .015], headRig);
    const paintLid = (f, x, y, cols, rows) => {
      const col = Math.min(5, eyeStartCol + Math.min(1, x));
      const base = paintHead(FACE_FRONT, col, 1, HEAD_W, HEAD_H);
      // Subtle dark lash crease along bottom edge when closed
      if (f === FACE_BOTTOM) return '#1d1a1e';
      return base;
    };
    const lidMesh = box(`Eyelid mesh ${suffix}`, [2, 1, 1], [0, -1.02, 0], paintLid, lidRig, [1.015, 1.02, 0.08]);
    lidMesh.castShadow = false;
    lidRig.scale.set(0.0001, 0.0001, 0.0001);
  }

  // 3c. Split Articulated Muzzle (Overhanging Upper Snout/Flews + High-TMJ Tucked Lower Jaw + Smooth 3-Segment Tongue)
  // Upper snout occupies top 63% (1.26 vox: 1.0 nose row + 0.26 upper-lip overhang); lower jaw is a dainty 37% (0.74 vox).
  // Pivoting JawRig high at the anatomical TMJ condyle (headRelBottom + 1.55) makes the lower jaw naturally arc
  // BOTH downward and slightly backward underneath the nose when opening — completely eliminating any "地包天" underbite!
  const paintUpperMuzzle = (side, x, y, cols, rows) => {
    if (side === FACE_BOTTOM) return '#3f161d';
    if (side === FACE_TOP) return paintMuzzle(side, x, y, cols, rows);
    return paintMuzzle(side, x, 0, cols, 2);
  };
  const paintUpperLip = (side, x, y, cols, rows) => {
    if (side === FACE_BOTTOM) {
      return (y === rows - 1 || x === 0 || x === cols - 1) ? '#5c232c' : '#3d151c';
    }
    if (side === FACE_TOP) return '#3d151c';
    return paintMuzzle(side, x, 1, cols, 2);
  };
  const paintLowerJaw = (side, x, y, cols, rows) => {
    if (side === FACE_TOP) {
      // Keep the very front lip pixel matching natural snout fur/lip shade so no bright pink shelf juts forward!
      if (y === rows - 1) return paintMuzzle(FACE_FRONT, x, 1, cols, 2);
      if (cols >= 3 && (x === 0 || x === cols - 1)) return '#58222b';
      return '#3c151c';
    }
    return paintMuzzle(side, x, 1, cols, 2);
  };

  box('Upper muzzle', [muzzleSpec.w, 1, muzzleSpec.d], [0, headRelBottom + 1, headRelFront],
    paintUpperMuzzle, headRig, [snoutWidth, 1, snoutDepth]);
  fittedBox('Nose', [noseWidth, noseHeight, insetNose ? noseOffset : 1.14],
    [0, headRelBottom + 1, headRelFront + reach - (insetNose ? 0 : 1)],
    (side) => side === FACE_TOP ? nose[1] : noseColor, headRig);
  const upperLipMesh = box(
    'Upper lip',
    [muzzleSpec.w, 1, muzzleSpec.d],
    [0, headRelBottom + 0.74, headRelFront],
    paintUpperLip,
    headRig,
    [snoutWidth, 0.26, snoutDepth],
  );
  upperLipMesh.castShadow = false;

  // Thin recessed throat plate covers Head's front fur behind the jaw when mouth opens (100% enclosed when closed)
  const throatMesh = box(
    'Mouth throat',
    [1, 1, 1],
    [0, headRelBottom + 0.06, headRelFront + 0.01],
    () => '#341116',
    headRig,
    [muzzleSpec.w * snoutWidth * 0.84, 0.72, 0.06],
  );
  throatMesh.castShadow = false;

  // High anatomical TMJ pivot (above the mouth split!) so opening rotates the chin downward AND backward under the nose
  const jawPivotY = headRelBottom + 1.55;
  const jawPivotZ = headRelFront - 0.15;
  const jawRig = joint('JawRig', [0, jawPivotY, jawPivotZ], headRig);
  box('Lower jaw', [muzzleSpec.w, 1, muzzleSpec.d], [0, -1.55, 0.15], paintLowerJaw, jawRig, [snoutWidth, 0.74, snoutDepth]);

  if (bulldog) {
    // One low, square cheek per side. Keep the centre of the jaw free to
    // open and use the existing blaze and eye patches for the brow.
    const pad = cleanMarks?.muzzleFur ? palette(cleanMarks.muzzleFur) : muzzleFur;
    const padFur = (s, x, y, w, h) => furShade(pad, x, y, w, h, s, 91, y === h - 1 ? 1 : 0);
    const offset = muzzleSpec.w === 4 ? 1.76 : 1.56;
    for (const side of [-1, 1]) {
      const suffix = side < 0 ? 'R' : 'L';
      fittedBox(`Flew ${suffix}`, [1.38, 2.32, reach + .16],
        [side * offset, headRelBottom - .4, headRelFront - .12], padFur, headRig);
    }
  }

  // Seamless multi-segment coral-pink tongue seated flush on top of Lower jaw (y = -0.81).
  // Every segment shares the exact same top-edge plane (y = 0 in bone space) and thickness so
  // joints stay watertight with zero stair-step discontinuities and never slice through the jaw.
  const paintSmoothTongue = (kind) => (side, x, y, cols, rows) => {
    if (side === FACE_BOTTOM) return '#e27283';
    if (side === FACE_TOP) {
      if (kind === 'cap') {
        return x === 1 ? '#f58e9d' : '#f18292';
      }
      if (x === 2) {
        if (kind === 'tip' && y === rows - 1) return '#ee8191';
        return '#e47283';
      }
      if (x === 0 || x === cols - 1) return '#f08090';
      return '#f68f9e';
    }
    return '#ec7e8e';
  };

  const tongueW = chihuahua ? 1.1 : muzzleSpec.w >= 4 ? 1.62 : 1.34;
  const rootRearPad = 0.30;
  const rootLen = reach + rootRearPad;
  const tongueRig = joint('TongueRig', [0, -0.81 + TONGUE_THICKNESS + 0.005, 0.15], jawRig);
  const tongueRootMesh = box(
    'Tongue root',
    [5, 1, 2],
    [0, -TONGUE_THICKNESS, -rootRearPad],
    paintSmoothTongue('root'),
    tongueRig,
    [tongueW / 5, TONGUE_THICKNESS, rootLen / 2],
  );
  tongueRootMesh.castShadow = false;

  const segMeshNames = ['Tongue mid', 'Tongue bend', 'Tongue arch', 'Tongue curl', 'Tongue tip base', 'Tongue tip'];
  let prevBone = tongueRig;
  let prevLen = reach;
  for (let k = 0; k < TONGUE_SEG_COUNT; k++) {
    const segBone = joint(TONGUE_SEG_NAMES[k], [0, 0, prevLen], prevBone);
    const segW = tongueW - (k + 1) * 0.004;
    const isTip = k === TONGUE_SEG_COUNT - 1;
    const segMesh = box(
      segMeshNames[k],
      [5, 1, 2],
      [0, -TONGUE_THICKNESS, 0],
      paintSmoothTongue(isTip ? 'tip' : 'seg'),
      segBone,
      [segW / 5, TONGUE_THICKNESS, TONGUE_SEG_LEN / 2],
    );
    segMesh.castShadow = false;
    if (isTip) {
      const capMesh = box(
        'Tongue tip cap',
        [3, 1, 1],
        [0, -TONGUE_THICKNESS, TONGUE_SEG_LEN],
        paintSmoothTongue('cap'),
        segBone,
        [(tongueW * 0.72) / 3, TONGUE_THICKNESS, TONGUE_CAP_LEN],
      );
      capMesh.castShadow = false;
    }
    prevBone = segBone;
    prevLen = TONGUE_SEG_LEN;
  }
  tongueRig.scale.set(0.0001, 0.0001, 0.0001);

  // Shape one end at a time, retaining box UVs for regional paint and GLB export.
  function taperVerticalEar(mesh, up, width, depth, offset) {
    if (paintOn) return;
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if ((p.getY(i) > 0) !== up) continue;
      p.setX(i, p.getX(i) * width + offset);
      p.setZ(i, p.getZ(i) * depth);
    }
    mesh.geometry.computeVertexNormals();
  }

  // 4. Articulated Ears (Identity-rotation animation bone wrapping rest-posed ear!)
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    // Bring the ear roots forward on deep heads so the far ear clears
    // the front rim of the curls in the three-quarter view.
    const uprightHinge = (x, y, z) => joint(`Ear${suffix}`, [
      side * (curly ? 2.53 : x), headRelTop - y + earLift, headRelRear + (curly ? headD * .6 : z),
    ], headRig);
    const baseEar = fur('ear',68+side,side);
    const earFur = (face,x,y,w,h) => {
      if (id === 'bloodhound' && furEars === 'long-floppy' && pattern === 'saddle') {
        return face === FACE_BACK ? coat[5] : furShade(coat,x,y,w,h,face,69,y === h-1 ? 1 : 0);
      }
      if (id === 'jackRussell' && side > 0 && (face === FACE_FRONT || face < 2)) return coat[y === 0 ? 3 : 4];
      if (id === 'samoyed' && face === FACE_BACK) return coat[3];
      return baseEar(face,x,y,w,h);
    };
    const innerEar = (face, x, y, cols, rows) => {
      const isInnerCol = side < 0 ? x === cols - 1 : x === 0;
      if (face === FACE_FRONT && y > 0) {
        if (pattern === 'husky') return furShade(isInnerCol ? pink : accent, x, y, cols, rows, face, 9);
        if (pattern === 'saddle') return furShade(isInnerCol ? coat : accent, x, y, cols, rows, face, 9);
        if (isInnerCol) return furShade(pink, x, y, cols, rows, face, 9);
      }
      if (face === FACE_FRONT && y === 0 && pattern === 'husky') {
        return furShade(isInnerCol ? accent : coat, x, y, cols, rows, face, 9);
      }
      return earFur(face, x, y, cols, rows);
    };

    if (dog.earStyle === 'pointed') {
      // Anchor extended ears to the skull, even under a curly coat.
      const earAnim = chihuahua
        ? joint(`Ear${suffix}`, [side * 2.14, headRelTop - .54, headRelRear + headD * .57], headRig)
        : uprightHinge(2.02, .54, headD * .57);
      // Pivot the broad ears a little higher and farther in for rolls. Offset
      // the rest pose by the same amount to preserve their original placement.
      const earPose = joint(`EarPose${suffix}`, chihuahua ? [side * .21, -.25, 0] : [0, 0, 0], earAnim);
      if (chihuahua) earAnim.position.sub(earPose.position);
      earPose.rotation.set(-.06, side * .24, -side * (chihuahua ? .58 : .30), 'YXZ');
      const inner = chihuahua ? pink : coat;
      const pinna = (face, x, y, w, h) => {
        if (face === FACE_FRONT && x === 1 && y > 0) {
          return furShade(inner, x, y, w, h, face, 9, chihuahua ? 0 : -1);
        }
        return earFur(face, x, y, w, h);
      };
      const height = chihuahua ? 2.72 : 2.42;
      const scaleX = chihuahua ? 1.08 : 1;
      const name = `Bat ear pointed ${suffix}`;
      const paint = wrapPaint(name, 3 * scaleX, height, .9, height / 2, pinna);
      const flap = rawBox(name, [3, 3, 1], [0, 0, -.45], paint, earPose, [scaleX, height / 3, .9]);
      taperVerticalEar(flap, true, .78, .93, side * .06);
      if (chihuahua) {
        // Continue the full-width bottom row without stretching the original
        // three rows. Sample the painted pinna so both sides repaint seamlessly.
        const rootLength = 1.22;
        rawBox(`Bat ear root ${suffix}`, [3, 1, 1], [0, -rootLength, -.45],
          (face, x, y, w) => paint(face, x, 2, w, 3), earPose, [scaleX, rootLength, .9]);
        // A straight root fills the temple. Limit the swing so the bottom
        // edge stays buried even when the dog shakes or rolls on its back.
        earAnim.userData.rotationLimits = {
          minX: -.32, maxX: .8,
          minZ: side > 0 ? -.18 : -.018, maxZ: side > 0 ? .018 : .18,
        };
      }
      const tip = fittedBox(`Bat ear tip ${suffix}`, [1.84, 1.64, .79],
        [side * .12, height - .07, -.395], earFur, earPose);
      taperVerticalEar(tip, true, .26, .85, side * .08);
    } else if (dog.earStyle === 'button') {
      // A low fold crosses the crown edge and rolls forward over the temple.
      // Keep the broad top attached as the free end swings beside the eye.
      const earAnim = joint(`Ear${suffix}`, [side * 2.70, headRelTop - .20 + earLift, headRelFront - 1.25], headRig);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.set(.015, 0, -side * .21, 'YXZ');
      fittedBox(`Ear fold ${suffix}`, [1, .56, 2.35], [-side * .08, -.32, -1.16], earFur, earAnim);
      const flap = fittedBox(`Ear flap ${suffix}`, [1.9, 2.21, 2.2],
        [side * .44, -1.90, -.70], earFur, earPose);
      // Align the tip with the outer edge of the two-texel support box.
      // The ground probe uses that box when the dog lies on its side.
      const tipWidth = .76;
      taperVerticalEar(flap, false, tipWidth, .72, side * (1 - tipWidth));
    } else if (dog.earStyle === 'drop') {
      const earAnim = joint(`Ear${suffix}`, [side * 2.84, headRelTop - .44, headRelFront - 1.84], headRig);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.set(-.16, -side * .22, side * .13, 'YXZ');
      const depth = 3.31;
      const length = 4.27;
      const flap = fittedBox(`Ear flap ${suffix}`, [1.85, length, depth],
        [side * .55, .54 - length, -depth / 2], earFur, earPose);
      taperVerticalEar(flap, false, .41, .52, side * .12);
    } else if (butterfly) {
      // The pinna and the long, staggered feathering share one animated
      // hinge. Keep the broad base tucked inside the temple as it tilts.
      const earAnim = uprightHinge(2.32, 1.12, headD*.62);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.set(-.08, side*.20, -side*.48, 'YXZ');
      const fanFur = (face, x, y, w, h) => {
        if (face === FACE_FRONT && x === 1 && y > 0) return coat[5];
        return furShade(coat, x, y, w, h, face, 73+side);
      };
      fittedBox(`Bat ear ${suffix}`, [3.4, 3.45, .92],
        [0, -.26, -.46], fanFur, earPose);
      fittedBox(`Bat ear crown ${suffix}`, [2.44, 1.15, .78],
        [side*.18, 3.10, -.39], earFur, earPose);
      fittedBox(`Bat ear tip ${suffix}`, [1.29, .69, .73],
        [side*.34, 4.17, -.365], earFur, earPose);
      for (const [i, [x, bottom, height]] of [
        [1.17, -1.25, 2.31], [1.85, -.83, 3.28], [2.48, -.27, 1.94], [1.74, 2.39, .74],
      ].entries()) {
        fittedBox(`Ear fringe ${i} ${suffix}`, [.83, height, .71],
          [side*x, bottom, -.32], earFur, earPose);
      }
    } else if (dropEars && id === 'retriever' && feathered) {
      // A retriever's ear fans out level with the eyes, then folds forward
      // against the cheek. Even the longer style ends above the jaw.
      const earAnim = joint(`Ear${suffix}`, [side * 2.79, headRelTop - .9, headRelFront - 2.68], headRig);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.set(-.13, -side * .095, side * .025, 'YXZ');
      const feather = (face, x, y, w, h) => pattern === 'solid'
        ? furShade(coat, x, y, w, h, face, 68 + side, face === FACE_BACK ? 2 : 1)
        : earFur(face, x, y, w, h);
      const drop = dog.ears === 'long-floppy' ? 3.55 : 3.08;
      const flap = fittedBox(`Ear flap ${suffix}`, [2.06, 2.06, 3.35],
        [side * .86, -1.62, -1.73], feather, earPose);
      taperVerticalEar(flap, true, .59, .76, -side * .39);
      const fringe = fittedBox(`Ear fringe ${suffix}`, [1.97, .76, 3.49],
        [side * .98, -2.26, -1.82], feather, earPose);
      taperVerticalEar(fringe, false, .89, .92, -side * .10);
      // The upper flap narrows inside its contact box. Scratch the wide edge.
      fringe.userData.scratchTarget = true;
      const lobe = fittedBox(`Ear lobe ${suffix}`, [1.71, drop - 2.22, 3.08],
        [side * .92, -drop + .11, -1.44], feather, earPose);
      taperVerticalEar(lobe, false, .50, .61, -side * .27);
      const fold = fittedBox(`Ear fold ${suffix}`, [1.27, drop - .07, 1.79],
        [side * .97, -drop - .11, .16], earFur, earPose);
      taperVerticalEar(fold, false, .65, .71, -side * .13);
    } else if (dropEars) {
      const long = dog.ears === 'long-floppy';
      const narrowCurly = curly && dog.head === 'narrow';
      // A fluffy toy's long ears broaden near the cheeks and tuck back
      // under the fringe, leaving a gap above the forepaws.
      const roundDrop = longToy && curly && long && !narrowCurly;
      const drop = roundDrop ? 5.92 : long ? 6.72 : narrowCurly ? 4.23 : id === 'beagle' ? 4.84 :
        id === 'dachshund' ? 4.48 : id === 'bichon' ? 3.51 : id === 'dalmatian' ? 3.58 : 3.93;
      // Leave room for the delayed lobe swing on a very low custom torso.
      // Preset hounds retain their full drop and the same stepped fringe.
      const clearance = long ? (curly ? 3.14 : 2.82) : 2.53;
      const earLen = Math.min(drop, headTop - clearance);
      const offset = curly ? .27 : plush ? .16 : 0;
      const earAnim = joint(`Ear${suffix}`, [side * (HEAD_W / 2 - .24 + offset),
        headRelTop - .5 + (curly ? .16 : 0), headRelRear + headD * (offset ? .53 : .48)], headRig);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      const hang = long ? .126 : id === 'beagle' ? .105 : narrowCurly ? .17 : curly ? .115 : .204;
      earPose.rotation.z = side*hang;
      earPose.rotation.x = long ? .043 : id === 'beagle' ? -.115 : -.072;
      earPose.rotation.y = side*(long ? -.145 : .12);
      const flapW = roundDrop ? 1.56 : curly ? (narrowCurly ? 1.48 * headInvX : 1.32) : long ? 1.29 : 1.18;
      const depth = long ? 3.38 : id === 'beagle' ? 2.83 : narrowCurly ? 3.2 : 3;
      const step = long ? 1.18 : id === 'beagle' ? 1.04 : .69;
      const flapX = side*(narrowCurly ? .5 : curly ? .36 : .46);
      const earShade = (face,x,y,w,h) => {
        if (pattern === 'solid' && (y === 0 || face === FACE_BACK)) return coat[4];
        if (face === FACE_FRONT && pattern !== 'spots') return coat[y === 0 ? 4 : 3];
        if (long && face === (side > 0 ? FACE_RIGHT : FACE_LEFT)) return coat[y === 0 ? 3 : 1];
        return earFur(face,x,y,w,h);
      };
      fittedBox(`Ear flap ${suffix}`,[flapW,earLen-step,depth],
        [flapX,-earLen+.5+step,-depth/2],earShade,earPose);
      fittedBox(`Ear lobe ${suffix}`,[flapW*.90,step+.13,depth*(long ? .64 : .78)],
        [flapX,-earLen+.5,-depth*(long ? .29 : .41)],earShade,earPose);
      if (curly || feathered || long || id === 'beagle') {
        const fringeW = roundDrop ? 1.95 : curly ? (narrowCurly ? 1.78*headInvX : 1.57) : flapW+.18;
        const fringeH = roundDrop ? 2.57 : narrowCurly ? 1.72 : curly ? 1.37 : long ? 2.03 : 1.58;
        const fringeD = narrowCurly ? 2.7 : long ? 2.79 : 2.26;
        const y = -earLen + (roundDrop ? 1.03 : curly ? .17 : long ? 1.18 : .87);
        fittedBox(`Ear fringe ${suffix}`,[fringeW,fringeH,fringeD],
          [flapX+side*.068,y,-fringeD*.48],earFur,earPose);
      }
    } else if (dog.ears === 'semi' || dog.ears === 'bat') {
      const bat = dog.ears === 'bat';
      const earAnim = uprightHinge(2.14, .32, 1.68);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.z = -side * (bat ? (id === 'chihuahua' ? .39 : .27) : (.196+side*.037));
      earPose.rotation.y = side * 0.18;
      if (bat) {
        const batFur = (face, x, y, cols, rows) => face === FACE_FRONT && x === 1 && y > 0
          ? furShade(pink, x, y, cols, rows, face, 9) : earFur(face, x, y, cols, rows);
        const toy = id === 'chihuahua';
        const height = toy ? 2.4 : 2.95;
        box(`Bat ear ${suffix}`,[3,3,1],[0,0,-.5],batFur,earPose,[toy ? 1.035 : .953,height/3,1]);
        fittedBox(`Bat ear crown ${suffix}`,[toy ? 1.62 : 2.1,toy ? .78 : .85,.96],
          [side*(toy ? .16 : .03),height-.08,-.48],earFur,earPose);
      } else {
        const short = id === 'borderCollie';
        const rise = (short ? 1.67 : 1.76) + side*(short ? .11 : -.09);
        box(`Semi ear ${suffix}`,[2,2,1],[0,0,-.5],innerEar,earPose,[1,rise/2,1]);
        const tip = joint(`EarTip${suffix}`, [0,rise-.06,.46],earPose);
        tip.rotation.order = 'ZXY';
        tip.rotation.x = (short ? 2.13 : 2.06) + side*.065;
        tip.rotation.z = -side*.15;
        fittedBox(`Semi ear tip ${suffix}`,[1.67,1.08,.72],[0,0,-.37],earFur,tip);
        fittedBox(`Semi ear fold ${suffix}`,[1.1,.48,.62],[side*.11,.95,-.33],earFur,tip);
      }
    } else if (dog.ears === 'folded') {
      // A short fold sits close to the temple. A slim hound's ear sweeps
      // farther back, and a curly crown needs clearance above the head.
      const compact = id === 'bulldog' || id === 'pug';
      const swept = id === 'sighthound';
      const x = curly ? 2.96 : compact ? 2.62 : 2.7;
      const inset = swept ? 1.85 : compact ? 1.6 : 1.68;
      const earAnim = joint(`Ear${suffix}`, [side * x, headRelTop - .26 + earLift, headRelFront - inset], headRig);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.set(.08, side * (swept ? .77 : .58), -side * (compact ? .25 : .28), 'YXZ');
      const width = compact ? 2.08 : 2.26;
      const rise = compact || swept ? 1.13 : 1.3;
      const length = compact || swept ? 2.15 : 2.4;
      fittedBox(`Ear fold ${suffix}`, [width, rise + .18, 1.86], [0, -.18, -1.11], earFur, earPose);
      const tip = joint(`EarTip${suffix}`, [0, rise, .75], earPose);
      tip.rotation.x = swept ? 1.10 : 1.03;
      const flap = box(`Folded tip ${suffix}`, [1, 1, 2], [0, -.58, 0], earFur, tip, [width - .04, .58, length / 2]);
      taperEar(flap, .35, side * .16);
    } else if (dog.ears === 'small-upright') {
      const earAnim = uprightHinge(2.1, .3, 2.2);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.z = -side * 0.22;
      earPose.rotation.y = side * 0.2;
      const smallRise = id === 'pomeranian' ? 1.22 : id === 'shiba' ? 1.51 : 1.43;
      box(`Small ear ${suffix}`,[2,2,1],[0,0,-.5],innerEar,earPose,[1.02,smallRise/2,1]);
      fittedBox(`Small ear point ${suffix}`,[1.02,.82,.93],[side*.075,smallRise-.08,-.47],earFur,earPose);
    } else {
      const earAnim = uprightHinge(2.05, .3, 2);
      const earPose = joint(`EarPose${suffix}`, [0, 0, 0], earAnim);
      earPose.rotation.z = -side * 0.17;
      earPose.rotation.y = side * 0.16;
      const high = id === 'shepherd';
      const baseHeight = high ? 2.09 : id === 'husky' ? 1.83 : 2.18;
      const rootWidth = high ? 1.03 : id === 'corgi' ? 1.21 : 1.13;
      box(`Upright ear ${suffix}`,[2,3,1],[0,0,-.5],innerEar,earPose,[rootWidth,baseHeight/3,1]);
      fittedBox(`Upright ear point ${suffix}`,[high ? 1.06 : 1.32,high ? 1.21 : .92,.95],
        [side*.081,baseHeight-.047,-.47],earFur,earPose);
    }
  }

  // 5. Articulated Tail Rig (Identity-rotation TailRig bone wraps rest-angled tail!)
  const tailY = rearTop - 1.4 - legHeight;
  const tailRig = joint('TailRig', [0, tailY, rear], bodyRig);
  const tailPose = joint('TailPose', [0, 0, 0], tailRig);

  if (dog.tail === 'curl' || dog.tail === 'button-curl' || dog.tail === 'plume') {
    // Scale curved tails with torso proportion so toy/compact breeds stay balanced.
    const small = dog.tail === 'button-curl';
    const plume = dog.tail === 'plume';
    const bodyFit = THREE.MathUtils.clamp(Math.min(effRearW / 6, totalBodyD / 9.5), 0.68, 1.0);
    const width = small ? 1.48 : plume ? (id === 'pomeranian' ? 3.21 : 2.64) * bodyFit : 1.88;
    const reach = small ? 1.52 : plume ? 2.95 * bodyFit : 2.15;
    const rise = small ? 2.15 : plume ? 2.35 * bodyFit : 2.45;
    const depth = small ? 1.2 : plume ? 1.55 * bodyFit : 1.48;
    const curlH = plume ? 1.65 * bodyFit : depth;
    tailPose.rotation.x = small ? 0.15 : plume ? 0.18 : 0.24;
    tailPose.rotation.z = small ? .55 : id === 'shiba' ? .53 : id === 'samoyed' ? .57 : .40;
    fittedBox('Tail stem', [width, rise + 0.45, depth], [0, -0.45, 0.42 - depth], fur('tail', 81), tailPose);
    fittedBox('Tail curl', [width, curlH, reach + depth - 0.42],
      [0, rise, 0.42 - depth], fur('tail', 84), tailPose);
    const tipY = small ? 1.55 : plume ? rise - 0.95 * bodyFit : 1.58;
    fittedBox('Tail curl tip', [width * 0.85, rise - tipY, depth * 0.78],
      [0, tipY, reach - depth * 0.78], fur('tail-inner', 85), tailPose);
    if (plume) {
      fittedBox('Tail feathering', [width * 0.82, 0.56 * bodyFit, reach * 0.92],
        [0, rise + curlH, -0.45 * bodyFit], fur('tail-tip', 86), tailPose);
      fittedBox('Tail fan', [width * 1.12, 0.88 * bodyFit, depth * 1.12],
        [0, rise - 0.88 * bodyFit, 0.32 * bodyFit], fur('tail-inner', 87), tailPose);
    }
  } else if (dog.tail === 'bushy' || dog.tail === 'whip') {
    const thin = dog.tail === 'whip';
    const width = thin ? 1.24 : 2.78;
    const depth = thin ? 1.18 : 2.36;
    const length = thin ? 7.3 : 6.3;
    // Limit the drop by actual clearance at the rump, not by a breed name.
    const maxDrop = Math.max(0, rearTop - 1.4 - depth / 2 - 0.38);
    tailPose.rotation.x = -Math.PI / 2 - Math.asin(Math.min(thin ? 0.84 : 0.64, maxDrop / length));
    fittedBox(thin ? 'Whip tail' : 'Bushy tail', [width, length - 1.1, depth],
      [0, -0.55, -depth / 2], fur('tail', 86), tailPose);
    fittedBox('Tail tip', [width * 0.64, 1.65, depth * 0.72],
      [0, length - 1.65, -depth * 0.36], fur('tail-tip', 87), tailPose);
    if (feathered && !thin) {
      fittedBox('Tail fringe', [2.08, 3.56, 0.88],
        [0, 0.52, -depth / 2 - 0.75], fur('tail-inner', 88), tailPose);
    }
  } else if (dog.tail === 'otter') {
    // Thick, rounded medium-length otter tail carried gently below horizontal with a soft tip lift.
    const length = 4.65;
    const maxDrop = Math.max(0, rearTop - 1.4 - 1.1 - 0.38);
    tailPose.rotation.x = -Math.PI / 2 - Math.asin(Math.min(0.42, maxDrop / length));
    fittedBox('Otter tail base', [2.15, 2.25, 2.0], [0, -0.5, -1.0], fur('tail', 81), tailPose);
    const tailMid = joint('OtterMid', [0, 1.62, 0], tailPose);
    tailMid.rotation.x = 0.24;
    fittedBox('Otter tail', [1.72, 1.85, 1.62], [0, -0.1, -0.81], fur('tail', 82), tailMid);
    fittedBox('Tail tip', [1.22, 1.32, 1.18], [0, 1.68, -0.59], fur('tail-tip', 83), tailMid);
  } else if (dog.tail === 'pom') {
    tailPose.rotation.x = -Math.PI * 0.23;
    fittedBox('Tail stem', [1.2, 2.75, 1.2], [0, -0.25, -0.6], fur('tail', 87), tailPose);
    fittedBox('Tail pom', [2.85, 2.85, 2.85], [0, 2.35, -1.42], fur('tail-tip', 88), tailPose);
  } else if (dog.tail === 'stub') {
    tailPose.position.set(0, 0.2, 0);
    tailPose.rotation.x = -Math.PI * 0.22;
    box('Stub tail', [2, 2, 2], [0, -0.5, -1], fur('tail', 82), tailPose);
  } else {
    const width = dog.body === 'toy' || dog.body === 'low-slung' ? 1.25 : 1.56;
    const length = dog.body === 'toy' ? 4.2 : 5.4;
    const baseLen = length * 0.56;
    tailPose.rotation.x = -1.16;
    tailPose.rotation.z = id === 'beagle' ? .48 : id === 'bloodhound' ? .63 : .32;
    fittedBox('Long tail', [width, baseLen + 0.45, width], [0, -0.45, -width / 2], fur('tail', 83), tailPose);
    const tailMid = joint('LongTailTip', [0, baseLen - 0.1, 0], tailPose);
    tailMid.rotation.x = 0.38;
    fittedBox('Tail tip', [width * 0.82, length - baseLen + 0.25, width * 0.82],
      [0, -0.1, -width * 0.41], fur('tail-tip', 84), tailMid);
  }

  // 6. Collar/Bandana Accessories (attached cleanly to BodyRig)
  if (dog.accessory !== 'none') {
    // Keep the band attached to the chest and leave room above the floor.
    const drop = Math.max(0, Math.min(.38, (headBase - 2) * .25, headBase - legHeight - neckY - .38));
    const collarY = headBase - .86 - legHeight - drop;
    const collarW = neckWidth + (plush ? 0.74 : 0.5);
    const bibW = Math.min(4, collarW * 0.82);
    const bibHeight = Math.min(1.95, collarY + legHeight - 0.32);
    const fabric = (side, x, y, cols, rows) => furShade(cloth, x, y, cols, rows, side, 9);
    fittedBox('Collar', [collarW, 0.82, 2.22], [0, collarY, front - 0.2], fabric, bodyRig);
    if (dog.accessory === 'bandana') {
      fittedBox('Bandana', [bibW, bibHeight / 2, 0.64], [0, collarY - bibHeight / 2, neckFront - 0.18], fabric, bodyRig);
      fittedBox('Bandana tip', [bibW / 2, bibHeight / 2, 0.64], [0, collarY - bibHeight, neckFront - 0.18], fabric, bodyRig);
    } else {
      const tagH = Math.min(dog.fur === 'wire' ? 1.38 : 1, bibHeight);
      fittedBox('Collar tag', [1, tagH, 0.44], [0, collarY - tagH, neckFront + 0.04], () => '#e2ba55', bodyRig);
    }
  }

  if (paintOn) return paintOn;
  model.traverse((node) => {
    if (node.userData?.restPos) {
      node.userData.restPos = [node.position.x, node.position.y, node.position.z];
      node.userData.restQuat = node.quaternion.clone();
      node.userData.restScale = [node.scale.x, node.scale.y, node.scale.z];
    }
  });

  const cleanMap = dog.markingMap && typeof dog.markingMap === 'object' && !Array.isArray(dog.markingMap)
    ? cloneMarkingMap(nativeMap(dog.markingMap, dog))
    : null;
  const { marks: _marks, markingMap: _markingMap, ...baseDog } = dog;
  model.userData = {
    ...baseDog,
    ...(cleanMarks ? { marks: cleanMarks } : {}),
    ...(cleanMap && Object.keys(cleanMap).length > 0 ? { markingMap: cleanMap } : {}),
    paws: pawPositions.map(([px, pz]) => [px * unitScale, pz * unitScale]),
    rigMeta: {
      unitScale,
      shoulderHeightCm: shoulderTop * unitScale * CM_PER_UNIT,
      legHeight,
      frontLegZ,
      backLegZ,
      frontPawX: pawX(frontStanceW),
      backHeight: shoulderTop - legHeight,
      headClearance: headBase - legHeight,
      halfWidth: effRearW * 0.5,
      muzzleDepth: reach,
      noseLocalHead: [0, headRelBottom + (insetNose ? 1.5 : 1.65), headRelFront + reach + noseOffset],
      crownLocalHead: [0, headRelTop + crownHeight, headRelRear + headD * 0.55],
      ears,
      tail: dog.tail,
      preset: dog.preset,
      habits: getBreedHabits(dog),
      character: { ...character },
      bodyRestY: legHeight,
    },
  };

  return model;
}

export function disposeDog(model) {
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.geometry.dispose();
    part.material.map.dispose();
    part.material.dispose();
  });
}

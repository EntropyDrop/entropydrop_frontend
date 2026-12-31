// Shared localized coat markings & native pixel grid support for VoxelPup.
// Pure JS with zero DOM or Node dependencies; compatible with photo_lab JSON files.

export const MARK_REGIONS = Object.freeze({
  brows: '眉点',
  blaze: '额纹',
  cheeks: '脸颊',
  muzzleFur: '口鼻',
  chest: '胸口',
  ankles: '脚腕',
  paws: '爪尖',
  earFur: '外耳',
  patchL: '左眼斑',
  patchR: '右眼斑',
  back: '背部',
  earL: '左耳',
  earR: '右耳',
  innerEar: '耳内',
  chin: '下巴',
  bridge: '鼻梁',
  flecks: '灰斑',
  lightFur: '浅斑',
  darkFur: '深斑',
  tag: '吊牌',
  paint1: '自选色 1',
  paint2: '自选色 2',
  paint3: '自选色 3',
  paint4: '自选色 4',
});

export const MARK_SWATCHES = Object.freeze({
  C: 'coat',
  A: 'accent',
  T: 'trim',
  B: 'brows',
  F: 'blaze',
  M: 'muzzleFur',
  Q: 'cheeks',
  H: 'chest',
  K: 'ankles',
  P: 'paws',
  L: 'patchL',
  R: 'patchR',
  J: 'chin',
  G: 'bridge',
  S: 'flecks',
  W: 'lightFur',
  D: 'darkFur',
  1: 'paint1',
  2: 'paint2',
  3: 'paint3',
  4: 'paint4',
});

export const SAMPLE_GRIDS = Object.freeze({
  face: [12, 10],
  bib: [12, 8],
  shoeR: [4, 6],
  shoeL: [4, 6],
  snout: [6, 4],
  lips: [8, 4],
});

const NATIVE_SIZES = { face: [6, 5], bib: [6, 4], shoeR: [2, 3], shoeL: [2, 3] };
const MUZZLE_GRIDS = { flat: [4, 1], short: [3, 2], regular: [3, 3], long: [3, 4] };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const TOP = 2;
const BOTTOM = 3;
const FRONT = 4;
const BACK = 5;

const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const limit = (n, max) => Math.min(max - 1, Math.max(0, n));
const atCell = (grid, u, v) =>
  grid?.[limit(Math.floor(v * grid.length), grid.length)]?.[limit(Math.floor(u * grid[0].length), grid[0].length)];

export function gridSize(dog, key) {
  const [w, d] = MUZZLE_GRIDS[dog?.muzzle] ?? MUZZLE_GRIDS.regular;
  if (key === 'snout') return [w, d];
  if (key === 'lips') return [w, 2];
  return NATIVE_SIZES[key];
}

export const eyeCell = (x, y) => y === 2 && (x < 2 || x > 3);
export const noseCell = (w, x) => x === 1 || (w === 4 && x === 2);

export function protectedCell(dog, key, x, y) {
  if (key === 'face') return eyeCell(x, y) || (y >= 3 && Math.abs(x - 2.5) < (dog?.muzzle === 'flat' ? 2 : 1));
  const [w, d] = gridSize(dog, 'snout');
  return ((key === 'snout' && y === d - 1) || (key === 'lips' && y === 0)) && noseCell(w, x);
}

export function pigment(dog, key) {
  const field = MARK_SWATCHES[key];
  if (!field) return undefined;
  return field === 'coat' || field === 'accent' || field === 'trim' ? dog[field] : dog.marks?.[field];
}

const isStripe = (k) => k === 'F' || k === 'G';
const isHandPaint = (k) => /^[1-4]$/.test(k);

function blazeRows(face) {
  const rows = Array.from({ length: 3 }, (_, y) => {
    const xs = [];
    for (const row of face.slice(y * 2, y * 2 + 2)) {
      for (let i = 0; i < row.length; i++) if (isStripe(row[i])) xs.push(i + 0.5);
    }
    return xs;
  });
  const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const all = rows.flat();
  const left = all.length > 0 && mean(all) < 6;
  return rows.map((xs) => {
    if (!xs.length) return [];
    const w = Math.max(1, Math.min(2, Math.round(xs.length / 4)));
    const center = (mean(xs) - w) / 2;
    const snapped = left ? Math.ceil(center - 0.5) : Math.round(center);
    const start = Math.max(2, Math.min(4 - w, snapped));
    return Array.from({ length: w }, (_, i) => start + i);
  });
}

function reduceGrid(dog, key, source) {
  const [w, h] = gridSize(dog, key);
  const dense = key === 'face' && source.length === SAMPLE_GRIDS.face[1];
  if (source.length === h && source[0].length === w) return [...source];
  if (key === 'lips' && w === 3 && source[0].length === 8) source = source.map((row) => row.slice(1, -1));
  const sw = source[0].length;
  const sh = source.length;
  const blaze = dense && blazeRows(source);
  const choose = (x, y) => {
    if (protectedCell(dog, key, x, y)) return '.';
    const counts = new Map();
    for (let j = Math.floor((y * sh) / h); j * h < (y + 1) * sh; j++) {
      const dy = Math.min((j + 1) * h, (y + 1) * sh) - Math.max(j * h, y * sh);
      for (let i = Math.floor((x * sw) / w); i * w < (x + 1) * sw; i++) {
        const k = source[j][i];
        if (k === '.') continue;
        const dx = Math.min((i + 1) * w, (x + 1) * sw) - Math.max(i * w, x * sw);
        counts.set(k, (counts.get(k) ?? 0) + dx * dy);
      }
    }
    const keys = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
    const custom = keys.find(isHandPaint);
    if (custom) return custom;
    if (dense && y < 3) {
      if (blaze[y].includes(x)) return (counts.get('G') ?? 0) > (counts.get('F') ?? 0) ? 'G' : 'F';
      if (y === 1 && (x === 1 || x === 4) && counts.has('B')) return 'B';
      if (!keys.length) return '.';
      const visible = keys.filter((k) => !isStripe(k) && k !== 'B');
      const patch = x < 3 ? 'R' : 'L';
      if (counts.has(patch) && counts.get(patch) === counts.get(visible[0])) return patch;
      return visible[0] ?? 'C';
    }
    if (!keys.length) return '.';
    const tied = keys.filter((k) => counts.get(k) === counts.get(keys[0]));
    if (key === 'face' && y === 3 && tied.includes('C') && tied.includes('Q')) return 'C';
    if (key.startsWith('shoe') && y === 0 && tied.includes('C')) return 'C';
    const priority = key === 'bib' ? 'H' : key.startsWith('shoe') ? 'PK' : key === 'face' ? 'QRLA' : 'GM';
    return [...priority].find((k) => tied.includes(k)) ?? keys[0];
  };
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => choose(x, y)).join(''));
}

export function nativeMap(map, dog) {
  return Object.fromEntries(
    Object.entries(map)
      .filter(([key, rows]) => Object.hasOwn(SAMPLE_GRIDS, key) && Array.isArray(rows) && rows.length > 0 && typeof rows[0] === 'string' && rows[0].length > 0)
      .map(([key, rows]) => [key, reduceGrid(dog, key, rows)]),
  );
}

export function cloneMarkingMap(map) {
  return Object.fromEntries(Object.entries(map).map(([key, rows]) => [key, [...rows]]));
}

export function sanitizeMarks(raw) {
  if (!plainObject(raw)) return null;
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (Object.hasOwn(MARK_REGIONS, key) && typeof value === 'string' && HEX_COLOR.test(value)) {
      out[key] = value.toLowerCase();
      count++;
    }
  }
  return count > 0 ? out : null;
}

function validGridRows(rows, w, h) {
  return Array.isArray(rows) && rows.length === h &&
    rows.every((row) => typeof row === 'string' && row.length === w &&
      [...row].every((ch) => ch === '.' || Object.hasOwn(MARK_SWATCHES, ch)));
}

export function sanitizeMarkingMap(raw, dog) {
  if (!plainObject(raw) || !Object.hasOwn(raw, 'face')) return null;
  const dense = Array.isArray(raw.face) && raw.face.length === SAMPLE_GRIDS.face[1];
  const valid = {};
  for (const [key, rows] of Object.entries(raw)) {
    if (!Object.hasOwn(SAMPLE_GRIDS, key)) continue;
    const [w, h] = dense ? SAMPLE_GRIDS[key] : gridSize(dog, key);
    if (validGridRows(rows, w, h)) valid[key] = [...rows];
    else if (key === 'face') return null;
  }
  if (!valid.face) return null;
  return dense ? nativeMap(valid, dog) : valid;
}

export function legacyColorAt(marks, name, face, x, y, w, h) {
  const side = face < TOP;
  const dist = face === 0 ? x : w - 1 - x;
  if (name === 'Head') {
    const center = x === 2 || x === 3;
    const right = x < 3;
    if (face === FRONT) {
      if (y === 2 && !center) return undefined;
      if (center && y < 3 && marks.blaze) return marks.blaze;
      if (y === 1 && (x === 1 || x === 4) && marks.brows) return marks.brows;
      if (!center && y <= 2) return right ? marks.patchR : marks.patchL;
      if (y === 3 && !center) return marks.cheeks;
      if (y === 4) return marks.muzzleFur ?? marks.cheeks;
    }
    if (face === TOP && center && y >= h - 2) return marks.blaze;
    if (side && dist <= 1 && y <= 2) return face === 0 ? marks.patchL : marks.patchR;
    if (side && dist <= 1 && y >= 3) return marks.cheeks;
    if (face === BOTTOM) return marks.muzzleFur;
  }
  if (name.startsWith('Eyelid mesh ') && face !== BOTTOM) {
    const right = name.endsWith('R');
    if (x === (right ? 1 : 0) && marks.brows) return marks.brows;
    return right ? marks.patchR : marks.patchL;
  }
  if (name === 'Upper muzzle' || name === 'Upper lip' || name === 'Lower jaw') {
    if (face === BOTTOM && name !== 'Lower jaw') return undefined;
    if (face === TOP && name !== 'Upper muzzle') return undefined;
    const middle = w === 4 ? x === 1 || x === 2 : x === 1;
    if (middle && ((face === FRONT && name === 'Upper muzzle') || (face === TOP && y === h - 1))) return undefined;
    return marks.muzzleFur;
  }
  if (/^(Upright ear|Small ear|Ear flap|Ear lobe|Ear fringe|Ear fold|Folded tip|Bat ear|Semi ear) /.test(name)) {
    return marks.earFur;
  }
  if (name.startsWith('Bushy brow ')) return marks.brows;
  if (name.startsWith('Beard ')) return marks.muzzleFur;
  if (name.startsWith('Cheek ruff ') && y > 0) return marks.cheeks;
  if (name.startsWith('Cuff ')) return marks.ankles;
  if (name === 'Chest' || name === 'Breast feathering') return marks.chest;
  if (name === 'Shoulders' || name === 'Torso') {
    if (face === FRONT && y >= 1 && x >= 1 && x < w - 1) return marks.chest;
    if (side && dist <= 1 && y >= h - 3) return marks.chest;
  }
  if (name === 'Rear torso' || name === 'Torso' || name === 'Shoulders') {
    if (face === TOP || (face !== FRONT && face !== BOTTOM && y < Math.ceil(h * 0.45))) return marks.back;
  }
  if (/^(Front|Back) leg /.test(name)) {
    if (face === BOTTOM || (face !== TOP && y === h - 1)) return marks.paws;
    if (face !== TOP && y >= Math.max(1, h - 2)) return marks.ankles;
  }
  return undefined;
}

const EXCLUDED_MESHES = /^(Nose|Eye glint |Tongue |Mouth throat|Collar$|Bandana)/;
const EAR_MESHES = /^(Upright ear|Small ear|Ear flap|Ear lobe|Ear fringe|Ear fold|Folded tip|Bat ear|Semi ear) /;
const ERECT_EAR_INNER = /^(Upright ear|Small ear|Semi ear [LR])/;
const BIB_MESHES = new Set(['Chest', 'Breast feathering', 'Neck ruff', 'Shoulders', 'Torso']);

// Unified localized coat resolver for buildDog() paint callbacks.
// Matches photo_lab/paint.js (project) and photo_lab/photo-model.js (colorAt)
// directly on native BoxGeometry texels without constructing donor models.
export function createMarkingResolver(dog, { chestWidth, throat, bibBottom }) {
  const marks = sanitizeMarks(dog.marks) ?? {};
  const rawMap = plainObject(dog.markingMap) && Object.keys(dog.markingMap).length > 0
    ? nativeMap(dog.markingMap, dog)
    : null;
  const masks = rawMap && Object.keys(rawMap).length > 0 ? rawMap : null;
  const hasMarks = Object.keys(marks).length > 0;
  if (!hasMarks && !masks) return null;

  const dogWithMarks = { ...dog, marks };
  const bibHeight = throat - bibBottom;
  const colour = (key) => pigment(dogWithMarks, key);
  const maskColour = (grid, u, v) => colour(atCell(grid, u, v));
  const face = masks?.face;

  function projected(meshInfo, side, x, y, w, h) {
    const { name, effW, effH, effD, posY } = meshInfo;
    const u = (x + 0.5) / w;
    const v = (y + 0.5) / h;
    const edge = side === 0 ? u : 1 - u;
    const right = name.endsWith(' R');
    const which = right ? 'R' : 'L';
    const flank = side < TOP;

    if (name === 'Collar tag') return marks.tag;

    if (face && name === 'Head') {
      if (side === FRONT) {
        if (eyeCell(x, y)) return undefined;
        return colour(atCell(face, u, v));
      }
      if (side === TOP && (v > 0.56 || (Math.abs(u - 0.5) < 0.175 && v > 0.35))) {
        const k = atCell(face, u, 0);
        if (k === 'F' && v < 0.73) return dog.coat;
        if (v > 0.76 || (k === 'C' && Math.abs(u - 0.5) < 0.175)) return colour(k);
      }
      if (flank && edge < 0.3) return maskColour(face, side === 0 ? 0.97 : 0.03, v);
    }

    if (face && name.startsWith('Eyelid mesh ') && side !== BOTTOM) {
      return maskColour(face, (right ? 0 : 2 / 3) + u / 3, 0.30 + v * 0.10);
    }

    if (face && name.startsWith('Cheek ruff ') && side !== BACK) {
      const depth = flank ? edge : side === FRONT ? 0 : 1 - v;
      if (depth < 0.86 && side !== TOP) return maskColour(face, right ? 0.066 : 0.934, 0.5 + v * 0.49);
    }

    if (masks?.snout && name === 'Upper muzzle' && side === TOP) {
      if (y === h - 1 && noseCell(w, x)) return undefined;
      return maskColour(masks.snout, u, v);
    }

    if (masks?.lips && side === FRONT && (name === 'Upper muzzle' || name === 'Upper lip' || name === 'Lower jaw')) {
      if (name === 'Upper muzzle' && noseCell(w, x)) return undefined;
      const custom = colour(masks.lips[name === 'Lower jaw' ? 1 : 0]?.[x]);
      if (custom) return custom;
    }

    if (name === 'Lower jaw' && marks.chin && side !== TOP && side !== BACK) {
      if (side === BOTTOM || (side === FRONT && Math.abs(u - 0.5) < 0.29) || (flank && edge < 0.28)) return marks.chin;
      return marks.muzzleFur ?? dog.coat;
    }

    if (EAR_MESHES.test(name)) {
      if (side === FRONT && y > 0 && marks.innerEar) {
        // The separate pointed cap has no inner surface. Repeating the
        // pinna's center column there would paint a detached pink patch.
        const inside = name.startsWith('Bat ear ')
          ? x === 1 && !name.startsWith('Bat ear tip ')
          : ERECT_EAR_INNER.test(name) && x === (right ? w - 1 : 0);
        if (inside) return marks.innerEar;
      }
      return marks['ear' + which] ?? marks.earFur;
    }

    if (masks?.bib && BIB_MESHES.has(name)) {
      const heightAtPixel = posY + effH * (0.5 - v);
      const ty = (throat - heightAtPixel - 0.13) / Math.max(0.3, bibHeight - 0.13);
      if (side === FRONT) {
        const tx = ((u - 0.5) * effW) / (chestWidth * 1.15) + 0.5;
        if (tx < 0 || tx > 1) {
          if (dog.pattern === 'merle') return undefined;
          if (name === 'Neck ruff' && Math.abs(tx - 0.5) < 0.64 && ty < 0.94 && ty > 0.1) {
            return maskColour(masks.bib, tx, ty);
          }
          return dog.coat;
        }
        if (ty < -0.12) return dog.coat;
        return maskColour(masks.bib, tx, ty);
      }
      if (flank && edge * effD < 1.15 && ty >= 0) {
        return maskColour(masks.bib, side === 0 ? 1 : 0, ty);
      }
    }

    if (masks && name.startsWith('Front leg ') && masks['shoe' + which]) {
      const grid = masks['shoe' + which];
      if (side === TOP) return dog.coat;
      const hidden = Math.max(0, posY + effH / 2 - bibBottom);
      const py = (v * effH - hidden) / Math.max(0.5, effH - hidden);
      return maskColour(grid, flank ? (side === 0 ? 1 : 0) : side === BACK ? 1 - u : u, side === BOTTOM ? 1 : py);
    }

    return undefined;
  }

  return function resolve(meshInfo, side, x, y, w, h) {
    if (EXCLUDED_MESHES.test(meshInfo.name)) return undefined;
    const hit = projected(meshInfo, side, x, y, w, h) ??
      (hasMarks ? legacyColorAt(marks, meshInfo.name, side, x, y, w, h) : undefined);
    return typeof hit === 'string' && HEX_COLOR.test(hit) ? hit : undefined;
  };
}

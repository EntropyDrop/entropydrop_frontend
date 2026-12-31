import * as THREE from 'three';
import { createVoxelParts } from '../../src/voxel.js';

// Integral texture grids. The proportions between grid lines can vary continuously.
const MODEL_SCALE = 1 / 6;
const HEAD_W = 6;
const HEAD_D = 5;

const BODY = {
  sleek: {
    rearW: 5, rearH: 4, rearD: 10,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 5, paw: 2, headOverlap: 0.5, headLift: 1.8, haunchH: 3,
  },
  oriental: {
    rearW: 4, rearH: 4, rearD: 11,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 6, paw: 1, headOverlap: 0.5, headLift: 2.0, haunchH: 3,
  },
  fluffy: {
    rearW: 5, rearH: 5, rearD: 6,
    maneW: 6, maneH: 5, maneD: 5,
    leg: 5, paw: 2, headOverlap: 0, headLift: 1.3, haunchH: 3,
  },
  chubby: {
    rearW: 6, rearH: 5, rearD: 9,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 4, paw: 2, headOverlap: 0, headLift: 1.0, haunchH: 3,
  },
  munchkin: {
    rearW: 5, rearH: 4, rearD: 10,
    maneW: 0, maneH: 0, maneD: 0,
    leg: 2, paw: 2, headOverlap: 0.5, headLift: 1.5, haunchH: 2,
  },
};

const MUZZLE_SPEC = {
  flat: { w: 3, h: 1, d: 1, yOffset: 1 },
  regular: { w: 3, h: 2, d: 1, yOffset: 0 },
  wedge: { w: 3, h: 2, d: 2, yOffset: 0 },
};

const HEAD_WIDTH = { narrow: .90, standard: 1, wide: 1.10 };
const CHEEK_WIDTH = { slim: 0, round: .25, full: .38 };

// Keep the original cheek width for each breed when set to auto.
const CHARACTER = {
  'orange-tabby': { cheek: .25, sweep: .68, blink: .66, tempo: .96, swish: .93 },
  calico:         { cheek: 0,   sweep: .76, blink: .38, tempo: 1.06, swish: 1.18 },
  tuxedo:         { cheek: 0,   sweep: .61, blink: .54, tempo: 1.10, swish: 1.03 },
  siamese:        { cheek: 0,   sweep: .21, blink: .79, tempo: 1.12, swish: 1.23 },
  ragdoll:        { cheek: .25, sweep: .74, blink: .57, tempo: .84, swish: .76 },
  british:        { cheek: .38, sweep: .15, blink: .43, tempo: .88, swish: .77 },
  scottish:       { cheek: .32, sweep: .24, blink: .61, tempo: .91, swish: .81 },
  american:       { cheek: .25, sweep: .70, blink: .74, tempo: 1.03, swish: .96 },
  bengal:         { cheek: 0,   sweep: .31, blink: .27, tempo: 1.22, swish: 1.31 },
  maine:          { cheek: .33, sweep: .66, blink: .47, tempo: .87, swish: .84 },
  munchkin:       { cheek: 0,   sweep: .72, blink: .70, tempo: 1.16, swish: 1.11 },
  'white-odd':    { cheek: .25, sweep: .78, blink: .33, tempo: .99, swish: 1.07 },
};

const FACE_RIGHT = 0; // +X
const FACE_LEFT = 1;  // -X
const FACE_TOP = 2;   // +Y
const FACE_BOTTOM = 3;
const FACE_FRONT = 4; // +Z
const FACE_BACK = 5;  // -Z

// 6x4 feline front face masks: c = coat, a = accent, w = white/cream
const FACE_MASKS = {
  tabby: [
    'caccac',
    'cccccc',
    'cwwwwc',
    'wwwwww',
  ],
  tuxedo: [
    'cccccc',
    'ccaacc',
    'caaaac',
    'aaaaaa',
  ],
  ragdoll: [
    'aaccaa',
    'aaccaa',
    'acccca',
    'cccccc',
  ],
  point: [
    'caaaac',
    'aaaaaa',
    'aaaaaa',
    'caaaac',
  ],
  calico: [
    'ccwwaa',
    'cwwwaa',
    'wwwwww',
    'wwwwww',
  ],
};

// Five rows leave a clear bridge between the single-texel eyes. The points
// follow the user's two coat colours instead of painting fixed brown patches.
const BICOLOUR_FACE = ['flcclf', 'saccas', 'acccca', 'fccccf', 'cccccc'];

function pointColours(coat, accent) {
  const rgb = hex => hex.slice(1).match(/../g).map(v => parseInt(v, 16));
  const light = rgb(coat), dark = rgb(accent);
  const tint = (r, g, b) => palette('#' + [r, g, b].map((t, i) =>
    clampByte(dark[i] + (light[i] - dark[i]) * t).toString(16).padStart(2, '0')
  ).join(''));
  return {
    seal: palette('#' + dark.map(v => Math.round(v * .76).toString(16).padStart(2, '0')).join('')),
    s: tint(.287, .241, .21),
    f: tint(.62, .535, .497),
    l: tint(.84, .812, .801),
  };
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function hexLuminance(hex) {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi).map((c) => Number.parseInt(c, 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// 6-tone hue-shifted pixel-art ramp: [hi2, hi1, base, mid, sh1, sh2]
function palette(hex) {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi).map((c) => Number.parseInt(c, 16));
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  let shifts;
  if (lum < 0.17) {
    shifts = [
      [28, 29, 35],
      [15, 16, 20],
      [0, 0, 0],
      [-6, -6, -5],
      [-12, -12, -11],
      [-18, -18, -16],
    ];
  } else if (lum > 0.82) {
    shifts = [
      [10, 10, 10],
      [2, 2, 3],
      [-6, -5, -4],
      [-20, -18, -15],
      [-34, -31, -27],
      [-48, -44, -38],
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

function rosette(x, y, seed) {
  const h = hash2d(x, y, seed * 23 + 9);
  if (h < 18) return true;
  if (hash2d(x - 1, y, seed * 23 + 9) < 10 && hash2d(x, y, seed * 37 + 5) < 50) return true;
  return false;
}

// Offset patches wrap from the top onto either flank. Coordinates run from
// nose to tail and across the back (0..1), continuing down either side.
const TUXEDO_PATCHES = [
  [.26, .34, .16, .45],
  [.48, 1.10, .11, .54],
  [.64, -.16, .13, .38],
  [.82, .87, .13, .40],
];

function tuxedoPatch(along, across) {
  return TUXEDO_PATCHES.some(([z, x, rz, rx]) => ((along - z) / rz) ** 2 + ((across - x) / rx) ** 2 <= 1);
}

export function buildCat(cat, { paintOn } = {}) {
  const { box, fittedBox, joint, taperEar } = createVoxelParts(paintOn);
  const model = new THREE.Group();
  model.name = 'VoxelCat';
  model.scale.setScalar(MODEL_SCALE);

  const spec = BODY[cat.body] ?? BODY.sleek;
  const rounded = cat.face === 'ragdoll';
  const HEAD_H = rounded ? 5 : 4;
  const id = cat.preset;
  const character = { ...(CHARACTER[id] ?? CHARACTER.calico) };
  if (Object.hasOwn(CHEEK_WIDTH, cat.cheeks)) character.cheek = CHEEK_WIDTH[cat.cheeks];
  const cheekWidth = rounded ? (cat.cheeks === 'auto' ? .48 : character.cheek * 1.6) : character.cheek;
  // The inset cheek pad rolls against a smaller part of the forepaw.
  if (rounded) character.cheek = cheekWidth * .75;
  const { rearD, maneD, leg, paw, headLift, haunchH } = spec;
  const hasMane = spec.maneW > 0;
  const totalBodyD = rearD + maneD;

  // Chubbiness (bodyScale 70% - 145%): crisp integer voxel girth + smooth fine interpolation.
  const fat = (cat.bodyScale ?? 100) / 100;
  const fatHFactor = 1 + (fat - 1) * 0.50;
  const targetRearW = spec.rearW * fat * (id === 'bengal' ? 0.93 : 1);
  const targetManeW = hasMane ? Math.max(targetRearW + 0.55, (spec.maneW + (id === 'white-odd' ? -0.45 : 0)) * fat) : 0;
  const effRearW = targetRearW;
  const effRearH = spec.rearH * fatHFactor;
  const effManeW = hasMane ? targetManeW : effRearW;
  const effManeH = hasMane ? spec.maneH * fatHFactor : effRearH;

  const coat = palette(cat.coat);
  const accent = palette(cat.accent);
  const cream = palette('#f2ece2');
  const belly = cat.bellyColor ? palette(cat.bellyColor) : cream;
  const paws = cat.pawColor ? palette(cat.pawColor) : cream;
  const snow = palette('#eef0f2');
  const pink = palette('#e6a2a8');
  const cloth = palette(cat.accessoryColor);

  const muzzleSpec = MUZZLE_SPEC[cat.muzzle] ?? MUZZLE_SPEC.regular;
  const pattern = cat.pattern;
  // The calico mask uses viewer coordinates. Only swap the pigmented
  // patches on the face, crown and ears, leaving the blaze and body intact.
  const flipped = pattern === 'calico' && cat.calicoFace === 'flipped';
  const faceLeft = flipped ? accent : coat;
  const faceRight = flipped ? coat : accent;
  const tuxedoBack = pattern === 'tuxedo' && cat.backColor ? palette(cat.backColor) : null;
  // The protruding muzzle and the jawline can differ from each other and
  // from the chest. Keep the old mask when either override is absent.
  const cheekFur = cat.cheekColor ? palette(cat.cheekColor) : null;
  const muzzleFur = cat.muzzleColor ? palette(cat.muzzleColor) : null;
  const markedCheeks = cheekFur && (pattern === 'tabby' || pattern === 'spotted');
  const points = rounded && pattern === 'ragdoll' ? pointColours(cat.coat, cat.accent) : null;
  const coatLum = hexLuminance(cat.coat);
  const darkNose = pattern === 'point' || (pattern === 'solid' && coatLum < 0.45);
  const autoNose = darkNose ? '#231e20' : pattern === 'spotted' ? '#8c4a38' : points ? '#e78991' : '#e4959c';
  const noseColor = cat.nose && cat.nose !== 'auto' ? cat.nose : autoNose;
  const pupilColor = '#141418';
  const eyeLeft = cat.eyes === 'odd' ? '#48a3f0' : cat.eyes;
  const eyeRight = cat.eyes === 'odd' ? '#eca62b' : cat.eyes;

  const legHeight = (leg * cat.legScale) / 100;
  const rear = -Math.floor(totalBodyD / 2);
  const midZ = rear + rearD;
  const front = rear + totalBodyD;

  const bellyDroop = fat > 1 ? Math.min(legHeight * .32, (fat - 1) * 1.35) : 0;
  const rearBottom = legHeight - bellyDroop;
  const rearTop = rearBottom + effRearH;
  const maneBottom = hasMane ? legHeight - 0.5 - bellyDroop : rearBottom;
  const maneTop = hasMane ? maneBottom + effManeH : rearTop;
  const shoulderTop = Math.max(rearTop, maneTop);

  // Keep the neck joint fixed while widening the chest. A small bevel on the
  // chest (below) prevents coplanar side faces where widths happen to coincide.
  const headOverlap = spec.headOverlap + 0.18;
  const headBase = shoulderTop - 4 + headLift + (rounded ? .18 : 0);
  const headTop = headBase + HEAD_H;
  const headRear = front - headOverlap;
  const headFront = headRear + HEAD_D;

  const waistZ = hasMane ? midZ : front - Math.floor(totalBodyD / 2);
  const chestD = front - waistZ;

  function fur(part, seed, earSide = 0) {
    return (side, x, y, cols, rows) => {
      const vertical = side !== FACE_TOP && side !== FACE_BOTTOM;
      const fDist = sideFrontDist(side, x, cols);
      let ramp = coat;
      let ao = 0;

      // The patch layout must span the waist even on long-haired tuxedos.
      if ((!hasMane || tuxedoBack) && (part === 'mane' || part === 'rear')) {
        const offset = part === 'mane' ? 0 : chestD;
        if (fDist >= 0) {
          x = fDist + offset;
          cols = totalBodyD;
        } else if (side === FACE_TOP) {
          y = rows - y - 1 + offset;
          rows = totalBodyD;
        }
      }
      if (part === 'leg' && vertical && y === 0) ao = 1;
      if (part === 'chest' && vertical && y === 0) ao = 1;

      if (pattern === 'tabby') {
        if (part === 'chest') {
          ramp = belly;
        } else if (part === 'mane' || part === 'rear') {
          if (side === FACE_BOTTOM || (side === FACE_FRONT && y >= 1)) {
            ramp = belly;
          } else if (side === FACE_TOP) {
            if (x === Math.floor(cols / 2) || [1,4,6,9].includes(y)) ramp = accent;
          } else if (vertical) {
            if (y >= rows - 1) ramp = belly;
            else if (id === 'american') {
              if (x === 1 || (x === 2 && y === 1) || (x === 3 && y === 0) ||
                  (x === 5 && y === 1) || x === 6 && y !== 1 || x === 7 && y === 1 || x === 9 && y < 2) ramp = accent;
            } else if ((x === 1 && y < rows - 1) || (x === 4 && y < 2) ||
                (x === 6 && y < rows - 2) || (x === 7 && y === rows - 2) || (x === 9 && y < 2)) ramp = accent;
          }
        } else if (part === 'haunch') {
          if (vertical && (y === 1 || x === 1)) ramp = accent;
        } else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y === rows - 1)) ramp = paws;
          else if (vertical && y % 2 === 1) ramp = accent;
        } else if (part === 'tail') {
          if (vertical && y % 2 === 0) ramp = accent;
          else if (side === FACE_TOP) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_TOP && (x === 1 || x === 4 || (y === rows - 1 && (x === 2 || x === 3)))) ramp = accent;
          else if (side === FACE_BOTTOM) ramp = cheekFur ?? cream;
          else if (fDist >= 0 && y >= rows - 1) ramp = cheekFur ?? cream;
          else if (fDist >= 0 && y === 1 && fDist % 2 === 0) ramp = accent;
        } else if (part === 'ear') {
          if (side === FACE_BACK && y === 0) ramp = accent;
        }
      } else if (pattern === 'calico') {
        ramp = snow;
        if (part === 'ear') {
          ramp = earSide < 0 ? faceLeft : faceRight;
        } else if (part === 'tail') {
          ramp = y % 3 === 0 ? accent : (y % 3 === 1 ? coat : snow);
        } else if (part === 'mane' || part === 'rear' || part === 'haunch') {
          // Broad, asymmetric saddles leave uninterrupted white under the belly.
          const d = side === FACE_TOP ? y : x;
          const row = side === FACE_TOP ? 0 : y;
          const black = side === FACE_RIGHT || side === FACE_TOP && x >= cols / 2;
          if (row < rows - 1 && side !== FACE_BOTTOM) {
            if (d <= 2 + (row === 0 ? 1 : 0)) ramp = black ? accent : coat;
            if (d >= 5 + (row === 2 ? 1 : 0) && d < 9) ramp = black ? coat : accent;
          }
        } else if (part === 'head') {
          if (side === FACE_TOP) ramp = x < 2 ? faceLeft : (x > 3 ? faceRight : snow);
          else if (side === FACE_LEFT && y < 2) ramp = faceLeft;
          else if (side === FACE_RIGHT && y < 2) ramp = faceRight;
        } else if (part === 'leg') {
          if (vertical && y < Math.max(1, rows - 2) && hash2d(x, y, seed + side) < 35) {
            ramp = seed % 2 === 0 ? coat : accent;
          }
        }
      } else if (pattern === 'tuxedo') {
        if (part === 'chest') {
          ramp = accent;
        } else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y >= Math.max(1, rows - 2))) ramp = accent;
          else if (tuxedoBack) ramp = tuxedoBack;
        } else if (part === 'haunch' && tuxedoBack) {
          ramp = tuxedoBack;
        } else if (part === 'mane' || part === 'rear') {
          if (side === FACE_BOTTOM || (side === FACE_FRONT && y >= 1)) ramp = accent;
          else if (fDist >= 0 && y >= rows - 1) ramp = accent;
          else if (tuxedoBack) {
            const top = side === FACE_TOP;
            const along = ((top ? y : x) + .5) / totalBodyD;
            const depth = (y + .5) / rows;
            const across = top ? (x + .5) / cols : side === FACE_RIGHT ? 1 + depth : -depth;
            if (!(top || fDist >= 0) || !tuxedoPatch(along, across)) ramp = tuxedoBack;
          }
        } else if (part === 'head') {
          if (cheekFur) {
            // Keep a cap between the ears with a small notch at the brow.
            // The face continues around both temples, below the dark crown.
            if (side === FACE_TOP) {
              if (y === rows - 1 && (x === 2 || x === 3)) ramp = cheekFur;
            } else if (side === FACE_BOTTOM || y > 0 || (fDist >= 0 && fDist < 2)) {
              ramp = cheekFur;
            }
          } else if (side === FACE_BOTTOM) ramp = accent;
          else if (fDist >= 0 && ((fDist <= 1 && y >= 2) || y >= rows - 1)) ramp = accent;
        } else if (part === 'tail' && !tuxedoBack) {
          if (side === FACE_TOP && y === 0) ramp = accent;
        }
      } else if (pattern === 'point') {
        if (part === 'ear' || part === 'tail') {
          ramp = accent;
        } else if (part === 'leg') {
          if (side === FACE_BOTTOM || (vertical && y >= Math.max(1, rows - 3))) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_FRONT) ramp = accent;
          else if (fDist >= 0 && fDist <= 1 && y >= 1) ramp = accent;
        } else if (part === 'mane' || part === 'rear') {
          if (side === FACE_TOP) ao = 1;
        }
      } else if (points) {
        if (part === 'tail') {
          ramp = seed === 85 ? points.seal : seed === 84 ? accent : points.s;
        } else if (part === 'ear') {
          ramp = points.seal;
        } else if (part === 'rear' || part === 'mane') {
          const hind = part === 'rear';
          if (side === FACE_TOP && (hind || y === 0)) ramp = hind && y === 0 ? points.f : points.l;
          if (side === FACE_BACK && y < 3) ramp = y === 0 ? points.f : points.l;
          if (fDist >= 0 && hind && y < (fDist > 2 ? 3 : 2)) ramp = y === 0 && fDist > 3 ? points.f : points.l;
          if (fDist >= 3 && !hind && y === 0) ramp = points.l;
        } else if (part === 'head') {
          if (side === FACE_TOP) {
            if (x === 0 || x === 5) ramp = points.f;
            else if (y < 2 && (x === 1 || x === 4)) ramp = points.l;
          } else if (side === FACE_BACK && y < 2) {
            ramp = x === 0 || x === 5 ? points.f : points.l;
          } else if (fDist >= 0) {
            if (y === 0 || (y === 3 && fDist < 2)) ramp = points.f;
            if (y === 1 || y === 2) ramp = fDist < 2 ? points.s : y === 1 ? points.f : points.l;
          }
        }
      } else if (pattern === 'ragdoll') {
        if (part === 'ear' || part === 'tail') {
          ramp = accent;
        } else if (part === 'rear') {
          const jag = hash2d(x, 0, seed + side) % 2;
          if (side === FACE_TOP || (vertical && side !== FACE_FRONT && y < Math.ceil(rows * 0.55) + jag)) {
            ramp = accent;
          }
        } else if (part === 'mane') {
          if (side === FACE_TOP && y < Math.ceil(rows * 0.5)) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_TOP && (y < rows - 2 || x < 2 || x > 3)) ramp = accent;
          else if (fDist >= 0 && y < 2) ramp = accent;
        }
      } else if (pattern === 'spotted') {
        if (part === 'chest') {
          ramp = belly;
        } else if (part === 'mane' || part === 'rear') {
          if (side === FACE_BOTTOM || (side === FACE_FRONT && y >= 1)) ramp = belly;
          else if (vertical && y >= rows - 1) ramp = belly;
          else if (fDist >= 0 && cols >= 9) {
            const rings = ['.aa...a.a.', 'a..a.a..a.', '.a...aaa..'];
            if (rings[y % 3][x % 10] === 'a') ramp = accent;
          } else if (rosette(x, y, seed + side * 5)) ramp = accent;
        } else if (part === 'haunch' || part === 'leg') {
          if (vertical && rosette(x, y, seed + side * 3)) ramp = accent;
        } else if (part === 'tail') {
          if (vertical && y % 2 === 0) ramp = accent;
          else if (side === FACE_TOP) ramp = accent;
        } else if (part === 'head') {
          if (side === FACE_TOP && (x === 1 || x === 4)) ramp = accent;
          else if (side === FACE_BOTTOM) ramp = cheekFur ?? cream;
          else if (fDist >= 0 && y >= rows - 1) ramp = cheekFur ?? cream;
        } else if (part === 'ear') {
          if (side === FACE_BACK && y === 0) ramp = accent;
        }
      } else if (pattern === 'tortie') {
        const mottle = hash2d(x, y, seed * 17 + side * 9);
        if (mottle < 28) ramp = accent;
        else if (mottle < 40) ramp = cream;
      }

      // The front cheek pixels wrap around the corners onto the side pads.
      if (markedCheeks && part === 'head' && y >= rows - 2 &&
          (side === FACE_FRONT || (fDist >= 0 && fDist < 2))) ramp = cheekFur;
      if (part === 'ear' && id === 'white-odd' && (side !== FACE_FRONT || y === 0)) ao += 2;
      if (id === 'tuxedo' && part === 'mane' && y === 0) ao -= 1;
      return furShade(ramp, x, y, cols, rows, side, seed, ao);
    };
  }

  const headFur = fur('head', 44);
  function paintHead(side, x, y, cols, rows) {
    if (side !== FACE_FRONT) return headFur(side, x, y, cols, rows);

    if (rounded) {
      if (y === 2 && x === 1) return eyeLeft;
      if (y === 2 && x === 4) return eyeRight;
    } else {
      if (y === 1 && x === 0) return eyeLeft;
      if (y === 1 && x === 5) return eyeRight;
      if (y === 1 && (x === 1 || x === 4)) return pupilColor;
    }
    return faceFur(x, y);
  }

  function faceFur(x, y) {
    if (points) {
      const key = BICOLOUR_FACE[y][x];
      const ramp = key === 'a' ? accent : points[key] ?? coat;
      return furShade(ramp, x, y, HEAD_W, HEAD_H, FACE_FRONT, 41, y === 4 ? 1 : 0);
    }
    // Keep all existing pattern masks aligned with the eyes on either face.
    if (rounded) y = Math.max(0, y - 1);
    const mask = FACE_MASKS[pattern];
    let ramp = coat;
    if ((pattern === 'tuxedo' && cheekFur) || (markedCheeks && y >= 2)) {
      ramp = cheekFur;
    } else if (mask) {
      const ch = mask[y][x];
      if (pattern === 'calico') ramp = ch === 'w' ? snow : ch === 'a' ? faceRight : faceLeft;
      else if (ch === 'a') ramp = accent;
      else if (ch === 'w') ramp = cream;
    } else if (pattern === 'spotted') {
      if (y === 0 && (x === 1 || x === 4)) ramp = accent;
      else if (y === 3) ramp = cream;
    } else if (pattern === 'tortie') {
      const m = hash2d(x, y, 73);
      if (m < 30) ramp = accent;
      else if (m < 42) ramp = cream;
    }

    const ao = y === 3 ? 1 : 0;
    return furShade(ramp, x, y, HEAD_W, HEAD_H, FACE_FRONT, 41, ao);
  }

  function paintMuzzle(side, x, y, cols, rows) {
    let ramp = coat;
    if (pattern === 'point') ramp = accent;
    else if (pattern === 'tuxedo') ramp = muzzleFur ?? accent;
    else if (pattern === 'tabby' || pattern === 'spotted') ramp = muzzleFur ?? cream;
    else if (pattern === 'calico') ramp = snow;
    else if (pattern === 'ragdoll') ramp = coat;

    if (side === FACE_FRONT && y === 0 && x === 1) return noseColor;
    if (side === FACE_TOP && y === rows - 1 && x === 1) return noseColor;
    if (muzzleSpec.h > 1 && side === FACE_FRONT && y === 1 && x === 1) return ramp[rounded ? 3 : 4];
    if (rounded && cat.muzzle === 'regular') return ramp[side === FACE_FRONT ? 1 : 2];

    let ao = 0;
    if (side === FACE_BOTTOM) ao = 1;
    const fDist = sideFrontDist(side, x, cols);
    if (fDist === cols - 1 && cols >= 2) ao = 1;
    return furShade(ramp, x, y, cols, rows, side, 17, ao);
  }

  // Root skeletal body rig pivoted at torso base [0, legHeight, 0]
  const bodyRig = joint('BodyRig', [0, legHeight, 0], model);

  // Pivot both halves about the waist. Their small overlap closes the hinge
  // when the back arches. Paws, the head and the tail retain independent roots.
  const loin = joint('LoinRig', [0, 0, waistZ], bodyRig);
  const chest = joint('ChestRig', [0, 0, waistZ], bodyRig);
  const deep = id === 'american' ? .34 : 0;
  const chestWidth = effManeW + (id === 'american' ? .42 : id === 'tuxedo' ? .24 : -.064);
  const bibDepth = hasMane ? (id === 'white-odd' ? .52 : 1.12) :
    THREE.MathUtils.clamp(.32 + (fat - .85) * .75 + deep, .20, 1.04);
  fittedBox(hasMane ? 'Rear torso' : 'Torso',
    [effRearW,effRearH,waistZ-rear+.22], [0,rearBottom-legHeight,rear-waistZ], fur('rear',18), loin);
  fittedBox(hasMane ? 'Fluffy mane' : 'Shoulders',
    [chestWidth,effManeH+deep+.052,chestD+.18], [0,maneBottom-legHeight-deep-.02,-.18], fur('mane',24), chest);
  const crestHeight = rearTop-legHeight;
  // Tucked inside the torso at rest, this small ridge closes the dorsal side of
  // the waist when both end sections pitch away from each other.
  const ridge = joint('SpineRig',[0,crestHeight-.14,waistZ],bodyRig);
  fittedBox('Spine',[Math.min(effRearW,chestWidth)-.08,1.92,3.14],
    [0,-1.92,-1.57],fur('rear',18),ridge);
  const chestBase = maneBottom-legHeight-deep;
  const hasRuff = hasMane && id !== 'white-odd';
  const shortRuff = rounded && hasRuff;
  if (shortRuff) {
    // A broad collar and one lower point leave the short muzzle clear.
    fittedBox('Chest ruff', [Math.min(chestWidth,5.32),2.86,1.22],
      [0,chestBase+.84,chestD-.55],fur('chest',29),chest);
    fittedBox('Ruff point',[3.15,1.56,1.14],
      [0,chestBase+.01,chestD-.35],fur('chest',27),chest);
  } else {
    fittedBox(hasMane ? 'Chest ruff' : 'Chest',
      [Math.min(chestWidth*.83,4.35), Math.min(3.2,effManeH*.70), bibDepth+.55],
      [0,chestBase+(hasMane ? .4 : .06),chestD-.55], fur('chest',29), chest);
  }
  if (hasRuff && !shortRuff) {
    const long = id === 'maine';
    const width = Math.min(chestWidth, long ? 5.3 : 5.5);
    fittedBox('Ruff mantle',[width,1.48,1.85],[0,chestBase+1.55,chestD-.55],fur('chest',30),chest);
    fittedBox('Ruff point',[long ? 2.65 : 2.24,long ? 2.48 : 1.87,1.53],
      [0,chestBase-(long ? .32 : .02),chestD-.13],fur('chest',27),chest);
  }

  // 2. Delicate Articulated Feline Legs & Sculpted Hind Thighs
  const pawPositions = [];
  const frontLegZ = front - 1.3;
  const backLegZ = rear + 1.5;
  const stanceW = Math.min(effRearW, spec.rearW + (effRearW - spec.rearW) * 0.72);
  const wristHeight = Math.min(1.08,legHeight*.43);
  // The shoulder sits inside the rib cage, above the visible part of the
  // leg. A short-legged cat still has a humerus and a radius to fold.
  const exposed = legHeight - wristHeight;
  const inset = Math.min(effManeH - .37, THREE.MathUtils.clamp(3.86 - .48*exposed, 1.48, 3.34));
  const upper = (exposed + inset) * .47;
  const forearm = exposed + inset - upper;
  const pawWidth = paw === 1 ? 1.32 : (id === 'munchkin' ? 1.95 : 1.88);

  // Split on the original UV rows. Very short legs share a painted row
  // between two hinges, but the bones still have distinct lengths.
  const legRows = Math.max(1, Math.round(legHeight+.22));
  const endRows = legRows === 1 ? 1/3 : Math.max(1, Math.round(legRows*.29));
  const thighRows = legRows === 2 ? .5 : endRows;
  const shinRows = legRows - thighRows - endRows;
  const rowStep = (legHeight+.22)/legRows;
  const hip = Math.min(1.24, legHeight*.37);
  const thigh = hip + thighRows*rowStep - .22;
  const shin = shinRows*rowStep;
  const heel = endRows*rowStep;
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    const fx = side * Math.max(1.15, (stanceW - paw) / 2);
    const bx = side * Math.max(1.15, (stanceW - paw) / 2);

    const legF = joint(`LegF${suffix}`, [fx, 0, frontLegZ], bodyRig);
    const shoulder = joint('Shoulder'+suffix, [0, inset, 0], legF);
    const sleeve = fur('leg', 31 + side);
    const rows = Math.max(2, Math.round(legHeight));
    // A newly exposed end at a bent joint inherits the last fur row.
    // Only the actual underside of a paw uses the pad colour.
    const offset = Math.round(upper - inset);
    function sleevePaint(first, last) {
      return (s,x,y,w) => {
        if (s === FACE_BOTTOM) return sleeve(FACE_FRONT,x,last,w,rows);
        if (s === FACE_TOP) return sleeve(FACE_FRONT,x,Math.max(0,first),w,rows);
        return sleeve(s,x,THREE.MathUtils.clamp(first+y,0,rows-2),w,rows);
      };
    }
    fittedBox(`Upper arm ${suffix}`, [pawWidth-.08,upper+.29,1.79],
      [0,-upper-.11,-.92],sleevePaint(-Math.round(inset),Math.max(0,offset-1)),shoulder);
    const elbow = joint(`Elbow${suffix}`,[0,-upper,0],shoulder);
    fittedBox(`Forearm ${suffix}`, [pawWidth-.14,forearm+.32,1.72],
      [0,-forearm-.14,-.88],sleevePaint(offset,rows-2),elbow);
    const wrist = joint(`Wrist${suffix}`, [0,-forearm,0], elbow);
    fittedBox(`Front leg ${suffix}`, [pawWidth,wristHeight+.10,2.04],
      [0,-wristHeight,-.93],(s,x,y,w)=>{
        // The top lip of the mitten is visible above the toes. Sample the
        // sock row around that bevel too, so a pale paw has no dark seam.
        return sleeve(s === FACE_TOP ? FACE_FRONT : s,x,rows-1,w,rows);
      },wrist);

    const legB = joint(`LegB${suffix}`, [bx, 0, backLegZ], bodyRig);
    const femur = joint('Hip'+suffix,[0,hip,0],legB);
    const knee = joint('Knee'+suffix,[0,-thigh,0],femur);
    const hock = joint('Hock'+suffix,[0,-shin,0],knee);
    const hindCoat = fur('leg',39+side);
    function hindPart(parent, name, length, bottom, start, count) {
      const cols = Math.round(pawWidth), n = Math.max(1, Math.round(count));
      box(name+' '+suffix,[cols,n,2],[0,bottom,-.98],(s,x,y,w,h) => {
        if (s === FACE_TOP && parent !== femur) return hindCoat(FACE_FRONT,x,Math.floor(start),w,legRows);
        if (s === FACE_BOTTOM && parent !== hock) return hindCoat(FACE_FRONT,x,Math.ceil(start+count)-1,w,legRows);
        if (s === FACE_TOP || s === FACE_BOTTOM) return hindCoat(s,x,y,w,h);
        return hindCoat(s,x,Math.floor(start+(y+.5)*count/n),w,legRows);
      },parent,[pawWidth/cols,length/n,1.93/2]);
    }
    hindPart(femur,'Thigh',thigh-hip+.22,-thigh,0,thighRows);
    hindPart(knee,'Shin',shin,-shin,thighRows,shinRows);
    hindPart(hock,'Back leg',heel,-heel,legRows-endRows,endRows);
    pawPositions.push([fx, frontLegZ], [bx, backLegZ]);

    const outer = effRearW/2+(cat.body === 'munchkin' ? .31 : .54);
    const inner = Math.max(.24,Math.abs(bx)-pawWidth*.34);
    const haunchBottom = -Math.min(.98,legHeight*.38);
    fittedBox(`Haunch ${suffix}`, [outer-inner,haunchH+.14,cat.body==='munchkin'?2.22:2.8],
      [side*(outer+inner)*.5-bx,haunchBottom,-1.16],fur('haunch',47+side),legB);
  }

  // 3. The 6×4 classic and 6×5 Ragdoll heads share a neck and jaw rig.
  const headPivotY = headBase - legHeight + HEAD_H * 0.42;
  const headPivotZ = headRear + 1.2;
  const headRig = joint('HeadRig', [0, headPivotY, headPivotZ], bodyRig);
  const widthScale = HEAD_WIDTH[cat.head] ?? 1;
  headRig.scale.set(widthScale * (rounded ? 1.04 : 1), rounded ? .96 : 1, 1);
  const headRelBottom = headBase - legHeight - headPivotY;
  const headRelRear = headRear - headPivotZ;
  const headRelFront = headFront - headPivotZ;
  const headRelTop = headTop - legHeight - headPivotY;

  box('Head', [HEAD_W, HEAD_H, HEAD_D], [0, headRelBottom, headRelRear], paintHead, headRig);
  const shortSnout = rounded && cat.muzzle === 'regular';
  box(
    'Muzzle',
    [muzzleSpec.w, muzzleSpec.h, muzzleSpec.d],
    [0, headRelBottom + (shortSnout ? .32 : muzzleSpec.yOffset), headRelFront],
    paintMuzzle,
    headRig,
    shortSnout ? [2.62/3, 1.53/2, .8] : undefined,
  );

  // Both parts retract inside the existing muzzle. An ordinary transform
  // track can reveal them in a GLB without changing a texel of the rest face.
  const mouth = [0, headRelBottom + (shortSnout ? 1.06 : 1.08), headRelFront + (shortSnout ? .33 : muzzleSpec.d - .21)];
  const jaw = joint('JawRig', mouth, headRig);
  jaw.scale.y = .01;
  fittedBox('Open mouth', [1.88, 1.62, .62], [0, -1.62, -.45],
    (face, x, y) => face === FACE_FRONT && !y ? '#451f2b' : '#6a303e', jaw);
  fittedBox('Lower jaw', [1.97, .38, .81], [0, -1.84, -.67],
    () => paintMuzzle(FACE_FRONT, 0, 1, 3, 2), jaw);
  const tongue = joint('TongueRig', mouth, headRig);
  tongue.scale.set(1, .05, .05);
  fittedBox('Tongue', [1, .34, 1.15], [0, -.17, -.12],
    face => face === FACE_TOP ? '#f77b88' : '#d95068', tongue);
  fittedBox('Tongue tip', [.94, .32, .63], [0, -.15, .98],
    face => face === FACE_TOP || face === FACE_FRONT ? '#ff93a0' : '#e56177', tongue);

  // Both faces have their eyes two rows above the chin. Leave enough
  // clearance for a blink to cover the raised glints on the taller face.
  const lids = joint('Eyelids', [0,headRelBottom+3.006,headRelFront+(rounded ? .018 : 0)],headRig);
  lids.scale.y = .0001;
  for (const side of [-1,1]) {
    const suffix = side < 0 ? 'R' : 'L';
    if (rounded) {
      const column = side < 0 ? 1 : 4;
      const lid = box(`Eyelid ${suffix}`,[1,4,1],[side*1.5,-1.015,0],
        (face,x,y) => face === FACE_BOTTOM || y === 3 ? pupilColor : faceFur(column,1),
        lids,[1.01,.254,.035]);
      lid.castShadow = false;
      const glint = fittedBox(`Eye glint ${suffix}`,[.25,.25,.012],
        [side*1.5-.18,headRelBottom+2.6,headRelFront],()=> '#f1f7ff',headRig);
      glint.castShadow = false;
      if (cheekWidth > 0) {
        fittedBox(`Cheek ${suffix}`,[cheekWidth+.66,2.23,4.09],
          [side*(HEAD_W+cheekWidth-.66)/2,headRelBottom+.46,headRelFront-4.10],
          (f,x,y,w,h) => {
            if (!points) return headFur(f,x,y+3,w,HEAD_H);
            return furShade(y === 0 && f !== FACE_BOTTOM ? points.l : coat,x,y,w,h,f,46+side);
          },headRig);
      }
      continue;
    }
    const lid = box(`Eyelid ${suffix}`,[2,6,1],[side*2,-1.012,0],(face,x,y)=>{
      if (face === FACE_BOTTOM || face === FACE_FRONT && y === 5) return pupilColor;
      return paintHead(FACE_FRONT,(side < 0 ? 0 : 4) + x,0,HEAD_W,HEAD_H);
    },lids,[1,1.012/6,.022]);
    lid.castShadow = false;

    // Widen the two middle rows flush with the skull. Continue the original
    // coat around the corners without stretching the eye or the chin stripe.
    const width = character.cheek;
    if (width > 0) {
      const edge = side < 0 ? 0 : HEAD_W - 1;
      fittedBox(`Cheek ${suffix}`, [width, 2, HEAD_D],
        [side * (HEAD_W + width) / 2, headRelBottom + 1, headRelRear],
        (face, x, y) => {
          if (face === FACE_FRONT) return faceFur(edge, y + 1);
          if (face === FACE_BACK) return headFur(face, HEAD_W - 1 - edge, y + 1, HEAD_W, HEAD_H);
          if (face === FACE_TOP || face === FACE_BOTTOM) {
            const top = face === FACE_TOP;
            const fromFront = top ? HEAD_D - 1 - y : y;
            const col = side < 0 ? HEAD_D - 1 - fromFront : fromFront;
            return headFur(side < 0 ? FACE_LEFT : FACE_RIGHT, col, top ? 1 : 2, HEAD_D, HEAD_H);
          }
          return headFur(face, x, y + 1, HEAD_D, HEAD_H);
        }, headRig);
    }
  }

  // 4. Five Articulated Feline Ear Styles
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'R' : 'L';
    const earFur = fur('ear', 68 + side, side);
    const folded = cat.ears === 'folded', round = cat.ears === 'curled';
    const pointed = rounded && cat.ears === 'pointed';
    const inset = pointed ? .19 : folded || round ? .2 : .25;
    const z = folded ? headRelFront - 1.27 : headRelRear + (pointed ? 3.2 : round ? 2.2 : cat.ears === 'tufted' ? 2 : 2.1);
    // Recess the hinge while keeping the top of the ear at its original height.
    const hingeDepth = pointed ? .48 : .45;
    const earAnim = joint(`Ear${suffix}`, [side * (pointed ? 1.775 : 1.84), headRelTop - hingeDepth, z], headRig);
    const earPose = joint(`EarPose${suffix}`, [0, hingeDepth - inset, 0], earAnim);
    const innerEar = (face, x, y, cols, rows) => {
      const isInnerCol = side < 0 ? x === cols - 1 : x === 0;
      if (face === FACE_FRONT && isInnerCol && y > 0 && pattern !== 'point') {
        return furShade(pink, x, y, cols, rows, face, 9);
      }
      return earFur(face, x, y, cols, rows);
    };

    // Preserve the ear's texel rows above the seam. A fur-coloured
    // extension turns with it and narrows to a buried 0.8 x 0.4 base.
    function earBase(name, width, top, depth, x, back, paint) {
      const rim = pointed ? .015 : folded ? .18 : .32;
      const bottom = -.36;
      const rows = pointed ? 5 : Math.round(top);
      const upper = box(`${name} ${suffix}`, [2, rows, 1], [x, rim, back], paint, earPose,
        [width / 2, (top - rim) / rows, depth]);
      const root = fittedBox(`Ear root ${suffix}`, [width, rim - bottom, depth], [x, bottom, back], earFur, earPose);
      if (paintOn) return upper;
      // Both halves share the same outer corner, set in from the temple.
      for (const mesh of [upper, root]) {
        const p = mesh.geometry.attributes.position;
        const edge = (side * .84 - x) / mesh.scale.x;
        for (let i = 0; i < p.count; ++i) {
          const lower = p.getY(i) < 0;
          if (mesh === root && lower) {
            p.setX(i, p.getX(i) * .8 / width);
            p.setZ(i, p.getZ(i) * .4 / depth);
          } else if ((mesh === root || lower) && side * p.getX(i) > 0) {
            p.setX(i, edge);
          }
        }
        mesh.geometry.computeVertexNormals();
      }
      return upper;
    }

    if (pointed) {
      earPose.rotation.set(-.04,side*.12,-side*.123,'YXZ');
      const base = earBase('Ear base',2.29,1.435,1.38,0,-.69,(f,x,y,w,h) => {
        if (!points) return innerEar(f,x,y,w,h);
        if (f !== FACE_FRONT) return points.seal[2];
        if (!y) return points.seal[1];
        return x === (side < 0 ? 1 : 0) ? '#d8958d' : accent[2];
      });
      const tip = fittedBox(`Ear tip ${suffix}`,[1.145,.88,1.33],[side*.5365,1.42,-.65],earFur,earPose);
      // Taper only the free inner corners. The lower seam still matches
      // the buried ear root at every angle.
      if (!paintOn) for (const part of [base,tip]) {
        const p = part.geometry.attributes.position;
        for (let i=0; i<p.count; i++) {
          if (p.getY(i)>0 && side*p.getX(i)<0) p.setX(i,p.getX(i)+side*(part===tip ? .23 : .35));
        }
        part.geometry.computeVertexNormals();
      }
    } else if (folded) {
      earPose.rotation.set(-.08, side * .2, -side * .29, 'YXZ');
      // One short flap follows the brow, with a single texel across the
      // taper so the diagonal of the two triangles never breaks the colour.
      const crease = [-side * .12, 1.17, .6];
      earBase('Ear fold', 1.96, crease[1], 1.4, crease[0], -.8, earFur);
      const tip = joint(`EarTip${suffix}`, crease, earPose);
      tip.rotation.x = .84;
      const flap = box(`Folded tip ${suffix}`, [1, 1, 1], [0, -.33, 0], earFur, tip, [1.92, .33, 1.17]);
      taperEar(flap, .35, side * .14);
    } else if (round) {
      earPose.rotation.z = -side * 0.18;
      earPose.rotation.y = side * 0.16;
      const rise = id === 'british' ? 1.33 : 1.56;
      earBase('Round ear', 2, rise, 1.24, 0, -.62,
        (s,x,y,w,h)=>s===FACE_FRONT && x===(side<0?1:0) ? pink[2] : innerEar(s,x,y,w,h));
      fittedBox(`Round crown ${suffix}`,[1.24,.54,1.09],[side*.08,rise-.04,-.53],earFur,earPose);
    } else if (cat.ears === 'big-pointed') {
      earPose.rotation.z = -side * 0.24;
      earPose.rotation.y = side * 0.20;
      earBase('Big ear base', 2.32, 2.32, 1.07, 0, -.52,
        (s,x,y,w,h)=>s===FACE_FRONT && y>0 && x===(side<0?1:0) ? '#985f5b' : innerEar(s,x,y,w,h));
      fittedBox(`Big ear tip ${suffix}`, [1.2, .93, 1.02], [side * 0.45, 2.27, -0.5], earFur, earPose);
    } else if (cat.ears === 'tufted') {
      earPose.rotation.z = -side * 0.18;
      earPose.rotation.y = side * 0.18;
      earBase('Tufted base', 2, 3, 1, 0, -.5, innerEar);
      box(`Ear peak ${suffix}`, [1, 1, 1], [side * 0.45, 3, -0.5], earFur, earPose);
      fittedBox(`Lynx tuft ${suffix}`, [.57, 1.04, .69], [side * 0.65, 3.85, -0.34], (s, x, y, c, r) => furShade(accent, x, y, c, r, s, 91), earPose);
    } else {
      earPose.rotation.z = -side * 0.15;
      earPose.rotation.y = side * 0.16;
      const rise = id === 'bengal' ? 1.52 : id === 'tuxedo' ? 1.82 : id === 'ragdoll' ? 1.54 : 1.65;
      const spread = id === 'ragdoll' || id === 'american' ? 2.31 : 2.17;
      earBase('Ear base', spread, rise, 1.18, 0, -.58, innerEar);
      fittedBox(`Ear tip ${suffix}`, [1.02,.85,1.02], [side*.35,rise-.045,-.5], earFur, earPose);
    }
  }

  // Split the original tail at texel boundaries. The pieces meet at face
  // centres and sample their original rows, including the stripes at bends.
  const tailY = rearTop - 1.1 - legHeight;
  const tailRig = joint('TailRig', [0, tailY, rear+.28], bodyRig);
  const tailPose = joint('TailPose', [0, 0, 0], tailRig);

  function links(parent, name, size, bottom, back, seed, sections) {
    const [width, height, depth] = size;
    const paint = fur('tail', seed);
    let taken = 0, pivot = bottom;
    for (const [hinge, length] of sections) {
      if (hinge) parent = joint(hinge, [0, pivot, 0], parent);
      const start = height - taken - length;
      box(hinge ? name + ' ' + hinge : name, [width, length, depth],
        [0, hinge ? 0 : bottom, back], (face, x, y, cols, rows) => {
          if (face === FACE_TOP || face === FACE_BOTTOM) return paint(face,x,y,cols,rows);
          return paint(face,x,y+start,cols,height);
        }, parent);
      taken += length;
      pivot = (hinge ? 0 : bottom) + length;
    }
    return parent;
  }

  if (cat.tail === 'high' || cat.tail === 'curved' || cat.tail === 'fluffy') {
    const plume = cat.tail === 'fluffy';
    const curved = cat.tail === 'curved';
    const height = cat.tail === 'high' ? 5 : 4;
    const width = plume ? 2 : 1;
    if (curved) tailPose.position.y = -.2;
    tailPose.rotation.set(-Math.PI * (curved ? .62 : plume ? .25 : .22), 0, character.sweep, 'XZY');
    const lower = links(tailPose, curved ? 'Tail lower' : plume ? 'Plume base' : 'Tail stem',
      [width, height, width], curved ? -.2 : -.3, -width/2, curved ? 85 : plume ? 83 : 81,
      [[null, 2], ['TailLow', height - 3], ['TailMid', 1]]);
    const tipRig = joint('TailTipRig', [0, curved ? .8 : .7, 0], lower);
    const tipPose = joint('TailTipPose', [0, 0, 0], tipRig);
    if (plume) {
      tipPose.rotation.set(Math.PI*.22,0,id==='maine' ? -.15 : -.32);
      const size = id==='maine' ? 2.52 : id==='ragdoll' ? 2.33 : 1.76;
      fittedBox('Plume top',[size,2.87,size],[0,-.21,-size/2],fur('tail',84),tipPose);
      const end = joint('TailEnd', [0, 2.61, 0], tipPose);
      fittedBox('Plume end',[size*.69,1.31,size*.69],[0,0,-size*.345],fur('tail',85),end);
    } else {
      tipPose.rotation.set(Math.PI * (curved ? .44 : .34), 0, curved ? 0 : -.37);
      links(tipPose, curved ? 'Tail tip' : 'Tail hook', [1, curved ? 4 : 3, 1], -.2, -.5,
        curved ? 86 : 82, [[null, 2], ['TailEnd', curved ? 2 : 1]]);
    }
  } else if (cat.tail === 'bob') {
    tailPose.position.y = .1;
    tailPose.rotation.x = -Math.PI * .24;
    links(tailPose, 'Bob tail', [2, 2, 2], -.4, -1, 87, [[null, 1], ['TailEnd', 1]]);
  } else {
    const stem = links(tailPose, 'Curl stem', [2, 4, 1], -.5, -.8, 88,
      [[null, 2], ['TailMid', 2]]);
    const end = joint('TailEnd', [0, 1.7, 0], stem);
    box('Curl arc', [2, 1, 3], [0, 0, -.8], fur('tail', 89), end);
  }

  // 6. Cat Accessories (Bell Collar, Bow Tie, Bandana attached to BodyRig)
  if (cat.accessory !== 'none') {
    const neckwear = joint('Neckwear',[0,0,0],bodyRig);
    // Sink the back of the band into the shoulders. A thick ruff pushes
    // the charm forward but never widens the band beyond the jaw.
    const neckW = Math.min(HEAD_W * headRig.scale.x, chestWidth - .06);
    const collarY = headBase - legHeight - .82;
    const collarZ = front - .72;
    const frontCharmZ = front + (shortRuff ? .79 : hasRuff ? 1.4 : bibDepth);
    const fabric = (side, x, y, cols, rows) => furShade(cloth, x, y, cols, rows, side, 9);
    const bellGold = palette('#f2c43d');
    fittedBox('Collar', [neckW, .72, frontCharmZ + .18 - collarZ], [0, collarY, collarZ], fabric, neckwear);
    if (cat.accessory === 'bell') {
      box('Bell', [1, 1, 1], [0, collarY - .8, frontCharmZ], (s, x, y, c, r) =>
        s === FACE_FRONT ? '#f8d862' : furShade(bellGold, x, y, c, r, s, 5), neckwear);
    } else if (cat.accessory === 'bowtie') {
      box('Bow knot', [1, 1, 1], [0, collarY - .73, frontCharmZ + .1], () => cloth[4], neckwear);
      fittedBox('Bow left', [1, 1.6, .88], [-1, collarY - 1.03, frontCharmZ], fabric, neckwear);
      fittedBox('Bow right', [1, 1.6, .88], [1, collarY - 1.03, frontCharmZ], fabric, neckwear);
    } else if (cat.accessory === 'bandana') {
      // On short legs shorten the scarf instead of lifting it into the chin.
      const width = Math.min(4, neckW * .84);
      const height = Math.min(1.9, collarY + legHeight - .15);
      fittedBox('Bandana', [width, height / 2 + .1, .72], [0, collarY - height / 2, frontCharmZ], fabric, neckwear);
      fittedBox('Bandana tip', [width / 2, height / 2, .72], [0, collarY - height, frontCharmZ], fabric, neckwear);
    }
  }

  if (paintOn) return paintOn;
  model.userData = {
    ...cat,
    paws: pawPositions.map(([px, pz]) => [px * MODEL_SCALE, pz * MODEL_SCALE]),
    rigMeta: {
      legHeight, upper, forearm, inset, hip, thigh, shin, heel, wristHeight, pawWidth, rearWidth:effRearW, character,
      frontLegZ,
      backLegZ,
      ears: cat.ears,
      tail: cat.tail,
      bodyRestY: legHeight,
    },
  };

  return model;
}

export function disposeCat(model) {
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.geometry.dispose();
    part.material.map.dispose();
    part.material.dispose();
  });
}

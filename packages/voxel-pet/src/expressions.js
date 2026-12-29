import * as THREE from 'three';

export const EXPRESSION_OPTIONS = [
  ['auto', '自动', 'expr-auto'],
  ['normal', '默认', 'expr-normal'],
  ['happy', '开心', 'expr-happy'],
  ['grin', '眯眯笑', 'expr-grin'],
  ['sparkle', '星星眼', 'expr-sparkle'],
  ['love', '爱心眼', 'expr-love'],
  ['wink', '眨眼杀', 'expr-wink'],
  ['teary', '委屈汪汪', 'expr-teary'],
  ['angry', '炸毛生气', 'expr-angry'],
  ['dizzy', '晕晕', 'expr-dizzy'],
  ['shy', '害羞脸红', 'expr-shy'],
  ['surprised', '惊讶', 'expr-surprised'],
  ['sleepy', '困倦', 'expr-sleepy'],
  ['smug', '傲娇半眯', 'expr-smug'],
];

const VALID_MODES = new Set(EXPRESSION_OPTIONS.map(([id]) => id));

// Keep the original eyelids for actions whose timing depends on closing
// and reopening the eyes. An expression decal sits in front of both lids.
const DOG_AUTO_MAP = {
  happy: 'happy',
  belly: 'happy',
  pant: 'happy',
  beg: 'teary',
  hug: 'love',
  shake: 'wink',
  bow: 'sparkle',
  dig: 'sparkle',
  eat: 'grin',
  scratch: 'grin',
  shakeoff: 'normal',
  sneeze: 'normal',
  bark: 'angry',
  guilty: 'shy',
  playdead: 'normal',
  spin: 'dizzy',
  tilt: 'surprised',
  sniff: 'surprised',
  grab: 'surprised',
  sleep: 'sleepy',
  howl: 'normal',
  walk: 'normal',
  run: 'happy',
  sit: 'normal',
  roll: 'happy',
  none: 'normal',
};

const CAT_AUTO_MAP = {
  grab: 'surprised',
  knead: 'happy',
  groom: 'normal',
  stretch: 'normal',
  listen: 'surprised',
  shake: 'wink',
  bat: 'sparkle',
  yawn: 'normal',
  roll: 'happy',
  stalk: 'normal',
  happy: 'love',
  sleep: 'sleepy',
  loaf: 'sleepy',
  sit: 'smug',
  walk: 'normal',
  run: 'happy',
  none: 'normal',
};

const BLUSH_EXPRESSIONS = new Set(['happy', 'grin', 'love', 'wink', 'shy', 'teary']);

export function resolveAutoExpression(petKind, animName, context = {}) {
  const cat = petKind === 'cat';
  const anim = typeof animName === 'string' ? animName : 'none';
  if (anim === 'idle') {
    // A dog's proximity sensor can play a gesture while the selected
    // action stays idle. Treat it as an interaction so it shares the dwell.
    const action = context?.activeAction;
    if (!cat && typeof action === 'string' && action !== 'none' && Object.hasOwn(DOG_AUTO_MAP, action)) {
      return DOG_AUTO_MAP[action];
    }
    const rub = Number(context?.rub ?? 0);
    if (rub > 0.65) return 'love';
    if (context?.nuzzle || rub > 0.25) return 'happy';
    if (context?.sniff) return 'surprised';
    return 'normal';
  }
  const map = cat ? CAT_AUTO_MAP : DOG_AUTO_MAP;
  return Object.hasOwn(map, anim) ? map[anim] : 'normal';
}

// ---------- Color Utilities ----------

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function parseColor(value, fallback = [180, 140, 100]) {
  if (Array.isArray(value) && value.length >= 3) {
    return [clampByte(value[0]), clampByte(value[1]), clampByte(value[2])];
  }
  if (typeof value !== 'string') return [...fallback];
  const s = value.trim();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 6) {
      return [
        Number.parseInt(hex.slice(0, 2), 16) || 0,
        Number.parseInt(hex.slice(2, 4), 16) || 0,
        Number.parseInt(hex.slice(4, 6), 16) || 0,
      ];
    }
    if (hex.length === 3) {
      return [
        Number.parseInt(hex[0] + hex[0], 16) || 0,
        Number.parseInt(hex[1] + hex[1], 16) || 0,
        Number.parseInt(hex[2] + hex[2], 16) || 0,
      ];
    }
  }
  const nums = s.match(/\d+(\.\d+)?/g);
  if (nums && nums.length >= 3) {
    return [clampByte(Number(nums[0])), clampByte(Number(nums[1])), clampByte(Number(nums[2]))];
  }
  return [...fallback];
}

function rgbLuminance([r, g, b]) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function mixRgb(a, b, t) {
  return [
    clampByte(a[0] + (b[0] - a[0]) * t),
    clampByte(a[1] + (b[1] - a[1]) * t),
    clampByte(a[2] + (b[2] - a[2]) * t),
  ];
}

function averageRgb(...colors) {
  const valid = colors.filter(Boolean);
  if (!valid.length) return [180, 140, 100];
  let r = 0;
  let g = 0;
  let b = 0;
  for (const c of valid) {
    r += c[0];
    g += c[1];
    b += c[2];
  }
  return [clampByte(r / valid.length), clampByte(g / valid.length), clampByte(b / valid.length)];
}

function createCanvasElement(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  const pixels = [];
  const ctx = {
    fillStyle: '',
    clearRect() {
      pixels.length = 0;
    },
    fillRect(x, y, w, h) {
      for (let j = y; j < y + h; ++j)
        for (let i = x; i < x + w; ++i) (pixels[j] ??= [])[i] = this.fillStyle;
    },
  };
  return { width, height, pixels, getContext: () => ctx };
}

// ---------- Live Head Pixel & Palette Sampling ----------

function readHeadFrontGrid(head) {
  const image = head?.material?.map?.image;
  const params = head?.geometry?.parameters;
  if (!image || !params) return null;
  const { width, height, depth } = params;
  const left = Math.max(width, depth) + 3;
  const top = Math.max(height, depth) + 3;

  // Browser real 2D canvas path
  try {
    const ctx = typeof image.getContext === 'function' ? image.getContext('2d') : null;
    if (ctx && typeof ctx.getImageData === 'function') {
      const img = ctx.getImageData(left, top, width, height).data;
      const grid = [];
      for (let y = 0; y < height; y++) {
        const row = [];
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          row.push([img[i], img[i + 1], img[i + 2]]);
        }
        grid.push(row);
      }
      return grid;
    }
  } catch {
    // Fall back cleanly if canvas is unavailable or tainted.
  }

  // Node unit-test mock canvas path (records canvas.pixels[py][px])
  if (Array.isArray(image.pixels)) {
    const grid = [];
    for (let y = 0; y < height; y++) {
      const srcRow = image.pixels[top + y];
      if (!Array.isArray(srcRow)) return null;
      const row = [];
      for (let x = 0; x < width; x++) {
        const raw = srcRow[left + x];
        if (raw == null) return null;
        row.push(parseColor(raw));
      }
      grid.push(row);
    }
    return grid;
  }

  return null;
}

function fallbackEyePalette(petKind, options, side) {
  const coat = parseColor(options?.coat ?? '#d4883e');
  const accent = parseColor(options?.accent ?? '#eef0f2');
  const pattern = options?.pattern ?? 'solid';
  const snow = [238, 240, 242];
  let outer = coat;
  let inner = coat;
  let cheek = coat;

  if (petKind === 'cat') {
    if (pattern === 'point' || pattern === 'ragdoll') {
      outer = accent;
      inner = accent;
      cheek = pattern === 'point' ? accent : coat;
    } else if (pattern === 'calico') {
      if (side < 0) {
        outer = coat;
        inner = snow;
      } else {
        outer = accent;
        inner = accent;
      }
      cheek = snow;
    }
    const rawEyes = options?.eyes ?? '#eca62b';
    const irisHex = rawEyes === 'odd' ? (side < 0 ? '#48a3f0' : '#eca62b') : rawEyes;
    return { outer, inner, cheek, iris: parseColor(irisHex, [236, 166, 43]) };
  }

  if (pattern === 'patches' && side < 0) {
    outer = accent;
    inner = accent;
    cheek = accent;
  } else if (pattern === 'husky') {
    cheek = accent;
  }
  const irisHex =
    side > 0 && options?.eyeMode === 'split'
      ? (options?.leftEye ?? options?.eyes ?? '#3b87d9')
      : (options?.eyes ?? '#151519');
  return { outer, inner, cheek, iris: parseColor(irisHex, [21, 21, 25]) };
}

function sampleHeadPalette(model, petKind, options) {
  const head = model?.getObjectByName?.('Head');
  const grid = readHeadFrontGrid(head);
  const pattern = options?.pattern ?? model?.userData?.pattern ?? 'solid';

  function sampleSide(side) {
    const fb = fallbackEyePalette(petKind, options ?? model?.userData, side);
    if (!grid) return fb;

    const outerX = side < 0 ? 0 : 5;
    const innerX = side < 0 ? 1 : 4;
    const bridgeX = side < 0 ? 2 : 3;
    const px = (x, y) => grid[y]?.[x] ?? null;

    if (petKind === 'cat') {
      if (grid.length === 5) {
        return {
          single: true,
          iris: px(innerX, 2) ?? fb.iris,
          outer: px(outerX, 2) ?? fb.outer,
          inner: px(innerX, 1) ?? fb.inner,
          cheek: px(outerX, 3) ?? fb.cheek,
        };
      }
      // The classic cat paints two eye cells on the second row.
      const iris = px(outerX, 1) ?? fb.iris;
      let outer;
      let inner;
      if (pattern === 'tabby' || pattern === 'spotted') {
        const coatTone = averageRgb(px(outerX, 0), px(bridgeX, 1));
        outer = coatTone;
        inner = coatTone;
      } else if (pattern === 'point') {
        const maskTone = averageRgb(px(innerX, 0), px(outerX, 2));
        outer = maskTone;
        inner = maskTone;
      } else if (pattern === 'calico') {
        outer = px(outerX, 0) ?? fb.outer;
        inner = side < 0 ? (px(bridgeX, 1) ?? fb.inner) : (px(innerX, 0) ?? fb.inner);
      } else {
        outer = px(outerX, 0) ?? fb.outer;
        inner = px(innerX, 0) ?? outer;
      }
      const cheek = px(outerX, 2) ?? outer;
      return { outer, inner, cheek, iris };
    }

    // Dog Head is 6x5; eyes are on row y = 2 (sclera at outerX, iris at innerX).
    const iris = px(innerX, 2) ?? fb.iris;
    let outer;
    let inner;
    if (pattern === 'shiba' || pattern === 'points' || pattern === 'brindle') {
      const coatTone = averageRgb(px(outerX, 1), px(bridgeX, 2));
      outer = coatTone;
      inner = coatTone;
    } else if (pattern === 'husky') {
      const maskTone = averageRgb(px(outerX, 1), px(innerX, 0));
      outer = maskTone;
      inner = maskTone;
    } else if (pattern === 'mask' || pattern === 'saddle') {
      const coatTone = averageRgb(px(outerX, 3), px(bridgeX, 2));
      outer = coatTone;
      inner = coatTone;
    } else if (pattern === 'spots') {
      const coatTone = averageRgb(px(bridgeX, 2), px(outerX, 0));
      outer = coatTone;
      inner = coatTone;
    } else if (pattern === 'merle') {
      const coatTone = averageRgb(px(outerX, 3), side > 0 ? px(innerX, 1) : px(outerX, 3));
      outer = coatTone;
      inner = coatTone;
    } else {
      outer = px(outerX, 1) ?? fb.outer;
      inner = px(innerX, 1) ?? outer;
    }
    const cheek = px(outerX, 3) ?? outer;
    return { outer, inner, cheek, iris, brow: px(outerX, 1), innerBrow: px(innerX, 1) };
  }

  return {
    right: sampleSide(-1), // viewer's left (pet's anatomical right)
    left: sampleSide(1),   // viewer's right (pet's anatomical left)
  };
}

// Read each row from the ear towards the nose. "=" samples the original
// eye pair, "o" and "p" its outer and inner colours, "." is fur. The top
// row stays transparent except where a symbol needs one higher step.
// A single mark spans half a voxel. Two rows cover the original two
// eye texels, with one transparent brow row for the tall silhouettes.
const OPEN = ['====', '===='];
const SMILE = ['.##.', '#..#'];
const REST = ['....', '####'];
const HEART = ['.h.h', '.hhh', '..h.'];
const POSES = {
  happy:     [SMILE, ['..#.', '.#.#']],
  grin:      [['.#..', '..#.', '.#..'], ['..#.', '...#', '..#.']],
  sparkle:   [['==+=', '===='], ['..+.', 'o+++', 'op+p']],
  love:      [HEART, HEART],
  wink:      [SMILE, OPEN],
  teary:     [['====', '===='], ['..==', '====']],
  // Cut into the white of the eye. Drawing only over a dark iris
  // leaves a dark-masked dog's gaze almost unchanged.
  angry:     [['##..', 'o##.', 'oop#'], ['##..', '###.', '.pp#']],
  dizzy:     [['.#.#', '..#.', '.#.#'], ['#.#.', '.#..', '#.#.']],
  shy:       [['.===', '.==='], ['....', '====']],
  surprised: [['oooo', 'oopo'], ['oopo', 'oopo']],
  sleepy:    [REST, ['....', '..##']],
  smug:      [['....', '===='], REST],
};

const TEAR = [126, 196, 232];
function tile(cols, rows) {
  const canvas = createCanvasElement(cols, rows);
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  function put(x, y, rgb) {
    ctx.fillStyle = `rgb(${rgb.join(',')})`;
    ctx.fillRect(x, y, 1, 1);
  }
  function clear() {
    if (ctx.clearRect) ctx.clearRect(0, 0, cols, rows);
    else if (Array.isArray(canvas.pixels)) canvas.pixels.length = 0;
  }
  return { map, put, clear };
}

function paintEye(eye, expr, frame, cat) {
  const { side, surface, palette } = eye;
  const { iris } = palette;
  let { outer, inner } = palette;
  const lightInk = rgbLuminance(averageRgb(outer, inner)) < .48;
  const ink = lightInk ? [245, 241, 232] : [22, 20, 26];
  // The outer cell of a single-texel eye is a coat marking. Keep its
  // colour through open-eye expressions instead of growing a second iris.
  const outerColor = palette.single ? outer : cat ? iris : [255, 255, 255];
  const pupil = cat && !palette.single ? [20, 20, 24] : iris;
  // Keep the single gold glint distinct on pale and yellow irises.
  const lightPupil = rgbLuminance(pupil) > .57;
  const colors = {
    '#': ink, o: outerColor, p: pupil,
    '+': lightPupil ? [133, 65, 16] : [255, 207, 67],
    h: frame ? [255, 127, 146] : [222, 42, 89],
  };
  if (expr === 'surprised' && (palette.single || Math.abs(rgbLuminance(outerColor) - rgbLuminance(pupil)) < .25)) {
    colors.o = cat ? [241, 247, 255] : [45, 42, 53];
  }

  if (cat && expr === 'angry') {
    colors['#'] = lightInk ? [227, 206, 180] : pupil;
    colors['.'] = lightInk ? pupil : inner;
  } else if (expr === 'angry') {
    // Use the actual fur under this brow, including asymmetrical patches.
    // The lighter line still needs contrast against the white sclera.
    outer = palette.brow ?? outer;
    inner = palette.innerBrow ?? inner;
    const darkBrow = rgbLuminance(outer) < .39;
    colors['#'] = darkBrow ? [183, 177, 171] : [22, 20, 26];
    if (rgbLuminance(pupil) > .75) colors.o = darkBrow ? [45, 42, 53] : [116, 129, 142];
  }
  const mask = cat && expr === 'angry' ? GLARE[frame]
    : frame === 'blink' ? (expr === 'angry' ? POSES.angry[1] : REST)
    : palette.single && SINGLE_EYE[expr] ? SINGLE_EYE[expr][frame]
    : expr === 'wink' && side < 0 ? OPEN : POSES[expr][frame];
  // For a wink the other eye (and its original 3D glint) stays untouched.
  eye.mesh.visible = mask !== OPEN;
  surface.clear();
  const top = 3 - mask.length;
  for (let y = 0; y < mask.length; ++y) {
    for (let u = 0; u < 4; ++u) {
      const x = side < 0 ? u : 3 - u;
      const symbol = mask[y][u];
      if (top + y === 0 && symbol === '.') continue;
      let pixel = colors[symbol];
      if (symbol === '.' && !pixel) pixel = u < 2 ? outer : inner;
      if (symbol === '=') pixel = u < 2 ? outerColor : pupil;
      surface.put(x, y + top, pixel);
    }
  }
  surface.map.needsUpdate = true;
}

const CUES = {
  question: ['.##.', '...#', '..#.', '....', '..#.'],
  bang:     ['..#.', '..#.', '..#.', '....', '..#.'],
  sleep:    ['....', '####', '..#.', '.#..', '####'],
};
function makeCue(pattern) {
  const { map, put } = tile(pattern[0].length, pattern.length);
  const color = [255, 255, 255];
  pattern.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '#') put(x, y, color);
  });
  return map;
}

// Seconds on the key pose, then seconds on the brief accent. A blink
// takes the place of an accent so the two never play back to back.
const MIN_HOLD = 3;
const INTERACTION_DWELL = .25;
const BLINK_DURATION = .18;
const BEATS = {
  sparkle: [3.35, .22],
  love: [3.55, .32],
  wink: [3.4, .55],
  dizzy: [MIN_HOLD, .45],
  teary: [3.65, .5],
  sleepy: [3.8, .86],
  smug: [3.6, .16],
};
const SLOW_BEAT = [3.5, .32];
// A cat holds the slant for 3.74 seconds. The short squeeze retains the
// angled eyebrows even when the underlying idle animation blinks.
const CAT_SCOWL = [3.74, .16];
// Keep a one-step gap under the inner brow. Otherwise it merges into
// the pupil at thumbnail size. Read from the ear towards the nose.
const GLARE = [['##..', 'o##.', 'oop#'], ['##..', '.##.', 'op##']];
const SINGLE_EYE = {
  teary:     [['..pp','..pp'], ['..p.','..pp']],
  shy:       [['...p','..pp'], ['....','..pp']],
  surprised: [['.ooo','.opo'], ['.opo','.opo']],
};
const OPEN_EYES = new Set(['sparkle', 'love', 'teary', 'shy', 'surprised', 'smug', 'angry']);
const BLINK_ACTIONS = new Set(['idle', 'sit', 'walk', 'run', 'happy']);

function plane(name, parent, width, height, map, lit = true) {
  const material = lit
    ? new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, map, alphaTest: .5 })
    : new THREE.MeshBasicMaterial({ map, alphaTest: .5, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.name = name;
  mesh.receiveShadow = lit;
  parent.add(mesh);
  return mesh;
}

function buildOverlay(model, group, cat) {
  const rig = model?.getObjectByName?.('HeadRig');
  const head = rig?.getObjectByName('Head');
  if (!head?.geometry?.parameters) return null;
  const { width, height, depth } = head.geometry.parameters;
  const top = head.position.y + height / 2;
  const front = head.position.z + depth / 2;
  // Both species place the top of the eyes three rows above the chin.
  const eyeTop = head.position.y - height / 2 + 3;
  const beard = !cat && !!rig.getObjectByName('Beard R');
  const eyes = [-1, 1].map(side => {
    const id = side < 0 ? 'R' : 'L';
    const surface = tile(4, 3);
    const mesh = plane('ExpressionEye' + id, group, 2, 1.5, surface.map);
    mesh.position.set(side * 2, eyeTop - .25, front + (cat && height === 4 ? .035 : .105));
    const cheek = tile(1, 1);
    // One original cheek texel. A wire beard leaves just half its height.
    const cheekHeight = beard ? .5 : 1;
    const blush = plane('ExpressionBlush' + id, group, 1, cheekHeight, cheek.map);
    blush.position.set(side * 2.5, eyeTop - 1 - cheekHeight / 2, front + .005);
    return { side, surface, mesh, cheek, blush, y: mesh.position.y, cheekY: blush.position.y };
  });
  const anchor = new THREE.Group();
  anchor.name = 'ExpressionEmotes';
  const spread = Math.abs(rig.scale.x) || 1;
  let extent = width / 2;
  for (const name of ['Curly crown', 'Topknot', 'Crown tuft']) {
    const part = rig.getObjectByName(name);
    if (part) extent = Math.max(extent, Math.abs(part.position.x) + part.geometry.parameters.width * part.scale.x / 2);
  }
  anchor.position.set(extent + 1.32 / spread, top - 1, front + .25);
  anchor.scale.x = 1 / spread;
  group.add(anchor);
  const maps = Object.fromEntries(Object.entries(CUES).map(([k, pattern]) => [k, makeCue(pattern)]));
  const cue = plane('ExpressionEmote0', anchor, 2, 2.5, maps.sleep, false);
  const lid = rig.getObjectByName(cat ? 'Eyelids' : 'EyelidR');
  return { rig, eyes, cue, maps, front, anchor, lid };
}

function paintCheeks(parts, expr, anim) {
  const cozy = expr === 'sleepy' && anim === 'loaf';
  const rosy = BLUSH_EXPRESSIONS.has(expr) || cozy;
  for (const { blush, cheek, palette } of parts.eyes) {
    blush.visible = rosy;
    if (!rosy) continue;
    const shy = expr === 'shy';
    const strength = shy ? .59 : expr === 'love' ? .30 : .20;
    const tear = expr === 'teary';
    cheek.put(0, 0, tear ? TEAR : mixRgb(palette.cheek, [247, 124, 133], strength));
    cheek.map.needsUpdate = true;
  }
}

// Only actual actions need a short cue. Manual expressions stand on
// their own and never add a floating decoration or a separate timer.
function updateCue({ cue, maps }, anim, t, dark) {
  const sleep = anim === 'sleep';
  const curious = anim === 'tilt' || anim === 'sniff' || anim === 'listen';
  const step = Math.floor((t % 3.2) / .5);
  cue.visible = sleep ? step < 3 : (curious || anim === 'grab') && t < .85;
  if (!cue.visible) return;
  cue.material.color.setHex(dark ? (sleep ? 0xb7dbef : 0xffc988) : (sleep ? 0x41677b : 0x934924));
  cue.material.map = sleep ? maps.sleep : curious ? maps.question : maps.bang;
  cue.position.set(0, sleep ? step * .5 : t < .2 ? .5 : 0, 0);
}

// Project the moving head, including long ears and tufts, into view space.
// One small, upright hint can then sit just off its silhouette without
// covering an ear, vanishing edge-on or dragging the camera framing.
const viewPart = new THREE.Box3();
const viewLocal = new THREE.Matrix4();
const viewProjection = new THREE.Matrix4();
const cueCenter = new THREE.Vector3();
const cueSize = new THREE.Vector3();

function placeCue({ rig, anchor, cue }, camera) {
  if (!cue.visible) return;
  // A near ear can project farther out than the cue's anchor. Measure
  // the complete silhouette on screen, then return to the anchor depth.
  rig.updateWorldMatrix(false, true);
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  let edge = -Infinity;
  rig.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    viewLocal.multiplyMatrices(viewProjection, mesh.matrixWorld);
    viewPart.copy(mesh.geometry.boundingBox).applyMatrix4(viewLocal);
    edge = Math.max(edge, viewPart.max.x);
  });
  const unit = rig.matrixWorld.getMaxScaleOnAxis();
  anchor.updateWorldMatrix(true, false);
  cueCenter.setFromMatrixPosition(anchor.matrixWorld).applyMatrix4(viewProjection);
  cueCenter.x = edge;
  cueCenter.applyMatrix4(camera.projectionMatrixInverse);
  cueCenter.x += 1.25 * unit;
  cueCenter.y += cue.position.y * unit;
  // A manually zoomed close-up can leave no room for a whole symbol.
  if (camera.isOrthographicCamera && (
      cueCenter.x + 1.05 * unit > camera.right || cueCenter.y + 1.3 * unit > camera.top ||
      cueCenter.x - 1.05 * unit < camera.left || cueCenter.y - 1.3 * unit < camera.bottom)) {
    cue.visible = false;
    return;
  }
  viewLocal.copy(camera.matrixWorld).scale(cueSize.setScalar(unit));
  viewLocal.setPosition(cueCenter.applyMatrix4(camera.matrixWorld));
  viewLocal.premultiply(cue.matrix.copy(anchor.matrixWorld).invert());
  viewLocal.decompose(cue.position, cue.quaternion, cue.scale);
}

// An expression is a preview. Keep its ear turn local to the render pass
// so it cannot end up in a saved clip, a pose blend or a colour repaint.
function scowlPose(rig, style) {
  const folded = style === 'folded';
  const ears = [-1, 1].map(side => {
    const joint = rig.getObjectByName(side < 0 ? 'EarR' : 'EarL');
    const turn = folded ? [-.46, side*.18, -side*.38]
      : [-.94, side*.25, -side*.52];
    const pose = new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ'));
    return { joint, pose, previous:new THREE.Quaternion() };
  }).filter(e => e.joint);
  const up = new THREE.Vector3();
  return draw => {
    // As the cat rolls onto a flank, yield to the clip's own ear fold.
    // This also works when a roll is interrupted part way through a blend.
    const upright = up.setFromMatrixColumn(rig.matrixWorld,1).normalize().y;
    const amount = .92 * THREE.MathUtils.smoothstep(upright,.22,.78);
    if (!amount) return draw();
    for (const { joint, pose, previous } of ears) {
      previous.copy(joint.quaternion);
      joint.quaternion.slerp(pose, amount);
      joint.updateWorldMatrix(false, true);
    }
    try {
      return draw();
    } finally {
      for (const { joint, previous } of ears) {
        joint.quaternion.copy(previous);
        joint.updateWorldMatrix(false, true);
      }
    }
  };
}

export function createExpressionOverlay(model, { petKind, options, continuous = false } = {}) {
  const kind = petKind ?? (model?.name === 'VoxelCat' ? 'cat' : 'dog');
  const cat = kind === 'cat';
  const group = new THREE.Group();
  group.name = 'ExpressionOverlay';
  group.visible = false;
  group.matrixAutoUpdate = false;
  const parts = buildOverlay(model, group, cat);
  const scowl = cat && parts && scowlPose(parts.rig, model.userData?.ears);
  let mode = 'auto';
  let active = 'normal';
  let anim = 'none';
  let context;
  let cueTime = 0;
  let frame = 0;
  let frameTime = 0;
  let dirty = true;
  let candidate;
  let candidateTime = 0;
  let hold = 0;
  let disposed = false;
  let dark = false;
  let reduced = false;
  const inverse = new THREE.Matrix4();
  const ray = new THREE.Vector3();
  const beat = () => cat && active === 'angry' ? CAT_SCOWL : BEATS[active] ?? SLOW_BEAT;
  const frameDuration = () => frame === 'blink' ? BLINK_DURATION : beat()[frame];

  function automaticFace(event) {
    // Keep the single-cell irises visible in the Ragdoll's seated portrait.
    if (cat && model.userData.face === 'ragdoll' && anim === 'sit') return 'normal';
    return resolveAutoExpression(kind, anim, event);
  }

  function selectFace(next) {
    active = next;
    frame = 0;
    frameTime = cueTime = 0;
    dirty = true;
    candidate = next;
    candidateTime = hold = 0;
  }

  function updateAuto(dt, actionChanged) {
    // Explicit action changes start their face and cue immediately, even
    // for two actions sharing a face (e.g. tilt and grab). Continuous
    // input such as follow speed shares the interaction dwell and hold.
    if (actionChanged && !continuous) selectFace(automaticFace());
    const next = automaticFace(context);
    if (next !== candidate) {
      candidate = next;
      candidateTime = 0;
    }
    candidateTime += dt;
    hold = Math.max(0, hold - dt);
    // Only the current interaction matters. Don't replay brief hovers or
    // pressure changes that disappeared while the previous face was held.
    if (next !== active && !hold && candidateTime >= INTERACTION_DWELL) {
      selectFace(next);
      hold = MIN_HOLD;
    }
  }

  function nextFrame() {
    const blinking = beat() !== CAT_SCOWL && OPEN_EYES.has(active)
      && BLINK_ACTIONS.has(anim) && parts.lid?.scale.y >= .74;
    if (frame === 'blink' && !blinking) return 0;
    if (frame === 0 && frameTime >= MIN_HOLD && blinking) return 'blink';
    return frameTime >= frameDuration() ? (frame === 0 ? 1 : 0) : frame;
  }

  function syncPalette(next = model, colors = next?.userData) {
    if (disposed || !parts) return;
    const { right, left } = sampleHeadPalette(next, kind, colors);
    parts.eyes[0].palette = right;
    parts.eyes[1].palette = left;
    dirty = true;
    draw();
  }
  function project(mesh, x, y, perspective) {
    const offset = (mesh.position.z - parts.front) / ray.z;
    // Perspective rays converge at the camera. The decal must shrink as
    // it moves towards the lens to keep the exact same projected bounds.
    const scale = perspective ? 1 - offset : 1;
    mesh.position.x = x * scale + ray.x * offset;
    mesh.position.y = y * scale + ray.y * offset;
    mesh.scale.set(scale, scale, 1);
  }
  function alignToHead() {
    parts.rig.updateWorldMatrix(true, false);
    group.matrix.copy(parts.rig.matrixWorld);
    // A companion's model and overlay share a translated, scaled parent.
    if (group.parent) group.matrix.premultiply(inverse.copy(group.parent.matrixWorld).invert());
    group.matrixWorldNeedsUpdate = true;
  }
  function draw(camera, frozen = false) {
    if (!parts || disposed) return;
    group.visible = active !== 'normal';
    if (!group.visible) return;
    const phase = frozen ? frame : reduced ? 0 : nextFrame();
    if (dirty) paintCheeks(parts, active, anim);
    if (dirty || frame !== phase) {
      for (const eye of parts.eyes) paintEye(eye, active, phase, cat);
      if (frame !== phase) frameTime = 0;
      frame = phase;
      dirty = false;
    }
    updateCue(parts, mode === 'auto' && !reduced ? anim : 'none', cueTime, dark);
    alignToHead();

    // Project from the moving eyelids in head space, even when the host
    // rotates the whole pet or uses a perspective follow camera.
    const perspective = camera?.isPerspectiveCamera;
    if (perspective || camera?.isOrthographicCamera) {
      inverse.copy(parts.rig.matrixWorld).invert();
      if (perspective) {
        camera.getWorldPosition(ray).applyMatrix4(inverse);
        ray.z -= parts.front;
      } else {
        camera.getWorldDirection(ray).negate().transformDirection(inverse);
      }
      if (ray.z < (perspective ? Math.max(.11, ray.length() * .09) : .09)) {
        group.visible = false;
        return;
      }
      placeCue(parts, camera);
      for (const { side, mesh, blush, y, cheekY } of parts.eyes) {
        project(mesh, side * 2, y, perspective);
        project(blush, side * 2.5, cheekY, perspective);
      }
    }
  }

  // Scene bounds can include invisible descendants before the first expression.
  if (parts) alignToHead();
  syncPalette(model, options ?? model?.userData);
  return {
    group,
    captureFrame: () => ({ mode, active, anim, frame, cueTime }),
    restoreFrame(saved) {
      if (!VALID_MODES.has(saved?.mode) || !VALID_MODES.has(saved.active) || saved.active === 'auto' ||
          typeof saved.anim !== 'string' || ![0,1,'blink'].includes(saved.frame) ||
          (cat && saved.active === 'angry' && saved.frame === 'blink') || !Number.isFinite(saved.cueTime)) return false;
      selectFace(saved.active);
      ({ mode, anim, frame, cueTime } = saved);
      return true;
    },
    drawFrozen(camera) { draw(camera, true); },
    withPose(render) {
      return scowl && !disposed && active === 'angry' ? scowl(render) : render();
    },
    setMode(next) {
      if (!disposed && VALID_MODES.has(next) && mode !== next) {
        mode = next;
        selectFace(mode === 'auto' ? automaticFace(context) : mode);
        draw();
      }
    },
    syncPalette,
    setBackdrop(theme) { dark = theme === 'dark'; },
    setReducedMotion(value) {
      if (disposed || reduced === value) return;
      reduced = value;
      frameTime = cueTime = 0;
      draw();
    },
    update(dt, animation = 'none', event = {}, camera) {
      if (disposed) return;
      const delta = Number.isFinite(dt) && dt > 0 ? dt : 0;
      const actionChanged = anim !== (animation ?? 'none');
      anim = animation ?? 'none';
      context = event;
      if (!reduced) {
        frameTime += delta;
        cueTime += delta;
      }
      if (mode === 'auto') updateAuto(delta, actionChanged);
      else if (actionChanged) dirty = true;
      draw(camera);
    },
    isAnimated: () => !disposed && !reduced && !!parts && active !== 'normal',
    nextFrameIn: () => Math.max(0, frameDuration() - frameTime),
    getActiveExpression: () => active,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.visible = false;
      if (!parts) return;
      for (const { mesh, blush } of parts.eyes) {
        for (const node of [mesh, blush]) {
          node.geometry.dispose();
          node.material.map.dispose();
          node.material.dispose();
        }
      }
      parts.cue.geometry.dispose();
      parts.cue.material.dispose();
      for (const map of Object.values(parts.maps)) map.dispose();
    },
  };
}

// Flatten only the front-facing eye and cheek decals. The floating emote
// follows the camera and does not belong to any face of the paper model.
export function getFrozenFace(model, pose) {
  const head = model.getObjectByName('Head');
  if (!head || !pose?.face || pose.face.active === 'normal') return null;
  const overlay = createExpressionOverlay(model);
  try {
    if (!overlay.restoreFrame(pose.face)) return null;
    overlay.drawFrozen();
    const { width, height } = head.geometry.parameters;
    const canvas = createCanvasElement(width * 2, height * 2);
    const ctx = canvas.getContext('2d');
    if (!ctx?.drawImage) return null;
    ctx.imageSmoothingEnabled = false;
    for (const mesh of overlay.group.children) {
      if (!mesh.isMesh || !mesh.visible) continue;
      const { width:w, height:h } = mesh.geometry.parameters;
      const x = width + 2 * (mesh.position.x - head.position.x) - w;
      const y = height + 2 * (head.position.y - mesh.position.y) - h;
      ctx.drawImage(mesh.material.map.image, x, y, 2 * w, 2 * h);
    }
    return canvas;
  } finally {
    overlay.dispose();
  }
}

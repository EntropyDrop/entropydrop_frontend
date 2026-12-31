import { cloneMarkingMap, nativeMap, sanitizeMarkingMap, sanitizeMarks } from './markings.js';

// Additive styles are deliberately separate from preset defaults and random
// choices. Legacy readers can keep using the underlying head and ears.
export const EAR_FALLBACKS = { butterfly: 'bat', drop: 'floppy', pointed: 'upright', button: 'folded' };
export const OPTIONAL_SHAPES = {
  faceStyle: ['hound', 'bulldog', 'chihuahua'],
  earStyle: Object.keys(EAR_FALLBACKS),
  headHeight: ['tall'],
  bodyLength: ['long'],
};

export const SHAPE_OPTIONS = [
  { key: 'ears', label: '耳朵', items: [
    ['upright', '大立耳', 'ear-up'],
    ['small-upright', '小立耳', 'ear-small'],
    ['folded', '折耳', 'ear-fold'],
    ['floppy', '垂耳', 'ear-down'],
    ['long-floppy', '长垂耳', 'ear-long'],
    ['semi', '半立耳', 'ear-semi'],
    ['bat', '蝙蝠耳', 'ear-bat'],
  ] },
  { key: 'body', label: '身体', items: [
    ['compact', '圆润', 'body-compact'],
    ['long', '矮长', 'body-long'],
    ['balanced', '匀称', 'body-balanced'],
    ['stocky', '壮实', 'body-stocky'],
    ['slim', '细犬型', 'body-slim'],
    ['low-slung', '超长短腿', 'body-low'],
    ['toy', '小巧', 'body-toy'],
  ] },
  { key: 'tail', label: '尾巴', items: [
    ['stub', '短尾', 'tail-stub'],
    ['curl', '大卷尾', 'tail-curl'],
    ['button-curl', '小卷尾', 'tail-button'],
    ['bushy', '蓬松垂尾', 'tail-bushy'],
    ['long', '长翘尾', 'tail-long'],
    ['pom', '毛球尾', 'tail-pom'],
    ['otter', '水獭尾', 'tail-otter'],
    ['plume', '羽状卷尾', 'tail-plume'],
    ['whip', '细垂尾', 'tail-whip'],
  ] },
  { key: 'head', label: '脸型', items: [
    ['narrow', '窄脸', 'head-narrow'],
    ['standard', '标准脸', 'head-standard'],
    ['wide', '宽脸', 'head-wide'],
  ] },
  { key: 'muzzle', label: '嘴部', items: [
    ['flat', '扁吻'],
    ['short', '短吻'],
    ['regular', '标准'],
    ['long', '长吻'],
  ] },
];

export const COAT_OPTIONS = [
  { key: 'fur', label: '毛型', items: [
    ['smooth', '短毛'],
    ['feathered', '饰毛'],
    ['plush', '蓬松毛'],
    ['curly', '卷毛'],
    ['wire', '粗眉胡须'],
  ] },
  { key: 'coat', label: '主毛色', items: [
    ['#d4883e', '焦糖橘'],
    ['#9c6539', '牧羊棕'],
    ['#7d4327', '栗红棕'],
    ['#cfb382', '奶油金'],
    ['#eef0f2', '纯雪白'],
    ['#3c271d', '深巧棕'],
    ['#5d646d', '灰蓝'],
    ['#222328', '曜石黑'],
  ] },
  { key: 'accent', label: '花纹色', items: [
    ['#eef0f2', '雪白'],
    ['#e8cfa6', '奶油杏'],
    ['#c98c50', '暖棕'],
    ['#8d5731', '焦棕'],
    ['#6c7078', '烟灰'],
    ['#1b1c20', '炭黑'],
  ] },
  { key: 'pattern', label: '花纹', items: [
    ['bicolor', '双色'],
    ['shiba', '豆眉'],
    ['husky', '面具'],
    ['mask', '口罩纹'],
    ['saddle', '鞍纹'],
    ['spots', '斑点'],
    ['solid', '纯色'],
    ['points', '眉脚斑'],
    ['tricolor', '三色鞍斑'],
    ['merle', '陨石纹'],
    ['brindle', '虎斑'],
    ['patches', '大块斑'],
  ] },
  { key: 'trim', label: '额线、胸口与袜色', items: [
    ['#eef0f2', '雪白'],
    ['#e8cfa6', '奶油杏'],
    ['#c98c50', '暖棕'],
    ['#6c7078', '烟灰'],
    ['#1b1c20', '炭黑'],
  ] },
  { key: 'eyes', label: '眼睛', items: [
    ['#151519', '墨黑'],
    ['#5a361e', '深棕'],
    ['#3b87d9', '冰蓝'],
    ['#548446', '橄榄绿'],
  ] },
  { key: 'eyeMode', label: '眼色搭配', items: [
    ['same', '双眼同色'],
    ['split', '异瞳'],
  ] },
  { key: 'leftEye', label: '左眼（狗狗视角）', items: [
    ['#3b87d9', '冰蓝'],
    ['#5a361e', '深棕'],
    ['#151519', '墨黑'],
    ['#548446', '橄榄绿'],
  ] },
  { key: 'nose', label: '鼻色', items: [
    ['#17171b', '炭黑鼻'],
    ['#512b24', '肝棕鼻'],
    ['#9b665e', '粉棕鼻'],
  ] },
  { key: 'accessory', label: '配饰', items: [
    ['none', '无'],
    ['collar', '项圈'],
    ['bandana', '方巾'],
  ] },
  { key: 'accessoryColor', label: '配饰颜色', items: [
    ['#c9493b', '砖红'],
    ['#1e8c87', '青绿'],
    ['#3974b8', '钴蓝'],
    ['#d8a133', '金黄'],
  ] },
];

// heightCm is the breed's real-world adult withers (shoulder) height midpoint (AKC/FCI standards).
const BREEDS = {
  corgi: {
    name: '柯基', tint: '#d8f1ee', heightCm: 28,
    ears: 'upright', body: 'long', tail: 'stub', muzzle: 'regular', legScale: 100,
    coat: '#d4883e', accent: '#eef0f2', pattern: 'bicolor', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  bulldog: {
    name: '斗牛犬', tint: '#d4edea', heightCm: 38,
    ears: 'folded', body: 'compact', tail: 'stub', muzzle: 'flat', head: 'wide', bodyScale: 115, legScale: 90,
    coat: '#7d4327', accent: '#eef0f2', pattern: 'bicolor', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  dalmatian: {
    name: '斑点犬', tint: '#d7efec', heightCm: 58,
    ears: 'floppy', body: 'balanced', tail: 'long', muzzle: 'regular', legScale: 115,
    coat: '#eef0f2', accent: '#1b1c20', pattern: 'spots', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  shepherd: {
    name: '德牧', tint: '#d4ede9', heightCm: 62,
    ears: 'upright', body: 'stocky', tail: 'bushy', muzzle: 'long', legScale: 105,
    coat: '#9c6539', accent: '#1b1c20', pattern: 'saddle', eyes: '#151519',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  shiba: {
    name: '柴犬', tint: '#daf2ee', heightCm: 39,
    ears: 'small-upright', body: 'compact', tail: 'curl', muzzle: 'short', legScale: 115,
    coat: '#d4883e', accent: '#e8cfa6', pattern: 'shiba', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  husky: {
    name: '哈士奇', tint: '#d3eceb', heightCm: 55,
    ears: 'upright', body: 'stocky', tail: 'bushy', muzzle: 'regular', legScale: 105,
    coat: '#222328', accent: '#eef0f2', pattern: 'husky', eyes: '#3b87d9',
    accessory: 'none', accessoryColor: '#3974b8',
  },
  pug: {
    name: '巴哥犬', tint: '#d8f0ec', heightCm: 30,
    ears: 'folded', body: 'compact', tail: 'button-curl', muzzle: 'flat', legScale: 95,
    coat: '#cfb382', accent: '#1b1c20', pattern: 'mask', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  retriever: {
    name: '金毛犬', tint: '#d9f1ec', heightCm: 58,
    ears: 'floppy', body: 'balanced', tail: 'bushy', muzzle: 'regular', fur: 'feathered', legScale: 100,
    coat: '#cfb382', accent: '#e8cfa6', pattern: 'solid', eyes: '#151519',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  poodle: {
    name: '贵宾犬', tint: '#d4eeec', heightCm: 36,
    ears: 'floppy', body: 'balanced', tail: 'pom', muzzle: 'regular', head: 'narrow', fur: 'curly', bodyScale: 80, legScale: 115,
    coat: '#b97747', accent: '#e8cfa6', pattern: 'solid', eyes: '#151519',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  sighthound: {
    name: '细犬', tint: '#d5eeeb', heightCm: 70,
    ears: 'folded', body: 'slim', tail: 'whip', muzzle: 'long', head: 'narrow', legScale: 115,
    coat: '#5d646d', accent: '#eef0f2', pattern: 'solid', eyes: '#5a361e',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  dachshund: {
    name: '腊肠犬', tint: '#d7efeb', heightCm: 20,
    ears: 'floppy', body: 'low-slung', tail: 'long', muzzle: 'long', legScale: 90,
    coat: '#222328', accent: '#c98c50', pattern: 'points', eyes: '#5a361e',
    accessory: 'none', accessoryColor: '#c9493b',
  },
  bloodhound: {
    name: '寻血猎犬', tint: '#d6eeea', heightCm: 64,
    ears: 'long-floppy', body: 'stocky', tail: 'long', muzzle: 'long', legScale: 105,
    coat: '#7d4327', accent: '#1b1c20', pattern: 'saddle', eyes: '#5a361e',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  labrador: {
    name: '拉布拉多', tint: '#d8f1ee', heightCm: 58,
    ears: 'floppy', body: 'stocky', tail: 'otter', muzzle: 'regular', legScale: 95,
    coat: '#754629', accent: '#c98c50', pattern: 'solid', eyes: '#5a361e', nose: '#512b24',
  },
  borderCollie: {
    name: '边牧', tint: '#d5eeeb', heightCm: 51,
    ears: 'semi', body: 'balanced', tail: 'bushy', muzzle: 'regular', fur: 'feathered', bodyScale: 90, legScale: 105,
    coat: '#222328', accent: '#eef0f2', pattern: 'bicolor', eyes: '#5a361e',
  },
  beagle: {
    name: '比格犬', tint: '#d7efeb', heightCm: 36,
    ears: 'floppy', body: 'balanced', tail: 'long', muzzle: 'regular', bodyScale: 90, legScale: 80,
    coat: '#b67338', accent: '#222328', pattern: 'tricolor', eyes: '#5a361e',
  },
  samoyed: {
    name: '萨摩耶', tint: '#d9f1ec', heightCm: 54,
    ears: 'small-upright', body: 'stocky', tail: 'plume', muzzle: 'regular', fur: 'plush', legScale: 110,
    coat: '#eef0f2', accent: '#e8cfa6', pattern: 'solid', eyes: '#151519',
  },
  pomeranian: {
    name: '博美', tint: '#d6eeea', heightCm: 21,
    ears: 'small-upright', body: 'toy', tail: 'plume', muzzle: 'short', fur: 'plush', legScale: 90,
    coat: '#da9048', accent: '#fae2bf', pattern: 'shiba', eyes: '#151519',
  },
  frenchie: {
    name: '法斗', tint: '#d4edea', heightCm: 31,
    ears: 'bat', body: 'compact', tail: 'stub', muzzle: 'flat', head: 'wide', bodyScale: 110, legScale: 100,
    coat: '#44312b', accent: '#a16d45', pattern: 'brindle', eyes: '#151519',
  },
  chihuahua: {
    name: '吉娃娃', tint: '#d4eeec', heightCm: 18,
    ears: 'bat', body: 'toy', tail: 'long', muzzle: 'short', bodyScale: 85, legScale: 110,
    coat: '#cfb382', accent: '#eef0f2', pattern: 'bicolor', eyes: '#5a361e',
  },
  bichon: {
    name: '比熊', tint: '#d3eceb', heightCm: 26,
    ears: 'floppy', body: 'compact', tail: 'plume', muzzle: 'short', fur: 'curly', bodyScale: 85, legScale: 105,
    coat: '#eef0f2', accent: '#e8cfa6', pattern: 'solid', eyes: '#151519',
  },
  schnauzer: {
    name: '雪纳瑞', tint: '#d7efec', heightCm: 33,
    ears: 'folded', body: 'balanced', tail: 'stub', muzzle: 'regular', fur: 'wire', bodyScale: 85, legScale: 95,
    coat: '#51565d', accent: '#e2e4e6', pattern: 'points', eyes: '#151519',
  },
  rottweiler: {
    name: '罗威纳', tint: '#daf2ee', heightCm: 63,
    ears: 'folded', body: 'stocky', tail: 'otter', muzzle: 'short', head: 'wide', bodyScale: 110, legScale: 100,
    coat: '#222328', accent: '#af6335', pattern: 'points', eyes: '#5a361e',
  },
  aussie: {
    name: '澳牧', tint: '#d5eeeb', heightCm: 52,
    ears: 'semi', body: 'balanced', tail: 'stub', muzzle: 'regular', fur: 'feathered', legScale: 100,
    coat: '#9097a1', accent: '#25262d', pattern: 'merle', eyes: '#5a361e', eyeMode: 'split',
  },
  jackRussell: {
    name: '杰克罗素梗', tint: '#d8f1ee', heightCm: 28,
    ears: 'folded', body: 'long', tail: 'long', muzzle: 'regular', head: 'narrow', bodyScale: 80, legScale: 125,
    coat: '#eef0f2', accent: '#a66532', pattern: 'patches', eyes: '#5a361e',
  },
};

const DEFAULTS = {
  bodyScale: 100, head: 'standard', fur: 'smooth', trim: '#eef0f2',
  eyeMode: 'same', leftEye: '#3b87d9', nose: '#17171b',
  accessory: 'none', accessoryColor: '#c9493b',
};
export const PRESETS = Object.fromEntries(Object.entries(BREEDS).map(([id, breed]) =>
  [id, { ...DEFAULTS, ...breed }]));

export function usesTrim(pattern) {
  return pattern === 'tricolor' || pattern === 'merle';
}

// When revealing a previously unused colour, make the new marking visible.
// Explicit colour edits can still deliberately match another swatch.
export function selectOption(dog, key, value) {
  const next = { ...dog, [key]: value };
  if (Object.hasOwn(OPTIONAL_SHAPES, key) && !OPTIONAL_SHAPES[key].includes(value)) {
    delete next[key];
  }
  if (key === 'ears') delete next.earStyle;
  if (key === 'earStyle' && next.earStyle) next.ears = EAR_FALLBACKS[next.earStyle];
  if (dog.marks && typeof dog.marks === 'object' && !Array.isArray(dog.marks)) {
    next.marks = { ...dog.marks };
  }
  if (dog.markingMap && typeof dog.markingMap === 'object' && !Array.isArray(dog.markingMap)) {
    next.markingMap = key === 'muzzle'
      ? nativeMap(dog.markingMap, next)
      : cloneMarkingMap(dog.markingMap);
  }
  if (key === 'eyeMode' && value === 'split' && dog.leftEye === dog.eyes) {
    next.leftEye = dog.eyes === '#3b87d9' ? '#5a361e' : '#3b87d9';
  }
  if (key === 'pattern' && usesTrim(value) && !usesTrim(dog.pattern) && [dog.coat, dog.accent].includes(dog.trim)) {
    next.trim = ['#eef0f2', '#1b1c20', '#c98c50'].find((color) => ![dog.coat, dog.accent].includes(color));
  }
  return next;
}

// Breed-specific physiological & behavioral habits:
// - heatBuild / heatCool: how quickly running builds exertion & cools down at rest
// - mouthPantAt: exertion threshold to crack mouth open to breathe (tongue stays flat inside mouth)
// - tongueOutAt: higher exertion threshold ("跑累了") before tongue actually extends over the lip
// - maxTongue: max tongue overhang when exhausted; previewTongue: overhang in manual '哈气' preview (0 = mouth-only pant!)
// - lickInterval: [minSec, maxSec] between occasional spontaneous nose-licks at rest
export const BREED_HABITS = {
  pug:        { heatBuild: 0.25, heatCool: 0.11, mouthPantAt: 0.34, tongueOutAt: 0.56, maxTongue: 0.88, previewTongue: 0.85, lickInterval: [22, 40] },
  bulldog:    { heatBuild: 0.26, heatCool: 0.10, mouthPantAt: 0.32, tongueOutAt: 0.54, maxTongue: 0.90, previewTongue: 0.88, lickInterval: [25, 44] },
  husky:      { heatBuild: 0.22, heatCool: 0.12, mouthPantAt: 0.40, tongueOutAt: 0.62, maxTongue: 0.94, previewTongue: 0.90, lickInterval: [55, 90] },
  retriever:  { heatBuild: 0.19, heatCool: 0.13, mouthPantAt: 0.40, tongueOutAt: 0.65, maxTongue: 0.88, previewTongue: 0.84, lickInterval: [45, 75] },
  corgi:      { heatBuild: 0.17, heatCool: 0.14, mouthPantAt: 0.42, tongueOutAt: 0.70, maxTongue: 0.76, previewTongue: 0.66, lickInterval: [52, 86] },
  shepherd:   { heatBuild: 0.15, heatCool: 0.15, mouthPantAt: 0.45, tongueOutAt: 0.75, maxTongue: 0.76, previewTongue: 0.64, lickInterval: [60, 100] },
  bloodhound: { heatBuild: 0.16, heatCool: 0.13, mouthPantAt: 0.44, tongueOutAt: 0.76, maxTongue: 0.72, previewTongue: 0.56, lickInterval: [18, 34] },
  dalmatian:  { heatBuild: 0.12, heatCool: 0.16, mouthPantAt: 0.48, tongueOutAt: 0.80, maxTongue: 0.68, previewTongue: 0.52, lickInterval: [65, 105] },
  // Breeds that typically pant by just opening their mouth ("有些狗哈气也只是张嘴"):
  dachshund:  { heatBuild: 0.15, heatCool: 0.14, mouthPantAt: 0.45, tongueOutAt: 0.86, maxTongue: 0.48, previewTongue: 0.0,  lickInterval: [20, 36] },
  shiba:      { heatBuild: 0.14, heatCool: 0.15, mouthPantAt: 0.44, tongueOutAt: 0.95, maxTongue: 0.20, previewTongue: 0.0,  lickInterval: [95, 150] },
  poodle:     { heatBuild: 0.13, heatCool: 0.15, mouthPantAt: 0.46, tongueOutAt: 0.94, maxTongue: 0.22, previewTongue: 0.0,  lickInterval: [80, 130] },
  sighthound: { heatBuild: 0.09, heatCool: 0.18, mouthPantAt: 0.52, tongueOutAt: 0.96, maxTongue: 0.18, previewTongue: 0.0,  lickInterval: [110, 170] },
};

// Reuse existing animation profiles for similar builds. These are artistic settings.
const HABIT_PROFILES = {
  labrador: 'retriever', borderCollie: 'shepherd', beagle: 'bloodhound',
  samoyed: 'husky', pomeranian: 'shiba', frenchie: 'bulldog',
  chihuahua: 'corgi', bichon: 'poodle', schnauzer: 'poodle',
  rottweiler: 'shepherd', aussie: 'shepherd', jackRussell: 'dalmatian',
};

export function getBreedHabits(dog) {
  const base = BREED_HABITS[HABIT_PROFILES[dog?.preset] ?? dog?.preset] ?? BREED_HABITS.corgi;
  const fatRatio = (dog?.bodyScale ?? 100) / 100;
  const muzzleFactor = dog?.muzzle === 'flat' ? 1.18 : (dog?.muzzle === 'long' ? 0.92 : 1.0);
  return {
    ...base,
    heatBuild: base.heatBuild * Math.pow(fatRatio, 1.15) * muzzleFactor,
  };
}

const STORAGE_KEY = 'voxelpup.dog.v2';
const COLOR = /^#[a-f\d]{6}$/i;

export function presetDog(id) {
  const { name, tint, heightCm, ...options } = PRESETS[id];
  return { preset: id, ...options };
}

export function normalizeDog(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved) || !Object.hasOwn(PRESETS, saved.preset)) {
    return null;
  }
  const dog = presetDog(saved.preset);
  for (const [key, options] of Object.entries(OPTIONAL_SHAPES)) {
    if (Object.hasOwn(saved, key) && options.includes(saved[key])) dog[key] = saved[key];
  }
  for (const { key, items } of [...SHAPE_OPTIONS, ...COAT_OPTIONS]) {
    const value = saved[key];
    if (typeof value === 'string' && (COLOR.test(items[0][0]) ? COLOR.test(value) : items.some(([item]) => item === value))) {
      dog[key] = COLOR.test(value) ? value.toLowerCase() : value;
    }
  }
  if (Number.isInteger(saved.legScale) && saved.legScale >= 55 && saved.legScale <= 155 && saved.legScale % 5 === 0) {
    dog.legScale = saved.legScale;
  }
  if (Number.isInteger(saved.bodyScale) && saved.bodyScale >= 70 && saved.bodyScale <= 145 && saved.bodyScale % 5 === 0) {
    dog.bodyScale = saved.bodyScale;
  }
  const marks = sanitizeMarks(saved.marks);
  if (marks) dog.marks = marks;
  const markingMap = sanitizeMarkingMap(saved.markingMap, dog);
  if (markingMap) dog.markingMap = markingMap;
  return dog;
}

export function readDogJSON(json) {
  try {
    return normalizeDog(JSON.parse(json));
  } catch {
    // Malformed saves cannot be used to replace a known-good editor session.
  }
  return null;
}

export function loadDog() {
  try {
    return readDogJSON(localStorage.getItem(STORAGE_KEY)) ?? presetDog('corgi');
  } catch {
    // The editor can still work when storage is unavailable.
  }
  return presetDog('corgi');
}

export function saveDog(dog) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dog));
  } catch {
    // Session edits are kept in memory.
  }
}

export function randomDog() {
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const dog = presetDog(pick(Object.keys(PRESETS)));
  for (const { key, items } of [...SHAPE_OPTIONS, ...COAT_OPTIONS]) {
    dog[key] = pick(items)[0];
  }
  // Keep randomly generated markings readable and the two irises distinct.
  function contrasting(key, ...colors) {
    const { items } = COAT_OPTIONS.find((group) => group.key === key);
    const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((c) => parseInt(c, 16));
    return pick(items.filter(([hex]) => colors.every((other) =>
      rgb(hex).some((v, i) => Math.abs(v - rgb(other)[i]) >= 65))))[0];
  }
  if (dog.pattern !== 'solid') dog.accent = contrasting('accent', dog.coat);
  if (usesTrim(dog.pattern)) dog.trim = contrasting('trim', dog.coat, dog.accent);
  if (dog.eyeMode === 'split') dog.leftEye = contrasting('leftEye', dog.eyes);
  dog.legScale = pick([85, 95, 100, 110, 120]);
  dog.bodyScale = pick([85, 95, 100, 110, 120]);
  return dog;
}

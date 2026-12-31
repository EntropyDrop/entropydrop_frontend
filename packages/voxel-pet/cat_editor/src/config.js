export const SHAPE_OPTIONS = [
  { key: 'face', label: '脸型', items: [
    ['classic', '经典'],
    ['ragdoll', '布偶'],
  ] },
  { key: 'head', label: '头宽', items: [
    ['narrow', '偏窄', 'head-narrow'],
    ['standard', '标准', 'head-standard'],
    ['wide', '偏宽', 'head-wide'],
  ] },
  { key: 'cheeks', label: '脸颊', items: [
    ['auto', '随品种'],
    ['slim', '清瘦'],
    ['round', '圆润'],
    ['full', '饱满'],
  ] },
  { key: 'muzzle', label: '口鼻', items: [
    ['flat', '扁平'],
    ['regular', '标准'],
    ['wedge', '修长'],
  ] },
  { key: 'ears', label: '耳朵', items: [
    ['pointed', '尖立耳', 'ear-pointed'],
    ['big-pointed', '大尖耳', 'ear-big'],
    ['tufted', '猞猁耳', 'ear-tufted'],
    ['folded', '折耳', 'ear-fold'],
    ['curled', '圆小耳', 'ear-round'],
  ] },
  { key: 'body', label: '体型', items: [
    ['sleek', '修长', 'body-sleek'],
    ['oriental', '纤细', 'body-oriental'],
    ['fluffy', '蓬松长毛', 'body-fluffy'],
    ['chubby', '圆润胖猫', 'body-chubby'],
    ['munchkin', '矮脚萌猫', 'body-munchkin'],
  ] },
  { key: 'tail', label: '尾巴', items: [
    ['high', '高翘问号尾', 'tail-high'],
    ['fluffy', '蓬松大尾', 'tail-fluffy'],
    ['curved', '优雅S尾', 'tail-curved'],
    ['bob', '麒麟短尾', 'tail-bob'],
    ['curled-up', '环背卷尾', 'tail-curl'],
  ] },
];

export const COAT_OPTIONS = [
  { key: 'coat', label: '主毛色', items: [
    ['#df8937', '橘猫橙'],
    ['#e8d8c2', '奶油杏'],
    ['#eef0f2', '纯雪白'],
    ['#cfd5dc', '银灰白'],
    ['#6c7886', '英短蓝'],
    ['#cc8f41', '豹猫金'],
    ['#7d563c', '狸花棕'],
    ['#22242a', '玄猫黑'],
  ] },
  { key: 'accent', label: '花纹色', items: [
    ['#eef0f2', '雪白'],
    ['#9e4c1d', '虎斑棕'],
    ['#5a4b43', '海豹褐'],
    ['#30231e', '重点巧'],
    ['#5d6670', '蓝灰纹'],
    ['#1e2026', '墨黑'],
  ] },
  { key: 'pattern', label: '花纹', items: [
    ['tabby', '虎斑'],
    ['calico', '三花'],
    ['tuxedo', '奶牛'],
    ['point', '重点色'],
    ['ragdoll', '双色布偶'],
    ['spotted', '豹纹'],
    ['tortie', '玳瑁'],
    ['solid', '纯色'],
  ] },
  { key: 'eyes', label: '眼睛', items: [
    ['#55c447', '翡翠绿'],
    ['#eca62b', '琥珀金'],
    ['#48a3f0', '宝石蓝'],
    ['#38b8a8', '湖水青'],
    ['#e27b26', '古铜橙'],
    ['odd', '蓝金异瞳'],
  ] },
  { key: 'nose', label: '鼻色', items: [
    ['#e4959c', '柔粉'],
    ['#8c4a38', '栗棕'],
    ['#231e20', '炭黑'],
    ['auto', '自动'],
  ] },
  { key: 'accessory', label: '配饰', items: [
    ['none', '无'],
    ['bell', '铃铛'],
    ['bowtie', '蝴蝶结'],
    ['bandana', '方巾'],
  ] },
  { key: 'accessoryColor', label: '配饰颜色', items: [
    ['#d14942', '绯红'],
    ['#1e8c87', '青绿'],
    ['#3b78c2', '矢车菊蓝'],
    ['#e0a434', '暖金'],
  ] },
];

export const PRESETS = {
  'orange-tabby': {
    name: '橘猫',
    ears: 'pointed', body: 'chubby', tail: 'high', muzzle: 'regular', legScale: 100,
    coat: '#df8937', accent: '#9e4c1d', pattern: 'tabby', eyes: '#eca62b',
    accessory: 'none', accessoryColor: '#d14942',
  },
  calico: {
    name: '三花猫',
    ears: 'pointed', body: 'sleek', tail: 'high', muzzle: 'regular', legScale: 100,
    coat: '#df8937', accent: '#1e2026', pattern: 'calico', eyes: '#eca62b',
    accessory: 'none', accessoryColor: '#d14942',
  },
  tuxedo: {
    name: '奶牛猫',
    ears: 'pointed', body: 'sleek', tail: 'high', muzzle: 'regular', legScale: 100,
    coat: '#22242a', accent: '#eef0f2', pattern: 'tuxedo', eyes: '#55c447',
    accessory: 'none', accessoryColor: '#d14942',
  },
  siamese: {
    name: '暹罗猫',
    ears: 'big-pointed', body: 'oriental', tail: 'curved', muzzle: 'wedge', legScale: 105,
    coat: '#e8d8c2', accent: '#30231e', pattern: 'point', eyes: '#48a3f0',
    accessory: 'none', accessoryColor: '#3b78c2',
  },
  ragdoll: {
    name: '布偶猫',
    face: 'ragdoll', ears: 'pointed', body: 'fluffy', tail: 'fluffy', muzzle: 'regular',
    legScale: 95, bodyScale: 105,
    coat: '#f6f5f2', accent: '#604b47', pattern: 'ragdoll', eyes: '#2a639b',
    accessory: 'none', accessoryColor: '#3b78c2',
  },
  british: {
    name: '英短蓝猫',
    ears: 'curled', body: 'chubby', tail: 'curved', muzzle: 'flat', legScale: 95,
    coat: '#6c7886', accent: '#eef0f2', pattern: 'solid', eyes: '#e27b26',
    accessory: 'none', accessoryColor: '#e0a434',
  },
  scottish: {
    name: '折耳猫',
    ears: 'folded', body: 'chubby', tail: 'curved', muzzle: 'flat', legScale: 95,
    coat: '#cfd5dc', accent: '#5d6670', pattern: 'tabby', eyes: '#eca62b',
    accessory: 'none', accessoryColor: '#d14942',
  },
  american: {
    name: '美短银斑',
    ears: 'pointed', body: 'sleek', tail: 'high', muzzle: 'regular', legScale: 100,
    coat: '#cfd5dc', accent: '#1e2026', pattern: 'tabby', eyes: '#55c447',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  bengal: {
    name: '孟加拉豹猫',
    ears: 'pointed', body: 'sleek', tail: 'curved', muzzle: 'wedge', legScale: 110,
    coat: '#cc8f41', accent: '#30231e', pattern: 'spotted', eyes: '#38b8a8',
    accessory: 'none', accessoryColor: '#e0a434',
  },
  maine: {
    name: '缅因猫',
    ears: 'tufted', body: 'fluffy', tail: 'fluffy', muzzle: 'wedge', legScale: 105,
    coat: '#7d563c', accent: '#1e2026', pattern: 'tabby', eyes: '#eca62b',
    accessory: 'none', accessoryColor: '#1e8c87',
  },
  munchkin: {
    name: '矮脚猫',
    ears: 'curled', body: 'munchkin', tail: 'high', muzzle: 'regular', legScale: 100,
    coat: '#df8937', accent: '#eef0f2', pattern: 'tuxedo', eyes: '#55c447',
    accessory: 'none', accessoryColor: '#d14942',
  },
  'white-odd': {
    name: '异瞳白猫',
    ears: 'pointed', body: 'fluffy', tail: 'fluffy', muzzle: 'flat', legScale: 100,
    coat: '#eef0f2', accent: '#e8d8c2', pattern: 'solid', eyes: 'odd',
    accessory: 'none', accessoryColor: '#d14942',
  },
};

const STORAGE_KEY = 'voxelcat.cat.v1';
const COLOR = /^#[a-f\d]{6}$/i;
// Region overrides are absent on legacy cats and on unedited presets.
export const OPTIONAL_COLORS = ['bellyColor', 'pawColor', 'backColor', 'muzzleColor', 'cheekColor'];
export const OPTIONAL_PATTERNS = { calicoFace: ['flipped'] };

export function presetCat(id) {
  const { name, ...options } = PRESETS[id];
  return { preset: id, bodyScale: 100, face: 'classic', head: 'standard', cheeks: 'auto', nose: 'auto', ...options };
}

// Old saves may omit preset defaults. Never inherit the redesigned Ragdoll
// from a preset identifier alone when reopening a project.
export function savedCatDefaults(raw) {
  const cat = presetCat(raw.preset);
  for (const [key, values] of Object.entries(OPTIONAL_PATTERNS)) {
    if (Object.hasOwn(raw, key) && values.includes(raw[key])) cat[key] = raw[key];
  }
  for (const key of OPTIONAL_COLORS) {
    const value = raw[key];
    if (typeof value === 'string' && COLOR.test(value)) cat[key] = value.toLowerCase();
  }
  if (raw.preset === 'ragdoll' && raw.face == null) {
    Object.assign(cat, {
      face: 'classic', coat: '#eef0f2', accent: '#5a4b43', eyes: '#48a3f0',
      legScale: 100, bodyScale: 100,
    });
  }
  return cat;
}

export function loadCat() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Object.hasOwn(PRESETS, saved.preset)) {
      const cat = savedCatDefaults(saved);
      for (const { key, items } of [...SHAPE_OPTIONS, ...COAT_OPTIONS]) {
        const value = saved[key];
        const isColorGroup = items[0][0].startsWith('#');
        const valid = isColorGroup
          ? (COLOR.test(value) || items.some(([item]) => item === value))
          : items.some(([item]) => item === value);
        if (valid) cat[key] = value.toLowerCase();
      }
      if (Number.isInteger(saved.legScale) && saved.legScale >= 55 && saved.legScale <= 155 && saved.legScale % 5 === 0) {
        cat.legScale = saved.legScale;
      }
      if (Number.isInteger(saved.bodyScale) && saved.bodyScale >= 70 && saved.bodyScale <= 145 && saved.bodyScale % 5 === 0) {
        cat.bodyScale = saved.bodyScale;
      }
      return cat;
    }
  } catch {
    // The editor still works when storage is unavailable.
  }
  return presetCat('orange-tabby');
}

export function saveCat(cat) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cat));
  } catch {
    // Session edits are kept in memory.
  }
}

export function distinctColors(a,b) {
  return [1,3,5].some(i => Math.abs(
    parseInt(a.slice(i,i+2),16) - parseInt(b.slice(i,i+2),16)
  ) >= 65);
}

export function randomCat() {
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const cat = presetCat(pick(Object.keys(PRESETS)));
  for (const { key, items } of [...SHAPE_OPTIONS, ...COAT_OPTIONS]) {
    cat[key] = pick(items)[0];
  }
  if (!distinctColors(cat.coat,cat.accent)) {
    const colors = COAT_OPTIONS.find(group => group.key === 'accent').items;
    cat.accent = pick(colors.filter(([hex]) => distinctColors(cat.coat,hex)))[0];
  }
  cat.legScale = pick([85, 95, 100, 105, 115]);
  cat.bodyScale = pick([85, 95, 100, 110, 120]);
  return cat;
}

import { PRESETS, SHAPE_OPTIONS, COAT_OPTIONS, savedCatDefaults } from './config.js';

const COLOR = /^#[a-f\d]{6}$/i;

export function normalizeCat(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.hasOwn(PRESETS, raw.preset)) {
    return null;
  }
  const cat = savedCatDefaults(raw);
  for (const { key, items } of [...SHAPE_OPTIONS, ...COAT_OPTIONS]) {
    const value = raw[key];
    if (typeof value !== 'string') continue;
    const isColorGroup = items[0][0].startsWith('#');
    const valid = isColorGroup
      ? (COLOR.test(value) || items.some(([item]) => item === value))
      : items.some(([item]) => item === value);
    if (valid) cat[key] = value.toLowerCase();
  }
  if (Number.isInteger(raw.legScale) && raw.legScale >= 55 && raw.legScale <= 155 && raw.legScale % 5 === 0) {
    cat.legScale = raw.legScale;
  }
  if (Number.isInteger(raw.bodyScale) && raw.bodyScale >= 70 && raw.bodyScale <= 145 && raw.bodyScale % 5 === 0) {
    cat.bodyScale = raw.bodyScale;
  }
  return cat;
}

export function readCatJSON(json) {
  try {
    return normalizeCat(JSON.parse(json));
  } catch {
    return null;
  }
}

import { SHAPE_OPTIONS, OPTIONAL_SHAPES, COAT_OPTIONS, PRESETS, presetDog } from '../src/config.js';
import { swatches } from './markings.js';
import { gridSize, nativeMap, sampleGrids } from './pixels.js';

// These settings can create, remove or rescale a mesh. A texture transfer
// leaves them all alone, including the coat furnishings and collar.
export const shapeKeys=['preset',...SHAPE_OPTIONS.map(({key})=>key),...Object.keys(OPTIONAL_SHAPES),'fur','legScale','bodyScale','accessory'];
export function applyCoat(target,source) {
  const dog=structuredClone(source);
  for (const k of shapeKeys) {
    if (Object.hasOwn(target, k)) dog[k]=target[k];
    else delete dog[k];
  }
  if (source.accessory==='none' && target.accessory!=='none') {
    dog.accessoryColor=target.accessoryColor;
    if (target.marks?.tag) (dog.marks??={}).tag=target.marks.tag;
  }
  if (dog.markingMap) dog.markingMap=nativeMap(dog.markingMap,dog);
  return dog;
}

export const regions = { brows:'眉点', blaze:'额纹', cheeks:'脸颊', muzzleFur:'口鼻', chest:'胸口',
  ankles:'脚腕', paws:'爪尖', earFur:'外耳', patchL:'左眼斑', patchR:'右眼斑', back:'背部',
  earL:'左耳', earR:'右耳', innerEar:'耳内', chin:'下巴', bridge:'鼻梁',
  flecks:'灰斑', lightFur:'浅斑', darkFur:'深斑', tag:'吊牌',
  paint1:'自选色 1', paint2:'自选色 2', paint3:'自选色 3', paint4:'自选色 4' };
const isHex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = () => { throw new Error('参数格式无效，请选择由本页保存的 JSON 文件。'); };

// Import only known values, never copy arbitrary keys from an external file.
export function readDogConfig(data) {
  if (!plain(data) || typeof data.preset !== 'string' || !Object.hasOwn(PRESETS,data.preset)) invalid();
  const dog = presetDog(data.preset);
  for (const [key, values] of Object.entries(OPTIONAL_SHAPES)) {
    if (!Object.hasOwn(data, key)) continue;
    if (!values.includes(data[key])) invalid();
    dog[key] = data[key];
  }
  for (const {key,items} of [...SHAPE_OPTIONS,...COAT_OPTIONS]) {
    if (!Object.hasOwn(data,key)) continue;
    const value = data[key];
    if (isHex(items[0][0]) ? !isHex(value) : !items.some(([k])=>k===value)) invalid();
    dog[key] = value;
  }
  for (const [key,min,max] of [['legScale',55,155],['bodyScale',70,145]]) {
    if (!Object.hasOwn(data,key)) continue;
    const v = data[key];
    if (!Number.isInteger(v) || v<min || v>max || v%5) invalid();
    dog[key] = v;
  }
  dog.marks = {};
  if (Object.hasOwn(data,'marks')) {
    if (!plain(data.marks)) invalid();
    for (const [key,value] of Object.entries(data.marks)) {
      if (!Object.hasOwn(regions,key) || !isHex(value)) invalid();
      dog.marks[key] = value;
    }
  }
  if (Object.hasOwn(data,'markingMap')) {
    const map=data.markingMap;
    if (!plain(map) || !Object.hasOwn(map,'face')) invalid();
    const dense=map.face?.length===sampleGrids.face[1];
    for (const [key,rows] of Object.entries(map)) {
      if (!Object.hasOwn(sampleGrids,key) || !Array.isArray(rows)) invalid();
      const [w,h]=dense ? sampleGrids[key] : gridSize(dog,key);
      if (rows.length!==h || rows.some(row=>typeof row!=='string' || row.length!==w ||
          [...row].some(c=>c!=='.' && !Object.hasOwn(swatches,c)))) invalid();
    }
    dog.markingMap=nativeMap(map,dog);
  }
  return dog;
}

// Only deliberate, checked choices follow the next photo. Reproject the grids to
// the new muzzle once and copy corresponding labels, never the whole old bitmap.
export function keepDetails(next, before, groups) {
  if (!before || !groups.length) return next;
  const out = structuredClone(next);
  if (groups.includes('eyes')) {
    for (const key of ['eyeMode','eyes','leftEye']) out[key] = before[key];
  }
  const zones = {
    brows:['brows'], snout:['muzzleFur','chin','bridge','nose'], patches:['patchL','patchR','blaze'],
    feet:['paws','ankles'], painted:['paint1','paint2','paint3','paint4'],
  };
  const keys = new Set(groups.flatMap(group => zones[group] ?? []));
  if (!keys.size) return out;
  out.marks ??= {};
  for (const key of keys) {
    if (key === 'nose') out.nose = before.nose;
    else if (before.marks?.[key]) out.marks[key] = before.marks[key];
    else delete out.marks[key];
  }
  const original = nativeMap(before.markingMap ?? {},out);
  if (out.markingMap || original.face) {
    out.markingMap ??= {};
    for (const name of new Set([...Object.keys(original),...Object.keys(out.markingMap)])) {
      const [w,h] = gridSize(out,name);
      const rows = out.markingMap[name] ?? Array(h).fill('.'.repeat(w));
      out.markingMap[name] = rows.map((row,y) => [...row].map((current,x) => {
        const old = original[name]?.[y]?.[x] ?? '.';
        if (keys.has(swatches[old])) return old;
        if (keys.has(swatches[current])) return '.';
        return current;
      }).join(''));
    }
  }
  return out;
}

export function swapTemplate(source, preset) {
  return applyCoat({ ...presetDog(preset), accessory:source.accessory },source);
}

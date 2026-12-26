// Optional identity layer for the lab. All geometry, rig nodes and tone ramps come
// from voxel_pet. No changes to the editor's saved configuration or entry points.
import { buildDog, disposeDog } from '../src/model.js';
import { encodeDogGLB } from '../src/dog-export.js';
import { applyMarkings } from './paint.js';
import { nativeMap } from './pixels.js';

const TOP = 2, BOTTOM = 3, FRONT = 4;
const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (n, count) => Math.max(0, Math.min(n, count - 1));

// Face numbering, one-pixel gutters and mesh names follow texture() in src/model.js.
// x=0 on the +Z face is the dog's right. The eye row and nose are never painted over.
export function colorAt(marks, name, face, x, y, w, h) {
  const side = face < TOP;
  const dist = face === 0 ? x : w - 1 - x;
  if (name === 'Head') {
    const center = x === 2 || x === 3;
    const right = x < 3;
    if (face === FRONT) {
      if (y === 2 && !center) return;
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
    if (face === BOTTOM && name !== 'Lower jaw') return;
    if (face === TOP && name !== 'Upper muzzle') return;
    const middle = w === 4 ? x === 1 || x === 2 : x === 1;
    if (middle && (face === FRONT && name === 'Upper muzzle' || face === TOP && y === h - 1)) return;
    return marks.muzzleFur;
  }
  if (/^(Upright ear|Small ear|Ear flap|Ear lobe|Ear fringe|Ear fold|Folded tip|Bat ear|Semi ear) /.test(name)) return marks.earFur;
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
    if (face === TOP || (face !== FRONT && face !== BOTTOM && y < Math.ceil(h * .45))) return marks.back;
  }
  if (/^(Front|Back) leg /.test(name)) {
    if (face === BOTTOM || (face !== TOP && y === h - 1)) return marks.paws;
    if (face !== TOP && y >= Math.max(1, h - 2)) return marks.ankles;
  }
}

// A solid-color sibling gives the exact texel (including the original six-tone
// variation, seams and AO) for each chosen color. Only the final model is exported.
export function buildPhotoDog(dog) {
  const { marks = {}, markingMap, ...base } = dog;
  const model = buildDog(base);
  const donors = new Map();
  try {
    if (markingMap) {
      const pixels=nativeMap(markingMap,dog);
      applyMarkings(model,{...dog,markingMap:pixels},colorAt);
      model.userData.marks = { ...marks };
      model.userData.markingMap = pixels;
      return model;
    }
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      const { width: w, height: h, depth: d } = mesh.geometry.parameters;
      const map = mesh.material.map;
      const { width, height } = map.image;
      const tw = width / 3, th = height / 2;
      if (tw !== Math.max(w, d) + 2 || th !== Math.max(h, d) + 2) {
        throw new Error('工坊贴图布局已改变，请检查取色区域。');
      }
      const faces = [[d,h], [d,h], [w,d], [w,d], [w,h], [w,h]];
      const ctx = map.image.getContext('2d');
      const sources = new Map();
      for (const [face, [cols, rows]] of faces.entries()) {
        for (let j = -1; j <= rows; j++) {
          for (let i = -1; i <= cols; i++) {
            const c = colorAt(marks, mesh.name, face, clamp(i, cols), clamp(j, rows), cols, rows);
            if (!c || !HEX.test(c)) continue;
            if (!donors.has(c)) donors.set(c, buildDog({ ...base, pattern: 'solid', coat: c, accent: c }));
            if (!sources.has(c)) sources.set(c, donors.get(c).getObjectByName(mesh.name).material.map.image);
            const x = face % 3 * tw + 1 + i;
            const y = Math.floor(face / 3) * th + 1 + j;
            ctx.drawImage(sources.get(c), x, y, 1, 1, x, y, 1, 1);
          }
        }
      }
      if (sources.size) map.needsUpdate = true;
    });
    model.userData.marks = { ...marks };
    return model;
  } catch (error) {
    disposeDog(model);
    throw error;
  } finally {
    for (const donor of donors.values()) disposeDog(donor);
  }
}

export async function exportGlb(dog, options) {
  const model = buildPhotoDog(dog);
  try {
    return await encodeDogGLB(model, options);
  } finally {
    disposeDog(model);
  }
}

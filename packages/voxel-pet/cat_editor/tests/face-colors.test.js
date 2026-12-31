import test from 'node:test';
import assert from 'node:assert/strict';
import { presetCat } from '../src/config.js';
import { readCatJSON } from '../src/normalize.js';
import { buildCat, disposeCat } from '../src/model.js';
import { repaint } from '../../src/voxel.js';
import { createExpressionOverlay } from '../../src/expressions.js';

globalThis.document = {
  createElement() {
    const pixels = [];
    const ctx = { fillRect(x, y) { (pixels[y] ??= [])[x] = this.fillStyle; } };
    return { pixels, getContext: () => ctx };
  },
};

function textures(model) {
  const snapshot = {};
  model.traverse(mesh => {
    if (mesh.isMesh) snapshot[mesh.name] = JSON.stringify(mesh.material.map.image.pixels);
  });
  return snapshot;
}

function front(model, name) {
  const mesh = model.getObjectByName(name);
  const { width, height, depth } = mesh.geometry.parameters;
  const top = Math.max(height, depth) + 3;
  const left = Math.max(width, depth) + 3;
  return mesh.material.map.image.pixels.slice(top, top + height).map(row => row.slice(left, left + width));
}

const pale = css => /^rgb\(/.test(css) && css.match(/\d+/g).every(x => Number(x) >= 176);

test('face colors survive serialization and invalid values are ignored independently', () => {
  const cat = presetCat('american');
  const read = options => readCatJSON(JSON.stringify({ ...cat, ...options }));
  assert.deepEqual(read({}), cat);
  assert.deepEqual(read({ muzzleColor:'#DDEEFF', cheekColor:'#Aa11bb' }),
    { ...cat, muzzleColor:'#ddeeff', cheekColor:'#aa11bb' });
  for (const bad of [null, [], ['#456789'], 22, '#abc', '#abcdef00', 'auto']) {
    assert.deepEqual(read({ muzzleColor:bad, cheekColor:'#bbbbbb' }), { ...cat, cheekColor:'#bbbbbb' });
    assert.deepEqual(read({ cheekColor:bad, muzzleColor:'#dddddd' }), { ...cat, muzzleColor:'#dddddd' });
  }
});

test('tabby and spotted cats may have white only on the snout and keep a colored bib', () => {
  for (const pattern of ['tabby', 'spotted']) {
    for (const face of ['classic', 'ragdoll']) {
      const cat = { ...presetCat('orange-tabby'), pattern, face, coat:'#785030', accent:'#472a15',
        bellyColor:'#694127', nose:'#ad7752', cheeks:'full' };
      const model = buildCat(cat);
      const original = textures(model);
      const cheeks = { ...cat, cheekColor:cat.coat };
      assert.ok(repaint(model, cheeks, buildCat));
      const snout = front(model, 'Muzzle');
      assert.equal(snout[0][1], cat.nose);
      assert.ok(snout[0].every((v, i) => i === 1 || pale(v)));
      for (const part of ['Head', 'Cheek R', 'Cheek L', 'Chest']) {
        assert.ok(!front(model, part).flat().some(pale), part);
      }
      const before = textures(model);
      assert.ok(repaint(model, { ...cheeks, muzzleColor:'#342619' }, buildCat));
      assert.equal(front(model, 'Muzzle')[0][1], cat.nose);
      assert.ok(!front(model, 'Muzzle').flat().some(pale));
      const after = textures(model);
      assert.deepEqual(Object.keys(after).filter(name => after[name] !== before[name]).sort(), ['Lower jaw', 'Muzzle']);
      assert.ok(repaint(model, cat, buildCat));
      assert.deepEqual(textures(model), original);
      assert.ok(!Object.hasOwn(model.userData, 'cheekColor') && !Object.hasOwn(model.userData, 'muzzleColor'));
      disposeCat(model);
    }
  }
});

test('a pale tuxedo face leaves the crown, eyes, ears and dark tail intact through blinks', () => {
  for (const face of ['classic', 'ragdoll']) {
    const cat = { ...presetCat('tuxedo'), face, coat:'#121212', accent:'#ffffff', backColor:'#ffffff' };
    const model = buildCat(cat);
    const before = textures(model);
    const eyes = front(model, 'Head')[face === 'classic' ? 1 : 2];
    const options = { ...cat, cheekColor:'#ffffff' };
    assert.ok(repaint(model, options, buildCat));
    const after = textures(model);
    const changed = Object.keys(after).filter(name => before[name] !== after[name]);
    assert.ok(changed.includes('Head'));
    assert.ok(changed.every(name => /^(Head|Cheek |Eyelid )/.test(name)));
    const head = front(model, 'Head');
    assert.ok(head[0].every(pale));
    assert.ok(head.at(-1).every(pale));
    const eyeRow = head[face === 'classic' ? 1 : 2];
    for (const x of face === 'classic' ? [0, 1, 4, 5] : [1, 4]) assert.equal(eyeRow[x], eyes[x]);
    assert.ok(model.getObjectByName('Head').material.map.image.pixels.flat().some(p => /^rgb\(/.test(p) && !pale(p)));
    for (const lid of ['Eyelid L', 'Eyelid R']) {
      assert.ok(front(model, lid)[0].every(pale));
    }
    const overlay = createExpressionOverlay(model, { petKind:'cat', options });
    overlay.setMode('happy');
    for (const side of ['R', 'L']) {
      const bg = overlay.group.getObjectByName('ExpressionEye' + side).material.map.image.pixels[1][0];
      assert.ok(pale(bg), String(bg));
    }
    overlay.dispose();
    disposeCat(model);
  }
});

test('inactive face colors do not affect other fur masks', () => {
  for (const pattern of ['solid', 'point', 'ragdoll', 'tortie', 'calico']) {
    const cat = { ...presetCat('ragdoll'), pattern };
    const model = buildCat(cat);
    const original = textures(model);
    assert.ok(repaint(model, { ...cat, cheekColor:'#ff0000', muzzleColor:'#ff0000' }, buildCat));
    assert.deepEqual(textures(model), original);
    disposeCat(model);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Scene } from 'three';
import { PRESETS as dogs, presetDog } from '../src/config.js';
import { PRESETS as cats, presetCat } from '../cat_editor/src/config.js';
import { createCompanion } from '../src/exports/companion.js';

globalThis.document = { createElement(tag) {
  assert.equal(tag, 'canvas');
  return { getContext: () => ({ fillRect() {} }) };
} };

test('all workshop breeds keep their own painted mesh, gait and bounded Space scale', () => {
  const scene = new Scene();
  for (const [species, presets, create] of [['dog', dogs, presetDog], ['cat', cats, presetCat]]) {
    for (const id of Object.keys(presets)) {
      const config = { ...create(id), coat: '#118a80' };
      const pet = createCompanion(species, config);
      const model = pet.root.children[0];
      assert.equal(model.userData.coat, config.coat);
      assert.ok(pet.height >= .52 && pet.height <= .94);
      scene.add(pet.root);
      const leg = model.getObjectByName('LegFL');
      const initial = leg.quaternion.clone();
      let moved = false;
      for (const speed of [0, .9, 1.8, 5, 8, 0]) {
        for (let frame = 0; frame < 8; frame++) pet.update(1 / 60, speed);
        const bounds = new Box3().setFromObject(pet.root);
        assert.ok(Number.isFinite(bounds.max.y) && bounds.min.y > -.1 && bounds.min.y < .4, id);
        moved ||= leg.quaternion.angleTo(initial) > .01;
      }
      assert.ok(moved, id);
      let disposed = 0;
      model.traverse(node => node.material?.map?.addEventListener('dispose', () => disposed++));
      pet.dispose();
      assert.ok(disposed > 0);
      assert.equal(scene.children.length, 0);
    }
  }
  assert.throws(() => createCompanion('dog', { preset: 'missing' }));
});

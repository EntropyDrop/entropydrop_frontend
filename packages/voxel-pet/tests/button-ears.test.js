import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { buildDog, disposeDog, presetDog } from '../src/exports/dog.js';
import { repaint } from '../src/voxel.js';

globalThis.document = {
  createElement() {
    const pixels = [];
    const context = { fillRect(x, y) { (pixels[y] ??= [])[x] = this.fillStyle; } };
    return { pixels, getContext: () => context };
  },
};

test('button ears fold down from the crown and clear the eyes on both sides', () => {
  const config = { ...presetDog('pug'), head: 'wide', earStyle: 'button' };
  const dog = buildDog(config);
  try {
    dog.updateMatrixWorld(true);
    const head = dog.getObjectByName('Head');
    const skull = new Box3().setFromObject(head, true);
    for (const side of ['L', 'R']) {
      const fold = dog.getObjectByName('Ear fold ' + side);
      const flap = dog.getObjectByName('Ear flap ' + side);
      const root = new Box3().setFromObject(fold, true);
      assert.ok(root.intersectsBox(skull));
      assert.ok(root.intersectsBox(new Box3().setFromObject(flap, true)));
      assert.ok(root.max.y >= skull.max.y && root.max.y < skull.max.y + .1 * dog.scale.y);
      assert.ok(root.max.z < skull.max.z);

      const toHead = head.matrixWorld.clone().invert().multiply(flap.matrixWorld);
      const vertices = flap.geometry.attributes.position;
      const { width, height, depth } = flap.geometry.parameters;
      const tip = new Box3();
      for (let i = 0; i < vertices.count; i++) {
        const p = new Vector3().fromBufferAttribute(vertices, i);
        // Ground contact is tested against the original box in side-lying poses.
        assert.ok(Math.abs(p.x) <= width / 2 && Math.abs(p.z) <= depth / 2);
        if (p.y === -height / 2) tip.expandByPoint(p.applyMatrix4(toHead));
      }
      // The free edge reaches eye level but stays back from the face.
      assert.ok(tip.min.y > -.5 && tip.max.y < .5);
      assert.ok(tip.max.z < head.geometry.parameters.depth / 2);
      // A broad, blunt fold should be visible outside the cheek from both views.
      const outer = side === 'L' ? tip.max.x : -tip.min.x;
      assert.ok(outer - head.geometry.parameters.width / 2 > .65);
      assert.ok(tip.max.z - tip.min.z > 1.4);
    }

    const colors = side => ['Ear fold ', 'Ear flap '].map(name =>
      JSON.stringify(dog.getObjectByName(name + side).material.map.image.pixels));
    const left = colors('L'), right = colors('R');
    assert.ok(repaint(dog, { ...config, marks: { earL: '#f40e19' } }, buildDog));
    assert.ok(colors('L').every((color, i) => color !== left[i]));
    assert.deepEqual(colors('R'), right);
  } finally {
    disposeDog(dog);
  }
});

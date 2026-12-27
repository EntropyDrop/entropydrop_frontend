import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Raycaster, Vector3 } from 'three';
import { presetDog, SHAPE_OPTIONS } from '../src/config.js';
import { INITIAL_AZIMUTH, INITIAL_ELEVATION } from '../src/framing.js';
import { buildDog, disposeDog } from '../src/model.js';
import { PRESETS as cats, presetCat, SHAPE_OPTIONS as catShapes } from '../cat_editor/src/config.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';

globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
const options = key => SHAPE_OPTIONS.find(group => group.key === key).items.map(([value]) => value);

// Sample the actual projected silhouette, including tilted ear tips. A box
// overlap alone can't distinguish a secure root from a buried ear.
function visibility(model, target, yaw = 0, elevation = 0) {
  const meshes = new Set();
  target.traverse(part => { if (part.isMesh) meshes.add(part); });
  const back = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, yaw);
  const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new Vector3().crossVectors(back, right);
  const ray = new Raycaster(new Vector3(), back.clone().negate());
  const box = new Box3().setFromObject(target);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const span = axis => Math.abs(axis.x)*size.x + Math.abs(axis.y)*size.y + Math.abs(axis.z)*size.z;
  const width = span(right), height = span(up);
  let total = 0, visible = 0;
  for (let y = 0; y < 14; ++y) {
    for (let x = 0; x < 14; ++x) {
      ray.ray.origin.copy(center).addScaledVector(back, 10)
        .addScaledVector(right, ((x + .5)/14 - .5) * width)
        .addScaledVector(up, ((y + .5)/14 - .5) * height);
      const hits = ray.intersectObject(model);
      if (!hits.some(hit => meshes.has(hit.object))) continue;
      total++;
      if (meshes.has(hits[0].object)) visible++;
    }
  }
  assert.ok(total > 0, target.name);
  return visible / total;
}

test('ear roots stay seated and curly crowns and plush cheeks leave each ear readable', () => {
  for (const preset of ['poodle', 'pomeranian', 'borderCollie', 'sighthound']) {
    for (const head of options('head')) for (const ears of options('ears')) {
      for (const fur of ['curly', 'plush']) {
        const model = buildDog({ ...presetDog(preset), head, ears, fur });
        model.updateMatrixWorld(true);
        const drop = ears === 'floppy' || ears === 'long-floppy';
        const skull = new Box3().setFromObject(model.getObjectByName('Head'));
        if (fur === 'curly') skull.expandByObject(model.getObjectByName('Curly crown'));
        for (const side of ['L', 'R']) {
          const ear = model.getObjectByName('Ear' + side);
          const key = [preset, head, ears, fur, side].join('/');
          const root = ear.getObjectByName('EarPose' + side).children[0];
          assert.ok(skull.intersectsBox(new Box3().setFromObject(root)), key + ' detached');
          assert.ok(visibility(model, ear) > .6, key + ' hidden from front');
          // The head naturally hides the opposite hanging ear in profile.
          if (!drop || side === 'R') {
            const fraction = visibility(model, ear, INITIAL_AZIMUTH, INITIAL_ELEVATION);
            assert.ok(fraction > .48, key + ' hidden in preview: ' + fraction);
          }
        }
        disposeDog(model);
      }
    }
  }
});

test('both cat ears remain visible above fluffy cheeks across breeds, head widths and ear shapes', () => {
  for (const preset of Object.keys(cats)) {
    for (const [ears] of catShapes.find(group => group.key === 'ears').items) {
      for (const [head] of catShapes.find(group => group.key === 'head').items) {
        const cheeks = head === 'standard' ? 'auto' : 'full';
        const model = buildCat({ ...presetCat(preset), ears, head, cheeks, body:'fluffy', bodyScale:145 });
        model.updateMatrixWorld(true);
        for (const side of ['L', 'R']) {
          const ear = model.getObjectByName('Ear' + side);
          const key = [preset, head, ears, side].join('/');
          assert.ok(visibility(model, ear) > .6, key + ' hidden from front');
          assert.ok(visibility(model, ear, INITIAL_AZIMUTH, INITIAL_ELEVATION) > .6, key + ' hidden in preview');
        }
        disposeCat(model);
      }
    }
  }
});

test('collar tags and bandanas clear wire beards and stay connected on short legs', () => {
  for (const accessory of ['collar', 'bandana']) for (const head of options('head')) {
    for (const muzzle of options('muzzle')) for (const small of [false, true]) {
      const dog = { ...presetDog('schnauzer'), accessory, head, muzzle };
      if (small) Object.assign(dog, { body:'low-slung', legScale:55, bodyScale:70 });
      const model = buildDog(dog);
      model.updateMatrixWorld(true);
      const collar = new Box3().setFromObject(model.getObjectByName('Collar'));
      const pendant = model.getObjectByName(accessory === 'collar' ? 'Collar tag' : 'Bandana');
      const key = [accessory, head, muzzle, dog.body].join('/');
      assert.ok(collar.intersectsBox(new Box3().setFromObject(model.getObjectByName('Chest'))), key);
      assert.ok(collar.expandByScalar(1e-6).intersectsBox(new Box3().setFromObject(pendant)), key);
      assert.ok(visibility(model, pendant, -.35, .065) > .75, key + ' hidden in neck view');
      const fraction = visibility(model, pendant, INITIAL_AZIMUTH, INITIAL_ELEVATION);
      assert.ok(fraction > (small ? .1 : .32), key + ' hidden in preview: ' + fraction);
      disposeDog(model);
    }
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, OrthographicCamera, Vector3 } from 'three';
import { PRESETS as dogs, presetDog } from '../src/config.js';
import { buildDog, disposeDog } from '../src/model.js';
import { PRESETS as cats, presetCat } from '../cat_editor/src/config.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';
import { framePet, framePreview, standingBounds, INITIAL_AZIMUTH, INITIAL_ELEVATION } from '../src/framing.js';
import { createTapTracker, pickPetZone } from '../src/pet-touch.js';

globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };

for (const [kind, presets, preset, build, dispose, nose] of [
  ['dog', dogs, presetDog, buildDog, disposeDog, 'Nose'],
  ['cat', cats, presetCat, buildCat, disposeCat, 'Muzzle'],
]) {
  test(kind + ' picks the visible part across breeds, camera angles and zoom levels', () => {
    const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 60);
    for (const id of Object.keys(presets)) {
      const model = build(preset(id));
      const { center, size } = standingBounds(model);
      const part = name => model.getObjectByName(name);
      const frame = (yaw, tilt, zoom, aspect, trueScale = false) =>
        framePet(camera, model, center, size, aspect, yaw, tilt, zoom, false, trueScale);
      function check(name, expected, up = 0) {
        const point = new Box3().setFromObject(part(name)).getCenter(new Vector3());
        point.y += up * model.scale.y;
        point.project(camera);
        const legacy = expected === 'ear' ? 'head' : expected;
        assert.equal(pickPetZone(model, camera, point.x, point.y), legacy, id + ' ' + name);
        assert.equal(pickPetZone(model, camera, point.x, point.y, true), expected, id + ' ' + name);
      }

      frame(INITIAL_AZIMUTH, INITIAL_ELEVATION, 1, 1.33);
      check('EarR', 'ear');
      check(nose, 'nose');
      check('Front leg R', 'pawR');
      assert.equal(pickPetZone(model, camera, -.99, .99), null);

      for (const [yaw, ear] of [[INITIAL_AZIMUTH, 'EarR'], [-INITIAL_AZIMUTH, 'EarL']]) {
        framePreview(camera, model, center, size, 1.3, yaw, INITIAL_ELEVATION, 1);
        check(ear, 'ear');
        check(nose, 'nose');
      }

      frame(0, 0, .8, .8);
      check('Head', 'head', 1);
      // Some folded ears are partly behind the forehead at this angle.
      const ear = new Box3().setFromObject(part('EarL')).getCenter(new Vector3()).project(camera);
      assert.equal(pickPetZone(model, camera, ear.x, ear.y), 'head');
      check('Front leg L', 'pawL');
      check('Front leg R', 'pawR');
      frame(Math.PI, 0, .7, 1.67);
      check('Back leg R', 'body');
      check('Back leg L', 'body');
      const tail = part('TailRig').getObjectByProperty('isMesh', true);
      check(tail.name, 'tail');

      // One foreleg completely occludes the other in profile.
      frame(-Math.PI / 2, 0, 1.3, 1.6);
      check(part('Rear torso') ? 'Rear torso' : 'Torso', 'body');
      check('Front leg L', 'pawR');
      part('LegFR').visible = false;
      check('Front leg L', 'pawL');
      frame(0, 0, .9, 1.8, true);
      check(nose, 'nose');
      dispose(model);
    }
  });
}

test('the preview leaves air between ears for orbit and respects occlusion by the skull', () => {
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 60);
  for (const [model, dispose] of [[buildDog(presetDog('pug')), disposeDog], [buildCat(presetCat('siamese')), disposeCat]]) {
    const { center, size } = standingBounds(model);
    framePreview(camera, model, center, size, 1, 0, 0, 1);
    const bounds = name => new Box3().setFromObject(model.getObjectByName(name));
    const left = bounds('EarL');
    const gap = left.getCenter(new Vector3());
    gap.x = 0;
    gap.y = (left.max.y + bounds('Head').max.y) / 2;
    assert.ok(new Box3().setFromObject(model).containsPoint(gap));
    gap.project(camera);
    assert.equal(pickPetZone(model, camera, gap.x, gap.y, true), null);
    // From straight ahead a pug's folded ear starts behind its head.
    const p = left.getCenter(new Vector3()).project(camera);
    assert.equal(pickPetZone(model, camera, p.x, p.y, true), model.name === 'VoxelPup' ? 'head' : 'ear');
    dispose(model);
  }
});

test('the portrait layer ignores a hidden body and the pick follows a posed head', () => {
  const model = buildCat(presetCat('siamese'));
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 60);
  const { center, size } = standingBounds(model);
  framePet(camera, model, center, size, 1, 0, 0, 1, false, false);
  const head = model.getObjectByName('HeadRig');
  head.traverse(node => node.layers.enable(1));
  camera.layers.set(1);
  const pick = name => {
    const point = model.getObjectByName(name).getWorldPosition(new Vector3()).project(camera);
    return pickPetZone(model, camera, point.x, point.y);
  };
  assert.equal(pick('Front leg L'), null);
  head.rotation.y = .53;
  assert.equal(pick('Muzzle'), 'nose');
  model.getObjectByName('Muzzle').material.visible = false;
  assert.notEqual(pick('Muzzle'), 'nose');
  assert.equal(pickPetZone(model, camera, 1.1, 0), null);
  assert.equal(pickPetZone(model, camera, NaN, 0), null);
  disposeCat(model);
});

const pointer = (pointerId, timeStamp, clientX = 0, clientY = 0) =>
  ({ pointerId, timeStamp, clientX, clientY });

test('small jitter is a single tap, a drag returning to its start stays a drag', () => {
  const tracker = createTapTracker();
  tracker.down(pointer(1, 0));
  assert.equal(tracker.move(pointer(1, 50, 8)), true);
  assert.equal(tracker.up(pointer(1, 95, 4, 4)), true);
  assert.equal(tracker.up(pointer(1, 96)), false);
  tracker.down(pointer(1, 100));
  assert.equal(tracker.move(pointer(1, 130, 6, 6)), false);
  assert.equal(tracker.move(pointer(1, 140)), false);
  assert.equal(tracker.up(pointer(1, 150)), false);
  tracker.down(pointer(1, 160));
  assert.equal(tracker.up(pointer(1, 190, 0, 9)), false);
});

test('pinching never taps on either release order and the next finger starts fresh', () => {
  const tracker = createTapTracker();
  for (const [first, second] of [[1, 2], [2, 1]]) {
    tracker.down(pointer(1, 0));
    tracker.down(pointer(2, 10));
    assert.equal(tracker.move(pointer(1, 20)), false);
    assert.equal(tracker.up(pointer(first, 50)), false);
    assert.equal(tracker.up(pointer(second, 60)), false);
    tracker.down(pointer(3, 70));
    assert.equal(tracker.up(pointer(3, 100)), true);
  }
});

test('cancellation, secondary buttons, mismatched releases and long presses never tap', () => {
  const tracker = createTapTracker();
  tracker.down(pointer(1, 0));
  assert.equal(tracker.up(pointer(2, 5)), false);
  tracker.cancel();
  assert.equal(tracker.up(pointer(1, 50)), false);
  tracker.down({ ...pointer(1, 60), button: 2 });
  assert.equal(tracker.up(pointer(1, 80)), false);
  tracker.down(pointer(1, 100));
  assert.equal(tracker.up(pointer(1, 800)), false);
  tracker.down(pointer(1, 900));
  assert.equal(tracker.up(pointer(1, 950)), true);
});

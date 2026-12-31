import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildDog, buildDogAnimations, disposeDog, presetDog } from '../src/exports/dog.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { repaint } from '../src/voxel.js';

globalThis.document = {
  createElement() {
    const pixels = [];
    const ctx = { fillRect(x, y) { (pixels[y] ??= [])[x] = this.fillStyle; } };
    return { pixels, getContext: () => ctx };
  },
};

const chihuahua = {
  ...presetDog('chihuahua'), head: 'standard', muzzle: 'short', faceStyle: 'chihuahua',
  ears: 'upright', earStyle: 'pointed', bodyLength: 'long',
};
const tall = { ...presetDog('rottweiler'), headHeight: 'tall' };
const drop = { ...presetDog('dalmatian'), earStyle: 'drop' };
const button = { ...presetDog('pug'), earStyle: 'button' };
const bounds = (dog, name) => new THREE.Box3().setFromObject(name ? dog.getObjectByName(name) : dog);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' differs from ' + b);

function withDog(config, check) {
  const dog = buildDog(config);
  try {
    dog.updateMatrixWorld(true);
    check(dog);
  } finally {
    disposeDog(dog);
  }
}

test('taller heads rise from the neck seam without lifting the shoulders or adding a second crown', () => {
  for (const preset of ['labrador', 'rottweiler']) {
    const original = presetDog(preset);
    withDog(original, old => withDog({ ...original, headHeight: 'tall' }, dog => {
      const head = bounds(dog, 'Head');
      const before = bounds(old, 'Head');
      near(head.min.y, before.min.y);
      near(head.min.z, before.min.z);
      assert.ok(head.max.y > before.max.y + .8 * dog.scale.y);
      assert.ok(head.intersectsBox(bounds(dog, 'Chest')));
      near(dog.userData.rigMeta.shoulderHeightCm, old.userData.rigMeta.shoulderHeightCm);
      const crown = new THREE.Vector3(...dog.userData.rigMeta.crownLocalHead);
      const face = dog.getObjectByName('HeadRig');
      near(face.localToWorld(crown).y, head.max.y + .15 * face.getWorldScale(new THREE.Vector3()).y);
      assert.equal(dog.getObjectByName('Crown tuft'), undefined);
      assert.equal(repaint(dog, original, buildDog), false);
    }));
  }
});

test('long toy dogs have a smaller head and move the paws, neck and tail with the torso ends', () => {
  for (const [preset, ratio] of [['chihuahua', .84], ['pomeranian', .91], ['bichon', .94]]) {
    const original = { ...presetDog(preset), body: 'toy' };
    if (preset === 'bichon') original.ears = 'long-floppy';
    withDog(original, old => withDog({ ...original, bodyLength: 'long' }, dog => {
      const body = bounds(dog, 'Torso');
      const unit = dog.scale.z;
      near(body.max.z - body.min.z, 9 * unit);
      near(body.max.y, bounds(old, 'Torso').max.y);
      near(bounds(dog, 'Head').max.x, bounds(old, 'Head').max.x * ratio);
      if (preset === 'pomeranian') {
        near(bounds(dog, 'Cheek ruff L').max.x, bounds(old, 'Cheek ruff L').max.x * ratio);
      }
      if (preset === 'bichon') {
        near(bounds(dog, 'Curly crown').max.x, bounds(old, 'Curly crown').max.x * ratio);
        for (const side of ['L', 'R']) {
          const fringe = bounds(dog, 'Ear fringe ' + side);
          const lobe = bounds(dog, 'Ear lobe ' + side);
          assert.ok(fringe.intersectsBox(lobe) && fringe.min.y > lobe.min.y);
          assert.ok(fringe.max.x - fringe.min.x > lobe.max.x - lobe.min.x);
          assert.ok(lobe.min.y > bounds(dog, 'Front leg ' + side).max.y);
        }
      }
      near(bounds(dog, 'Head').min.z, body.max.z);
      assert.ok(bounds(dog, 'Head').intersectsBox(bounds(dog, 'Chest')));
      near(dog.getObjectByName('TailRig').getWorldPosition(new THREE.Vector3()).z, body.min.z);
      for (const [i, leg] of ['Front leg R', 'Back leg R', 'Front leg L', 'Back leg L'].entries()) {
        const paw = bounds(dog, leg);
        const center = paw.getCenter(new THREE.Vector3());
        near(center.z, i % 2 ? body.min.z + 1.5 * unit : body.max.z - 1.5 * unit);
        near(center.x, dog.userData.paws[i][0]);
        near(center.z, dog.userData.paws[i][1]);
        near(paw.min.y, 0);
        assert.ok(paw.intersectsBox(body));
      }
      assert.equal(repaint(dog, original, buildDog), false);
    }));
  }
});

test('chihuahua snout, tongue and nose target agree across all paint grids and the lids cover the eyes', () => {
  let previous = 0;
  for (const [i, muzzle] of ['flat', 'short', 'regular', 'long'].entries()) {
    withDog({ ...chihuahua, muzzle }, dog => {
      const { muzzleDepth, noseLocalHead } = dog.userData.rigMeta;
      assert.ok(muzzleDepth > previous);
      previous = muzzleDepth;
      if (muzzle === 'short') assert.ok(muzzleDepth <= 1.2);
      const head = bounds(dog, 'Head');
      const nose = bounds(dog, 'Nose');
      const face = dog.getObjectByName('HeadRig');
      const scaleZ = face.getWorldScale(new THREE.Vector3()).z;
      for (const name of ['Upper muzzle', 'Upper lip', 'Lower jaw']) {
        const jaw = bounds(dog, name);
        assert.equal(dog.getObjectByName(name).geometry.parameters.depth, i + 1);
        near(jaw.min.z, head.max.z);
        near(jaw.max.z, head.max.z + muzzleDepth * scaleZ);
        near(jaw.max.z, nose.min.z);
        assert.ok(jaw.max.x < head.max.x / 2);
      }
      near(dog.getObjectByName('TongueMidRig').position.z, muzzleDepth);
      const target = face.localToWorld(new THREE.Vector3(...noseLocalHead));
      near(target.z, nose.max.z);
      near(target.y, (nose.max.y + nose.min.y) / 2);
      for (const side of ['L', 'R']) {
        // The expression decal always replaces exactly one painted eye row.
        const iris = bounds(dog, 'Iris ' + side);
        const row = (head.max.y - head.min.y) / 5;
        near(iris.min.y, head.min.y + 2 * row);
        near(iris.max.y, head.min.y + 3 * row);
        assert.ok(Math.min(Math.abs(iris.min.x), Math.abs(iris.max.x)) >= head.max.x / 3);
        const lid = dog.getObjectByName('Eyelid' + side);
        lid.scale.setScalar(1);
        lid.updateMatrixWorld(true);
        const cover = bounds(dog, 'Eyelid mesh ' + side);
        for (const name of ['Iris ', 'Eye glint ']) {
          const eye = bounds(dog, name + side);
          assert.ok(cover.min.x <= eye.min.x && cover.max.x >= eye.max.x);
          assert.ok(cover.min.y <= eye.min.y && cover.max.y >= eye.max.y);
          assert.ok(cover.min.z > eye.max.z);
        }
      }
    });
  }
});

function checkEarRoots(dog) {
  const head = dog.getObjectByName('Head');
  const { width, height, depth } = head.geometry.parameters;
  const inverse = head.matrixWorld.clone().invert();
  for (const side of ['L', 'R']) {
    const root = dog.getObjectByName('Bat ear root ' + side);
    const points = root.geometry.attributes.position;
    const toHead = inverse.clone().multiply(root.matrixWorld);
    for (let i = 0; i < points.count; i++) {
      if (points.getY(i) >= 0) continue;
      const p = new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(toHead);
      assert.ok(Math.abs(p.x) < width / 2 && Math.abs(p.y) < height / 2 && Math.abs(p.z) < depth / 2);
    }
  }
}

test('chihuahua extends the original three-pixel ear into the head without narrowing its base', () => {
  withDog(chihuahua, dog => {
    const head = dog.getObjectByName('Head');
    assert.equal(head.geometry.attributes.position.count, 24);
    checkEarRoots(dog);
    for (const side of ['L', 'R']) {
      const ear = dog.getObjectByName('Bat ear pointed ' + side);
      const root = dog.getObjectByName('Bat ear root ' + side);
      assert.equal(ear.parent, root.parent);
      near(ear.scale.y * 3, 2.72);
      const seam = new Map();
      for (const mesh of [ear, root]) {
        const points = mesh.geometry.attributes.position;
        for (let i = 0; i < points.count; i++) {
          if (mesh === ear && points.getY(i) > 0) continue;
          const p = new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrix);
          near(Math.abs(p.x), 1.62);
          near(Math.abs(p.z), .45);
          if (mesh === root && points.getY(i) < 0) {
            near(p.y, -1.22);
            continue;
          }
          near(p.y, 0);
          const corner = [Math.sign(p.x), Math.sign(p.z)].join();
          if (mesh === ear) seam.set(corner, p);
          else near(seam.get(corner).distanceTo(p), 0);
        }
      }
      assert.equal(seam.size, 4);
    }
  });
});

test('bicolor chihuahua keeps a tan forehead, pale bib and low hind toes unless explicitly painted', () => {
  const config = { ...chihuahua, pattern: 'bicolor', coat: '#b98d6a', accent: '#f5f0e8' };
  withDog(config, dog => {
    const image = name => dog.getObjectByName(name).material.map.image;
    const front = (name, x, y) => {
      const { pixels, width, height } = image(name);
      return pixels[height / 2 + 1 + y][width / 3 + 1 + x];
    };
    const pale = css => css.match(/\d+/g).every(value => Number(value) > 190);
    const forehead = () => front('Head', 2, 0);
    const original = forehead();
    assert.ok(!pale(original));
    assert.ok(pale(front('Head', 2, 4)));
    assert.ok(image('Chest').pixels.flat().some(pale));
    for (const name of ['Front leg L', 'Front leg R', 'Haunch L', 'Tail tip']) {
      assert.ok(!image(name).pixels.flat().some(pale), name);
    }
    const rows = dog.getObjectByName('Back leg L').geometry.parameters.height;
    assert.ok(pale(front('Back leg L', 0, rows - 1)));
    assert.ok(!pale(front('Back leg L', 0, rows - 2)));
    const marks = { blaze: '#ffffff', paws: '#ffffff' };
    assert.ok(repaint(dog, { ...config, marks }, buildDog));
    assert.ok(pale(forehead()) && image('Front leg L').pixels.flat().some(pale));
    const markingMap = { face: ['..CC..', '......', '......', '......', '......'] };
    assert.ok(repaint(dog, { ...config, marks, markingMap }, buildDog));
    assert.equal(forehead(), original);
    assert.ok(repaint(dog, config, buildDog));
    assert.equal(forehead(), original);
  });
});

test('ear extensions repeat the last painted row, including independent edits and reset', () => {
  withDog(chihuahua, dog => {
    for (const marks of [null, { innerEar: '#b2769a', earL: '#214367', earR: '#804632' }, null]) {
      if (marks) assert.ok(repaint(dog, { ...chihuahua, marks }, buildDog));
      else assert.ok(repaint(dog, chihuahua, buildDog));
      for (const side of ['L', 'R']) {
        const original = dog.getObjectByName('Bat ear pointed ' + side).material.map.image;
        const root = dog.getObjectByName('Bat ear root ' + side).material.map.image;
        // Outside, inside, front and back. Skip the concealed end caps.
        for (const face of [0, 1, 4, 5]) {
          const x = (face % 3) * original.width / 3 + 1, count = face < 2 ? 1 : 3;
          const y = face < 3 ? 0 : 1;
          assert.deepEqual(root.pixels[y * root.height / 2 + 1].slice(x, x + count),
            original.pixels[y * original.height / 2 + 3].slice(x, x + count));
        }
      }
    }
  });
});

test('inner ear color stays on the pinna without a second patch at the tip', () => {
  withDog(chihuahua, dog => {
    const pair = part => ['L', 'R'].map(side =>
      JSON.stringify(dog.getObjectByName('Bat ear ' + part + ' ' + side).material.map.image.pixels));
    const base = pair('pointed'), tips = pair('tip');
    assert.ok(repaint(dog, { ...chihuahua, marks: { innerEar: '#ff77aa' } }, buildDog));
    assert.deepEqual(pair('tip'), tips);
    assert.ok(pair('pointed').every((pixels, i) => pixels !== base[i]));
  });
});

test('ear styles override the base shape and repaint left and right independently, including legacy folds', () => {
  for (const [config, expected, mesh] of [
    [{ ...drop, ears: 'upright' }, 'floppy', 'Ear flap'],
    [{ ...button, ears: 'long-floppy' }, 'folded', 'Ear flap'],
    [{ ...chihuahua, ears: 'folded' }, 'upright', 'Bat ear pointed'],
    [{ ...presetDog('bulldog'), ears: 'folded' }, 'folded', 'Ear fold'],
  ]) withDog(config, dog => {
    assert.equal(dog.userData.rigMeta.ears, expected);
    const left = dog.getObjectByName(mesh + ' L');
    const right = dog.getObjectByName(mesh + ' R');
    assert.equal(left.parent.parent.name, 'EarL');
    assert.equal(right.parent.parent.name, 'EarR');
    const positions = left.geometry.attributes.position;
    const original = positions.array.slice();
    if (config.earStyle) {
      const up = config.earStyle === 'pointed';
      const tip = up ? dog.getObjectByName('Bat ear tip L') : left;
      const points = tip.geometry.attributes.position;
      const rootBox = new THREE.Box3(), tipBox = new THREE.Box3();
      for (let i = 0; i < points.count; i++) {
        const box = (points.getY(i) > 0) === up ? tipBox : rootBox;
        box.expandByPoint(new THREE.Vector3().fromBufferAttribute(points, i));
      }
      const ratio = (tipBox.max.x - tipBox.min.x) / (rootBox.max.x - rootBox.min.x);
      if (config.earStyle === 'button') assert.ok(ratio >= .70 && ratio <= 1);
      else assert.ok(ratio < .5);
      assert.ok(bounds(dog, mesh + ' L').intersectsBox(bounds(dog, 'Head')));
      if (up) assert.ok(bounds(dog, 'Bat ear tip L').min.y > bounds(dog, 'Head').max.y);
    }
    const pixels = m => JSON.stringify(m.material.map.image.pixels);
    const pair = () => [pixels(left), pixels(right)];
    const before = pair();
    const marks = { earFur: '#171519' };
    assert.ok(repaint(dog, { ...config, marks }, buildDog));
    const both = pair();
    assert.notEqual(both[0], before[0]);
    assert.notEqual(both[1], before[1]);
    for (const [i, key] of ['earL', 'earR'].entries()) {
      assert.ok(repaint(dog, { ...config, marks: { ...marks, [key]: '#ff3377' } }, buildDog));
      assert.notEqual(pair()[i], both[i]);
      assert.equal(pair()[1-i], both[1-i]);
    }
    assert.ok(repaint(dog, config, buildDog));
    assert.deepEqual(pair(), before);
    assert.deepEqual(positions.array, original);
  });
});

test('new proportions retain ground clearance in all exported clips and live poses', () => {
  for (const config of [tall, drop, button, chihuahua]) withDog(config, dog => {
    const clips = buildDogAnimations(dog);
    const mixer = new THREE.AnimationMixer(dog);
    const rig = createDogPhysicsRig(dog);
    assert.equal(Object.keys(clips).length, 26);
    for (const [state, clip] of Object.entries(clips)) {
      assert.ok(clip.validate());
      const action = mixer.clipAction(clip).play();
      for (let i = 0; i < 13; i++) {
        mixer.setTime(clip.duration * i / 13);
        assert.ok(bounds(dog).min.y / dog.scale.y >= -.001, config.preset + '/export/' + state);
        if (config === chihuahua) checkEarRoots(dog);
      }
      action.stop();
      rig.setState(state);
      for (let i = 0; i < 24; i++) {
        rig.update(1/30);
        assert.ok(bounds(dog).min.y >= -1e-6, config.preset + '/live/' + state);
        if (config === chihuahua) checkEarRoots(dog);
      }
      rig.setState('none');
    }
    mixer.uncacheRoot(dog);
  });
});

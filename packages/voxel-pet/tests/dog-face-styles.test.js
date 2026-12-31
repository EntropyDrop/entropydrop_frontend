import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildDog, buildDogAnimations, disposeDog, presetDog } from '../src/exports/dog.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { repaint } from '../src/voxel.js';

globalThis.document = {
  createElement() {
    const pixels = [];
    const ctx = { fillRect(x,y) { (pixels[y] ??= [])[x] = this.fillStyle; } };
    return { pixels, getContext: () => ctx };
  },
};

const hound = { ...presetDog('bloodhound'), muzzle:'long', head:'narrow', faceStyle:'hound' };
const bulldog = { ...presetDog('bulldog'), muzzle:'flat', faceStyle:'bulldog' };
const butterfly = { ...presetDog('chihuahua'), ears:'bat', fur:'feathered', earStyle:'butterfly' };
const bounds = (model, name) => new THREE.Box3().setFromObject(name ? model.getObjectByName(name) : model);
const near = (a, b) => assert.ok(Math.abs(a-b)<1e-6, a+' differs from '+b);
function withDog(config, check) {
  const model = buildDog(config);
  try {
    model.updateMatrixWorld(true);
    check(model);
  } finally {
    disposeDog(model);
  }
}

test('styled faces keep one level muzzle, a flush nose and the native jaw and tongue depth', () => {
  for (const config of [hound, bulldog]) {
    for (const [i, muzzle] of ['flat','short','regular','long'].entries()) {
      withDog({ ...config, muzzle }, dog => {
        const { muzzleDepth, noseLocalHead } = dog.userData.rigMeta;
        const head = bounds(dog, 'Head');
        const nose = bounds(dog, 'Nose');
        const upper = bounds(dog, 'Upper muzzle');
        assert.equal(muzzleDepth, i + 1);
        for (const name of ['Upper muzzle','Upper lip','Lower jaw']) {
          const mesh = dog.getObjectByName(name);
          const part = bounds(dog, name);
          assert.equal(mesh.geometry.parameters.depth, i + 1);
          near(part.min.z, head.max.z);
          near(part.max.z, head.max.z + muzzleDepth * dog.scale.z);
          near(part.min.x, upper.min.x);
          near(part.max.x, upper.max.x);
        }
        near(nose.max.y, upper.max.y);
        near(nose.min.y, upper.min.y);
        near(nose.max.z, upper.max.z + .04 * dog.scale.z);
        assert.ok(nose.max.x <= upper.max.x * .5 + 1e-6);
        const target = dog.getObjectByName('HeadRig').localToWorld(new THREE.Vector3(...noseLocalHead));
        near(nose.max.z, target.z);
        near((nose.min.y + nose.max.y) / 2, target.y);
        near(dog.getObjectByName('TongueMidRig').position.z, muzzleDepth);
        // Bare forehead and cheeks. No extra tiers between the nose and eyes.
        for (const piece of ['Nasal bridge','Stop','Nose roll','Brow ridge R','Forehead furrow L','Chin roll','Flew tip L']) {
          assert.equal(dog.getObjectByName(piece), undefined);
        }
        if (config === hound) assert.equal(dog.getObjectByName('Flew L'), undefined);
        else {
          const tongue = bounds(dog, 'Tongue root');
          assert.ok(bounds(dog,'Flew L').min.x > tongue.max.x);
          assert.ok(bounds(dog,'Flew R').max.x < tongue.min.x);
          assert.ok(bounds(dog,'Flew L').min.y < bounds(dog,'Lower jaw').min.y);
        }
      });
    }
  }
});

test('bulldog has one low jowl per side and repaints the brow and muzzle without changing legacy shapes', () => {
  const legacy = presetDog('bulldog');
  withDog(legacy, dog => {
    assert.equal(dog.getObjectByName('Flew L'), undefined);
    assert.equal(repaint(dog, bulldog, buildDog), false);
  });
  withDog(bulldog, dog => {
    assert.equal(repaint(dog, legacy, buildDog), false);
    assert.equal(dog.getObjectByName('Lower jaw').parent.name, 'JawRig');
    assert.equal(dog.getObjectByName('Flew R').parent.name, 'HeadRig');
    const pixels = name => JSON.stringify(dog.getObjectByName(name).material.map.image.pixels);
    const parts = ['Head','Flew R','Flew L'];
    const original = parts.map(pixels);
    assert.ok(repaint(dog, {...bulldog, marks:{blaze:'#123456', muzzleFur:'#cd8765'}}, buildDog));
    parts.forEach((name, i) => assert.notEqual(pixels(name), original[i]));
    assert.ok(repaint(dog, bulldog, buildDog));
    assert.deepEqual(parts.map(pixels), original);
  });
});

test('butterfly ears spread beyond bat ears, retain both hinges and accept independent ear markings', () => {
  const old = presetDog('chihuahua');
  withDog(old, legacy => withDog(butterfly, dog => {
    const size = x => bounds(x,'EarL').getSize(new THREE.Vector3());
    assert.ok(size(dog).x > size(legacy).x && size(dog).y > size(legacy).y);
    assert.equal(repaint(dog,old,buildDog), false);
    const tip = dog.getObjectByName('Bat ear tip L');
    const fringe = dog.getObjectByName('Ear fringe 0 R');
    assert.equal(tip.parent.parent.name,'EarL');
    assert.equal(fringe.parent.parent.name,'EarR');
    const pixels = m => JSON.stringify(m.material.map.image.pixels);
    const left = pixels(tip), right = pixels(fringe);
    assert.ok(repaint(dog, {...butterfly, marks:{earL:'#ffaa45'}}, buildDog));
    assert.notEqual(pixels(tip),left);
    assert.equal(pixels(fringe),right);
  }));
});

test('new shapes keep all animated poses finite and above ground in exports and the live player', () => {
  for (const config of [hound, bulldog, butterfly]) withDog(config, dog => {
    const clips = Object.entries(buildDogAnimations(dog));
    const mixer = new THREE.AnimationMixer(dog);
    const rig = createDogPhysicsRig(dog);
    assert.equal(clips.length,26);
    for (const [state, clip] of clips) {
      assert.ok(clip.validate());
      const action = mixer.clipAction(clip).play();
      for (let i=0; i<13; i++) {
        mixer.setTime(clip.duration*i/13);
        assert.ok(bounds(dog).min.y/dog.scale.y >= -.001, config.preset+'/export/'+state);
      }
      action.stop();
      rig.setState(state);
      for (let i=0; i<24; i++) {
        rig.update(1/30);
        assert.ok(bounds(dog).min.y >= -1e-6, config.preset+'/live/'+state);
      }
      rig.setState('none');
    }
    mixer.uncacheRoot(dog);
  });
});

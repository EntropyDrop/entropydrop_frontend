import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PRESETS, presetCat } from '../src/config.js';
import { buildCat, disposeCat } from '../src/model.js';
import { ANIMATION_OPTIONS, buildCatAnimations } from '../src/animations.js';
import { icon } from '../src/icons.js';

// Minimal 2D canvas mock so model.js texture painting runs cleanly in Node.
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const ctx = {
      fillStyle: '',
      fillRect() {},
    };
    return { width: 0, height: 0, getContext: () => ctx };
  },
};

const ANIMATED_BONES = [
  'BodyRig',
  'HeadRig',
  'EarL',
  'EarR',
  'TailRig',
  'TailTipRig',
  'LegFL',
  'LegFR',
  'LegBL',
  'LegBR',
];

const EXPECTED_CLIPS = [
  'idle',
  'walk',
  'run',
  'sit',
  'loaf',
  'knead',
  'groom',
  'stretch',
  'listen',
  'shake',
  'bat',
  'yawn',
  'roll',
  'stalk',
  'sleep',
  'happy',
];

function withCat(cat, check) {
  const model = buildCat(cat);
  try {
    model.updateMatrixWorld(true);
    return check(model);
  } finally {
    disposeCat(model);
  }
}

function bounds(model, name) {
  model.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(name ? model.getObjectByName(name) : model);
}

test('neckwear fits between chin and floor and stays attached to narrow and broad chests', () => {
  for (const id of ['siamese','american','scottish','maine','white-odd','munchkin']) {
    for (const bodyScale of [70,145]) for (const accessory of ['bell','bowtie','bandana']) {
      withCat({ ...presetCat(id), bodyScale, legScale:55, accessory }, model => {
        const tag = [id,bodyScale,accessory].join(' ');
        const neck = bounds(model,'Neckwear');
        const chin = bounds(model,'Head').min.y;
        const collar = bounds(model,'Collar');
        const shoulders = bounds(model,model.userData.body === 'fluffy' ? 'Fluffy mane' : 'Shoulders');
        assert.ok(neck.min.y > 0 && neck.max.y < chin,tag+' chin and floor');
        assert.ok(collar.intersectsBox(shoulders),tag+' floating band');
        assert.ok(collar.max.x <= shoulders.max.x + .25 * model.scale.y,tag+' overhang');
        for (const part of model.getObjectByName('Neckwear').children) {
          if (part.name === 'Collar') continue;
          const anchor = part.name === 'Bandana tip' ? bounds(model,'Bandana') : collar;
          const charm = bounds(model,part.name);
          assert.ok(charm.expandByScalar(1e-6).intersectsBox(anchor),tag+' detached '+part.name);
          assert.ok(charm.max.z > bounds(model,'ChestRig').max.z,tag+' buried '+part.name);
        }
      });
    }
  }
});

test('a rolling cat folds long ears clear of the shoulders and eyes', () => {
  for (const ears of ['tufted','big-pointed']) for (const body of ['fluffy','munchkin']) {
    withCat({ ...presetCat('british'), ears, body, bodyScale:70, legScale:55 }, model => {
      const mixer = new THREE.AnimationMixer(model);
      const clip = buildCatAnimations(model,'roll').roll;
      mixer.clipAction(clip).play();
      const head = model.getObjectByName('Head');
      const back = model.getObjectByName(body === 'fluffy' ? 'Fluffy mane' : 'Shoulders');
      const parts = [];
      for (const side of ['L','R']) model.getObjectByName('Ear'+side).traverse(p => {
        if (p.isMesh) parts.push(p);
      });
      for (let i=0; i<48; i++) {
        mixer.setTime(clip.duration*i/48);
        model.updateMatrixWorld(true);
        for (const part of parts) {
          const local = frame => new THREE.Box3().setFromBufferAttribute(part.geometry.attributes.position)
            .applyMatrix4(frame.matrixWorld.clone().invert().multiply(part.matrixWorld));
          const at = [ears,body,part.name,i].join(' ');
          assert.ok(local(back).min.z > back.geometry.parameters.depth / 2,at+' pokes through shoulders');
          const face = local(head);
          assert.ok(face.max.z < 2.5 || face.min.y > 1.5,at+' obscures eyes');
        }
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
    });
  }
});

function resetAnimatedBones(model) {
  for (const name of ANIMATED_BONES) {
    const bone = model.getObjectByName(name);
    if (!bone?.userData?.restPos) continue;
    bone.position.fromArray(bone.userData.restPos);
    if (bone.userData.restQuat) bone.quaternion.copy(bone.userData.restQuat);
    else bone.quaternion.identity();
  }
  model.updateMatrixWorld(true);
}

test('ANIMATION_OPTIONS lists the animated clips plus none and every icon exists', () => {
  assert.equal(ANIMATION_OPTIONS.length, EXPECTED_CLIPS.length + 1);
  const ids = ANIMATION_OPTIONS.map(([id]) => id);
  assert.deepEqual(ids, [...EXPECTED_CLIPS,'none']);
  assert.equal(ids.includes('arch'), false);
  for (const [id, label, symbol] of ANIMATION_OPTIONS) {
    assert.ok(label.length > 0, `Empty label for ${id}`);
    const svg = icon(symbol);
    assert.ok(svg.startsWith('<svg '), `Invalid svg wrapper for ${symbol}`);
    assert.ok(!svg.includes('undefined'), `Missing SVG path for icon "${symbol}" (${id})`);
    assert.ok(svg.includes('<path') || svg.includes('<circle') || svg.includes('<rect'), `Empty icon "${symbol}"`);
  }
});

test('all 12 cat presets x all clips validate, loop cleanly, stay above floor, and restore rest bounds', () => {
  const presetIds = Object.keys(PRESETS);
  assert.equal(presetIds.length, 12);

  for (const id of presetIds) {
    withCat(presetCat(id), (model) => {
      const restBounds = bounds(model);
      const clips = buildCatAnimations(model);

      // Building clips must never mutate the source model.
      assert.ok(bounds(model).equals(restBounds), `${id}: buildCatAnimations mutated model`);

      const clipNames = Object.keys(clips);
      assert.equal(clipNames.length, EXPECTED_CLIPS.length, id);
      for (const expected of EXPECTED_CLIPS) {
        assert.ok(clips[expected], `${id}: missing clip "${expected}"`);
      }

      const mixer = new THREE.AnimationMixer(model);
      for (const [state, clip] of Object.entries(clips)) {
        assert.ok(clip.duration > 0, `${id}/${state}: non-positive duration`);
        assert.ok(clip.validate(), `${id}/${state}: clip.validate() failed`);

        // Verify finite values, quaternion hemisphere continuity, and exact loop closure (u=0 == u=1).
        for (const track of clip.tracks) {
          for (let i = 0; i < track.values.length; i++) {
            assert.ok(Number.isFinite(track.values[i]), `${id}/${state}/${track.name}[${i}] non-finite`);
          }
          const stride = track.getValueSize();
          const endOffset = track.values.length - stride;
          if (stride === 4) {
            for (let k = 0; k < endOffset; k += 4) {
              const dot =
                track.values[k] * track.values[k + 4] +
                track.values[k + 1] * track.values[k + 5] +
                track.values[k + 2] * track.values[k + 6] +
                track.values[k + 3] * track.values[k + 7];
              assert.ok(dot >= -1e-5, `${id}/${state}/${track.name} quaternion flip at key ${k / 4} (dot=${dot})`);
            }
            const loopDot =
              track.values[0] * track.values[endOffset] +
              track.values[1] * track.values[endOffset + 1] +
              track.values[2] * track.values[endOffset + 2] +
              track.values[3] * track.values[endOffset + 3];
            assert.ok(Math.abs(loopDot) > 0.9999, `${id}/${state}/${track.name} loop quat mismatch (${loopDot})`);
          } else {
            for (let d = 0; d < stride; d++) {
              assert.ok(
                Math.abs(track.values[d] - track.values[endOffset + d]) < 1e-4,
                `${id}/${state}/${track.name}[${d}] loop position mismatch`,
              );
            }
          }
        }

        // Sample densely across the loop (including off-key fractional times) and confirm zero floor clipping.
        const action = mixer.clipAction(clip).play();
        const frames = state === 'stalk' ? 72 : 48;
        for (let i = 0; i <= frames; i++) {
          mixer.setTime((clip.duration * i) / frames);
          const minYVoxels = bounds(model).min.y / model.scale.y;
          assert.ok(
            minYVoxels >= -0.001,
            `${id}/${state}@${i}/${frames}: clipped below floor (minY=${minYVoxels.toFixed(4)})`,
          );
        }
        action.stop();
        mixer.uncacheClip(clip);

        // Resetting animated bones restores exact rest bounds.
        resetAnimatedBones(model);
        const restored = bounds(model);
        assert.ok(
          restored.min.distanceTo(restBounds.min) < 1e-6 && restored.max.distanceTo(restBounds.max) < 1e-6,
          `${id}/${state}: reset did not restore exact rest bounds`,
        );
      }
      mixer.uncacheRoot(model);
    });
  }
});

test('custom tail styles and extreme body/leg slider combinations remain floor-safe across all clips', () => {
  const extremes = [
    { ...presetCat('orange-tabby'), tail: 'bob', accessory: 'bandana' },
    { ...presetCat('british'), tail: 'curled-up', accessory: 'bell' },
    { ...presetCat('munchkin'), body: 'fluffy', bodyScale: 145, legScale: 55, ears: 'folded', tail: 'curved', accessory: 'bandana' },
    { ...presetCat('siamese'), body: 'oriental', bodyScale: 70, legScale: 155, ears: 'tufted', tail: 'high', accessory: 'bowtie' },
  ];
  for (const cfg of extremes) {
    withCat(cfg, (model) => {
      const clips = buildCatAnimations(model);
      const mixer = new THREE.AnimationMixer(model);
      for (const [state, clip] of Object.entries(clips)) {
        assert.ok(clip.validate(), `${cfg.preset}/${cfg.tail}/${state}`);
        const action = mixer.clipAction(clip).play();
        for (let i = 0; i <= 36; i++) {
          mixer.setTime((clip.duration * i) / 36);
          const minY = bounds(model).min.y / model.scale.y;
          assert.ok(minY >= -0.001, `${cfg.preset}/${cfg.tail}/${state}@${i}: minY=${minY}`);
        }
        action.stop();
        mixer.uncacheClip(clip);
        resetAnimatedBones(model);
      }
      mixer.uncacheRoot(model);
    });
  }
});

test('the cat clips produce distinct, anatomically readable poses', () => {
  withCat(presetCat('orange-tabby'), (model) => {
    const restHeadMinY = bounds(model, 'Head').min.y / model.scale.y;
    const restPawZ = bounds(model, 'Front leg L').max.z;
    const clips = buildCatAnimations(model);
    const mixer = new THREE.AnimationMixer(model);

    function samplePose(name, u) {
      resetAnimatedBones(model);
      const action = mixer.clipAction(clips[name]).play();
      mixer.setTime(clips[name].duration * u);
      const snapshot = {
        all: bounds(model),
        head: bounds(model, 'Head'),
        fl: bounds(model, 'Front leg L'),
        fr: bounds(model, 'Front leg R'),
        tail: bounds(model, 'TailRig'),
      };
      action.stop();
      mixer.uncacheClip(clips[name]);
      return snapshot;
    }

    // 1. Loaf lowers body & head substantially compared to standing rest.
    const loaf = samplePose('loaf', 0.5);
    assert.ok(loaf.head.min.y / model.scale.y < restHeadMinY - 2.0, 'loaf should lower body/head onto floor');

    // 2. Knead alternates front paws: FR lifts at u=0.22 while FL plants, then FL lifts at u=0.72 while FR plants.
    const kneadA = samplePose('knead', 0.22);
    const kneadB = samplePose('knead', 0.72);
    assert.ok(kneadA.fr.min.y > kneadA.fl.min.y + 0.1 * model.scale.y, 'knead should lift FR at u=0.22');
    assert.ok(kneadB.fl.min.y > kneadB.fr.min.y + 0.1 * model.scale.y, 'knead should lift FL at u=0.72');

    // 3. Groom lifts LegFL up toward cheek height while LegFR remains planted.
    const groom = samplePose('groom', 0.25);
    assert.ok(groom.fl.max.y / model.scale.y > 7.0, 'groom should raise LegFL up near cheek');
    assert.ok(groom.fr.min.y / model.scale.y < 0.25, 'groom should keep LegFR planted');

    // 4. Reach forward with both feet before lowering the chin.
    const stretch = samplePose('stretch', .54);
    assert.ok(stretch.fl.max.z > restPawZ + 2*model.scale.y);
    assert.ok(stretch.fr.max.z > restPawZ + 2*model.scale.y);
    assert.ok(stretch.head.min.y / model.scale.y < restHeadMinY - 2);

    // 5. Stalk transitions from low wiggle crouch (on floor) to airborne pounce leap.
    const stalkWiggle = samplePose('stalk', 0.34);
    const stalkLeap = samplePose('stalk', 0.68);
    assert.ok(stalkWiggle.all.min.y / model.scale.y < 0.15, 'stalk wiggle should stay grounded');
    assert.ok(stalkLeap.all.min.y / model.scale.y > 1.5, 'stalk pounce should leap clearly into the air');

    // 6. Sleep lowers head much closer to floor than loaf.
    const sleep = samplePose('sleep', 0.5);
    assert.ok(sleep.head.min.y < loaf.head.min.y - 0.5 * model.scale.y, 'sleep head should rest lower than loaf');

    mixer.uncacheRoot(model);
  });
});

test('new gestures retain their timing and contacts for every breed', () => {
  for (const id of Object.keys(PRESETS)) withCat(presetCat(id),model => {
    const node = name => model.getObjectByName(name);
    const mixer = new THREE.AnimationMixer(model);
    const unit = model.scale.y;
    const { frontLegZ } = model.userData.rigMeta;
    const z = name => node(name).getWorldPosition(new THREE.Vector3()).z / unit;
    const clips = buildCatAnimations(model);
    const pose = (name,u) => {
      const clip = clips[name];
      mixer.stopAllAction();
      mixer.clipAction(clip).play();
      mixer.setTime(clip.duration*u);
      model.updateMatrixWorld(true);
    };
    pose('stretch',.54);
    for (const side of ['L','R']) {
      assert.ok(z('Front leg '+side) > frontLegZ+2.5,id+' short stretch');
      assert.ok(bounds(model,'LegB'+side).min.y/unit < .01);
    }
    pose('listen',.09);
    assert.ok(Math.abs(node('EarL').rotation.z)>.12,id+' ear leads');
    pose('listen',.33);
    assert.ok(node('HeadRig').rotation.z<-.27);
    pose('listen',.76);
    assert.ok(node('HeadRig').rotation.z>.21);
    const [first,fold,second] = [.402,.53,.663].map(u=>{
      pose('bat',u);
      return z('Front leg L');
    });
    assert.ok(first>second+.45 && second>fold+1.5,id+' tap and rebound');
    pose('yawn',.47);
    assert.ok(node('Eyelids').scale.y>.98 && node('JawRig').scale.y>.95);
    assert.ok(node('TongueRig').scale.z>.23);
    pose('yawn',.94);
    assert.ok(node('Eyelids').scale.y<.01 && node('JawRig').scale.y<.02);
    pose('roll',.47);
    assert.ok(node('BodyRig').quaternion.z<-.9);
    const spine = Math.min(bounds(model,'ChestRig').min.y,bounds(model,'LoinRig').min.y);
    assert.ok(spine/unit<.03,id+' roll needs support at the back');
    assert.ok(bounds(model,'EarL').min.y > 0,id+' ear should not bear weight');
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  });
});

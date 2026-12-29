import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimationMixer, Vector3 } from 'three';
import { PRESETS, presetCat } from '../src/config.js';
import { buildCat, disposeCat } from '../src/model.js';
import { buildCatAnimations, createFloorProbe } from '../src/animations.js';
import { createCatPlayer } from '../src/player.js';
import { createPlayer } from '../src/viewport.js';

globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
const cats = Object.keys(PRESETS).map(presetCat);
const extremes = [
  { ...presetCat('munchkin'), legScale:55, bodyScale:70, accessory:'bell' },
  { ...presetCat('american'), body:'munchkin', legScale:60, bodyScale:130, accessory:'bowtie' },
  { ...presetCat('tuxedo'), body:'munchkin', legScale:95, bodyScale:70, accessory:'bandana' },
  { ...presetCat('siamese'), legScale:155, bodyScale:145, accessory:'bandana' },
];

for (const motion of ['bat', 'shake']) test(motion + ' can switch forepaws without moving the support paw off the floor or changing the default reach', () => {
  for (const cat of [...cats, ...extremes]) {
    const model = buildCat(cat);
    const player = createCatPlayer(model);
    const { duration } = buildCatAnimations(model, motion)[motion];
    const floor = createFloorProbe(model);
    // A short cat's elbow can sit below its outstretched paw.
    const part = motion === 'shake' ? 'Front leg ' : 'LegF';
    const left = createFloorProbe(model, model.getObjectByName(part + 'L'));
    const right = createFloorProbe(model, model.getObjectByName(part + 'R'));
    const pad = side => model.getObjectByName('Front leg ' + side).getWorldPosition(new Vector3());
    const peak = duration * (motion === 'shake' ? 1 / 12 : .402);
    player.play(motion, { immediate: true, time: peak });
    const expected = pad('L');
    assert.ok(left() > .8 && right() < .01);
    player.play(motion, { shakeSide: -1 });
    for (let i = 0; i < 30; i++) {
      player.update(peak / 30);
      assert.ok(floor() >= -.001, cat.preset + ' paw switch');
    }
    const actual = pad('R');
    actual.x *= -1;
    assert.ok(actual.distanceTo(expected) < 1e-5, cat.preset + ' mirrored reach');
    assert.ok(right() > .8);
    assert.equal(player.poseTimeline().motion, motion);
    assert.equal(player.poseTimeline().shakeSide, -1);
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 100; i++) {
      player.update(duration / 100);
      assert.ok(floor() >= -.001 && left(false) < .01, cat.preset + ' planted left forepaw');
      if (motion === 'shake') {
        const height = right(false);
        low = Math.min(low, height);
        high = Math.max(high, height);
      }
    }
    if (motion === 'shake') assert.ok(low > .4 && high - low > .3, cat.preset + ' keeps offering a moving paw');
    player.play(motion);
    player.update(peak);
    assert.ok(pad('L').distanceTo(expected) < 1e-5 && right() < .01, cat.preset + ' original clip');
    player.dispose();
    disposeCat(model);
  }
});

test('an interrupted roll and a workshop rebuild preserve the requested paw', () => {
  const model = buildCat(presetCat('calico'));
  const player = createPlayer(model, 'roll');
  player.update(player.reactionDuration / 2);
  player.play('bat', { shakeSide: -1 });
  assert.ok(player.reactionDuration >= 3.1);
  player.update(.36);
  player.update(1);
  const state = player.snapshot();
  assert.equal(state.shakeSide, -1);
  const edited = buildCat(presetCat('british'));
  const restored = createPlayer(edited, 'bat', state);
  assert.ok(createFloorProbe(edited, edited.getObjectByName('LegFR'))() > .8);
  assert.ok(createFloorProbe(edited, edited.getObjectByName('LegFL'))() < .01);
  player.dispose();
  restored.dispose();
  disposeCat(model);
  disposeCat(edited);
});

test('the washing arm stays rigid through lift, wipe, lick, loop and release', () => {
  for (const cat of [...cats,...extremes]) {
    const model = buildCat(cat);
    const player = createCatPlayer(model);
    const clip = buildCatAnimations(model,'groom').groom;
    const { upper,forearm } = model.userData.rigMeta;
    const pos = name => model.getObjectByName(name).getWorldPosition(new Vector3()).divideScalar(model.scale.y);
    assert.ok(!clip.tracks.some(t=>/^(LegFL|ShoulderL|ElbowL|WristL)\.scale$/.test(t.name)));
    const verify = () => {
      const elbow = pos('ElbowL');
      assert.ok(Math.abs(pos('ShoulderL').distanceTo(elbow)-upper) < 1e-5,cat.preset+' upper arm');
      assert.ok(Math.abs(pos('WristL').distanceTo(elbow)-forearm) < 1e-5,cat.preset+' forearm');
      return pos('Front leg L');
    };
    for (const before of ['none','sit','idle']) {
      player.play(before,{immediate:true,time:2.3});
      let previous = verify();
      const check = (frames,limit) => {
        for (let i=0; i<frames; ++i) {
          player.update(1/60);
          const pad = verify();
          assert.ok(previous.distanceTo(pad) < limit,cat.preset+' paw jumped at frame '+i);
          previous = pad;
        }
      };
      player.play('groom');
      check(42,.8);
      check(Math.ceil(clip.duration*60),.30);
      player.play('idle');
      check(42,.85);
    }
    player.dispose();
    disposeCat(model);
  }
});

test('the head moves around a fixed elbow, wrist and paw for the full wash loop', () => {
  const shapes = [
    ...cats, ...extremes,
    { ...presetCat('british'), body:'munchkin', legScale:55, bodyScale:70, muzzle:'wedge', accessory:'bandana' },
    { ...presetCat('siamese'), legScale:75, bodyScale:145, accessory:'bell' },
  ];
  for (const cat of shapes) {
    const model = buildCat(cat);
    const node = name => model.getObjectByName(name);
    const clip = buildCatAnimations(model,'groom').groom;
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    const held = ['ElbowL','Forearm L','WristL','Front leg L'].map(node);
    const heldFloor = createFloorProbe(model,node('LegFL'));
    const support = createFloorProbe(model,node('Front leg R'));
    const anchor = () => held.map(part => part.matrixWorld.clone());
    const check = reference => {
      held.forEach((part,i) => {
        const same = part.matrixWorld.elements.every((v,k) => Math.abs(v-reference[i].elements[k]) < 1e-7);
        assert.ok(same,cat.preset+' translated or rotated '+part.name);
      });
      assert.ok(heldFloor(false)>.05 && Math.abs(support(false))<.001,cat.preset+' wrong support leg');
    };
    mixer.setTime(0);
    model.updateMatrixWorld(true);
    const fixed = anchor();
    const nose = node('Muzzle').getWorldPosition(new Vector3());
    let rub = 0;
    for (let i=1; i<=241; i++) {
      mixer.setTime(clip.duration*i/241);
      model.updateMatrixWorld(true);
      check(fixed);
      const p = node('Muzzle').getWorldPosition(new Vector3());
      rub = Math.max(rub,p.distanceTo(nose)/model.scale.y);
    }
    assert.ok(rub>1.5,cat.preset+' head never leaned into the paw');
    mixer.stopAllAction();
    mixer.uncacheRoot(model);

    const player = createCatPlayer(model);
    player.play('idle',{ immediate:true });
    player.play('groom');
    player.update(.8);
    // Cross two loop seams off the baked key times.
    for (let i=0; i<197; i++) {
      player.update(clip.duration/97);
      model.updateMatrixWorld(true);
      check(fixed);
    }
    player.dispose();
    disposeCat(model);
  }
});

test('pounce holds the head and both forepaws steady while the haunches shift', () => {
  for (const cat of [...cats,...extremes]) {
    const model = buildCat(cat);
    const mixer = new AnimationMixer(model);
    const clip = buildCatAnimations(model,'stalk').stalk;
    mixer.clipAction(clip).play();
    const node = name => model.getObjectByName(name);
    const pos = name => node(name).getWorldPosition(new Vector3()).divideScalar(model.scale.y);
    const feet = ['Front leg L','Front leg R','Back leg L','Back leg R'];
    const floor = feet.map(name => createFloorProbe(model,node(name)));
    const sample = u => {
      mixer.setTime(clip.duration*u);
      model.updateMatrixWorld(true);
      return floor.map(probe => probe(false));
    };
    const focus = ['Head','Front leg L','Front leg R'];
    sample(.21);
    const anchors = focus.map(pos);
    const hips = [], tail = [], steps = [];
    for (let i=0; i<64; ++i) {
      const [fl,fr,bl,br] = sample(.20+i*.0045);
      const at = cat.preset+' crouch '+i;
      assert.ok(Math.max(fl,fr,Math.min(bl,br))<.015,at+' lost footing');
      focus.forEach((name,j)=>assert.ok(pos(name).distanceTo(anchors[j])<.015,at+' slid '+name));
      hips.push(pos('Haunch L').x);
      tail.push(pos('TailRig').x);
      const side = bl>.02 ? 'L' : br>.02 ? 'R' : null;
      if (side && steps.at(-1)!==side) steps.push(side);
    }
    assert.ok(steps.length>=3,cat.preset+' did not alternate hind paws');
    assert.ok(Math.max(...hips)-Math.min(...hips)>.23,cat.preset+' stiff pelvis');
    assert.ok(Math.max(...tail)-Math.min(...tail)>.55,cat.preset+' fixed tail base');
    for (let i=0; i<27; ++i) {
      const launch = sample(.565+i*.002);
      const landing = sample(.735+i*.0015);
      assert.ok(Math.min(...launch)<.015,cat.preset+' took off from the thigh or chest');
      assert.ok(Math.max(landing[0],landing[1])<.015,cat.preset+' landed on a bib or scarf');
    }
    const [fl,fr,bl,br] = sample(.62);
    assert.ok(Math.min(fl,fr)>.4 && Math.max(bl,br)<.03,cat.preset+' hind push');
    assert.ok(Math.min(...sample(.679))>.85,cat.preset+' flight');
    const reach = pos('Front leg L').z-pos('Upper arm L').z;
    const elbow = node('ElbowL').rotation.x;
    const knee = node('KneeL').rotation.x;
    assert.ok(reach>1.9 && pos('Back leg L').z < pos('Haunch L').z-.4,cat.preset+' extension');
    const [left,right,l,r] = sample(.738);
    assert.ok(Math.max(left,right)<.03 && Math.min(l,r)>.08,cat.preset+' forefeet first');
    assert.ok(Math.max(...sample(.78))<.03,cat.preset+' settle');
    assert.ok(node('ElbowL').rotation.x < elbow-.20 && node('KneeL').rotation.x > knee+.20,
      cat.preset+' opposite flexion at landing');
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
});

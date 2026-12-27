import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, presetCat, randomCat, distinctColors, SHAPE_OPTIONS } from '../src/config.js';
import { buildCat, disposeCat } from '../src/model.js';
import { ANIMATION_OPTIONS, buildCatAnimations, createFloorProbe } from '../src/animations.js';
import { createCatPlayer } from '../src/player.js';

globalThis.document = { createElement() { return {getContext: () => ({fillRect(){}})}; } };
const actions = ANIMATION_OPTIONS.map(([id]) => id).filter(id => id !== 'none');
const pose = (model) => {
  const numbers = [];
  model.traverse(node => numbers.push(...node.position, ...node.quaternion, ...node.scale));
  return numbers;
};

test('a grab lifts every cat, keeps the paws moving and resumes the interrupted stride', () => {
  for (const id of Object.keys(PRESETS)) {
    const model = buildCat(presetCat(id));
    const player = createCatPlayer(model);
    const floor = createFloorProbe(model);
    const rest = pose(model);
    const paw = model.getObjectByName('LegFL');
    player.play('walk', { immediate:true, time:.23 });
    const stride = player.time;
    player.play('grab');
    player.update(.3);
    const start = paw.rotation.x;
    let swing = 0;
    for (let frame = 0; frame < 72; frame++) {
      player.update(1/30);
      assert.ok(floor() > .5, id + ' must clear the ground throughout the hold');
      swing = Math.max(swing, Math.abs(paw.rotation.x - start));
    }
    assert.ok(swing > .1, id + ' hanging paw');
    player.play('walk');
    assert.equal(player.time, stride);
    player.play('none');
    assert.deepEqual(pose(model), rest);
    player.dispose();
    disposeCat(model);
  }
});

test('cat rest, startup and every directed transition are grounded and interruptible', t => {
  let pairs=0, stops=0, starts=0, samples=0, minY=Infinity, maxCorrection=0, maxLoafDelta=0;
  for (const id of Object.keys(PRESETS)) {
    const model = buildCat(presetCat(id));
    const floor = createFloorProbe(model);
    const body = model.getObjectByName('BodyRig');
    const rest = pose(model);
    const clips = buildCatAnimations(model);
    const player = createCatPlayer(model);
    const step = () => {
      maxCorrection = Math.max(maxCorrection,player.update(1/60));
      minY = Math.min(minY,floor());
      samples++;
    };
    const stop = () => {
      player.play('none');
      assert.deepEqual(pose(model),rest, id+' static pose');
      stops++;
    };
    for (const start of actions) {
      player.play(start);
      for (let i=0;i<20;i++) step();
      starts++;
      stop();
      for (const end of actions) {
        if (start===end) continue;
        pairs++;
        for (const phase of [0,.25,.5,.75]) {
          player.play(start,{immediate:true,time:clips[start].duration*phase});
          const y0 = body.position.y;
          player.play(end);
          const blendFrames = start === 'roll' ? 45 : 20;
          for (let i=0;i<blendFrames;i++) {
            step();
            if (start==='loaf' && end==='sleep') maxLoafDelta=Math.max(maxLoafDelta,body.position.y-y0);
          }
          stop();
        }
      }
    }
    for (let i=0;i<90;i++) { player.play(actions[(i*7)%actions.length]); step(); step(); }
    stop();
    player.dispose();
    disposeCat(model);
  }
  t.diagnostic(JSON.stringify({ pairs, stops, starts, samples, minY, maxCorrection, maxLoafDelta }));
  const cats = Object.keys(PRESETS).length;
  assert.equal(pairs,cats*actions.length*(actions.length-1));
  assert.equal(starts,cats*actions.length);
  assert(minY>=-.001);
  assert(maxCorrection < .35, 'do not lift the entire body to fix a folded leg');
  assert(maxLoafDelta < .85,'no pop when tucking or stretching the forelegs');
});

test('every body has 21 distinct leg lengths and a continuous head mount', () => {
  for (const [body] of SHAPE_OPTIONS.find(g=>g.key==='body').items) {
    const cat = {...presetCat('orange-tabby'),body};
    let lastHeight = 0, lastMount;
    for (let legScale=55;legScale<=155;legScale+=5) {
      const model = buildCat({...cat,legScale});
      const height = model.userData.rigMeta.legHeight;
      assert(height>lastHeight,body+' failed at '+legScale);
      lastHeight = height;
      disposeCat(model);
    }
    for (let bodyScale=70;bodyScale<=145;bodyScale+=5) {
      const model = buildCat({...cat,bodyScale});
      const z = model.getObjectByName('HeadRig').position.z;
      if (lastMount!==undefined) assert(Math.abs(z-lastMount)<.09,body+' head at '+bodyScale);
      lastMount = z;
      disposeCat(model);
    }
  }
});

test('random coats contrast, even when the user is free to choose a monochrome cat', () => {
  for (let i=0;i<2000;i++) {
    const cat = randomCat();
    assert(distinctColors(cat.coat,cat.accent));
  }
  const cat = presetCat('calico');
  const model = buildCat({...cat,accent:cat.coat});
  assert.equal(model.userData.accent,cat.coat);
  disposeCat(model);
});

test('a roll can be interrupted mid-return, including a cut to rest or a removed action', () => {
  const model = buildCat(presetCat('maine'));
  const rest = pose(model);
  const floor = createFloorProbe(model);
  const roll = buildCatAnimations(model,'roll').roll;
  const player = createCatPlayer(model);
  const repeat = () => {
    player.play('roll',{ immediate:true, time:.51*roll.duration });
    player.play('sleep');
    for (let i=0;i<7;i++) {
      player.update(1/60);
      assert.ok(floor()>-.001);
    }
  };
  for (const id of ['none','arch']) {
    repeat();
    player.play(id);
    player.update(.1);
    assert.deepEqual(pose(model),rest);
  }
  repeat();
  player.play('groom');
  for (let i=0;i<82;i++) {
    player.update(1/60);
    assert.ok(floor()>-.001);
  }
  const expected = buildCat(presetCat('maine'));
  const reference = createCatPlayer(expected);
  reference.play('groom',{ immediate:true, time:player.time });
  const actual = pose(model);
  pose(expected).forEach((n,i)=> assert.ok(Math.abs(n-actual[i])<1e-5));
  player.dispose();
  reference.dispose();
  disposeCat(model);
  disposeCat(expected);
});

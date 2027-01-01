import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, OrthographicCamera, Vector3 } from 'three';
import { presetCat } from '../cat_editor/src/config.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';
import { buildCatAnimations } from '../cat_editor/src/animations.js';
import { createPlayer as catPlayer } from '../cat_editor/src/viewport.js';
import { PRESETS, presetDog } from '../src/config.js';
import { ANIMATION_OPTIONS } from '../src/animations.js';
import { buildDog, disposeDog } from '../src/model.js';
import { createPlayer as dogPlayer } from '../src/viewport.js';
import { createReactions } from '../src/reactions.js';

globalThis.document = { createElement:() => ({ getContext:() => ({ fillRect() {} }) }) };
const disabled = { managed:true, enabled:false };

test('cat reactions end on an actual clip seam, including the initial wash lift', () => {
  for (const id of ['bengal','ragdoll']) {
    const model = buildCat(presetCat(id));
    const player = catPlayer(model,'idle');
    const clips = buildCatAnimations(model);
    for (const [name,clip] of Object.entries(clips)) {
      if (name === 'idle') continue;
      player.play(name);
      const seconds = player.reactionDuration;
      assert.ok(seconds >= 3.1 && seconds < 3.1 + clip.duration,id+' '+name);
      for (let t=0; t<seconds; t+=1/30) player.update(Math.min(seconds-t,1/30));
      const { time } = player.snapshot();
      assert.ok(Math.min(time,clip.duration-time) < 1e-6,id+' '+name+' incomplete');
      if (name === 'groom') assert.equal(player.framing.weight,1);
      player.play('idle');
      for (let i=0; i<24; i++) player.update(1/30);
      assert.equal(player.framing,null);
    }
    player.dispose();
    disposeCat(model);
  }
});

test('a new cat reaction mid-roll includes the time to get upright', () => {
  const model = buildCat(presetCat('bengal'));
  const player = catPlayer(model,'roll');
  player.update(player.reactionDuration/2);
  player.play('groom');
  const seconds = player.reactionDuration;
  const period = buildCatAnimations(model,'groom').groom.duration;
  assert.ok(seconds >= period + .36);
  player.update(.36);
  assert.ok(Math.abs(seconds - .36 - player.reactionDuration) < 1e-6);
  player.update(seconds - .36);
  const { time } = player.snapshot();
  assert.ok(Math.min(time,period-time) < 1e-6);
  assert.equal(player.framing.weight,1);
  player.dispose();
  disposeCat(model);
});

test('dog reaction times cover every breed without stopping selected loops', () => {
  for (const id of Object.keys(PRESETS)) {
    const model = buildDog(presetDog(id));
    const player = dogPlayer(model,'idle');
    for (const [name] of ANIMATION_OPTIONS) {
      player.play(name);
      const t = player.reactionDuration;
      if (name === 'none' || name === 'idle') assert.equal(t,0);
      else assert.ok(t >= 3.1 && t <= 4.8,id+' '+name);
    }
    player.play('hug');
    for (let i=0; i<110; i++) player.update(.05,disabled);
    assert.equal(player.snapshot().targetState,'hug');
    disposeDog(model);
  }
});

test('a dog tail tap turns once, including after a roll and at uneven frame rates', () => {
  for (const steps of [[1/60], [1/20], [1/120, .04, .018, .05]]) {
    const model = buildDog(presetDog('corgi'));
    const player = dogPlayer(model,'idle');
    const reactions = createReactions('dog');
    const body = model.getObjectByName('BodyRig');
    const forward = new Vector3();
    function yaw() {
      forward.set(0,0,1).applyQuaternion(body.quaternion);
      return Math.atan2(forward.x,forward.z);
    }
    for (const [roll,taps] of [[false,1],[true,1],[false,4]]) {
      if (roll) {
        player.play('roll');
        for (let i=0; i<24; i++) player.update(1/60,disabled);
      }
      let prev = yaw(), total = 0, travel = 0, tapped = 0;
      for (let t=0, i=0; t<taps+2; i++) {
        if (tapped < taps && reactions.resting) {
          assert.equal(reactions.interact(player,'auto','tail','tap'),true);
          assert.equal(reactions.motion,'spin');
          tapped++;
        }
        const dt = steps[i % steps.length];
        reactions.update(dt,player,'auto',true);
        player.update(dt,disabled);
        t += dt;
        const next = yaw(), delta = next-prev;
        const step = Math.atan2(Math.sin(delta),Math.cos(delta));
        total += step;
        travel += Math.abs(step);
        prev = next;
        if (t > taps + (roll ? 1 : .1)) assert.equal(reactions.motion,'idle');
      }
      assert.ok(Math.abs(total + taps*2*Math.PI) < .01, 'net yaw '+total);
      assert.ok(Math.abs(travel - taps*2*Math.PI) < .02, 'angular travel '+travel);
    }
    disposeDog(model);
  }
});

test('dog reactions land and turn upright before the workshop releases them', () => {
  for (const id of ['bloodhound','pomeranian']) for (const dt of [1/60,1/20]) {
    const model = buildDog(presetDog(id));
    const player = dogPlayer(model,'idle');
    const floor = () => new Box3().setFromObject(model).min.y / model.scale.y;
    for (const name of ['hug','happy','roll','spin']) {
      player.play(name);
      const seconds = player.reactionDuration;
      let peak = 0;
      for (let t=0; t<seconds; t+=dt) {
        player.update(dt,disabled);
        peak = Math.max(peak,floor());
      }
      const state = player.snapshot();
      if (name === 'hug' || name === 'happy') {
        assert.ok(peak > 1 && floor() < .1,id+' '+name+' landing');
      } else if (name === 'roll') {
        assert.ok(state.rollPhase >= 1 && state.rollPhase < 1.65);
      } else {
        assert.ok(Math.abs(Math.sin(state.spinYaw/2)) < .2);
      }
      player.play('idle');
      for (let t=0; t<.8; t+=dt) {
        player.update(dt,disabled);
        assert.ok(floor() < .15,id+' '+name+' bounced on release');
      }
      assert.equal(player.framing,null);
    }
    disposeDog(model);
  }
});

test('managed pointers keep gaze and touch but never compete with explicit reactions', () => {
  const model = buildDog(presetDog('corgi'));
  const player = dogPlayer(model,'idle');
  const camera = new OrthographicCamera(-2,2,2,-2,.1,60);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  function point(node, xyz) {
    const p = node.localToWorld(new Vector3(...xyz)).project(camera);
    return { model, camera, ndcX:p.x, ndcY:p.y, inside:true, enabled:true, managed:true, touching:true };
  }
  function hold(pointer) {
    for (let i=0; i<30; i++) player.update(1/60,pointer);
  }
  const meta = model.userData.rigMeta;
  const paw = point(model,[-meta.frontPawX-.35,.55,meta.frontLegZ+.7]);
  const nose = point(model.getObjectByName('HeadRig'),meta.noseLocalHead);
  hold(paw);
  assert.equal(player.snapshot().targetState,'idle');
  assert.ok(player.snapshot().kin.lookX < 0);
  hold(nose);
  assert.equal(player.expressionContext().sniff,true);
  player.update(1/60,{ ...paw, touching:false });
  assert.equal(player.expressionContext().rub,0);
  player.update(1/60,paw);
  assert.equal(player.expressionContext().rub,0);
  player.update(1/60,nose);
  assert.ok(player.expressionContext().rub > 0);
  player.play('shake',{ shakeSide:-1 });
  hold(disabled);
  assert.equal(player.snapshot().shakeSide,-1);
  assert.equal(player.snapshot().targetState,'shake');
  assert.equal(player.snapshot().kin.lookX,0);
  assert.deepEqual(player.expressionContext(),{ activeAction:null, rub:0, nuzzle:false, sniff:false });
  player.play('idle');
  hold({ ...paw, managed:undefined });
  assert.equal(player.snapshot().targetState,'shake');
  assert.equal(player.expressionContext().activeAction,'shake');
  player.update(1/60,disabled);
  assert.equal(player.snapshot().targetState,'idle');
  assert.equal(player.expressionContext().activeAction,null);
  disposeDog(model);
});

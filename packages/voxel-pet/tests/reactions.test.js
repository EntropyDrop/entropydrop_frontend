import assert from 'node:assert/strict';
import test from 'node:test';
import { ANIMATION_OPTIONS as cats } from '../cat_editor/src/animations.js';
import { ANIMATION_OPTIONS as dogs } from '../src/animations.js';
import { EXPRESSION_OPTIONS, resolveAutoExpression } from '../src/expressions.js';
import { createReactions } from '../src/reactions.js';

function setup(kind, random = () => 0) {
  const reactions = createReactions(kind, random);
  const plays = [];
  const player = {
    reactionDuration: 3.6,
    play(name, options) { plays.push([name, options?.shakeSide]); },
  };
  const advance = (dt, enabled = true) => reactions.update(dt, player, 'auto', enabled);
  return { player, reactions, plays, advance };
}

for (const [kind, clips] of [['cat', cats], ['dog', dogs]]) {
  const names = new Set(clips.map(([name]) => name));
  test(kind + ' distinguishes a tap from a stroke on each body part', () => {
    const { player, reactions, plays } = setup(kind);
    for (const zone of ['head', 'ear', 'nose', 'pawL', 'pawR', 'body', 'tail']) {
      const pair = new Set();
      for (const gesture of ['tap', 'stroke']) {
        assert.equal(reactions.interact(player, 'auto', zone, gesture), true);
        const [motion, side] = plays.at(-1);
        assert.ok(names.has(motion) && !['grab', 'none', 'idle'].includes(motion));
        assert.equal(motion, reactions.motion);
        assert.equal(side, zone === 'pawR' ? -1 : 1);
        assert.ok(EXPRESSION_OPTIONS.some(([id]) => id === resolveAutoExpression(kind, motion)));
        pair.add(motion);
      }
      assert.equal(pair.size, 2, zone);
    }
    assert.equal(reactions.interact(player, 'auto', null, 'tap'), false);
    assert.equal(reactions.interact(player, 'auto', 'head', 'drag'), false);
  });

  test(kind + ' explicit gestures interrupt ambient activity and cooldown without replaying or extending a contact', () => {
    const { player, reactions, plays, advance } = setup(kind);
    reactions.reset(player, 'auto', 'sit');
    advance(10);
    assert.equal(reactions.resting, false);
    assert.equal(reactions.interact(player, 'auto', 'pawL', 'tap'), true);
    const paw = kind === 'cat' ? 'bat' : 'shake';
    assert.deepEqual(plays.at(-1), [paw, 1]);
    assert.equal(reactions.interact(player, 'auto', 'pawR', 'tap'), true);
    assert.deepEqual(plays.at(-1), [paw, -1]);
    const count = plays.length;
    for (let i = 0; i < 7; i++) {
      advance(.5, false);
      assert.equal(reactions.interact(player, 'auto', 'pawR', 'tap'), false);
    }
    assert.equal(plays.length, count);
    advance(.11);
    assert.equal(reactions.motion, 'sit');
    assert.equal(reactions.ready, false);
    assert.equal(reactions.interact(player, 'auto', 'head', 'stroke'), true);
    assert.equal(resolveAutoExpression(kind, reactions.motion), 'happy');
    advance(3.7);
    assert.equal(reactions.motion, 'sit');
    reactions.reset(player, 'sleepy');
    for (const gesture of ['tap', 'stroke']) {
      reactions.interact(player, 'sleepy', 'tail', gesture);
      assert.ok(['loaf', 'sleep'].includes(reactions.motion));
    }
  });

  test(kind + ' matches every locked face to a real gesture and respects the lock on touch', () => {
    for (const [face] of EXPRESSION_OPTIONS) {
      if (face === 'auto' || face === 'normal') continue;
      for (const weight of [0, .5, .999]) {
        const { reactions, player } = setup(kind, () => weight);
        reactions.reset(player, face);
        assert.ok(names.has(reactions.motion) && !['idle', 'none'].includes(reactions.motion), face);
        if (face === 'sleepy') {
          reactions.update(4, player, face, true);
          reactions.update(3.1, player, face, true);
          reactions.touch(player, face, 'tail');
          assert.ok(['sleep', 'loaf'].includes(reactions.motion));
        }
        reactions.reset(player);
        assert.equal(reactions.motion, 'idle');
      }
    }
  });

  test(kind + ' responds to deliberate contact, never queues taps or replays a parked hover', () => {
    const { player, reactions, plays, advance } = setup(kind);
    reactions.touch(player, 'auto', null);
    reactions.point('head');
    advance(.5);
    reactions.point('pawR');
    advance(.69);
    assert.equal(plays.length, 0);
    advance(.02);
    const paw = kind === 'cat' ? 'bat' : 'shake';
    assert.deepEqual(plays, [[paw, -1]]);
    assert.equal(resolveAutoExpression(kind, reactions.motion), kind === 'cat' ? 'sparkle' : 'wink');
    for (let i = 0; i < 35; i++) {
      reactions.touch(player, 'auto', 'head');
      reactions.point('tail');
      advance(.1);
      assert.equal(reactions.motion, paw);
    }
    advance(.11);
    assert.equal(reactions.motion, 'idle');
    assert.equal(reactions.ready, false);
    advance(2.99);
    reactions.touch(player, 'auto', 'nose');
    advance(1);
    assert.equal(plays.length, 2);
    assert.equal(reactions.ready, true);
    reactions.touch(player, 'auto', 'nose');
    assert.equal(resolveAutoExpression(kind, reactions.motion), 'surprised');
  });

  test(kind + ' returns to the selected comparison pose after greeting or interruption', () => {
    const { player, reactions, advance } = setup(kind);
    reactions.reset(player, 'auto', 'sit');
    reactions.touch(player, 'auto', kind === 'cat' ? 'nose' : 'paw');
    assert.equal(reactions.motion, kind === 'cat' ? 'listen' : 'shake');
    assert.equal(resolveAutoExpression(kind, reactions.motion), kind === 'cat' ? 'surprised' : 'wink');
    assert.equal(reactions.resting, false);
    advance(3.7);
    assert.equal(reactions.motion, 'sit');
    assert.equal(reactions.resting, true);
    reactions.reset(player);
    assert.equal(reactions.motion, 'sit');
    reactions.reset(player, 'auto', 'idle');
    assert.equal(reactions.motion, 'idle');
  });

  test(kind + ' waits for quiet, suppresses ambient activity during edits and avoids repeating gestures', () => {
    const { player, reactions, plays, advance } = setup(kind);
    advance(8.9);
    reactions.defer();
    advance(8.9);
    advance(20, false);
    advance(8.9);
    assert.equal(plays.length, 0);
    advance(.11);
    const first = reactions.motion;
    assert.ok(names.has(first) && first !== 'idle');
    advance(3.6);
    advance(9);
    assert.ok(names.has(reactions.motion) && ![first, 'idle'].includes(reactions.motion));
    reactions.reset(player, 'normal');
    assert.equal(reactions.motion, 'idle');
  });
}

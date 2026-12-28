import test from 'node:test';
import assert from 'node:assert/strict';
import * as dog from '../src/exports/dog.js';
import * as cat from '../src/exports/cat.js';
import { applyFrozenPose, createExpressionOverlay, getFrozenFace } from '../src/exports/workshop.js';
import { createPoseController } from '../src/frozen-pose.js';

globalThis.document = { createElement() {
  const draws = [];
  return { draws, getContext:() => ({ fillRect() {}, drawImage(_image, ...rect) { draws.push(rect); } }) };
} };

function preview(api, motion = 'idle') {
  const model = api === dog ? dog.buildDog(dog.presetDog('shiba')) : cat.buildCat(cat.presetCat('ragdoll'));
  const poses = createPoseController(model, api.createPlayer);
  const player = api.createPlayer(model, motion);
  const overlay = createExpressionOverlay(model);
  return {
    model, player, poses, overlay,
    play(name, frames) {
      player.play(name, { shakeSide:-1 });
      for (let i = 0; i < frames; i++) {
        player.recordPose?.();
        player.update(1 / 60, { enabled:false });
        model.updateMatrixWorld(true);
        overlay.update(1 / 60, name);
      }
    },
    snapshot() {
      poses.freeze(player, overlay, 'auto');
      const camera = { azimuth:.37, elevation:.25, zoom:1.15 };
      return JSON.parse(JSON.stringify({ ...poses.current, camera }));
    },
    dispose() {
      poses.dispose();
      overlay.dispose();
      player.dispose?.();
      (api === dog ? dog.disposeDog : cat.disposeCat)(model);
    },
  };
}

// Include the transforms of the actual print boxes, not only the player clock.
function world(model) {
  const matrices = [];
  model.traverse(node => { if (node.isMesh) matrices.push(node.name, ...node.matrixWorld.elements); });
  return JSON.stringify(matrices);
}

for (const [kind, api, motion] of [['dog',dog,'hug'], ['cat',cat,'bat']]) {
  test(kind+' captures an in-progress gesture including the render-time pose, seeks and cancels losslessly', t => {
    const view = preview(api);
    const restored = preview(api, 'none');
    t.after(() => { view.dispose(); restored.dispose(); });
    const { model, player, overlay, poses } = view;
    view.play('walk', 30);
    overlay.setMode('angry');
    view.play(motion, 7);
    const live = world(model);
    const clock = player.snapshot();
    const displayed = overlay.withPose(() => world(model));
    if (api === cat) assert.notEqual(displayed, live, 'scowl turns the ears only while rendering');
    const pose = view.snapshot();
    assert.equal(pose.motion, motion);
    assert.ok(pose.duration > pose.time && pose.time > 0);
    assert.equal(world(model), displayed);
    assert.ok(applyFrozenPose(restored.model, pose));
    assert.equal(world(restored.model), displayed);

    poses.seek(pose.duration * .63, overlay);
    const scrubbed = world(model);
    assert.notEqual(scrubbed, displayed);
    const saved = view.snapshot();
    poses.seek(-10, overlay);
    assert.equal(poses.current.time, 0);
    poses.seek(pose.duration + 1, overlay);
    assert.equal(poses.current.time, pose.duration);
    poses.seek(saved.time, overlay);
    assert.equal(world(model), scrubbed, 'seeking is independent of the previous frame');
    poses.seek(pose.time, overlay);
    assert.equal(world(model), displayed);
    poses.resume();
    assert.equal(world(model), live);
    assert.deepEqual(player.snapshot(), clock);

    assert.ok(restored.poses.restore(saved, restored.player, restored.overlay));
    assert.equal(world(restored.model), scrubbed);
    assert.equal(restored.overlay.getActiveExpression(), 'angry');
    restored.poses.seek(.3, restored.overlay);
    view.snapshot();
    poses.seek(.3, overlay);
    assert.equal(world(restored.model), world(model), 'reopening preserves right paws and the original motion');
  });

  test(kind+' continues playback at the scrubbed frame and prints eye and cheek decals at their native offsets', t => {
    const view = preview(api);
    t.after(() => view.dispose());
    view.play(motion, 10);
    view.overlay.setMode('love');
    const original = view.snapshot();
    const { poses, model, overlay } = view;
    poses.seek(original.duration * .75, overlay);
    const selected = view.snapshot();
    const face = getFrozenFace(model, selected);
    const { width, height } = model.getObjectByName('Head').geometry.parameters;
    assert.deepEqual([face.width, face.height], [2 * width, 2 * height]);
    assert.deepEqual(face.draws, [
      [width - 6, 2 * height - 7, 4, 3], [width - 6, 2 * height - 4, 2, 2],
      [width + 2, 2 * height - 7, 4, 3], [width + 4, 2 * height - 4, 2, 2],
    ]);
    const sampled = world(model);
    const continued = poses.resume();
    t.after(() => continued.dispose?.());
    assert.equal(world(model), sampled);
    continued.recordPose?.();
    continued.update(1 / 60, { enabled:false });
    const next = continued.poseTimeline();
    assert.ok(Math.abs(next.time - selected.time - 1 / 60) < 1e-6);
  });

  test(kind+' keeps still poses static and rejects malformed or incompatible snapshots', t => {
    const view = preview(api, 'none');
    const other = preview(api === cat ? dog : cat);
    t.after(() => { view.dispose(); other.dispose(); });
    const { poses, overlay, player, model } = view;
    const pose = view.snapshot();
    assert.equal(pose.duration, 0);
    assert.equal(getFrozenFace(model, pose), null);
    poses.seek(1, overlay);
    assert.equal(poses.current.time, 0);
    assert.equal(applyFrozenPose(other.model, pose), false);
    const before = world(model);
    assert.equal(applyFrozenPose(model, { ...pose, joints:[] }), false);
    assert.equal(poses.restore({ ...pose, camera:null }, player, overlay), false);
    assert.equal(poses.restore({ ...pose, face:{} }, player, overlay), false);
    assert.equal(world(model), before);
    poses.resume();
    view.play('walk', 3);
    const moving = view.snapshot();
    assert.equal(poses.restore({ ...moving, timeline:{ ...moving.timeline, frames:[], start:[] } }, player, overlay), false);
  });
}

test('the cat wash includes the lift and an interrupted roll keeps its displayed action', t => {
  const view = preview(cat);
  t.after(() => view.dispose());
  view.play('groom', 12);
  const pose = view.snapshot();
  assert.equal(view.player.snapshot().time, 0);
  assert.ok(pose.time > .19, 'the paw moved before the cyclic clip started');
  view.poses.seek(.1, view.overlay);
  assert.notDeepEqual(view.poses.current.joints, pose.joints);
  view.poses.resume();
  view.play('roll', 135);
  view.play('walk', 1);
  assert.equal(view.snapshot().motion, 'roll');
});

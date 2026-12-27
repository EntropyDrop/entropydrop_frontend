import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { PRESETS as dogs, presetDog } from '../src/config.js';
import { PRESETS as cats, presetCat } from '../cat_editor/src/config.js';
import { createCompanion } from '../src/exports/companion.js';

globalThis.document = { createElement(tag) {
  assert.equal(tag, 'canvas');
  return { getContext: () => ({ fillRect() {} }) };
} };

test('all workshop breeds keep their own painted mesh, gait and bounded Space scale', () => {
  const scene = new Scene();
  for (const [species, presets, create] of [['dog', dogs, presetDog], ['cat', cats, presetCat]]) {
    for (const id of Object.keys(presets)) {
      const config = { ...create(id), coat: '#118a80' };
      const pet = createCompanion(species, config);
      const model = pet.root.children[0];
      assert.equal(model.userData.coat, config.coat);
      assert.ok(pet.height >= .52 && pet.height <= .94);
      scene.add(pet.root);
      const leg = model.getObjectByName('LegFL');
      const initial = leg.quaternion.clone();
      let moved = false;
      for (const speed of [0, .9, 1.8, 5, 8, 0]) {
        for (let frame = 0; frame < 8; frame++) pet.update(1 / 60, speed);
        const bounds = new Box3().setFromObject(pet.root);
        assert.ok(Number.isFinite(bounds.max.y) && bounds.min.y > -.1 && bounds.min.y < .4, id);
        moved ||= leg.quaternion.angleTo(initial) > .01;
      }
      assert.ok(moved, id);
      for (const phase of ['launch', 'rise', 'fall', 'land']) {
        for (let frame = 0; frame <= 8; frame++) {
          pet.update(1 / 60, 5, undefined, false, { phase, progress: frame / 8 });
          const floor = new Box3().setFromObject(model).min.y;
          assert.ok(floor > -.001, `${id} clips through the floor in ${phase}`);
          if (phase === 'rise' && frame === 8) {
            assert.ok(new Box3().setFromObject(leg).min.y > .01, `${id} tucks its paws at the apex`);
          }
        }
      }
      let disposed = 0;
      model.traverse(node => node.material?.map?.addEventListener('dispose', () => disposed++));
      pet.dispose();
      assert.ok(disposed > 0);
      assert.equal(scene.children.length, 0);
    }
  }
  assert.throws(() => createCompanion('dog', { preset: 'missing' }));
});

for (const [species, config] of [['dog', presetDog('corgi')], ['cat', presetCat('ragdoll')]]) {
  test(`${species} follows the jump phases without adding travel or retaining an interrupted pose`, () => {
    const pet = createCompanion(species, config);
    const { root } = pet;
    const body = root.getObjectByName('BodyRig');
    const front = root.getObjectByName('LegFL');
    const back = root.getObjectByName('LegBL');
    const standing = back.quaternion.clone();
    const height = body.position.y;
    root.position.set(1245, 31.5, 920);
    root.rotation.y = .53;
    root.scale.multiplyScalar(.52);
    root.updateMatrix();
    const transform = root.matrix.clone();
    function sample(phase, progress, seated = false) {
      pet.update(1 / 60, 0, undefined, seated, { phase, progress });
      root.updateMatrix();
      assert.ok(root.matrix.equals(transform));
      return body.position.y;
    }
    try {
      assert.ok(sample('launch', .5) < .9 * height);
      sample('rise', 1);
      const tucked = front.quaternion.clone();
      assert.ok(front.rotation.x > 0 && back.rotation.x < 0);
      sample('fall', 0);
      assert.ok(front.quaternion.angleTo(tucked) < 1e-6);
      sample('fall', .63);
      assert.ok(front.rotation.x < -.5, 'reach forward to catch the landing');
      assert.ok(sample('land', .3) < .9 * height);
      assert.ok(sample('land', .65) > height);
      sample('rise', .65);
      sample('rise', .9, true);
      assert.ok(back.quaternion.angleTo(standing) > .7, 'the seated pose takes priority');
      sample('fall', .63);
      assert.ok(front.rotation.x < -.5, 'dropping from a perch needs no takeoff');
      for (let i = 0; i < 30; i++) pet.update(1 / 30, 0);
      assert.ok(back.quaternion.angleTo(standing) < .1);
    } finally {
      pet.dispose();
    }
  });

  test(`${species} sits from the first shoulder frame through a long flight and stands on landing`, () => {
    const pet = createCompanion(species, config);
    const model = pet.root.children[0];
    const leg = model.getObjectByName('LegBL');
    const head = model.getObjectByName('HeadRig');
    const standing = leg.quaternion.clone();
    const bounds = new Box3();
    try {
      for (let i = 0; i < 30; i++) pet.update(1 / 30, 6);
      pet.update(0, 14, undefined, true);
      const seatedHead = head.quaternion.clone();
      let animated = false;
      for (let i = 0; i < 360; i++) {
        assert.ok(leg.quaternion.angleTo(standing) > .7, 'rear leg stays folded');
        assert.ok(Math.abs(bounds.setFromObject(model).min.y) < .005, 'paws stay on the shoulder');
        animated ||= head.quaternion.angleTo(seatedHead) > .01;
        pet.update(.05, i < 20 ? 14 : 0, undefined, true);
      }
      assert.ok(animated, 'the seated pose still moves');
      for (let i = 0; i < 30; i++) pet.update(1 / 30, 0);
      assert.ok(leg.quaternion.angleTo(standing) < .1);
    } finally {
      pet.dispose();
    }
  });

  test(`${species} pauses offscreen and can leave a quiet workshop reaction for a run`, t => {
    // Select the first quiet gesture (tilt/listen), keeping Three's UUIDs distinct.
    let counter = 0;
    t.mock.method(Math, 'random', () => ++counter / 1e6);
    const pet = createCompanion(species, config);
    const overlay = pet.root.getObjectByName('ExpressionOverlay');
    const cue = overlay.getObjectByName('ExpressionEmote0');
    const cheek = overlay.getObjectByName('ExpressionBlushR');
    const eye = overlay.getObjectByName('ExpressionEyeR');
    let disposed = 0;
    eye.material.map.addEventListener('dispose', () => disposed++);
    function advance(seconds, stride = 0) {
      for (let i = 0; i < seconds * 30; i++) pet.update(1 / 30, stride * pet.height);
    }
    try {
      advance(8);
      pet.root.visible = false;
      advance(1.6);
      assert.equal(overlay.visible, false);
      pet.root.visible = true;
      advance(.8);
      assert.equal(overlay.visible, false);
      advance(.8);
      assert.ok(overlay.visible && cue.visible && !cheek.visible);

      const rig = pet.root.getObjectByName('HeadRig');
      const center = rig.getObjectByName('Head').getWorldPosition(new Vector3());
      const camera = new PerspectiveCamera(60, 1.5, .01, 80);
      camera.position.setFromSphericalCoords(1.5, 1.3, -.9).add(center);
      camera.lookAt(center);
      pet.update(1 / 60, 0, camera);
      assert.ok(overlay.visible && cue.visible);
      const left = cue.localToWorld(new Vector3(-1, 0, 0)).project(camera).x;
      const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      rig.traverse(mesh => {
        if (!mesh.isMesh) return;
        const bounds = mesh.geometry.boundingBox.clone().applyMatrix4(projection.clone().multiply(mesh.matrixWorld));
        assert.ok(left > bounds.max.x, `cue overlaps ${mesh.name}`);
      });

      // Interrupt the gesture immediately, but keep the same face through
      // a short change of pace. A sustained run eventually gets a happy face.
      advance(.4, 6);
      assert.ok(!cue.visible && !cheek.visible);
      advance(3, 6);
      assert.ok(overlay.visible && cheek.visible);
      advance(.6);
      assert.ok(overlay.visible && cheek.visible);
      advance(3);
      assert.equal(overlay.visible, false);
    } finally {
      pet.dispose();
      pet.dispose();
      assert.equal(disposed, 1);
    }
  });

  test(`${species} perspective decals track the moving head under a transformed parent`, () => {
    const pet = createCompanion(species, config);
    const parent = new Group();
    parent.position.set(1245, 33, 920);
    parent.rotation.y = .58;
    parent.scale.setScalar(1.2);
    parent.add(pet.root);
    const camera = new PerspectiveCamera(60, 1.5, .01, 80);
    const rig = pet.root.getObjectByName('HeadRig');
    const head = rig.getObjectByName('Head');
    const overlay = pet.root.getObjectByName('ExpressionOverlay');
    const eye = overlay.getObjectByName('ExpressionEyeR');
    const { height, depth } = head.geometry.parameters;
    const front = head.position.z + depth / 2;
    const top = head.position.y - height / 2 + 3;
    try {
      for (let i = 0; i < 30; i++) {
        pet.root.position.z += .01;
        pet.root.rotation.y = -.6 + i * .02;
        const center = head.getWorldPosition(new Vector3());
        camera.position.copy(center).add(new Vector3(1.2, 1, 2));
        camera.lookAt(center);
        pet.update(1 / 30, pet.height * 6, camera);
        if (i < 10) continue;
        assert.ok(overlay.visible);
        const corner = eye.localToWorld(new Vector3(-1, -.25, 0)).project(camera);
        const cell = rig.localToWorld(new Vector3(-3, top - .5, front)).project(camera);
        assert.ok(Math.hypot(corner.x - cell.x, corner.y - cell.y) < 1e-6);
      }
      camera.position.copy(head.getWorldPosition(new Vector3())).z -= 3;
      pet.update(1 / 30, pet.height * 6, camera);
      assert.equal(overlay.visible, false);
    } finally {
      pet.dispose();
    }
  });
}

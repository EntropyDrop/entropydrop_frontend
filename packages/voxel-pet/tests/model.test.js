import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { COAT_OPTIONS, PRESETS, SHAPE_OPTIONS, loadDog, presetDog, saveDog, selectOption } from '../src/config.js';
import { CM_PER_UNIT, buildDog, disposeDog } from '../src/model.js';
import { repaint } from '../src/voxel.js';
import { ANIMATION_OPTIONS, buildDogAnimations } from '../src/animations.js';
import { icon } from '../src/icons.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { createContactGroup, createPlayer, frameDog } from '../src/viewport.js';
import { fitDogInView } from '../src/framing.js';

// Record canvas fill calls to test the real atlas painter in Node, without a GPU.
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const pixels = [];
    const ctx = {
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect(x, y) {
        (pixels[y] ??= [])[x] = this.fillStyle;
      },
    };
    return { pixels, getContext: () => ctx };
  },
};

function withDog(dog, check) {
  const model = buildDog(dog);
  try {
    model.updateMatrixWorld();
    return check(model);
  } finally {
    disposeDog(model);
  }
}

const groups = [...SHAPE_OPTIONS, ...COAT_OPTIONS];
const options = (key) => groups.find((g) => g.key === key).items.map(([v]) => v);
const ids = Object.keys(PRESETS);
const bounds = (model, name) => new THREE.Box3().setFromObject(name ? model.getObjectByName(name) : model);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

function pixel(model, name, side, x, y) {
  const { width, height, pixels } = model.getObjectByName(name).material.map.image;
  return pixels[Math.floor(side / 3) * height / 2 + 1 + y][(side % 3) * width / 3 + 1 + x];
}

test('all presets are editable, round-trip through v2, and preserve previous custom choices', () => {
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v),
  } });
  for (const id of ids) {
    const dog = presetDog(id);
    for (const { key, items } of groups) {
      if (items[0][0].startsWith('#')) assert.match(dog[key], /^#[0-9a-f]{6}$/);
      else assert.ok(options(key).includes(dog[key]), id + '/' + key);
    }
    saveDog(dog);
    assert.deepEqual(loadDog(), dog);
  }
  const previous = { preset: 'poodle', coat: '#8833AA', legScale: 55, bodyScale: 145, tail: 'stub' };
  store.set('voxelpup.dog.v2', JSON.stringify(previous));
  assert.deepEqual(loadDog(), { ...presetDog('poodle'), ...previous, coat: '#8833aa' });
  store.set('voxelpup.dog.v2', JSON.stringify({ preset: 'corgi', nose: ['#ff0000'], legScale: 0, fur: 'invalid' }));
  assert.deepEqual(loadDog(), presetDog('corgi'));
});

test('every 5% leg step moves the body by the same amount while all paws stay grounded', () => {
  for (const body of options('body')) {
    let unit;
    for (let legScale = 55; legScale <= 155; legScale += 5) {
      withDog({ ...presetDog('corgi'), body, legScale }, (m) => {
        const { legHeight } = m.userData.rigMeta;
        unit ??= legHeight / legScale;
        close(legHeight, unit * legScale);
        close(m.getObjectByName('BodyRig').position.y, legHeight);
        for (const name of ['Front leg R', 'Front leg L', 'Back leg R', 'Back leg L']) {
          close(bounds(m, name).min.y, 0);
          const { height } = m.getObjectByName(name).geometry.parameters;
          assert.ok(Number.isInteger(height) && height > 0);
        }
      });
    }
  }
});

test('shortening a dachshund cannot erase the coloured socks', () => {
  for (const pattern of ['bicolor', 'shiba', 'points', 'tricolor']) {
    const base = { ...presetDog('dachshund'), pattern, legScale: 55, coat: '#161623' };
    const shin = (color) => withDog({ ...base, accent: color, trim: color }, (m) => {
      const name = 'Front leg R';
      const last = m.getObjectByName(name).geometry.parameters.height - 1;
      return [pixel(m, name, 4, 0, 0), pixel(m, name, 4, 0, last)];
    });
    const white = shin('#ffffff');
    const ginger = shin('#e28915');
    // Three-tone trims can cover both rows of a very short leg.
    if (pattern !== 'tricolor') assert.equal(white[0], ginger[0]);
    assert.notEqual(white[1], ginger[1]);
  }
});

test('girth always widens the torso, never moves the head forward, and keeps short accessories above ground', () => {
  for (const body of options('body')) {
    let headZ;
    let width = 0;
    for (let bodyScale = 70; bodyScale <= 145; bodyScale += 5) {
      const dog = { ...presetDog('corgi'), body, bodyScale, legScale: 55,
        ears: 'long-floppy', fur: 'curly', tail: 'bushy', accessory: 'bandana' };
      withDog(dog, (m) => {
        const w = m.userData.rigMeta.halfWidth;
        assert.ok(w > width);
        width = w;
        const z = bounds(m, 'Head').min.z;
        headZ ??= z;
        close(headZ, z);
        close(bounds(m).min.y, 0);
        assert.ok(bounds(m, 'Bandana tip').min.y > 0);
        assert.ok(bounds(m, 'Haunch L').intersectsBox(bounds(m, 'Back leg L')));
      });
    }
  }
});

test('the nose stays centred on all muzzle depths and the muzzle never changes the hindquarters', () => {
  for (const muzzle of options('muzzle')) {
    withDog({ ...presetDog('bulldog'), muzzle, nose: '#543210' }, (m) => {
      const { width, depth } = m.getObjectByName('Upper muzzle').geometry.parameters;
      const x = Math.floor(width / 2);
      assert.equal(pixel(m, 'Upper muzzle', 4, x, 0), '#543210');
      assert.equal(pixel(m, 'Nose', 4, x - 1, 0), '#543210');
      assert.notEqual(pixel(m, 'Upper muzzle', 2, x, depth - 1), pixel(m, 'Upper muzzle', 2, 0, depth - 1));
      close(bounds(m, 'Nose').getCenter(new THREE.Vector3()).x, 0);
      close(bounds(m, 'Head').max.z + (depth + 0.14) * m.scale.z, bounds(m, 'Nose').max.z);
      assert.ok(m.getObjectByName('Haunch R'));
    });
  }
});

test('every pattern has distinct markings, independent irises, and only three-colour patterns use trim', () => {
  const signatures = new Set();
  const base = selectOption(presetDog('husky'), 'eyeMode', 'split');
  assert.notEqual(base.eyes, base.leftEye);
  for (const pattern of options('pattern')) {
    const dog = { ...base, coat: '#985a35', accent: '#33343e', pattern };
    const signature = (m) => {
      assert.equal(pixel(m, 'Head', 4, 1, 2), dog.eyes);
      assert.equal(pixel(m, 'Head', 4, 4, 2), dog.leftEye);
      return JSON.stringify(['Head', 'Chest', 'Rear torso', 'Shoulders', 'Front leg L', 'Upper muzzle']
        .map((name) => m.getObjectByName(name).material.map.image.pixels));
    };
    const painted = withDog(dog, signature);
    signatures.add(painted);
    assert.equal(withDog({ ...dog, trim: '#ff0000' }, signature) !== painted, ['merle', 'tricolor'].includes(pattern));
    assert.equal(withDog({ ...dog, accent: '#fefefe' }, signature) !== painted, pattern !== 'solid');
  }
  assert.equal(signatures.size, options('pattern').length);
});

test('every breed supports all 26 clips, toolbar options/icons, live pose changes, and a clean return to rest', () => {
  assert.equal(ANIMATION_OPTIONS.length, 27);
  const toolbarStates = ANIMATION_OPTIONS.map(([id]) => id);
  assert.equal(new Set(toolbarStates).size, 27);
  for (const [id, label, symbol] of ANIMATION_OPTIONS) {
    assert.ok(label.length > 0, id);
    const svg = icon(symbol);
    assert.ok(svg.startsWith('<svg') && !svg.includes('undefined'), `${id}/${symbol}`);
  }
  const expectedAnimated = toolbarStates.filter((id) => id !== 'none').sort();

  for (const id of ids) withDog(presetDog(id), (m) => {
    const original = bounds(m);
    const back = m.getObjectByName('BodyRig').children.filter((part) => part.isMesh &&
      ['Torso', 'Rear torso', 'Shoulders', 'Neck ruff', 'Ruff mantle'].includes(part.name));
    const backHeight = () => Math.min(...back.map((mesh) => bounds(mesh).min.y)) / m.scale.y;
    const clips = buildDogAnimations(m);
    assert.equal(Object.keys(clips).length, 26);
    assert.deepEqual(Object.keys(clips).sort(), expectedAnimated);
    const mixer = new THREE.AnimationMixer(m);
    const rig = createDogPhysicsRig(m);
    for (const [state, clip] of Object.entries(clips)) {
      assert.ok(clip.validate(), id + '/' + state);
      const action = mixer.clipAction(clip).play();
      const frames = state === 'roll' ? 241 : (['spin', 'shakeoff', 'sneeze'].includes(state) ? 61 : 31);
      for (let i = 0; i < frames; i++) {
        mixer.setTime(clip.duration * i / frames);
        assert.ok(bounds(m).min.y / m.scale.y >= -0.001, id + '/export/' + state);
        if (state === 'belly') assert.ok(backHeight() < 0.2, id + '/export/back');
      }
      action.stop();
      rig.setState(state);
      for (let i = 0; i < 48; i++) {
        rig.update(1 / 30);
        assert.ok(bounds(m).min.y > -1e-6, id + '/live/' + state);
        if (state === 'belly' && i >= 25) assert.ok(backHeight() < 0.2, id + '/live/back');
      }
      rig.setState('none');
      assert.ok(bounds(m).equals(original));
    }
    mixer.uncacheRoot(m);
  });
});

test('spin completes smooth 360-degree yaw wraparound with zero reverse-spin glitch in clip and live rig', () => {
  const fwd = new THREE.Vector3();
  const angleFromQuat = (q) => {
    fwd.set(0, 0, 1).applyQuaternion(q);
    return Math.atan2(fwd.x, fwd.z);
  };
  const signedDelta = (a, b) => {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  withDog(presetDog('corgi'), (m) => {
    const body = m.getObjectByName('BodyRig');
    const clips = buildDogAnimations(m);
    const mixer = new THREE.AnimationMixer(m);
    const action = mixer.clipAction(clips.spin).play();
    const samples = 96;
    let total = 0;
    let prev = null;
    for (let i = 0; i <= samples; i++) {
      mixer.setTime(clips.spin.duration * (i / samples));
      const a = angleFromQuat(body.quaternion);
      if (prev !== null) {
        const d = signedDelta(prev, a);
        assert.ok(d < -0.01 && d > -0.25, `clip spin step ${i} reversed or jumped: ${d}`);
        total += d;
      }
      prev = a;
    }
    assert.ok(Math.abs(total + Math.PI * 2) < 0.05, `clip spin total yaw=${total}`);
    action.stop();
    mixer.uncacheRoot(m);

    const rig = createDogPhysicsRig(m);
    rig.setState('spin');
    let liveTotal = 0;
    let livePrev = null;
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 60);
      const a = angleFromQuat(body.quaternion);
      if (livePrev !== null && i > 2) {
        const d = signedDelta(livePrev, a);
        assert.ok(d < 0 && d > -0.35, `live spin step ${i} reversed or jumped: ${d}`);
        liveTotal += d;
      }
      livePrev = a;
    }
    assert.ok(liveTotal < -Math.PI * 3.5, `live spin should wrap smoothly past 360 deg, got ${liveTotal}`);
    rig.setState('none');

    // Regression: transitioning from rolled/side states into spin must never reverse-whip across 2*PI.
    for (const fromState of ['belly', 'playdead', 'roll']) {
      rig.setState(fromState);
      for (let i = 0; i < (fromState === 'roll' ? 24 : 50); i++) rig.update(1 / 60);
      rig.setState('spin');
      let transTotal = 0;
      let transPrev = angleFromQuat(body.quaternion);
      for (let i = 0; i < 180; i++) {
        rig.update(1 / 60);
        const a = angleFromQuat(body.quaternion);
        const d = signedDelta(transPrev, a);
        assert.ok(d <= 0.02 && d > -0.35, `${fromState}->spin step ${i} reversed or jumped: ${d}`);
        transTotal += d;
        transPrev = a;
      }
      assert.ok(transTotal < -Math.PI * 2.5, `${fromState}->spin should spin smoothly past 360 deg, got ${transTotal}`);
      rig.setState('none');
    }
  });
});

test('playdead lies sideways near -PI/2 flush on ground and differs cleanly from belly', () => {
  const euler = new THREE.Euler();
  for (const id of ['corgi', 'dachshund', 'retriever', 'chihuahua', 'bloodhound', 'samoyed']) {
    withDog(presetDog(id), (m) => {
      const body = m.getObjectByName('BodyRig');
      const clips = buildDogAnimations(m);
      const mixer = new THREE.AnimationMixer(m);
      const action = mixer.clipAction(clips.playdead).play();
      mixer.setTime(clips.playdead.duration * 0.5);
      euler.setFromQuaternion(body.quaternion, 'YXZ');
      assert.ok(Math.abs(euler.z + Math.PI / 2) < 0.08, `${id} export playdead rz=${euler.z}`);
      assert.ok(bounds(m).min.y / m.scale.y >= -0.001 && bounds(m).min.y / m.scale.y < 0.05, `${id} export playdead floor`);
      action.stop();
      mixer.uncacheRoot(m);

      const rig = createDogPhysicsRig(m);
      rig.setState('playdead');
      for (let i = 0; i < 60; i++) rig.update(1 / 60);
      euler.setFromQuaternion(body.quaternion, 'YXZ');
      assert.ok(Math.abs(euler.z + Math.PI / 2) < 0.08, `${id} live playdead rz=${euler.z}`);
      assert.ok(bounds(m).min.y > -1e-6 && bounds(m).min.y / m.scale.y < 0.05, `${id} live playdead floor`);
      rig.setState('none');
    });
  }
});

test('contact shadows follow individual paws, disappear in belly-up mode, and reset', () => {
  const contact = createContactGroup(0.5, 0.44);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  withDog(presetDog('corgi'), (m) => {
    const box = bounds(m);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const rig = createDogPhysicsRig(m);
    contact.fit(m);
    function draw(state) {
      rig.setState(state);
      for (let i = 0; i < 90; i++) rig.update(1 / 60);
      frameDog(camera, m, center, size, 1.6, -0.785, 0.464, 1);
      contact.update();
      return contact.group.children.filter((part) => part.name && part.visible);
    }
    assert.equal(draw('none').length, 4);
    const front = draw('shake').filter((part) => part.name.startsWith('Front'));
    assert.equal(front.length, 1);
    const planted = m.getObjectByName(front[0].name);
    const sole = new THREE.Vector3(0, planted.geometry.boundingBox.min.y, 0).applyMatrix4(planted.matrixWorld);
    close(front[0].position.z, sole.z - 0.03);
    assert.equal(draw('belly').length, 0);
    assert.equal(draw('none').length, 4);
  });
  contact.dispose();
});

test('ears and tails fit thumbnails and tall poses at default zoom, including narrow previews', () => {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const p = new THREE.Vector3();
  for (const id of ids) withDog(presetDog(id), (m) => {
    const box = bounds(m);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const rig = createDogPhysicsRig(m);
    for (const mode of ['thumbnail', 'beg', 'roll', 'bow', 'howl', 'scratch', 'playdead', 'spin']) {
      if (mode !== 'thumbnail') {
        rig.setState(mode);
        for (let i = 0; i < (mode === 'beg' ? 75 : 40); i++) rig.update(1 / 60);
      }
      for (const aspect of mode === 'thumbnail' ? [1.6] : [1.15, 1.9]) {
        frameDog(camera, m, center, size, aspect, -0.785, 0.464, 1, mode === 'thumbnail');
        m.traverse((part) => {
          if (!part.isMesh) return;
          const { position } = part.geometry.attributes;
          for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).project(camera);
            assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < 0.93, [id, mode, part.name].join('/'));
          }
        });
      }
      rig.setState('none');
    }
  });
});

test('jump hugs keep a fixed view through takeoff and landing, including a midair rebuild', () => {
  for (const id of ['corgi','sighthound','samoyed']) withDog(presetDog(id), m => {
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,60);
    const box = bounds(m);
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const player = createPlayer(m,'hug');
    const dt = buildDogAnimations(m,'hug').hug.duration/100;
    const view = new THREE.Matrix4(), projection = new THREE.Matrix4(), part = new THREE.Box3();
    let fixed;
    for (let i=1;i<=90;i++) {
      player.update(dt,{enabled:false});
      if (i<25) continue;
      frameDog(camera,m,center,size,1,-.59,.277,1,false,false,player.framing);
      view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      fixed ??= view.clone();
      assert.ok(fixed.equals(view), id+' camera followed the jump');
      m.traverse(node => {
        if (!node.isMesh) return;
        projection.multiplyMatrices(view,node.matrixWorld);
        part.copy(node.geometry.boundingBox).applyMatrix4(projection);
        assert.ok(Math.max(part.max.x,part.max.y,-part.min.x,-part.min.y)<.95,id+' '+node.name);
      });
      if (i === 47) withDog(presetDog(id),other => {
        const restored = createPlayer(other,'hug',player.snapshot());
        assert.equal(restored.framing.weight,1);
        close(bounds(other).min.y,bounds(m).min.y);
      });
    }
    player.play('idle');
    for (let i=0;i<30;i++) player.update(1/60,{enabled:false});
    assert.equal(player.framing,null);
  });
});

test('desktop pet keeps the unfurled plume inside a square window while turning', () => {
  withDog(presetDog('samoyed'), (m) => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    const box = bounds(m);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const half = Math.max(Math.hypot(size.x, size.z) * 0.54 * 1.18, size.y * 0.72 * 1.18, 2.28);
    const target = new THREE.Vector3(0, size.y * 0.52 + 0.16, 0);
    camera.position.set(-7.67, 5.11, 7.68).add(target);
    camera.lookAt(target);
    m.position.set(-center.x, 0, -center.z);
    const parent = new THREE.Group();
    parent.add(m);
    const rig = createDogPhysicsRig(m);
    const p = new THREE.Vector3();
    const tail = m.getObjectByName('Tail feathering');
    for (const state of ['none', 'roll', 'belly', 'happy']) {
      rig.setState(state);
      for (let i = 0; i < 90; i++) {
        rig.update(1 / 60);
        parent.rotation.y = [0.26, -0.785, -1.83][i % 3];
        fitDogInView(camera, m, 1, half);
        if (state === 'none') close(camera.top, half);
        const { position } = tail.geometry.attributes;
        for (let j = 0; j < position.count; j++) {
          p.fromBufferAttribute(position, j).applyMatrix4(tail.matrixWorld).project(camera);
          assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < 0.921, state);
        }
      }
    }
  });
});

test('retriever folds respect ear paint, custom ear styles and coat choices', () => {
  const dog = { ...presetDog('retriever'), ears: 'long-floppy' };
  withDog(dog, m => {
    const colors = side => m.getObjectByName('EarPose' + side).children.map(mesh =>
      JSON.stringify(mesh.material.map.image.pixels));
    const left = colors('L'), right = colors('R');
    assert.ok(repaint(m, { ...dog, marks: { earL: '#f40e19' } }, buildDog));
    assert.ok(colors('L').every((color, i) => color !== left[i]));
    assert.deepEqual(colors('R'), right);
  });
  withDog({ ...dog, earStyle: 'drop' }, m => assert.equal(m.getObjectByName('Ear fringe L'), undefined));
  for (const other of [{ ...dog, fur: 'smooth' }, presetDog('bloodhound')]) {
    withDog(other, m => assert.ok(bounds(m, 'Ear lobe L').min.y < bounds(m, 'Head').min.y));
  }
});

test('shoulders stay flush with the rear torso and only plush fur adds an outer neck ruff', () => {
  for (const body of ['balanced', 'stocky', 'slim']) {
    for (const bodyScale of [70, 100, 145]) {
      withDog({ ...presetDog('shepherd'), body, bodyScale, fur: 'smooth' }, (m) => {
        const rear = bounds(m, 'Rear torso');
        const shoulders = bounds(m, 'Shoulders');
        close(shoulders.min.x, rear.min.x);
        close(shoulders.max.x, rear.max.x);
        close(shoulders.max.y, rear.max.y);
        if (body !== 'slim') close(shoulders.min.y, rear.min.y);
      });
    }
  }
  withDog(presetDog('retriever'), (m) => {
    assert.equal(m.getObjectByName('Neck ruff'), undefined);
    const shoulders = bounds(m, 'Shoulders');
    const breast = bounds(m, 'Breast feathering');
    assert.ok(breast.max.x - breast.min.x < shoulders.max.x - shoulders.min.x);
    assert.ok(m.getObjectByName('Foreleg feathering L'));
    assert.ok(m.getObjectByName('Ear fringe L'));
    assert.ok(m.getObjectByName('Tail fringe'));
  });
  withDog(presetDog('samoyed'), (m) => {
    assert.ok(m.getObjectByName('Neck ruff'));
    assert.ok(m.getObjectByName('Ruff mantle'));
  });
});

test('all 24 breeds match realistic relative shoulder heights and share a consistent viewport scale', () => {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const measured = {};
  let refHalfHeight;
  for (const id of ids) {
    withDog(presetDog(id), (m) => {
      const targetCm = PRESETS[id].heightCm;
      assert.ok(Number.isFinite(targetCm) && targetCm >= 15 && targetCm <= 75, id);
      const torso = m.getObjectByName('Shoulders') ?? m.getObjectByName('Torso');
      const shoulderWorld = bounds(torso).max.y;
      const shoulderCm = shoulderWorld * CM_PER_UNIT;
      close(shoulderCm, targetCm);
      close(m.userData.rigMeta.shoulderHeightCm, targetCm);
      measured[id] = { shoulderWorld, totalH: bounds(m).max.y };

      const box = bounds(m);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      frameDog(camera, m, center, size, 2.0, -0.785, 0.464, 1, false);
      const half = (camera.top - camera.bottom) / 2;
      refHalfHeight ??= half;
      close(half, refHalfHeight);
    });
  }
  assert.ok(measured.chihuahua.shoulderWorld < measured.pomeranian.shoulderWorld);
  assert.ok(measured.pomeranian.shoulderWorld < measured.bichon.shoulderWorld);
  assert.ok(measured.bichon.shoulderWorld < measured.corgi.shoulderWorld);
  assert.ok(measured.corgi.shoulderWorld < measured.pug.shoulderWorld);
  assert.ok(measured.pug.shoulderWorld < measured.schnauzer.shoulderWorld);
  assert.ok(measured.schnauzer.shoulderWorld < measured.beagle.shoulderWorld);
  assert.ok(measured.beagle.shoulderWorld < measured.shiba.shoulderWorld);
  assert.ok(measured.shiba.shoulderWorld < measured.borderCollie.shoulderWorld);
  assert.ok(measured.borderCollie.shoulderWorld < measured.husky.shoulderWorld);
  assert.ok(measured.husky.shoulderWorld < measured.retriever.shoulderWorld);
  assert.ok(measured.retriever.shoulderWorld < measured.shepherd.shoulderWorld);
  assert.ok(measured.shepherd.shoulderWorld < measured.bloodhound.shoulderWorld);
  assert.ok(measured.bloodhound.shoulderWorld < measured.sighthound.shoulderWorld);
  // Real-world sanity: a Chihuahua is much shorter than a Golden Retriever, even with bat ears.
  assert.ok(measured.chihuahua.totalH < measured.retriever.totalH * 0.55);
});

test('otter tails slope naturally, curly cuffs stay separated, and curved tails never clip the head', () => {
  for (const id of ['labrador', 'rottweiler']) {
    withDog(presetDog(id), (m) => {
      const base = bounds(m, 'Otter tail base').getCenter(new THREE.Vector3());
      const tip = bounds(m, 'Tail tip').getCenter(new THREE.Vector3());
      assert.ok(tip.y < base.y, `${id} otter tail should slope gently downward`);
    });
  }
  for (const id of ['poodle', 'bichon']) {
    withDog(presetDog(id), (m) => {
      assert.ok(!bounds(m, 'Cuff LegFL').intersectsBox(bounds(m, 'Cuff LegFR')), `${id} front cuffs overlap`);
      assert.ok(!bounds(m, 'Cuff LegBL').intersectsBox(bounds(m, 'Cuff LegBR')), `${id} back cuffs overlap`);
    });
  }
  for (const id of ['bichon', 'pomeranian', 'samoyed', 'shiba', 'pug']) {
    withDog(presetDog(id), (m) => {
      const head = bounds(m, 'Head');
      const tail = bounds(m, 'TailRig');
      assert.ok(!tail.intersectsBox(head), `${id} tail clips into head`);
    });
  }
});

test('tongue stays flush on lower jaw behind the lip and has watertight segment seams across all muzzles', () => {
  const toJaw = new THREE.Matrix4();
  const invJaw = new THREE.Matrix4();
  const segNames = ['Tongue root', 'Tongue mid', 'Tongue bend', 'Tongue arch', 'Tongue curl', 'Tongue tip base', 'Tongue tip', 'Tongue tip cap'];
  const boneNames = ['TongueRig', 'TongueMidRig', 'TongueBendRig', 'TongueArchRig', 'TongueCurlRig', 'TongueTipBaseRig', 'TongueTipRig'];
  const edgePt = new THREE.Vector3();

  for (const [breed, state] of [
    ['pug', 'pant'],
    ['corgi', 'pant'],
    ['husky', 'pant'],
    ['shepherd', 'pant'],
    ['shiba', 'pant'],
    ['corgi', 'playdead'],
    ['shiba', 'playdead'],
    ['corgi', 'sneeze'],
  ]) {
    withDog(presetDog(breed), (m) => {
      const clips = buildDogAnimations(m);
      const mixer = new THREE.AnimationMixer(m);
      const clip = clips[state];
      const action = mixer.clipAction(clip).play();
      mixer.setTime(clip.duration * (state === 'sneeze' ? 0.78 : 0.5));
      m.updateWorldMatrix(true, true);

      const jaw = m.getObjectByName('JawRig');
      const tongueRig = m.getObjectByName('TongueRig');
      assert.ok(Math.abs(tongueRig.scale.x - 1) < 1e-4 && Math.abs(tongueRig.scale.z - 1) < 1e-4, `${breed}/${state} tongue uniform scale`);

      invJaw.copy(jaw.matrixWorld).invert();
      const lipZ = 0.15 + m.userData.rigMeta.muzzleDepth;
      for (const name of segNames) {
        const mesh = m.getObjectByName(name);
        mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox.clone().applyMatrix4(toJaw.multiplyMatrices(invJaw, mesh.matrixWorld));
        if (bb.max.z <= lipZ + 0.01) {
          assert.ok(bb.min.y >= -0.8101, `${breed}/${state}/${name} sunk below lower jaw floor: ${bb.min.y}`);
        }
        if (breed === 'shiba' && state === 'pant') {
          assert.ok(bb.max.z < lipZ - 0.05, `mouth-only pant should stay behind lip, ${name} max.z=${bb.max.z}`);
        }
      }

      // Adjacent tongue bones meet flush along the active hinge edge (top for drape, bottom for upward lick).
      const prevLen = [m.userData.rigMeta.muzzleDepth, 0.14, 0.14, 0.14, 0.14, 0.14];
      const euler = new THREE.Euler();
      for (let i = 0; i < prevLen.length; i++) {
        const parent = m.getObjectByName(boneNames[i]);
        const child = m.getObjectByName(boneNames[i + 1]);
        euler.setFromQuaternion(child.quaternion, 'YXZ');
        const yEdge = euler.x < 0 ? -0.18 : 0;
        const pWorld = edgePt.set(0, yEdge, prevLen[i]).applyMatrix4(parent.matrixWorld).clone();
        const cWorld = edgePt.set(0, yEdge, 0).applyMatrix4(child.matrixWorld).clone();
        assert.ok(pWorld.distanceTo(cWorld) < 1e-4, `${breed}/${state} gap between ${boneNames[i]} and ${boneNames[i + 1]}: ${pWorld.distanceTo(cWorld)}`);
      }

      action.stop();
      mixer.uncacheRoot(m);
    });
  }
});

import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PRESETS as dogs, presetDog, readDogJSON } from '../src/config.js';
import { buildDog, disposeDog } from '../src/model.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { createEditorSession } from '../src/editor-session.js';
import { repaint } from '../src/voxel.js';
import { framePet, framePreview, standingBounds, INITIAL_AZIMUTH, INITIAL_ELEVATION } from '../src/framing.js';
import { createPlayer as dogPlayer } from '../src/viewport.js';
import { createPlayer as catPlayer } from '../cat_editor/src/viewport.js';
import { PRESETS as cats, presetCat } from '../cat_editor/src/config.js';
import { normalizeCat } from '../cat_editor/src/normalize.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';
import { createCatPlayer } from '../cat_editor/src/player.js';
import { expressions } from '../src/actions.js';
import { createExpressionOverlay, EXPRESSION_OPTIONS } from '../src/expressions.js';
import { icon as dogIcon } from '../src/icons.js';
import { icon as catIcon } from '../cat_editor/src/icons.js';

globalThis.document = {
  createElement() {
    const pixels = [];
    const ctx = { fillRect(x,y) { (pixels[y] ??= [])[x] = this.fillStyle; } };
    return { pixels, getContext: () => ctx };
  },
};

// Hand-authored pixel faces from 5be9a4b, read from the original atlas. Keep
// the reference independent of the current painter and its palette functions.
const references = JSON.parse(readFileSync(new URL('./pixel-faces.json', import.meta.url), 'utf8'));
function front(mesh) {
  const { width, height, depth } = mesh.geometry.parameters;
  const left = Math.max(width,depth) + 3;
  const top = Math.max(height,depth) + 3;
  const hex = value => value.startsWith('#') ? value.slice(1) :
    value.match(/\d+/g).map(c => Number(c).toString(16).padStart(2,'0')).join('');
  return mesh.material.map.image.pixels.slice(top,top + height)
    .map(row => row.slice(left,left + width).map(hex).join(' ')).join('/');
}

const pose = root => {
  const entries = [];
  root.traverse(node => entries.push(node.uuid, ...node.position, ...node.quaternion, ...node.scale));
  return entries;
};

test('dog proportions invalidate the rig both when applied and when cleared', () => {
  const original = presetDog('corgi');
  for (const field of [{headHeight:'tall'}, {bodyLength:'long'}]) {
    const edited = { ...original, ...field };
    assert.deepEqual(readDogJSON(JSON.stringify(edited)), edited);
    for (const [before, after] of [[original, edited], [edited, original]]) {
      const model = buildDog(before);
      try {
        assert.equal(repaint(model, after, buildDog), false);
      } finally {
        disposeDog(model);
      }
    }
  }
  assert.deepEqual(readDogJSON(JSON.stringify({ ...original, headHeight:'auto', bodyLength:['long'] })), original);
});

test('clearing a calico face override restores the original atlas without rebuilding the rig', () => {
  const cat = presetCat('calico');
  const flipped = { ...cat, calicoFace:'flipped' };
  assert.deepEqual(normalizeCat(flipped), flipped);
  assert.deepEqual(normalizeCat({ ...cat, calicoFace:['flipped'] }), cat);
  const model = buildCat(cat);
  try {
    const face = () => front(model.getObjectByName('Head'));
    const original = face();
    const geometry = pose(model);
    assert.ok(repaint(model, flipped, buildCat));
    assert.notEqual(face(), original);
    assert.ok(repaint(model, cat, buildCat));
    assert.equal(face(), original);
    assert.ok(!Object.hasOwn(model.userData, 'calicoFace'));
    assert.deepEqual(pose(model), geometry);
  } finally {
    disposeCat(model);
  }
});

test('optional cat fur colors validate as hex and leave legacy presets untouched', () => {
  const cat = presetCat('orange-tabby');
  assert.ok(!('bellyColor' in cat) && !('pawColor' in cat) && !('backColor' in cat));
  assert.deepEqual(normalizeCat({ ...cat, bellyColor:'#ABCDEF', pawColor:'#123aBc', backColor:'#EEEEDD' }),
    { ...cat, bellyColor:'#abcdef', pawColor:'#123abc', backColor:'#eeeedd' });
  for (const invalid of [null, 42, ['#123456'], 'auto', '#123', '#abcd23ff', 'url(x)']) {
    assert.deepEqual(normalizeCat({ ...cat, bellyColor:invalid, pawColor:invalid, backColor:invalid }), cat);
  }
});

test('chest, belly and paws repaint independently without changing faces or old textures', () => {
  const torso = ['Torso', 'Shoulders', 'Chest', 'Spine'];
  const mane = ['Rear torso', 'Fluffy mane', 'Chest ruff', 'Ruff mantle', 'Ruff point', 'Spine'];
  const feet = ['Front leg R', 'Back leg R', 'Front leg L', 'Back leg L'];
  for (const [id, belly, paws] of [
    ['orange-tabby', torso, feet], ['maine', mane, feet], ['bengal', torso, []], ['tuxedo', [], []],
  ]) {
    const cat = presetCat(id);
    const model = buildCat(cat);
    const textures = () => {
      const atlas = {};
      model.traverse(mesh => {
        if (mesh.isMesh) atlas[mesh.name] = JSON.stringify(mesh.material.map.image.pixels);
      });
      return atlas;
    };
    const original = textures();
    function check(overrides, changed) {
      assert.ok(repaint(model, { ...cat, ...overrides }, buildCat));
      const next = textures();
      assert.deepEqual(Object.keys(next).filter(key => next[key] !== original[key]).sort(), [...changed].sort(), id);
    }
    check({ bellyColor:'#f2ece2', pawColor:'#f2ece2' }, []);
    check({ bellyColor:'#634934' }, belly);
    check({ pawColor:'#393a37' }, paws);
    check({ bellyColor:'#634934', pawColor:'#393a37' }, [...belly, ...paws]);
    if (cat.pattern !== 'tuxedo') check({ backColor:'#524940' }, []);
    check({}, []);
    assert.ok(!('bellyColor' in model.userData) && !('pawColor' in model.userData) && !('backColor' in model.userData));
    disposeCat(model);
  }
});

test('a tuxedo back override keeps dark patches, crown and tail while lightening the upper legs', () => {
  for (const body of ['chubby', 'fluffy']) {
    const cat = { ...presetCat('american'), body, tail:'fluffy', pattern:'tuxedo', coat:'#000000', accent:'#ffffff' };
    const model = buildCat(cat);
    const pixels = name => model.getObjectByName(name).material.map.image.pixels.flat();
    const part = body === 'fluffy' ? 'Rear torso' : 'Torso';
    const original = pixels(part);
    const fixed = ['Head', 'Muzzle', 'Front leg L', body === 'fluffy' ? 'Chest ruff' : 'Chest'];
    const before = fixed.map(pixels);
    assert.ok(repaint(model, { ...cat, backColor:'#ffffff' }, buildCat));
    const dark = pixel => Number(pixel.match(/\d+/)[0]) < 128;
    assert.deepEqual(fixed.map(pixels), before);
    assert.ok(pixels(part).some(dark));
    assert.ok(pixels(part).filter(dark).length < original.filter(dark).length / 2);
    assert.ok(pixels('Plume top').every(dark));
    assert.ok(pixels('Haunch L').every(pixel => !dark(pixel)));
    assert.ok(pixels('Upper arm R').every(pixel => !dark(pixel)));
    assert.ok(repaint(model, cat, buildCat));
    assert.deepEqual(pixels(part), original);
    assert.ok(!('backColor' in model.userData));
    disposeCat(model);
  }
});

test('new Ragdolls keep a five-row portrait while old saves keep the classic four-row face', () => {
  const modern = presetCat('ragdoll');
  const legacy = normalizeCat({preset:'ragdoll'});
  assert.equal(legacy.face, 'classic');
  assert.equal(legacy.bodyScale, 100);
  assert.equal(legacy.legScale, 100);
  assert.equal(modern.face, 'ragdoll');
  assert.deepEqual(normalizeCat(JSON.parse(JSON.stringify(modern))), modern);
  const model = buildCat(modern);
  const part = name => model.getObjectByName(name);
  const eyes = () => front(part('Head')).split('/')[2].split(' ');
  assert.equal(part('Head').geometry.parameters.height, 5);
  assert.deepEqual(eyes().filter(v => v === '2a639b'), ['2a639b','2a639b']);
  assert.equal(front(part('Muzzle')).split(' ')[1], 'e78991');
  for (const side of ['R','L']) {
    assert.equal(front(part('Eye glint '+side)), 'f1f7ff');
    assert.equal(part('Eyelid '+side).geometry.parameters.width, 1);
  }
  const overlay = createExpressionOverlay(model);
  overlay.update(.1,'sit');
  assert.equal(overlay.getActiveExpression(), 'normal');
  overlay.setMode('smug');
  assert.equal(overlay.getActiveExpression(), 'smug');
  overlay.dispose();
  assert.equal(repaint(model,{...modern,face:'classic'},buildCat),false);
  const before = eyes();
  assert.ok(repaint(model,{...modern,accent:'#483b30',eyes:'odd'},buildCat));
  assert.notEqual(eyes()[0],before[0]);
  assert.equal(eyes()[1],'48a3f0');
  assert.equal(eyes()[4],'eca62b');
  disposeCat(model);
});

test('the Ragdoll face keeps every breed’s own pattern, head control and editable muzzle', () => {
  for (const preset of Object.keys(cats)) {
    const cat = {...presetCat(preset),face:'ragdoll',head:'wide',cheeks:'slim',nose:'#c88786'};
    assert.deepEqual(normalizeCat(cat),cat);
    const model = buildCat(cat);
    const part = name => model.getObjectByName(name);
    assert.ok(part('HeadRig').scale.x>1.1);
    assert.equal(part('Cheek L'), undefined);
    assert.equal(front(part('Muzzle')).split(' ')[1], 'c88786');
    assert.equal(front(part('Head')).split('/').length,5);
    assert.ok(repaint(model,{...cat,pattern:'ragdoll'},buildCat));
    assert.ok(repaint(model,{...cat,pattern:'solid'},buildCat));
    disposeCat(model);
  }
});

test('cat skull, cheek volume and muzzle change independently while nose edits only repaint', () => {
  for (const [head, scale] of [['narrow', .9], ['standard', 1], ['wide', 1.1]]) {
    for (const [cheeks, width] of [['slim', 0], ['round', .25], ['full', .38], ['auto', .32]]) {
      const design = { ...presetCat('scottish'), head, cheeks, bodyScale: 145, accessory: 'bell' };
      const model = buildCat(design);
      const part = name => model.getObjectByName(name);
      assert.equal(part('HeadRig').scale.x, scale);
      assert.equal(model.userData.rigMeta.character.cheek, width);
      assert.equal(part('Cheek L')?.scale.x ?? 0, width);
      assert.equal(part('Cheek R')?.scale.x ?? 0, width);
      assert.equal(part('Muzzle').geometry.parameters.height, 1);
      assert.ok(part('Collar').geometry.parameters.width * part('Collar').scale.x <= 6 * scale + 1e-6);
      assert.equal(repaint(model, { ...design, head: head === 'wide' ? 'narrow' : 'wide' }, buildCat), false);
      assert.equal(repaint(model, { ...design, cheeks: cheeks === 'slim' ? 'round' : 'slim' }, buildCat), false);
      const muzzle = part('Muzzle');
      const nose = () => front(muzzle).split(' ')[1];
      assert.equal(nose(), 'e4959c');
      assert.ok(repaint(model, { ...design, nose: '#ba6244', pattern: 'point' }, buildCat));
      assert.equal(part('Muzzle'), muzzle);
      assert.equal(nose(), 'ba6244');
      assert.ok(repaint(model, { ...design, pattern: 'point' }, buildCat));
      assert.equal(nose(), '231e20');
      disposeCat(model);
    }
  }
});

test('cat cheeks widen only the middle rows and wrap the original side markings', () => {
  const pixel = (part, face, x, y) => {
    const { width, height, pixels } = part.material.map.image;
    return pixels[Math.floor(face / 3) * height / 2 + 1 + y][(face % 3) * width / 3 + 1 + x];
  };
  for (const pattern of ['tabby', 'calico', 'ragdoll', 'point', 'tuxedo', 'solid', 'spotted', 'tortie']) {
    const model = buildCat({ ...presetCat('scottish'), pattern });
    const head = model.getObjectByName('Head');
    for (const [name, side, edge] of [['Cheek L', 0, 5], ['Cheek R', 1, 0]]) {
      const cheek = model.getObjectByName(name);
      assert.equal(cheek.position.y, head.position.y);
      assert.equal(cheek.position.z, head.position.z);
      assert.equal(cheek.geometry.parameters.height, 2);
      assert.equal(cheek.geometry.parameters.depth, 5);
      assert.notEqual(pixel(cheek, 4, 0, 0), pixel(head, 4, edge, 1), 'iris stays on the face');
      assert.equal(pixel(cheek, 4, 0, 1), pixel(head, 4, edge, 2), pattern);
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 2; y++) {
          assert.equal(pixel(cheek, side, x, y), pixel(head, side, x, y + 1), pattern + ' ' + name);
        }
      }
    }
    disposeCat(model);
  }
});

for (const [kind, presets, preset, build, dispose] of [
  ['dog',dogs,presetDog,buildDog,disposeDog],
  ['cat',cats,presetCat,buildCat,disposeCat],
]) {
  test(kind+' keeps original eye, nose and mouth pixels on legacy designs', () => {
    const dog = kind === 'dog';
    const names = dog ? ['Head','Nose','Upper muzzle','Upper lip','Lower jaw'] : ['Head','Muzzle'];
    for (const [id, expected] of Object.entries(references[kind])) {
      // The reference atlas predates selectable faces. Reopening the old
      // project must still reproduce it even after a preset is redesigned.
      const model = build(dog ? preset(id) : normalizeCat({ preset: id }));
      const part = name => model.getObjectByName(name);
      const check = () => {
        names.forEach((name,i) => assert.equal(front(part(name)),expected[i],id+' '+name));
        model.traverse(n => {
          if (!n.isMesh) return;
          assert.doesNotMatch(n.name,/^(Eye (iris|pupil|rim|lash)|Whisker pad|Mouth (groove|corner)|Square chin)/,id);
        });
      };
      check();
      if (dog) {
        for (const side of ['L','R']) {
          const glint = part('Eye glint '+side);
          assert.deepEqual(glint.scale.toArray(),[.25,.25,.012],id);
          assert.equal(front(glint),'f1f7ff',id);
        }
        assert.deepEqual(part('Nose').scale.toArray(),[1,1.08,1.14],id);
      } else {
        const actor = createCatPlayer(model);
        actor.play('sleep');
        actor.update(.4);
        assert.equal(part('Eyelids').scale.y,1,id);
        actor.play('none');
        assert.equal(part('Eyelids').scale.y,.0001,id);
        check();
        actor.dispose();
      }
      dispose(model);
    }
  });

  test(kind+' live repaint matches a new atlas without replacing geometry or disturbing the pose', () => {
    for (const id of Object.keys(presets)) {
      const options = { ...preset(id),accessory:kind==='dog' ? 'collar' : 'bell' };
      const model = build(options);
      const player = kind === 'cat' ? createCatPlayer(model) : createDogPhysicsRig(model);
      if (kind === 'cat') player.play('groom');
      else player.setState('scratch');
      for (let i=0;i<90;i++) player.update(1/60);
      const before = pose(model);
      const resources = [];
      model.traverse(node => {
        if (node.isMesh) resources.push([node,node.geometry,node.material,node.material.map]);
      });
      const changed = {
        ...options,coat:'#805142',accent:'#284478',eyes:'#b17b39',accessoryColor:'#8bbd49',
        pattern:kind === 'cat' ? 'tabby' : 'saddle',
      };
      const ref = build(changed);
      assert(repaint(model,changed,build),id);
      assert.deepEqual(pose(model),before,id);
      for (const [node,geometry,material,map] of resources) {
        assert.equal(node.geometry,geometry);
        assert.equal(node.material,material);
        assert.equal(material.map,map);
        const expected = ref.getObjectByName(node.name);
        assert.deepEqual(map.image.pixels,expected.material.map.image.pixels,id+' '+node.name);
        if (node.name.startsWith('Folded tip ')) {
          const vertices = geometry.attributes.position;
          assert.deepEqual(vertices.array,expected.geometry.attributes.position.array,id+' ear shape after repaint');
          const hinge = new THREE.Box3(), tip = new THREE.Box3();
          for (let i=0;i<vertices.count;i++) {
            const v = new THREE.Vector3().fromBufferAttribute(vertices,i);
            (v.z > 0 ? tip : hinge).expandByPoint(v);
          }
          assert(tip.max.x-tip.min.x < hinge.max.x-hinge.min.x,id+' tapered tip');
          assert((tip.min.x+tip.max.x)*(node.name.endsWith('L') ? 1 : -1) > 0,id+' outward tip');
        }
      }
      const version = resources[0][3].version;
      assert(repaint(model,changed,build));
      assert.equal(resources[0][3].version,version);
      assert.equal(repaint(model,{...options,accessory:'none'},build),false);
      player.dispose?.();
      dispose(model);
      dispose(ref);
    }
  });

  test(kind+' preview keeps the same camera through poses, pickup and release', () => {
    const dog = kind === 'dog';
    const model = build(preset(dog ? 'shiba' : 'ragdoll'));
    const { center, size } = standingBounds(model);
    const player = (dog ? dogPlayer : catPlayer)(model, 'idle');
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 60);
    const view = new THREE.Matrix4();
    const part = new THREE.Box3(), transform = new THREE.Matrix4();
    const frame = (aspect, yaw, zoom) => {
      framePreview(camera, model, center, size, aspect, yaw, INITIAL_ELEVATION, zoom);
      return view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    };
    const normal = frame(1, INITIAL_AZIMUTH, 1).clone();
    const span = camera.top - camera.bottom;
    frame(1, INITIAL_AZIMUTH, 2);
    assert.ok(Math.abs((camera.top - camera.bottom) * 2 - span) < 1e-6);
    assert.ok(!frame(1, .8, 1).equals(normal));
    assert.ok(!frame(.65, INITIAL_AZIMUTH, 1).equals(normal));
    const actions = dog ? ['grab', 'walk', 'roll', 'spin', 'hug'] : ['grab', 'walk', 'roll', 'groom'];
    for (const [aspect, yaw, zoom] of [[1, INITIAL_AZIMUTH, 1], [.65, .8, 1.35]]) {
      const fixed = frame(aspect, yaw, zoom).clone();
      for (const action of ['idle', ...actions, 'idle']) {
        player.play(action);
        for (let i = 0; i < 60; i++) {
          player.update(.04, { enabled:false });
          assert.ok(frame(aspect, yaw, zoom).equals(fixed), action + ' moved the preview camera');
          if (zoom !== 1) continue;
          model.updateMatrixWorld(true);
          model.traverse(node => {
            if (!node.isMesh) return;
            part.copy(node.geometry.boundingBox).applyMatrix4(transform.multiplyMatrices(view, node.matrixWorld));
            assert.ok(Math.max(part.max.x, part.max.y, -part.min.x, -part.min.y) < 1, action + ' cropped ' + node.name);
          });
        }
      }
    }
    player.dispose?.();
    dispose(model);
  });

  test(kind+' thumbnails and normal framing keep every part in view at common aspect ratios', () => {
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,60);
    const matrix = new THREE.Matrix4(), view = new THREE.Matrix4(), box = new THREE.Box3();
    for (const id of Object.keys(presets)) {
      const model = build(preset(id));
      const { center,size } = standingBounds(model);
      for (const ratio of [0.79,1.18,1.6,2.46]) {
        for (const thumb of [false,true]) {
          framePet(camera,model,center,size,ratio,INITIAL_AZIMUTH,INITIAL_ELEVATION,1,thumb,false);
          matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
          let edge = 0;
          model.traverse(node => {
            if (!node.isMesh) return;
            box.copy(node.geometry.boundingBox).applyMatrix4(view.multiplyMatrices(matrix,node.matrixWorld));
            edge = Math.max(edge,box.max.x,box.max.y,-box.min.x,-box.min.y);
            assert(box.min.z >= -1 && box.max.z <= 1);
          });
          assert(edge<=.911 && edge>=.7, id+' edge '+edge);
          if (thumb) assert(Math.abs(edge-.846) < 1e-6,id);
        }
      }
      dispose(model);
    }
  });
}

test('a changing silhouette cannot move the held elbow or paw on screen while washing', () => {
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,60);
  for (const id of Object.keys(cats)) {
    const model = buildCat(presetCat(id));
    const { center,size } = standingBounds(model);
    const player = createCatPlayer(model);
    const joints = ['ElbowL','Front leg L'].map(name => model.getObjectByName(name));
    const project = () => joints.map(j => j.getWorldPosition(new THREE.Vector3()).project(camera));
    player.play('groom',{ immediate:true });
    for (const [aspect,yaw,trueScale] of [[1,.49,false],[.68,0,false],[1.7,1.57,false],[1,1.57,true]]) {
      let fixed;
      for (let i=0; i<72; i++) {
        player.update(.053);
        framePet(camera,model,center,size,aspect,yaw,.095,1,false,trueScale,player.framing);
        const points = project();
        fixed ??= points;
        points.forEach((p,k)=>assert.ok(p.distanceTo(fixed[k])<1e-6,id+' camera drift '+joints[k].name));
      }
    }
    player.play('idle');
    player.update(.12);
    const weight = player.framing.weight;
    assert.ok(weight>0 && weight<1);
    player.play('groom');
    assert.equal(player.framing.weight,weight);
    player.play('none');
    assert.equal(player.framing,null);
    player.dispose();
    disposeCat(model);
  }
});

test('native editor ignores stale menu and page messages and reports the actual save result', async () => {
  const old = globalThis.window;
  globalThis.window = {};
  try {
    const requests = [];
    let now, reply;
    const bridge = { async postMessage(message) {
      requests.push(message);
      if (message.type === 'exportGLB') return reply;
      return {epoch:1,json:'{"preset":"shiba","bodyScale":115}'};
    } };
    const session = createEditorSession({apply:dog=>{now=dog;},finish(){},announce:assert.fail},bridge);
    session.persist(presetDog('corgi'));
    await session.start();
    assert.equal(now.preset,'shiba');
    assert.equal(now.bodyScale,115);
    session.persist(now);
    assert.equal(requests.length,1);
    session.persist({...now,bodyScale:120});
    assert.equal(requests[1].epoch,1);
    window.__voxelPupEditor.receive({epoch:3,json:'{"preset":"husky"}'});
    window.__voxelPupEditor.receive({epoch:2,json:'{"preset":"pug"}'});
    await Promise.resolve();
    assert.equal(now.preset,'husky');
    session.persist(now);
    assert.equal(requests.length,2);
    assert.equal(readDogJSON('broken'),null);
    assert.deepEqual(readDogJSON('{"preset":"husky","coat":"bad","legScale":-1}'),presetDog('husky'));
    const bytes = new Uint8Array(90001).fill(149);
    for (const [state,word] of [['cancelled','已取消'],['saved','已保存']]) {
      reply = state;
      assert.match(await session.download(bytes.buffer,'pet.glb'),new RegExp(word));
      assert.deepEqual(Buffer.from(requests.at(-1).base64,'base64'),Buffer.from(bytes));
    }
    reply = 'failed';
    await assert.rejects(session.download(bytes.buffer,'pet.glb'));
  } finally {
    globalThis.window = old;
  }
});

test('expression toolbar exposes all 14 options, valid dog/cat SVG icons, dynamic shortcut, and disable state', () => {
  assert.equal(EXPRESSION_OPTIONS.length, 14);
  for (const [id, label, symbol] of EXPRESSION_OPTIONS) {
    assert(label.length > 0, id);
    for (const [kind, renderIcon] of [['dog', dogIcon], ['cat', catIcon]]) {
      const svg = renderIcon(symbol);
      assert(!svg.includes('undefined'), `${kind} icon missing for ${symbol}`);
      assert(svg.startsWith('<svg ') && svg.endsWith('</svg>'), `${kind} svg valid for ${symbol}`);
    }
  }

  const prevDocument = globalThis.document;
  const prevOption = globalThis.Option;
  const prevHTMLElement = globalThis.HTMLElement;
  class FakeElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.value = '';
      this.disabled = false;
      this.tabIndex = 0;
    }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(name, value) { this.attrs.set(name, String(value)); }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    dispatch(type, event = {}) {
      for (const fn of this.listeners.get(type) ?? []) fn({ target: this, ...event });
    }
  }
  const collect = (node, pred, out = []) => {
    if (pred(node)) out.push(node);
    for (const child of node.children) collect(child, pred, out);
    return out;
  };
  try {
    globalThis.document = { createElement: tag => new FakeElement(tag) };
    globalThis.Option = function Option(text, value) {
      const el = new FakeElement('option');
      el.text = text;
      el.value = value;
      return el;
    };
    globalThis.HTMLElement = { prototype: {} };

    const container = new FakeElement('div');
    const changes = [];
    const bar = expressions(container, EXPRESSION_OPTIONS, 'auto', dogIcon, id => changes.push(id));

    const select = collect(container, n => n.tagName === 'SELECT')[0];
    const options = collect(select, n => n.tagName === 'OPTION');
    const buttons = collect(container, n => n.tagName === 'BUTTON');
    assert.equal(select.id, 'expression');
    assert.equal(options.length, EXPRESSION_OPTIONS.length);
    assert.deepEqual(buttons.map(b => b.value), ['auto', 'happy', 'sparkle', 'love', 'angry']);
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
    assert.equal(buttons[0].tabIndex, 0);
    assert.equal(buttons[1].tabIndex, -1);
    assert.deepEqual(changes, []);

    // Picking a non-shortcut special expression replaces the trailing dynamic slot.
    select.value = 'shy';
    select.dispatch('change');
    assert.equal(buttons[4].value, 'shy');
    assert.equal(buttons[4].getAttribute('aria-pressed'), 'true');
    assert.deepEqual(changes, ['shy']);

    // Picking normal preserves the last special expression on the dynamic slot.
    select.value = 'normal';
    select.dispatch('change');
    assert.equal(buttons[4].value, 'shy');
    assert(buttons.every(b => b.getAttribute('aria-pressed') === 'false'));
    assert.deepEqual(changes, ['shy', 'normal']);

    // Clicking the dynamic slot re-activates the saved special expression in one tap.
    buttons[4].dispatch('click');
    assert.equal(select.value, 'shy');
    assert.equal(buttons[4].getAttribute('aria-pressed'), 'true');
    assert.deepEqual(changes, ['shy', 'normal', 'shy']);

    // Disabling keeps buttons focusable via aria-disabled and blocks changes.
    bar.disable(true);
    assert.equal(select.disabled, true);
    assert(buttons.every(b => b.getAttribute('aria-disabled') === 'true'));
    buttons[1].dispatch('click');
    assert.deepEqual(changes, ['shy', 'normal', 'shy']);
  } finally {
    globalThis.document = prevDocument;
    globalThis.Option = prevOption;
    globalThis.HTMLElement = prevHTMLElement;
  }
});

// These are the unsplit front surfaces of the calico tails in e427609.
// Reassemble each original block from the tip down, using the actual atlas.
test('tail hinges preserve the original colour rows across every split', () => {
  const original = {
    high: { 'Tail stem':'2d303a/df8937/dadee3/12141b/f99f45', 'Tail hook':'3a3d49/df8937/f0f2f5' },
    fluffy: { 'Plume base':'3a3d49 2d303a/ec943d d37b29/f0f2f5 e8ebee/1e2026 1e2026' },
    curved: { 'Tail lower':'181a21/d37b29/e8ebee/2d303a', 'Tail tip':'2d303a/df8937/e8ebee/2d303a' },
    bob: { 'Bob tail':'3a3d49 12141b/df8937 df8937' },
    'curled-up': { 'Curl stem':'2d303a 2d303a/df8937 ec943d/e8ebee f0f2f5/12141b 2d303a' },
  };
  for (const [tail,blocks] of Object.entries(original)) {
    const model = buildCat({...presetCat('calico'),tail});
    for (const [name,pixels] of Object.entries(blocks)) {
      const rows = [];
      model.getObjectByName('TailRig').traverse(m => {
        if (m.isMesh && (m.name === name || m.name.startsWith(name+' '))) rows.unshift(front(m));
      });
      assert.equal(rows.join('/'),pixels,name);
    }
    disposeCat(model);
  }
});

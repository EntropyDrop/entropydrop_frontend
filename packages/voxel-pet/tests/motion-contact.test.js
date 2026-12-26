import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, Vector3 } from 'three';
import { PRESETS as dogs, presetDog } from '../src/config.js';
import { buildDog, disposeDog } from '../src/model.js';
import { buildDogAnimations } from '../src/animations.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { PRESETS as cats, presetCat } from '../cat_editor/src/config.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';
import { buildCatAnimations } from '../cat_editor/src/animations.js';

globalThis.document = {createElement:()=>({getContext:()=>({fillRect(){}})})};
const cross = (a,b) => new Vector3().crossVectors(a,b);

// Independent separating-axis check for two rotated, possibly sheared boxes.
// For a paw, use just the distal voxel so touching with the knee cannot pass.
function volume(mesh, unit, paw=false) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox.clone();
  if (paw) bounds.max.y = Math.min(bounds.max.y,bounds.min.y+1/mesh.scale.y);
  const center = bounds.getCenter(new Vector3()).applyMatrix4(mesh.matrixWorld).divideScalar(unit);
  const half = bounds.getSize(new Vector3()).multiplyScalar(.5/unit);
  const edges = [0,1,2].map(i => new Vector3().setFromMatrixColumn(mesh.matrixWorld,i).multiplyScalar(half.getComponent(i)));
  const normals = edges.map((edge,i) => cross(edge,edges[(i+1)%3]));
  return { center,edges,normals };
}

function gap(a,b) {
  const delta = a.center.clone().sub(b.center);
  const axes = [...a.normals,...b.normals,...a.edges.flatMap(u=>b.edges.map(v=>cross(u,v)))];
  const edges = [...a.edges,...b.edges];
  let largest = -Infinity;
  for (const axis of axes) {
    if (axis.lengthSq() < 1e-12) continue;
    axis.normalize();
    const radii = edges.reduce((sum,e)=>sum+Math.abs(e.dot(axis)),0);
    largest = Math.max(largest,Math.abs(delta.dot(axis))-radii);
  }
  return largest;
}

function cycle(model,id,cat,position) {
  const paw = model.getObjectByName(cat?'Front leg L':'Back leg L');
  const head = model.getObjectByName('Head');
  const ears = [];
  model.getObjectByName('EarL').traverse(node=>{ if(node.isMesh) ears.push(node); });
  const unit = model.scale.y;
  let touches = 0, released = 0;
  for (let i=0;i<120;i++) {
    position(i/120);
    model.updateMatrixWorld(true);
    const tip = volume(paw,unit,true);
    const skull = volume(head,unit);
    const ear = Math.min(...ears.map(mesh=>gap(tip,volume(mesh,unit))));
    const face = gap(tip,skull);
    const target = cat ? face : ear;
    assert(target>-.11 && (cat?ear:face)>0, id+' contact depth at '+i);
    if (target<0) touches++;
    if (target>.20) released++;
    if (cat) {
      const sleeve = volume(model.getObjectByName('Forearm L'),unit);
      const cheek = model.getObjectByName('Cheek L');
      assert(gap(sleeve,skull)>-.02,id+' forearm v. skull');
      if (cheek) {
        const edge = volume(cheek,unit);
        assert(gap(sleeve,edge)>-.05 && gap(tip,edge)>-.11,id+' cheek');
      }
    } else {
      for (const side of ['L','R']) {
        const front = volume(model.getObjectByName('Front leg '+side),unit);
        const y = front.center.y-front.edges.reduce((s,e)=>s+Math.abs(e.y),0);
        assert(Math.abs(y)<.05,id+' scratch forepaw support '+y);
      }
    }
  }
  assert(touches>=4 && released>=15,id+' counts '+touches+'/'+released);
}

test('all 24 dog scratches touch and release the ear, both baked and live', () => {
  for (const id of Object.keys(dogs)) {
    const model = buildDog(presetDog(id));
    const clip = buildDogAnimations(model).scratch;
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    cycle(model,id,false,k=>mixer.setTime(k*clip.duration));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    const rig = createDogPhysicsRig(model);
    rig.setState('scratch');
    for (let i=0;i<70;i++) rig.update(1/60);
    cycle(model,id,false,()=>rig.update(1/60));
    disposeDog(model);
  }
});

test('all 12 cats rub the cheek against a raised paw, clear the ear and release', () => {
  for (const id of Object.keys(cats)) {
    const model = buildCat(presetCat(id));
    const clip = buildCatAnimations(model,'groom').groom;
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    cycle(model,id,true,k=>mixer.setTime(k*clip.duration));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
});

test('a sleeping dog lifts the rear paw around its flank without flipping the hock', () => {
  for (const id of Object.keys(dogs)) {
    const model = buildDog(presetDog(id));
    const paw = model.getObjectByName('Back leg L');
    const rig = createDogPhysicsRig(model);
    rig.setState('sleep');
    for (let i=0;i<87;i++) rig.update(1/60);
    rig.setState('scratch');
    let last;
    for (let i=0;i<45;i++) {
      model.updateMatrixWorld(true);
      const {center} = volume(paw,model.scale.y,true);
      if (last) assert(last.distanceTo(center)<2.7,id+' heel arc at '+i);
      last = center;
      rig.update(1/60);
    }
    disposeDog(model);
  }
});

test('seated dogs plant the supporting hocks behind the forepaws and lift only the offered paw', () => {
  for (const id of Object.keys(dogs)) {
    const model = buildDog(presetDog(id));
    const clips = buildDogAnimations(model);
    const mixer = new AnimationMixer(model);
    const legs = ['L','R'].map((s,i)=>({
      side:i ? -1 : 1,
      front:model.getObjectByName('Front leg '+s),
      folded:model.getObjectByName('HockB'+s).children,
    }));
    const bounds = mesh => volume(mesh,model.scale.y);
    const bottom = box => box.center.y - box.edges.reduce((n,e)=>n+Math.abs(e.y),0);
    function check(action,hand) {
      model.updateMatrixWorld(true);
      for (const {side,front,folded} of legs) {
        const msg = id+' '+action+' paw '+side;
        const fore = bounds(front);
        if (action === 'shake' && hand === side) assert(bottom(fore)>.4,msg+' lift');
        else assert(Math.abs(bottom(fore))<.01,msg+' front support');
        if (action === 'scratch' && side > 0) continue;
        const rear = folded.map(bounds);
        // In a side-lying paw the lowest point can be on an ankle cuff.
        assert(Math.abs(Math.min(...rear.map(bottom)))<.01,msg+' rear support');
        for (const part of rear) {
          assert(gap(fore,part)>.28 && fore.center.z>part.center.z,msg+' overlap');
        }
      }
    }
    const rig = createDogPhysicsRig(model);
    for (const action of ['scratch','sit','howl','shake']) {
      const clip = clips[action];
      mixer.clipAction(clip).play();
      for (let k=0;k<40;k++) {
        mixer.setTime(clip.duration*k/40);
        check(action,1);
      }
      mixer.stopAllAction();
      for (const shakeSide of (action === 'shake' ? [1,-1] : [1])) {
        rig.setState(action,{shakeSide});
        for (let n=0;n<190;n++) {
          rig.update(1/60);
          if (n>=100) check(action,shakeSide);
        }
        rig.setState('none');
      }
    }
    mixer.uncacheRoot(model);
    disposeDog(model);
  }
});

test('cat supports hold independently, with alternating paw presses and a real chin rest', t => {
  const bottom = box => box.center.y - box.edges.reduce((n,e)=>n+Math.abs(e.y),0);
  const maxLift = [0,0];
  let samples = 0, maxGap = 0, slide = 0, cushion = 0, overlap = Infinity;
  for (const id of Object.keys(cats)) {
    const model = buildCat(presetCat(id));
    const mixer = new AnimationMixer(model);
    const clips = buildCatAnimations(model);
    const node = name => model.getObjectByName(name);
    const measure = mesh => volume(mesh,model.scale.y);
    const feet = ['Front leg L','Front leg R','Back leg L','Back leg R'].map(node);
    const haunches = ['Haunch L','Haunch R'].map(node);
    const pillow = [...feet.slice(0,2),node('Forearm L'),node('Forearm R')];
    const face = ['Head','Muzzle','Cheek R','Cheek L'].map(node).filter(Boolean);
    let loaf = Infinity, sleep = -Infinity;
    for (const state of ['idle','listen','knead','sit','groom','stretch','bat','yawn','loaf','sleep']) {
      const clip = clips[state];
      mixer.clipAction(clip).play();
      const pins = [];
      const lifted = [0,0];
      for (let i=0;i<180;i++) {
        mixer.setTime(clip.duration*i/180);
        model.updateMatrixWorld(true);
        const at = id+' '+state+' '+i;
        const paws = feet.map(measure);
        const y = paws.map(bottom);
        const fore = state === 'knead' ? Math.min(y[0],y[1])
          : ['bat','groom'].includes(state) ? y[1] : Math.max(y[0],y[1]);
        // A folded hind leg can rest on its haunch instead of its toes.
        const rear = haunches.map((part,j)=>Math.min(y[j+2],bottom(measure(part))));
        const support = Math.max(fore,...rear);
        maxGap = Math.max(maxGap,support);
        assert(support < .01,at+' lost support '+support);
        if (state === 'idle' || state === 'listen' || state === 'knead') {
          for (const [j,paw] of paws.entries()) {
            if (y[j] > .05) continue;
            const tip = paw.center.clone().sub(paw.edges[1]).setY(0);
            pins[j] ??= tip;
            slide = Math.max(slide,pins[j].distanceTo(tip));
          }
        }
        if (state === 'knead') {
          for (const j of [0,1]) {
            if (y[j]>.35) lifted[j]++;
            maxLift[j] = Math.max(maxLift[j], y[j]);
          }
        } else if (state === 'sleep') {
          sleep = Math.max(sleep,bottom(measure(node('Head'))));
          const pads = pillow.map(measure);
          const touch = Math.min(...face.map(measure).flatMap(a => pads.map(b=>gap(a,b))));
          cushion = Math.max(cushion,Math.abs(touch));
          assert(touch>=-.04 && touch<=.01,at+' chin contact '+touch);
        } else if (state === 'loaf') {
          loaf = Math.min(loaf,bottom(measure(node('Head'))));
          overlap = Math.min(overlap,gap(paws[0],paws[2]),gap(paws[1],paws[3]));
        }
        samples++;
      }
      mixer.stopAllAction();
      if (state === 'knead') assert(lifted.every(n=>n>=25),id+' missed a step');
    }
    assert(loaf - sleep > .50,id+' loaf and sleep too similar');
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
  t.diagnostic(JSON.stringify({samples,maxGap,slide,cushion,minFoldedClearance:overlap,maxLift}));
  assert(slide < .005,'a planted paw slid on the floor');
  assert(overlap > .1,'folded paws crossed');
});

test('shortest cats keep the supporting foreleg attached and the muzzle off the floor', () => {
  for (const bodyScale of [70,100,145]) {
    for (const legScale of [55,75,90,100]) {
      const model = buildCat({...presetCat('munchkin'), bodyScale, legScale});
      const mixer = new AnimationMixer(model);
      const bounds = part => volume(model.getObjectByName(part),model.scale.y);
      const bottom = part => {
        const box = bounds(part);
        return box.center.y - box.edges.reduce((n,e)=>n+Math.abs(e.y),0);
      };
      for (const state of ['sit','groom','listen','yawn','bat','stretch']) {
        const clip = buildCatAnimations(model,state)[state];
        mixer.clipAction(clip).play();
        for (let i=0;i<36;i++) {
          mixer.setTime(clip.duration*i/36);
          model.updateMatrixWorld(true);
          const at = [state,legScale,bodyScale,i].join('/');
          assert(bottom('Muzzle') > .15,at+' nose on ground');
          for (const side of ['bat','groom'].includes(state) ? ['R'] : ['L','R']) {
            assert(bottom('Front leg '+side) < .035,at+' lifted forepaw');
            const upper = bounds('Upper arm '+side);
            assert(Math.min(...['Shoulders','Chest','Torso'].map(name=>gap(upper,bounds(name)))) < .01,
              at+' detached foreleg');
          }
        }
        mixer.stopAllAction();
      }
      mixer.uncacheRoot(model);
      disposeCat(model);
    }
  }
});

test('per-clip previews use the same tracks as complete GLB exports', () => {
  for (const [make, build, dispose, preset] of [
    [buildDog, buildDogAnimations, disposeDog, presetDog('bloodhound')],
    [buildCat, buildCatAnimations, disposeCat, presetCat('ragdoll')],
  ]) {
    const model = make(preset);
    const full = build(model);
    for (const [key, clip] of Object.entries(full)) {
      const single = build(model,key);
      assert.deepEqual(Object.keys(single),[key]);
      const plain = c => c.tracks.map(t=>[t.name,t.times,t.values]);
      assert.deepEqual(plain(single[key]),plain(clip),preset.preset+' '+key);
    }
    dispose(model);
  }
});

test('fast head and tail motion cannot pull a short dog off its feet or through the floor', () => {
  const cases = [
    {preset:'labrador',body:'low-slung',legScale:55,bodyScale:145,ears:'long-floppy',tail:'button-curl',muzzle:'flat'},
    {preset:'shepherd',body:'long',legScale:55,bodyScale:70,ears:'long-floppy',tail:'long',muzzle:'flat'},
    {preset:'corgi',body:'balanced',legScale:155,bodyScale:70,ears:'long-floppy',tail:'whip',head:'narrow',muzzle:'flat'},
    {preset:'corgi',body:'toy',legScale:55,bodyScale:70,ears:'bat',tail:'otter'},
  ];
  for (const changes of cases) {
    const model = buildDog({...presetDog(changes.preset),...changes});
    const mixer = new AnimationMixer(model);
    const bottom = mesh => {
      const b = volume(mesh,model.scale.y);
      return b.center.y - b.edges.reduce((n,e)=>n+Math.abs(e.y),0);
    };
    const parts = [];
    model.traverse(n=>{if (n.isMesh) parts.push(n);});
    const paws = parts.filter(p=>/^(Front|Back) leg /.test(p.name));
    for (const state of ['shakeoff','beg','happy','dig']) {
      const clip = buildDogAnimations(model,state)[state];
      mixer.clipAction(clip).play();
      // Off-key samples catch fast lobes and the tip of a straight tail.
      for (let i=0;i<509;i++) {
        mixer.setTime(i * clip.duration / 509);
        model.updateMatrixWorld(true);
        assert(Math.min(...parts.map(bottom)) >= -.001,changes.body+' '+state+' '+i);
        if (state === 'shakeoff') assert(Math.min(...paws.map(bottom)) < .10,changes.body+' ears lifted the dog');
      }
      mixer.stopAllAction();
    }
    mixer.uncacheRoot(model);
    disposeDog(model);
  }
});

test('wash reaches the front of the face before a single lick touches the lifted paw', () => {
  for (const id of Object.keys(cats)) {
    const model = buildCat(presetCat(id));
    const clip = buildCatAnimations(model,'groom').groom;
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    const part = name => model.getObjectByName(name);
    const sample = name => volume(part(name),model.scale.y);
    const head = part('HeadRig');
    const paw = part('Front leg L');
    const center = new Vector3();
    let high = false, swept = false, touching = false, licks = 0, hits = 0;
    for (let i=0; i<240; ++i) {
      mixer.setTime(clip.duration*i/240);
      model.updateMatrixWorld(true);
      head.worldToLocal(paw.getWorldPosition(center));
      if (center.z > 4.7 && center.y > 0) high = true;
      if (high && center.z > 4.7 && center.y < -1.3 && center.x > 2) swept = true;
      const pad = sample(paw.name);
      assert.ok(gap(pad,sample('Muzzle')) > 0,id+' paw inside nose');
      if (i > 146) assert.ok(gap(pad,sample('Head')) > 0,id+' second wipe on return');
      const distance = gap(sample('Tongue tip'),pad);
      if (distance <= 0) {
        assert.ok(swept && center.x < 1 && center.y < -2,id+' premature lick');
        assert.ok(distance > -.05,id+' tongue penetrates paw');
        if (!touching) ++licks;
        ++hits;
      }
      touching = distance <= 0;
      if (i < 160 || i > 205) assert.ok(part('TongueRig').scale.z < .06,id+' tongue not tucked');
    }
    assert.equal(licks,1,id);
    assert.ok(!touching && hits>=5 && hits<25,id+' contact duration');
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
});

test('tail joints stay connected, swing at different times and settle clear of folded haunches', () => {
  const variants = [
    ...Object.keys(cats).map(presetCat),
    {...presetCat('orange-tabby'),tail:'bob'},
    {...presetCat('siamese'),tail:'curled-up'},
    {...presetCat('maine'),tail:'curved',legScale:55,bodyScale:145},
  ];
  for (const options of variants) {
    const model = buildCat(options);
    const mixer = new AnimationMixer(model);
    const name = options.preset+'/'+options.tail;
    const tail = [];
    const get = n => model.getObjectByName(n);
    get('TailRig').traverse(n => { if (n.isMesh) tail.push(n); });
    const torso = get('LoinRig').children.find(n=>n.isMesh);
    const obstacles = [torso,get('Haunch L'),get('Haunch R'),get('Back leg L'),get('Back leg R')];
    const box = m => volume(m,model.scale.y);
    const root = get('TailRig'), end = get('TailEnd');
    const movement = {};
    for (const state of ['idle','walk','run','loaf','sleep']) {
      const clip = buildCatAnimations(model,state)[state];
      for (const joint of ['TailRig','TailLow','TailMid','TailTipRig','TailEnd']) {
        if (get(joint)) assert.ok(clip.tracks.some(t=>t.name===joint+'.quaternion'),name+' '+joint);
      }
      mixer.clipAction(clip).play();
      let path = 0, last, independent = 0, base, tip;
      for (let i=0; i<=72; ++i) {
        mixer.setTime(clip.duration*i/72);
        model.updateMatrixWorld(true);
        const segments = tail.map(box);
        const at = name+' '+state+' '+i;
        assert.ok(gap(segments[0],box(torso))<.002,at+' detached root');
        for (let j=1; j<segments.length; ++j) {
          assert.ok(gap(segments[j-1],segments[j])<.002,at+' split tail');
        }
        for (const part of obstacles) assert.ok(gap(segments.at(-1),box(part))>-.05,at+' buried tip');
        const p = get('BodyRig').worldToLocal(tail.at(-1).getWorldPosition(new Vector3()));
        if (last) {
          const distance = last.distanceTo(p);
          assert.ok(distance < 1.1,at+' jerk');
          path += distance;
        } else {
          base = root.quaternion.clone();
          tip = end.quaternion.clone();
        }
        last = p;
        independent = Math.max(independent,Math.abs(tip.angleTo(end.quaternion)-base.angleTo(root.quaternion)));
      }
      movement[state] = path;
      assert.ok(independent>.005,name+' rigid tail in '+state);
      mixer.stopAllAction();
      mixer.uncacheClip(clip);
    }
    assert.ok(movement.idle > movement.sleep*3,name+' excessive sleep movement');
    assert.ok(movement.walk > .35 && movement.run > .12,name+' no follow-through');
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
});

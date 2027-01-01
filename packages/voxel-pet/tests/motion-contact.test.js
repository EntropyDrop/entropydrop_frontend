import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, Box3, Matrix4, Vector3 } from 'three';
import { PRESETS as dogs, presetDog } from '../src/config.js';
import { buildDog, disposeDog } from '../src/model.js';
import { buildDogAnimations } from '../src/animations.js';
import { createDogPhysicsRig } from '../src/physics_rig.js';
import { createExpressionOverlay } from '../src/expressions.js';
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
  const cheek = cat && model.getObjectByName('Cheek L');
  const ears = [];
  model.getObjectByName('EarL').traverse(node=>{ if(node.isMesh) ears.push(node); });
  const unit = model.scale.y;
  let touches = 0, released = 0, cheekTouches = 0;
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
      assert(gap(sleeve,skull)>-.02,id+' forearm v. skull');
      if (cheek) {
        const edge = volume(cheek,unit);
        const contact = gap(tip,edge);
        assert(gap(sleeve,edge)>-.05 && contact>-.11,id+' cheek');
        if (contact<0) cheekTouches++;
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
  if (cheek) assert(cheekTouches>=4,id+' missed cheek');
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

test('ear tips stay outside the skull without losing the outward shake, baked and live', () => {
  const cases = [
    presetDog('beagle'), presetDog('bloodhound'), presetDog('poodle'),
    presetDog('retriever'), { ...presetDog('retriever'), ears:'long-floppy' },
    { ...presetDog('dachshund'), ears:'long-floppy', fur:'plush', head:'wide', legScale:55 },
    presetDog('husky'), presetDog('shiba'), presetDog('borderCollie'), presetDog('chihuahua'),
  ];
  for (const dog of cases) {
    const model = buildDog(dog);
    const mixer = new AnimationMixer(model);
    const rig = createDogPhysicsRig(model);
    const head = model.getObjectByName('Head');
    const { width, height } = head.geometry.parameters;
    const hanging = dog.ears === 'floppy' || dog.ears === 'long-floppy';
    const tipName = hanging ? 'Ear lobe' : {
      upright:'Upright ear point', 'small-upright':'Small ear point', semi:'Semi ear', bat:'Bat ear crown',
    }[dog.ears];
    const tips = ['L','R'].map(side => model.getObjectByName(tipName+' '+side));
    for (const state of hanging ? ['shakeoff','tilt','sneeze','playdead','hug'] : ['roll','belly']) {
      const clip = buildDogAnimations(model,state)[state];
      function cycle(mode,step) {
        const extent = [0,0];
        for (let i=0;i<100;i++) {
          step(i);
          model.updateMatrixWorld(true);
          tips.forEach((tip,index) => {
            // A semi-upright ear bends at the top edge of its first segment.
            const p = new Vector3(0, dog.ears === 'semi' ? tip.geometry.parameters.height/2 : 0, 0);
            head.worldToLocal(tip.localToWorld(p));
            const gap = hanging ? (index ? -p.x : p.x)-width/2 : p.y-height/2;
            assert(gap>.25,[dog.preset,state,mode,tip.name,i,gap].join('/'));
            extent[index] = Math.max(extent[index],gap);
          });
        }
        if (state === 'shakeoff') assert(extent.every(n=>n>2),dog.preset+' lost ear swing');
      }
      mixer.clipAction(clip).play();
      cycle('baked',i=>mixer.setTime(i*clip.duration/100));
      mixer.stopAllAction();
      rig.setState(state);
      cycle('live',()=>rig.update(clip.duration/100));
      rig.setState('none');
    }
    mixer.uncacheRoot(model);
    disposeDog(model);
  }
});

function washCases() {
  const cases = Object.keys(cats).map(presetCat);
  for (const preset of ['siamese','munchkin','scottish']) {
    cases.push({ ...presetCat(preset), face:'ragdoll' });
  }
  for (const head of ['narrow','wide']) for (const cheeks of ['slim','round','full']) {
    cases.push(
      { ...presetCat('ragdoll'), head, cheeks },
      { ...presetCat('scottish'), head, cheeks, body:'munchkin', legScale:55, bodyScale:70, accessory:'bandana' },
      { ...presetCat('maine'), head, cheeks, legScale:155, bodyScale:145, accessory:'bowtie' },
    );
  }
  return cases;
}

test('all 12 cats and custom head widths rub the cheek against a raised paw, clear the ear and release', () => {
  for (const cat of washCases()) {
    const id = [cat.preset,cat.head,cat.cheeks].join('/');
    const model = buildCat(cat);
    const clip = buildCatAnimations(model,'groom').groom;
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    cycle(model,id,true,k=>mixer.setTime(k*clip.duration));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    disposeCat(model);
  }
});

test('cat ear roots stay sealed when flicking, folding and scowling during every clip', () => {
  const bases = {
    ragdoll:'Ear base', siamese:'Big ear base', maine:'Tufted base', british:'Round ear', scottish:'Ear fold',
  };
  for (const [id, name] of Object.entries(bases)) {
    const model = buildCat(presetCat(id));
    const mixer = new AnimationMixer(model);
    const overlay = createExpressionOverlay(model);
    const head = model.getObjectByName('Head');
    model.updateMatrixWorld(true);
    const skull = new Box3().setFromBufferAttribute(head.geometry.attributes.position);
    // The two meshes move together. Check their shared edge in ear space,
    // then follow the actual tapered vertices, not a bounding box.
    const roots = ['L','R'].map(side => {
      const root = model.getObjectByName('Ear root '+side);
      const upper = model.getObjectByName(name+' '+side);
      assert.equal(root.parent, upper.parent);
      const corners = (mesh, bottom) => {
        const p = mesh.geometry.attributes.position;
        const points = [];
        for (let i = 0; i < p.count; i++) {
          if ((p.getY(i) < 0) !== bottom) continue;
          const point = new Vector3().fromBufferAttribute(p,i);
          if (!points.some(v => v.equals(point))) points.push(point);
        }
        assert.equal(points.length,4);
        return points;
      };
      const rim = corners(root,false);
      const seam = corners(upper,true).map(p => p.applyMatrix4(upper.matrix));
      for (const v of rim) {
        const point = v.clone().applyMatrix4(root.matrix);
        assert.ok(seam.some(p => p.distanceTo(point) < 1e-6), id+' open seam');
      }
      return { root, rim, bottom:corners(root,true) };
    });
    const transform = new Matrix4(), inverse = new Matrix4(), point = new Vector3();
    for (const clip of Object.values(buildCatAnimations(model))) {
      const action = mixer.clipAction(clip).play();
      for (const expression of ['normal','angry']) {
        overlay.setMode(expression);
        for (let i = 0; i < 48; ++i) {
          mixer.setTime(i*clip.duration/48);
          model.updateMatrixWorld(true);
          inverse.copy(head.matrixWorld).invert();
          overlay.withPose(() => {
            for (const { root, rim, bottom } of roots) {
              const at = [id, root.name, clip.name, expression, i].join('/');
              transform.multiplyMatrices(inverse, root.matrixWorld);
              for (const v of bottom) {
                assert.ok(skull.containsPoint(point.copy(v).applyMatrix4(transform)), at+' exposed underside');
              }
              for (const v of rim) {
                point.copy(v).applyMatrix4(transform);
                assert.ok(point.y >= skull.max.y || skull.containsPoint(point), at+' pokes through face');
              }
            }
          });
        }
      }
      action.stop();
    }
    mixer.uncacheRoot(model);
    overlay.dispose();
    disposeCat(model);
  }
});

test('folded ears turn forward over the brow and clear even the tallest eye expressions', () => {
  const model = buildCat(presetCat('scottish'));
  const mixer = new AnimationMixer(model);
  const head = model.getObjectByName('Head');
  const ears = [];
  model.updateMatrixWorld(true);
  const skull = volume(head, model.scale.y);
  for (const side of ['L', 'R']) {
    const ear = model.getObjectByName('Ear' + side);
    ear.traverse(node => { if (node.isMesh) ears.push(node); });
    const root = volume(ear.getObjectByName('Ear fold ' + side), model.scale.y);
    const flap = ear.getObjectByName('Folded tip ' + side);
    const vertices = flap.geometry.attributes.position;
    const tip = new Box3();
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getZ(i) > 0) {
        tip.expandByPoint(new Vector3().fromBufferAttribute(vertices, i)
          .applyMatrix4(flap.matrixWorld).divideScalar(model.scale.y));
      }
    }
    assert(gap(skull, root) < 0, 'root anchored inside crown');
    assert(tip.max.y < root.center.y, 'tip turns down');
    assert(tip.max.z > skull.center.z + skull.edges[2].z, 'tip visible in front');
  }
  for (const clip of Object.values(buildCatAnimations(model))) {
    const action = mixer.clipAction(clip).play();
    for (let i = 0; i < 60; i++) {
      mixer.setTime(clip.duration * i / 60);
      model.updateMatrixWorld(true);
      // Reserve the 1.5-row eye area from the face outwards in head space.
      const { center, edges, normals } = volume(head, model.scale.y);
      edges[1].setLength(.75);
      center.add(edges[1]).add(edges[2]);
      edges[2].setLength(.5);
      center.add(edges[2]);
      for (const part of ears) {
        assert(gap({ center, edges, normals }, volume(part, model.scale.y)) > 0,
          clip.name + ' ' + part.name + ' obscures eyes at sample ' + i);
      }
    }
    action.stop();
  }
  mixer.uncacheRoot(model);
  disposeCat(model);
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
    for (const state of ['idle','listen','knead','sit','groom','stretch','shake','bat','yawn','loaf','sleep']) {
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
          : ['bat','shake','groom'].includes(state) ? y[1] : Math.max(y[0],y[1]);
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
      for (const state of ['sit','groom','listen','yawn','shake','bat','stretch']) {
        const clip = buildCatAnimations(model,state)[state];
        mixer.clipAction(clip).play();
        for (let i=0;i<36;i++) {
          mixer.setTime(clip.duration*i/36);
          model.updateMatrixWorld(true);
          const at = [state,legScale,bodyScale,i].join('/');
          assert(bottom('Muzzle') > .15,at+' nose on ground');
          for (const side of ['bat','shake','groom'].includes(state) ? ['R'] : ['L','R']) {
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

test('jump hugs compress, push off both hind paws, reach forward and cushion the landing', () => {
  for (const id of Object.keys(dogs)) {
    const model = buildDog(presetDog(id));
    const clip = buildDogAnimations(model,'hug').hug;
    const mixer = new AnimationMixer(model);
    const rig = createDogPhysicsRig(model);
    const unit = model.scale.y;
    const { legHeight, backLegZ } = model.userData.rigMeta;
    const part = name => model.getObjectByName(name);
    const position = name => part(name).getWorldPosition(new Vector3()).divideScalar(unit);
    const bottom = name => {
      const b = volume(part(name),unit);
      return b.center.y - b.edges.reduce((n,e)=>n+Math.abs(e.y),0);
    };
    function check(mode, advance) {
      for (let i=1;i<=100;i++) {
        advance(i);
        model.updateMatrixWorld(true);
        const at = [id,mode,i].join('/');
        for (const side of ['L','R']) {
          const heel = bottom('Back leg '+side);
          const front = bottom('Front leg '+side);
          if (i===16 || i===70) assert(position('LegB'+side).y<legHeight-.2,at+' stiff landing');
          if ((i>=24 && i<=32) || (i>=62 && i<=88)) {
            assert(Math.abs(heel)<.01,at+' missing hind support');
            assert(Math.abs(position('Back leg '+side).z-backLegZ)<.01,at+' sliding foot');
          }
          if (i===30 || i===63) assert(front>1,at+' no front lift');
          if (i>=40 && i<=54) {
            assert(heel>1.4 && front>heel+1,at+' no airborne reach');
            const paw = part('LegF'+side).localToWorld(new Vector3(0,-legHeight,0)).divideScalar(unit);
            const reach = paw.sub(position('LegF'+side));
            assert(reach.z>.85*legHeight && Math.sign(reach.x)===(side==='L'?1:-1),at+' paws not open');
          }
          if (i===100) assert(Math.abs(heel)<.01 && Math.abs(front)<.01,at+' did not settle');
        }
      }
    }
    mixer.clipAction(clip).play();
    check('baked',i=>mixer.setTime(i*clip.duration/100));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    rig.setState('hug');
    check('live',()=>rig.update(clip.duration/100));
    disposeDog(model);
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
    for (const state of ['shakeoff','beg','hug','happy','dig']) {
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
  for (const cat of washCases()) {
    const id = [cat.preset,cat.head,cat.cheeks].join('/');
    const model = buildCat(cat);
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

test('the Ragdoll plume rests beside the seated cat without lifting the planted paw', () => {
  const model = buildCat(presetCat('ragdoll'));
  const unit = model.scale.y;
  const mixer = new AnimationMixer(model);
  const box = name => new Box3().setFromObject(model.getObjectByName(name),true);
  for (const state of ['sit','shake','bat']) {
    const action = mixer.clipAction(buildCatAnimations(model,state)[state]).play();
    for (let i=0;i<48;i++) {
      mixer.setTime(action.getClip().duration*i/48);
      model.updateMatrixWorld(true);
      const tail = box('Plume top');
      assert.ok(tail.max.x > box('Haunch L').max.x, state+' hidden plume');
      assert.ok(tail.min.y/unit>=-.002 && tail.min.y/unit<.12, state+' floating tail');
      assert.ok(Math.abs(box('Front leg R').min.y/unit)<.05, state+' raised support');
    }
    action.stop();
  }
  mixer.uncacheRoot(model);
  disposeCat(model);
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

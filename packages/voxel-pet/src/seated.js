import * as THREE from 'three';
import { createFloorProbe } from './pose_fit.js';
import { createScratch } from './scratch.js';

const horizontal = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);
const down = new THREE.Vector3(0,-1,0);
const { smoothstep, clamp, lerp } = THREE.MathUtils;

// Fold a supporting hock back under the hip, leaving room for the front
// paw. World here means the dog's own floor, not the camera or scene.
export function createSeatedPose(model) {
  const { legHeight, frontLegZ, backLegZ } = model.userData.rigMeta;
  const span = frontLegZ-backLegZ;
  const find = name => model.getObjectByName(name);
  const body = find('BodyRig');
  const scratch = createScratch(model);
  const folded = new Set();
  const legs = ['L','R'].map((suffix,i) => {
    const hock = find('HockB'+suffix);
    const thigh = find('ThighB'+suffix);
    hock.traverse(n => folded.add(n));
    thigh.traverse(n => folded.add(n));
    const halfDepth = Math.max(...hock.children.map(o => o.geometry.parameters.depth*o.scale.z/2));
    const front = find('Front leg '+suffix);
    return { hock,thigh,halfDepth,front,side:i ? -1 : 1 };
  });
  const floor = createFloorProbe(model,folded);
  const heel = new THREE.Vector3(), delta = new THREE.Vector3();
  const q = new THREE.Quaternion(), target = new THREE.Quaternion();
  const local = new THREE.Matrix4(), worldToModel = new THREE.Matrix4();

  return function seat(weight, scratchWeight, phase, shake = 0, hand = 1) {
    // Scratch resets the left hock before lifting it towards the ear.
    scratch(scratchWeight,phase);
    for (const joint of [legs[1].hock,legs[1].thigh]) {
      joint.scale.setScalar(1);
      joint.position.set(0,0,0);
      joint.quaternion.identity();
    }
    for (const {front} of legs) front.parent.scale.y = 1;
    const w = smoothstep(weight,.20,.973);
    if (w === 0) return;

    const ground = -floor();
    worldToModel.copy(model.matrixWorld).invert();
    const rearward = Math.min(1.12,.65+span*.083);
    for (const { hock,thigh,halfDepth,front,side } of legs) {
      // Press only the load-bearing front paws onto the floor, never a
      // raised handshake paw. Read the real rotated corners of the box.
      const m = local.multiplyMatrices(worldToModel,front.matrixWorld).elements;
      const { width,height,depth } = front.geometry.parameters;
      const y = m[13] - (width*Math.abs(m[1])+height*Math.abs(m[5])+depth*Math.abs(m[9]))*.5;
      const support = side === hand ? 1-smoothstep(shake,0,.24) : 1;
      const gap = Math.max(0,y-ground)*smoothstep(w,.65,1)*support;
      front.parent.scale.y += gap/(legHeight*Math.max(.5,Math.abs(m[5]/front.scale.y)));

      const fold = side > 0 ? w*(1-smoothstep(scratchWeight,0,.46)) : w;
      if (fold === 0) continue;
      const hip = hock.parent;
      heel.copy(hip.position).applyQuaternion(body.quaternion).add(body.position);
      const room = m[14]-heel.z+rearward-1.48;
      const length = clamp(.57*legHeight+.74,1.18,Math.max(1.18,Math.min(legHeight,room)));
      q.multiplyQuaternions(body.quaternion,hip.quaternion).invert();
      target.multiplyQuaternions(q,horizontal);
      heel.set(side*.12, ground+halfDepth-heel.y, -rearward).applyQuaternion(q);
      hock.position.lerp(heel,fold);
      hock.quaternion.slerp(target,fold);
      hock.scale.y = lerp(hock.scale.y,length/legHeight,fold);

      // Bridge the hip to the folded shin, including during a cross-fade.
      delta.subVectors(hock.position,thigh.position);
      const bridge = delta.length();
      if (bridge > .01) {
        thigh.quaternion.slerp(target.setFromUnitVectors(down,delta.normalize()),smoothstep(bridge,0,.53));
        // Finish inside the shin. Extending to its centre can put the
        // lower corner of a slanted thigh through the contact plane.
        thigh.scale.y = lerp(Math.max(1,(bridge+.16)/.91),Math.max(.67,(bridge-.37)/.91),fold);
      }
    }
  };
}


// Use the identical contact solver for the exported rigid-node tracks.
export function bakeSeatedPose(model,clip,steps,mode) {
  const copy = model.clone();
  const mixer = new THREE.AnimationMixer(copy);
  mixer.clipAction(clip).play();
  const solve = createSeatedPose(copy);
  const head = copy.getObjectByName('HeadRig');
  const positions = ['position','quaternion','scale'];
  const times = [];
  const channels = {
    HockBL:positions, ThighBL:positions, HockBR:positions, ThighBR:positions,
    LegFL:['scale'], LegFR:['scale'],
  };
  if (mode === 'scratch') channels.HeadRig = ['position'];
  const tracks = Object.entries(channels).flatMap(([name,props]) => props.map(key => ({
    key, node:copy.getObjectByName(name), values:[],
  })));
  for (let i=0;i<=steps;i++) {
    const phase = i/steps;
    times.push(clip.duration*phase);
    mixer.setTime(i === steps ? 0 : times[i]);
    head.position.fromArray(head.userData.restPos);
    solve(1,mode === 'scratch' ? 1 : 0,phase,mode === 'shake' ? 1 : 0);
    for (const track of tracks) {
      const value = track.node[track.key];
      if (track.key === 'quaternion' && track.previous?.dot(value)<0) {
        value.set(-value.x,-value.y,-value.z,-value.w);
      }
      if (track.key === 'quaternion') track.previous = value.clone();
      track.values.push(...value.toArray());
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(copy);
  for (const {node,key,values} of tracks) {
    const Track = key === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    clip.tracks.push(new Track(`${node.name}.${key}`,times,values));
  }
}

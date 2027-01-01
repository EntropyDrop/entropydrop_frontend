import * as THREE from 'three';
import { bodyBox, contactOffset } from './box-contact.js';

const down = new THREE.Vector3(0,-1,0);
const clamp = THREE.MathUtils.clamp;
const v = () => new THREE.Vector3();

export function createScratch(model) {
  const { legHeight, frontLegZ, backLegZ } = model.userData.rigMeta;
  const head = model.getObjectByName('HeadRig');
  const skull = bodyBox(model.getObjectByName('Head'));
  const hip = model.getObjectByName('LegBL');
  const shank = model.getObjectByName('HockBL');
  const thigh = model.getObjectByName('ThighBL');
  const paw = model.getObjectByName('Back leg L');
  const width = paw.geometry.parameters.width*paw.scale.x;
  const ear = [];
  model.getObjectByName('EarL').traverse(mesh => { if (mesh.isMesh) ear.push(bodyBox(mesh)); });
  const target = ear.find(part => part.mesh.userData.scratchTarget) ?? ear[0];
  const drop = ear[0].mesh.name.startsWith('Ear flap');
  const span = frontLegZ-backLegZ;
  const point = v(), delta = v(), knee = v(), axis = v(), reach = v();
  const foot = [v(),v(),v()];
  const inverse = new THREE.Quaternion(), direction = new THREE.Quaternion();
  const neutral = new THREE.Quaternion(), across = v().set(1,0,0);

  return function reachEar(weight,phase) {
    const t = clamp((weight - .01)/.96,0,1);
    const w = t*.7 + .3*THREE.MathUtils.smoothstep(t,0,1);
    shank.scale.setScalar(1);
    shank.position.set(0,0,0);
    shank.quaternion.identity();
    thigh.scale.setScalar(1);
    thigh.quaternion.identity();
    thigh.position.set(0,0,0);
    if (w <= 0) return;
    const pulse = phase*Math.PI*12;
    const beat = Math.cos(pulse);
    const stroke = Math.sin(pulse);
    // Turn the ear towards the knee while the forepaws brace the chest.
    const tuck = clamp(.23*span + .26*(4-legHeight),.48,2.45);
    head.position.x -= .42*w;
    head.position.y += (legHeight < 3.3 ? .14 : -.08)*w;
    head.position.z -= tuck*w;
    skull.update();
    for (const part of ear) part.update();
    point.copy(target.center)
      .addScaledVector(target.axes[0],.81)
      .addScaledVector(target.axes[1],(drop ? .15 : -.42)+stroke*(drop ? .31 : .33))
      .addScaledVector(target.axes[2],-.55);
    // The last cell of the lower leg is the scratching surface. Its distal
    // half never scales independently of the rest of the leg.
    const length = clamp(point.distanceTo(hip.position)*.52,legHeight*.62,legHeight*1.48);
    const scale = length/legHeight;
    const pitch = clamp(Math.atan2(point.y-hip.position.y,point.z-hip.position.z)+.46,.02,1.14);
    reach.set(0,Math.sin(pitch),Math.cos(pitch));
    foot[0].set(width*.5,0,0);
    foot[1].copy(reach).multiplyScalar(.5*scale);
    foot[2].set(0,reach.z,-reach.y);
    point.x = 0;
    let edge = -Infinity;
    for (const part of ear) edge = Math.max(edge,contactOffset(part,foot,point,axis,delta,'x'));
    const limit = contactOffset(skull,foot,point,axis,delta,'x');
    const lift = (.395 + .065*Math.cos(phase*Math.PI*2))*(1-beat);
    point.x = Math.max(edge-.095,limit+.055) + lift;
    knee.copy(point).addScaledVector(reach,-length+.5*scale);
    inverse.copy(hip.quaternion).invert();
    knee.sub(hip.position).applyQuaternion(inverse);
    shank.position.copy(knee).multiplyScalar(w);
    // Guide the back paw out around the flank, unfolding it *forwards*
    // through a neutral hanging pose. Slerping directly from a sleeping leg
    // to the ear can change arcs mid-stride as the hip passes 180 degrees.
    const arc = w*(1-w)*4;
    shank.position.addScaledVector(axis.copy(across).applyQuaternion(inverse),arc*1.26);
    shank.scale.y = THREE.MathUtils.lerp(1,scale,w)*(1-.2*arc);
    direction.setFromAxisAngle(across,-(Math.PI*.5+pitch)*w);
    shank.quaternion.copy(hip.quaternion).slerp(neutral,w).multiply(direction).premultiply(inverse);
    // Join the hip and moving hock even on the first and last blended frame.
    // Start inside the upper haunch instead of stretching from under the belly.
    thigh.position.set(.49, Math.min(1.09,.34*legHeight), .36).multiplyScalar(w);
    const bridge = delta.subVectors(shank.position,thigh.position).length();
    if (bridge > 1e-5) {
      thigh.quaternion.setFromUnitVectors(down,axis.copy(delta).normalize());
      thigh.scale.y = Math.max(1,(bridge+.16)/.91);
    }
  };
}

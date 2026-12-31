import * as THREE from 'three';
import { earSwing, setJointEuler } from './pose_fit.js';

const { clamp, smoothstep, lerp } = THREE.MathUtils;

// One jump, with the same timing and paw placement in the studio and glTF.
export function jumpHugDuration(meta) {
  return 1.8 / Math.sqrt(meta.character?.tempo ?? 1);
}

export function jumpHugPose(meta, u) {
  const { legHeight, backLegZ, ears, tail, character } = meta;
  const ramp = (a,b) => smoothstep(u,a,b);
  const load = ramp(.02,.16) - ramp(.17,.32);
  const land = ramp(.62,.70) - ramp(.72,.93);
  const stand = ramp(.13,.34) - ramp(.61,.86);
  const flight = clamp((u-.32)/.30,0,1);
  const arc = 4*flight*(1-flight);
  const tuck = arc*arc;
  const lift = (1.85 + Math.min(1.25,legHeight*.23))*arc;

  // Turn around the line between both hind paws. A low belly limits the
  // angle until takeoff. Keep the hocks vertical while bearing weight.
  const angle = Math.min(1,.32*legHeight);
  const pitch = angle*stand + (1.06-angle)*tuck;
  // The upper thigh ends .91 voxels below the hip even on short legs.
  const compress = Math.min(.95,legHeight*.24,legHeight-.93)*(load + .82*land);
  const hip = Math.max(legHeight-compress,1.5*Math.sin(pitch)+.38*legHeight*Math.cos(pitch)+.04-lift);
  const reach = ramp(.16,.39) - ramp(.56,.83);
  const close = ramp(.38,.52) - ramp(.56,.72);
  const spread = .43*reach - .30*close;
  const front = { rx: pitch - 1.65*reach, sy: 1 - compress/legHeight };
  const hind = { rx: pitch + (.36-.58*flight)*tuck };
  const hock = { sy: hip/legHeight };
  const floppy = ears === 'floppy' || ears === 'long-floppy';
  const flick = .19*reach + .22*land - .16*load;
  const tailLift = tail === 'whip' || tail === 'bushy' ? .82 : tail === 'otter' ? .38 : 0;
  return {
    BodyRig: {
      rx:-pitch, dy:hip-legHeight - backLegZ*Math.sin(pitch) + lift,
      dz:backLegZ*(1-Math.cos(pitch)) + .4*tuck,
    },
    HeadRig: { rx:pitch - .22*reach + .11*land - .08*load, rz:(character?.attention ?? .07)*reach },
    LegFL: { ...front, rz:spread }, LegFR: { ...front, rz:-spread },
    LegBL:hind, LegBR:hind, HockBL:hock, HockBR:hock,
    EarL: earSwing(floppy,1,-.21*reach,floppy ? flick : -.7*flick),
    EarR: earSwing(floppy,-1,-.21*reach,floppy ? -flick : .7*flick),
    TailRig: {
      rx:pitch + tailLift*(ramp(0,.24)-ramp(.76,1)),
      ry:Math.sin(u*Math.PI*12)*(.19+.23*reach)*(character?.wag ?? 1),
    },
  };
}

export function createJumpHug(model) {
  const meta = model.userData.rigMeta;
  const joints = Object.keys(jumpHugPose(meta,0)).map(name=>model.getObjectByName(name));
  const p = new THREE.Vector3(), r = new THREE.Euler(), q = new THREE.Quaternion();
  return (u,weight) => {
    const pose = jumpHugPose(meta,u);
    for (const joint of joints) {
      const { dy=0,dz=0,rx=0,ry=0,rz=0,sy=1 } = pose[joint.name];
      p.fromArray(joint.userData.restPos);
      p.y += dy;
      p.z += dz;
      joint.position.lerp(p,weight);
      q.setFromEuler(setJointEuler(r, joint, rx, ry, rz));
      joint.quaternion.slerp(q,weight);
      joint.scale.y = lerp(joint.scale.y,sy,weight);
    }
  };
}

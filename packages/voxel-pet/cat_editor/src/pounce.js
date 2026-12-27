import * as THREE from 'three';
import { envelope, makeClip, pulse, smoothstep01 } from './keyframes.js';

const { clamp, lerp } = THREE.MathUtils;
const V = THREE.Vector3;
const Q = THREE.Quaternion;
const lateral = new V(1,0,0);
const pitch = a => new Q().setFromAxisAngle(lateral,a);
const step = (u,a,b) => smoothstep01((u-a)/(b-a));

// Offsets and velocities are expressed per cycle. Match speed across the
// launch and landing keys instead of easing to a dead stop in mid-air.
function curve(points) {
  return u => {
    for (let i=1; i<points.length; i++) {
      const [end,y1,v1=0] = points[i];
      if (u > end) continue;
      const [start,y0,v0=0] = points[i-1];
      const t = (u-start)/(end-start);
      return lerp(y0,y1,smoothstep01(t)) + (end-start)*t*(1-t)*(v0*(1-t)-v1*t);
    }
    return points.at(-1)[1];
  };
}

// Two fixed lengths, opposite flexion for elbow and knee. Both bones
// share the lateral lean. The paw is kept level in floor coordinates.
// Near full extension the shoulder blade yields instead of scaling a bone.
function limb(start, end, a, b, front, inverse, toe, width) {
  const delta = end.clone().sub(start);
  const lean = Math.asin(clamp(delta.x / (a+b),-.66,.66));
  const direction = Math.atan2(-delta.z, Math.max(.22,-delta.y));
  const d = Math.hypot(delta.z, delta.y)/Math.cos(lean);
  const length = a+b, margin = Math.min(.4,length*.17);
  // Ease out of flexion. Clamping a straight knee would snap it into lock.
  const span = d > length-margin
    ? length - margin*Math.exp((length-margin-d)/margin)
    : Math.max(d, Math.abs(a-b)+.02, length*.39);
  const bend = front ? 1 : -1;
  const angle = (l,r) => Math.acos(clamp((l*l + span*span - r*r)/(2*l*span),-1,1));
  const aim = x => new Q().setFromEuler(new THREE.Euler(x,0,lean,'XYZ'));
  const top = aim(direction+bend*angle(a,b));
  // A low wrist cannot fold its whole sleeve below the toes, even on
  // the shortest legs. Stop at the last angle clear of the ground.
  const edge = (width - (front ? .14 : 0))*.5;
  const vertical = end.y - Math.abs(Math.sin(lean))*edge - (front ? .145 : .01);
  const clearance = vertical / (front ? .89 : .99);
  // Follow the sine until just before the tangent becomes vertical.
  const maxTurn = clearance < .91 ? Math.asin(Math.max(0,clearance))
    : Math.asin(.91) + (clearance-.91)*2.4;
  const bottom = aim(clamp(direction-bend*angle(b,a),-maxTurn,maxTurn));
  const origin = end.clone().add(new V(0,a,0).applyQuaternion(top)).add(new V(0,b,0).applyQuaternion(bottom));
  const shift = origin.sub(start).applyQuaternion(inverse);
  return {
    shift, root:inverse.clone().multiply(top),
    middle:top.clone().invert().multiply(bottom), foot:bottom.invert().multiply(toe),
  };
}

export function pounce(model, { tempo, tailScale, tailLowRx, tipFlatRx }) {
  const { key, keyPose, finish } = makeClip(model,'Stalk',3.42/Math.sqrt(tempo),180);
  const { legHeight:h, frontLegZ:fz, backLegZ:bz, upper, forearm, inset, hip,
    thigh, shin, heel, wristHeight, pawWidth, ears } = model.userData.rigMeta;
  // Ratios are based on the actual rig. Short legs leave less clearance
  // beneath the chin and less room for a hock to fold toward the floor.
  const power = smoothstep01((h-1)/3);
  const short = smoothstep01((3.35-h)/2.25);
  const tiny = smoothstep01((2.15-h)/1.1);
  const lowChin = smoothstep01((3.42-model.getObjectByName('HeadRig').position.y)/.86);
  const tucked = smoothstep01((4.45-h)/.92);
  const tuck = smoothstep01((h-2)/.80) * tucked;
  // Leave space for the actual underside of the chest, including a
  // thick bib. The forepaws, not the fur, catch the weight of the body.
  const chest = model.getObjectByName('ChestRig');
  const bib = Math.min(...chest.children.filter(p => p.isMesh)
    .map(p => p.position.y - p.scale.y*p.geometry.parameters.height/2)) + h;
  const pendant = model.getObjectByName('Bandana tip') || model.getObjectByName('Bow left') || model.getObjectByName('Bell');
  const halfDepth = pendant && pendant.geometry.parameters.depth * pendant.scale.z / 2;
  const halfHeight = pendant && pendant.geometry.parameters.height * pendant.scale.y / 2;
  const foreDrop = Math.min(h*.49, 2.78, h-.78, Math.max(.045,(bib-.15)*.69));
  const rearDrop = Math.min(h*.25,1.48, h-.94);
  const span = fz-bz;
  const travel = 2.07+1.82*power;
  const stretch = smoothstep01((h-3.15)/2.04);
  const startZ = -.39*travel;
  const finishZ = startZ+travel;
  const ear = ears === 'folded' ? .14 : .29;
  const lock = u => envelope(u,.022,.17,.56,.65);
  const charge = u => envelope(u,.489,.567,.571,.633);
  const snap = u => pulse(u,.667,.073);
  const spread = u => envelope(u,.571,.643,.694,.74);
  const catchIt = u => envelope(u,.701,.772,.82,.975);
  const prep = u => envelope(u,.155,.226,.432,.504);
  const wobble = u => {
    const t = (u-.155)/.349;
    return prep(u)*Math.sin(2*Math.PI*(2.08*t+.65*t*t));
  };
  // Last hind toe leaves the floor at 63.1%, first forepaw returns at
  // 72.7%. Match a ballistic arc at both ends and maintain forward speed.
  const liftOff = .631, contact = .727, flight = contact-liftOff;
  const speed = (travel-.94)/flight;
  const stride = curve([
    [0,startZ],[.18,startZ-.60],[.51,startZ-.60],[.567,startZ-.79],
    [liftOff,startZ+.29,speed],[contact,finishZ-.65,speed],
    [.775,finishZ],[.806,finishZ],[.985,startZ],[1,startZ],
  ]);
  const jump = 1.29+.15*power;
  const height = fore => {
    const drop = fore ? foreDrop : rearDrop;
    const slope = (fore ? 1 : -1)*(.24+.31*power);
    const rise = .77*tiny;
    return curve([
      [0,0],[.18,-drop],[.51,-drop],
      [.566,-drop*(fore ? 1.05 : 1.54)],
      [liftOff,rise+slope,(4*jump-2*slope)/flight],
      [contact,rise-slope,(-4*jump-2*slope)/flight],
      [fore ? .761 : .779,-drop*(fore ? .98 : 1.25)],
      [.811,-drop*.74],[.979,0],[1,0],
    ]);
  };

  const shoulderHeight = height(true), hipHeight = height(false);
  const foreLift = curve([
    [0,0], [.593,0],
    [.662,jump+.80+1.58*power-.47*lowChin-.78*tuck],
    [.69,jump+.50+1.35*power-.39*lowChin-.68*tuck,-53],
    [contact,0], [1,0],
  ]);
  const hindLift = curve([
    [0,0], [liftOff,0], [.643,.50+.19*power,40],
    [.681,jump+.49+1.08*power-.23*tiny], [.754,0], [1,0],
  ]);

  const legs = [];
  for (const side of ['L','R']) {
    for (const front of [true,false]) {
      const name = (front ? 'LegF' : 'LegB') + side;
      const sign = side === 'L' ? 1 : -1;
      legs.push({
        name, sign, front, mount:model.getObjectByName(name).position,
        socket:(front ? 'Shoulder' : 'Hip') + side,
        joint:(front ? 'Elbow' : 'Knee') + side,
        ankle:(front ? 'Wrist' : 'Hock') + side,
        stepAt:(front ? .895 : .865) + sign*.039,
      });
    }
  }

  function pose(u) {
    const front = shoulderHeight(u), rear = hipHeight(u);
    const rx = Math.asin((rear-front)/span);
    const dy = front+fz*Math.sin(rx);
    const dz = stride(u);
    const weight = wobble(u);
    const hipShift = weight*(.38+.22*power);
    const rotation = pitch(rx), inverse = rotation.clone().invert();
    const position = new V(0,h+dy,dz);
    const collar = {};
    if (pendant) {
      // Raise only the low corner's actual floor deficit. The band stays
      // on the chest instead of sliding into the chin in a deep crouch.
      const sin = Math.sin(rx), cos = Math.cos(rx);
      const edge = pendant.position.z + Math.sign(sin)*halfDepth;
      const minY = (.06 - position.y + edge*sin)/cos - (pendant.position.y-halfHeight);
      collar.dy = Math.max(0, minY);
    }
    const pose = {
      BodyRig:{dy,dz,rx},
      Neckwear:collar,
      LoinRig:{dx:.20*hipShift, ry:.80*hipShift/bz, rz:-.055*weight},
      ChestRig:{dy:-.11*charge(u),rx:.035*catchIt(u)*(1-.85*tiny)},
      HeadRig:{
        dy:-(.12+.65*power)*lock(u)-.17*catchIt(u)+(.12+.31*tucked)*spread(u)
          + short*(.42+.27*spread(u)) + lowChin*(.63+.19*spread(u)),
        dz:.32*lock(u)+.39*spread(u)+.38*short+.43*lowChin,
        rx:-rx+.065*lock(u)+.11*catchIt(u)-.082*spread(u),
      },
    };

    for (const side of ['L','R']) {
      const sign = side === 'L' ? 1 : -1;
      pose['Ear'+side] = { rz:-sign*(ear*charge(u)+.12*spread(u)), rx:.17*lock(u)-.22*snap(u) };
    }

    // Brace the forefeet and alternate the weight on the hind paws. On
    // recovery, return each paw to its start point only while it is lifted.
    for (const leg of legs) {
      const { name, sign, front, mount, stepAt } = leg;
      const place = front ? new V()
        : new V(hipShift*(1-.58*tiny), -.045*weight*sign, -.11*weight*sign);
      const socket = mount.clone().add(place);
      socket.y += front ? inset : hip;
      socket.applyQuaternion(rotation).add(position);
      const stepBack = step(u,stepAt-.05,stepAt+.05);
      const stepUp = pulse(u,stepAt,.052);
      const release = u + (front ? .0028*sign*pulse(u,.63,.065) : 0);
      const reach = front ? step(release,.593,.682) : step(u,.658,.751);
      const extension = front ? envelope(release,.594,.675,.683,.731) : envelope(u,.629,.672,.68,.736);
      const pawZ = mount.z + startZ + (travel + (front ? .16+1.08*power : -.10*power))*reach*(1-stepBack)
        + (front ? .91+.78*power+.40*stretch+.13*tiny : -.42-1.53*power)*extension;
      const lift = front ? foreLift(release) : hindLift(u);
      const tread = front ? 0 : Math.max(0,weight*sign)**2 * (.072+.15*power-.025*tiny);
      const angle = front ? (-.65-.41*power)*envelope(release,.595,.652,.681,.724)
        : .54*power*pulse(u,.684,.05);
      const floor = (front ? wristHeight : heel)*Math.cos(angle) + Math.abs(Math.sin(angle))*(front ? 1.11 : .98);
      const toe = new V(mount.x + sign*(front ? .22 : .14)*snap(u),
        floor + lift + tread + (.22+.37*power-.075*tiny)*stepUp, pawZ);
      const solution = limb(socket, toe, front ? upper : thigh, front ? forearm : shin,
        front, inverse, pitch(angle), pawWidth);
      const delta = place.add(solution.shift);
      pose[name] = { dx:delta.x, dy:delta.y, dz:delta.z };
      pose[leg.socket] = { q:solution.root };
      pose[leg.joint] = { q:solution.middle };
      pose[leg.ankle] = { q:solution.foot };
    }
    return pose;
  }

  keyPose(pose);
  key('Eyelids', u => ({ sy:1 + 7400*pulse(u,.765,.031) }));
  key('TailRig', u => ({
    dx: (.41+.27*power)*wobble(u),
    rx: tailLowRx*(envelope(u,0,.18,.756,.967)-.14*spread(u)-.25*catchIt(u)),
    ry: -.16*tailScale*wobble(u), rz:-.09*wobble(u),
  }), 96);
  key('TailTipRig', u => ({
    rx:tipFlatRx*(.63*envelope(u,0,.18,.709,.93)),
    rz:tailScale*(.26*prep(u)*Math.sin(2*Math.PI*11*u)+.11*catchIt(u)),
  }), 96);
  return finish();
}

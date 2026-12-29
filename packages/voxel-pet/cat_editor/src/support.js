import * as THREE from 'three';
import { bodyBox, contactOffset } from '../../src/box-contact.js';

// First contact from above, in torso space. This also works for sloped
// forearms, wide cheeks, and a short-legged cat resting further back.
function createPillow(model, includeUpper = false) {
  const boxes = names => names.map(name => model.getObjectByName(name)).filter(Boolean).map(bodyBox);
  const face = boxes(['Head', 'Muzzle', 'Cheek L', 'Cheek R']);
  const pads = boxes(['Front leg L', 'Front leg R', 'Forearm L', 'Forearm R']);
  if (includeUpper) pads.push(...boxes(['Upper arm L','Upper arm R']));
  const axis = new THREE.Vector3(), delta = new THREE.Vector3();
  return () => {
    for (const pad of pads) pad.update();
    let y = -Infinity;
    for (const part of face) {
      part.update();
      for (const pad of pads) {
        y = Math.max(y, contactOffset(pad, part.axes, part.center, axis, delta, 'y'));
      }
    }
    return Number.isFinite(y) ? Math.max(-.32, y - .025) : 0;
  };
}

export function kneadLift(u) {
  const phase = u % 1;
  return phase >= .44 ? 0 : Math.sin(phase * Math.PI / .44) ** 2;
}

// When the cat tips onto its side the ear folds and the neck tucks in.
// Place the head just above the plane supported by the flank and legs,
// so a long ear cannot lift the entire back off the floor.
function rollSupport(model, mixer, clip, steps, floorProbe) {
  const head = model.getObjectByName('HeadRig');
  const body = model.getObjectByName('BodyRig');
  const lowest = floorProbe(model,head);
  const support = ['ChestRig','LoinRig','LegFL','LegFR','LegBL','LegBR']
    .map(name => floorProbe(model, model.getObjectByName(name)));
  const action = mixer.clipAction(clip).play();
  const up = new THREE.Vector3(), inverse = new THREE.Quaternion();
  const times = [], positions = [];
  for (let i = 0; i <= steps; ++i) {
    times.push(clip.duration*i/steps);
    mixer.setTime(times[i]);
    model.updateWorldMatrix(true,true);
    const level = Math.min(...support.map(probe => probe(false)));
    up.set(0,1,0).applyQuaternion(inverse.copy(body.quaternion).invert());
    up.multiplyScalar(Math.max(0,level+.025-lowest(false))).add(head.position).toArray(positions,i*3);
  }
  action.stop();
  mixer.uncacheClip(clip);
  const track = new THREE.VectorKeyframeTrack('HeadRig.position',times,positions);
  clip.tracks[clip.tracks.findIndex(t => t.name === track.name)] = track;
}

// A single floor bound can't tell whether the other three feet also bear
// weight. Balance the individual limbs on the clone before baking root height.
// The result uses ordinary glTF TRS tracks, with no solver in the render loop.
export function bakeSupport(model, mixer, clip, steps, floorProbe) {
  if (clip.name === 'Roll') return rollSupport(model,mixer,clip,steps,floorProbe);
  // A round belly may already rest lower than the haunches, so seat
  // the three supporting feet there when the cat offers or licks a paw.
  const washing = clip.name === 'Groom';
  const belly = washing || clip.name === 'Shake' ? floorProbe(model,model.getObjectByName('LoinRig')) : null;
  if (washing) steps = 1;
  const legHeight = model.userData.rigMeta.legHeight;
  const upright = ['Idle', 'Listen', 'Knead'].includes(clip.name);
  const stretching = clip.name === 'Stretch';
  const seated = ['Sit', 'Groom', 'Shake', 'Bat', 'Yawn'].includes(clip.name);
  if (!upright && !seated && !stretching && !['Loaf', 'Sleep'].includes(clip.name)) return;

  const body = model.getObjectByName('BodyRig');
  const head = model.getObjectByName('HeadRig');
  const pillow = clip.name === 'Sleep' || stretching ? createPillow(model,stretching) : null;
  const chin = stretching || clip.name === 'Knead' ? floorProbe(model, head) : null;
  const chest = floorProbe(model, model.getObjectByName('ChestRig'));
  const plume = model.userData.face === 'ragdoll' && model.userData.body === 'fluffy'
    && model.userData.tail === 'fluffy' && ['Sit', 'Shake', 'Bat'].includes(clip.name);
  const tail = plume && model.getObjectByName('TailRig');
  const tailFloor = tail && floorProbe(model,tail);
  const tailPositions = [];
  const up = new THREE.Vector3(), inverse = new THREE.Quaternion();
  const worldToModel = new THREE.Matrix4();
  const point = new THREE.Vector3(), shift = new THREE.Vector3();
  const times = [], headValues = [];
  const legs = ['LegFL', 'LegFR', 'LegBL', 'LegBR'].map(name => {
    const joint = model.getObjectByName(name);
    const foot = joint.getObjectByName((name.startsWith('LegF') ? 'Front leg ' : 'Back leg ') + name.at(-1));
    return { joint, foot, lowest: floorProbe(model, joint), scales: [], positions: [] };
  });

  // For a standing leg the support corner's height is piecewise linear
  // in the leg's length. Keep the upper joint anchored in the shoulder.
  function kneadReach({ joint, lowest }, gap) {
    if (Math.abs(gap) < 1e-6) return;
    const scale = joint.scale.y;
    const y = lowest(false);
    joint.scale.y = scale * 1.05;
    joint.updateWorldMatrix(false, true);
    const slope = (y - lowest(false)) / .05;
    let ratio = THREE.MathUtils.clamp(1 + gap / Math.max(.5, slope), .72, 1.28);
    joint.scale.y = scale * ratio;
    // Flexing the wrist can switch the bearing corner within one step.
    joint.updateWorldMatrix(false, true);
    const error = lowest(false) - (y - gap);
    ratio += error / Math.max(.5, slope);
    joint.scale.y = scale * THREE.MathUtils.clamp(ratio, .72, 1.28);
  }

  // The shoulder can roll and the wrist can flex without dragging a planted
  // foot along the floor. Pin the center of the distal face in model space,
  // releasing the constraint smoothly once the paw clears the ground.
  function plant(leg, rise, gap = 0) {
    const { joint, foot, positions } = leg;
    joint.updateWorldMatrix(false, true);
    point.set(0, -foot.geometry.parameters.height / 2, 0)
      .applyMatrix4(foot.matrixWorld).applyMatrix4(worldToModel);
    leg.pin ??= point.clone();
    const weight = 1 - THREE.MathUtils.smoothstep(rise, .06, .82);
    shift.subVectors(leg.pin, point).setY(0).applyQuaternion(inverse);
    point.copy(joint.position).addScaledVector(shift, weight).addScaledVector(up,-gap)
      .toArray(positions, positions.length);
  }

  const action = mixer.clipAction(clip).play();
  const saved = legs.map(({ joint }) => joint[upright ? 'scale' : 'position'].clone());
  for (let i = 0; i < steps; i++) {
    const u = i / steps;
    times.push(clip.duration * u);
    mixer.setTime(times[i]);
    model.updateWorldMatrix(true, true);
    if (i === 0) worldToModel.copy(model.matrixWorld).invert();
    const heights = legs.map(leg => leg.lowest(false));
    const [fl, fr, bl, br] = heights;
    const front = Math.min(fl, fr);
    const rear = (bl + br) / 2;
    const level = clip.name === 'Idle' ? 0 : upright ? (front + rear) / 2
      : stretching ? Math.min(bl, br, chest(false))
      : seated ? Math.min(fr, bl, br, belly ? belly(false) : Infinity)
      : Math.min(front, bl, br, chest(false));
    up.set(0,1,0).applyQuaternion(inverse.copy(body.quaternion).invert());

    if (tail) {
      // Place the plume relative to the actual supports, including the
      // haunches. Keep the hinge inside the rump on unusually long legs.
      const drop = THREE.MathUtils.clamp((tailFloor(false)-level-.015)/up.y, -.45, tail.position.y-1);
      tailPositions.push(tail.position.x,tail.position.y-drop,tail.position.z);
    }

    for (const [index, leg] of legs.entries()) {
      if (index === 0 && washing) continue;
      const { joint, positions, scales } = leg;
      const liftOnly = index === 0 && (clip.name === 'Bat' || clip.name === 'Shake');
      const gap = liftOnly ? Math.min(0, heights[index] - level) : heights[index] - level;
      if (upright && clip.name !== 'Knead') {
        // Breathing moves the ribs over the shoulder blades. The planted
        // legs keep their length, including at the start of the next reach.
        plant(leg,0,gap);
      } else if (clip.name === 'Knead') {
        const swing = index < 2;
        const rise = swing ? kneadLift(u + (index === 0 ? .5 : 0)) : 0;
        const lift = Math.min(1.65, .34 + legHeight * .22) * rise;
        kneadReach(leg, gap - lift);
        plant(leg, rise);
        joint.scale.toArray(scales, scales.length);
        joint.scale.copy(saved[index]);
      } else {
        saved[index].copy(joint.position);
        joint.position.addScaledVector(up, -gap).toArray(positions, positions.length);
      }
    }
    if (pillow || chin) {
      // Short legs can bring the nose below the braced paws during a weight shift.
      const clearance = chin ? Math.max(0, level + .26 - chin(false)) / up.y : 0;
      const dy = stretching ? Math.max(clearance,pillow()) : pillow ? pillow() : clearance;
      head.position.toArray(headValues, headValues.length);
      headValues[headValues.length - 2] += dy;
    }
    if (!upright) {
      legs.forEach(({ joint, positions }, j) => {
        if (positions.length) joint.position.copy(saved[j]);
      });
    }
  }
  action.stop();
  mixer.uncacheClip(clip);
  times.push(clip.duration);
  function replace(name, values) {
    if (!values.length) return;
    values.push(...values.slice(0, 3));
    const track = new THREE.VectorKeyframeTrack(name, times, values);
    const index = clip.tracks.findIndex(t => t.name === name);
    if (index < 0) clip.tracks.push(track);
    else clip.tracks[index] = track;
  }
  for (const { joint, positions, scales } of legs) {
    replace(joint.name + '.position', positions);
    replace(joint.name + '.scale', scales);
  }
  replace('HeadRig.position', headValues);
  replace('TailRig.position', tailPositions);
}

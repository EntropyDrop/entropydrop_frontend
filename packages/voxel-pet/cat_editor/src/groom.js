import * as THREE from 'three';
import { foldArm } from './arm.js';
import { envelope, makeClip, pulse, smoothstep01 } from './keyframes.js';

const V = THREE.Vector3;
const rotation = (x, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z,'YXZ'));

// Fit a single, folded arm to this cat. The player lifts it on entry and
// lowers it on exit. Neither the wrist nor the elbow follows the head.
function heldPaw(model, facing, lickPoint) {
  const meta = model.userData.rigMeta;
  const { legHeight, rearWidth, upper, inset } = meta;
  const compact = smoothstep01((4.8-legHeight)/3.2);
  const long = Math.max(0,upper-2.65);
  const slim = smoothstep01((4.5-rearWidth)/1.04);
  const narrow = smoothstep01((3.8-rearWidth)/1.08);
  const mount = model.getObjectByName('LegFL').position;
  const palm = facing.clone().multiply(rotation(-Math.PI));
  const pad = lickPoint.clone().applyQuaternion(facing).add(model.getObjectByName('HeadRig').position)
    .add(new V(-.17, .76+.46*compact+Math.max(0,2-legHeight), -1.05-.52*compact));
  const wrist = pad.clone().sub(model.getObjectByName('Front leg L').position.clone().applyQuaternion(palm));
  const socket = mount.clone().add(new V(.24-.25*narrow, .56-.21*long-.33*slim, .56-.10*long));
  const angle = .54 + .07*long - .38*compact;
  const pole = new V(.31-.23*compact, -Math.cos(angle), -Math.sin(angle));
  const arm = foldArm(meta, mount, socket, wrist, palm, pole);

  // Keep the shoulder inside the chest. Move the anchor with it so a
  // short-legged cat can reach the same spot without stretching its paw.
  function seat(axis, center, range) {
    const field = 'd'+axis;
    const proposed = arm.ShoulderL[field];
    const actual = center + range*Math.tanh((proposed-center)/range);
    arm.ShoulderL[field] = actual;
    pad[axis] += actual-proposed;
  }
  seat('x', .17-.32*narrow, .38);
  seat('y', .76-inset-slim*(.41-.22*compact), .38);
  seat('z', .52, .46);
  // Let the shoulder and its contact point reach around a dressed chest
  // together. A narrow torso has less room for the shoulder to slide.
  if (model.getObjectByName('Neckwear')) {
    const reach = .58 * smoothstep01((rearWidth - 2.85) / 1.15);
    arm.ShoulderL.dz += reach;
    pad.z += reach;
  }
  return { arm, pad };
}

export function grooming(model, { sitAlpha, sitDrop, sitHindTuck, tailScale, tempo }) {
  const { key, finish } = makeClip(model, 'Groom', 3.18 / Math.sqrt(tempo), 144);
  const { wristHeight, legHeight, ears, character } = model.userData.rigMeta;
  const folded = ears === 'folded';
  const headRig = model.getObjectByName('HeadRig');
  const head = headRig.position;
  const cheekShift = (headRig.scale.x - 1) * model.getObjectByName('Head').geometry.parameters.width / 2;
  const tongue = model.getObjectByName('TongueRig').position;
  const half = (wristHeight + .1) / 2;
  const facing = rotation(sitAlpha).multiply(rotation(.15,.32));
  // Measure from the tongue pivot. The short nose is inset and the taller
  // skull scales the tongue, but the held paw is in unscaled torso space.
  const lickPoint = new V(.66, (tongue.y-1.405)*headRig.scale.y-half, tongue.z+.55);
  const { arm, pad } = heldPaw(model, facing, lickPoint);
  key('BodyRig', () => ({ dx:-.18, dy:sitDrop, rx:-sitAlpha, ry:.075, rz:.035 }), 48);
  for (const [joint, pose] of Object.entries(arm)) key(joint, () => pose, 1);
  key('LegFR', () => ({ rx:sitAlpha, rz:-.065 }), 1);
  key('LegBL', () => ({ rx:sitHindTuck }), 1);
  key('LegBR', () => ({ rx:sitHindTuck }), 1);

  const wipe = u => envelope(u,.02,.269,.281,.565);
  const slack = .5 * smoothstep01((legHeight - 1.5) / 1.25);
  key('Neckwear', u => ({ dy:-slack*wipe(u), dz:-.14*wipe(u) }));
  const lick = u => envelope(u,.675,.737,.777,.845);
  key('HeadRig', u => {
    const lean = wipe(u);
    const rub = envelope(u,.077,.228,.459,.57);
    const turn = envelope(u,.512,.71,.80,.998);
    const lift = turn*(1-lick(u));
    const pitch = (-.08+.505*lean)*(1-turn) - .047*lift;
    // Present a broad cheek more squarely to the fixed paw and move the
    // contact inwards, so the outside edge skims the pad through the wipe.
    const cheek = character.cheek * rub;
    const yaw = (-.366-.055*lean+.7*cheek)*(1-turn);
    const roll = (-.095-.16*lean-.07*rub)*(1-turn);
    const q = facing.clone().multiply(rotation(pitch,yaw,roll));

    // Trace the stationary pad in face coordinates. Dip the cheek onto it,
    // roll past it, then turn the muzzle in for one lick. Only the neck moves.
    const depth = .262 + (.59-half)*(.28+.21*lean);
    // The cheek moves with the side of the scaled skull, but the paw keeps
    // its size and the lick still lands near the centre of the muzzle.
    const localPad = new V(2.98+cheekShift+.154*lean-.5*cheek, -2.77+3.15*lean, 5.25-depth*rub).lerp(lickPoint,turn);
    localPad.y -= .18*lift;
    const offset = pad.clone().sub(localPad.applyQuaternion(q)).sub(head);
    return { dx:offset.x, dy:offset.y, dz:offset.z, q };
  });
  key('TongueRig', u => {
    const tip = lick(u);
    return { dx:.16*tip, dy:-.34*tip, dz:.16*tip,
      rx:.64*tip, ry:tip*(.43-.19*smoothstep01((u-.724)/.068)),
      sy:1+19*tip, sz:1+19*tip };
  });
  key('Eyelids', u => ({ sy:1 + 9999 * Math.max(
    envelope(u, .08,.235,.44,.57), .7*pulse(u,.769,.115)) }));
  key('EarL', u => ({ rz:-.07-(folded ? .08 : .26)*pulse(u,.25,.14), rx:-.11*wipe(u) }), 48);
  key('EarR', u => ({ rz:.22*pulse(u,.71,.074) + .14*pulse(u,.83,.052) }), 56);
  key('TailRig', u => ({ rx:sitAlpha*.45, ry:(.32+.16*Math.sin(2*Math.PI*u))*tailScale }), 32);
  key('TailTipRig', u => ({ rz:.32*Math.sin(2*Math.PI*u-.85)*tailScale, rx:.1*wipe(u) }), 32);
  return finish();
}

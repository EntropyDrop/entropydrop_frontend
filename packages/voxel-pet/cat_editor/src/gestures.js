import * as THREE from 'three';
import { armPose } from './arm.js';
import { envelope, makeClip, pulse } from './keyframes.js';

const tau = 2 * Math.PI;

// The preview lifts the shoulders first. Let the hindquarters hang below
// them, counter-rotate the head and let the paws trail the body swing.
export function grab(model) {
  const { key, finish } = makeClip(model, 'Grab', 2.4, 48);
  const { backLegZ, tail } = model.userData.rigMeta;
  const lift = 1.25 - .35*backLegZ;
  const swing = u => Math.sin(tau*u);
  key('BodyRig', u => ({ dy:lift+.10*swing(u), rx:-.32+.04*Math.cos(tau*u), rz:.07*swing(u) }));
  key('HeadRig', u => ({ rx:.37-.03*Math.cos(tau*u), rz:-.05*swing(u) }));
  for (const [side, sign] of [['L',1],['R',-1]]) {
    key('Ear'+side, u => ({ rx:-.14, rz:sign*.12+.03*swing(u) }));
    key('LegF'+side, u => ({ rx:.22+sign*.12*swing(3*u), rz:sign*.09+.07*swing(u-.08) }));
    key('Wrist'+side, u => ({ rx:.32+sign*.10*swing(3*u-.1) }));
    key('LegB'+side, u => ({ rx:.46-sign*.11*swing(3*u-.12), rz:sign*.08+.09*swing(u-.12) }));
  }
  key('TailRig', u => ({ rx:tail === 'curved' ? .15 : -.35, ry:.20*swing(u-.18) }));
  key('TailTipRig', u => ({ rz:.23*swing(u-.32) }));
  return finish();
}

function listen(model, { tempo, tailScale }) {
  const { key, finish } = makeClip(model, 'Listen', 3.54 / tempo, 80);
  // The nearer ear locates the sound first. Freeze briefly, then follow
  // it to the other side with a smaller, slower turn.
  const near = u => envelope(u, .084,.224,.408,.57);
  const far = u => envelope(u, .51,.66,.802,.965);
  const focus = u => near(u) - .76*far(u);
  const folded = model.userData.rigMeta.ears === 'folded';
  const ear = folded ? .19 : .38;
  key('EarL', u => ({ ry:.55*near(u), rz:ear*pulse(u,.09,.076) + .12*pulse(u,.315,.054),
    rx:.21*envelope(u,.03,.1,.36,.46) }));
  key('EarR', u => ({ ry:-.44*far(u), rz:-ear*pulse(u,.525,.085), rx:.27*far(u)-.14*near(u) }));
  key('HeadRig', u => ({
    dy:.23*near(u)+.1*far(u), dz:.38*near(u)+.21*far(u),
    rx:-.13*near(u)+.073*far(u), ry:.46*focus(u)+.055*pulse(u,.21,.074),
    rz:-.38*envelope(u,.145,.302,.39,.545)+.275*envelope(u,.58,.718,.82,.965),
  }));
  key('BodyRig', u => ({ dx:.14*focus(u), rz:-.019*focus(u), dy:.035*Math.sin(tau*u) }));
  key('Eyelids', u => ({ sy:1 + 9999*pulse(u,.49,.043) }));
  key('TailRig', u => ({ ry:-.21*focus(u)*tailScale, rx:.09*near(u) }));
  key('TailTipRig', u => ({ rz:.32*tailScale*(near(u)-far(u)) }));
  return finish();
}

function yawn(model, { tempo, sitAlpha, sitDrop, sitHindTuck, tailScale }) {
  const { key, finish } = makeClip(model, 'Yawn', 3.7 / Math.sqrt(tempo), 96);
  const inhale = u => envelope(u,.085,.39,.55,.81);
  const open = u => envelope(u,.18,.42,.535,.692);
  const closeEyes = u => envelope(u,.09,.26,.67,.887);
  key('BodyRig', u => ({ rx:-sitAlpha, dy:sitDrop+.07*inhale(u) }), 48);
  for (const side of ['L','R']) {
    key('LegF'+side, () => ({ rx:sitAlpha }), 1);
    key('LegB'+side, () => ({ rx:sitHindTuck }), 1);
    key('Ear'+side, u => ({ rx:-.31*open(u), rz:(side === 'L' ? -1 : 1)*.21*inhale(u) }));
  }
  key('ChestRig', u => ({ dy:.036*inhale(u), dz:.084*inhale(u) }));
  key('HeadRig', u => ({
    dy:.34*inhale(u), dz:-.19*inhale(u),
    rx:sitAlpha+.13*pulse(u,.13,.13)-.58*inhale(u)+.16*pulse(u,.79,.148),
    rz:.074*open(u)-.052*pulse(u,.841,.133),
  }));
  key('Eyelids', u => ({ sy:1+9999*closeEyes(u) }));
  key('JawRig', u => {
    const a = open(u);
    return { dy:-.08*a, dz:.18*a, sy:1+99*a };
  });
  key('TongueRig', u => {
    const a = open(u);
    return { dy:-1.22*a, dz:.24*a, rx:.1*a, sy:1+18*a, sz:1+5*a };
  });
  key('TailRig', u => ({ rx:sitAlpha*.42-.19*inhale(u), ry:.27*tailScale*Math.sin(tau*u) }));
  key('TailTipRig', u => ({ rz:tailScale*.27*pulse(u,.78,.176) }));
  return finish();
}

function shake(model, { tempo, sitAlpha, sitDrop, sitHindTuck, tailScale }) {
  // Keep a full cycle above the player's 3.1 s minimum after float32 rounding.
  const { key, finish } = makeClip(model, 'Shake', Math.max(3.12, 3.2 / Math.sqrt(tempo)), 72);
  const { legHeight, inset, forearm } = model.userData.rigMeta;
  const short = THREE.MathUtils.smoothstep(3.6-legHeight, 0, 2.5);
  const lowChin = Math.max(0, 3.5-model.getObjectByName('HeadRig').position.y);
  const bob = u => Math.sin(3*tau*u) * (.85 + .15*Math.cos(tau*u));
  key('BodyRig', () => ({ dx:-.23, dy:sitDrop, rx:-sitAlpha }), 36);
  key('LegFR', () => ({ rx:sitAlpha }), 1);
  for (const side of ['L','R']) key('LegB'+side, () => ({ rx:sitHindTuck }), 1);

  // Cancel the seated pitch first. Keep the paw offered throughout the
  // loop, swinging from the elbow with a softer, slightly delayed wrist.
  key('LegFL', () => ({ rx:sitAlpha }), 1);
  key('ShoulderL', () => ({ dy:Math.min(0, 2.15-inset), rx:-.43, rz:.17 }), 1);
  key('ElbowL', u => ({ rx:-.99-.18*short - (.46-.24*short)/forearm*bob(u), rz:-.14 }));
  key('WristL', u => ({ rx:.28+.07*bob(u-.04) }));
  key('HeadRig', u => ({
    dx:-.23, dy:.12+.8*short+lowChin, rx:sitAlpha-.04-.027*bob(u-.03),
    ry:.09, rz:-.11+.04*Math.sin(tau*u),
  }));
  key('EarL', u => ({ rz:-.17*pulse(u,.26,.08) }));
  key('EarR', u => ({ rz:.15*pulse(u,.77,.09) }));
  key('TailRig', u => ({ rx:sitAlpha*.46, ry:.31*tailScale*Math.sin(tau*u) }));
  return finish();
}

function bat(model, { tempo, sitAlpha, sitDrop, sitHindTuck, tailScale }) {
  const { key, keyPose, finish } = makeClip(model, 'Bat', 2.72 / Math.sqrt(tempo), 108);
  const watch = u => envelope(u,.016,.229,.36,.856);
  const paw = u => envelope(u,.116,.322,.689,.951);
  const tap = u => pulse(u,.402,.117)+.68*pulse(u,.663,.112);
  const meta = model.userData.rigMeta;
  const shoulder = model.getObjectByName('LegFL').position;
  const axis = new THREE.Vector3(1,0,0);
  const short = THREE.MathUtils.smoothstep(3.1-meta.legHeight,0,2);
  const lowChin = THREE.MathUtils.smoothstep(3.9-model.getObjectByName('HeadRig').position.y,0,1.2);
  const lean = u => short + .65*lowChin*envelope(u,.02,.17,.86,1);
  key('BodyRig', u => ({ dx:-.19*paw(u), dy:sitDrop, rx:-sitAlpha }));
  key('HeadRig', u => ({
    dx:-.55*paw(u), dy:.11*watch(u)+1.04*lean(u), dz:-.21*paw(u),
    rx:sitAlpha-.06*watch(u)+.24*tap(u), ry:.31*watch(u)-.11*tap(u), rz:-.14*watch(u),
  }));
  key('LegFR', () => ({ rx:sitAlpha }), 1);
  for (const side of ['L','R']) key('LegB'+side, () => ({ rx:sitHindTuck }), 1);
  // The shoulder carries the paw outside the face. Snap the wrist down
  // just after each reach and let the elbow fold before planting again.
  keyPose(u => {
    const ready = paw(u), hit = tap(u);
    const wide = envelope(u,.11,.302,.744,.954);
    const snap = pulse(u,.431,.116)+.74*pulse(u,.691,.104);
    const aim = (pitch, roll) => new THREE.Quaternion().setFromEuler(
      new THREE.Euler(sitAlpha + pitch, 0, roll, 'XYZ'));
    const spread = THREE.MathUtils.clamp((4.8 - shoulder.x) / (meta.upper+meta.forearm),.25,.78);
    const a = aim(-.10*ready-1.04*hit, (.29+.89*spread)*wide-.18*hit);
    const b = aim(-2.13*ready+.75*hit, .9*spread*wide-.21*hit);
    const c = aim(-2.01*ready+.98*snap, .32*wide-.42*hit);
    const offset = new THREE.Vector3(.58*wide,
      THREE.MathUtils.lerp(meta.inset, 1.25+.27*short, ready), -.54*ready+.72*hit)
      .applyAxisAngle(axis, sitAlpha);
    offset.y -= meta.inset;
    return armPose(offset, a, b, c);
  });
  key('EarL', u => ({ rz:-.24*pulse(u,.14,.083), rx:.19*tap(u) }));
  key('EarR', u => ({ rz:.25*pulse(u,.84,.097), rx:.13*watch(u) }));
  key('Eyelids', u => ({ sy:1+9999*pulse(u,.875,.051) }));
  key('TailRig', u => ({ rx:sitAlpha*.46, ry:tailScale*(.23*paw(u)+.14*tap(u)) }));
  key('TailTipRig', u => ({ rz:tailScale*.26*tap(u) }));
  return finish();
}

function stretch(model, { tempo, tailScale }) {
  const { key, finish } = makeClip(model, 'Stretch', 3.62 / Math.sqrt(tempo), 96);
  const { legHeight, backLegZ, frontLegZ } = model.userData.rigMeta;
  const span = frontLegZ - backLegZ;
  const bend = u => envelope(u,.062,.398,.616,.922);
  const settle = u => pulse(u,.554,.148);
  const maxDrop = Math.min(span*.53, Math.max(.22,legHeight-1.25));
  const length = legHeight + Math.min(1.48,legHeight*.44);
  const reach = Math.min(1.53, Math.atan2(.93,length) +
    Math.acos((legHeight - maxDrop) / Math.hypot(length,.93)));
  // Hinge about the hind paws. The chest descends as the toes slide
  // forward. Use the actual leg length, including short-legged presets.
  const angle = u => Math.asin(maxDrop/span*bend(u));
  key('BodyRig', u => {
    const a = angle(u);
    return { dy:backLegZ*Math.sin(a), dz:backLegZ*(1-Math.cos(a)), rx:a };
  });
  for (const [side, sign] of [['L',1],['R',-1]]) {
    key('LegB'+side, u => ({ rx:-angle(u) }));
    key('LegF'+side, u => ({
      rx:-angle(u)-reach*envelope(u,.04+.025*sign,.41+.022*sign,.621,.936),
      rz:sign*.132*bend(u), dz:.84*bend(u)+.22*settle(u), sz:1-.14*bend(u),
      sy:1+(length/legHeight-1)*bend(u),
    }));
    key('Ear'+side, u => ({ rx:-.25*bend(u), rz:-sign*.14*settle(u) }), 48);
  }
  key('ChestRig', u => ({ dy:-.23*bend(u), dz:.19*settle(u) }));
  key('HeadRig', u => ({
    dz:-1.33*bend(u), dy:-.79*bend(u)-.16*settle(u),
    rx:-angle(u)+.15*bend(u)-.18*pulse(u,.81,.154),
    ry:.071*pulse(u,.63,.219),
  }));
  key('Eyelids', u => ({ sy:1+9999*envelope(u,.19,.39,.56,.763) }));
  key('TailRig', u => ({ rx:-.25*bend(u), ry:tailScale*.22*Math.sin(tau*u) }));
  key('TailTipRig', u => ({ rz:tailScale*.32*bend(u), rx:.19*settle(u) }));
  return finish();
}

function roll(model, { tempo }) {
  const { key, finish } = makeClip(model, 'Roll', 4.26 / Math.sqrt(tempo), 144);
  const tuck = u => envelope(u,.015,.201,.816,.985);
  const over = u => envelope(u,.161,.421,.604,.847);
  // Long tips pressed backwards would poke through the shoulder. Fold
  // those ears over the crown instead, keeping the brow clear.
  const { ears } = model.userData.rigMeta;
  const fold = ears === 'tufted' || ears === 'big-pointed' ? 1.3 : -1.04;
  const flatten = ears === 'tufted' ? .35 : ears === 'pointed' ? .28 : 0;
  const wiggle = u => pulse(u,.467,.079)-pulse(u,.566,.085);
  const turn = u => 2.62*over(u)+.26*wiggle(u);
  const kick = (u,sign) => pulse(u,.446+sign*.052,.079)+.77*pulse(u,.596+sign*.052,.076);
  key('BodyRig', u => {
    const angle = turn(u);
    return { dx:1.18*angle-1.81*Math.sin(angle), dy:-1.5*tuck(u), rz:-angle };
  });
  key('HeadRig', u => ({
    dx:-.24*over(u), dy:-.24*tuck(u), dz:.4*tuck(u), rz:.17*over(u)-.12*wiggle(u),
    rx:.23*tuck(u), ry:.28*tuck(u)-.17*over(u),
  }));
  for (const [side, sign] of [['L',1],['R',-1]]) {
    key('Ear'+side, u => ({ rx:fold*over(u), rz:sign*.24*over(u), sy:1-flatten*over(u) }));
    key('LegF'+side, u => ({
      dz:-.65*over(u), rx:-1.42*tuck(u)+1.14*over(u)+.48*kick(u,sign), rz:sign*.095*over(u),
      sy:1-.32*tuck(u)+.23*kick(u,sign),
    }));
    key('Elbow'+side, u => ({ rx:-.53*over(u)+.36*kick(u,sign) }));
    key('Wrist'+side, u => ({ rx:.72*over(u)-.48*kick(u,sign) }));
    key('LegB'+side, u => ({
      rx:-1.44*tuck(u)+.48*over(u)+.87*kick(u,-sign), rz:sign*.095*over(u),
      sy:1-.32*tuck(u)+.26*kick(u,-sign),
    }));
  }
  key('Eyelids', u => ({ sy:1+9999*Math.max(pulse(u,.237,.09),pulse(u,.744,.11)) }));
  return finish();
}

const gestures = { stretch, listen, shake, bat, yawn, roll };

export function addGestures(model, clips, only, sit) {
  for (const [id, build] of Object.entries(gestures)) {
    if (!only || only === id) clips[id] = build(model,sit);
  }
}

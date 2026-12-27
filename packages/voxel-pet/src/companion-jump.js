import { MathUtils, Vector3 } from 'three';
import { createFloorProbe } from '../cat_editor/src/animations.js';

const { clamp, smoothstep } = MathUtils;
const phases = { launch: 0, rise: 1, fall: 2, land: 3 };
const pulse = (t, center, width) => 1 - smoothstep(Math.abs(t - center), 0, width);

function snapshot(node) {
  return { position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() };
}

function copy(to, from) {
  to.position.copy(from.position);
  to.quaternion.copy(from.quaternion);
  to.scale.copy(from.scale);
}

// Space owns the trajectory. Pose the skeleton relative to the moving contact
// plane, with no second jump or forward travel baked into the animation.
export function createCompanionJump(model) {
  const { legHeight: h, frontLegZ, backLegZ } = model.userData.rigMeta;
  const parts = [];
  const bones = {};
  model.traverse(node => {
    if (!node.userData.restPos) return;
    parts.push({ node, bind: snapshot(node), base: snapshot(node) });
    bones[node.name] = node;
  });
  const body = bones.BodyRig;
  const floor = createFloorProbe(model);
  const up = new Vector3();
  const legs = ['LegFL', 'LegFR', 'LegBL', 'LegBR'].map(name => {
    const leg = bones[name], front = name[3] === 'F', side = name[4];
    return { leg, front, lowest: createFloorProbe(model, leg),
      upper: bones[(front ? 'Shoulder' : 'Hip') + side],
      lower: bones[(front ? 'Elbow' : 'Knee') + side],
      foot: bones[(front ? 'Wrist' : 'Hock') + side] };
  });
  let applied = false;

  return {
    // Keep both the dog springs and the cat mixer's interruption poses free
    // of the previous frame's offsets, including a mid-leap switch to sit.
    restore() {
      if (!applied) return;
      for (const { node, base } of parts) copy(node, base);
      applied = false;
    },
    apply({ phase, progress }) {
      // Adjacent stages share a pose at the boundary even on a long drop.
      const t = phases[phase] + clamp(progress, 0, 1);
      const weight = smoothstep(t, 0, .48) * (1 - smoothstep(t, 3.42, 4));
      if (!(weight > 0)) return;
      for (const { node, bind, base } of parts) {
        copy(base, node);
        copy(node, bind);
      }
      applied = true;

      const load = pulse(t, .52, .48), push = pulse(t, 1.35, .65);
      const tuck = pulse(t, 1.98, .65), reach = pulse(t, 2.63, .57);
      const catchWeight = pulse(t, 3.29, .31), rebound = pulse(t, 3.65, .29);
      const crouch = load + catchWeight;
      const pitch = Math.min(1, 2 * h / (frontLegZ - backLegZ))
        * (.05 * crouch - .17 * push + .14 * reach);
      body.rotation.x = pitch;
      body.position.y -= Math.min(1.1, .24 * h) * (crouch - .15 * rebound);
      bones.HeadRig.rotation.x = -pitch - .15 * push + .13 * reach + .1 * catchWeight;
      bones.TailRig.rotation.x = .16 * load - .15 * push + .24 * reach + .16 * catchWeight;
      bones.EarL.rotation.x = bones.EarR.rotation.x = -.22 * push + .15 * catchWeight;

      for (const { leg, front, upper, lower, foot } of legs) {
        leg.rotation.x = -pitch + (front
          ? -.45 * push + .33 * tuck - .68 * reach
          : .51 * push - .52 * tuck + .26 * reach);
        // Cats have an extra elbow or knee hinge. Fold opposite segments
        // together to keep the end of the paw aligned with the leg.
        if (upper) {
          const bend = (front ? 1 : -1) * (.27 * crouch + .42 * tuck);
          upper.rotation.x = foot.rotation.x = bend;
          lower.rotation.x = -2 * bend;
        }
      }

      // Retract each paw independently into the shoulder/hip. Short breeds
      // and thick cuffs need different clearance at the same joint angle.
      model.updateWorldMatrix(true, true);
      up.set(0, Math.cos(pitch), -Math.sin(pitch));
      for (const { leg, front, lowest } of legs) {
        const lift = h * (.25 * tuck + (front ? .13 * push : .12 * reach));
        leg.position.addScaledVector(up, Math.max(0, lift - lowest(false)));
      }
      if (weight < 1) for (const { node, base } of parts) {
        node.position.lerp(base.position, 1 - weight);
        node.quaternion.slerp(base.quaternion, 1 - weight);
        node.scale.lerp(base.scale, 1 - weight);
      }
      body.position.y += Math.max(0, -floor());
    },
  };
}

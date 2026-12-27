import * as THREE from 'three';

const V_TMP = new THREE.Vector3();

function projectLocalPoint(node, lx, ly, lz, camera, halfW, halfH, voxPerWorld) {
  if (!node) return null;
  V_TMP.set(lx, ly, lz).applyMatrix4(node.matrixWorld).project(camera);
  return {
    xVox: V_TMP.x * halfW * voxPerWorld,
    yVox: V_TMP.y * halfH * voxPerWorld,
  };
}

function dist2D(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(a.xVox - b.xVox, a.yVox - b.yVox);
}

export function createDogProximitySensor() {
  let dwellZone = null;
  let dwellTime = 0;
  let activeAction = null; // 'shake' | 'beg' | 'belly' | 'roll' | null
  let activeSide = 1;
  let activeDuration = 0;
  let releaseGrace = 0;
  let cooldown = 0;
  let prevCursor = null;
  let parkedAfterFinish = null;
  let smoothRub = 0;
  let heartCooldown = 0;

  function clearActive() {
    activeAction = null;
    activeDuration = 0;
    releaseGrace = 0;
    dwellZone = null;
    dwellTime = 0;
  }

  function update({ model, camera, ndcX, ndcY, inside, enabled, managed, dt, onTrigger, onRelease, onRubHeart }) {
    if (!model || !camera || dt <= 0) return { activeAction, activeSide, rub: 0, sniff: false, nuzzle: false };

    if (cooldown > 0) cooldown = Math.max(0, cooldown - dt);
    if (heartCooldown > 0) heartCooldown = Math.max(0, heartCooldown - dt);

    const halfW = (camera.right - camera.left) * 0.5;
    const halfH = (camera.top - camera.bottom) * 0.5;
    if (halfW <= 0 || halfH <= 0) {
      return { activeAction, activeSide, rub: 0, sniff: false, nuzzle: false };
    }

    const voxPerWorld = 1 / (model.scale.y || (1 / 6));
    const cursor = inside ? { xVox: ndcX * halfW * voxPerWorld, yVox: ndcY * halfH * voxPerWorld } : null;
    if (cursor && prevCursor) {
      const speedVox = dist2D(cursor, prevCursor) / Math.max(dt, 0.004);
      const targetRub = THREE.MathUtils.clamp(speedVox / 34, 0, 1);
      const rate = targetRub > smoothRub ? 10 : 5;
      smoothRub += (targetRub - smoothRub) * Math.min(1, dt * rate);
    } else {
      smoothRub *= Math.exp(-5 * dt);
    }
    prevCursor = cursor;

    if (!enabled) {
      if (activeAction) {
        const prev = activeAction;
        clearActive();
        onRelease?.(prev);
      }
      return { activeAction: null, activeSide, rub: smoothRub, sniff: false, nuzzle: false };
    }

    model.updateWorldMatrix(true, true);

    const meta = model.userData.rigMeta ?? {};
    const legH = meta.legHeight ?? 4;
    const backH = meta.backHeight ?? 5.2;
    const frontZ = meta.frontLegZ ?? 3;
    const backZ = meta.backLegZ ?? -3;
    const pawX = meta.frontPawX ?? 1.8;
    const [nx, ny, nz] = meta.noseLocalHead ?? [0, 0, 3];
    const [cx, cy, cz] = meta.crownLocalHead ?? [0, 2.5, 0];

    const head = model.getObjectByName('HeadRig');
    const legFL = model.getObjectByName('LegFL');
    const legFR = model.getObjectByName('LegFR');

    // IMPORTANT: Anchor rest & body-keep-alive points to `model` (the NON-ROLLING root on the ground!),
    // NOT `BodyRig` (which flips 180 deg upside-down during belly-up/roll and would swing sensors away from the cursor!).
    const midZ = (frontZ + backZ) * 0.5;
    const dogBodyCenter = projectLocalPoint(model, 0, legH + 2.1, midZ, camera, halfW, halfH, voxPerWorld);
    const bellyStatic = projectLocalPoint(model, 0, legH + 0.85, midZ - 0.25, camera, halfW, halfH, voxPerWorld);
    const pawLStatic = projectLocalPoint(model, pawX + 0.35, 0.55, frontZ + 0.7, camera, halfW, halfH, voxPerWorld);
    const pawRStatic = projectLocalPoint(model, -pawX - 0.35, 0.55, frontZ + 0.7, camera, halfW, halfH, voxPerWorld);
    const aboveHeadStatic = projectLocalPoint(model, 0, legH + backH + 3.6, frontZ * 0.55, camera, halfW, halfH, voxPerWorld);
    const begReachStatic = projectLocalPoint(model, 0, legH + backH + 1.4, frontZ * 0.45, camera, halfW, halfH, voxPerWorld);

    const pawLLive = projectLocalPoint(legFL, 0.3, -legH + 0.45, 0.7, camera, halfW, halfH, voxPerWorld);
    const pawRLive = projectLocalPoint(legFR, -0.3, -legH + 0.45, 0.7, camera, halfW, halfH, voxPerWorld);
    const nosePt = projectLocalPoint(head, nx, ny, nz, camera, halfW, halfH, voxPerWorld);
    const crownPt = projectLocalPoint(head, cx, cy, cz, camera, halfW, halfH, voxPerWorld);

    const dPawL = cursor ? Math.min(dist2D(cursor, pawLLive), dist2D(cursor, pawLStatic)) : Infinity;
    const dPawR = cursor ? Math.min(dist2D(cursor, pawRLive), dist2D(cursor, pawRStatic)) : Infinity;
    const dBellyTrigger = cursor ? dist2D(cursor, bellyStatic) : Infinity;
    const dAboveHead = cursor ? dist2D(cursor, aboveHeadStatic) : Infinity;
    const dBegKeepAlive = cursor ? Math.min(dAboveHead, dist2D(cursor, begReachStatic)) : Infinity;
    const dBodyKeepAlive = cursor ? Math.min(dist2D(cursor, dogBodyCenter), dBellyTrigger) : Infinity;
    const dNose = cursor ? dist2D(cursor, nosePt) : Infinity;
    const dCrown = cursor ? dist2D(cursor, crownPt) : Infinity;

    // A workshop can take over after a legacy gesture has already started.
    if (managed && activeAction) clearActive();

    // 1. Maintain or finish currently active triggered action
    if (activeAction) {
      activeDuration += dt;

      if (activeAction === 'roll') {
        if (activeDuration >= 1.36) {
          const prev = activeAction;
          clearActive();
          cooldown = 1.8;
          parkedAfterFinish = cursor ? { ...cursor } : null;
          onRelease?.(prev);
        }
        return { activeAction, activeSide, rub: smoothRub, sniff: false, nuzzle: false };
      }

      if (activeAction === 'shake') {
        const dActivePaw = activeSide > 0 ? dPawL : dPawR;
        if (dActivePaw <= 6.4) {
          releaseGrace = 0.65;
        } else {
          releaseGrace -= dt;
          if (releaseGrace <= 0) {
            const prev = activeAction;
            clearActive();
            cooldown = 1.3;
            parkedAfterFinish = cursor ? { ...cursor } : null;
            onRelease?.(prev);
          }
        }
        return { activeAction, activeSide, rub: smoothRub, sniff: false, nuzzle: false };
      }

      if (activeAction === 'beg') {
        if (dBegKeepAlive <= 7.4) {
          releaseGrace = 0.75;
          if (smoothRub > 0.34 && heartCooldown <= 0) {
            heartCooldown = 1.1;
            onRubHeart?.('beg');
          }
        } else {
          releaseGrace -= dt;
          if (releaseGrace <= 0) {
            const prev = activeAction;
            clearActive();
            cooldown = 1.3;
            parkedAfterFinish = cursor ? { ...cursor } : null;
            onRelease?.(prev);
          }
        }
        return { activeAction, activeSide, rub: smoothRub, sniff: false, nuzzle: false };
      }

      if (activeAction === 'belly') {
        // Keep belly-up steady with ZERO oscillation for as long as the cursor stays anywhere on/over the dog's body!
        if (dBodyKeepAlive <= 8.2) {
          releaseGrace = 0.85;
          if (smoothRub > 0.32 && heartCooldown <= 0) {
            heartCooldown = 1.05;
            onRubHeart?.('belly');
          }
        } else {
          releaseGrace -= dt;
          if (releaseGrace <= 0) {
            const prev = activeAction;
            clearActive();
            cooldown = 1.4;
            parkedAfterFinish = cursor ? { ...cursor } : null;
            onRelease?.(prev);
          }
        }
        return { activeAction, activeSide, rub: smoothRub, sniff: false, nuzzle: false };
      }
    }

    // Require cursor to either move > 2.0 voxels or leave the dog after finishing a one-shot roll
    // so a stationary cursor parked on the dog's body never causes repeat-trigger loops!
    if (parkedAfterFinish && cursor) {
      if (dist2D(cursor, parkedAfterFinish) > 2.0 || dBodyKeepAlive > 8.5) {
        parkedAfterFinish = null;
      }
    } else if (!cursor) {
      parkedAfterFinish = null;
    }

    // 2. Subtle non-locking micro-interactions (suppressed during post-action settle/parked state)
    const allowMicro = cooldown <= 0 && !parkedAfterFinish;
    const isSniff = allowMicro && dNose < 2.85 && dNose < dPawL && dNose < dPawR;
    const isNuzzle = allowMicro && !isSniff && dCrown < 3.25 && dCrown < dBellyTrigger;
    if (isNuzzle && smoothRub > 0.38 && heartCooldown <= 0) {
      heartCooldown = 1.2;
      onRubHeart?.('nuzzle');
    }

    // 3. Evaluate dwell for full-body interactive triggers ('shake' vs 'beg' vs 'belly' / 'roll')
    if (!managed && cooldown <= 0 && cursor && !parkedAfterFinish) {
      const candidates = [
        { zone: 'pawL', score: dPawL / 3.25 },
        { zone: 'pawR', score: dPawR / 3.25 },
        { zone: 'belly', score: dBellyTrigger / 3.65 },
        { zone: 'aboveHead', score: dAboveHead / 3.45 },
      ].filter((c) => c.score < 1.0).sort((a, b) => a.score - b.score);

      const best = candidates[0]?.zone ?? null;
      if (best) {
        if (best === dwellZone) {
          dwellTime += dt;
        } else {
          dwellZone = best;
          dwellTime = dt;
        }

        const threshold = best === 'aboveHead' ? 0.26 : (best === 'belly' ? 0.24 : 0.22);
        if (dwellTime >= threshold) {
          dwellZone = null;
          dwellTime = 0;
          if (best === 'pawL' || best === 'pawR') {
            activeAction = 'shake';
            activeSide = best === 'pawL' ? 1 : -1;
            activeDuration = 0;
            releaseGrace = 0.7;
            onTrigger?.('shake', activeSide);
          } else if (best === 'aboveHead') {
            activeAction = 'beg';
            activeSide = 1;
            activeDuration = 0;
            releaseGrace = 0.85;
            onTrigger?.('beg', 1);
          } else if (best === 'belly') {
            const rollChance = smoothRub > 0.48 ? 0.58 : 0.34;
            activeAction = Math.random() < rollChance ? 'roll' : 'belly';
            activeSide = 1;
            activeDuration = 0;
            releaseGrace = 0.95;
            onTrigger?.(activeAction, activeSide);
          }
        }
      } else {
        dwellZone = null;
        dwellTime = Math.max(0, dwellTime - dt * 2);
      }
    } else {
      dwellZone = null;
      dwellTime = 0;
    }

    return {
      activeAction,
      activeSide,
      rub: smoothRub,
      sniff: isSniff,
      nuzzle: isNuzzle,
    };
  }

  return { update, reset: clearActive };
}

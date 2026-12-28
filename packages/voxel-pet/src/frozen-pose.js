// Store local joint transforms, never meshes or textures. Rebuild the authorized
// design first, then apply the exact same joints to the preview or print model.
function jointsOf(model) {
  const joints = [];
  model.traverse(node => { if (node.userData.restPos) joints.push(node); });
  return joints;
}

export function packPose(joints) {
  const values = [];
  for (const node of joints) values.push(...node.position, ...node.quaternion, ...node.scale);
  return values;
}

export function validPose(joints, values) {
  if (!Array.isArray(values) || values.length !== joints.length * 10) return false;
  for (const n of values) if (!Number.isFinite(n) || Math.abs(n) >= 1000) return false;
  return true;
}

export function unpackPose(joints, values) {
  let offset = 0;
  for (const node of joints) {
    node.position.fromArray(values, offset);
    node.quaternion.fromArray(values, offset + 3);
    node.scale.fromArray(values, offset + 7);
    offset += 10;
  }
}

function signature(model, joints) {
  return [model.name, ...joints.map(node => node.name)].join('/');
}

function matches(model, joints, pose) {
  return pose?.version === 1 && pose.rig === signature(model, joints) && validPose(joints, pose.joints);
}

export function applyFrozenPose(model, pose) {
  const joints = jointsOf(model);
  if (!matches(model, joints, pose)) return false;
  unpackPose(joints, pose.joints);
  model.updateWorldMatrix(true, true);
  return true;
}

// Construct before the player applies its first frame. A separate sampler can
// then bind to the actual rest pose without changing the running player's clock,
// pending gestures, spring velocities or cross-fades. It is only needed on seek.
export function createPoseController(model, createPlayer) {
  const joints = jointsOf(model);
  const rest = packPose(joints);
  let frozen, origin, live, sampler;
  let restored = false;

  function display(values) {
    unpackPose(joints, values);
    model.updateWorldMatrix(true, true);
  }

  function sample(time) {
    if (!sampler) {
      display(rest);
      const { shakeSide } = frozen.timeline;
      sampler = createPlayer(model, frozen.motion, shakeSide ? { shakeSide } : undefined);
    }
    sampler.samplePose(frozen.timeline, time);
    model.updateWorldMatrix(true, true);
  }

  function release() {
    sampler = frozen = origin = live = null;
    restored = false;
  }

  function cancel() {
    if (!frozen) return;
    sampler?.dispose?.();
    display(live);
    release();
  }

  return {
    get current() { return frozen; },
    freeze(player, overlay, motion) {
      if (frozen) return;
      live = packPose(joints);
      const timeline = player.poseTimeline?.() ?? { time:0, duration:0, motion };
      const values = overlay.withPose(() => packPose(joints));
      origin = frozen = {
        version:1, rig:signature(model, joints), joints:values,
        time:timeline.time, duration:timeline.duration, motion:timeline.motion,
        face:overlay.captureFrame(), timeline,
      };
      display(values);
    },
    restore(pose, player, overlay) {
      if (!matches(model, joints, pose)) return false;
      const { camera, time, duration, motion, timeline } = pose;
      if (![camera?.azimuth, camera?.elevation, camera?.zoom, time, duration, timeline?.time].every(Number.isFinite) ||
          camera.zoom <= 0 || duration < 0 || duration > 30 || time < 0 || time > duration ||
          typeof motion !== 'string' || motion !== timeline.motion || duration !== timeline.duration ||
          timeline.time < 0 || timeline.time > duration ||
          (duration && !player.validTimeline?.(timeline)) || !overlay.restoreFrame(pose.face)) return false;
      cancel();
      live = packPose(joints);
      restored = true;
      origin = frozen = pose;
      display(pose.joints);
      return true;
    },
    seek(time, overlay) {
      if (!frozen?.duration || !Number.isFinite(time)) return;
      time = Math.max(0, Math.min(time, frozen.duration));
      if (time === frozen.time) return;
      if (time === origin.time) {
        frozen = origin;
        display(origin.joints);
        return;
      }
      sample(time);
      const values = overlay.withPose(() => packPose(joints));
      frozen = { ...frozen, time, joints:values };
      display(values);
    },
    resume() {
      // An untouched pause resumes its live player exactly. After a scrub or
      // reload, hand the sampled playback state to the workshop instead.
      if (!frozen?.duration || (!restored && frozen === origin)) return cancel();
      sample(frozen.time);
      const next = sampler;
      release();
      return next;
    },
    dispose() { sampler?.dispose?.(); },
  };
}

import * as THREE from 'three';

const V = THREE.Vector3;
const Q = THREE.Quaternion;

// Body-space directions become parent-relative rotations on the same
// three joints for grooming and batting. No scale tracks on the foreleg.
export function armPose(offset, upper, lower, palm) {
  return {
    ShoulderL: { dx:offset.x, dy:offset.y, dz:offset.z, q:upper },
    ElbowL: { q:upper.clone().invert().multiply(lower) },
    WristL: { q:lower.clone().invert().multiply(palm) },
  };
}

// Solve backward from the wrist. The elbow folds in the direction pole,
// the shoulder blade slides on the ribs and neither bone changes length.
export function foldArm(meta, mount, socket, wrist, palm, pole) {
  const { upper, forearm, inset } = meta;
  const elbow = wrist.clone().add(pole.setLength(forearm));
  const shoulder = elbow.clone().add(socket.sub(elbow).setLength(upper));
  const humerus = elbow.clone().sub(shoulder);
  const radius = wrist.clone().sub(elbow);
  const a = new Q().setFromUnitVectors(new V(0,-1,0), humerus.normalize());
  // Aim about a transverse axis. The paw can pass through vertical without
  // the usual twist of a shortest-arc quaternion at the opposite pole.
  const b = new Q().setFromEuler(new THREE.Euler(
    Math.atan2(-radius.z, -radius.y), 0, Math.atan2(radius.x, Math.hypot(radius.y, radius.z)), 'XYZ',
  ));
  const offset = shoulder.sub(mount);
  offset.y -= inset;
  return armPose(offset, a, b, palm);
}

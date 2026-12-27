import { Raycaster } from 'three';

const ray = new Raycaster();

// Follow the rig so ears, articulated paws and individual tail segments keep
// their identity after a pose change, even when viewed from behind.
function zoneFor(part, splitEars) {
  for (let node = part; node; node = node.parent) {
    switch (node.name) {
      case 'Nose':
      case 'Muzzle':
      case 'Upper muzzle':
      case 'Upper lip':
      case 'Mouth throat':
      case 'JawRig':
      case 'TongueRig': return 'nose';
      case 'EarL':
      case 'EarR': return splitEars ? 'ear' : 'head';
      case 'HeadRig': return 'head';
      case 'LegFL': return 'pawL';
      case 'LegFR': return 'pawR';
      case 'TailRig': return 'tail';
      case 'BodyRig': return 'body';
    }
  }
  return null;
}

export function pickPetZone(model, camera, ndcX, ndcY, splitEars = false) {
  if (!model || !camera || !Number.isFinite(ndcX) || !Number.isFinite(ndcY)
      || Math.abs(ndcX) > 1 || Math.abs(ndcY) > 1) return null;

  model.updateWorldMatrix(true, true);
  camera.updateWorldMatrix(true, false);
  ray.layers.mask = camera.layers.mask;
  ray.setFromCamera({ x: ndcX, y: ndcY }, camera);
  // Raycaster alone includes hidden branches. Restrict the hit list to the
  // pet's visible meshes, excluding the studio floor and expression decals.
  const meshes = [];
  model.traverseVisible(node => { if (node.isMesh) meshes.push(node); });
  for (const { object, face, point } of ray.intersectObjects(meshes, false)) {
    const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
    if (!material?.visible || (material.transparent && material.opacity === 0)) continue;
    if (Math.abs(point.project(camera).z) <= 1) return zoneFor(object, splitEars);
  }
  return null;
}

const TAP_RADIUS = 8; // CSS pixels, independent of the renderer's pixel ratio
export const TAP_DURATION = 450; // ms

export function createTapTracker() {
  const pointers = new Set();
  let start = null;

  function down({ pointerId, clientX, clientY, timeStamp, button = 0, isPrimary = true }) {
    pointers.add(pointerId);
    start = pointers.size === 1 && button === 0 && isPrimary
      ? { pointerId, clientX, clientY, timeStamp } : null;
  }

  // A drag never becomes a tap again, even if it ends at its starting point.
  // While this returns true, the camera can ignore small finger movements.
  function move({ pointerId, clientX, clientY }) {
    if (!start || start.pointerId !== pointerId) return false;
    if (Math.hypot(clientX - start.clientX, clientY - start.clientY) <= TAP_RADIUS) return true;
    start = null;
    return false;
  }

  function up(event) {
    pointers.delete(event.pointerId);
    if (!move(event)) return false;
    const duration = event.timeStamp - start.timeStamp;
    start = null;
    return duration >= 0 && duration <= TAP_DURATION;
  }

  function cancel() {
    pointers.clear();
    start = null;
  }

  return { down, move, up, cancel };
}

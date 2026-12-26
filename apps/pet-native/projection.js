import * as THREE from 'three';

// All coordinates match AppKit (bottom left). The pet is a collection of solid
// boxes. Rasterising their projected edges avoids reading back a WebGL texture.
const RES = 96;
const FOOT = 0.16;
const box = new THREE.Box3();
const extents = new THREE.Box3();
const transform = new THREE.Matrix4();
const view = new THREE.Matrix4();
const point = new THREE.Vector3();
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const left = new Float32Array(RES);
const right = new Float32Array(RES);

function addBox(bits, mesh) {
  const { min, max } = mesh.geometry.boundingBox;
  transform.multiplyMatrices(view, mesh.matrixWorld);
  left.fill(RES);
  right.fill(-1);
  for (let i = 0; i < 8; i++) {
    const a = corners[i].set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z)
      .applyMatrix4(transform).addScalar(1).multiplyScalar(RES / 2);
    for (let bit = 1; bit <= 4; bit *= 2) {
      if (!(i & bit)) continue;
      const b = corners[i ^ bit];
      const lo = Math.max(0, Math.floor(Math.min(a.y, b.y)));
      const hi = Math.min(RES - 1, Math.floor(Math.max(a.y, b.y)));
      const slope = (b.x - a.x) / (b.y - a.y || 1);
      for (let y = lo; y <= hi; y++) {
        const x1 = a.x + slope * (Math.max(y, Math.min(a.y, b.y)) - a.y);
        const x2 = b.y === a.y ? b.x : a.x + slope * (Math.min(y + 1, Math.max(a.y, b.y)) - a.y);
        left[y] = Math.min(left[y], x1, x2);
        right[y] = Math.max(right[y], x1, x2);
      }
    }
  }
  for (let y = 0; y < RES; y++) {
    if (right[y] < left[y]) continue;
    const start = Math.max(0, Math.floor(left[y]));
    const end = Math.min(RES - 1, Math.floor(right[y]));
    for (let x = start; x <= end; x++) bits[(y * RES + x) >> 3] |= 1 << (x & 7);
  }
}

export function projectPet(camera, model) {
  const bits = new Uint8Array(RES * RES / 8);
  view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const contacts = [];
  const nose = model.getObjectByName('Nose') ? 'Nose' : 'Muzzle';
  model.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    addBox(bits, mesh);
    if (mesh.name === nose || mesh.name.startsWith('Front leg ')) {
      const paw = mesh.name !== nose;
      point.set(0, paw ? mesh.geometry.boundingBox.min.y + 0.32 : 0, 0)
        .applyMatrix4(mesh.matrixWorld).applyMatrix4(view);
      contacts[paw ? (mesh.name.endsWith('L') ? 0 : 1) : 2] =
        [Math.round((point.x + 1) * 500) / 1000, Math.round((point.y + 1) * 500) / 1000];
    }
  });
  return { type: 'petProjection', size: RES, foot: FOOT, mask: btoa(String.fromCharCode(...bits)), contacts };
}

export function fitDesktop(camera, model, prop, aspect, restHeight) {
  camera.updateMatrixWorld();
  model.updateWorldMatrix(true, true);
  extents.makeEmpty();
  let lowest = Infinity;
  const expand = (mesh) => {
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox;
    lowest = Math.min(lowest, box.copy(bounds).applyMatrix4(mesh.matrixWorld).min.y);
    transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    extents.union(box.copy(bounds).applyMatrix4(transform));
  };
  model.traverseVisible(expand);
  // Only the physical height above ground survives anchoring. Keep the airborne
  // phase of jumps and rolls, even when a forepaw is no longer the lowest point.
  const base = extents.min.y - Math.max(0, lowest) * camera.matrixWorldInverse.elements[5];
  if (prop.visible) {
    prop.updateWorldMatrix(true, true);
    prop.traverseVisible(expand);
  }
  const { min, max } = extents;
  const height = Math.max(restHeight, (max.x - min.x) / (aspect * 0.94), (max.y - base) / (1 - FOOT - 0.045));
  const width = height * aspect;
  const x = THREE.MathUtils.clamp(0, max.x - width * 0.47, min.x + width * 0.47);
  camera.left = x - width / 2;
  camera.right = x + width / 2;
  camera.bottom = base - height * FOOT;
  camera.top = camera.bottom + height;
  camera.updateProjectionMatrix();
}

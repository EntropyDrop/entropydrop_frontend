import * as THREE from 'three';

const v = () => new THREE.Vector3();

// Non-uniform rig scales can shear the mesh. Use the transformed
// half-edges directly, without losing the tilt by taking a world AABB.
export function bodyBox(mesh) {
  const { width,height,depth } = mesh.geometry.parameters;
  const lengths = [width/2,height/2,depth/2];
  const chain = [];
  for (let node = mesh; node.name !== 'BodyRig'; node = node.parent) chain.unshift(node);
  const matrix = new THREE.Matrix4();
  const center = v(), axes = [v(),v(),v()];
  return {
    mesh,center,axes,
    update() {
      matrix.identity();
      for (const node of chain) {
        node.updateMatrix();
        matrix.multiply(node.matrix);
      }
      center.setFromMatrixPosition(matrix);
      axes.forEach((edge,i) => edge.setFromMatrixColumn(matrix,i).multiplyScalar(lengths[i]));
    },
  };
}

function radius(a,n) {
  return Math.abs(a[0].dot(n)) + Math.abs(a[1].dot(n)) + Math.abs(a[2].dot(n));
}

// Slide the moving box along one axis of BodyRig. Intersect the intervals
// allowed by all 15 separating axes to find first contact from the positive end.
export function contactOffset(box, moving, p, axis, delta, direction) {
  delta.subVectors(box.center,p);
  let lo = -Infinity, hi = Infinity;
  function constrain(a,b) {
    axis.crossVectors(a,b);
    const d = delta.dot(axis);
    const r = radius(box.axes,axis) + radius(moving,axis);
    if (Math.abs(axis[direction]) < 1e-8) {
      if (Math.abs(d) > r+1e-7) hi = -Infinity;
    } else {
      const center = d/axis[direction], extent = Math.abs(r/axis[direction]);
      lo = Math.max(lo,center-extent);
      hi = Math.min(hi,center+extent);
    }
  }
  for (let i=0;i<3;i++) {
    const j = (i+1)%3;
    constrain(moving[i],moving[j]);
    constrain(box.axes[i],box.axes[j]);
    for (const edge of box.axes) constrain(edge,moving[i]);
  }
  return hi < lo ? -Infinity : hi;
}

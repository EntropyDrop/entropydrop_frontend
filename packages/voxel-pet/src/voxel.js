import * as THREE from 'three';

const SHAPE = ['preset','ears','face','head','cheeks','body','tail','muzzle','bodyScale','legScale','fur','accessory','faceStyle','earStyle','headHeight','bodyLength'];
const OPTIONAL_PAINT = ['marks', 'markingMap', 'bellyColor', 'pawColor', 'backColor', 'muzzleColor', 'cheekColor', 'calicoFace'];

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return keysA.length === keysB.length && keysA.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]));
}

// Palette changes redraw existing atlas canvases. No new GPU resources, mixer
// binding, rig reset or frame of simulation is needed to refresh the colours.
export function repaint(model, options, build) {
  if (!model || SHAPE.some(key => options[key] !== model.userData[key])) return false;
  const unchanged = Object.keys(options).every(key => sameValue(options[key], model.userData[key])) &&
    OPTIONAL_PAINT.every(key => sameValue(options[key] ?? null, model.userData[key] ?? null));
  if (!unchanged) {
    build(options, { paintOn:model });
    for (const [key, value] of Object.entries(options)) {
      model.userData[key] = value && typeof value === 'object' ? structuredClone(value) : value;
    }
    for (const key of OPTIONAL_PAINT) {
      const value = options[key];
      if (!value || (typeof value === 'object' && !Object.keys(value).length)) delete model.userData[key];
    }
  }
  return true;
}

function texture(geometry, [width, height, depth], paint, existing) {
  const faces = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];
  const tileWidth = Math.max(width, depth) + 2;
  const tileHeight = Math.max(height, depth) + 2;
  const canvas = existing?.image ?? document.createElement('canvas');
  if (!existing) {
    canvas.width = tileWidth * 3;
    canvas.height = tileHeight * 2;
  }
  const ctx = canvas.getContext('2d');
  const uv = geometry.attributes.uv;

  for (const [side, [cols, rows]] of faces.entries()) {
    const left = (side % 3) * tileWidth + 1;
    const top = Math.floor(side / 3) * tileHeight + 1;
    for (let y = -1; y <= rows; y++) {
      for (let x = -1; x <= cols; x++) {
        const tx = Math.max(0, Math.min(cols - 1, x));
        const ty = Math.max(0, Math.min(rows - 1, y));
        ctx.fillStyle = paint(side, tx, ty, cols, rows);
        ctx.fillRect(left + x, top + y, 1, 1);
      }
    }
    if (existing) continue;
    for (let index = side * 4; index < side * 4 + 4; index++) {
      uv.setXY(
        index,
        (left + uv.getX(index) * cols) / canvas.width,
        1 - (top + (1 - uv.getY(index)) * rows) / canvas.height,
      );
    }
  }

  if (existing) {
    existing.needsUpdate = true;
    return existing;
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  map.anisotropy = 1;
  return map;
}

export function createVoxelParts(live) {
  function box(name, size, [x, bottom, back], paint, parent, scale) {
    if (live) {
      const mesh = live.getObjectByName(name);
      texture(mesh.geometry, size, paint, mesh.material.map);
      return mesh;
    }
    const geometry = new THREE.BoxGeometry(...size);
    const map = texture(geometry, size, paint);
    const material = new THREE.MeshStandardMaterial({
      map,
      roughness: 1,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    const sy = scale ? scale[1] : 1;
    const sz = scale ? scale[2] : 1;
    if (scale) mesh.scale.set(...scale);
    mesh.position.set(x, bottom + (size[1] * sy) / 2, back + (size[2] * sz) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function joint(name, position, parent) {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(...position);
    pivot.userData.restPos = [...position];
    parent.add(pivot);
    return pivot;
  }

  // Only round the number of texels. Physical size, attachment points and rig
  // use the same unrounded dimensions, even on very short legs.
  function fittedBox(name, dimensions, origin, paint, parent) {
    const size = dimensions.map((v) => Math.max(1, Math.round(v)));
    return box(name, size, origin, paint, parent, dimensions.map((v, i) => v / size[i]));
  }

  // Keep the full-width hinge at -Z and narrow the free end of a folded
  // ear. The original box still bounds the flap for pose and contact probes.
  function taperEar(mesh, endWidth, offset) {
    if (live) return;
    const { geometry } = mesh;
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) > 0) p.setX(i, p.getX(i) * endWidth + offset * geometry.parameters.width);
    }
    geometry.computeVertexNormals();
  }

  return { box, fittedBox, joint, taperEar };
}

import type { CrossSection, Manifold, ManifoldToplevel, Mat4, Vec3 } from 'manifold-3d';
import * as THREE from 'three';
import type { MaterialToken } from '../types/index.js';
import { MODEL_MM_PER_UNIT } from '../../../shared/assemblySettings.js';
import { CUT_SURFACE_COLOR } from './tokens.js';

interface Plane { normal: THREE.Vector3; offset: number }
interface Edge { a: THREE.Vector3; b: THREE.Vector3; inward: THREE.Vector3; wall: Plane; topA: THREE.Vector3; topB: THREE.Vector3; distance: number }
interface CornerEnd { root: THREE.Vector3; top: THREE.Vector3; inward: THREE.Vector3; wall: Plane; core: Plane; cap: Plane; distance: number }
const EPSILON = 1e-5;
const OPEN_MARGIN = EPSILON * 40;
const SUPPORT_RADIUS = 0.2 / MODEL_MM_PER_UNIT;

/** Actual deformed planes include Cute's sloping sides and individual voxel walls. */
function facePlanes(geometries: THREE.BufferGeometry[], tokens?: MaterialToken[], covered = true): Plane[] {
  const planes = new Map<string, Plane>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const geometry of geometries) {
    const positions = geometry.getAttribute('position'), index = geometry.getIndex();
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index?.count ?? positions.count, materialIndex: 0 }];
    for (const group of groups) {
      if (tokens && tokens[group.materialIndex ?? 0]?.stickerCovered !== covered) continue;
      for (let i = group.start; i < group.start + group.count; i += 3) {
        a.fromBufferAttribute(positions, index ? index.getX(i) : i);
        b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
        c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
        const normal = b.sub(a).cross(c.sub(a)).clone();
        if (normal.lengthSq() < 1e-16) continue;
        normal.normalize();
        const offset = normal.dot(a);
        const key = [...normal.toArray(), offset].map(n => Math.round(n / EPSILON)).join(',');
        if (!planes.has(key)) planes.set(key, { normal, offset });
      }
    }
  }
  return [...planes.values()];
}

function contains(contours: number[][][], x: number, y: number): boolean {
  let inside = false;
  for (const contour of contours) for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
    const a = contour[i]!, b = contour[j]!;
    if ((a[1]! > y) !== (b[1]! > y) && x < (b[0]! - a[0]!) * (y - a[1]!) / (b[1]! - a[1]!) + a[0]!) inside = !inside;
  }
  return inside;
}

function intersection(a: Plane, b: Plane, c: Plane): THREE.Vector3 | null {
  const bc = b.normal.clone().cross(c.normal), determinant = a.normal.dot(bc);
  if (Math.abs(determinant) < 1e-8) return null;
  return bc.multiplyScalar(a.offset)
    .add(c.normal.clone().cross(a.normal).multiplyScalar(b.offset))
    .add(a.normal.clone().cross(b.normal).multiplyScalar(c.offset)).divideScalar(determinant);
}

function hullPoints(wasm: ManifoldToplevel, points: THREE.Vector3[]): Manifold {
  // Wrap `{ x, y, z }` objects in a nested list so manifold-3d routes through
  // `pushVec3` regardless of JS realm (`instanceof Array` fails inside Node vm).
  const coords = points.map(v => ({ x: v.x, y: v.y, z: v.z }));
  return wasm.Manifold.hull([coords] as unknown as readonly Vec3[]);
}

/**
 * Build triangular bevel cutters: the inset foot connects directly to the
 * original outer surface edge. Every generator is a straight line and reaches
 * the actual cap plane; there is no flat pocket ceiling or retained cap lip.
 * Only boundaries next to exposed core are bevelled. Downward-facing walls
 * keep their original plane for print supports. The part's local +Z is up in
 * the print layout, so this check precedes the assembly pose.
 * Neighboring voxels share one contour; narrow components retain a printable root.
 * The caller owns the tool; temporary WASM objects are released here.
 */
export function buildStickerClearanceTool(
  wasm: ManifoldToplevel,
  block: THREE.BufferGeometry,
  decor: THREE.BufferGeometry[],
  tokens: MaterialToken[],
  coreSolid: Manifold,
  decorSolid: Manifold,
  clearance: number,
): Manifold | null {
  const owned = new Set<{ delete(): void }>();
  const keep = <T extends { delete(): void }>(value: T): T => { owned.add(value); return value; };
  const release = (value: { delete(): void }): void => {
    if (owned.delete(value)) value.delete();
  };
  const supportedDistance = (region: CrossSection) => {
    const fullOffset = keep(region.offset(-clearance - SUPPORT_RADIUS, 'Miter', 2));
    const fullArea = fullOffset.area();
    release(fullOffset);
    if (fullArea > EPSILON) return clearance;
    let low = 0, high = clearance + SUPPORT_RADIUS;
    for (let i = 0; i < 10; i++) {
      const middle = (low + high) / 2;
      const stepOffset = keep(region.offset(-middle, 'Miter', 2));
      const area = stepOffset.area();
      release(stepOffset);
      if (area > EPSILON) low = middle;
      else high = middle;
    }
    return Math.min(clearance, Math.max(0, low - SUPPORT_RADIUS));
  };
  try {
    const caps = facePlanes(decor, tokens), walls = facePlanes(decor, tokens, false), coreFaces = facePlanes([block]);
    const cuts: Manifold[] = [];
    const cornerEnds: CornerEnd[] = [];
    for (const { normal, offset: coreOffset } of coreFaces) {
      // Float32 Cute vertices are only approximately coplanar. Keep the cut
      // above their numerical tolerance so exposed core colors are untouched.
      const offset = coreOffset + EPSILON * 4;
      const cap = caps.reduce<Plane | null>((best, plane) => plane.normal.dot(normal) > Math.max(0.95, best?.normal.dot(normal) ?? 0) ? plane : best, null);
      if (!cap) continue;
      const axis = Math.abs(normal.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const u = axis.cross(normal).normalize(), v = normal.clone().cross(u);
      const frame = new THREE.Matrix4().makeBasis(u, v, normal).setPosition(normal.clone().multiplyScalar(offset));
      const inverse = frame.clone().invert().toArray() as Mat4;
      const localCore = keep(coreSolid.transform(inverse)), localDecor = keep(decorSolid.transform(inverse));
      const face = keep(localCore.slice(-EPSILON * 8)), footprint = keep(localDecor.slice(EPSILON));
      if (footprint.area() < EPSILON) continue;
      const exposed = keep(face.subtract(footprint));
      if (exposed.area() < EPSILON) continue;
      const exposedContours = exposed.toPolygons();
      const onCore = keep(footprint.intersect(face));
      const fullComponents = footprint.decompose().map(keep);
      const onCoreComponents = onCore.decompose().map(keep);
      for (const component of onCoreComponents) {
        // A wrapping voxel may touch each face in a very narrow strip. Along
        // the shared core edge its support continues onto the adjacent face;
        // across that edge we must still preserve the small attachment strip.
        const support = fullComponents.find(full => {
          const overlap = keep(full.intersect(component));
          const area = overlap.area();
          release(overlap);
          return area > EPSILON;
        }) ?? component;
        const faceDistance = supportedDistance(component), wrappingDistance = supportedDistance(support);
        if (Math.max(faceDistance, wrappingDistance) < EPSILON) continue;
        for (const contour of component.toPolygons()) {
          const edges: Array<Edge | null> = [];
          for (let i = 0; i < contour.length; i++) {
            const a2 = contour[i]!, b2 = contour[(i + 1) % contour.length]!;
            const dx = b2[0] - a2[0], dy = b2[1] - a2[1], length = Math.hypot(dx, dy);
            if (length < EPSILON) { edges.push(null); continue; }
            const nx = -dy / length, ny = dx / length, mx = (a2[0] + b2[0]) / 2, my = (a2[1] + b2[1]) / 2;
            const side = contains(exposedContours, mx + nx * EPSILON * 10, my + ny * EPSILON * 10) ? -1
              : contains(exposedContours, mx - nx * EPSILON * 10, my - ny * EPSILON * 10) ? 1 : 0;
            if (!side) { edges.push(null); continue; }
            const a = new THREE.Vector3(a2[0], a2[1], 0).applyMatrix4(frame);
            const b = new THREE.Vector3(b2[0], b2[1], 0).applyMatrix4(frame);
            const wall = walls.find(plane => Math.abs(plane.normal.dot(normal)) < .95
              && Math.abs(plane.normal.dot(a) - plane.offset) < EPSILON * 20
              && Math.abs(plane.normal.dot(b) - plane.offset) < EPSILON * 20);
            if (!wall) { edges.push(null); continue; }
            const direction = normal.clone().addScaledVector(wall.normal, -normal.dot(wall.normal));
            const denominator = cap.normal.dot(direction);
            if (denominator < EPSILON) { edges.push(null); continue; }
            const top = (point: THREE.Vector3) => point.clone().addScaledVector(direction, (cap.offset - cap.normal.dot(point)) / denominator);
            const inward = u.clone().multiplyScalar(nx * side).addScaledVector(v, ny * side);
            // Different voxels can contribute opposing normals on the same
            // plane. Orient the wall away from the occupied contour first.
            const outwardZ = wall.normal.dot(inward) > 0 ? -wall.normal.z : wall.normal.z;
            if (outwardZ < -EPSILON) {
              // Keep the wall for intersecting with adjacent bevels at the cap.
              edges.push({ a, b, wall, topA: top(a), topB: top(b), inward, distance: 0 });
              continue;
            }
            const wraps = coreFaces.some(other => Math.abs(other.normal.dot(normal)) < .95
              && Math.abs(other.normal.dot(inward)) < 1e-5
              && Math.min(Math.abs(other.normal.dot(a) - other.offset), Math.abs(other.normal.dot(b) - other.offset)) < EPSILON * 20);
            const distance = wraps ? wrappingDistance : faceDistance;
            if (distance < EPSILON) { edges.push(null); continue; }
            edges.push({ a, b, wall, topA: top(a), topB: top(b), inward, distance });
          }
          // Adjacent walls meet at the true outer corner. This matters on
          // Cute top/bottom faces where the outer contour is narrower/wider.
          for (let i = 0; i < edges.length; i++) {
            const previous = edges[(i + edges.length - 1) % edges.length], next = edges[i];
            if (!previous || !next) continue;
            if (Math.abs(previous.inward.dot(next.inward)) > 1 - 1e-6) continue;
            const corner = intersection(previous.wall, next.wall, cap);
            const maxTravel = 2 * Math.max(previous.topB.distanceTo(previous.b), next.topA.distanceTo(next.a)) + EPSILON * 100;
            if (corner && corner.distanceTo(next.a) <= maxTravel) { previous.topB = corner; next.topA = corner; }
          }
          for (let i = 0; i < edges.length; i++) {
            const edge = edges[i];
            if (!edge || edge.distance === 0 || Math.min(edge.topA.clone().sub(edge.a).dot(normal), edge.topB.clone().sub(edge.b).dot(normal)) < EPSILON) continue;
            // Extend only outside the old wall so nearly coplanar Float32
            // faces open cleanly instead of leaving a sealed internal sliver.
            const { distance } = edge;
            const capInward = edge.inward.clone().addScaledVector(cap.normal, -cap.normal.dot(edge.inward));
            cuts.push(keep(hullPoints(wasm, [
              edge.a, edge.b,
              edge.a.clone().addScaledVector(edge.inward, -OPEN_MARGIN), edge.b.clone().addScaledVector(edge.inward, -OPEN_MARGIN),
              edge.a.clone().addScaledVector(edge.inward, distance), edge.b.clone().addScaledVector(edge.inward, distance),
              edge.topA, edge.topB,
              edge.topA.clone().addScaledVector(capInward, -OPEN_MARGIN), edge.topB.clone().addScaledVector(capInward, -OPEN_MARGIN),
            ])));
            for (const [root, top] of [[edge.a, edge.topA], [edge.b, edge.topB]] as const) {
              if (coreFaces.some(other => Math.abs(other.normal.dot(normal)) < .95
                && Math.abs(other.normal.dot(root) - other.offset) < EPSILON * 20)) {
                cornerEnds.push({ root, top, inward: edge.inward, wall: edge.wall, core: { normal, offset }, cap, distance });
              }
            }
            const previous = edges[(i + edges.length - 1) % edges.length];
            if (!previous || previous.distance === 0 || previous.topB.distanceTo(edge.topA) > EPSILON * 20) continue;
            const dot = previous.inward.dot(edge.inward), denominator = 1 - dot * dot;
            if (denominator < EPSILON) continue;
            const miter = previous.inward.clone().multiplyScalar(previous.distance - dot * distance)
              .addScaledVector(edge.inward, distance - dot * previous.distance).divideScalar(denominator)
              .clampLength(0, Math.max(distance, previous.distance) * 2);
            const outward = previous.inward.clone().add(edge.inward).normalize().negate();
            const capOutward = outward.clone().addScaledVector(cap.normal, -cap.normal.dot(outward));
            cuts.push(keep(hullPoints(wasm, [
              edge.a, edge.a.clone().addScaledVector(previous.inward, previous.distance),
              edge.a.clone().add(miter), edge.a.clone().addScaledVector(edge.inward, distance), edge.topA,
              edge.a.clone().addScaledVector(outward, OPEN_MARGIN), edge.topA.clone().addScaledVector(capOutward, OPEN_MARGIN),
            ])));
          }
        }
      }
    }
    // Two face bevels stop at the core edge. Join them through the outside
    // quadrant of a wrapping voxel, all the way to its original cap edges.
    // Otherwise a rectangular tab remains between the recessed side walls.
    for (let i = 0; i < cornerEnds.length; i++) for (let j = i + 1; j < cornerEnds.length; j++) {
      const a = cornerEnds[i]!, b = cornerEnds[j]!;
      if (Math.abs(a.core.normal.dot(b.core.normal)) > .95 || a.root.distanceTo(b.root) > EPSILON * 50
        || a.wall.normal.dot(b.wall.normal) < 1 - 1e-6 || Math.abs(a.wall.offset - b.wall.offset) > EPSILON * 20) continue;
      const root = intersection(a.core, b.core, a.wall), top = intersection(a.cap, b.cap, a.wall);
      if (!root || !top || root.distanceTo(top) > 2 * Math.max(a.root.distanceTo(a.top), b.root.distanceTo(b.top)) + EPSILON * 100) continue;
      const inward = a.core.normal.clone().cross(b.core.normal).normalize();
      if (inward.dot(a.inward) < 0) inward.negate();
      const alongA = inward.dot(a.inward), alongB = inward.dot(b.inward);
      if (Math.min(alongA, alongB) < .5) continue;
      const distance = Math.max(a.distance / alongA, b.distance / alongB);
      cuts.push(keep(hullPoints(wasm, [
        root, root.clone().addScaledVector(inward, distance),
        a.root, b.root,
        a.root.clone().addScaledVector(a.inward, a.distance), b.root.clone().addScaledVector(b.inward, b.distance),
        a.top, b.top, top,
        root.clone().addScaledVector(inward, -OPEN_MARGIN),
        a.top.clone().addScaledVector(inward, -OPEN_MARGIN), b.top.clone().addScaledVector(inward, -OPEN_MARGIN),
        top.clone().addScaledVector(inward, -OPEN_MARGIN),
      ])));
    }
    if (!cuts.length) return null;
    const combined = keep(wasm.Manifold.union(cuts));
    const color = new THREE.Color().setRGB(CUT_SURFACE_COLOR[0], CUT_SURFACE_COLOR[1], CUT_SURFACE_COLOR[2], THREE.SRGBColorSpace);
    // Match manifoldCsg's 7 properties: printed RGB + voxel RGB + stickerCoverage (0).
    const tool = keep(combined.setProperties(7, (properties: number[]) => {
      properties[0] = color.r; properties[1] = color.g; properties[2] = color.b;
      properties[3] = color.r; properties[4] = color.g; properties[5] = color.b;
      properties[6] = 0;
    }));
    owned.delete(tool);
    return tool;
  } finally {
    for (const value of [...owned].reverse()) value.delete();
  }
}

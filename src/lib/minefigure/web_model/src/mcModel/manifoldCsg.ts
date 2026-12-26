import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import * as THREE from 'three';
import { getManifold } from '../manifoldRuntime.js';
import type { MaterialToken } from '../types/index.js';
import type { CutterWithToken } from './csg.js';
import { CUT_TOKEN } from './tokens.js';
import { buildStickerClearanceTool } from './stickerClearance.js';

/** Keep material seams as property vertices, while welding their topology. */
function toSolid(wasm: ManifoldToplevel, geometry: THREE.BufferGeometry, tokens: MaterialToken[]): Manifold {
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const voxelColor = geometry.getAttribute('voxelColor');
  const coverage = geometry.getAttribute('stickerCoverage');
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const materials = new Uint32Array(count / 3);
  for (const group of geometry.groups) {
    materials.fill(group.materialIndex ?? 0, group.start / 3, Math.min(count, group.start + group.count) / 3);
  }
  // XYZ + printed RGB + voxel RGB + sticker coverage (10 channels).
  const properties = new Float32Array(count * 10);
  const triangles = new Uint32Array(count);
  const skinColor = new THREE.Color();
  const wallColor = new THREE.Color();
  for (let corner = 0; corner < count; corner++) {
    const vertex = index ? index.getX(corner) : corner;
    const offset = corner * 10;
    properties[offset] = position.getX(vertex);
    properties[offset + 1] = position.getY(vertex);
    properties[offset + 2] = position.getZ(vertex);
    const token = tokens[materials[Math.floor(corner / 3)]] ?? CUT_TOKEN;
    if (!color) skinColor.setRGB(token.color[0] ?? 0, token.color[1] ?? 0, token.color[2] ?? 0, THREE.SRGBColorSpace);
    properties[offset + 3] = color ? color.getX(vertex) : skinColor.r;
    properties[offset + 4] = color ? color.getY(vertex) : skinColor.g;
    properties[offset + 5] = color ? color.getZ(vertex) : skinColor.b;
    if (token.voxelColor) wallColor.setRGB(token.voxelColor[0] ?? 0, token.voxelColor[1] ?? 0, token.voxelColor[2] ?? 0, THREE.SRGBColorSpace);
    properties[offset + 6] = voxelColor ? voxelColor.getX(vertex) : token.voxelColor ? wallColor.r : properties[offset + 3];
    properties[offset + 7] = voxelColor ? voxelColor.getY(vertex) : token.voxelColor ? wallColor.g : properties[offset + 4];
    properties[offset + 8] = voxelColor ? voxelColor.getZ(vertex) : token.voxelColor ? wallColor.b : properties[offset + 5];
    properties[offset + 9] = coverage ? coverage.getX(vertex) : token.stickerCovered === false ? 0 : 1;
    triangles[corner] = corner;
  }
  const mesh = new wasm.Mesh({
    numProp: 10,
    vertProperties: properties,
    triVerts: triangles,
    // Preserve pixel/material boundaries through coplanar simplification.
    faceID: materials,
    tolerance: 1e-6,
  });
  mesh.merge();
  return wasm.Manifold.ofMesh(mesh);
}

function requireValid(solid: Manifold, stage: string): void {
  const status = solid.status();
  if (status !== 'NoError') throw new Error(`${stage}失败：${status}`);
}

function toGeometry(solid: Manifold): THREE.BufferGeometry | null {
  const mesh = solid.getMesh();
  if (!mesh.triVerts.length) return null;
  const positions = new Float32Array(mesh.triVerts.length * 3);
  const colors = new Float32Array(positions.length);
  const voxelColors = new Float32Array(positions.length);
  const coverage = new Float32Array(mesh.triVerts.length);
  for (let i = 0; i < mesh.triVerts.length; i++) {
    const source = mesh.triVerts[i] * mesh.numProp;
    positions.set(mesh.vertProperties.subarray(source, source + 3), i * 3);
    colors.set(mesh.vertProperties.subarray(source + 3, source + 6), i * 3);
    voxelColors.set(mesh.vertProperties.subarray(source + 6, source + 9), i * 3);
    coverage[i] = mesh.vertProperties[source + 9];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (voxelColors.some((value, index) => value !== colors[index])) {
    geometry.setAttribute('voxelColor', new THREE.BufferAttribute(voxelColors, 3));
  }
  geometry.setAttribute('stickerCoverage', new THREE.BufferAttribute(coverage, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** Yield between heavy CSG stages without background timer clamping. */
export async function yieldToEventLoop(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (typeof MessageChannel !== 'undefined') {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  } else if (typeof setTimeout === 'function') {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  } else {
    await Promise.resolve();
  }
  signal?.throwIfAborted();
}

/**
 * Union closed skin solids before subtracting sockets. Concatenating overlapping
 * cube shells is not a Boolean union and leaves ambiguous faces at the rim.
 * Input geometries remain owned by the caller; every WASM solid is released.
 */
export async function buildClosedPartGeometry(
  block: THREE.BufferGeometry,
  decor: THREE.BufferGeometry[] | undefined,
  tokens: MaterialToken[],
  cutters: CutterWithToken[],
  stickerAssemblyClearance = 0,
  signal?: AbortSignal,
): Promise<THREE.BufferGeometry | null> {
  signal?.throwIfAborted();
  const wasm = await getManifold();
  signal?.throwIfAborted();
  const owned = new Set<Manifold>();
  const keep = (solid: Manifold) => { owned.add(solid); return solid; };
  const release = (solid: Manifold) => { if (owned.delete(solid)) solid.delete(); };
  try {
    const inputs = [block, ...(decor ?? [])].map(geometry => {
      const solid = keep(toSolid(wasm, geometry, tokens));
      requireValid(solid, '实体构建');
      return solid;
    });
    signal?.throwIfAborted();
    let solid = keep(wasm.Manifold.union(inputs));
    requireValid(solid, '皮肤实体合并');
    const tools: Manifold[] = [];
    for (const cutter of cutters) {
      signal?.throwIfAborted();
      const tool = keep(toSolid(wasm, cutter.geometry, [cutter.token ?? CUT_TOKEN]));
      tools.push(tool);
      requireValid(tool, '切割体构建');
      solid = keep(solid.subtract(tool));
      requireValid(solid, cutter.label ?? '布尔切割');
    }
    if (cutters.length > 0) await yieldToEventLoop(signal);
    if (stickerAssemblyClearance > 0 && decor?.length) {
      let core = inputs[0]!, outer = keep(wasm.Manifold.union(inputs.slice(1)));
      // Locate recesses and retain supports on the actual socket/split result.
      // Otherwise a later socket can remove a narrow voxel's only support.
      for (const tool of tools) {
        signal?.throwIfAborted();
        core = keep(core.subtract(tool));
        outer = keep(outer.subtract(tool));
      }
      // Negative-volume shells enclose cavities, not separate pieces of plastic.
      const countComponents = (value: Manifold) => {
        const components = value.decompose().map(keep);
        const count = components.filter(component => component.volume() > 1e-8).length;
        for (const component of components) release(component);
        return count;
      };
      const originalCount = countComponents(solid);
      // Reduce the bevel itself when sockets leave an unusually small foot.
      for (let attempt = 0; attempt < 7; attempt++) {
        await yieldToEventLoop(signal);
        const relief = buildStickerClearanceTool(wasm, block, decor, tokens, core, outer, stickerAssemblyClearance / 2 ** attempt);
        if (!relief) break;
        keep(relief);
        requireValid(relief, '贴纸装配容错斜面');
        signal?.throwIfAborted();
        const recessed = keep(solid.subtract(relief));
        requireValid(recessed, '贴纸装配容错');
        const recessedCount = countComponents(recessed);
        release(relief);
        if (recessedCount <= originalCount) { solid = recessed; break; }
        release(recessed);
        if (attempt === 6) {
          throw new Error('贴纸装配容错斜面会使细小体素断开，请减小容错值');
        }
      }
    }
    signal?.throwIfAborted();
    return toGeometry(solid);
  } finally {
    for (const solid of [...owned].reverse()) solid.delete();
  }
}

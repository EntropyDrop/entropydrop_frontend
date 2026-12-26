import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Icon } from '@iconify/react';
import { Link } from 'react-router-dom';
import { generateNeonNexus, NEXUS_DEFAULTS } from './terrainLab/neonNexus';
import type { NexusConfig } from './terrainLab/neonNexus';
import neonNexusSource from './terrainLab/neonNexus.ts?raw';
import { generateCopperMetropolis, METROPOLIS_DEFAULTS } from './terrainLab/copperMetropolis';
import type { MetropolisConfig } from './terrainLab/copperMetropolis';
import copperMetropolisSource from './terrainLab/copperMetropolis.ts?raw';
import { generateNeonRain, NEON_RAIN_DEFAULTS } from './terrainLab/neonRain';
import type { NeonRainConfig } from './terrainLab/neonRain';
import neonRainSource from './terrainLab/neonRain.ts?raw';
import { generateBrutalistDusk, BRUTALIST_DUSK_DEFAULTS } from './terrainLab/brutalistDusk';
import type { BrutalistDuskConfig } from './terrainLab/brutalistDusk';
import brutalistDuskSource from './terrainLab/brutalistDusk.ts?raw';
import { createConcreteMaterial, createDuskSky } from './terrainLab/brutalistLook';
import { generateAetherArchipelago, AETHER_DEFAULTS } from './terrainLab/aetherArchipelago';
import type { AetherConfig } from './terrainLab/aetherArchipelago';
import aetherSource from './terrainLab/aetherArchipelago.ts?raw';
import { createAetherMaterial, createAetherSky } from './terrainLab/aetherLook';
import { generateAstralFoundry, FOUNDRY_DEFAULTS } from './terrainLab/astralFoundry';
import type { FoundryConfig } from './terrainLab/astralFoundry';
import foundrySource from './terrainLab/astralFoundry.ts?raw';
import { createFoundryMaterial, createAstralSky } from './terrainLab/astralLook';
import { generateTitanCanyon, CANYON_DEFAULTS } from './terrainLab/titanCanyon';
import type { CanyonConfig } from './terrainLab/titanCanyon';
import canyonSource from './terrainLab/titanCanyon.ts?raw';
import { createCanyonMaterial, createCanyonSky } from './terrainLab/canyonLook';
import { generateColossusHarbor, HARBOR_DEFAULTS } from './terrainLab/colossusHarbor';
import type { HarborConfig } from './terrainLab/colossusHarbor';
import harborSource from './terrainLab/colossusHarbor.ts?raw';
import { createHarborMaterial, createHarborSky } from './terrainLab/harborLook';
import { generateVerdantHyperloop, HYPERLOOP_DEFAULTS, HYPERLOOP_SUN } from './terrainLab/verdantHyperloop';
import type { HyperloopConfig } from './terrainLab/verdantHyperloop';
import hyperloopSource from './terrainLab/verdantHyperloop.ts?raw';
import { createHyperloopMaterial, createHyperloopSky } from './terrainLab/hyperloopLook';
import { generateSunsetConduit, CONDUIT_DEFAULTS, CONDUIT_SUN } from './terrainLab/sunsetConduit';
import type { ConduitConfig } from './terrainLab/sunsetConduit';
import conduitSource from './terrainLab/sunsetConduit.ts?raw';
import { createConduitMaterial, createConduitSky } from './terrainLab/conduitLook';
import { generateAeroglassValley, AEROGLASS_DEFAULTS, AEROGLASS_SUN } from './terrainLab/aeroglassValley';
import type { AeroglassConfig } from './terrainLab/aeroglassValley';
import aeroglassSource from './terrainLab/aeroglassValley.ts?raw';
import {
  createAeroglassNormalMaterial,
  createAeroglassTranslucentMaterial,
  createAeroglassEmissiveMaterial,
  createAeroglassSky,
} from './terrainLab/aeroglassLook';
import { generateSkyweaveInterchange, WEAVE_DEFAULTS, SKYWEAVE_SUN, SKYWEAVE_WORLD_X, SKYWEAVE_WORLD_Z, wrapSkyweaveX, wrapSkyweaveZ } from './terrainLab/skyweaveInterchange';
import type { WeaveConfig } from './terrainLab/skyweaveInterchange';
import skyweaveSource from './terrainLab/skyweaveInterchange.ts?raw';
import { createSkyweaveNormalMaterial, createSkyweaveSky } from './terrainLab/skyweaveLook';

/** SSAOPass wrapper that excludes translucent voxel meshes from the depth/normal AO pass
 * so glass tubes, biodomes and crystal facades never pick up dark opaque-AO smudges. */
class OpaqueSSAOPass extends SSAOPass {
  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime?: number,
    maskActive?: boolean,
  ) {
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse(obj => {
      if (obj.visible && obj.userData?.voxelTranslucent) {
        obj.visible = false;
        hidden.push(obj);
      }
    });
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime ?? 0, maskActive ?? false);
    } finally {
      for (const obj of hidden) obj.visible = true;
    }
  }

  override dispose() {
    super.dispose();
    this.ssaoMaterial?.dispose();
    this.noiseTexture?.dispose();
  }
}

const CUBE_FACES: ReadonlyArray<{
  dir: [number, number, number];
  corners: ReadonlyArray<[number, number, number]>;
}> = [
  { dir: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

interface SolidMicroBrickIndex {
  brickMap: Map<number, number>;
  bricks: Uint16Array[];
}

/** Writes quad vertices directly into GPU-ready arrays to limit peak rebuild memory. */
class VoxelMeshData {
  private count = 0;
  private positions = new Float32Array(4096 * 3);
  private normals = new Int8Array(4096 * 3);
  private colors = new Float32Array(4096 * 3);
  private opacities: Float32Array | null;

  constructor(translucent: boolean) {
    this.opacities = translucent ? new Float32Array(4096) : null;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, opacity = 1) {
    const i = this.count * 3;
    if (i === this.positions.length) this.grow();
    this.positions[i] = x;
    this.positions[i + 1] = y;
    this.positions[i + 2] = z;
    this.normals[i] = nx * 127;
    this.normals[i + 1] = ny * 127;
    this.normals[i + 2] = nz * 127;
    this.colors[i] = r;
    this.colors[i + 1] = g;
    this.colors[i + 2] = b;
    if (this.opacities) this.opacities[this.count] = opacity;
    this.count++;
  }

  private grow() {
    const capacity = Math.ceil(this.count * 1.5);
    const positions = new Float32Array(capacity * 3);
    positions.set(this.positions);
    this.positions = positions;
    const normals = new Int8Array(capacity * 3);
    normals.set(this.normals);
    this.normals = normals;
    const colors = new Float32Array(capacity * 3);
    colors.set(this.colors);
    this.colors = colors;
    if (this.opacities) {
      const opacities = new Float32Array(capacity);
      opacities.set(this.opacities);
      this.opacities = opacities;
    }
  }

  geometry() {
    if (this.count === 0) return null;
    const size = this.count * 3;
    const indices = this.count <= 65535 ? new Uint16Array(this.count * 1.5) : new Uint32Array(this.count * 1.5);
    for (let v = 0, i = 0; v < this.count; v += 4, i += 6) {
      indices[i] = v;
      indices[i + 1] = v + 1;
      indices[i + 2] = v + 2;
      indices[i + 3] = v;
      indices[i + 4] = v + 2;
      indices[i + 5] = v + 3;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions.subarray(0, size), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals.subarray(0, size), 3, true));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors.subarray(0, size), 3));
    if (this.opacities) geometry.setAttribute('aOpacity', new THREE.BufferAttribute(this.opacities.subarray(0, this.count), 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
  }
}

/** Builds a face-culled, 2D-greedy-merged BufferGeometry for translucent voxels (1m and 0.125m)
 * carrying linear RGB vertex colors and Space per-voxel opacity ((100 - transparency) / 100)
 * in attribute `aOpacity`. Uses an 8x8x8 macro-brick Uint16 palette grid for 0.125m glass cubes
 * so crystal sky-tubes, noise barriers and balustrades cull internal seams against both
 * translucent and opaque 1m/0.125m neighbors and merge coplanar faces cleanly. */
function buildTranslucentVoxelGeometry(
  translucentVoxels: TerrainVoxel[],
  opaqueVoxels: TerrainVoxel[],
  step: number,
  sharedSolidMicros?: SolidMicroBrickIndex | null,
): THREE.BufferGeometry | null {
  if (translucentVoxels.length === 0) return null;
  const pack1 = (x: number, y: number, z: number) => (x + 2048) + (z + 2048) * 4096 + (y + 16) * 16777216;

  const occupied1 = new Set<number>();
  for (let i = 0; i < opaqueVoxels.length; i++) {
    const v = opaqueVoxels[i];
    if ((v.sizeX ?? step) === 1) {
      occupied1.add(pack1(Math.round(v.x - 0.5), Math.round(v.y), Math.round(v.z - 0.5)));
    }
  }

  // Palette keyed by (color << 8) | transparency -> 1-based Uint16 ID for 0.125m translucent bricks.
  const matToId = new Map<number, number>();
  const matR: number[] = [0];
  const matG: number[] = [0];
  const matB: number[] = [0];
  const matA: number[] = [0];
  const tmpColor = new THREE.Color();

  const unitGlass: TerrainVoxel[] = [];
  const brickMap = new Map<number, number>();
  const bricks: Uint16Array[] = [];
  const brickBx: number[] = [];
  const brickBy: number[] = [];
  const brickBz: number[] = [];

  for (let i = 0; i < translucentVoxels.length; i++) {
    const v = translucentVoxels[i];
    const sx = v.sizeX ?? step;
    const sy = v.sizeY ?? 1;
    const sz = v.sizeZ ?? step;
    if (sx === 0.125 && sy === 0.125 && sz === 0.125) {
      const transparency = Math.max(1, Math.min(100, Math.round(v.transparency ?? 60)));
      const opacity = (100 - transparency) / 100;
      if (opacity <= 0.001) continue;
      const gx = Math.round((v.x - 0.0625) * 8);
      const gy = Math.round(v.y * 8);
      const gz = Math.round((v.z - 0.0625) * 8);
      const bx = gx >> 3, by = gy >> 3, bz = gz >> 3;
      const bKey = pack1(bx, by, bz);
      let bIdx = brickMap.get(bKey);
      let brick: Uint16Array;
      if (bIdx === undefined) {
        bIdx = bricks.length;
        brickMap.set(bKey, bIdx);
        brick = new Uint16Array(512);
        bricks.push(brick);
        brickBx.push(bx);
        brickBy.push(by);
        brickBz.push(bz);
      } else {
        brick = bricks[bIdx];
      }
      const mKey = v.color * 256 + transparency;
      let mid = matToId.get(mKey);
      if (mid === undefined) {
        mid = matR.length;
        matToId.set(mKey, mid);
        tmpColor.setHex(v.color);
        matR.push(tmpColor.r);
        matG.push(tmpColor.g);
        matB.push(tmpColor.b);
        matA.push(opacity);
      }
      brick[((gy & 7) << 6) | ((gz & 7) << 3) | (gx & 7)] = mid;
    } else {
      if (sx === 1 && sy === 1 && sz === 1) {
        occupied1.add(pack1(Math.round(v.x - 0.5), Math.round(v.y), Math.round(v.z - 0.5)));
      }
      unitGlass.push(v);
    }
  }

  // Reuse the prebuilt solid 0.125m brick index when available (skips scanning millions of solid
  // road micros); otherwise fall back to compact 64-byte bitsets for bricks near glass.
  const solidBrickMap = sharedSolidMicros?.brickMap ?? null;
  const solidBricks = sharedSolidMicros?.bricks ?? null;
  const solidMicroBits = new Map<number, Uint8Array>();
  if (bricks.length > 0 && !solidBrickMap) {
    const nearGlass = new Set<number>();
    for (let bi = 0; bi < bricks.length; bi++) {
      const bx = brickBx[bi], by = brickBy[bi], bz = brickBz[bi];
      nearGlass.add(pack1(bx, by, bz));
      nearGlass.add(pack1(bx + 1, by, bz));
      nearGlass.add(pack1(bx - 1, by, bz));
      nearGlass.add(pack1(bx, by + 1, bz));
      nearGlass.add(pack1(bx, by - 1, bz));
      nearGlass.add(pack1(bx, by, bz + 1));
      nearGlass.add(pack1(bx, by, bz - 1));
    }
    for (let i = 0; i < opaqueVoxels.length; i++) {
      const v = opaqueVoxels[i];
      if (v.sizeX !== 0.125 || v.sizeY !== 0.125 || v.sizeZ !== 0.125) continue;
      const gx = Math.round((v.x - 0.0625) * 8);
      const gy = Math.round(v.y * 8);
      const gz = Math.round((v.z - 0.0625) * 8);
      const bKey = pack1(gx >> 3, gy >> 3, gz >> 3);
      if (!nearGlass.has(bKey)) continue;
      let bits = solidMicroBits.get(bKey);
      if (!bits) {
        bits = new Uint8Array(64);
        solidMicroBits.set(bKey, bits);
      }
      const slot = ((gy & 7) << 6) | ((gz & 7) << 3) | (gx & 7);
      bits[slot >> 3] |= 1 << (slot & 7);
    }
  }
  const getSolidBrick = (k: number): Uint16Array | null => {
    if (!solidBrickMap || !solidBricks) return null;
    const idx = solidBrickMap.get(k);
    return idx !== undefined ? solidBricks[idx] : null;
  };

  const mesh = new VoxelMeshData(true);

  // 1. Emit 1m / custom translucent blocks.
  for (let i = 0; i < unitGlass.length; i++) {
    const v = unitGlass[i];
    const transparency = Math.max(1, Math.min(100, Math.round(v.transparency ?? 60)));
    const opacity = (100 - transparency) / 100;
    if (opacity <= 0.001) continue;
    const sx = v.sizeX ?? step;
    const sy = v.sizeY ?? 1;
    const sz = v.sizeZ ?? step;
    const x0 = v.x - sx / 2;
    const y0 = v.y;
    const z0 = v.z - sz / 2;
    const isUnit = sx === 1 && sy === 1 && sz === 1;
    const gx = isUnit ? Math.round(x0) : 0;
    const gy = isUnit ? Math.round(y0) : 0;
    const gz = isUnit ? Math.round(z0) : 0;

    tmpColor.setHex(v.color);
    for (const face of CUBE_FACES) {
      const [dx, dy, dz] = face.dir;
      if (isUnit && occupied1.has(pack1(gx + dx, gy + dy, gz + dz))) continue;
      for (const [cx, cy, cz] of face.corners) {
        mesh.vertex(x0 + cx * sx, y0 + cy * sy, z0 + cz * sz, dx, dy, dz, tmpColor.r, tmpColor.g, tmpColor.b, opacity);
      }
    }
  }

  // 2. Emit 2D-greedy-merged 0.125m translucent micro-voxel bricks.
  if (bricks.length > 0) {
    const mask = new Uint16Array(64);
    const M = 0.125;
    const pushQuad = (
      x0: number, y0: number, z0: number,
      x1: number, y1: number, z1: number,
      x2: number, y2: number, z2: number,
      x3: number, y3: number, z3: number,
      nx: number, ny: number, nz: number,
      mid: number,
    ) => {
      const r = matR[mid], g = matG[mid], b = matB[mid], a = matA[mid];
      mesh.vertex(x0, y0, z0, nx, ny, nz, r, g, b, a);
      mesh.vertex(x1, y1, z1, nx, ny, nz, r, g, b, a);
      mesh.vertex(x2, y2, z2, nx, ny, nz, r, g, b, a);
      mesh.vertex(x3, y3, z3, nx, ny, nz, r, g, b, a);
    };

    for (let bi = 0; bi < bricks.length; bi++) {
      const brick = bricks[bi];
      const bx = brickBx[bi], by = brickBy[bi], bz = brickBz[bi];
      const ox = bx * 8, oy = by * 8, oz = bz * 8;
      const selfKey = pack1(bx, by, bz);
      const selfSolid = solidMicroBits.get(selfKey) ?? null;
      const selfSolidU16 = getSolidBrick(selfKey);

      const kPx = pack1(bx + 1, by, bz), kNx = pack1(bx - 1, by, bz);
      const kPy = pack1(bx, by + 1, bz), kNy = pack1(bx, by - 1, bz);
      const kPz = pack1(bx, by, bz + 1), kNz = pack1(bx, by, bz - 1);

      const nbPx = brickMap.get(kPx), nbNx = brickMap.get(kNx);
      const nbPy = brickMap.get(kPy), nbNy = brickMap.get(kNy);
      const nbPz = brickMap.get(kPz), nbNz = brickMap.get(kNz);
      const smPx = solidMicroBits.get(kPx) ?? null, smNx = solidMicroBits.get(kNx) ?? null;
      const smPy = solidMicroBits.get(kPy) ?? null, smNy = solidMicroBits.get(kNy) ?? null;
      const smPz = solidMicroBits.get(kPz) ?? null, smNz = solidMicroBits.get(kNz) ?? null;
      const suPx = getSolidBrick(kPx), suNx = getSolidBrick(kNx);
      const suPy = getSolidBrick(kPy), suNy = getSolidBrick(kNy);
      const suPz = getSolidBrick(kPz), suNz = getSolidBrick(kNz);
      const sPx = occupied1.has(kPx), sNx = occupied1.has(kNx);
      const sPy = occupied1.has(kPy), sNy = occupied1.has(kNy);
      const sPz = occupied1.has(kPz), sNz = occupied1.has(kNz);

      // +X and -X slices (u = lz, v = ly)
      for (let dir = 0; dir < 2; dir++) {
        const pos = dir === 0;
        const nx = pos ? 1 : -1;
        const nbIdx = pos ? nbPx : nbNx;
        const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
        const nbSm = pos ? smPx : smNx;
        const nbSu = pos ? suPx : suNx;
        const nbSolid = pos ? sPx : sNx;
        for (let lx = 0; lx < 8; lx++) {
          const atEdge = pos ? lx === 7 : lx === 0;
          if (atEdge && nbSolid) continue;
          let any = 0;
          for (let ly = 0; ly < 8; ly++) {
            const yOff = ly << 6;
            for (let lz = 0; lz < 8; lz++) {
              const c = brick[yOff | (lz << 3) | lx];
              let out = 0;
              if (c) {
                const nSlot = yOff | (lz << 3) | (atEdge ? (pos ? 0 : 7) : lx + nx);
                const occ = atEdge
                  ? ((nbBrick ? nbBrick[nSlot] : 0) || (nbSu ? nbSu[nSlot] : 0) || (nbSm ? (nbSm[nSlot >> 3] & (1 << (nSlot & 7))) : 0))
                  : (brick[nSlot] || (selfSolidU16 ? selfSolidU16[nSlot] : 0) || (selfSolid ? (selfSolid[nSlot >> 3] & (1 << (nSlot & 7))) : 0));
                if (!occ) { out = c; any = 1; }
              }
              mask[(ly << 3) | lz] = out;
            }
          }
          if (!any) continue;
          const px = (ox + lx + (pos ? 1 : 0)) * M;
          for (let v = 0; v < 8; v++) {
            for (let u = 0; u < 8; u++) {
              const c = mask[(v << 3) | u];
              if (!c) continue;
              let w = 1;
              while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
              let h = 1;
              outer: while (v + h < 8) {
                const row = (v + h) << 3;
                for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
                h++;
              }
              for (let dv = 0; dv < h; dv++) {
                const row = (v + dv) << 3;
                for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
              }
              const z0 = (oz + u) * M, z1 = (oz + u + w) * M;
              const y0 = (oy + v) * M, y1 = (oy + v + h) * M;
              if (pos) pushQuad(px, y0, z1, px, y0, z0, px, y1, z0, px, y1, z1, 1, 0, 0, c);
              else pushQuad(px, y0, z0, px, y0, z1, px, y1, z1, px, y1, z0, -1, 0, 0, c);
            }
          }
        }
      }

      // +Y and -Y slices (u = lx, v = lz)
      for (let dir = 0; dir < 2; dir++) {
        const pos = dir === 0;
        const ny = pos ? 1 : -1;
        const nbIdx = pos ? nbPy : nbNy;
        const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
        const nbSm = pos ? smPy : smNy;
        const nbSu = pos ? suPy : suNy;
        const nbSolid = pos ? sPy : sNy;
        for (let ly = 0; ly < 8; ly++) {
          const atEdge = pos ? ly === 7 : ly === 0;
          if (atEdge && nbSolid) continue;
          const yOff = ly << 6;
          const nyOff = atEdge ? (pos ? 0 : 7 << 6) : (ly + ny) << 6;
          let any = 0;
          for (let lz = 0; lz < 8; lz++) {
            const zOff = lz << 3;
            for (let lx = 0; lx < 8; lx++) {
              const c = brick[yOff | zOff | lx];
              let out = 0;
              if (c) {
                const nSlot = nyOff | zOff | lx;
                const occ = atEdge
                  ? ((nbBrick ? nbBrick[nSlot] : 0) || (nbSu ? nbSu[nSlot] : 0) || (nbSm ? (nbSm[nSlot >> 3] & (1 << (nSlot & 7))) : 0))
                  : (brick[nSlot] || (selfSolidU16 ? selfSolidU16[nSlot] : 0) || (selfSolid ? (selfSolid[nSlot >> 3] & (1 << (nSlot & 7))) : 0));
                if (!occ) { out = c; any = 1; }
              }
              mask[zOff | lx] = out;
            }
          }
          if (!any) continue;
          const py = (oy + ly + (pos ? 1 : 0)) * M;
          for (let v = 0; v < 8; v++) {
            for (let u = 0; u < 8; u++) {
              const c = mask[(v << 3) | u];
              if (!c) continue;
              let w = 1;
              while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
              let h = 1;
              outer: while (v + h < 8) {
                const row = (v + h) << 3;
                for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
                h++;
              }
              for (let dv = 0; dv < h; dv++) {
                const row = (v + dv) << 3;
                for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
              }
              const x0 = (ox + u) * M, x1 = (ox + u + w) * M;
              const z0 = (oz + v) * M, z1 = (oz + v + h) * M;
              if (pos) pushQuad(x0, py, z1, x1, py, z1, x1, py, z0, x0, py, z0, 0, 1, 0, c);
              else pushQuad(x0, py, z0, x1, py, z0, x1, py, z1, x0, py, z1, 0, -1, 0, c);
            }
          }
        }
      }

      // +Z and -Z slices (u = lx, v = ly)
      for (let dir = 0; dir < 2; dir++) {
        const pos = dir === 0;
        const nz = pos ? 1 : -1;
        const nbIdx = pos ? nbPz : nbNz;
        const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
        const nbSm = pos ? smPz : smNz;
        const nbSu = pos ? suPz : suNz;
        const nbSolid = pos ? sPz : sNz;
        for (let lz = 0; lz < 8; lz++) {
          const atEdge = pos ? lz === 7 : lz === 0;
          if (atEdge && nbSolid) continue;
          const zOff = lz << 3;
          const nzOff = atEdge ? (pos ? 0 : 7 << 3) : (lz + nz) << 3;
          let any = 0;
          for (let ly = 0; ly < 8; ly++) {
            const yOff = ly << 6;
            for (let lx = 0; lx < 8; lx++) {
              const c = brick[yOff | zOff | lx];
              let out = 0;
              if (c) {
                const nSlot = yOff | nzOff | lx;
                const occ = atEdge
                  ? ((nbBrick ? nbBrick[nSlot] : 0) || (nbSu ? nbSu[nSlot] : 0) || (nbSm ? (nbSm[nSlot >> 3] & (1 << (nSlot & 7))) : 0))
                  : (brick[nSlot] || (selfSolidU16 ? selfSolidU16[nSlot] : 0) || (selfSolid ? (selfSolid[nSlot >> 3] & (1 << (nSlot & 7))) : 0));
                if (!occ) { out = c; any = 1; }
              }
              mask[(ly << 3) | lx] = out;
            }
          }
          if (!any) continue;
          const pz = (oz + lz + (pos ? 1 : 0)) * M;
          for (let v = 0; v < 8; v++) {
            for (let u = 0; u < 8; u++) {
              const c = mask[(v << 3) | u];
              if (!c) continue;
              let w = 1;
              while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
              let h = 1;
              outer: while (v + h < 8) {
                const row = (v + h) << 3;
                for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
                h++;
              }
              for (let dv = 0; dv < h; dv++) {
                const row = (v + dv) << 3;
                for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
              }
              const x0 = (ox + u) * M, x1 = (ox + u + w) * M;
              const y0 = (oy + v) * M, y1 = (oy + v + h) * M;
              if (pos) pushQuad(x0, y0, pz, x1, y0, pz, x1, y1, pz, x0, y1, pz, 0, 0, 1, c);
              else pushQuad(x1, y0, pz, x0, y0, pz, x0, y1, pz, x1, y1, pz, 0, 0, -1, c);
            }
          }
        }
      }
    }
  }

  return mesh.geometry();
}

/** Builds a face-culled, 2D-greedy-merged BufferGeometry for 0.125m opaque micro-voxels.
 * Uses an 8x8x8 macro-brick Uint16 palette grid (zero per-voxel JS objects / Maps) to
 * cull hidden faces against neighbor 0.125m and 1m solid cubes and merge coplanar
 * same-color rectangles across each brick slice, cutting mesh latency >10x and GPU
 * triangle count by 30-60x while keeping exact 0.125m voxel geometry. */
function buildSolidMicroVoxelGeometry(
  microVoxels: TerrainVoxel[],
  unitOpaqueVoxels: TerrainVoxel[],
): { geometry: THREE.BufferGeometry; index: SolidMicroBrickIndex } | null {
  const count = microVoxels.length;
  if (count === 0) return null;
  const pack1 = (x: number, y: number, z: number) => (x + 2048) + (z + 2048) * 4096 + (y + 16) * 16777216;

  const occupied1 = new Set<number>();
  for (let i = 0; i < unitOpaqueVoxels.length; i++) {
    const v = unitOpaqueVoxels[i];
    if ((v.sizeX ?? 1) === 1) {
      occupied1.add(pack1(Math.round(v.x - 0.5), Math.round(v.y), Math.round(v.z - 0.5)));
    }
  }

  // Palette-encode unique hex colors into 1-based Uint16 IDs (0 = empty) with precomputed linear RGB.
  const colorToId = new Map<number, number>();
  const colR: number[] = [0];
  const colG: number[] = [0];
  const colB: number[] = [0];
  const tmpColor = new THREE.Color();

  // Pack micro-voxels into 8x8x8 macro-bricks indexed by their enclosing 1m cell (bx, by, bz).
  const brickMap = new Map<number, number>();
  const bricks: Uint16Array[] = [];
  const brickBx: number[] = [];
  const brickBy: number[] = [];
  const brickBz: number[] = [];

  for (let i = 0; i < count; i++) {
    const v = microVoxels[i];
    const gx = Math.round((v.x - 0.0625) * 8);
    const gy = Math.round(v.y * 8);
    const gz = Math.round((v.z - 0.0625) * 8);
    const bx = gx >> 3, by = gy >> 3, bz = gz >> 3;
    const bKey = pack1(bx, by, bz);
    let bIdx = brickMap.get(bKey);
    let brick: Uint16Array;
    if (bIdx === undefined) {
      bIdx = bricks.length;
      brickMap.set(bKey, bIdx);
      brick = new Uint16Array(512);
      bricks.push(brick);
      brickBx.push(bx);
      brickBy.push(by);
      brickBz.push(bz);
    } else {
      brick = bricks[bIdx];
    }
    let cid = colorToId.get(v.color);
    if (cid === undefined) {
      cid = colR.length;
      colorToId.set(v.color, cid);
      tmpColor.setHex(v.color);
      colR.push(tmpColor.r);
      colG.push(tmpColor.g);
      colB.push(tmpColor.b);
    }
    brick[((gy & 7) << 6) | ((gz & 7) << 3) | (gx & 7)] = cid;
  }

  const mesh = new VoxelMeshData(false);
  const mask = new Uint16Array(64);
  const M = 0.125;

  const pushQuad = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    nx: number, ny: number, nz: number,
    cid: number,
  ) => {
    const r = colR[cid], g = colG[cid], b = colB[cid];
    mesh.vertex(x0, y0, z0, nx, ny, nz, r, g, b);
    mesh.vertex(x1, y1, z1, nx, ny, nz, r, g, b);
    mesh.vertex(x2, y2, z2, nx, ny, nz, r, g, b);
    mesh.vertex(x3, y3, z3, nx, ny, nz, r, g, b);
  };

  for (let bi = 0; bi < bricks.length; bi++) {
    const brick = bricks[bi];
    const bx = brickBx[bi], by = brickBy[bi], bz = brickBz[bi];
    const ox = bx * 8, oy = by * 8, oz = bz * 8;

    const kPx = pack1(bx + 1, by, bz), kNx = pack1(bx - 1, by, bz);
    const kPy = pack1(bx, by + 1, bz), kNy = pack1(bx, by - 1, bz);
    const kPz = pack1(bx, by, bz + 1), kNz = pack1(bx, by, bz - 1);

    const nbPx = brickMap.get(kPx), nbNx = brickMap.get(kNx);
    const nbPy = brickMap.get(kPy), nbNy = brickMap.get(kNy);
    const nbPz = brickMap.get(kPz), nbNz = brickMap.get(kNz);
    const sPx = occupied1.has(kPx), sNx = occupied1.has(kNx);
    const sPy = occupied1.has(kPy), sNy = occupied1.has(kNy);
    const sPz = occupied1.has(kPz), sNz = occupied1.has(kNz);

    // 1. +X and -X slices (u = lz, v = ly)
    for (let dir = 0; dir < 2; dir++) {
      const pos = dir === 0;
      const nx = pos ? 1 : -1;
      const nbIdx = pos ? nbPx : nbNx;
      const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
      const nbSolid = pos ? sPx : sNx;
      for (let lx = 0; lx < 8; lx++) {
        const atEdge = pos ? lx === 7 : lx === 0;
        if (atEdge && nbSolid) continue;
        let any = 0;
        for (let ly = 0; ly < 8; ly++) {
          const yOff = ly << 6;
          for (let lz = 0; lz < 8; lz++) {
            const c = brick[yOff | (lz << 3) | lx];
            let out = 0;
            if (c) {
              const occ = atEdge
                ? (nbBrick ? nbBrick[yOff | (lz << 3) | (pos ? 0 : 7)] : 0)
                : brick[yOff | (lz << 3) | (lx + nx)];
              if (!occ) { out = c; any = 1; }
            }
            mask[(ly << 3) | lz] = out;
          }
        }
        if (!any) continue;
        const px = (ox + lx + (pos ? 1 : 0)) * M;
        for (let v = 0; v < 8; v++) {
          for (let u = 0; u < 8; u++) {
            const c = mask[(v << 3) | u];
            if (!c) continue;
            let w = 1;
            while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
            let h = 1;
            outer: while (v + h < 8) {
              const row = (v + h) << 3;
              for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
              h++;
            }
            for (let dv = 0; dv < h; dv++) {
              const row = (v + dv) << 3;
              for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
            }
            const z0 = (oz + u) * M, z1 = (oz + u + w) * M;
            const y0 = (oy + v) * M, y1 = (oy + v + h) * M;
            if (pos) pushQuad(px, y0, z1, px, y0, z0, px, y1, z0, px, y1, z1, 1, 0, 0, c);
            else pushQuad(px, y0, z0, px, y0, z1, px, y1, z1, px, y1, z0, -1, 0, 0, c);
          }
        }
      }
    }

    // 2. +Y and -Y slices (u = lx, v = lz)
    for (let dir = 0; dir < 2; dir++) {
      const pos = dir === 0;
      const ny = pos ? 1 : -1;
      const nbIdx = pos ? nbPy : nbNy;
      const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
      const nbSolid = pos ? sPy : sNy;
      for (let ly = 0; ly < 8; ly++) {
        const atEdge = pos ? ly === 7 : ly === 0;
        if (atEdge && nbSolid) continue;
        const yOff = ly << 6;
        const nyOff = atEdge ? (pos ? 0 : 7 << 6) : (ly + ny) << 6;
        let any = 0;
        for (let lz = 0; lz < 8; lz++) {
          const zOff = lz << 3;
          for (let lx = 0; lx < 8; lx++) {
            const c = brick[yOff | zOff | lx];
            let out = 0;
            if (c) {
              const occ = atEdge ? (nbBrick ? nbBrick[nyOff | zOff | lx] : 0) : brick[nyOff | zOff | lx];
              if (!occ) { out = c; any = 1; }
            }
            mask[zOff | lx] = out;
          }
        }
        if (!any) continue;
        const py = (oy + ly + (pos ? 1 : 0)) * M;
        for (let v = 0; v < 8; v++) {
          for (let u = 0; u < 8; u++) {
            const c = mask[(v << 3) | u];
            if (!c) continue;
            let w = 1;
            while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
            let h = 1;
            outer: while (v + h < 8) {
              const row = (v + h) << 3;
              for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
              h++;
            }
            for (let dv = 0; dv < h; dv++) {
              const row = (v + dv) << 3;
              for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
            }
            const x0 = (ox + u) * M, x1 = (ox + u + w) * M;
            const z0 = (oz + v) * M, z1 = (oz + v + h) * M;
            if (pos) pushQuad(x0, py, z1, x1, py, z1, x1, py, z0, x0, py, z0, 0, 1, 0, c);
            else pushQuad(x0, py, z0, x1, py, z0, x1, py, z1, x0, py, z1, 0, -1, 0, c);
          }
        }
      }
    }

    // 3. +Z and -Z slices (u = lx, v = ly)
    for (let dir = 0; dir < 2; dir++) {
      const pos = dir === 0;
      const nz = pos ? 1 : -1;
      const nbIdx = pos ? nbPz : nbNz;
      const nbBrick = nbIdx !== undefined ? bricks[nbIdx] : null;
      const nbSolid = pos ? sPz : sNz;
      for (let lz = 0; lz < 8; lz++) {
        const atEdge = pos ? lz === 7 : lz === 0;
        if (atEdge && nbSolid) continue;
        const zOff = lz << 3;
        const nzOff = atEdge ? (pos ? 0 : 7 << 3) : (lz + nz) << 3;
        let any = 0;
        for (let ly = 0; ly < 8; ly++) {
          const yOff = ly << 6;
          for (let lx = 0; lx < 8; lx++) {
            const c = brick[yOff | zOff | lx];
            let out = 0;
            if (c) {
              const occ = atEdge ? (nbBrick ? nbBrick[yOff | nzOff | lx] : 0) : brick[yOff | nzOff | lx];
              if (!occ) { out = c; any = 1; }
            }
            mask[(ly << 3) | lx] = out;
          }
        }
        if (!any) continue;
        const pz = (oz + lz + (pos ? 1 : 0)) * M;
        for (let v = 0; v < 8; v++) {
          for (let u = 0; u < 8; u++) {
            const c = mask[(v << 3) | u];
            if (!c) continue;
            let w = 1;
            while (u + w < 8 && mask[(v << 3) | (u + w)] === c) w++;
            let h = 1;
            outer: while (v + h < 8) {
              const row = (v + h) << 3;
              for (let k = 0; k < w; k++) if (mask[row | (u + k)] !== c) break outer;
              h++;
            }
            for (let dv = 0; dv < h; dv++) {
              const row = (v + dv) << 3;
              for (let du = 0; du < w; du++) mask[row | (u + du)] = 0;
            }
            const x0 = (ox + u) * M, x1 = (ox + u + w) * M;
            const y0 = (oy + v) * M, y1 = (oy + v + h) * M;
            if (pos) pushQuad(x0, y0, pz, x1, y0, pz, x1, y1, pz, x0, y1, pz, 0, 0, 1, c);
            else pushQuad(x1, y0, pz, x0, y0, pz, x0, y1, pz, x1, y1, pz, 0, 0, -1, c);
          }
        }
      }
    }
  }

  const geometry = mesh.geometry();
  return geometry ? { geometry, index: { brickMap, bricks } } : null;
}

// ============================================================================
// 1. DETERMINISTIC SIMPLEX NOISE 2D / 3D (Identical to Game Engine & Backend)
// ============================================================================

const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]
];

class FastSimplexNoise {
  private perm: Uint8Array;

  constructor(seed: number = 42) {
    let state = Math.floor(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;

    // Matches the engine's LCG exactly: (state * 9301 + 49297) % 233280
    for (let i = 254; i >= 0; i--) {
      state = (state * 9301 + 49297) % 233280;
      const r = state / 233280;
      const swapIndex = Math.floor(r * (i + 1));
      const temp = p[i];
      p[i] = p[swapIndex];
      p[swapIndex] = temp;
    }

    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  noise2D(x: number, y: number): number {
    const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
    const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const X0 = i - t;
    const Y0 = j - t;
    const x0 = x - X0;
    const y0 = y - Y0;

    let i1: number, j1: number;
    if (x0 > y0) { i1 = 1; j1 = 0; }
    else { i1 = 0; j1 = 1; }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1.0 + 2.0 * G2;
    const y2 = y0 - 1.0 + 2.0 * G2;

    const ii = i & 255;
    const jj = j & 255;

    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      t0 *= t0;
      const gi0 = this.perm[ii + this.perm[jj]] % 12;
      n0 = t0 * t0 * (GRAD3[gi0][0] * x0 + GRAD3[gi0][1] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      t1 *= t1;
      const gi1 = this.perm[ii + i1 + this.perm[jj + j1]] % 12;
      n1 = t1 * t1 * (GRAD3[gi1][0] * x1 + GRAD3[gi1][1] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      t2 *= t2;
      const gi2 = this.perm[ii + 1 + this.perm[jj + 1]] % 12;
      n2 = t2 * t2 * (GRAD3[gi2][0] * x2 + GRAD3[gi2][1] * y2);
    }
    return 70.0 * (n0 + n1 + n2);
  }

  noise3D(x: number, y: number, z: number): number {
    const skew = (x + y + z) / 3;
    const i = Math.floor(x + skew);
    const j = Math.floor(y + skew);
    const k = Math.floor(z + skew);
    const unskew = (i + j + k) / 6;
    const x0 = x - (i - unskew);
    const y0 = y - (j - unskew);
    const z0 = z - (k - unskew);

    let i1: number, j1: number, k1: number;
    let i2: number, j2: number, k2: number;

    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
      if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
      else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
      else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }

    const offsets = [
      [x0, y0, z0, 0, 0, 0],
      [x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6, i1, j1, k1],
      [x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3, i2, j2, k2],
      [x0 - 0.5, y0 - 0.5, z0 - 0.5, 1, 1, 1],
    ];

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    let total = 0.0;

    for (const [ox, oy, oz, di, dj, dk] of offsets) {
      const atten = 0.6 - ox * ox - oy * oy - oz * oz;
      if (atten > 0) {
        const gi = this.perm[ii + di + this.perm[jj + dj + this.perm[kk + dk]]] % 12;
        const g = GRAD3[gi];
        const atten2 = atten * atten;
        total += atten2 * atten2 * (g[0] * ox + g[1] * oy + g[2] * oz);
      }
    }
    return 32 * total;
  }
}

// ============================================================================
// 2. TORUS CONSTANTS & ALGORITHMS
// ============================================================================

const TORUS_SIZE_X = SKYWEAVE_WORLD_X;
const TORUS_SIZE_Z = SKYWEAVE_WORLD_Z;
const TORUS_R = 2607.59;
const TORUS_RHO = 325.95;
const TORUS_SPAWN_X = 8192;
const TORUS_SPAWN_Z = 1024;

export type AlgorithmType =
  | 'skyweave_interchange'
  | 'aeroglass_valley'
  | 'sunset_conduit'
  | 'verdant_hyperloop'
  | 'colossus_harbor'
  | 'titan_canyon'
  | 'astral_foundry'
  | 'aether_archipelago'
  | 'brutalist_dusk'
  | 'neon_rain'
  | 'copper_metropolis'
  | 'neon_nexus'
  | 'torus_official'
  | 'fbm_fractal'
  | 'ridged_mountain'
  | 'terraced_scifi'
  | 'density_3d'
  | 'cyber_megastructure'
  | 'cyberpunk_city'
  | 'mandelbox_dusk'
  | 'custom_code';

export interface TerrainConfig extends NexusConfig, MetropolisConfig, NeonRainConfig, BrutalistDuskConfig, AetherConfig, FoundryConfig, CanyonConfig, HarborConfig, HyperloopConfig, ConduitConfig, AeroglassConfig, WeaveConfig {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  offsetX: number;
  offsetZ: number;
  step: number; // 1 = 1m resolution, 2 = 2m resolution
  yCutoff: number; // Slice view
  algorithm: AlgorithmType;
  seed: number;
  // Parameters
  baseHeight: number;
  broadFreq: number;
  broadAmp: number;
  detailFreq: number;
  detailAmp: number;
  octaves: number;
  persistence: number;
  lacunarity: number;
  terraceSteps: number;
  densityStrength: number;
  spawnFlatten: boolean;
  minClamp: number;
  maxClamp: number;
  customCode: string;
  theme: string;
  renderMode: 'voxel' | 'surface' | 'wireframe';
  // Cyberpunk City Parameters
  cityBlockSize: number;
  streetWidth: number;
  buildingMaxHeight: number;
  skybridgeInterval: number;
  windowDensity: number;
  neonTheme: 'neo_tokyo' | 'matrix' | 'outrun';
  // Repeating Cyber Megastructure Parameters
  megastructureTileSize: number;
  megastructureHeight: number;
  megastructureTiers: number;
  microVoxelScale: number;
  microDetailDensity: number;
  // Mandelbox Dusk Parameters
  mandelboxScale: number;
  mandelboxFold: number;
  mandelboxMinR: number;
  mandelboxFixedR: number;
  mandelboxIters: number;
  mandelboxZoom: number;
  mandelboxThreshold: number;
  mandelboxOffsetX: number;
  mandelboxOffsetZ: number;
}

interface TerrainVoxel {
  x: number;
  y: number;
  z: number;
  color: number;
  sizeX?: number;
  sizeY?: number;
  sizeZ?: number;
  material?: 'normal' | 'translucent' | 'emissive';
  materialId?: number;
  transparency?: number;
  emission?: number;
  emissive?: boolean;
  intensity?: number;
}

const DEFAULT_CONFIG: TerrainConfig = {
  ...NEXUS_DEFAULTS,
  ...METROPOLIS_DEFAULTS,
  ...NEON_RAIN_DEFAULTS,
  ...BRUTALIST_DUSK_DEFAULTS,
  ...AETHER_DEFAULTS,
  ...FOUNDRY_DEFAULTS,
  ...CANYON_DEFAULTS,
  ...HARBOR_DEFAULTS,
  ...HYPERLOOP_DEFAULTS,
  ...CONDUIT_DEFAULTS,
  ...AEROGLASS_DEFAULTS,
  ...WEAVE_DEFAULTS,
  sizeX: 64,
  sizeY: 56,
  sizeZ: 64,
  offsetX: 8192,
  offsetZ: 1024,
  step: 1,
  yCutoff: 56,
  algorithm: 'mandelbox_dusk',
  seed: 42,
  baseHeight: 16,
  broadFreq: 0.018,
  broadAmp: 3.4,
  detailFreq: 0.052,
  detailAmp: 1.2,
  octaves: 4,
  persistence: 0.5,
  lacunarity: 2.0,
  terraceSteps: 4,
  densityStrength: 1.4,
  spawnFlatten: true,
  minClamp: 4,
  maxClamp: 64,
  customCode: `// (wx, wz, noise3D, noise2D, config) => height
const r = Math.sqrt((wx - 8192)**2 + (wz - 1024)**2);
const ripple = Math.sin(r * 0.15) * 4;
const n = noise2D(wx * 0.04, wz * 0.04) * 6;
return Math.round(16 + ripple + n);`,
  theme: 'dusk',
  renderMode: 'voxel',
  cityBlockSize: 18,
  streetWidth: 5,
  buildingMaxHeight: 44,
  skybridgeInterval: 14,
  windowDensity: 0.65,
  neonTheme: 'neo_tokyo',
  megastructureTileSize: 24,
  megastructureHeight: 50,
  megastructureTiers: 4,
  microVoxelScale: 0.38,
  microDetailDensity: 0.7,
  mandelboxScale: -1.85,
  mandelboxFold: 1.0,
  mandelboxMinR: 0.5,
  mandelboxFixedR: 1.0,
  mandelboxIters: 5,
  mandelboxZoom: 0.05,
  mandelboxThreshold: 0.16,
  mandelboxOffsetX: 1.05,
  mandelboxOffsetZ: 1.05,
};

const SKYWEAVE_PRESET: Partial<TerrainConfig> = {
  ...WEAVE_DEFAULTS, algorithm: 'skyweave_interchange',
  sizeX: 448, sizeY: 192, sizeZ: 448, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'nature', renderMode: 'voxel',
};

const AEROGLASS_PRESET: Partial<TerrainConfig> = {
  ...AEROGLASS_DEFAULTS, algorithm: 'aeroglass_valley',
  sizeX: 384, sizeY: 192, sizeZ: 384, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'nature', renderMode: 'voxel',
};

const CONDUIT_PRESET: Partial<TerrainConfig> = {
  ...CONDUIT_DEFAULTS, algorithm: 'sunset_conduit',
  sizeX: 384, sizeY: 192, sizeZ: 384, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'dusk', renderMode: 'voxel',
};

const HYPERLOOP_PRESET: Partial<TerrainConfig> = {
  ...HYPERLOOP_DEFAULTS, algorithm: 'verdant_hyperloop',
  sizeX: 384, sizeY: 192, sizeZ: 384, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'dusk', renderMode: 'voxel',
};

const HARBOR_PRESET: Partial<TerrainConfig> = {
  ...HARBOR_DEFAULTS, algorithm: 'colossus_harbor',
  sizeX: 384, sizeY: 192, sizeZ: 384, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'copper', renderMode: 'voxel',
};

const CANYON_PRESET: Partial<TerrainConfig> = {
  ...CANYON_DEFAULTS, algorithm: 'titan_canyon',
  sizeX: 384, sizeY: 192, sizeZ: 320, yCutoff: 192,
  offsetX: 32, offsetZ: 24, step: 1, theme: 'copper', renderMode: 'voxel',
};

const FOUNDRY_PRESET: Partial<TerrainConfig> = {
  ...FOUNDRY_DEFAULTS, algorithm: 'astral_foundry',
  sizeX: 320, sizeY: 192, sizeZ: 320, yCutoff: 192,
  offsetX: 0, offsetZ: 0, step: 1, theme: 'scifi', renderMode: 'voxel',
};

const AETHER_PRESET: Partial<TerrainConfig> = {
  ...AETHER_DEFAULTS, algorithm: 'aether_archipelago',
  sizeX: 384, sizeY: 192, sizeZ: 384, yCutoff: 192,
  offsetX: -122, offsetZ: 12, step: 1, theme: 'nature', renderMode: 'voxel',
};

const BRUTALIST_DUSK_PRESET: Partial<TerrainConfig> = {
  ...BRUTALIST_DUSK_DEFAULTS, algorithm: 'brutalist_dusk',
  sizeX: 192, sizeY: 160, sizeZ: 176, yCutoff: 160,
  offsetX: 0, offsetZ: 12, step: 1, theme: 'copper', renderMode: 'voxel',
};

const NEON_RAIN_PRESET: Partial<TerrainConfig> = {
  ...NEON_RAIN_DEFAULTS,
  algorithm: 'neon_rain',
  sizeX: 192, sizeY: 144, sizeZ: 176, yCutoff: 144,
  offsetX: 20, offsetZ: 18, step: 1,
  theme: 'scifi', renderMode: 'voxel',
};

const METROPOLIS_PRESET: Partial<TerrainConfig> = {
  ...METROPOLIS_DEFAULTS,
  algorithm: 'copper_metropolis',
  sizeX: 192, sizeY: 128, sizeZ: 192, yCutoff: 128,
  offsetX: 0, offsetZ: 0, step: 1,
  theme: 'copper', renderMode: 'voxel',
};

const THEMES: Record<string, { name: string; surface: number; middle: number; deep: number }> = {
  copper: { name: 'Copper Metropolis · 铜冠都会', surface: 0xe3d2a2, middle: 0xba6335, deep: 0x376870 },
  dusk: { name: 'Mandelbox Sunset Dusk', surface: 0xfbbf24, middle: 0xf43f5e, deep: 0x1e1b4b },
  nature: { name: 'EntropyDrop Nature', surface: 0x718f61, middle: 0x806b5c, deep: 0x66707d },
  scifi: { name: 'Cyberpunk Neon Matrix', surface: 0x00f0ff, middle: 0xf43f5e, deep: 0x090d16 },
  volcanic: { name: 'Volcanic Magma', surface: 0xff5722, middle: 0x3e2723, deep: 0x1a1a1a },
  arctic: { name: 'Glacier Frost', surface: 0xf8fafc, middle: 0x38bdf8, deep: 0x0f172a },
  desert: { name: 'Dune Sandstone', surface: 0xf59e0b, middle: 0xb45309, deep: 0x78350f },
};

const NEXUS_PRESET: Partial<TerrainConfig> = {
  ...NEXUS_DEFAULTS,
  algorithm: 'neon_nexus',
  sizeX: 96, sizeY: 88, sizeZ: 96, yCutoff: 88,
  offsetX: 0, offsetZ: 0, step: 1,
  theme: 'scifi', renderMode: 'voxel',
};

// ============================================================================
// 2.5 DETERMINISTIC HASH UTILITIES & CYBERPUNK CITY GENERATOR
// ============================================================================

function hash2(x: number, z: number): number {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function hash3(x: number, y: number, z: number): number {
  const n = Math.sin(x * 12.9898 + y * 45.164 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function getMegastructureTileCoords(
  wx: number,
  wz: number,
  tileSize: number
): { localX: number; localZ: number; tileX: number; tileZ: number } {
  const half = tileSize / 2;
  const tileX = Math.floor((wx + half) / tileSize);
  const tileZ = Math.floor((wz + half) / tileSize);
  return {
    localX: wx - tileX * tileSize,
    localZ: wz - tileZ * tileSize,
    tileX,
    tileZ,
  };
}

function getMegastructureColumnHeight(wx: number, wz: number, config: TerrainConfig): number {
  const tileSize = Math.max(16, config.megastructureTileSize);
  const { localX, localZ, tileX, tileZ } = getMegastructureTileCoords(wx, wz, tileSize);
  const ax = Math.abs(localX);
  const az = Math.abs(localZ);
  const coreRadius = Math.max(3, Math.floor(tileSize * 0.2));
  const maxHeight = Math.min(config.sizeY, config.megastructureHeight);
  const tileVariation = 0.86 + hash2(tileX + config.seed * 0.13, tileZ - config.seed * 0.17) * 0.14;
  const towerHeight = Math.max(12, Math.floor(maxHeight * tileVariation));

  // A stepped central mass creates the large readable silhouette of every tile.
  if (Math.max(ax, az) <= coreRadius) {
    const ring = Math.max(ax, az) / coreRadius;
    if (ring <= 0.38) return Math.min(config.sizeY, towerHeight + 3);
    if (ring <= 0.72) return Math.floor(towerHeight * 0.84);
    return Math.floor(towerHeight * 0.66);
  }

  // Four identical satellite pylons make the motif visibly repeat at a distance.
  const satelliteCenter = tileSize * 0.34;
  const satelliteRadius = Math.max(1, Math.floor(tileSize * 0.075));
  if (
    Math.abs(ax - satelliteCenter) <= satelliteRadius &&
    Math.abs(az - satelliteCenter) <= satelliteRadius
  ) {
    return Math.floor(towerHeight * 0.58);
  }

  // Gate pylons anchor the bridge exits at the edge of each tile.
  const gate = tileSize / 2 - 2;
  if (
    (Math.abs(ax - gate) <= 1 && az <= 1) ||
    (Math.abs(az - gate) <= 1 && ax <= 1)
  ) {
    return Math.floor(towerHeight * 0.42);
  }

  return 0;
}

function sampleMegastructureHeight(wx: number, wz: number, config: TerrainConfig): number {
  const structuralHeight = getMegastructureColumnHeight(wx, wz, config);
  const tileSize = Math.max(16, config.megastructureTileSize);
  const { localX, localZ } = getMegastructureTileCoords(wx, wz, tileSize);
  const coreRadius = Math.max(3, Math.floor(tileSize * 0.2));
  const onBridge =
    (Math.abs(localZ) <= 1 && Math.abs(localX) > coreRadius) ||
    (Math.abs(localX) <= 1 && Math.abs(localZ) > coreRadius);

  if (!onBridge) return structuralHeight;

  const highestBridge = Math.round(
    (Math.max(1, config.megastructureTiers) * config.megastructureHeight) /
      (Math.max(1, config.megastructureTiers) + 1)
  );
  return Math.max(structuralHeight, Math.min(config.sizeY, highestBridge + 2));
}

function generateCyberMegastructureVoxels(
  cols: number,
  rows: number,
  step: number,
  config: TerrainConfig
): TerrainVoxel[] {
  const voxels: TerrainVoxel[] = [];
  const tileSize = Math.max(16, config.megastructureTileSize);
  const coreRadius = Math.max(3, Math.floor(tileSize * 0.2));
  const cutoff = Math.min(config.sizeY, config.yCutoff);
  const tiers = Math.max(1, config.megastructureTiers);
  const micro = Math.max(0.18, Math.min(0.48, config.microVoxelScale));
  const detailDensity = Math.max(0, Math.min(1, config.microDetailDensity));
  const bandPitch = Math.max(4, Math.floor(config.megastructureHeight / (tiers + 2)));

  let C_FLOOR = 0x15274c;
  let C_FLOOR_LINE = 0x16d9ee;
  let C_SECONDARY = 0xb78cff;
  let C_ACCENT = 0xff5cbd;
  let C_SIGNAL = 0xffe79a;
  const C_WALL = 0x2f4d75;
  const C_WALL_EDGE = 0x6485a8;
  const C_ROOF = 0x243d66;
  const C_WINDOW_OFF = 0x14223b;

  if (config.neonTheme === 'matrix') {
    C_FLOOR_LINE = 0x6dff9b;
    C_SECONDARY = 0xc4ff5f;
    C_ACCENT = 0x67e8f9;
    C_SIGNAL = 0xecfccb;
  } else if (config.neonTheme === 'outrun') {
    C_FLOOR = 0x10081c;
    C_FLOOR_LINE = 0xff5cbd;
    C_SECONDARY = 0xc4a7ff;
    C_ACCENT = 0x5ff7ff;
    C_SIGNAL = 0xffe08a;
  }

  const pushMicroDetail = (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    color: number,
    upper = false
  ) => {
    const faceOffset = step / 2 + micro / 2 + 0.025;
    voxels.push({
      x: x + dirX * faceOffset,
      y: y + (upper ? 0.58 : 0.14),
      z: z + dirZ * faceOffset,
      color,
      sizeX: micro,
      sizeY: micro,
      sizeZ: micro,
      emissive: true,
    });
  };

  for (let ix = 0; ix < cols; ix++) {
    const posX = (ix - cols / 2) * step;
    const wx = Math.round(config.offsetX + posX);

    for (let iz = 0; iz < rows; iz++) {
      const posZ = (iz - rows / 2) * step;
      const wz = Math.round(config.offsetZ + posZ);
      const { localX, localZ, tileX, tileZ } = getMegastructureTileCoords(wx, wz, tileSize);
      const ax = Math.abs(localX);
      const az = Math.abs(localZ);
      const border = tileSize / 2 - step;
      const isMainCircuit = ax < step * 0.45 || az < step * 0.45;
      const isTileCircuit = Math.abs(ax - border) < step * 0.45 || Math.abs(az - border) < step * 0.45;
      const isDataNode =
        (Math.round(ax / Math.max(1, step)) + Math.round(az / Math.max(1, step))) % 7 === 0 &&
        (isMainCircuit || isTileCircuit);

      voxels.push({
        x: posX,
        y: 0,
        z: posZ,
        color: isDataNode ? C_SIGNAL : isMainCircuit || isTileCircuit ? C_FLOOR_LINE : C_FLOOR,
        sizeX: step,
        sizeY: 1,
        sizeZ: step,
        emissive: isDataNode || isMainCircuit || isTileCircuit,
      });

      const height = Math.min(cutoff, getMegastructureColumnHeight(wx, wz, config));
      if (height > 0) {
        const neighborHeights = [
          getMegastructureColumnHeight(wx - step, wz, config),
          getMegastructureColumnHeight(wx + step, wz, config),
          getMegastructureColumnHeight(wx, wz - step, config),
          getMegastructureColumnHeight(wx, wz + step, config),
        ];

        for (let y = 1; y <= height; y++) {
          const exposedFaces = neighborHeights.map(neighborHeight => neighborHeight < y);
          const isTop = y === height;
          if (!isTop && !exposedFaces.some(Boolean)) continue;

          const facadeHash = hash3(wx * 1.73 + config.seed, y * 2.91, wz * 1.37 - config.seed);
          const isBand = y % bandPitch === 0 || y === Math.floor(height * 0.66);
          const isWindow = !isTop && y > 2 && y % 2 === 0 && facadeHash < 0.72;
          let color = isTop ? C_ROOF : C_WALL;
          let emissive = false;

          if (isBand) {
            color = (Math.floor(y / bandPitch) + tileX + tileZ) % 2 === 0 ? C_FLOOR_LINE : C_ACCENT;
            emissive = true;
          } else if (isWindow) {
            color = facadeHash < 0.42 ? C_FLOOR_LINE : facadeHash < 0.62 ? C_ACCENT : C_SIGNAL;
            emissive = true;
          } else if (!isTop && facadeHash < 0.86) {
            color = C_WALL_EDGE;
          } else if (!isTop) {
            color = C_WINDOW_OFF;
          }

          voxels.push({
            x: posX,
            y,
            z: posZ,
            color,
            sizeX: step,
            sizeY: 1,
            sizeZ: step,
            emissive,
          });

          // Micro-voxel facade greebles: deterministic clusters attached to exposed faces.
          if (!isTop && !isBand && facadeHash < detailDensity * 0.46) {
            const microColor = facadeHash < detailDensity * 0.18 ? C_ACCENT : C_SECONDARY;
            const directions: Array<[number, number, number]> = [
              [-1, 0, 0],
              [1, 0, 1],
              [0, -1, 2],
              [0, 1, 3],
            ];
            for (const [dirX, dirZ, faceIndex] of directions) {
              if (!exposedFaces[faceIndex]) continue;
              const faceHash = hash3(wx + faceIndex * 11.3, y + config.seed * 0.07, wz - faceIndex * 7.9);
              if (faceHash < detailDensity) {
                pushMicroDetail(posX, y, posZ, dirX, dirZ, microColor, faceHash > 0.45);
              }
            }
          }
        }

        // Rooftop micro-voxel antenna clusters visually bridge the two voxel scales.
        if (height >= 8 && ax <= step * 0.55 && az <= step * 0.55) {
          for (let antenna = 0; antenna < 4 && height + antenna * micro <= cutoff + 1; antenna++) {
            voxels.push({
              x: posX,
              y: height + antenna * micro,
              z: posZ,
              color: antenna === 3 ? C_SIGNAL : C_FLOOR_LINE,
              sizeX: micro,
              sizeY: micro,
              sizeZ: micro,
              emissive: true,
            });
          }
        }
      }

      // Repeated cross-shaped bridge tiers connect every module into one megastructure.
      const onBridgeX = az <= step && ax > coreRadius && ax < tileSize / 2;
      const onBridgeZ = ax <= step && az > coreRadius && az < tileSize / 2;
      if (onBridgeX || onBridgeZ) {
        for (let tier = 1; tier <= tiers; tier++) {
          const bridgeY = Math.round((tier * config.megastructureHeight) / (tiers + 1));
          if (bridgeY > cutoff) continue;
          const isRail = onBridgeX ? az >= step * 0.8 : ax >= step * 0.8;
          voxels.push({
            x: posX,
            y: bridgeY,
            z: posZ,
            color: isRail ? C_FLOOR_LINE : C_WALL_EDGE,
            sizeX: step,
            sizeY: isRail ? 0.28 : 0.65,
            sizeZ: step,
            emissive: isRail,
          });

          if (!isRail && (Math.abs(wx + wz + tier) % 3 === 0)) {
            voxels.push({
              x: posX,
              y: bridgeY + 0.72,
              z: posZ,
              color: tier % 2 === 0 ? C_ACCENT : C_SECONDARY,
              sizeX: micro,
              sizeY: micro,
              sizeZ: micro,
              emissive: true,
            });
          }
        }
      }
    }
  }

  return voxels;
}

function generateCyberpunkCityVoxels(
  cols: number,
  rows: number,
  step: number,
  config: TerrainConfig
): { x: number; y: number; z: number; color: number }[] {
  const voxels: { x: number; y: number; z: number; color: number }[] = [];
  const P = Math.max(12, config.cityBlockSize);
  const W = Math.max(3, Math.min(P - 4, config.streetWidth));
  const lotSize = P - W;
  const maxH = Math.min(config.sizeY, config.buildingMaxHeight);
  const cutoff = config.yCutoff;
  const interval = Math.max(6, config.skybridgeInterval);
  const winDensity = config.windowDensity;

  // Palette selection
  const C_ROAD_BASE = 0x0a101d;
  let C_ROAD_GRID = 0x00f0ff;
  let C_ROAD_GRID_SUB = 0x00b4d8;
  const C_ROAD_ZEBRA = 0xe2e8f0;

  const C_PILLAR_STEEL = 0x1e293b;
  let C_PILLAR_NEON = 0x00f0ff;
  let C_PILLAR_RING = 0xf43f5e;

  const C_BRIDGE_FLOOR = 0x1e293b;
  let C_BRIDGE_SIGN = 0x00f0ff;

  const C_WALL_BASE = 0x16202e;
  const C_WALL_TRIM = 0x334155;
  const C_ROOF = 0x0f172a;
  const C_ANTENNA = 0x94a3b8;
  let C_BEACON = 0xf43f5e;

  let C_WIN_CYAN = 0x00f0ff;
  let C_WIN_AMBER = 0xfbbf24;
  let C_WIN_PINK = 0xf43f5e;
  let C_WIN_MINT = 0x10b981;
  const C_WIN_OFF = 0x070c14;

  if (config.neonTheme === 'matrix') {
    C_ROAD_GRID = 0x10b981;
    C_ROAD_GRID_SUB = 0x059669;
    C_PILLAR_NEON = 0x10b981;
    C_PILLAR_RING = 0x84cc16;
    C_BRIDGE_SIGN = 0x10b981;
    C_BEACON = 0x84cc16;
    C_WIN_CYAN = 0x10b981;
    C_WIN_AMBER = 0xa3e635;
    C_WIN_PINK = 0x34d399;
    C_WIN_MINT = 0x06b6d4;
  } else if (config.neonTheme === 'outrun') {
    C_ROAD_GRID = 0xf43f5e;
    C_ROAD_GRID_SUB = 0xd946ef;
    C_PILLAR_NEON = 0xf43f5e;
    C_PILLAR_RING = 0xf59e0b;
    C_BRIDGE_SIGN = 0xf43f5e;
    C_BEACON = 0xfacc15;
    C_WIN_CYAN = 0xf43f5e;
    C_WIN_AMBER = 0xfbbf24;
    C_WIN_PINK = 0xc084fc;
    C_WIN_MINT = 0x38bdf8;
  }

  // Iterate over grid columns (X) and rows (Z)
  for (let ix = 0; ix < cols; ix++) {
    const posX = (ix - cols / 2) * step;
    const wx = Math.round(config.offsetX + posX);
    const lx = ((wx % P) + P) % P;
    const cx = Math.floor(wx / P);

    for (let iz = 0; iz < rows; iz++) {
      const posZ = (iz - rows / 2) * step;
      const wz = Math.round(config.offsetZ + posZ);
      const lz = ((wz % P) + P) % P;
      const cz = Math.floor(wz / P);

      const isStreetX = lx < W;
      const isStreetZ = lz < W;
      const isStreet = isStreetX || isStreetZ;

      // ----------------------------------------------------------------------
      // 1. STREETS & SKYBRIDGES (Road canyon)
      // ----------------------------------------------------------------------
      if (isStreet) {
        if (cutoff >= 0) {
          let roadCol = C_ROAD_BASE;
          const isMidX = lx === Math.floor(W / 2);
          const isMidZ = lz === Math.floor(W / 2);

          // Glowing cyan gridlines on dark road pavement (tron digital grid)
          if (isStreetX && isMidX) {
            roadCol = C_ROAD_GRID;
          } else if (isStreetZ && isMidZ) {
            roadCol = C_ROAD_GRID;
          } else if ((lx % 2 === 0 && isStreetZ) || (lz % 2 === 0 && isStreetX)) {
            roadCol = C_ROAD_GRID_SUB;
          } else if ((lx === W - 1 || lx === 0) && lz % 2 === 0 && !isStreetZ) {
            roadCol = C_ROAD_ZEBRA;
          } else if ((lz === W - 1 || lz === 0) && lx % 2 === 0 && !isStreetX) {
            roadCol = C_ROAD_ZEBRA;
          }

          voxels.push({ x: posX, y: 0, z: posZ, color: roadCol });
        }

        // Multi-tier Skybridges across streets ("GRID NEXUS" style elevated corridors)
        const isBridgeAlignZ = (lz === 0 || lz === 1 || lz === P - 1 || lz === Math.floor(lotSize / 2) + W);
        const isBridgeAlignX = (lx === 0 || lx === 1 || lx === P - 1 || lx === Math.floor(lotSize / 2) + W);

        for (let y = interval; y <= Math.min(config.sizeY, maxH, cutoff); y += interval) {
          let hasBridge = false;
          let isBridgeEdge = false;

          if (isStreetX && isBridgeAlignZ) {
            hasBridge = true;
            isBridgeEdge = lz === 0 || lz === P - 1;
          } else if (isStreetZ && isBridgeAlignX) {
            hasBridge = true;
            isBridgeEdge = lx === 0 || lx === P - 1;
          }

          if (hasBridge) {
            // Deck walkway
            voxels.push({
              x: posX,
              y,
              z: posZ,
              color: isBridgeEdge ? C_BRIDGE_SIGN : C_BRIDGE_FLOOR,
            });
            // Illuminated signage & edge railing
            if (y + 1 <= cutoff && isBridgeEdge) {
              const signCol = (Math.floor(y / interval) % 2 === 0) ? C_BRIDGE_SIGN : C_PILLAR_RING;
              voxels.push({ x: posX, y: y + 1, z: posZ, color: signCol });
            }
          }
        }

        // Atmospheric Flying Vehicle Spinners
        const isMidX = lx === Math.floor(W / 2);
        if ((cx + cz) % 3 === 0 && isStreetX && isMidX && !isStreetZ) {
          const vehY = 8 + ((cx * 5 + cz * 3) % 12);
          if (vehY <= cutoff && lz === Math.floor(P / 2)) {
            voxels.push({ x: posX, y: vehY, z: posZ, color: C_ROAD_GRID });
            voxels.push({ x: posX, y: vehY, z: posZ + step, color: 0xef4444 });
          }
        }

        continue;
      }

      // ----------------------------------------------------------------------
      // 2. CITY BLOCK LOTS (Buildings & Corner Mega-Pillars)
      // ----------------------------------------------------------------------
      const bx = lx - W; // 0 <= bx < lotSize
      const bz = lz - W; // 0 <= bz < lotSize

      // Corner Mega-Pillars (2x2 corner structural columns)
      const isCornerPillar =
        (bx < 2 && bz < 2) ||
        (bx >= lotSize - 2 && bz < 2) ||
        (bx < 2 && bz >= lotSize - 2) ||
        (bx >= lotSize - 2 && bz >= lotSize - 2);

      if (isCornerPillar) {
        const pillarTop = Math.min(config.sizeY, maxH + 4);
        const clampedTop = Math.min(pillarTop, cutoff);
        const isOuterCorner =
          (bx === 0 && bz === 0) ||
          (bx === lotSize - 1 && bz === 0) ||
          (bx === 0 && bz === lotSize - 1) ||
          (bx === lotSize - 1 && bz === lotSize - 1);

        for (let y = 0; y <= clampedTop; y++) {
          let c = C_PILLAR_STEEL;
          if (isOuterCorner) {
            c = C_PILLAR_NEON; // Vertical neon strip running up the column
          } else if (y % interval === 0) {
            c = C_PILLAR_RING; // Structural band ring at bridge intersections
          } else if (y % 4 === 0) {
            c = C_WALL_TRIM;
          }
          voxels.push({ x: posX, y, z: posZ, color: c });
        }
        continue;
      }

      // ----------------------------------------------------------------------
      // 3. SKYSCRAPERS & TOWERS
      // ----------------------------------------------------------------------
      const halfLot = Math.floor(lotSize / 2);
      const subX = bx < halfLot ? 0 : 1;
      const subZ = bz < halfLot ? 0 : 1;
      const lotSeed = hash2(cx * 11 + subX + config.seed * 0.1, cz * 11 + subZ + config.seed * 0.1);

      // Distinct tower heights per lot
      const towerHeight = Math.floor(16 + lotSeed * (maxH - 16));
      const clampedTowerH = Math.min(config.sizeY, towerHeight);

      // Setback step boundaries
      const minBx = subX === 0 ? 2 : halfLot;
      const maxBx = subX === 0 ? halfLot - 1 : lotSize - 3;
      const minBz = subZ === 0 ? 2 : halfLot;
      const maxBz = subZ === 0 ? halfLot - 1 : lotSize - 3;

      const edgeDist = Math.min(bx - minBx, maxBx - bx, bz - minBz, maxBz - bz);

      for (let y = 0; y <= Math.min(clampedTowerH, cutoff); y++) {
        // Setback logic: upper levels step inward
        let setback = 0;
        if (y > clampedTowerH * 0.85) setback = 2;
        else if (y > clampedTowerH * 0.65) setback = 1;

        if (edgeDist < setback) {
          // Empty space due to stepped setback
          continue;
        }

        // Fast surface culling: only exterior facade walls, roof, or slice top
        const isFacade = edgeDist === setback;
        const isRoof = y === clampedTowerH;
        const isSliceTop = y === cutoff;
        const isTerraceFloor =
          (y === Math.floor(clampedTowerH * 0.65) || y === Math.floor(clampedTowerH * 0.85)) &&
          edgeDist >= setback;

        if (!isFacade && !isRoof && !isSliceTop && !isTerraceFloor) {
          // Interior solid block - skip for 60 FPS performance!
          continue;
        }

        let col = C_WALL_BASE;

        if (isRoof || isTerraceFloor) {
          col = C_ROOF;
          if (edgeDist === setback) col = C_WALL_TRIM;
        } else if (isFacade) {
          // Check for facade window matrix
          const isWinPos = y > 1 && y % 2 === 0 && (bx + bz) % 2 === 0;
          if (isWinPos) {
            const wHash = hash3(wx * 2.3 + config.seed, y * 3.7, wz * 2.3);
            if (wHash < winDensity) {
              // Lit window matrix (Cyan, Amber, Pink, Mint)
              if (wHash < winDensity * 0.40) col = C_WIN_CYAN;
              else if (wHash < winDensity * 0.75) col = C_WIN_AMBER;
              else if (wHash < winDensity * 0.90) col = C_WIN_PINK;
              else col = C_WIN_MINT;
            } else {
              col = C_WIN_OFF;
            }
          } else {
            col = (bx === minBx || bx === maxBx || bz === minBz || bz === maxBz) ? C_WALL_TRIM : C_WALL_BASE;
          }
        }

        voxels.push({ x: posX, y, z: posZ, color: col });
      }

      // Rooftop Spire & Warning Beacon
      const centerBx = Math.floor((minBx + maxBx) / 2);
      const centerBz = Math.floor((minBz + maxBz) / 2);
      if (bx === centerBx && bz === centerBz && clampedTowerH <= cutoff) {
        const antennaH = Math.min(config.sizeY, clampedTowerH + 4);
        for (let ay = clampedTowerH + 1; ay <= Math.min(antennaH, cutoff); ay++) {
          const isTip = ay === antennaH;
          voxels.push({
            x: posX,
            y: ay,
            z: posZ,
            color: isTip ? C_BEACON : C_ANTENNA,
          });
        }
      }
    }
  }

  return voxels;
}

// ============================================================================
// 2.6 MANDELBOX FRACTAL EVALUATOR & "CITY AT DUSK" GENERATOR
// ============================================================================

function sampleMandelboxDE(
  x: number,
  y: number,
  z: number,
  scale: number,
  fold: number,
  minR: number,
  fixedR: number,
  iters: number
): { dist: number; trap: number; edge: number } {
  let px = x;
  let py = y;
  let pz = z;
  const minR2 = minR * minR;
  const fixedR2 = fixedR * fixedR;
  let dr = 1.0;
  let trap = 1e10;
  let minEdge = 1e10;

  for (let i = 0; i < iters; i++) {
    // 1. Box Fold: fold coords when exceeding [-fold, fold]
    const ox = px, oy = py, oz = pz;
    if (px > fold) px = 2 * fold - px;
    else if (px < -fold) px = -2 * fold - px;

    if (py > fold) py = 2 * fold - py;
    else if (py < -fold) py = -2 * fold - py;

    if (pz > fold) pz = 2 * fold - pz;
    else if (pz < -fold) pz = -2 * fold - pz;

    const ex = Math.abs(Math.abs(ox) - fold);
    const ey = Math.abs(Math.abs(oy) - fold);
    const ez = Math.abs(Math.abs(oz) - fold);
    minEdge = Math.min(minEdge, Math.min(ex, ey, ez));

    // 2. Sphere Fold
    const r2 = px * px + py * py + pz * pz;
    trap = Math.min(trap, r2);

    if (r2 < minR2) {
      const factor = fixedR2 / minR2;
      px *= factor;
      py *= factor;
      pz *= factor;
      dr *= factor;
    } else if (r2 < fixedR2) {
      const factor = fixedR2 / r2;
      px *= factor;
      py *= factor;
      pz *= factor;
      dr *= factor;
    }

    // 3. Scale and translate by original coordinate
    px = px * scale + x;
    py = py * scale + y;
    pz = pz * scale + z;
    dr = dr * Math.abs(scale) + 1.0;
  }

  const len = Math.sqrt(px * px + py * py + pz * pz);
  const dist = (len - Math.abs(scale - 1.0)) / Math.max(1e-5, dr);
  return { dist, trap, edge: minEdge };
}

function generateMandelboxDuskVoxels(
  cols: number,
  rows: number,
  step: number,
  config: TerrainConfig
): { x: number; y: number; z: number; color: number }[] {
  const voxels: { x: number; y: number; z: number; color: number }[] = [];
  const {
    sizeY,
    yCutoff,
    mandelboxScale,
    mandelboxFold,
    mandelboxMinR,
    mandelboxFixedR,
    mandelboxIters,
    mandelboxZoom,
    mandelboxThreshold,
    seed,
  } = config;

  const cutoff = Math.min(sizeY, yCutoff);
  const zoom = mandelboxZoom;
  const thres = mandelboxThreshold;

  // City at Dusk palette
  const C_SUNSET_GOLD = 0xfbbf24;    // Golden hour highlights
  const C_SUNSET_AMBER = 0xf59e0b;   // Warm amber facade
  const C_DUSK_ROSE = 0xf43f5e;      // Atmospheric dusk rose / twilight pink
  const C_DUSK_CRIMSON = 0xbe123c;   // Terraced mid-level crimson
  const C_TWILIGHT_INDIGO = 0x4338ca;// Shaded colonnades and recursive arches
  const C_SHADOW_PURPLE = 0x2e1065;  // Deep violet shadow
  const C_OBSIDIAN = 0x0f172a;       // Ground foundation / dark bedrock
  const C_LANTERN_GOLD = 0xffe066;   // Warm evening window lantern
  const C_LANTERN_AMBER = 0xff9f1c;  // Glowing amber niche light

  // 3D column generation with surface culling
  for (let ix = 0; ix < cols; ix++) {
    const posX = (ix - cols / 2) * step;
    const wx = config.offsetX + posX;
    const mx = posX * zoom + (config.mandelboxOffsetX ?? 1.05);

    for (let iz = 0; iz < rows; iz++) {
      const posZ = (iz - rows / 2) * step;
      const wz = config.offsetZ + posZ;
      const mz = posZ * zoom + (config.mandelboxOffsetZ ?? 1.05);

      let prevSolid = false;

      for (let y = 0; y <= cutoff; y++) {
        // Vertical fractal offset: aligns the fractal city base with the ground
        const my = (y - 12) * zoom;

        // Ground foundation at y = 0
        let isSolid = y === 0;
        let trapVal = 1;
        let edgeVal = 1;

        if (!isSolid) {
          const res = sampleMandelboxDE(
            mx,
            my,
            mz,
            mandelboxScale,
            mandelboxFold,
            mandelboxMinR,
            mandelboxFixedR,
            mandelboxIters
          );
          trapVal = res.trap;
          edgeVal = res.edge;
          isSolid = res.dist < thres;
        }

        // Surface culling: only emit visible voxels
        if (isSolid) {
          let nextSolid = false;
          if (y < cutoff) {
            const nextMy = (y + 1 - 12) * zoom;
            const nextRes = sampleMandelboxDE(
              mx,
              nextMy,
              mz,
              mandelboxScale,
              mandelboxFold,
              mandelboxMinR,
              mandelboxFixedR,
              mandelboxIters
            );
            nextSolid = nextRes.dist < thres;
          }

          let isWall = false;
          if (prevSolid && nextSolid && y > 0 && y < cutoff) {
            const deltaM = step * zoom;
            const deX = sampleMandelboxDE(
              mx + deltaM,
              my,
              mz,
              mandelboxScale,
              mandelboxFold,
              mandelboxMinR,
              mandelboxFixedR,
              Math.min(3, mandelboxIters)
            ).dist;
            isWall = deX >= thres;
          }

          const isSurface = !prevSolid || !nextSolid || isWall || y === cutoff || y === 0;

          if (isSurface) {
            const hNorm = y / Math.max(1, sizeY);
            // Low angle sunset from west (-X direction)
            const sunAngle = Math.max(0, -mx * 0.7 + mz * 0.3 + 0.5);

            let col = C_TWILIGHT_INDIGO;

            if (y === 0) {
              col = C_OBSIDIAN;
            } else if (hNorm > 0.65) {
              col = sunAngle > 0.4 ? C_SUNSET_GOLD : C_SUNSET_AMBER;
            } else if (hNorm > 0.35) {
              col = sunAngle > 0.5 ? C_DUSK_ROSE : C_DUSK_CRIMSON;
            } else {
              col = sunAngle > 0.6 ? C_TWILIGHT_INDIGO : C_SHADOW_PURPLE;
            }

            // Twinkling dusk lanterns inside fractal window niches
            if (y > 1 && y < sizeY * 0.8 && (edgeVal < 0.06 || trapVal < 0.25)) {
              const lanternHash = hash3(wx * 3.1 + seed, y * 5.7, wz * 3.1);
              if (lanternHash < 0.22) {
                col = lanternHash < 0.12 ? C_LANTERN_GOLD : C_LANTERN_AMBER;
              }
            }

            voxels.push({ x: posX, y, z: posZ, color: col });
          }
        }

        prevSolid = isSolid;
      }
    }
  }

  return voxels;
}

// ============================================================================
// 3. MAIN REACT COMPONENT
// ============================================================================

export function TerrainLabPage() {
  const [config, setConfig] = useState<TerrainConfig>(DEFAULT_CONFIG);
  const [activeTab, setActiveTab] = useState<'dimensions' | 'algorithm' | 'shading' | 'export'>('dimensions');
  const [stats, setStats] = useState({
    voxelCount: 0,
    minY: 0,
    maxY: 0,
    avgY: 0,
    calcTimeMs: 0,
    meshTimeMs: 0,
    fps: 60,
  });
  const [panelsVisible, setPanelsVisible] = useState(true);
  const [copiedCode, setCopiedCode] = useState<'ts' | 'py' | null>(null);
  const [customCodeDraftState, setCustomCodeDraftState] = useState<{ base: string; value: string }>(() => ({
    base: DEFAULT_CONFIG.customCode,
    value: DEFAULT_CONFIG.customCode,
  }));
  const customCodeDraft = customCodeDraftState.base === config.customCode ? customCodeDraftState.value : config.customCode;

  useEffect(() => {
    if (customCodeDraft === config.customCode) return;
    const timer = window.setTimeout(() => {
      setConfig(c => (c.customCode === customCodeDraft ? c : { ...c, customCode: customCodeDraft }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [customCodeDraft, config.customCode]);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniMapRef = useRef<HTMLCanvasElement>(null);

  // Three.js instances
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const terrainGroupRef = useRef<THREE.Group | null>(null);
  const bboxMeshRef = useRef<THREE.BoxHelper | null>(null);
  const cinematicRef = useRef(false);
  const panelsVisibleRef = useRef(true);
  const composerRef = useRef<EffectComposer | null>(null);
  const bloomRef = useRef<UnrealBloomPass | null>(null);
  const aoRef = useRef<SSAOPass | null>(null);
  const activeSkyRef = useRef<{ preset: string; texture: THREE.CanvasTexture } | null>(null);
  const harborOverviewRef = useRef<ReturnType<typeof generateColossusHarbor>['overviewView'] | null>(null);
  const statueViewsRef = useRef<ReturnType<typeof generateColossusHarbor>['statueViews']>([]);
  const statueIndexRef = useRef(0);
  const hyperloopOverviewRef = useRef<ReturnType<typeof generateVerdantHyperloop>['overviewView'] | null>(null);
  const hyperloopViewsRef = useRef<ReturnType<typeof generateVerdantHyperloop>['landmarkViews']>([]);
  const hyperloopViewIndexRef = useRef(0);
  const conduitOverviewRef = useRef<ReturnType<typeof generateSunsetConduit>['overviewView'] | null>(null);
  const conduitViewsRef = useRef<ReturnType<typeof generateSunsetConduit>['landmarkViews']>([]);
  const conduitViewIndexRef = useRef(0);
  const aeroglassOverviewRef = useRef<ReturnType<typeof generateAeroglassValley>['overviewView'] | null>(null);
  const aeroglassViewsRef = useRef<ReturnType<typeof generateAeroglassValley>['landmarkViews']>([]);
  const aeroglassViewIndexRef = useRef(0);
  const skyweaveOverviewRef = useRef<ReturnType<typeof generateSkyweaveInterchange>['overviewView'] | null>(null);
  const skyweaveViewsRef = useRef<ReturnType<typeof generateSkyweaveInterchange>['landmarkViews']>([]);
  const skyweaveViewIndexRef = useRef(0);
  const canyonOverviewRef = useRef<ReturnType<typeof generateTitanCanyon>['overviewView'] | null>(null);
  const platformViewRef = useRef<ReturnType<typeof generateAstralFoundry>['deckView']>(null);

  const noise = useMemo(() => new FastSimplexNoise(config.seed), [config.seed]);
  const noise3DFn = useMemo(() => (x: number, y: number, z: number) => noise.noise3D(x, y, z), [noise]);
  const noise2DFn = useMemo(() => (x: number, y: number) => noise.noise2D(x, y), [noise]);
  const compiledCustomHeightFn = useMemo(() => {
    try {
      return new Function('wx', 'wz', 'noise3D', 'noise2D', 'config', config.customCode) as (
        wx: number,
        wz: number,
        noise3D: (x: number, y: number, z: number) => number,
        noise2D: (x: number, y: number) => number,
        config: TerrainConfig,
      ) => unknown;
    } catch {
      return null;
    }
  }, [config.customCode]);

  // Compute terrain height at world coordinates
  const sampleHeight = useCallback((wx: number, wz: number, cfg: TerrainConfig): number => {
    const { algorithm, baseHeight, broadFreq, broadAmp, detailFreq, detailAmp, minClamp, maxClamp } = cfg;

    if (algorithm === 'torus_official') {
      const theta = (wx / TORUS_SIZE_X) * Math.PI * 2;
      const phi = (wz / TORUS_SIZE_Z) * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);

      const px = (TORUS_R + TORUS_RHO * cp) * ct;
      const py = (TORUS_R + TORUS_RHO * cp) * st;
      const pz = TORUS_RHO * sp;

      const broad = noise.noise3D(px * broadFreq, py * broadFreq, pz * broadFreq);
      const detail = noise.noise3D(px * detailFreq, py * detailFreq, pz * detailFreq);
      let h = Math.round(baseHeight + broad * broadAmp + detail * detailAmp);

      if (cfg.spawnFlatten) {
        const dSpawn = Math.hypot(wx - TORUS_SPAWN_X, wz - TORUS_SPAWN_Z);
        if (dSpawn < 26) {
          const blend = Math.max(0, Math.min(1, (dSpawn - 10) / 16));
          h = Math.round(baseHeight * (1 - blend) + h * blend);
        }
      }
      return Math.max(minClamp, Math.min(maxClamp, h));
    }

    if (algorithm === 'fbm_fractal') {
      let amp = 1;
      let freq = broadFreq;
      let sum = 0;
      let maxA = 0;
      for (let o = 0; o < cfg.octaves; o++) {
        sum += noise.noise2D(wx * freq, wz * freq) * amp;
        maxA += amp;
        amp *= cfg.persistence;
        freq *= cfg.lacunarity;
      }
      const norm = maxA > 0 ? sum / maxA : 0;
      const h = Math.round(baseHeight + norm * broadAmp * 3);
      return Math.max(minClamp, Math.min(maxClamp, h));
    }

    if (algorithm === 'ridged_mountain') {
      let amp = 1;
      let freq = broadFreq;
      let sum = 0;
      for (let o = 0; o < cfg.octaves; o++) {
        let n = noise.noise2D(wx * freq, wz * freq);
        n = 1.0 - Math.abs(n);
        n = n * n;
        sum += n * amp;
        amp *= cfg.persistence;
        freq *= cfg.lacunarity;
      }
      const h = Math.round(baseHeight + sum * broadAmp * 2.5);
      return Math.max(minClamp, Math.min(maxClamp, h));
    }

    if (algorithm === 'terraced_scifi') {
      const raw = noise.noise2D(wx * broadFreq, wz * broadFreq) * broadAmp * 2;
      const rawH = baseHeight + raw;
      const step = Math.max(1, cfg.terraceSteps);
      const h = Math.round(Math.floor(rawH / step) * step);
      return Math.max(minClamp, Math.min(maxClamp, h));
    }

    if (algorithm === 'cyber_megastructure') {
      return sampleMegastructureHeight(wx, wz, cfg);
    }

    if (algorithm === 'cyberpunk_city') {
      const P = Math.max(12, cfg.cityBlockSize);
      const W = Math.max(3, Math.min(P - 4, cfg.streetWidth));
      const lotSize = P - W;
      const lx = ((Math.floor(wx) % P) + P) % P;
      const lz = ((Math.floor(wz) % P) + P) % P;
      const cx = Math.floor(wx / P);
      const cz = Math.floor(wz / P);

      // Street canyon ground
      if (lx < W || lz < W) {
        return 0;
      }

      const bx = lx - W;
      const bz = lz - W;
      const isCornerPillar =
        (bx < 2 && bz < 2) ||
        (bx >= lotSize - 2 && bz < 2) ||
        (bx < 2 && bz >= lotSize - 2) ||
        (bx >= lotSize - 2 && bz >= lotSize - 2);

      if (isCornerPillar) {
        return Math.min(cfg.sizeY, cfg.buildingMaxHeight + 4);
      }

      const halfLot = Math.floor(lotSize / 2);
      const subX = bx < halfLot ? 0 : 1;
      const subZ = bz < halfLot ? 0 : 1;
      const lotSeed = hash2(cx * 11 + subX + cfg.seed * 0.1, cz * 11 + subZ + cfg.seed * 0.1);
      const towerHeight = Math.floor(16 + lotSeed * (cfg.buildingMaxHeight - 16));
      return Math.min(cfg.sizeY, towerHeight);
    }

    if (algorithm === 'mandelbox_dusk') {
      const zoom = cfg.mandelboxZoom;
      const thres = cfg.mandelboxThreshold;
      const posX = wx - cfg.offsetX;
      const posZ = wz - cfg.offsetZ;
      const mx = posX * zoom + (cfg.mandelboxOffsetX ?? 1.05);
      const mz = posZ * zoom + (cfg.mandelboxOffsetZ ?? 1.05);

      for (let y = Math.min(cfg.sizeY, cfg.yCutoff); y >= 1; y -= 2) {
        const my = (y - 12) * zoom;
        const res = sampleMandelboxDE(
          mx,
          my,
          mz,
          cfg.mandelboxScale,
          cfg.mandelboxFold,
          cfg.mandelboxMinR,
          cfg.mandelboxFixedR,
          Math.min(4, cfg.mandelboxIters)
        );
        if (res.dist < thres) {
          return y;
        }
      }
      return 1;
    }

    if (algorithm === 'custom_code') {
      if (!compiledCustomHeightFn) return baseHeight;
      try {
        const res = compiledCustomHeightFn(wx, wz, noise3DFn, noise2DFn, cfg);
        return Math.max(minClamp, Math.min(maxClamp, typeof res === 'number' && Number.isFinite(res) ? Math.round(res) : baseHeight));
      } catch {
        return baseHeight;
      }
    }

    return baseHeight;
  }, [noise, noise3DFn, noise2DFn, compiledCustomHeightFn]);

  // Check 3D density for cavity/arch mode
  const sampleDensity = useCallback((wx: number, wy: number, wz: number, cfg: TerrainConfig): boolean => {
    if (cfg.algorithm !== 'density_3d') return false;
    const n = noise.noise3D(wx * cfg.broadFreq, wy * cfg.broadFreq * 1.5, wz * cfg.broadFreq);
    const density = (cfg.baseHeight - wy) / 10 + n * cfg.densityStrength;
    return density > 0;
  }, [noise]);

  // ==========================================================================
  // 4. THREE.JS SCENE SETUP
  // ==========================================================================

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0e14);
    scene.fog = new THREE.FogExp2(0x0a0e14, 0.008);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.5, 1000);
    camera.position.set(60, 50, 70);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    rendererRef.current = renderer;

    const composer = new EffectComposer(renderer);
    // Keep the glow buffer bounded on high-DPI displays.
    composer.setPixelRatio(1);
    composer.addPass(new RenderPass(scene, camera));
    const ao = new OpaqueSSAOPass(scene, camera, width, height, 16);
    ao.kernelRadius = 12;
    ao.minDistance = 0.001;
    ao.maxDistance = 0.035;
    ao.enabled = false;
    composer.addPass(ao);
    aoRef.current = ao;
    const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.5, 0.45, 0.65);
    const output = new OutputPass();
    composer.addPass(bloom);
    composer.addPass(output);
    composerRef.current = composer;
    bloomRef.current = bloom;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 + 0.1;
    controls.target.set(0, 10, 0);
    controlsRef.current = controls;

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xddeeff, 0x1b2533, 1.2);
    hemiLight.name = 'terrain-hemi';
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfffaed, 2.0);
    dirLight.name = 'terrain-key';
    dirLight.position.set(80, 120, 60);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    // Subtle blue fill light
    const fillLight = new THREE.DirectionalLight(0x4080ff, 0.6);
    fillLight.name = 'terrain-fill';
    fillLight.position.set(-60, 40, -60);
    scene.add(fillLight);

    // Ground helper grid
    const grid = new THREE.GridHelper(300, 30, 0x1f2e3d, 0x121a24);
    grid.name = 'terrain-grid';
    grid.position.y = -0.01;
    scene.add(grid);

    // Terrain Group
    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);
    terrainGroupRef.current = terrainGroup;

    let contextLost = false;
    let animId: number | null = null;
    let frameCount = 0;
    let lastFpsUpdate = performance.now();

    // Handle Window Resize
    const handleResize = () => {
      if (contextLost || !containerRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      if (w <= 0 || h <= 0) return;
      cameraRef.current.aspect = w / h;
      if (cinematicRef.current && panelsVisibleRef.current) cameraRef.current.setViewOffset(w, h, -Math.min(130, w * 0.1), 0, w, h);
      else cameraRef.current.clearViewOffset();
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const stopLoop = () => {
      if (animId !== null) {
        cancelAnimationFrame(animId);
        animId = null;
      }
    };

    // Render Loop
    const animate = () => {
      if (contextLost) {
        animId = null;
        return;
      }
      animId = requestAnimationFrame(animate);
      controls.update();
      if (cinematicRef.current) composer.render();
      else renderer.render(scene, camera);

      frameCount++;
      const now = performance.now();
      const elapsed = now - lastFpsUpdate;
      if (elapsed >= 500) {
        const measured = Math.round((frameCount * 1000) / elapsed);
        setStats(s => ({ ...s, fps: Number.isFinite(measured) && measured > 0 ? measured : 60 }));
        frameCount = 0;
        lastFpsUpdate = now;
      }
    };
    const startLoop = () => {
      if (contextLost || animId !== null) return;
      frameCount = 0;
      lastFpsUpdate = performance.now();
      animId = requestAnimationFrame(animate);
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stopLoop();
    };
    const handleContextRestored = () => {
      contextLost = false;
      handleResize();
      startLoop();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    startLoop();

    return () => {
      stopLoop();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
      controls.dispose();
      ao.dispose();
      scene.background = null;
      scene.environment = null;
      activeSkyRef.current?.texture.dispose();
      activeSkyRef.current = null;
      aoRef.current = null;
      bloom.dispose();
      output.dispose();
      composer.dispose();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      dirLight.shadow.map?.dispose();
      composerRef.current = null;
      bloomRef.current = null;
      bboxMeshRef.current = null;
      terrainGroupRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      renderer.dispose();
    };
  }, []);

  // ==========================================================================
  // 5. REBUILD MESH ON CONFIG CHANGE
  // ==========================================================================

  const rebuildTerrain = useCallback(() => {
    if (!sceneRef.current || !terrainGroupRef.current) return;
    const group = terrainGroupRef.current;

    // Clear previous objects
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (child instanceof THREE.InstancedMesh) child.dispose();
      const disposableChild = child as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      disposableChild.geometry?.dispose();
      if (disposableChild.material) {
        if (Array.isArray(disposableChild.material)) {
          disposableChild.material.forEach(material => material.dispose());
        } else {
          disposableChild.material.dispose();
        }
      }
    }
    // Drop Three's references to the removed meshes before allocating a new crop.
    rendererRef.current?.renderLists.dispose();

    const t0 = performance.now();

    const { sizeX, sizeZ, sizeY, offsetX, offsetZ, step, yCutoff, algorithm, theme, renderMode } = config;
    const themeColors = THEMES[theme] || THEMES.nature;

    const cols = Math.floor(sizeX / step);
    const rows = Math.floor(sizeZ / step);

    const metropolis = algorithm === 'copper_metropolis' ? generateCopperMetropolis(config) : null;
    const hyperloop = algorithm === 'verdant_hyperloop' ? generateVerdantHyperloop(config) : null;
    hyperloopOverviewRef.current = hyperloop?.overviewView ?? null;
    hyperloopViewsRef.current = hyperloop?.landmarkViews ?? [];
    hyperloopViewIndexRef.current = 0;
    const conduit = algorithm === 'sunset_conduit' ? generateSunsetConduit(config) : null;
    conduitOverviewRef.current = conduit?.overviewView ?? null;
    conduitViewsRef.current = conduit?.landmarkViews ?? [];
    conduitViewIndexRef.current = 0;
    const aeroglass = algorithm === 'aeroglass_valley' ? generateAeroglassValley(config) : null;
    aeroglassOverviewRef.current = aeroglass?.overviewView ?? null;
    aeroglassViewsRef.current = aeroglass?.landmarkViews ?? [];
    aeroglassViewIndexRef.current = 0;
    const skyweave = algorithm === 'skyweave_interchange' ? generateSkyweaveInterchange(config) : null;
    skyweaveOverviewRef.current = skyweave?.overviewView ?? null;
    skyweaveViewsRef.current = skyweave?.landmarkViews ?? [];
    skyweaveViewIndexRef.current = 0;
    const harbor = algorithm === 'colossus_harbor' ? generateColossusHarbor(config) : null;
    harborOverviewRef.current = harbor?.overviewView ?? null;
    statueViewsRef.current = harbor?.statueViews ?? [];
    statueIndexRef.current = 0;
    const canyon = algorithm === 'titan_canyon' ? generateTitanCanyon(config) : null;
    const foundry = algorithm === 'astral_foundry' ? generateAstralFoundry(config) : null;
    canyonOverviewRef.current = canyon?.overviewView ?? null;
    platformViewRef.current = skyweave?.deckView ?? aeroglass?.deckView ?? conduit?.deckView ?? hyperloop?.deckView ?? harbor?.deckView ?? canyon?.deckView ?? foundry?.deckView ?? null;
    const city = skyweave ?? aeroglass ?? conduit ?? hyperloop ?? harbor ?? canyon ?? foundry ?? metropolis ?? (algorithm === 'aether_archipelago' ? generateAetherArchipelago(config)
      : algorithm === 'brutalist_dusk' ? generateBrutalistDusk(config)
      : algorithm === 'neon_rain' ? generateNeonRain(config)
      : algorithm === 'neon_nexus' ? generateNeonNexus(config) : null);

    const heights: number[][] = [];
    let minY = Infinity;
    let maxY = -Infinity;
    let sumY = 0;
    let sampleCount = 0;

    // Heightmap calculation
    for (let x = 0; x < cols; x++) {
      heights[x] = [];
      const wx = offsetX + (x - cols / 2) * step;
      for (let z = 0; z < rows; z++) {
        const wz = offsetZ + (z - rows / 2) * step;
        const h = city
          ? city.heights[Math.min(city.width - 1, Math.floor(x * step)) + Math.min(city.depth - 1, Math.floor(z * step)) * city.width]
          : Math.min(sizeY, Math.max(0, sampleHeight(wx, wz, config)));
        heights[x][z] = h;
        minY = Math.min(minY, h);
        maxY = Math.max(maxY, h);
        sumY += h;
        sampleCount++;
      }
    }

    const t1 = performance.now();

    // Adjust Scene Atmosphere & Fog
    if (sceneRef.current) {
      const isNexus = algorithm === 'neon_nexus';
      const isCopper = algorithm === 'copper_metropolis';
      const isRain = algorithm === 'neon_rain';
      const isBrutal = algorithm === 'brutalist_dusk';
      const isAether = algorithm === 'aether_archipelago';
      const isFoundry = algorithm === 'astral_foundry';
      const isHarbor = algorithm === 'colossus_harbor';
      const isCanyon = algorithm === 'titan_canyon';
      const isHyperloop = algorithm === 'verdant_hyperloop';
      const isConduit = algorithm === 'sunset_conduit';
      const isAeroglass = algorithm === 'aeroglass_valley';
      const isSkyweave = algorithm === 'skyweave_interchange';
      if (controlsRef.current) controlsRef.current.maxPolarAngle = isSkyweave || isAeroglass || isConduit || isHyperloop || isFoundry || isCanyon || isHarbor ? Math.PI * 0.85 : Math.PI / 2 + 0.1;
      const composed = isSkyweave || isNexus || isCopper || isRain || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass;
      if (aoRef.current) aoRef.current.enabled = isSkyweave || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass;
      cinematicRef.current = composed;
      if (rendererRef.current) {
        rendererRef.current.toneMapping = composed ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
        rendererRef.current.toneMappingExposure = isSkyweave ? 0.98 : isAeroglass ? 0.96 : isConduit ? 1.0 : isHyperloop ? 1.03 : isHarbor ? 1.05 : isCanyon ? 1.14 : isFoundry ? 1.12 : isAether ? 1.05 : isBrutal ? 1.12 : isRain ? 1.1 : isCopper ? 0.92 : isNexus ? 1.05 : 1;
      }
      if (bloomRef.current) {
        bloomRef.current.threshold = isSkyweave ? 1.42 : isAeroglass ? 1.32 : 0.65;
        bloomRef.current.strength = isSkyweave ? config.weaveGlow : isAeroglass ? config.aeroGlow : isConduit ? config.conduitGlow : isHyperloop ? config.loopGlow : isHarbor ? config.harborGlow : isCanyon ? config.canyonGlow : isFoundry ? config.forgeGlow : isAether ? config.aetherGlow : isBrutal ? config.brutalGlow : isRain ? config.rainGlow : isCopper ? 0 : config.nexusGlow;
      }
      if (cameraRef.current && containerRef.current) {
        const { clientWidth: w, clientHeight: h } = containerRef.current;
        if (w > 0 && h > 0) {
          if (composed && panelsVisibleRef.current) cameraRef.current.setViewOffset(w, h, -Math.min(130, w * 0.1), 0, w, h);
          else cameraRef.current.clearViewOffset();
          cameraRef.current.updateProjectionMatrix();
        }
      }
      const hemi = sceneRef.current.getObjectByName('terrain-hemi') as THREE.HemisphereLight;
      const key = sceneRef.current.getObjectByName('terrain-key') as THREE.DirectionalLight;
      const fill = sceneRef.current.getObjectByName('terrain-fill') as THREE.DirectionalLight;
      fill.intensity = isHyperloop ? 1.05 : isHarbor ? 0.55 : isCanyon ? 0.8 : isFoundry ? 1.1 : isAether ? 0.6 : isBrutal ? 0.55 : 0.6;
      fill.color.setHex(isHyperloop ? 0xa4b5e0 : isHarbor ? 0x93b6cc : isCanyon ? 0x98bedb : isFoundry ? 0x8ac6e8 : isAether ? 0x9eaedb : isBrutal ? 0x8da3c5 : 0x4080ff);
      fill.position.set(isHyperloop ? 140 : -60, isHyperloop ? 90 : 40, isHyperloop ? 130 : -60);
      hemi.intensity = isHyperloop ? 1.45 : isHarbor ? 0.9 : isCanyon ? 1.85 : isFoundry ? 1.65 : isAether ? 1.8 : isBrutal ? 1.4 : isRain ? 2.1 : isCopper ? 0.95 : isNexus ? 1.7 : 1.2;
      hemi.color.setHex(isHyperloop ? 0xa8b8e6 : isHarbor ? 0xc4ccd2 : isCanyon ? 0xb2c7dc : isFoundry ? 0xb1c8e8 : isAether ? 0xc2cbe8 : isBrutal ? 0xa6b5cc : isRain ? 0xb1cce6 : isCopper ? 0xd5eaff : isNexus ? 0x8bb9e9 : 0xddeeff);
      hemi.groundColor.setHex(isHyperloop ? 0x4c3f58 : isHarbor ? 0x675741 : isCanyon ? 0x625449 : isFoundry ? 0x393644 : isAether ? 0x63546b : isBrutal ? 0x4a4342 : isRain ? 0x253f63 : isCopper ? 0x88775d : 0x1b2533);
      key.intensity = isHyperloop ? 4.1 : isHarbor ? 3.7 : isCanyon ? 3.6 : isFoundry ? 4.3 : isAether ? 3.8 : isBrutal ? 3.5 : isRain ? 2.5 : isCopper ? 2.8 : isNexus ? 1.5 : 2;
      key.color.setHex(isHyperloop ? 0xffbc75 : isHarbor ? 0xffd69b : isCanyon ? 0xffd7ab : isFoundry ? 0xffd09a : isAether ? 0xffd3a1 : isBrutal ? 0xffcf9d : isRain ? 0xc7dcff : isNexus ? 0x91b8e1 : 0xfffaed);
      const shadowSpan = (isCopper || isRain || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass || isSkyweave) ? Math.max(sizeX, sizeZ) * 0.72 : 5;
      if (isCopper || isRain || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass || isSkyweave) key.position.set(sizeX * 0.65, sizeY * 1.6, sizeZ * 0.42);
      else key.position.set(80, 120, 60);
      if (isBrutal) key.position.set(180, 115, 65);
      if (isAether) key.position.set(-150, 170, 80);
      if (isFoundry) key.position.set(-180, 90, -150);
      if (isCanyon) key.position.set(140, 150, 100);
      if (isHarbor) key.position.set(-150, 150, 100);
      if (isHyperloop) key.position.set(HYPERLOOP_SUN.x * 260, 125, HYPERLOOP_SUN.z * 260);
      if (isConduit) {
        // Low sunset key from the sky's sun azimuth, cool twilight fill from the opposite side.
        const sunH = Math.hypot(CONDUIT_SUN.x, CONDUIT_SUN.z) || 1;
        key.position.set(CONDUIT_SUN.x / sunH * 260, 108, CONDUIT_SUN.z / sunH * 260);
        key.intensity = 4.6;
        key.color.setHex(0xffad6a);
        fill.intensity = 0.7;
        fill.color.setHex(0x8e9fe0);
        fill.position.set(-CONDUIT_SUN.x / sunH * 160, 85, -CONDUIT_SUN.z / sunH * 160);
        hemi.intensity = 0.85;
        hemi.color.setHex(0x93a2d4);
        hemi.groundColor.setHex(0x3f3444);
      }
      if (isSkyweave) {
        // Bright morning key light from the sky's sun, cool azure fill and green ground bounce.
        const sunLen = Math.hypot(SKYWEAVE_SUN.x, SKYWEAVE_SUN.y, SKYWEAVE_SUN.z) || 1;
        key.position.set((SKYWEAVE_SUN.x / sunLen) * 300, (SKYWEAVE_SUN.y / sunLen) * 300 + 60, (SKYWEAVE_SUN.z / sunLen) * 300);
        key.intensity = 2.5;
        key.color.setHex(0xfff3e0);
        fill.intensity = 0.6;
        fill.color.setHex(0x92c4f2);
        fill.position.set(-(SKYWEAVE_SUN.x / sunLen) * 180, 120, -(SKYWEAVE_SUN.z / sunLen) * 180);
        hemi.intensity = 0.95;
        hemi.color.setHex(0x9ad0ff);
        hemi.groundColor.setHex(0x435f3a);
      }
      if (isAeroglass) {
        // Crisp sunlit daytime key matching the sky sun, clear azure sky fill and natural foliage bounce.
        const sunLen = Math.hypot(AEROGLASS_SUN.x, AEROGLASS_SUN.y, AEROGLASS_SUN.z) || 1;
        key.position.set((AEROGLASS_SUN.x / sunLen) * 280, (AEROGLASS_SUN.y / sunLen) * 280 + 70, (AEROGLASS_SUN.z / sunLen) * 280);
        key.intensity = 2.45;
        key.color.setHex(0xfff5e4);
        fill.intensity = 0.58;
        fill.color.setHex(0x8ec2f4);
        fill.position.set(-(AEROGLASS_SUN.x / sunLen) * 180, 110, -(AEROGLASS_SUN.z / sunLen) * 180);
        hemi.intensity = 0.95;
        hemi.color.setHex(0x98d0ff);
        hemi.groundColor.setHex(0x3f5e39);
      }
      key.shadow.camera.left = -shadowSpan;
      key.shadow.camera.right = shadowSpan;
      key.shadow.camera.top = shadowSpan;
      key.shadow.camera.bottom = -shadowSpan;
      key.shadow.camera.far = (isCopper || isRain || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass || isSkyweave) ? Math.max(sizeX, sizeY, sizeZ) * 5 : 500;
      key.shadow.camera.updateProjectionMatrix();
      key.shadow.normalBias = (isCopper || isRain || isBrutal || isAether || isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass || isSkyweave) ? 0.06 : 0;
      // Static industrial geometry only needs a fresh shadow map after regeneration.
      key.shadow.autoUpdate = !(isFoundry || isCanyon || isHarbor || isHyperloop || isConduit || isAeroglass || isSkyweave);
      key.shadow.needsUpdate = true;
      const grid = sceneRef.current.getObjectByName('terrain-grid');
      if (grid) grid.visible = !composed;
      sceneRef.current.environment = null;
      const skyConfig: { preset: string; create: () => THREE.CanvasTexture; env: boolean; fogColor: number; fogDensity: number } | null =
        isSkyweave ? { preset: 'skyweave_interchange', create: createSkyweaveSky, env: true, fogColor: 0xc9e0f0, fogDensity: 0.00062 }
        : isAeroglass ? { preset: 'aeroglass_valley', create: createAeroglassSky, env: true, fogColor: 0xc8dff0, fogDensity: 0.00072 }
        : isConduit ? { preset: 'sunset_conduit', create: createConduitSky, env: true, fogColor: 0x6a5a74, fogDensity: 0.0013 }
        : isHyperloop ? { preset: 'verdant_hyperloop', create: createHyperloopSky, env: true, fogColor: 0x4f4362, fogDensity: 0.00112 }
        : isHarbor ? { preset: 'colossus_harbor', create: createHarborSky, env: true, fogColor: 0x7f8584, fogDensity: 0.00145 }
        : isCanyon ? { preset: 'titan_canyon', create: createCanyonSky, env: true, fogColor: 0x6c7989, fogDensity: 0.0036 }
        : isFoundry ? { preset: 'astral_foundry', create: createAstralSky, env: true, fogColor: 0x62748c, fogDensity: 0.0022 }
        : isAether ? { preset: 'aether_archipelago', create: createAetherSky, env: false, fogColor: 0xb5a4b8, fogDensity: 0.0014 }
        : isBrutal ? { preset: 'brutalist_dusk', create: createDuskSky, env: false, fogColor: 0x6a7487, fogDensity: 0.0018 }
        : null;

      if (activeSkyRef.current && activeSkyRef.current.preset !== skyConfig?.preset) {
        sceneRef.current.background = null;
        sceneRef.current.environment = null;
        activeSkyRef.current.texture.dispose();
        activeSkyRef.current = null;
      }

      if (skyConfig) {
        if (!activeSkyRef.current) {
          activeSkyRef.current = { preset: skyConfig.preset, texture: skyConfig.create() };
        }
        sceneRef.current.background = activeSkyRef.current.texture;
        if (skyConfig.env) {
          sceneRef.current.environment = activeSkyRef.current.texture;
        }
        sceneRef.current.fog = new THREE.FogExp2(skyConfig.fogColor, skyConfig.fogDensity);
      } else if (isRain) {
        sceneRef.current.background = new THREE.Color(0x07122c);
        sceneRef.current.fog = new THREE.FogExp2(0x123969, 0.0038);
      } else if (isCopper) {
        sceneRef.current.background = new THREE.Color(0x78b5e4);
        sceneRef.current.fog = new THREE.FogExp2(0xa4c3d8, 0.0011);
      } else if (isNexus) {
        sceneRef.current.background = new THREE.Color(0x101e36);
        sceneRef.current.fog = new THREE.FogExp2(0x173859, 0.0038);
      } else if (algorithm === 'cyber_megastructure') {
        sceneRef.current.background = new THREE.Color(0x060b18);
        sceneRef.current.fog = new THREE.FogExp2(0x060b18, 0.003);
      } else if (algorithm === 'cyberpunk_city') {
        sceneRef.current.background = new THREE.Color(0x060811);
        sceneRef.current.fog = new THREE.FogExp2(0x060811, 0.007);
      } else if (algorithm === 'mandelbox_dusk') {
        sceneRef.current.background = new THREE.Color(0x120c24);
        sceneRef.current.fog = new THREE.FogExp2(0x120c24, 0.0065);
      } else {
        sceneRef.current.background = new THREE.Color(0x0a0e14);
        sceneRef.current.fog = new THREE.FogExp2(0x0a0e14, 0.008);
      }
    }

    if (algorithm === 'cyber_megastructure') {
      const cyanFill = new THREE.PointLight(0x00e5ff, 55, Math.max(sizeX, sizeZ) * 1.8, 1.6);
      cyanFill.position.set(-sizeX * 0.28, sizeY * 0.72, sizeZ * 0.18);
      group.add(cyanFill);

      const magentaFill = new THREE.PointLight(0xff2f92, 42, Math.max(sizeX, sizeZ) * 1.6, 1.7);
      magentaFill.position.set(sizeX * 0.3, sizeY * 0.48, -sizeZ * 0.22);
      group.add(magentaFill);
    }

    let emittedCount = cols * rows;

    // ------------------------------------------------------------------------
    // A. VOXEL INSTANCED MESH
    // ------------------------------------------------------------------------
    if (renderMode === 'voxel') {
      let voxelList: TerrainVoxel[] = [];

      const colorSurface = new THREE.Color(themeColors.surface);
      const colorMiddle = new THREE.Color(themeColors.middle);
      const colorDeep = new THREE.Color(themeColors.deep);

      if (city) {
        voxelList = city.voxels;
      } else if (algorithm === 'cyber_megastructure') {
        voxelList = generateCyberMegastructureVoxels(cols, rows, step, config);
      } else if (algorithm === 'cyberpunk_city') {
        voxelList = generateCyberpunkCityVoxels(cols, rows, step, config);
      } else if (algorithm === 'mandelbox_dusk') {
        voxelList = generateMandelboxDuskVoxels(cols, rows, step, config);
      } else if (algorithm === 'density_3d') {
        // True 3D Density cavity sampling
        for (let ix = 0; ix < cols; ix++) {
          const wx = offsetX + (ix - cols / 2) * step;
          const posX = (ix - cols / 2) * step;
          for (let iz = 0; iz < rows; iz++) {
            const wz = offsetZ + (iz - rows / 2) * step;
            const posZ = (iz - rows / 2) * step;
            for (let y = 0; y <= Math.min(sizeY, yCutoff); y++) {
              if (sampleDensity(wx, y, wz, config)) {
                let c = colorDeep;
                if (y >= sizeY * 0.7) c = colorSurface;
                else if (y >= sizeY * 0.4) c = colorMiddle;
                voxelList.push({ x: posX, y, z: posZ, color: c.getHex() });
              }
            }
          }
        }
      } else {
        for (let ix = 0; ix < cols; ix++) {
          const posX = (ix - cols / 2) * step;
          for (let iz = 0; iz < rows; iz++) {
            const posZ = (iz - rows / 2) * step;
            const topH = heights[ix][iz];
            const clampedTop = Math.min(topH, yCutoff);

            // Render top block and visible underground blocks down to topH - 5
            for (let y = Math.max(0, clampedTop - 4); y <= clampedTop; y++) {
              let c = colorDeep;
              if (y === topH) c = colorSurface;
              else if (y >= topH - 2) c = colorMiddle;
              voxelList.push({ x: posX, y, z: posZ, color: c.getHex() });
            }
          }
        }
      }

      const totalVoxels = voxelList.length;
      emittedCount = totalVoxels;
      if (totalVoxels > 0) {
        const isTranslucentVoxel = (voxel: TerrainVoxel) =>
          voxel.material === 'translucent' || (voxel.transparency !== undefined && voxel.transparency > 0);
        const solidVoxels = voxelList.filter(voxel => !voxel.emissive && !isTranslucentVoxel(voxel));
        const translucentVoxels = voxelList.filter(isTranslucentVoxel);
        const neonVoxels = voxelList.filter(voxel => voxel.emissive || voxel.material === 'emissive');

        const addVoxelBatch = (batch: TerrainVoxel[], material: THREE.Material, glows: boolean) => {
          if (batch.length === 0) {
            material.dispose();
            return;
          }

          const boxGeo = new THREE.BoxGeometry(1, 1, 1);
          const instanced = new THREE.InstancedMesh(boxGeo, material, batch.length);
          instanced.castShadow = !glows;
          instanced.receiveShadow = !glows;

          const dummy = new THREE.Object3D();
          const dummyColor = new THREE.Color();
          for (let i = 0; i < batch.length; i++) {
            const voxel = batch[i];
            const sizeX = voxel.sizeX ?? step;
            const sizeY = voxel.sizeY ?? 1;
            const sizeZ = voxel.sizeZ ?? step;
            dummy.position.set(voxel.x, voxel.y + sizeY / 2, voxel.z);
            dummy.scale.set(sizeX, sizeY, sizeZ);
            dummy.updateMatrix();
            instanced.setMatrixAt(i, dummy.matrix);
            dummyColor.setHex(voxel.color);
            if ((algorithm === 'skyweave_interchange' || algorithm === 'aeroglass_valley' || algorithm === 'neon_nexus' || algorithm === 'neon_rain' || algorithm === 'brutalist_dusk' || algorithm === 'aether_archipelago' || algorithm === 'astral_foundry' || algorithm === 'colossus_harbor' || algorithm === 'titan_canyon' || algorithm === 'verdant_hyperloop' || algorithm === 'sunset_conduit') && glows) dummyColor.multiplyScalar(voxel.intensity ?? 1);
            instanced.setColorAt(i, dummyColor);
          }

          instanced.instanceMatrix.needsUpdate = true;
          if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
          group.add(instanced);
        };

        const makeSolidMaterial = () =>
          algorithm === 'skyweave_interchange'
            ? createSkyweaveNormalMaterial(skyweave?.origin.x ?? offsetX, skyweave?.origin.z ?? offsetZ, config.weaveWrap !== false)
            : algorithm === 'aeroglass_valley'
            ? createAeroglassNormalMaterial(offsetX, offsetZ)
            : algorithm === 'sunset_conduit'
            ? createConduitMaterial(offsetX, offsetZ)
            : algorithm === 'verdant_hyperloop'
            ? createHyperloopMaterial(offsetX, offsetZ)
            : algorithm === 'colossus_harbor'
            ? createHarborMaterial(config.harborWear, offsetX, offsetZ)
            : algorithm === 'titan_canyon'
            ? createCanyonMaterial(config.canyonWear, offsetX, offsetZ)
            : algorithm === 'astral_foundry'
            ? createFoundryMaterial(config.forgeWear, offsetX, offsetZ)
            : algorithm === 'aether_archipelago'
            ? createAetherMaterial()
            : algorithm === 'brutalist_dusk'
            ? createConcreteMaterial(config.brutalWeathering)
            : algorithm === 'neon_rain'
            ? new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.35 })
            : algorithm === 'copper_metropolis'
            ? new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 })
            : algorithm === 'neon_nexus'
            ? new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.24, emissive: 0x0b1b2f, emissiveIntensity: 0.7 })
            : algorithm === 'cyber_megastructure'
            ? new THREE.MeshStandardMaterial({
                roughness: 0.58,
                metalness: 0.32,
                emissive: 0x07152c,
                emissiveIntensity: 0.55,
              })
            : new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.2 });

        let solidMicroIndex: SolidMicroBrickIndex | null = null;
        if (algorithm === 'skyweave_interchange' || algorithm === 'aeroglass_valley') {
          const isMicroCube = (v: TerrainVoxel) => v.sizeX === 0.125 && v.sizeY === 0.125 && v.sizeZ === 0.125;
          const solidUnits = solidVoxels.filter(v => !isMicroCube(v));
          const solidMicros = solidVoxels.filter(isMicroCube);
          addVoxelBatch(solidUnits, makeSolidMaterial(), false);
          if (solidMicros.length > 0) {
            const built = buildSolidMicroVoxelGeometry(solidMicros, solidUnits);
            if (built) {
              solidMicroIndex = built.index;
              const microMat = makeSolidMaterial();
              microMat.vertexColors = true;
              const microMesh = new THREE.Mesh(built.geometry, microMat);
              microMesh.castShadow = true;
              microMesh.receiveShadow = true;
              group.add(microMesh);
            }
          }
        } else {
          addVoxelBatch(solidVoxels, makeSolidMaterial(), false);
        }
        // Emissive voxels (including Space 1-100% glow levels) use each cube's HDR
        // instance colour; normal blocks have no emissive contribution.
        let lightMaterial: THREE.Material;
        if (algorithm === 'aeroglass_valley' || algorithm === 'skyweave_interchange') {
          lightMaterial = createAeroglassEmissiveMaterial();
        } else if (algorithm === 'neon_rain' || algorithm === 'brutalist_dusk' || algorithm === 'aether_archipelago' || algorithm === 'astral_foundry' || algorithm === 'colossus_harbor' || algorithm === 'titan_canyon' || algorithm === 'verdant_hyperloop' || algorithm === 'sunset_conduit') {
          const emissiveMaterial = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1, toneMapped: false });
          emissiveMaterial.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance *= vColor.rgb;\n#endif');
          };
          lightMaterial = emissiveMaterial;
        } else {
          lightMaterial = new THREE.MeshBasicMaterial({ fog: algorithm === 'neon_nexus', toneMapped: false });
        }
        addVoxelBatch(neonVoxels, lightMaterial, true);

        // Space 1-100% translucent glass bucket: face-culled continuous crystal mesh rendered after opaques.
        if (translucentVoxels.length > 0) {
          const glassGeo = buildTranslucentVoxelGeometry(translucentVoxels, solidVoxels, step, solidMicroIndex);
          if (glassGeo) {
            const glassMat = createAeroglassTranslucentMaterial(offsetX, offsetZ);
            const glassMesh = new THREE.Mesh(glassGeo, glassMat);
            glassMesh.castShadow = false;
            glassMesh.receiveShadow = false;
            glassMesh.renderOrder = 10;
            glassMesh.userData.voxelTranslucent = true;
            group.add(glassMesh);
          }
        }
      }
    }
    // ------------------------------------------------------------------------
    // B. SMOOTH SURFACE MESH / WIREFRAME
    // ------------------------------------------------------------------------
    else {
      const planeGeo = new THREE.PlaneGeometry(
        sizeX,
        sizeZ,
        cols - 1,
        rows - 1
      );
      planeGeo.rotateX(-Math.PI / 2);

      const posAttr = planeGeo.attributes.position;
      const count = posAttr.count;
      const colors = new Float32Array(count * 3);

      const colorSurface = new THREE.Color(themeColors.surface);
      const colorMiddle = new THREE.Color(themeColors.middle);
      const colorDeep = new THREE.Color(themeColors.deep);
      const tmpColor = new THREE.Color();

      let ptr = 0;
      for (let iz = 0; iz < rows; iz++) {
        for (let ix = 0; ix < cols; ix++) {
          const h = Math.min(heights[ix][iz], yCutoff);
          posAttr.setY(ptr, h);

          const factor = (h - minY) / (maxY - minY || 1);
          if (factor > 0.6) {
            tmpColor.lerpColors(colorMiddle, colorSurface, (factor - 0.6) / 0.4);
          } else {
            tmpColor.lerpColors(colorDeep, colorMiddle, factor / 0.6);
          }
          colors[ptr * 3] = tmpColor.r;
          colors[ptr * 3 + 1] = tmpColor.g;
          colors[ptr * 3 + 2] = tmpColor.b;
          ptr++;
        }
      }

      planeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      planeGeo.computeVertexNormals();

      const meshMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.8,
        wireframe: renderMode === 'wireframe',
      });

      const mesh = new THREE.Mesh(planeGeo, meshMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Update Bounding Box outline
    if (bboxMeshRef.current && sceneRef.current) {
      sceneRef.current.remove(bboxMeshRef.current);
      bboxMeshRef.current.geometry.dispose();
      (bboxMeshRef.current.material as THREE.Material).dispose();
    }
    const boundsGeometry = new THREE.BoxGeometry(sizeX, sizeY, sizeZ);
    const boundsMaterial = new THREE.MeshBasicMaterial();
    const boxHelper = new THREE.BoxHelper(new THREE.Mesh(boundsGeometry, boundsMaterial), 0x38bdf8);
    boundsGeometry.dispose();
    boundsMaterial.dispose();
    boxHelper.position.set(0, sizeY / 2, 0);
    sceneRef.current.add(boxHelper);
    bboxMeshRef.current = boxHelper;
    boxHelper.visible = algorithm !== 'skyweave_interchange' && algorithm !== 'aeroglass_valley' && algorithm !== 'sunset_conduit' && algorithm !== 'verdant_hyperloop' && algorithm !== 'colossus_harbor' && algorithm !== 'titan_canyon' && algorithm !== 'astral_foundry' && algorithm !== 'aether_archipelago' && algorithm !== 'brutalist_dusk' && algorithm !== 'neon_nexus' && algorithm !== 'copper_metropolis' && algorithm !== 'neon_rain';

    const t2 = performance.now();

    setStats(s => ({
      ...s,
      voxelCount: emittedCount,
      minY,
      maxY,
      avgY: sampleCount > 0 ? parseFloat((sumY / sampleCount).toFixed(1)) : 0,
      calcTimeMs: parseFloat((t1 - t0).toFixed(2)),
      meshTimeMs: parseFloat((t2 - t1).toFixed(2)),
    }));

    // Draw 2D Mini Heightmap
    if (miniMapRef.current) {
      const cvs = miniMapRef.current;
      const ctx = cvs.getContext('2d');
      if (ctx) {
        cvs.width = cols;
        cvs.height = rows;
        const imgData = ctx.createImageData(cols, rows);
        for (let x = 0; x < cols; x++) {
          for (let z = 0; z < rows; z++) {
            const h = heights[x][z];
            const norm = (h - minY) / (maxY - minY || 1);
            const idx = (z * cols + x) * 4;
            imgData.data[idx] = Math.round(norm * 240 + 15);
            imgData.data[idx + 1] = Math.round((1 - Math.abs(norm - 0.5) * 2) * 200 + 40);
            imgData.data[idx + 2] = Math.round((1 - norm) * 220 + 30);
            imgData.data[idx + 3] = 255;
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }
    }
  }, [config, sampleHeight, sampleDensity]);

  // Re-run terrain build on config update
  useEffect(() => {
    rebuildTerrain();
  }, [rebuildTerrain]);

  useEffect(() => {
    panelsVisibleRef.current = panelsVisible;
    const camera = cameraRef.current, container = containerRef.current;
    if (!camera || !container) return;
    const { clientWidth: w, clientHeight: h } = container;
    if (w <= 0 || h <= 0) return;
    if (cinematicRef.current && panelsVisible) camera.setViewOffset(w, h, -Math.min(130, w * 0.1), 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }, [panelsVisible]);

  useEffect(() => {
    if (!cameraRef.current || !controlsRef.current) return;
    if (config.algorithm === 'astral_foundry') {
      cameraRef.current.position.set(90, 84, -138);
      controlsRef.current.target.set(-20, 65, 20);
      controlsRef.current.update();
      return;
    }
    if (config.algorithm === 'aether_archipelago') {
      cameraRef.current.position.set(151, 129, 188);
      controlsRef.current.target.set(-6, 76, -8);
      controlsRef.current.update();
      return;
    }
    if (config.algorithm === 'brutalist_dusk') {
      cameraRef.current.position.set(110, 105, 200);
      controlsRef.current.target.set(0, 54, -8);
      controlsRef.current.update();
      return;
    }
    if (config.algorithm === 'neon_rain') {
      cameraRef.current.position.set(158, 108, 166);
      controlsRef.current.target.set(0, 38, 0);
      controlsRef.current.update();
      return;
    }
    if (config.algorithm === 'copper_metropolis') {
      cameraRef.current.position.set(150, 113, 171);
      controlsRef.current.target.set(-4, 33, -6);
      controlsRef.current.update();
      return;
    }
    if (config.algorithm !== 'neon_nexus') return;
    cameraRef.current.position.set(88, 58, 106);
    controlsRef.current.target.set(0, 27, 0);
    controlsRef.current.update();
  }, [config.algorithm]);

  useEffect(() => {
    const view = config.algorithm === 'skyweave_interchange' ? skyweaveOverviewRef.current : config.algorithm === 'aeroglass_valley' ? aeroglassOverviewRef.current : config.algorithm === 'sunset_conduit' ? conduitOverviewRef.current : config.algorithm === 'verdant_hyperloop' ? hyperloopOverviewRef.current : config.algorithm === 'colossus_harbor' ? harborOverviewRef.current : config.algorithm === 'titan_canyon' ? canyonOverviewRef.current : null;
    if (!view || !cameraRef.current || !controlsRef.current) return;
    const { position, target } = view;
    cameraRef.current.position.set(position.x, position.y, position.z);
    controlsRef.current.target.set(target.x, target.y, target.z);
    controlsRef.current.update();
  }, [config.algorithm, config.offsetX, config.offsetZ, config.seed]);

  // Camera presets
  const setCameraView = (view: 'iso' | 'top' | 'front' | 'side' | 'street' | 'foundry_deck' | 'sculpture' | 'landmark' | 'conduit_landmark' | 'aeroglass_landmark' | 'skyweave_landmark') => {
    if (!cameraRef.current || !controlsRef.current) return;
    const { sizeX, sizeY, sizeZ } = config;
    const maxDim = Math.max(sizeX, sizeZ, sizeY);

    if (view === 'skyweave_landmark' && skyweaveViewsRef.current.length) {
      const { position, target } = skyweaveViewsRef.current[skyweaveViewIndexRef.current++ % skyweaveViewsRef.current.length];
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'skyweave_interchange' && skyweaveOverviewRef.current) {
      const { position, target } = skyweaveOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'aeroglass_landmark' && aeroglassViewsRef.current.length) {
      const { position, target } = aeroglassViewsRef.current[aeroglassViewIndexRef.current++ % aeroglassViewsRef.current.length];
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'aeroglass_valley' && aeroglassOverviewRef.current) {
      const { position, target } = aeroglassOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'conduit_landmark' && conduitViewsRef.current.length) {
      const { position, target } = conduitViewsRef.current[conduitViewIndexRef.current++ % conduitViewsRef.current.length];
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'sunset_conduit' && conduitOverviewRef.current) {
      const { position, target } = conduitOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'landmark' && hyperloopViewsRef.current.length) {
      const { position, target } = hyperloopViewsRef.current[hyperloopViewIndexRef.current++ % hyperloopViewsRef.current.length];
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'sculpture' && statueViewsRef.current.length) {
      const { position, target } = statueViewsRef.current[statueIndexRef.current++ % statueViewsRef.current.length];
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'verdant_hyperloop' && hyperloopOverviewRef.current) {
      const { position, target } = hyperloopOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'colossus_harbor' && harborOverviewRef.current) {
      const { position, target } = harborOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'foundry_deck' && platformViewRef.current) {
      const { position, target } = platformViewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'titan_canyon' && canyonOverviewRef.current) {
      const { position, target } = canyonOverviewRef.current;
      cameraRef.current.position.set(position.x, position.y, position.z);
      controlsRef.current.target.set(target.x, target.y, target.z);
    } else if (view === 'iso' && config.algorithm === 'astral_foundry') {
      cameraRef.current.position.set(maxDim * 0.28125, sizeY * 0.4375, -maxDim * 0.43125);
      controlsRef.current.target.set(-20, sizeY * 0.339, 20);
    } else if (view === 'street') {
      const roadX = Math.round(config.offsetX / config.nexusPitch) * config.nexusPitch - config.offsetX;
      cameraRef.current.position.set(roadX, 9, sizeZ * 0.46);
      controlsRef.current.target.set(roadX - 1, 11, -sizeZ * 0.25);
    } else if (view === 'iso' && config.algorithm === 'aether_archipelago') {
      cameraRef.current.position.set(maxDim * 0.393, maxDim * 0.336, maxDim * 0.49);
      controlsRef.current.target.set(-6, sizeY * 0.396, -8);
    } else if (view === 'iso' && config.algorithm === 'brutalist_dusk') {
      cameraRef.current.position.set(maxDim * 0.573, sizeY * 0.656, maxDim * 1.042);
      controlsRef.current.target.set(0, sizeY * 0.3375, -8);
    } else if (view === 'iso' && config.algorithm === 'neon_rain') {
      cameraRef.current.position.set(maxDim * 0.82, sizeY * 0.75, maxDim * 0.865);
      controlsRef.current.target.set(0, sizeY * 0.26, 0);
    } else if (view === 'iso' && config.algorithm === 'copper_metropolis') {
      cameraRef.current.position.set(maxDim * 0.78, maxDim * 0.59, maxDim * 0.89);
      controlsRef.current.target.set(-4, sizeY * 0.26, -6);
    } else if (view === 'iso' && config.algorithm === 'neon_nexus') {
      cameraRef.current.position.set(maxDim * 0.92, sizeY * 0.66, maxDim * 1.1);
      controlsRef.current.target.set(0, sizeY * 0.31, 0);
    } else if (view === 'iso') {
      cameraRef.current.position.set(maxDim * 1.2, maxDim * 1.0, maxDim * 1.2);
      controlsRef.current.target.set(0, sizeY * 0.3, 0);
    } else if (view === 'top') {
      cameraRef.current.position.set(0, maxDim * 2.0, 0.01);
      controlsRef.current.target.set(0, 0, 0);
    } else if (view === 'front') {
      cameraRef.current.position.set(0, sizeY * 0.4, maxDim * 1.6);
      controlsRef.current.target.set(0, sizeY * 0.4, 0);
    } else if (view === 'side') {
      cameraRef.current.position.set(maxDim * 1.6, sizeY * 0.4, 0);
      controlsRef.current.target.set(0, sizeY * 0.4, 0);
    }
    controlsRef.current.update();
  };

  // Generate copyable code
  const generatedCode = useMemo(() => {
    if (config.algorithm === 'skyweave_interchange') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, weaveRelief, weaveSkyline, weaveDensity, weaveExpressways,
        weaveDiamonds, weaveTubes, weaveTracks, weaveForest, weaveWater, weaveGlass, weaveLights, weaveGlow, weaveWrap } = config;
      return {
        ts: `${skyweaveSource}\n\n// Skyweave Interchange wraps on the 16384 x 2048 Space torus by default; Space materials normal (0), translucent 1-100% (2..101), emissive 1-100% (102..201).\nconst result = generateSkyweaveInterchange(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, weaveRelief, weaveSkyline, weaveDensity, weaveExpressways, weaveDiamonds, weaveTubes, weaveTracks, weaveForest, weaveWater, weaveGlass, weaveLights, weaveGlow, weaveWrap }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'aeroglass_valley') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, aeroRelief, aeroSkyline, aeroDensity, aeroTubes,
        aeroMonorails, aeroForest, aeroGlass, aeroHolo, aeroTraffic, aeroGlow } = config;
      return {
        ts: `${aeroglassSource}\n\n// Coordinate-addressed sunlit AeroGlass Valley using Space materials: normal (0), translucent 1-100% (2..101), emissive 1-100% (102..201).\nconst result = generateAeroglassValley(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, aeroRelief, aeroSkyline, aeroDensity, aeroTubes, aeroMonorails, aeroForest, aeroGlass, aeroHolo, aeroTraffic, aeroGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'sunset_conduit') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, conduitSkyline, conduitDensity, conduitTwist, conduitTubes,
        conduitGardens, conduitBridges, conduitTraffic, conduitLights, conduitHolo, conduitGlow } = config;
      return { ts: `${conduitSource}\n\n// Coordinate-addressed sunset conduit city. All geometry uses 1m / 0.125m normal / emissive cubes.\nconst result = generateSunsetConduit(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, conduitSkyline, conduitDensity, conduitTwist, conduitTubes, conduitGardens, conduitBridges, conduitTraffic, conduitLights, conduitHolo, conduitGlow }, null, 2)});\n`, py: '' };
    }
    if (config.algorithm === 'verdant_hyperloop') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, loopHeight, loopDensity, loopTwist,
        loopTubes, loopGardens, loopBridges, loopTraffic, loopLights, loopGlow } = config;
      return { ts: `${hyperloopSource}\n\n// Coordinate-addressed sunset eco-megacity. All geometry uses 1m / 0.125m normal / emissive cubes.\nconst result = generateVerdantHyperloop(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, loopHeight, loopDensity, loopTwist, loopTubes, loopGardens, loopBridges, loopTraffic, loopLights, loopGlow }, null, 2)});\n`, py: '' };
    }
    if (config.algorithm === 'colossus_harbor') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, harborRelief, harborStatues, harborScale,
        harborCity, harborIndustry, harborTransit, harborSteam, harborWear, harborGlow } = config;
      return { ts: `${harborSource}\n\n// Coordinate-addressed sculptural harbour. All geometry uses normal / emissive cubes.\nconst result = generateColossusHarbor(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, harborRelief, harborStatues, harborScale, harborCity, harborIndustry, harborTransit, harborSteam, harborWear, harborGlow }, null, 2)});\n`, py: '' };
    }
    if (config.algorithm === 'titan_canyon') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, canyonDepth, canyonWidth,
        canyonIndustry, canyonGears, canyonWind, canyonPipes, canyonSteam, canyonWear, canyonGlow } = config;
      return {
        ts: `${canyonSource}\n\n// World-addressed canyon crop. All geometry uses normal / emissive cubes.\nconst result = generateTitanCanyon(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, canyonDepth, canyonWidth, canyonIndustry, canyonGears, canyonWind, canyonPipes, canyonSteam, canyonWear, canyonGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'astral_foundry') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, forgeScale, forgeHeight,
        forgeDensity, forgeMachinery, forgeConduits, forgeLinks, forgeTraffic, forgeWear, forgeGlow } = config;
      return {
        ts: `${foundrySource}\n\n// Deterministic world crop, 1m / 0.125m cubes, normal / emissive.\nconst result = generateAstralFoundry(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, forgeScale, forgeHeight, forgeDensity, forgeMachinery, forgeConduits, forgeLinks, forgeTraffic, forgeWear, forgeGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'aether_archipelago') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, aetherScale, aetherDensity,
        aetherCastles, aetherForest, aetherCrystals, aetherWaterfalls, aetherBridges, aetherGlow } = config;
      return {
        ts: `${aetherSource}\n\n// Deterministic world crop; geometry uses normal / emissive materials.\nconst result = generateAetherArchipelago(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, aetherScale, aetherDensity, aetherCastles, aetherForest, aetherCrystals, aetherWaterfalls, aetherBridges, aetherGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'brutalist_dusk') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, brutalHeight, brutalDensity,
        brutalWeathering, brutalTransit, brutalPeople, brutalLights, brutalGlow } = config;
      return {
        ts: `${brutalistDuskSource}\n\n// Exact preview geometry. All cubes declare normal / emissive material.\nconst result = generateBrutalistDusk(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, brutalHeight, brutalDensity, brutalWeathering, brutalTransit, brutalPeople, brutalLights, brutalGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'neon_rain') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, rainHeight, rainLotSize,
        rainWindows, rainSigns, rainBridges, rainTraffic, rainAmount, rainGlow } = config;
      return {
        ts: `${neonRainSource}\n\n// Reproduce the preview. Each cube declares normal / emissive material.\nconst result = generateNeonRain(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, rainHeight, rainLotSize, rainWindows, rainSigns, rainBridges, rainTraffic, rainAmount, rainGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'copper_metropolis') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed,
        metropolisHeight, metropolisLots, metropolisSpread, metropolisDetail, metropolisBridges } = config;
      return {
        ts: `${copperMetropolisSource}\n\n// Exact preview parameters. Cubes use centred X/Z and bottom Y.\nconst result = generateCopperMetropolis(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, metropolisHeight, metropolisLots, metropolisSpread, metropolisDetail, metropolisBridges }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'neon_nexus') {
      const { sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed,
        nexusPitch, nexusHeight, nexusDetail, nexusWindows, nexusBridges, nexusGlow } = config;
      return {
        ts: `${neonNexusSource}\n\n// Exact preview parameters (including seed and world anchor).\nconst result = generateNeonNexus(${JSON.stringify({ sizeX, sizeY, sizeZ, offsetX, offsetZ, yCutoff, seed, nexusPitch, nexusHeight, nexusDetail, nexusWindows, nexusBridges, nexusGlow }, null, 2)});\n`,
        py: '',
      };
    }
    if (config.algorithm === 'cyber_megastructure') {
      const tsCode = `// TypeScript - Repeating Cyber Megastructure Tile Field
const tileSize = ${config.megastructureTileSize};
const maxHeight = ${config.megastructureHeight};
const tiers = ${config.megastructureTiers};
const microScale = ${config.microVoxelScale};
const detailDensity = ${config.microDetailDensity};

export function sampleCyberMegastructure(wx: number, wz: number) {
  const tileX = Math.floor((wx + tileSize / 2) / tileSize);
  const tileZ = Math.floor((wz + tileSize / 2) / tileSize);
  const lx = wx - tileX * tileSize;
  const lz = wz - tileZ * tileSize;
  const ax = Math.abs(lx), az = Math.abs(lz);
  const core = Math.max(3, Math.floor(tileSize * 0.2));

  // Three nested standard-voxel setbacks form the central megatower.
  if (Math.max(ax, az) <= core) {
    const ring = Math.max(ax, az) / core;
    return Math.floor(maxHeight * (ring <= 0.38 ? 1 : ring <= 0.72 ? 0.84 : 0.66));
  }

  // Cross lanes receive bridge decks at: tier * maxHeight / (tiers + 1).
  const bridge = (az <= 1 && ax > core) || (ax <= 1 && az > core);
  if (bridge) return Math.round((tiers * maxHeight) / (tiers + 1)) + 2;
  return 0;
}

// Attach microScale cubes to exposed facade faces when hash3(...) < detailDensity.`;

      const pyCode = `# Python - Repeating Cyber Megastructure Tile Field
TILE_SIZE = ${config.megastructureTileSize}
MAX_HEIGHT = ${config.megastructureHeight}
TIERS = ${config.megastructureTiers}
MICRO_SCALE = ${config.microVoxelScale}
DETAIL_DENSITY = ${config.microDetailDensity}

def sample_cyber_megastructure(wx: int, wz: int) -> int:
    tile_x = math.floor((wx + TILE_SIZE / 2) / TILE_SIZE)
    tile_z = math.floor((wz + TILE_SIZE / 2) / TILE_SIZE)
    lx, lz = wx - tile_x * TILE_SIZE, wz - tile_z * TILE_SIZE
    ax, az = abs(lx), abs(lz)
    core = max(3, math.floor(TILE_SIZE * 0.2))

    if max(ax, az) <= core:
        ring = max(ax, az) / core
        scale = 1.0 if ring <= 0.38 else 0.84 if ring <= 0.72 else 0.66
        return math.floor(MAX_HEIGHT * scale)

    on_bridge = (az <= 1 and ax > core) or (ax <= 1 and az > core)
    return round(TIERS * MAX_HEIGHT / (TIERS + 1)) + 2 if on_bridge else 0

# Add MICRO_SCALE facade cubes wherever a deterministic hash is below DETAIL_DENSITY.`;

      return { ts: tsCode, py: pyCode };
    }

    if (config.algorithm === 'mandelbox_dusk') {
      const tsCode = `// TypeScript - Mandelbox City at Dusk Distance Estimator
export function mandelboxDE(x: number, y: number, z: number, cfg = {
  scale: ${config.mandelboxScale},
  fold: ${config.mandelboxFold},
  minR: ${config.mandelboxMinR},
  fixedR: ${config.mandelboxFixedR},
  iters: ${config.mandelboxIters}
}) {
  let px = x, py = y, pz = z;
  const minR2 = cfg.minR ** 2, fixedR2 = cfg.fixedR ** 2;
  let dr = 1.0;

  for (let i = 0; i < cfg.iters; i++) {
    // Box fold
    if (px > cfg.fold) px = 2 * cfg.fold - px;
    else if (px < -cfg.fold) px = -2 * cfg.fold - px;
    if (py > cfg.fold) py = 2 * cfg.fold - py;
    else if (py < -cfg.fold) py = -2 * cfg.fold - py;
    if (pz > cfg.fold) pz = 2 * cfg.fold - pz;
    else if (pz < -cfg.fold) pz = -2 * cfg.fold - pz;

    // Sphere fold
    const r2 = px * px + py * py + pz * pz;
    if (r2 < minR2) {
      const factor = fixedR2 / minR2;
      px *= factor; py *= factor; pz *= factor; dr *= factor;
    } else if (r2 < fixedR2) {
      const factor = fixedR2 / r2;
      px *= factor; py *= factor; pz *= factor; dr *= factor;
    }

    px = px * cfg.scale + x;
    py = py * cfg.scale + y;
    pz = pz * cfg.scale + z;
    dr = dr * Math.abs(cfg.scale) + 1.0;
  }
  return (Math.hypot(px, py, pz) - Math.abs(cfg.scale - 1)) / dr;
}`;

      const pyCode = `# Python - Mandelbox City at Dusk Distance Estimator
def mandelbox_de(x: float, y: float, z: float, scale=${config.mandelboxScale}, fold=${config.mandelboxFold}, min_r=${config.mandelboxMinR}, fixed_r=${config.mandelboxFixedR}, iters=${config.mandelboxIters}) -> float:
    px, py, pz = x, y, z
    min_r2, fixed_r2 = min_r ** 2, fixed_r ** 2
    dr = 1.0

    for _ in range(iters):
        # Box fold
        if px > fold: px = 2 * fold - px
        elif px < -fold: px = -2 * fold - px
        if py > fold: py = 2 * fold - py
        elif py < -fold: py = -2 * fold - py
        if pz > fold: pz = 2 * fold - pz
        elif pz < -fold: pz = -2 * fold - pz

        # Sphere fold
        r2 = px * px + py * py + pz * pz
        if r2 < min_r2:
            factor = fixed_r2 / min_r2
            px *= factor; py *= factor; pz *= factor; dr *= factor
        elif r2 < fixed_r2:
            factor = fixed_r2 / r2
            px *= factor; py *= factor; pz *= factor; dr *= factor

        px = px * scale + x
        py = py * scale + y
        pz = pz * scale + z
        dr = dr * abs(scale) + 1.0

    return (math.hypot(px, py, pz) - abs(scale - 1.0)) / dr`;

      return { ts: tsCode, py: pyCode };
    }

    if (config.algorithm === 'cyberpunk_city') {
      const tsCode = `// TypeScript - Cyberpunk Mega-City Generator
export function getCityVoxel(wx: number, wy: number, wz: number, cfg = {
  blockSize: ${config.cityBlockSize},
  streetWidth: ${config.streetWidth},
  maxH: ${config.buildingMaxHeight},
  skybridgeInterval: ${config.skybridgeInterval},
  windowDensity: ${config.windowDensity}
}) {
  const P = cfg.blockSize;
  const W = cfg.streetWidth;
  const lx = ((wx % P) + P) % P;
  const lz = ((wz % P) + P) % P;
  const isStreet = lx < W || lz < W;

  // 1. Digital Road Grid (Ground)
  if (isStreet && wy === 0) {
    const isMid = lx === Math.floor(W / 2) || lz === Math.floor(W / 2);
    return { type: 'road', color: isMid ? 0x00f0ff : 0x0a101d };
  }

  // 2. Elevated Multi-Tier Skybridges
  if (isStreet && wy > 0 && wy % cfg.skybridgeInterval === 0 && wy <= cfg.maxH) {
    return { type: 'skybridge', color: 0x00f0ff };
  }

  // 3. Corner Mega-Pillars & Stepped Skyscrapers
  const bx = lx - W;
  const bz = lz - W;
  const lotSize = P - W;
  const isPillar = (bx < 2 && bz < 2) || (bx >= lotSize - 2 && bz < 2) || (bx < 2 && bz >= lotSize - 2);
  if (isPillar && wy <= cfg.maxH + 4) {
    return { type: 'mega_pillar', color: 0x00f0ff };
  }

  return null;
}`;

      const pyCode = `# Python - Cyberpunk Mega-City Generator
def get_city_voxel(wx: int, wy: int, wz: int, block_size=${config.cityBlockSize}, street_width=${config.streetWidth}, max_h=${config.buildingMaxHeight}, skybridge_interval=${config.skybridgeInterval}):
    P, W = block_size, street_width
    lx = wx % P
    lz = wz % P
    is_street = lx < W or lz < W

    # 1. Road surface
    if is_street and wy == 0:
        is_mid = lx == W // 2 or lz == W // 2
        return "road_cyan_grid" if is_mid else "road_asphalt"

    # 2. Skybridges
    if is_street and wy > 0 and wy % skybridge_interval == 0 and wy <= max_h:
        return "skybridge_corridor"

    # 3. Corner Mega-Pillars
    bx = lx - W
    bz = lz - W
    lot_size = P - W
    is_pillar = (bx < 2 and bz < 2) or (bx >= lot_size - 2 and bz < 2)
    if is_pillar and wy <= max_h + 4:
        return "corner_mega_pillar"

    return "skyscraper"`;

      return { ts: tsCode, py: pyCode };
    }

    const tsCode = `// TypeScript - For engine/src/worldgen/TerrainGenerator.ts
sampleHeight(wx: number, wz: number): number {
  const theta = (wx / ${TORUS_SIZE_X}) * Math.PI * 2;
  const phi = (wz / ${TORUS_SIZE_Z}) * Math.PI * 2;
  const px = (${TORUS_R} + ${TORUS_RHO} * Math.cos(phi)) * Math.cos(theta);
  const py = (${TORUS_R} + ${TORUS_RHO} * Math.cos(phi)) * Math.sin(theta);
  const pz = ${TORUS_RHO} * Math.sin(phi);

  const broad = this.noise3D(px * ${config.broadFreq}, py * ${config.broadFreq}, pz * ${config.broadFreq});
  const detail = this.noise3D(px * ${config.detailFreq}, py * ${config.detailFreq}, pz * ${config.detailFreq});
  let height = Math.round(${config.baseHeight} + broad * ${config.broadAmp} + detail * ${config.detailAmp});

  ${config.spawnFlatten ? `const dSpawn = Math.hypot(wx - 8192, wz - 1024);
  if (dSpawn < 26) {
    const blend = Math.max(0, Math.min(1, (dSpawn - 10) / 16));
    height = Math.round(${config.baseHeight} * (1 - blend) + height * blend);
  }` : ''}
  return Math.max(${config.minClamp}, Math.min(${config.maxClamp}, height));
}`;

    const pyCode = `# Python - For server/space_surface.py
def sample_height(self, world_x: int, world_z: int) -> int:
    theta = (world_x / ${TORUS_SIZE_X}) * math.tau
    phi = (world_z / ${TORUS_SIZE_Z}) * math.tau
    px = (${TORUS_R} + ${TORUS_RHO} * math.cos(phi)) * math.cos(theta)
    py = (${TORUS_R} + ${TORUS_RHO} * math.cos(phi)) * math.sin(theta)
    pz = ${TORUS_RHO} * math.sin(phi)

    broad = self.noise(px * ${config.broadFreq}, py * ${config.broadFreq}, pz * ${config.broadFreq})
    detail = self.noise(px * ${config.detailFreq}, py * ${config.detailFreq}, pz * ${config.detailFreq})
    height = math.floor(${config.baseHeight} + broad * ${config.broadAmp} + detail * ${config.detailAmp} + 0.5)

    ${config.spawnFlatten ? `spawn_distance = math.hypot(world_x - 8192, world_z - 1024)
    if spawn_distance < 26:
        blend = max(0.0, min(1.0, (spawn_distance - 10) / 16))
        height = math.floor(${config.baseHeight} * (1 - blend) + height * blend + 0.5)` : ''}
    return max(${config.minClamp}, min(${config.maxClamp}, height))`;

    return { ts: tsCode, py: pyCode };
  }, [config]);

  const copyToClipboard = (type: 'ts' | 'py') => {
    navigator.clipboard.writeText(type === 'ts' ? generatedCode.ts : generatedCode.py);
    setCopiedCode(type);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090d13] text-gray-200 select-none font-mono">
      {/* Top Navigation Bar */}
      <header className="absolute top-0 left-0 right-0 z-30 flex h-14 items-center gap-3 px-4 bg-[#0f1722]/80 backdrop-blur-md border-b border-white/10">
        <div className="flex shrink-0 items-center gap-3">
          <Link
            to="/space/intro"
            className="flex items-center gap-1.5 text-xs text-white/60 hover:text-white transition-colors bg-white/5 hover:bg-white/10 px-2.5 py-1.5 rounded border border-white/10 no-underline"
          >
            <Icon icon="mdi:arrow-left" className="text-sm" />
            <span>Space</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              to="/"
              aria-label="EntropyDrop - Home"
              className="brand-home-link relative font-bold text-white text-sm tracking-wide flex items-center gap-1.5 whitespace-nowrap no-underline"
            >
              <Icon icon="mdi:terrain" className="text-[#70be51] text-lg shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">EntropyDrop · Terrain Lab</span>
              <span className="sm:hidden">EntropyDrop</span>
            </Link>
            <span className="hidden 2xl:block px-2 py-0.5 text-[10px] font-semibold bg-[#70be51]/20 text-[#abdf9f] border border-[#70be51]/30 rounded">
              VOXEL ALGORITHM WORKBENCH
            </span>
          </div>
        </div>

        {/* Preset Switcher */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap bg-black/40 p-1 rounded-lg border border-white/10 text-xs [&>button]:shrink-0">
          <button
            onClick={() => { setConfig(c => ({ ...c, ...SKYWEAVE_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'skyweave_interchange' ? 'border-emerald-300/60 bg-emerald-300/20 text-emerald-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="云织立交：沿 Space 地图回绕的生态山城路网，包含立交、隧道、玻璃管廊与磁浮轨道"
          >
            <Icon icon="mdi:highway" className="text-emerald-300" />
            <span>Skyweave · 云织立交</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...AEROGLASS_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'aeroglass_valley' ? 'border-sky-300/60 bg-sky-300/20 text-sky-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="晴空玻轨都会：普通 + 半透明(1-100) + 发光(1-100) 三材质；悬空透明玻璃高速管廊与内行发光列车、绿林山丘、单轨高架、玻璃生态穹顶与无人机"
          >
            <Icon icon="mdi:train-variant" className="text-sky-300" />
            <span>AeroGlass Valley · 晴空玻轨</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...CONDUIT_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'sunset_conduit' ? 'border-orange-300/50 bg-orange-300/15 text-orange-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="晚霞未来都会：镀铬环箍玻璃管廊网格、枢纽站与 Y 形匝道、扭转/双螺旋/新月超高层、屋顶花园与飞行器"
          >
            <Icon icon="mdi:pipe" className="text-orange-300" />
            <span>Sunset Conduit · 晚霞管城</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...HYPERLOOP_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'verdant_hyperloop' ? 'border-emerald-300/50 bg-emerald-300/15 text-emerald-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="夕照生态未来都会：双螺旋花园塔、多层透明天轨与Y形枢纽、绿植天桥与空中交通"
          >
            <Icon icon="mdi:transit-connection-variant" className="text-emerald-300" />
            <span>Verdant Hyperloop · 绿穹天轨</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...HARBOR_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'colossus_harbor' ? 'border-amber-200/50 bg-amber-200/10 text-amber-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="多种巨型雕塑、山地港城与沿岸工业 · 世界坐标连续生成"
          >
            <Icon icon="mdi:account-supervisor-circle" className="text-amber-200" />
            <span>Colossus Harbor · 万像港湾</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...CANYON_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'titan_canyon' ? 'border-sky-200/50 bg-sky-200/10 text-sky-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="层状峡谷、巨型齿轮、冷却塔与螺旋风机"
          >
            <Icon icon="mdi:wind-turbine" className="text-sky-200" />
            <span>Titan Canyon · 巨轮峡谷</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...FOUNDRY_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'astral_foundry' ? 'border-amber-200/50 bg-amber-200/10 text-amber-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="装甲高塔、机械环、多层廊桥与星际船坞"
          >
            <Icon icon="mdi:space-station" className="text-amber-200" />
            <span>Astral Foundry · 星穹铸城</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...AETHER_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'aether_archipelago' ? 'border-violet-300/50 bg-violet-300/10 text-violet-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="古堡、浮岛、森林与瀑布 · 按世界坐标连续生成"
          >
            <Icon icon="mdi:castle" className="text-violet-200" />
            <span>Aether Archipelago · 云海群岛</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...BRUTALIST_DUSK_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'brutalist_dusk' ? 'border-orange-200/50 bg-orange-200/10 text-orange-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="旧化混凝土巨构、贯通门洞、斜撑与高架列车 · 1m / 0.125m"
          >
            <Icon icon="mdi:office-building" className="text-orange-200" />
            <span>Brutalist Dusk · 黄昏巨构</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...NEON_RAIN_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'neon_rain' ? 'border-fuchsia-400/50 bg-fuchsia-400/10 text-fuchsia-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="不规则霓虹街区、错层连桥与微方块灯牌 · 1m / 0.125m"
          >
            <Icon icon="mdi:weather-rainy" className="text-fuchsia-300" />
            <span>Neon Rain · 霓雨都会</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...METROPOLIS_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'copper_metropolis' ? 'border-amber-300/50 bg-amber-300/10 text-amber-100' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="不规则街区、层叠塔楼、铜绿穹顶与米白立面"
          >
            <Icon icon="mdi:city" className="text-amber-300" />
            <span>Copper Metropolis · 铜冠都会</span>
          </button>
          <button
            onClick={() => { setConfig(c => ({ ...c, ...NEXUS_PRESET })); setActiveTab('algorithm'); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition-all ${config.algorithm === 'neon_nexus' ? 'border-cyan-400/50 bg-cyan-400/10 text-cyan-200' : 'border-transparent text-white/60 hover:bg-white/5 hover:text-white'}`}
            title="Dense voxel arcologies, micro windows, neon signs and layered skyways"
          >
            <Icon icon="mdi:city-variant-outline" className="text-cyan-300" />
            <span>Neon Nexus</span>
          </button>
          <button
            onClick={() =>
              setConfig(c => ({
                ...c,
                algorithm: 'cyber_megastructure',
                sizeX: 72,
                sizeY: 60,
                sizeZ: 72,
                yCutoff: 60,
                megastructureTileSize: 24,
                megastructureHeight: 50,
                megastructureTiers: 4,
                microVoxelScale: 0.38,
                microDetailDensity: 0.7,
                neonTheme: 'neo_tokyo',
                theme: 'scifi',
                renderMode: 'voxel',
              }))
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${config.algorithm === 'cyber_megastructure' ? 'bg-violet-500/20 text-cyan-300 border border-cyan-400/60 font-bold shadow-[0_0_14px_rgba(0,229,255,0.4)]' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
            title="Repeating megastructure tiles with standard and micro voxels"
          >
            <span>🏙️</span>
            <span>Mega Tiles</span>
          </button>
          <button
            onClick={() =>
              setConfig(c => ({
                ...c,
                algorithm: 'mandelbox_dusk',
                sizeX: 64,
                sizeY: 56,
                sizeZ: 64,
                yCutoff: 56,
                mandelboxScale: -1.85,
                mandelboxFold: 1.0,
                mandelboxMinR: 0.5,
                mandelboxFixedR: 1.0,
                mandelboxIters: 5,
                mandelboxZoom: 0.075,
                mandelboxThreshold: 0.18,
                theme: 'dusk',
                renderMode: 'voxel',
              }))
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${config.algorithm === 'mandelbox_dusk' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50 font-bold shadow-[0_0_12px_rgba(245,158,11,0.35)]' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
          >
            <span>🌇</span>
            <span>Mandelbox Dusk</span>
          </button>
          <button
            onClick={() =>
              setConfig(c => ({
                ...c,
                algorithm: 'cyberpunk_city',
                sizeX: 64,
                sizeY: 56,
                sizeZ: 64,
                yCutoff: 56,
                cityBlockSize: 18,
                streetWidth: 5,
                buildingMaxHeight: 44,
                skybridgeInterval: 14,
                windowDensity: 0.65,
                neonTheme: 'neo_tokyo',
                theme: 'scifi',
                renderMode: 'voxel',
              }))
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${config.algorithm === 'cyberpunk_city' ? 'bg-[#00f0ff]/20 text-[#00f0ff] border border-[#00f0ff]/50 font-bold shadow-[0_0_12px_rgba(0,240,255,0.35)]' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
          >
            <span>🌃</span>
            <span>Cyberpunk City</span>
          </button>
          <button
            onClick={() =>
              setConfig(c => ({
                ...c,
                algorithm: 'torus_official',
                sizeX: 48,
                sizeY: 48,
                sizeZ: 48,
                yCutoff: 48,
                theme: 'nature',
                renderMode: 'voxel',
              }))
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${config.algorithm === 'torus_official' ? 'bg-[#70be51]/20 text-[#abdf9f] border border-[#70be51]/50 font-bold' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
          >
            <span>🌱</span>
            <span>Torus Game</span>
          </button>
          <button
            onClick={() =>
              setConfig(c => ({
                ...c,
                algorithm: 'terraced_scifi',
                sizeX: 64,
                sizeY: 48,
                sizeZ: 64,
                yCutoff: 48,
                theme: 'arctic',
                renderMode: 'voxel',
              }))
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${config.algorithm === 'terraced_scifi' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50 font-bold' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
          >
            <span>🛸</span>
            <span>Sci-Fi Steppes</span>
          </button>
        </div>

        {/* Top Quick Actions */}
        <div className="flex shrink-0 items-center gap-2 text-xs whitespace-nowrap">
          <button
            onClick={() => setConfig(c => ({ ...c, seed: Math.floor(Math.random() * 999999) }))}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-white transition-all"
            title="Randomize Seed"
          >
            <Icon icon="mdi:dice-5-outline" className="text-sm text-[#70be51]" />
            <span>Seed: {config.seed}</span>
          </button>

          <button
            onClick={rebuildTerrain}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#3c8527] hover:bg-[#4ea833] text-white font-semibold rounded shadow transition-all active:scale-95"
          >
            <Icon icon="mdi:refresh" className="text-sm" />
            <span className="hidden lg:inline">Regenerate</span>
          </button>

          <button
            onClick={() => setConfig(DEFAULT_CONFIG)}
            className="px-2.5 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-white/60 hover:text-white"
            title="Reset All Parameters"
          >
            <Icon icon="mdi:restore" className="text-sm" />
          </button>
        </div>
      </header>

      {/* 3D Canvas Viewport */}
      <div ref={containerRef} className="absolute inset-0 z-0">
        <canvas ref={canvasRef} className="w-full h-full block cursor-grab active:cursor-grabbing" />
      </div>

      <button
        onClick={() => setPanelsVisible(visible => !visible)}
        aria-label={panelsVisible ? 'Hide panels' : 'Show panels'}
        aria-pressed={!panelsVisible}
        className="absolute bottom-2 left-2 z-30 rounded border border-white/15 bg-[#0f1722]/85 px-2.5 py-1.5 text-[11px] text-white/70 hover:text-white"
      >{panelsVisible ? 'Hide panels / 隐藏面板' : 'Show panels / 显示面板'}</button>

      {/* Floating View Angle Selector */}
      <div style={{ maxWidth: panelsVisible ? 'max(12rem, calc(100% - 24rem))' : 'calc(100% - 3rem)' }}
        className="absolute top-16 right-6 z-30 flex flex-wrap justify-end items-center gap-1 bg-[#0f1722]/85 backdrop-blur-md p-1 border border-white/10 rounded shadow-lg text-xs">
        {config.algorithm === 'skyweave_interchange' && <button onClick={() => setCameraView('skyweave_landmark')}
          className="px-3 py-1.5 bg-black/50 text-emerald-100 text-xs rounded border border-emerald-200/30 hover:bg-white/10"
          title="依次查看立交枢纽、隧道洞口、玻璃管廊、菱形立交与地标塔楼">立交 / 地标</button>}
        {config.algorithm === 'aeroglass_valley' && <button onClick={() => setCameraView('aeroglass_landmark')}
          className="px-3 py-1.5 bg-black/50 text-sky-100 text-xs rounded border border-sky-200/30 hover:bg-white/10"
          title="依次查看透明玻璃管廊近景、玻璃生态穹顶与山丘塔群">玻轨 / 地标</button>}
        {config.algorithm === 'sunset_conduit' && <button onClick={() => setCameraView('conduit_landmark')}
          className="px-3 py-1.5 bg-black/50 text-orange-100 text-xs rounded border border-orange-200/20 hover:bg-white/10"
          title="依次查看管廊枢纽站与地标塔楼">枢纽 / 地标</button>}
        {config.algorithm === 'verdant_hyperloop' && <button onClick={() => setCameraView('landmark')}
          className="px-3 py-1.5 bg-black/50 text-emerald-100 text-xs rounded border border-emerald-200/20 hover:bg-white/10"
          title="依次查看枢纽、双螺旋塔与全息塔地标">地标近景</button>}
        {config.algorithm === 'colossus_harbor' && <button onClick={() => setCameraView('sculpture')}
          className="px-3 py-1.5 bg-black/50 text-amber-100 text-xs rounded border border-amber-100/20 hover:bg-white/10"
          title="依次查看当前区域中的完整雕塑">雕塑近景</button>}
        {(config.algorithm === 'skyweave_interchange' || config.algorithm === 'aeroglass_valley' || config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry') && <button
          onClick={() => setCameraView('foundry_deck')}
          className="px-2.5 py-1 rounded bg-amber-200/10 text-amber-100 hover:bg-amber-200/20"
        >Deck / 平台视角</button>}
        {config.algorithm === 'neon_nexus' && <button
          onClick={() => setCameraView('street')}
          className="px-2.5 py-1 rounded bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/20"
        >Street / 街景</button>}
        <button
          onClick={() => setCameraView('iso')}
          className="px-2.5 py-1 rounded hover:bg-white/10 text-white/80 hover:text-white"
        >
          Perspective
        </button>
        <button
          onClick={() => setCameraView('top')}
          className="px-2.5 py-1 rounded hover:bg-white/10 text-white/80 hover:text-white"
        >
          Top
        </button>
        <button
          onClick={() => setCameraView('front')}
          className="px-2.5 py-1 rounded hover:bg-white/10 text-white/80 hover:text-white"
        >
          Front
        </button>
        <button
          onClick={() => setCameraView('side')}
          className="px-2.5 py-1 rounded hover:bg-white/10 text-white/80 hover:text-white"
        >
          Side
        </button>
      </div>

      {/* Left Control Dashboard */}
      <aside style={{ display: panelsVisible ? undefined : 'none' }} className="absolute top-16 left-6 bottom-10 z-20 w-84 bg-[#0f1722]/90 backdrop-blur-xl border border-white/15 rounded-lg shadow-2xl flex flex-col overflow-hidden text-xs">
        {/* Navigation Tabs */}
        <div className="flex border-b border-white/10 bg-black/20 text-[11px]">
          <button
            onClick={() => setActiveTab('dimensions')}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1 transition-colors ${activeTab === 'dimensions' ? 'text-[#70be51] border-b-2 border-[#70be51] bg-white/5 font-bold' : 'text-white/50 hover:text-white'}`}
          >
            <Icon icon="mdi:ruler-square" />
            <span>Size XYZ</span>
          </button>
          <button
            onClick={() => setActiveTab('algorithm')}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1 transition-colors ${activeTab === 'algorithm' ? 'text-[#70be51] border-b-2 border-[#70be51] bg-white/5 font-bold' : 'text-white/50 hover:text-white'}`}
          >
            <Icon icon="mdi:sine-wave" />
            <span>Algorithm</span>
          </button>
          <button
            onClick={() => setActiveTab('shading')}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1 transition-colors ${activeTab === 'shading' ? 'text-[#70be51] border-b-2 border-[#70be51] bg-white/5 font-bold' : 'text-white/50 hover:text-white'}`}
          >
            <Icon icon="mdi:palette" />
            <span>Visual</span>
          </button>
          <button
            onClick={() => setActiveTab('export')}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1 transition-colors ${activeTab === 'export' ? 'text-[#70be51] border-b-2 border-[#70be51] bg-white/5 font-bold' : 'text-white/50 hover:text-white'}`}
          >
            <Icon icon="mdi:code-braces" />
            <span>Code</span>
          </button>
        </div>

        {/* Tab Content Container */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: DIMENSIONS */}
          {activeTab === 'dimensions' && (
            <div className="space-y-4">
              <div className="text-[11px] uppercase tracking-wider text-white/40 font-bold">
                Generation Volume (X · Y · Z)
              </div>

              {/* Size X */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-white/80">
                  <span className="flex items-center gap-1 text-red-400 font-bold">
                    <Icon icon="mdi:axis-x-arrow" /> Size X (Width):
                  </span>
                  <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-white font-bold">{config.sizeX}m</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max={config.algorithm === 'skyweave_interchange' ? 640 : config.algorithm === 'aeroglass_valley' || config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry' || config.algorithm === 'aether_archipelago' ? 384 : 192}
                  step="8"
                  value={config.sizeX}
                  onChange={e => setConfig(c => ({ ...c, sizeX: Number(e.target.value) }))}
                  className="w-full accent-[#70be51] cursor-pointer"
                />
                <div className="flex gap-1.5">
                  {[16, 32, 48, 64, 128].map(s => (
                    <button
                      key={s}
                      onClick={() => setConfig(c => ({ ...c, sizeX: s }))}
                      className={`flex-1 py-1 text-[10px] rounded border ${config.sizeX === s ? 'bg-[#70be51]/20 border-[#70be51] text-[#abdf9f]' : 'bg-white/5 border-white/10 text-white/50 hover:text-white'}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Size Z */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-white/80">
                  <span className="flex items-center gap-1 text-blue-400 font-bold">
                    <Icon icon="mdi:axis-z-arrow" /> Size Z (Depth):
                  </span>
                  <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-white font-bold">{config.sizeZ}m</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max={config.algorithm === 'skyweave_interchange' ? 640 : config.algorithm === 'aeroglass_valley' || config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry' || config.algorithm === 'aether_archipelago' ? 384 : 192}
                  step="8"
                  value={config.sizeZ}
                  onChange={e => setConfig(c => ({ ...c, sizeZ: Number(e.target.value) }))}
                  className="w-full accent-[#70be51] cursor-pointer"
                />
                <div className="flex gap-1.5">
                  {[16, 32, 48, 64, 128].map(s => (
                    <button
                      key={s}
                      onClick={() => setConfig(c => ({ ...c, sizeZ: s }))}
                      className={`flex-1 py-1 text-[10px] rounded border ${config.sizeZ === s ? 'bg-[#70be51]/20 border-[#70be51] text-[#abdf9f]' : 'bg-white/5 border-white/10 text-white/50 hover:text-white'}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Size Y */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-white/80">
                  <span className="flex items-center gap-1 text-green-400 font-bold">
                    <Icon icon="mdi:axis-y-arrow" /> Size Y (Max Height):
                  </span>
                  <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-white font-bold">{config.sizeY}m</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max={config.algorithm === 'skyweave_interchange' || config.algorithm === 'aeroglass_valley' || config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry' || config.algorithm === 'aether_archipelago' ? 192 : config.algorithm === 'brutalist_dusk' || config.algorithm === 'copper_metropolis' || config.algorithm === 'neon_rain' ? 160 : 96}
                  step="4"
                  value={config.sizeY}
                  onChange={e => setConfig(c => ({ ...c, sizeY: Number(e.target.value) }))}
                  className="w-full accent-[#70be51] cursor-pointer"
                />
              </div>

              {/* Y Cutoff (Cross Section) */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex justify-between items-center text-white/80">
                  <span className="text-yellow-400 flex items-center gap-1">
                    <Icon icon="mdi:layers-triple-outline" /> Y-Slice Inspector:
                  </span>
                  <span className="font-mono bg-white/10 px-2 py-0.5 rounded text-white font-bold">≤ {config.yCutoff}m</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max={config.sizeY}
                  step="1"
                  value={config.yCutoff}
                  onChange={e => setConfig(c => ({ ...c, yCutoff: Number(e.target.value) }))}
                  className="w-full accent-yellow-500 cursor-pointer"
                />
              </div>

              {/* World Origin Offset */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="text-white/60 font-semibold flex items-center justify-between">
                  <span>World Offset Anchor:</span>
                  <button
                    onClick={() => setConfig(c => ({ ...c, offsetX: 8192, offsetZ: 1024 }))}
                    className="text-[10px] text-[#70be51] hover:underline"
                  >
                    Reset to Spawn
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-white/40">X Coordinate</label>
                    <input
                      type="number"
                      value={config.offsetX}
                      onChange={e => setConfig(c => ({ ...c, offsetX: Number(e.target.value) }))}
                      className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/40">Z Coordinate</label>
                    <input
                      type="number"
                      value={config.offsetZ}
                      onChange={e => setConfig(c => ({ ...c, offsetZ: Number(e.target.value) }))}
                      className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ALGORITHM & PARAMS */}
          {activeTab === 'algorithm' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] uppercase tracking-wider text-white/40 font-bold">
                  Select Generator Pattern
                </label>
                <select
                  value={config.algorithm}
                  onChange={e => {
                    const algorithm = e.target.value as AlgorithmType;
                    setConfig(c => ({ ...c, ...(algorithm === 'skyweave_interchange' ? SKYWEAVE_PRESET : algorithm === 'aeroglass_valley' ? AEROGLASS_PRESET : algorithm === 'sunset_conduit' ? CONDUIT_PRESET : algorithm === 'verdant_hyperloop' ? HYPERLOOP_PRESET : algorithm === 'colossus_harbor' ? HARBOR_PRESET : algorithm === 'titan_canyon' ? CANYON_PRESET : algorithm === 'astral_foundry' ? FOUNDRY_PRESET : algorithm === 'aether_archipelago' ? AETHER_PRESET : algorithm === 'brutalist_dusk' ? BRUTALIST_DUSK_PRESET : algorithm === 'neon_rain' ? NEON_RAIN_PRESET : algorithm === 'copper_metropolis' ? METROPOLIS_PRESET : algorithm === 'neon_nexus' ? NEXUS_PRESET : {}), algorithm }));
                  }}
                  className="w-full bg-[#182330] border border-white/15 rounded px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#f59e0b]"
                >
                  <option value="skyweave_interchange">Skyweave Interchange · 云织立交 / 立交隧道生态山城</option>
                  <option value="aeroglass_valley">AeroGlass Valley · 晴空玻轨 / 普通+半透明+发光</option>
                  <option value="sunset_conduit">Sunset Conduit · 晚霞管城 / 管廊未来都会</option>
                  <option value="verdant_hyperloop">Verdant Hyperloop · 绿穹天轨 / 夕照生态都会</option>
                  <option value="colossus_harbor">Colossus Harbor · 万像港湾 / 雕塑山城</option>
                  <option value="titan_canyon">Titan Canyon · 巨轮峡谷 / 河谷工业世界</option>
                  <option value="astral_foundry">Astral Foundry · 星穹铸城 / 星际工业世界</option>
                  <option value="aether_archipelago">Aether Archipelago · 云海群岛 / 古堡与浮空世界</option>
                  <option value="brutalist_dusk">Brutalist Dusk · 黄昏巨构 / 混凝土与高架城市</option>
                  <option value="neon_rain">Neon Rain · 霓雨都会 / 普通 + 发光材质</option>
                  <option value="copper_metropolis">Copper Metropolis · 铜冠都会 / 不规则层叠城市</option>
                  <option value="neon_nexus">Neon Nexus · 霓虹巨构 / Dense Arcology</option>
                  <option value="cyber_megastructure">🏙️ 1. Cyber Megastructure Tiles (Standard + Micro Voxels)</option>
                  <option value="mandelbox_dusk">🌇 2. Mandelbox - City at Dusk (Box-Fold 3D Fractal)</option>
                  <option value="cyberpunk_city">🌃 3. Cyberpunk Mega-City (Grid Roads & Skybridges)</option>
                  <option value="torus_official">🌱 4. Torus 3D Simplex (Official Game)</option>
                  <option value="fbm_fractal">⛰️ 5. Multi-Octave Fractal (fBm)</option>
                  <option value="ridged_mountain">🏔️ 6. Ridged Multifractal (Canyons & Peaks)</option>
                  <option value="terraced_scifi">🛸 7. Sci-Fi Terraced Steppes</option>
                  <option value="density_3d">🕳️ 8. 3D Cavity & Overhangs (Arch / Caves)</option>
                  <option value="custom_code">💻 9. Custom Live Expression</option>
                </select>
              </div>

              {/* Algorithm-Specific Sliders */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                {config.algorithm === 'skyweave_interchange' ? (
                  <>
                    <div className="rounded border border-emerald-300/30 bg-[#16302a] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-emerald-100">SKYWEAVE INTERCHANGE / 云织立交</div>
                      <p className="text-[11px] text-slate-300">沿 Space 环形地图回绕的生态山城：抖动宏观网格上的高架快速路在交叉点生成苜蓿叶立交，T 形节点生成喇叭形立交，主线与大道相交处生成菱形 / 半菱形立交。所有匝道都从右侧外车道渐变分流、在目标车道同一高程渐变合流；两条快速路只在节点相交且恒定相差一层（9 m）。</p>
                      <p className="mt-2 text-[11px] text-emerald-200/80">纵断面随平滑地形与坡度限制：山体高于路面时生成带挡土墙的路堑，覆土超过 8 m 时生成带衬砌、灯带与洞门的隧道；跨越河谷时上桥。透明玻璃管廊（内含磁浮轨道）与双线磁浮高架始终高于路网，不生成飞行器与列车。道路、轨道和场景物体在地图两端连续。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: wrapSkyweaveX(c.offsetX + 384) }))} className="rounded border border-emerald-200/25 px-2 py-1 text-emerald-200 hover:bg-white/10">向东 384m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: wrapSkyweaveX(c.offsetX - 384) }))} className="rounded border border-emerald-200/25 px-2 py-1 text-emerald-200 hover:bg-white/10">向西 384m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: wrapSkyweaveZ(c.offsetZ - 384) }))} className="rounded border border-emerald-200/25 px-2 py-1 text-emerald-200 hover:bg-white/10">向北 384m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: wrapSkyweaveZ(c.offsetZ + 384) }))} className="rounded border border-emerald-200/25 px-2 py-1 text-emerald-200 hover:bg-white/10">向南 384m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">回到原点</button>
                    </div>
                    <p className="text-[10px] text-slate-400">世界位置 X {wrapSkyweaveX(config.offsetX)} m / Z {wrapSkyweaveZ(config.offsetZ)} m · X {SKYWEAVE_WORLD_X} m × Z {SKYWEAVE_WORLD_Z} m 回绕</p>
                    {([
                      { key: 'weaveRelief', label: '山体起伏', min: 0.3, max: 1.6, step: 0.05, unit: '×' },
                      { key: 'weaveSkyline', label: '天际线高度', min: 100, max: 186, step: 2, unit: 'm' },
                      { key: 'weaveDensity', label: '城市密度', min: 0.3, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveExpressways', label: '南北快速路 / 立交', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveDiamonds', label: '菱形立交匝道', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveTubes', label: '透明玻璃管廊', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveTracks', label: '磁浮高架轨道', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveForest', label: '森林与屋顶绿化', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveWater', label: '河流与湖泊', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveGlass', label: '玻璃透明度基准', min: 0.25, max: 0.9, step: 0.05, unit: '%' },
                      { key: 'weaveLights', label: '路灯 / 信号 / 灯牌', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'weaveGlow', label: '发光辉光强度', min: 0, max: 0.8, step: 0.02, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-emerald-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-emerald-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">楼体以 1 m 粗体素塑形。树木、窗框、栏杆和磁浮钢轨使用 0.125 m 微体素。车道线、停止线和斑马线与路面齐平。支持 Space 的普通（0）、半透明（2–101）和发光（102–201）材质编码。</p>
                  </>
                ) : config.algorithm === 'aeroglass_valley' ? (
                  <>
                    <div className="rounded border border-sky-300/30 bg-[#172838] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-sky-100">AEROGLASS VALLEY / 晴空玻轨</div>
                      <p className="text-[11px] text-slate-300">晴空阳光下的未来生态山谷都会：悬空透明玻璃高速管廊内置双轨磁浮与暖光列车，钛合金环箍与雕塑桥墩凌空跨越；起伏林丘与石灰岩峭壁间错落分布圆形屋顶森林塔、拱形百叶门洞塔、透明生态穹顶温室、水晶幕墙超高层、弯曲单轨与全息灯牌，空中盘旋四旋翼无人机与白色穿梭机。</p>
                      <p className="mt-2 text-[11px] text-sky-200/80">原生使用 Space 三类材质编码：普通（0）、半透明 1-100%（2–101）与发光 1-100%（102–201）。点击「玻轨 / 地标」或「Deck / 平台视角」近距离透视玻璃管廊与生态穹顶。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 448 }))} className="rounded border border-sky-200/25 px-2 py-1 text-sky-200 hover:bg-white/10">沿玻轨向东 448m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 448 }))} className="rounded border border-sky-200/25 px-2 py-1 text-sky-200 hover:bg-white/10">向北山谷 448m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">回到原点</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'aeroRelief', label: '山丘起伏', min: 0.4, max: 1.4, step: 0.05, unit: '×' },
                      { key: 'aeroSkyline', label: '天际线高度', min: 100, max: 184, step: 2, unit: 'm' },
                      { key: 'aeroDensity', label: '建筑群密度', min: 0.3, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroTubes', label: '透明玻璃玻轨', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroMonorails', label: '山谷高架单轨', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroForest', label: '林海与屋顶森林', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroGlass', label: '玻璃透明度基准', min: 0.25, max: 0.9, step: 0.05, unit: '%' },
                      { key: 'aeroHolo', label: '全息广告灯牌', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroTraffic', label: '无人机与穿梭机', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aeroGlow', label: '发光辉光强度', min: 0, max: 0.8, step: 0.02, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-sky-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-sky-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块，完整使用 Space 普通（0）、半透明 1-100（2–101）、发光 1-100（102–201）三类材质。相邻玻璃面自动合并剔除，内壁与列车清晰可见。</p>
                  </>
                ) : config.algorithm === 'sunset_conduit' ? (
                  <>
                    <div className="rounded border border-orange-300/25 bg-[#2c2230] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-orange-100">SUNSET CONDUIT / 晚霞管城</div>
                      <p className="text-[11px] text-slate-300">晚霞下的未来管廊都会：镀铬环箍玻璃管廊按 X / Z 两套高度层交织成网，在枢纽站汇合并甩出 Y 形匝道；扭转、透镜、环带、双螺旋花园与新月帆形超高层错落林立，矮层裙楼屋顶花园从管廊下方穿过。</p>
                      <p className="mt-2 text-[11px] text-orange-200/80">管廊、枢纽、塔楼、天桥和飞行器均由世界坐标决定，任意平移裁切都无缝衔接。点击「枢纽 / 地标」或「Deck / 平台视角」近距离巡览。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 352 }))} className="rounded border border-orange-200/20 px-2 py-1 text-orange-200 hover:bg-white/10">向东一个街区群 352m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 352 }))} className="rounded border border-orange-200/20 px-2 py-1 text-orange-200 hover:bg-white/10">向北 352m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">回到原点</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'conduitSkyline', label: '天际线高度', min: 100, max: 190, step: 2, unit: 'm' },
                      { key: 'conduitDensity', label: '城市建设密度', min: 0.3, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitTwist', label: '塔楼扭转幅度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitTubes', label: '管廊线路与枢纽', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitGardens', label: '屋顶花园与绿植', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitBridges', label: '桁架 / 花园天桥', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitTraffic', label: '飞行器密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitLights', label: '窗灯亮起比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitHolo', label: '全息广告屏', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'conduitGlow', label: '辉光强度', min: 0, max: 0.9, step: 0.02, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-orange-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-orange-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块、普通 / 发光两种材质。蓝色玻璃自动获得镜面幕墙与竖梃，冷色金属呈镀铬反射，管廊环箍与窗灯为发光方块；Code 可导出完整生成器与参数。</p>
                  </>
                ) : config.algorithm === 'verdant_hyperloop' ? (
                  <>
                    <div className="rounded border border-emerald-300/25 bg-[#1b272c] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-emerald-100">VERDANT HYPERLOOP / 绿穹天轨</div>
                      <p className="text-[11px] text-slate-300">暮色晚霞中的未来生态巨城：双螺旋绿植塔楼、流线玻璃摩天楼、多层发光环透明天轨与 Y 形分叉枢纽、立体绿植天桥与空中飞行器。</p>
                      <p className="mt-2 text-[11px] text-emerald-200/80">塔楼、空中管廊、Y 形枢纽与绿桥均按世界坐标连续生成。点击「地标近景」或「Deck / 平台视角」可近距离巡览。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 512 }))} className="rounded border border-emerald-200/20 px-2 py-1 text-emerald-200 hover:bg-white/10">向东探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 512 }))} className="rounded border border-emerald-200/20 px-2 py-1 text-emerald-200 hover:bg-white/10">向北探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">返回核心枢纽</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'loopHeight', label: '主塔天际线高度', min: 100, max: 190, step: 2, unit: 'm' },
                      { key: 'loopDensity', label: '城市塔群密度', min: 0.25, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopTwist', label: '建筑扭转幅度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopTubes', label: '空中管廊与枢纽', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopGardens', label: '空中花园与绿植', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopBridges', label: '生态与桁架天桥', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopTraffic', label: '空中飞行器密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopLights', label: '窗灯与全息灯幕', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'loopGlow', label: '辉光强度', min: 0, max: 0.9, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-emerald-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-emerald-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块、普通 / 发光两种材质。玻璃幕墙与镀铬管廊随夕照天空反射，绿植保持柔光质感；Code 可导出完整生成器与参数。</p>
                  </>
                ) : config.algorithm === 'colossus_harbor' ? (
                  <>
                    <div className="rounded border border-amber-200/20 bg-[#302e28] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-amber-100">COLOSSUS HARBOR / 万像港湾</div>
                      <p className="text-[11px] text-slate-400">夕照中的雕塑群山与工业港城。翼神、守卫、贤者、坐像、托球巨人、狮子与雄鹰，以不同姿态、衣褶和羽翼俯瞰河岸街区。</p>
                      <p className="mt-2 text-[11px] text-amber-200/75">河湾、山脊、地标群落与建筑组合随世界坐标变化。点击「雕塑近景」可依次查看不同雕塑。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 620 }))} className="rounded border border-amber-200/20 px-2 py-1 text-amber-200 hover:bg-white/10">探索相邻流域</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 512 }))} className="rounded border border-amber-200/20 px-2 py-1 text-amber-200 hover:bg-white/10">沿河探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">返回起始港湾</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'harborRelief', label: '山地起伏', min: 0.65, max: 1.3, step: 0.05, unit: '×' },
                      { key: 'harborStatues', label: '雕塑群落密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborScale', label: '雕塑尺度', min: 0.7, max: 1.15, step: 0.05, unit: '×' },
                      { key: 'harborCity', label: '港城密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborIndustry', label: '沿岸工业密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborTransit', label: '高架铁路密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborSteam', label: '烟雾与蒸汽', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborWear', label: '石材与工业旧化', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'harborGlow', label: '灯光辉光', min: 0, max: 0.8, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60"><span>{control.label}</span>
                          <span className="font-bold text-amber-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span></span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))} className="w-full accent-amber-200" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块、普通 / 发光两种材质。雕塑、列车、船只和蒸汽为静态几何；Code 可导出完整生成器。</p>
                  </>
                ) : config.algorithm === 'titan_canyon' ? (
                  <>
                    <div className="rounded border border-sky-200/20 bg-[#272d32] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-sky-100">TITAN CANYON / 巨轮峡谷</div>
                      <p className="text-[11px] text-slate-400">曲折河流切开层状岩壁，巨轮工厂沿岸嵌入台地。冷却塔、能源核心、跨谷管廊与高地螺旋风机，在暮光中形成不同的工业群落。</p>
                      <p className="mt-2 text-[11px] text-sky-200/75">河道宽度、侵蚀沟壑与岩层随世界坐标变化，工厂和风机根据地形选址。可切换平台视角观察近处结构。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 512 }))} className="rounded border border-sky-200/20 px-2 py-1 text-sky-200 hover:bg-white/10">向东探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 512 }))} className="rounded border border-sky-200/20 px-2 py-1 text-sky-200 hover:bg-white/10">沿谷探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 32, offsetZ: 24 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">返回起始峡谷</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'canyonDepth', label: '峡谷落差', min: 44, max: 94, step: 2, unit: 'm' },
                      { key: 'canyonWidth', label: '峡谷宽度', min: 0.7, max: 1.4, step: 0.05, unit: '×' },
                      { key: 'canyonIndustry', label: '沿岸工业密度', min: 0.2, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonGears', label: '巨型齿轮比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonWind', label: '高地风机密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonPipes', label: '跨谷管廊比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonSteam', label: '蒸汽密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonWear', label: '岩石与金属旧化', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'canyonGlow', label: '能源辉光', min: 0, max: 0.8, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-sky-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-sky-200" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块、普通 / 发光两种材质。风机、河面和微方块蒸汽为静态场景；Code 可导出完整生成器和当前参数。</p>
                  </>
                ) : config.algorithm === 'astral_foundry' ? (
                  <>
                    <div className="rounded border border-amber-200/20 bg-[#262932] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-amber-100">ASTRAL FOUNDRY / 星穹铸城</div>
                      <p className="text-[11px] text-slate-400">星云与夕照下的工业巨城。装甲塔楼、机械轴承、承重斜撑、多层平台和飞船穿插在冷暖金属之间。</p>
                      <p className="mt-2 text-[11px] text-amber-200/75">工业枢纽、反应堆与船坞随区域变化。不同体量、轮廓和连接关系形成连续世界，近处可切换平台视角观察微方块细节。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 512 }))} className="rounded border border-amber-200/20 px-2 py-1 text-amber-200 hover:bg-white/10">向东探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 512 }))} className="rounded border border-amber-200/20 px-2 py-1 text-amber-200 hover:bg-white/10">向北探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: 0, offsetZ: 0 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">返回起始铸城</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'forgeScale', label: '工业设施尺度', min: 0.8, max: 1.3, step: 0.05, unit: '×' },
                      { key: 'forgeHeight', label: '主塔高度', min: 80, max: 176, step: 2, unit: 'm' },
                      { key: 'forgeDensity', label: '城区密度', min: 0.2, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeMachinery', label: '机械与平台细节', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeConduits', label: '能源管线密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeLinks', label: '空中廊桥密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeTraffic', label: '飞船密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeWear', label: '金属磨损程度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'forgeGlow', label: '能源辉光', min: 0, max: 0.8, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-amber-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-amber-200" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">1m / 0.125m 方块，普通 / 发光两种材质。飞船为静态体素，星云为预览环境。可在 Size XYZ 扩大观察区域，Code 导出生成器及当前参数。</p>
                  </>
                ) : config.algorithm === 'aether_archipelago' ? (
                  <>
                    <div className="rounded border border-violet-200/20 bg-[#252331] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-violet-100">AETHER ARCHIPELAGO / 云海群岛</div>
                      <p className="text-[11px] text-slate-400">云海之上的哥特古堡、森林、遗迹与水晶。岩层断裂形成不同的岛底和悬崖，暖色夕照、瀑布和桥梁串起高低错落的岛群。</p>
                      <p className="mt-2 text-[11px] text-violet-200/75">世界坐标决定每座岛的形状、生态和建筑组合。大岛、小岛和空旷区交错分布，移动观察区域可继续探索。</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: c.offsetX + 512 }))} className="rounded border border-violet-200/20 px-2 py-1 text-violet-200 hover:bg-white/10">向东探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetZ: c.offsetZ - 512 }))} className="rounded border border-violet-200/20 px-2 py-1 text-violet-200 hover:bg-white/10">向北探索 512m</button>
                      <button onClick={() => setConfig(c => ({ ...c, offsetX: -122, offsetZ: 12 }))} className="rounded border border-white/15 px-2 py-1 text-white/60 hover:bg-white/10">返回起始群岛</button>
                    </div>
                    <p className="text-[10px] text-slate-400">当前世界位置：X {config.offsetX}m / Z {config.offsetZ}m</p>
                    {([
                      { key: 'aetherScale', label: '岛屿尺度', min: 0.75, max: 1.35, step: 0.05, unit: '×' },
                      { key: 'aetherDensity', label: '岛群密度', min: 0.2, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherCastles', label: '大岛古堡比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherForest', label: '森林覆盖', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherCrystals', label: '水晶簇密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherWaterfalls', label: '瀑布比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherBridges', label: '岛间桥梁密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'aetherGlow', label: '水晶辉光', min: 0, max: 0.8, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-violet-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-violet-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">仅 1m / 0.125m 方块，普通 / 发光两种材质。瀑布和飞艇为静态体素；云海为预览背景。Size XYZ 可将观察区域扩大到 384m；Code 导出完整世界生成器与当前参数。</p>
                  </>
                ) : config.algorithm === 'brutalist_dusk' ? (
                  <>
                    <div className="rounded border border-orange-200/20 bg-[#272727] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-orange-100">BRUTALIST DUSK / 黄昏巨构</div>
                      <p className="text-[11px] text-stone-400">不对称塔墩、贯通门洞、承重斜撑与空中楼层。凹入窗洞、混凝土雨痕、工业管线和站台列车，在冷暖暮光中呈现真实的建筑尺度。</p>
                      <div className="mt-2 flex gap-2 text-[10px]">
                        <span className="rounded border border-stone-500/30 px-1.5 text-stone-300">普通材质</span>
                        <span className="rounded border border-orange-200/30 px-1.5 text-orange-200">发光材质</span>
                      </div>
                    </div>
                    {([
                      { key: 'brutalHeight', label: '巨构主塔高度', min: 80, max: 148, step: 2, unit: 'm' },
                      { key: 'brutalDensity', label: '周边城区密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'brutalWeathering', label: '混凝土风化程度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'brutalTransit', label: '高架轨道层数', min: 0, max: 1, step: 0.5, unit: '' },
                      { key: 'brutalPeople', label: '站台与广场人群', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'brutalLights', label: '室内亮灯比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'brutalGlow', label: '灯光辉光强度', min: 0, max: 0.8, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-orange-100">{control.key === 'brutalTransit' ? Math.round(config[control.key] * 2) : control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-orange-200" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-stone-500">仅 1m / 0.125m 立方块。更换种子改变塔高、周边街区、窗口和旧痕。列车与人物为静态模型；Y-Slice 可检查内部结构。预览附带暮云、材质颗粒和接触阴影。</p>
                  </>
                ) : config.algorithm === 'neon_rain' ? (
                  <>
                    <div className="rounded border border-fuchsia-300/20 bg-[#161b35] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-fuchsia-100">NEON RAIN / 霓雨都会</div>
                      <p className="text-[11px] text-slate-400">深蓝塔楼、青紫灯牌、错层连桥与雨夜街巷。不规则地块组合双塔、偏心退台和板式楼体，窗格与霓虹节奏独立变化。</p>
                      <div className="mt-2 flex gap-2 text-[10px]">
                        <span className="rounded border border-slate-500/30 px-1.5 text-slate-300">普通材质</span>
                        <span className="rounded border border-cyan-300/30 px-1.5 text-cyan-200">发光材质</span>
                      </div>
                    </div>
                    {([
                      { key: 'rainHeight', label: '塔群最高高度', min: 48, max: 136, step: 4, unit: 'm' },
                      { key: 'rainLotSize', label: '街区地块尺度', min: 16, max: 32, step: 1, unit: 'm' },
                      { key: 'rainWindows', label: '亮灯窗口比例', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'rainSigns', label: '霓虹灯牌密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'rainBridges', label: '错层连桥密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'rainTraffic', label: '街道与悬浮交通', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'rainAmount', label: '雨丝密度', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'rainGlow', label: '霓虹辉光强度', min: 0, max: 1.2, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-fuchsia-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-fuchsia-400" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">所有构件仅由 1m / 0.125m 立方块组成。亮灯比例、灯牌密度和辉光可分别调节；更换种子重新规划楼体与街巷。雨丝为静态体素构件。</p>
                  </>
                ) : config.algorithm === 'copper_metropolis' ? (
                  <>
                    <div className="rounded border border-amber-200/20 bg-[#25251f] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-amber-100">COPPER METROPOLIS / 铜冠都会</div>
                      <p className="text-[11px] text-stone-400">米白石框、陶土塔楼与铜绿穹顶。错落街巷与多中心天际线，组合八类屋顶、六类立面、偏心退台和空中连廊，打散建筑重复感。</p>
                    </div>
                    {([
                      { key: 'metropolisHeight', label: '主城天际线', min: 40, max: 136, step: 4, unit: 'm' },
                      { key: 'metropolisLots', label: '平均地块尺度', min: 14, max: 28, step: 1, unit: 'm' },
                      { key: 'metropolisSpread', label: '建筑高差变化', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'metropolisDetail', label: '微方块细节', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'metropolisBridges', label: '相邻楼宇连桥', min: 0, max: 0.8, step: 0.05, unit: '%' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-amber-100">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-amber-300" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-stone-500">切换种子可重新规划整座城市。1m 标准方块搭主体，0.125m 微方块补窗沿、屋顶设备和雨棚。Top 查看街巷布局；Y-Slice 查看建筑剖面。</p>
                  </>
                ) : config.algorithm === 'neon_nexus' ? (
                  <>
                    <div className="rounded border border-cyan-300/20 bg-[#0a1b2c] p-3 leading-relaxed">
                      <div className="mb-1 text-xs tracking-wider text-cyan-200">NEON NEXUS / 霓虹巨构</div>
                      <p className="text-[11px] text-slate-400">深蓝塔群、层叠街区与空中走廊。1m 标准方块构筑建筑，0.25m 微型方块刻画窗格、灯牌、设备与路面网格。</p>
                    </div>
                    {([
                      { key: 'nexusPitch', label: '街区重复间距', min: 24, max: 36, step: 2, unit: 'm' },
                      { key: 'nexusHeight', label: '天际线高度', min: 32, max: 88, step: 4, unit: 'm' },
                      { key: 'nexusBridges', label: '空中交通层数', min: 0, max: 4, step: 1, unit: '' },
                      { key: 'nexusDetail', label: '微型构件细节', min: 0, max: 1, step: 0.05, unit: '%' },
                      { key: 'nexusWindows', label: '亮灯窗口比例', min: 0.1, max: 0.9, step: 0.05, unit: '%' },
                      { key: 'nexusGlow', label: '霓虹辉光', min: 0, max: 1.2, step: 0.05, unit: '' },
                    ] as const).map(control => (
                      <label key={control.key} className="block space-y-1.5 pt-1">
                        <span className="flex justify-between text-white/60">
                          <span>{control.label}</span>
                          <span className="font-bold text-cyan-200">{control.unit === '%' ? Math.round(config[control.key] * 100) : config[control.key]}{control.unit}</span>
                        </span>
                        <input type="range" aria-label={control.label} min={control.min} max={control.max} step={control.step}
                          value={config[control.key]} onChange={e => setConfig(c => ({ ...c, [control.key]: Number(e.target.value) }))}
                          className="w-full accent-cyan-400" />
                      </label>
                    ))}
                    <p className="text-[10px] leading-relaxed text-slate-500">相同种子与世界坐标会生成相同街区。Voxel 模式保留悬空结构；Surface / Wireframe 显示顶部高度概览。</p>
                  </>
                ) : config.algorithm === 'mandelbox_dusk' ? (
                  <>
                    {/* Mandelbox Scale */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Fractal Scale:</span>
                        <span className="font-bold text-amber-400">{config.mandelboxScale.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="-2.5"
                        max="-1.2"
                        step="0.05"
                        value={config.mandelboxScale}
                        onChange={e => setConfig(c => ({ ...c, mandelboxScale: Number(e.target.value) }))}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    {/* Box Fold Limit */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Box Fold Limit (L):</span>
                        <span className="font-bold text-amber-400">{config.mandelboxFold.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.6"
                        max="1.6"
                        step="0.05"
                        value={config.mandelboxFold}
                        onChange={e => setConfig(c => ({ ...c, mandelboxFold: Number(e.target.value) }))}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    {/* Sphere Min Radius */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Sphere Min Radius (r):</span>
                        <span className="font-bold text-rose-400">{config.mandelboxMinR.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.2"
                        max="0.9"
                        step="0.05"
                        value={config.mandelboxMinR}
                        onChange={e => setConfig(c => ({ ...c, mandelboxMinR: Number(e.target.value) }))}
                        className="w-full accent-rose-500"
                      />
                    </div>

                    {/* Spatial Zoom */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Spatial Pitch / Zoom:</span>
                        <span className="font-bold text-amber-300">{config.mandelboxZoom.toFixed(3)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.03"
                        max="0.15"
                        step="0.005"
                        value={config.mandelboxZoom}
                        onChange={e => setConfig(c => ({ ...c, mandelboxZoom: Number(e.target.value) }))}
                        className="w-full accent-amber-400"
                      />
                    </div>

                    {/* Solid Threshold */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Density / Solid Fill:</span>
                        <span className="font-bold text-purple-300">{config.mandelboxThreshold.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.08"
                        max="0.32"
                        step="0.01"
                        value={config.mandelboxThreshold}
                        onChange={e => setConfig(c => ({ ...c, mandelboxThreshold: Number(e.target.value) }))}
                        className="w-full accent-purple-400"
                      />
                    </div>

                    {/* Fractal Iterations */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Fractal Iterations:</span>
                        <span className="font-bold text-amber-400">{config.mandelboxIters}</span>
                      </div>
                      <input
                        type="range"
                        min="3"
                        max="7"
                        step="1"
                        value={config.mandelboxIters}
                        onChange={e => setConfig(c => ({ ...c, mandelboxIters: Number(e.target.value) }))}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    {/* Fractal Offset Pan */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Fractal Pan Offset:</span>
                        <span className="font-bold text-amber-300">{config.mandelboxOffsetX.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.0"
                        max="2.5"
                        step="0.05"
                        value={config.mandelboxOffsetX}
                        onChange={e =>
                          setConfig(c => ({
                            ...c,
                            mandelboxOffsetX: Number(e.target.value),
                            mandelboxOffsetZ: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-amber-400"
                      />
                    </div>
                  </>
                ) : config.algorithm === 'cyber_megastructure' ? (
                  <>
                    <div className="rounded border border-cyan-400/20 bg-cyan-400/5 p-2 text-[10px] leading-relaxed text-cyan-100/70">
                      A deterministic tile motif repeats central megatowers, satellite pylons, bridge tiers,
                      circuit floors, and micro-voxel facade greebles.
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Megastructure Tile Pitch:</span>
                        <span className="font-bold text-cyan-300">{config.megastructureTileSize}m</span>
                      </div>
                      <input
                        type="range"
                        min="16"
                        max="32"
                        step="2"
                        value={config.megastructureTileSize}
                        onChange={e => setConfig(c => ({ ...c, megastructureTileSize: Number(e.target.value) }))}
                        className="w-full accent-cyan-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Central Megatower Height:</span>
                        <span className="font-bold text-fuchsia-300">{config.megastructureHeight}m</span>
                      </div>
                      <input
                        type="range"
                        min="24"
                        max="60"
                        step="2"
                        value={config.megastructureHeight}
                        onChange={e => setConfig(c => ({ ...c, megastructureHeight: Number(e.target.value) }))}
                        className="w-full accent-fuchsia-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Repeated Bridge Tiers:</span>
                        <span className="font-bold text-cyan-300">{config.megastructureTiers}</span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="5"
                        step="1"
                        value={config.megastructureTiers}
                        onChange={e => setConfig(c => ({ ...c, megastructureTiers: Number(e.target.value) }))}
                        className="w-full accent-cyan-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Micro-Voxel Size:</span>
                        <span className="font-bold text-violet-300">{config.microVoxelScale.toFixed(2)}m</span>
                      </div>
                      <input
                        type="range"
                        min="0.2"
                        max="0.45"
                        step="0.01"
                        value={config.microVoxelScale}
                        onChange={e => setConfig(c => ({ ...c, microVoxelScale: Number(e.target.value) }))}
                        className="w-full accent-violet-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Facade Micro Detail:</span>
                        <span className="font-bold text-violet-300">{Math.round(config.microDetailDensity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="1"
                        step="0.05"
                        value={config.microDetailDensity}
                        onChange={e => setConfig(c => ({ ...c, microDetailDensity: Number(e.target.value) }))}
                        className="w-full accent-violet-400"
                      />
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <span className="text-white/60">Cyber Neon Mood:</span>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { id: 'neo_tokyo', label: 'Tokyo Cyan', col: '#00e5ff' },
                          { id: 'matrix', label: 'Matrix Lime', col: '#22c55e' },
                          { id: 'outrun', label: 'Outrun Pink', col: '#ff2f92' },
                        ].map(item => (
                          <button
                            key={item.id}
                            onClick={() => setConfig(c => ({ ...c, neonTheme: item.id as TerrainConfig['neonTheme'] }))}
                            className={`py-1 px-1.5 rounded text-[10px] border flex items-center justify-center gap-1 ${config.neonTheme === item.id ? 'bg-white/10 border-white text-white font-bold' : 'bg-white/5 border-white/10 text-white/50 hover:text-white'}`}
                          >
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.col }} />
                            <span>{item.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : config.algorithm === 'cyberpunk_city' ? (
                  <>
                    {/* City Block Size */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Block Pitch (Grid Pitch):</span>
                        <span className="font-bold text-[#00f0ff]">{config.cityBlockSize}m</span>
                      </div>
                      <input
                        type="range"
                        min="12"
                        max="32"
                        step="2"
                        value={config.cityBlockSize}
                        onChange={e => setConfig(c => ({ ...c, cityBlockSize: Number(e.target.value) }))}
                        className="w-full accent-[#00f0ff]"
                      />
                    </div>

                    {/* Street Width */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Street Canyon Width:</span>
                        <span className="font-bold text-[#00f0ff]">{config.streetWidth}m</span>
                      </div>
                      <input
                        type="range"
                        min="3"
                        max="8"
                        step="1"
                        value={config.streetWidth}
                        onChange={e => setConfig(c => ({ ...c, streetWidth: Number(e.target.value) }))}
                        className="w-full accent-[#00f0ff]"
                      />
                    </div>

                    {/* Building Max Height */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Skyscraper Max Height:</span>
                        <span className="font-bold text-[#f43f5e]">{config.buildingMaxHeight}m</span>
                      </div>
                      <input
                        type="range"
                        min="20"
                        max="80"
                        step="2"
                        value={config.buildingMaxHeight}
                        onChange={e => setConfig(c => ({ ...c, buildingMaxHeight: Number(e.target.value) }))}
                        className="w-full accent-[#f43f5e]"
                      />
                    </div>

                    {/* Skybridge Interval */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Skybridge Tier Interval:</span>
                        <span className="font-bold text-[#00f0ff]">Every {config.skybridgeInterval}m</span>
                      </div>
                      <input
                        type="range"
                        min="8"
                        max="24"
                        step="2"
                        value={config.skybridgeInterval}
                        onChange={e => setConfig(c => ({ ...c, skybridgeInterval: Number(e.target.value) }))}
                        className="w-full accent-[#00f0ff]"
                      />
                    </div>

                    {/* Window Illumination Density */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Window Illumination:</span>
                        <span className="font-bold text-yellow-400">{Math.round(config.windowDensity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="0.95"
                        step="0.05"
                        value={config.windowDensity}
                        onChange={e => setConfig(c => ({ ...c, windowDensity: Number(e.target.value) }))}
                        className="w-full accent-yellow-400"
                      />
                    </div>

                    {/* Neon Scheme Palette */}
                    <div className="space-y-1.5 pt-1">
                      <span className="text-white/60">Cyber Neon Mood:</span>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { id: 'neo_tokyo', label: 'Tokyo Cyan', col: '#00f0ff' },
                          { id: 'matrix', label: 'Matrix Lime', col: '#10b981' },
                          { id: 'outrun', label: 'Outrun Pink', col: '#f43f5e' },
                        ].map(item => (
                          <button
                            key={item.id}
                            onClick={() => setConfig(c => ({ ...c, neonTheme: item.id as TerrainConfig['neonTheme'] }))}
                            className={`py-1 px-1.5 rounded text-[10px] border flex items-center justify-center gap-1 ${config.neonTheme === item.id ? 'bg-white/10 border-white text-white font-bold' : 'bg-white/5 border-white/10 text-white/50 hover:text-white'}`}
                          >
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.col }} />
                            <span>{item.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Base Height */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Base Height (Y₀):</span>
                        <span className="font-bold text-white">{config.baseHeight}m</span>
                      </div>
                      <input
                        type="range"
                        min="4"
                        max="40"
                        value={config.baseHeight}
                        onChange={e => setConfig(c => ({ ...c, baseHeight: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>

                    {/* Broad Frequency */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Broad Frequency:</span>
                        <span className="font-bold text-white">{config.broadFreq.toFixed(3)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.005"
                        max="0.08"
                        step="0.001"
                        value={config.broadFreq}
                        onChange={e => setConfig(c => ({ ...c, broadFreq: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>

                    {/* Broad Amplitude */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Elevation Strength:</span>
                        <span className="font-bold text-white">{config.broadAmp.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="16"
                        step="0.2"
                        value={config.broadAmp}
                        onChange={e => setConfig(c => ({ ...c, broadAmp: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                  </>
                )}

                {/* Detail Frequency (Torus official) */}
                {config.algorithm === 'torus_official' && (
                  <>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Detail Frequency:</span>
                        <span className="font-bold text-white">{config.detailFreq.toFixed(3)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.01"
                        max="0.15"
                        step="0.005"
                        value={config.detailFreq}
                        onChange={e => setConfig(c => ({ ...c, detailFreq: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Detail Amplitude:</span>
                        <span className="font-bold text-white">{config.detailAmp.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="8"
                        step="0.2"
                        value={config.detailAmp}
                        onChange={e => setConfig(c => ({ ...c, detailAmp: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-white/70">Spawn Pad Flattening:</span>
                      <input
                        type="checkbox"
                        checked={config.spawnFlatten}
                        onChange={e => setConfig(c => ({ ...c, spawnFlatten: e.target.checked }))}
                        className="accent-[#70be51] w-4 h-4 cursor-pointer"
                      />
                    </div>
                  </>
                )}

                {/* Fractal Octaves, Persistence, Lacunarity */}
                {(config.algorithm === 'fbm_fractal' || config.algorithm === 'ridged_mountain') && (
                  <>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Fractal Octaves:</span>
                        <span className="font-bold text-white">{config.octaves}</span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="6"
                        step="1"
                        value={config.octaves}
                        onChange={e => setConfig(c => ({ ...c, octaves: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Persistence (Gain):</span>
                        <span className="font-bold text-white">{config.persistence.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="0.9"
                        step="0.05"
                        value={config.persistence}
                        onChange={e => setConfig(c => ({ ...c, persistence: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-white/60">Lacunarity:</span>
                        <span className="font-bold text-white">{config.lacunarity.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min="1.5"
                        max="3.5"
                        step="0.1"
                        value={config.lacunarity}
                        onChange={e => setConfig(c => ({ ...c, lacunarity: Number(e.target.value) }))}
                        className="w-full accent-[#70be51]"
                      />
                    </div>
                  </>
                )}

                {/* 3D Density Strength */}
                {config.algorithm === 'density_3d' && (
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-white/60">3D Density Cavity Strength:</span>
                      <span className="font-bold text-white">{config.densityStrength.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="3.0"
                      step="0.1"
                      value={config.densityStrength}
                      onChange={e => setConfig(c => ({ ...c, densityStrength: Number(e.target.value) }))}
                      className="w-full accent-[#70be51]"
                    />
                  </div>
                )}

                {/* Terraced Steps */}
                {config.algorithm === 'terraced_scifi' && (
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-white/60">Terrace Step Height:</span>
                      <span className="font-bold text-white">{config.terraceSteps}m</span>
                    </div>
                    <input
                      type="range"
                      min="2"
                      max="10"
                      step="1"
                      value={config.terraceSteps}
                      onChange={e => setConfig(c => ({ ...c, terraceSteps: Number(e.target.value) }))}
                      className="w-full accent-[#70be51]"
                    />
                  </div>
                )}

                {/* Custom Expression Editor */}
                {config.algorithm === 'custom_code' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="text-[10px] text-white/50">JavaScript Height Expression:</label>
                    <textarea
                      rows={5}
                      value={customCodeDraft}
                      onChange={e => setCustomCodeDraftState({ base: config.customCode, value: e.target.value })}
                      className="w-full bg-black/60 border border-white/20 rounded p-2 text-green-300 font-mono text-[11px] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: VISUAL & SHADING */}
          {activeTab === 'shading' && (
            <div className="space-y-4">
              {/* Render Mode */}
              <div className="space-y-1.5">
                <label className="text-[11px] uppercase tracking-wider text-white/40 font-bold">
                  Rendering Style
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['voxel', 'surface', 'wireframe'] as const).map(mode => (
                    <button
                      key={mode}
                      onClick={() => setConfig(c => ({ ...c, renderMode: mode }))}
                      className={`py-2 rounded capitalize border flex items-center justify-center gap-1 ${config.renderMode === mode ? 'bg-[#70be51]/20 border-[#70be51] text-[#abdf9f] font-bold' : 'bg-white/5 border-white/10 text-white/50 hover:text-white'}`}
                    >
                      <Icon icon={mode === 'voxel' ? 'mdi:cube-outline' : mode === 'surface' ? 'mdi:terrain' : 'mdi:vector-square'} />
                      <span>{mode}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Color Theme */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <label className="text-[11px] uppercase tracking-wider text-white/40 font-bold">
                  Palette & Biome Theme
                </label>
                <div className="space-y-2">
                  {Object.entries(THEMES).map(([key, item]) => (
                    <button
                      key={key}
                      onClick={() => setConfig(c => ({ ...c, theme: key }))}
                      className={`w-full p-2 rounded border flex items-center justify-between text-left transition-all ${config.theme === key ? 'bg-white/10 border-[#70be51]' : 'bg-white/5 border-white/5 hover:border-white/20'}`}
                    >
                      <span className="font-semibold text-white">{item.name}</span>
                      <div className="flex gap-1">
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: `#${item.surface.toString(16).padStart(6, '0')}` }} />
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: `#${item.middle.toString(16).padStart(6, '0')}` }} />
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: `#${item.deep.toString(16).padStart(6, '0')}` }} />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CODE EXPORT */}
          {activeTab === 'export' && (
            <div className="space-y-4">
              <div className="text-[11px] uppercase tracking-wider text-white/40 font-bold">
                Export to Game Code
              </div>
              {(config.algorithm === 'skyweave_interchange' || config.algorithm === 'aeroglass_valley' || config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry' || config.algorithm === 'aether_archipelago' || config.algorithm === 'brutalist_dusk' || config.algorithm === 'neon_rain' || config.algorithm === 'neon_nexus' || config.algorithm === 'copper_metropolis') && (
                <p className="text-[11px] leading-relaxed text-cyan-200/70">完整 TypeScript 生成器与当前参数。导出结果包含每个方块的位置、尺寸和颜色{config.algorithm === 'aeroglass_valley' || config.algorithm === 'skyweave_interchange' ? '，以及 Space 三材质标记（normal / translucent 1-100 / emissive 1-100 与 materialId）' : config.algorithm === 'sunset_conduit' || config.algorithm === 'verdant_hyperloop' || config.algorithm === 'colossus_harbor' || config.algorithm === 'titan_canyon' || config.algorithm === 'astral_foundry' || config.algorithm === 'aether_archipelago' || config.algorithm === 'neon_rain' || config.algorithm === 'brutalist_dusk' ? '，以及普通 / 发光材质标记和发光强度' : config.algorithm === 'neon_nexus' ? '，以及发光强度' : ''}，可直接接入实例渲染。</p>
              )}

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-white font-semibold flex items-center gap-1">
                    <Icon icon="mdi:language-typescript" className="text-blue-400 text-base" />
                    TerrainGenerator.ts
                  </span>
                  <button
                    onClick={() => copyToClipboard('ts')}
                    className="flex items-center gap-1 px-2.5 py-1 bg-[#3c8527] hover:bg-[#4ea833] text-white rounded text-[11px] transition-all"
                  >
                    <Icon icon={copiedCode === 'ts' ? 'mdi:check' : 'mdi:content-copy'} />
                    <span>{copiedCode === 'ts' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-2.5 bg-black/60 border border-white/10 rounded text-[10px] text-green-300 overflow-x-auto max-h-40 select-all">
                  {generatedCode.ts}
                </pre>
              </div>

              {config.algorithm !== 'skyweave_interchange' && config.algorithm !== 'aeroglass_valley' && config.algorithm !== 'sunset_conduit' && config.algorithm !== 'verdant_hyperloop' && config.algorithm !== 'colossus_harbor' && config.algorithm !== 'titan_canyon' && config.algorithm !== 'astral_foundry' && config.algorithm !== 'aether_archipelago' && config.algorithm !== 'brutalist_dusk' && config.algorithm !== 'neon_rain' && config.algorithm !== 'neon_nexus' && config.algorithm !== 'copper_metropolis' && <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex justify-between items-center">
                  <span className="text-white font-semibold flex items-center gap-1">
                    <Icon icon="mdi:language-python" className="text-yellow-400 text-base" />
                    space_surface.py
                  </span>
                  <button
                    onClick={() => copyToClipboard('py')}
                    className="flex items-center gap-1 px-2.5 py-1 bg-[#3c8527] hover:bg-[#4ea833] text-white rounded text-[11px] transition-all"
                  >
                    <Icon icon={copiedCode === 'py' ? 'mdi:check' : 'mdi:content-copy'} />
                    <span>{copiedCode === 'py' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-2.5 bg-black/60 border border-white/10 rounded text-[10px] text-yellow-200 overflow-x-auto max-h-40 select-all">
                  {generatedCode.py}
                </pre>
              </div>}
            </div>
          )}
        </div>
      </aside>

      {/* Bottom Right Floating Stats & 2D Heightmap */}
      <div style={{ display: panelsVisible ? undefined : 'none' }} className="absolute bottom-6 right-6 z-20 flex flex-col gap-2.5 items-end">
        {/* Top-Down 2D Canvas */}
        <div className="bg-[#0f1722]/85 backdrop-blur-md p-2 border border-white/15 rounded-lg shadow-xl flex flex-col items-center gap-1.5">
          <div className="flex justify-between items-center w-full px-1 text-[10px] text-white/50">
            <span>2D Elevation Map</span>
            <span>{config.sizeX}×{config.sizeZ}</span>
          </div>
          <canvas
            ref={miniMapRef}
            className="w-28 h-28 bg-black/50 border border-white/10 rounded object-contain image-rendering-pixelated"
          />
        </div>

        {/* Real-time Metric Cards */}
        <div className="bg-[#0f1722]/90 backdrop-blur-md p-3.5 border border-white/15 rounded-lg shadow-xl w-64 text-[11px] space-y-2">
          <div className="flex justify-between items-center pb-1.5 border-b border-white/10">
            <span className="text-white/60">Live Metrics</span>
            <span className="text-green-400 font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-ping" />
              {stats.fps} FPS
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-1.5 text-[10px]">
            <span className="text-white/50">Voxel Instances:</span>
            <span className="text-right text-white font-bold">{stats.voxelCount.toLocaleString()}</span>

            <span className="text-white/50">Min / Max Y:</span>
            <span className="text-right text-white font-bold">{stats.minY}m / {stats.maxY}m</span>

            <span className="text-white/50">Average Elevation:</span>
            <span className="text-right text-white font-bold">{stats.avgY}m</span>

            <span className="text-white/50">Algorithm Latency:</span>
            <span className="text-right text-yellow-400 font-mono">{stats.calcTimeMs} ms</span>

            <span className="text-white/50">Mesh Latency:</span>
            <span className="text-right text-blue-400 font-mono">{stats.meshTimeMs} ms</span>
          </div>
        </div>
      </div>
    </div>
  );
}

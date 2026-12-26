import * as THREE from 'three';
import type { Vec3, BuildOptions, LimbSpec } from '../types/index.js';
import { TokenRegistry, CUT_TOKEN, CUTTER_COLORS, WHITE } from './tokens.js';
import { boxAt, cylinderZ, sphere, createBeveledBox } from './primitives.js';
import { createSolidBlock, createDecorCubes } from './skinBlocks.js';
import { buildPartGeometry, type CutterWithToken } from './csg.js';
import { yieldToEventLoop } from './manifoldCsg.js';

function disposeCutterList(cutters: Array<{ geometry?: THREE.BufferGeometry; visual?: THREE.BufferGeometry }>): void {
  const seen = new Set<THREE.BufferGeometry>();
  for (const cutter of cutters) {
    if (cutter.geometry) seen.add(cutter.geometry);
    if (cutter.visual) seen.add(cutter.visual);
  }
  for (const geometry of seen) geometry.dispose();
}
import { CUTE_HEIGHT } from '../../../shared/characterProportions.js';
import { shapeCuteGeometry } from './cute.js';
import { ASSEMBLY_JOINTS, DEFAULT_ASSEMBLY_HOLE_DIAMETER_MM, MODEL_MM_PER_UNIT, normalizeAssemblySettings } from '../../../shared/assemblySettings.js';
import { assemblyCutters } from './assembly.js';

export function taperProfile(vertices: Vec3[], _totalSteps: number, step: number): Vec3[] {
  const progress = step / 10;
  const ratio = 1.5 / 2.5; // hole_width = 2.5
  const scale = (1 - progress) * (1 - ratio) + ratio;
  return vertices.map((v) => [v[0] * scale, v[1] * scale, v[2] + progress * 3]);
}

export interface HeadBuildResult {
  block: THREE.BufferGeometry;
  decorGeoms: THREE.BufferGeometry[];
  cutters: Array<CutterWithToken & { label: string; color: string }>;
}

export function buildHead(
  pixels: Float32Array,
  width: number,
  reg: TokenRegistry,
  opts: BuildOptions
): HeadBuildResult {
  const headHeight = 14;
  const includeDecor = opts.decor !== false;

  const block = createSolidBlock(
    [0, 0, headHeight],
    [8, 8, 8],
    [
      [8, 8],
      [16, 8],
      [0, 8],
      [8, 0],
      [16, 0],
      [24, 8],
    ],
    pixels,
    width,
    reg
  );

  const decorGeoms: THREE.BufferGeometry[] = [];
  try {
    if (includeDecor) {
      decorGeoms.push(...createDecorCubes(
        [0, 0, headHeight],
        [8, 8, 8],
        [
          [8, 8],
          [16, 8],
          [0, 8],
          [8, 0],
          [16, 0],
          [24, 8],
        ],
        [9 / 8, 9 / 8, 9 / 8],
        [32, 0],
        pixels,
        width,
        reg
      ));
    }

    // All callers use the sticker's circular socket, including callers without
    // explicit assembly settings. Zero diameter leaves the bottom closed.
    const scale = opts.modelScale ?? 1;
    if (scale !== 1) for (const geometry of [block, ...decorGeoms]) {
      geometry.translate(0, 0, -headHeight).scale(scale, scale, scale).translate(0, 0, headHeight);
    }
    return { block, decorGeoms, cutters: assemblyCutters(0, [0, 0, headHeight], opts) };
  } catch (error) {
    block.dispose();
    for (const geometry of decorGeoms) geometry.dispose();
    throw error;
  }
}

export interface TorsoBuildResult {
  block: THREE.BufferGeometry;
  decorGeoms: THREE.BufferGeometry[];
  cutters: Array<CutterWithToken & { label: string; color: string }>;
}

export function buildTorso(
  pixels: Float32Array,
  width: number,
  reg: TokenRegistry,
  opts: BuildOptions
): TorsoBuildResult {
  const includeDecor = opts.decor !== false;
  const cute = !!opts.cuteMode;
  const position: Vec3 = cute ? [0, 0, 0] : [0, 0, 4];
  const size: Vec3 = [4, 8, cute ? CUTE_HEIGHT : 12];
  const block = createSolidBlock(
    position,
    size,
    [
      [20, 20],
      [28, 20],
      [16, 20],
      [20, 16],
      [28, 16],
      [32, 20],
    ],
    pixels,
    width,
    reg
  );

  const decorGeoms: THREE.BufferGeometry[] = [];
  try {
    if (includeDecor) {
      decorGeoms.push(...createDecorCubes(
        position,
        size,
        [
          [20, 20],
          [28, 20],
          [16, 20],
          [20, 16],
          [28, 16],
          [32, 20],
        ],
        [4.5 / 4, 8.5 / 8, (size[2] + 0.5) / size[2]],
        [0, 16],
        pixels,
        width,
        reg
      ));
    }

    if (cute) {
      shapeCuteGeometry(block, true, false, opts.modelScale);
      for (const geometry of decorGeoms) shapeCuteGeometry(geometry, true, true, opts.modelScale);
    }
    return { block, decorGeoms, cutters: assemblyCutters(1, position, opts) };
  } catch (error) {
    block.dispose();
    for (const geometry of decorGeoms) geometry.dispose();
    throw error;
  }
}

// port of _limb_specs
export function limbSpecs(requested: Record<string, boolean>, isAlex: boolean, cuteMode = false): LimbSpec[] {
  const armWidth = isAlex ? 3 : 4;
  const armMiddleOffset = isAlex ? 39 : 40;
  const rightArmMiddleOffset = isAlex ? 47 : 48;
  const armEndOffset = isAlex ? 43 : 44;
  const rightArmEndOffset = isAlex ? 51 : 52;
  const armDecorScale: Vec3 = [4.5 / 4, isAlex ? 3.5 / 3 : 4.5 / 4, 12.5 / 12];
  const armLocY = isAlex ? 5.5 : 6;

  const specs: LimbSpec[] = [];
  if (requested.leftArm) {
    specs.push({
      id: 'leftArm',
      name: 'left_arm',
      position: [0, armLocY, 4],
      entitySize: [4, armWidth, 12],
      faceOffsets: [
        [36, 52],
        [armMiddleOffset, 52],
        [32, 52],
        [36, 48],
        [armMiddleOffset, 48],
        [armEndOffset, 52],
      ],
      decorScale: armDecorScale,
      decorOffset: [16, 0],
      isLeft: true,
      isArm: true,
    });
  }
  if (requested.rightArm) {
    specs.push({
      id: 'rightArm',
      name: 'right_arm',
      position: [0, -armLocY, 4],
      entitySize: [4, armWidth, 12],
      faceOffsets: [
        [44, 20],
        [rightArmMiddleOffset, 20],
        [40, 20],
        [44, 16],
        [rightArmMiddleOffset, 16],
        [rightArmEndOffset, 20],
      ],
      decorScale: armDecorScale,
      decorOffset: [0, 16],
      isLeft: false,
      isArm: true,
    });
  }
  if (requested.leftLeg) {
    specs.push({
      id: 'leftLeg',
      name: 'left_leg',
      position: [0, 2, -8],
      entitySize: [4, 4, 12],
      faceOffsets: [
        [20, 52],
        [24, 52],
        [16, 52],
        [20, 48],
        [24, 48],
        [28, 52],
      ],
      decorScale: [4.5 / 4, 4.5 / 4, 12.5 / 12],
      decorOffset: [-16, 0],
      isLeft: true,
      isArm: false,
    });
  }
  if (requested.rightLeg) {
    specs.push({
      id: 'rightLeg',
      name: 'right_leg',
      position: [0, -2, -8],
      entitySize: [4, 4, 12],
      faceOffsets: [
        [4, 20],
        [8, 20],
        [0, 20],
        [4, 16],
        [8, 16],
        [12, 20],
      ],
      decorScale: [4.5 / 4, 4.5 / 4, 12.5 / 12],
      decorOffset: [0, 16],
      isLeft: false,
      isArm: false,
    });
  }
  if (cuteMode) {
    for (const spec of specs) {
      spec.position = [0, 0, 0];
      spec.entitySize[2] = CUTE_HEIGHT;
      spec.decorScale = [...spec.decorScale];
      spec.decorScale[2] = (CUTE_HEIGHT + 0.5) / CUTE_HEIGHT;
    }
  }
  return specs;
}

export interface LimbHalfResult {
  name: string;
  geometry: THREE.BufferGeometry | null;
}

export interface LimbBuildResult {
  halves: LimbHalfResult[];
  cutters: Array<CutterWithToken & { label: string; color: string }>;
}

/**
 * Port of split_limb + create_limb_joint_hole + create_limb_connector_hole.
 * Returns upper/lower halves plus cutter metadata for visualization.
 */
export async function buildLimb(
  spec: LimbSpec,
  pixels: Float32Array,
  width: number,
  reg: TokenRegistry,
  opts: BuildOptions
): Promise<LimbBuildResult> {
  const includeDecor = opts.decor !== false;
  const [lx, ly, lz] = spec.position;
  const modelScale = opts.modelScale ?? 1;
  const splitGap = 0.01 * modelScale;
  const isArm = spec.name.endsWith('_arm');
  const cute = !!opts.cuteMode;
  const settings = normalizeAssemblySettings(opts.assemblySettings, cute, modelScale);
  const split = isArm ? settings.splitArms : settings.splitLegs;

  const createdCutters: Array<CutterWithToken & { label: string; color: string }> = [];
  let allDecor: THREE.BufferGeometry[] = [];
  let upperGeom: THREE.BufferGeometry | null = null;
  let lowerGeom: THREE.BufferGeometry | null = null;
  let wholeGeom: THREE.BufferGeometry | null = null;

  try {
    opts.signal?.throwIfAborted();
    // Center the gap on the middle voxel seam. Moving it into either row
    // leaves a thin strip of that row on the other half.
    const upperSplit: CutterWithToken & { label: string; color: string } = {
      geometry: boxAt([lx, ly, lz - 50], [100, 100, 100 + splitGap], 0),
      visual: boxAt([lx, ly, lz], [18 * modelScale, 18 * modelScale, 2 * splitGap], 0),
      token: CUT_TOKEN,
      label: '拆分平面（上半）',
      color: CUTTER_COLORS.split,
    };
    createdCutters.push(upperSplit);
    const lowerSplit: CutterWithToken & { label: string; color: string } = {
      geometry: boxAt([lx, ly, lz + 50], [100, 100, 100 + splitGap], 0),
      visual: boxAt([lx, ly, lz], [18 * modelScale, 18 * modelScale, 2 * splitGap], 0),
      token: CUT_TOKEN,
      label: '拆分平面（下半）',
      color: CUTTER_COLORS.split,
    };
    createdCutters.push(lowerSplit);

    const partIndex = isArm ? (spec.isLeft ? 2 : 3) : (spec.isLeft ? 4 : 5);
    const joint = ASSEMBLY_JOINTS.find(item => item.partIndex === partIndex)!;
    const depth = settings.holeDepths[joint.id] / MODEL_MM_PER_UNIT;
    const jointRadius = DEFAULT_ASSEMBLY_HOLE_DIAMETER_MM / MODEL_MM_PER_UNIT / 2;
    // Measure the same requested depth from each actual split face; do not count
    // the cutter's outside extension or the scaled split gap as hole depth.
    const makeJoint = (upper: boolean): CutterWithToken & { label: string; color: string } => {
      const side = upper ? 1 : -1;
      const surfaceZ = lz + side * splitGap / 2;
      const outside = 0.3;
      return {
        geometry: cylinderZ([lx, ly, surfaceZ + side * (depth - outside) / 2], jointRadius, depth + outside),
        token: CUT_TOKEN,
        label: `${joint.label.replace(' · 每侧', '')}（${upper ? '上半' : '下半'}）`,
        color: CUTTER_COLORS.joint,
      };
    };
    const upperJoint = makeJoint(true);
    createdCutters.push(upperJoint);
    const lowerJoint = makeJoint(false);
    createdCutters.push(lowerJoint);
    const connectorCutters = assemblyCutters(partIndex, spec.position, { ...opts, assemblySettings: settings });
    createdCutters.push(...connectorCutters);
    const upperCutters = [upperSplit, upperJoint, ...connectorCutters];
    // An adjustable shoulder socket can cross the split or move into the lower
    // half. Apply the same finite cutters to both halves so the opening matches
    // the sticker at every allowed position.
    const lowerCutters = [lowerSplit, lowerJoint, ...(isArm ? connectorCutters : [])];

    allDecor = includeDecor
      ? createDecorCubes(spec.position, spec.entitySize, spec.faceOffsets, spec.decorScale, spec.decorOffset, pixels, width, reg)
      : [];
    if (cute) for (const geometry of allDecor) shapeCuteGeometry(geometry, false, true, modelScale);

    const build = async (cutters: CutterWithToken[]) => {
      opts.signal?.throwIfAborted();
      const block = createSolidBlock(spec.position, spec.entitySize, spec.faceOffsets, pixels, width, reg);
      if (cute) shapeCuteGeometry(block, false, false, modelScale);
      try {
        // Both halves start from the complete outer solid. Filtering cubes by
        // their centre drops portions of voxels that cross the split plane.
        return await buildPartGeometry(block, allDecor, reg.tokens, cutters, settings.stickerAssemblyClearanceMm / MODEL_MM_PER_UNIT, opts.signal);
      } finally {
        block.dispose();
      }
    };

    if (!split) {
      disposeCutterList([upperSplit, lowerSplit, upperJoint, lowerJoint]);
      wholeGeom = await build(connectorCutters);
      return {
        halves: [{ name: spec.name, geometry: wholeGeom }],
        cutters: connectorCutters,
      };
    }
    upperGeom = await build(upperCutters);
    await yieldToEventLoop(opts.signal);
    lowerGeom = await build(lowerCutters);
    return {
      halves: [
        { name: spec.name + '_upper', geometry: upperGeom },
        { name: spec.name + '_lower', geometry: lowerGeom },
      ],
      cutters: [upperSplit, lowerSplit, upperJoint, lowerJoint, ...connectorCutters],
    };
  } catch (error) {
    wholeGeom?.dispose();
    upperGeom?.dispose();
    lowerGeom?.dispose();
    disposeCutterList(createdCutters);
    throw error;
  } finally {
    for (const geometry of allDecor) geometry.dispose();
  }
}

export interface ConnectorBuildResult {
  geometry: THREE.BufferGeometry;
  cutters: Array<{ geometry: THREE.BufferGeometry; label: string; color: string }>;
}

/**
 * Port of mc_model.create_connector: builds short/long connector clip.
 */
export async function buildConnector(short = true, location: Vec3 = [0, 0, 0], signal?: AbortSignal): Promise<ConnectorBuildResult> {
  signal?.throwIfAborted();
  const sphereOffset = 1.0;
  const sphereRadius = 1.33;
  const rectangleWidth = 1.25;
  const rectangleHeight = short ? 1.9 : 3.0;

  // Connectors have no matching sticker faces.
  const tokens = [{ color: WHITE, opacity: 1, stickerCovered: false }];
  const buildHalfMesh = async (halfLoc: Vec3) => {
    signal?.throwIfAborted();
    const boxGeom = boxAt(halfLoc, [rectangleWidth, rectangleHeight, rectangleWidth], 0);
    const sphereGeom = sphere(
      [halfLoc[0], halfLoc[1] - sphereOffset, halfLoc[2]],
      sphereRadius,
      32
    );

    const c1 = createBeveledBox(
      [halfLoc[0], halfLoc[1] - sphereOffset - 0.7, halfLoc[2]],
      [4.0, 3.0, 0.6],
      0.9,
      8
    );
    const c2 = boxAt(
      [halfLoc[0], halfLoc[1] - sphereOffset - sphereRadius, halfLoc[2]],
      [3.0, 1.0, 3.0],
      0
    );

    const halfCutters = [
      { geometry: c1, label: '弹性开槽', color: CUTTER_COLORS.split },
      { geometry: c2, label: '端部切平', color: CUTTER_COLORS.split },
    ];

    try {
      const geometry = await buildPartGeometry(boxGeom, [sphereGeom], tokens, halfCutters, 0, signal);
      if (!geometry) throw new Error('连接件布尔结果为空');
      return { geometry, cutters: halfCutters };
    } catch (error) {
      disposeCutterList(halfCutters);
      throw error;
    } finally {
      boxGeom.dispose();
      sphereGeom.dispose();
    }
  };

  const rightHalfLoc: Vec3 = [
    location[0] + rectangleWidth / 2,
    location[1] - rectangleHeight / 2,
    location[2],
  ];
  const leftHalfLoc: Vec3 = [
    location[0] - rectangleWidth / 2,
    location[1] - rectangleHeight / 2,
    location[2],
  ];

  const right = await buildHalfMesh(rightHalfLoc);
  let left: Awaited<ReturnType<typeof buildHalfMesh>>;
  try {
    await yieldToEventLoop(signal);
    left = await buildHalfMesh(leftHalfLoc);
  } catch (error) {
    right.geometry.dispose();
    disposeCutterList(right.cutters);
    throw error;
  }

  const angle = (145 * Math.PI) / 180;
  left.geometry.rotateZ(angle);
  for (const c of left.cutters) {
    c.geometry.rotateZ(angle);
  }

  let finalGeom: THREE.BufferGeometry | null;
  try {
    await yieldToEventLoop(signal);
    finalGeom = await buildPartGeometry(right.geometry, [left.geometry], tokens, [], 0, signal);
    if (!finalGeom) throw new Error('连接件合并结果为空');
  } catch (error) {
    disposeCutterList([...right.cutters, ...left.cutters]);
    throw error;
  } finally {
    right.geometry.dispose();
    left.geometry.dispose();
  }

  return {
    geometry: finalGeom,
    cutters: [...right.cutters, ...left.cutters],
  };
}

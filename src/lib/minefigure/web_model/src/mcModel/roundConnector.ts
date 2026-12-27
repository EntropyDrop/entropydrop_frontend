import * as THREE from 'three';
import { MODEL_MM_PER_UNIT } from '../../../shared/assemblySettings.js';
import type { Vec3 } from '../types/index.js';
import { buildPartGeometry } from './csg.js';
import { connectorFrame, CONNECTOR_ANGLE } from './connectorFrame.js';
import { boxAt, createBeveledBox } from './primitives.js';
import { CUTTER_COLORS, CUT_TOKEN } from './tokens.js';

export interface ConnectorBuildResult {
  geometry: THREE.BufferGeometry;
  cutters: Array<{ geometry: THREE.BufferGeometry; label: string; color: string }>;
}

const { PI, sin, cos, sqrt, ceil } = Math;
const ballAngle = (PI - CONNECTOR_ANGLE) / 2;
const stemAngle = ballAngle + THREE.MathUtils.degToRad(1.75);
const angularStep = THREE.MathUtils.degToRad(3.6);
const ballRadiusUnits = 1.33;
const ballSegments = 32;
const stemRadiusMm = 4.60 / 2;
const filletMm = 0.45;
const bedTrimMm = 0.60;

/** Sweep the two balls, fillets and bent rod as one closed surface, in millimetres. */
function connectorBlank(frame: ReturnType<typeof connectorFrame>, bend: number) {
  const { origin, axis } = frame;
  const halfSpan = frame.halfSpan * MODEL_MM_PER_UNIT;
  const positions: number[] = [];
  const indices: number[] = [];

  // x follows the ball centres, z points into the bend. Map back to model units
  // once per vertex so adjacent surfaces always use the exact same coordinates.
  function ring(x: number, z: number, tilt: number, radius: number, count = 2 * ballSegments) {
    const start = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const phi = 2 * PI * i / count;
      const u = x - radius * sin(phi) * sin(tilt);
      const v = z + radius * sin(phi) * cos(tilt);
      positions.push(
        origin.x + (u * axis.x - v * axis.y) / MODEL_MM_PER_UNIT,
        origin.y + (u * axis.y + v * axis.x) / MODEL_MM_PER_UNIT,
        -radius * cos(phi) / MODEL_MM_PER_UNIT,
      );
    }
    return Array.from({ length: count }, (_, i) => start + i);
  }

  function bridge(a: number[], b: number[]): void {
    if (a.length > b.length) {
      // Reverse the winding while keeping the two angular origins aligned.
      const reverse = (r: number[]) => [r[0], ...r.slice(1).reverse()];
      return bridge(reverse(b), reverse(a));
    }
    if (a.length === 1) {
      for (let k = 0; k < b.length; k++) indices.push(a[0], b[(k + 1) % b.length], b[k]);
      return;
    }
    const stride = b.length / a.length;
    for (let i = 0; i < a.length; i++) {
      const u = a[i], v = a[(i + 1) % a.length];
      // The transition from the 32-sided sphere to the 64-sided rod is a
      // three-triangle fan per interval. Other bands use two triangles.
      const mid = i * stride + Math.floor(stride / 2);
      indices.push(u, v, b[mid]);
      for (let k = i * stride; k < (i + 1) * stride; k++) {
        indices.push(k < mid ? u : v, b[(k + 1) % b.length], b[k]);
      }
    }
  }

  const ball = ballRadiusUnits * MODEL_MM_PER_UNIT;
  // Stay inside the last faceted ball band where the socket lip passes at 90°.
  const shoulder = ball - 0.018;
  const f = filletMm, r = stemRadiusMm;
  const tangent = (halfSpan - bend * sin(stemAngle)) / cos(stemAngle);
  // In an axial section the fillet centre is f from the rod and shoulder + f
  // from the ball centre. Its tangent points determine where both arcs stop.
  const filletCenter = sqrt((shoulder + f) ** 2 - (r + f) ** 2);
  const filletAngle = Math.atan2(filletCenter, r + f);
  const transition = 2.965;
  const start = Math.acos(transition / shoulder);
  const end = PI / 2 - filletAngle;
  if (!(start > end && tangent > filletCenter && bend > r)) throw new Error('连接件圆弧与球头尺寸不相容');

  function ballEnd(side: -1 | 1) {
    const rings: number[][] = [];
    function section(depth: number, radius: number, tilt: number, count?: number) {
      rings.push(ring(side * (halfSpan - depth * cos(tilt)), -depth * sin(tilt), side * tilt, radius, count));
    }
    section(-ball, 0, ballAngle, 1);
    const step = PI / ballSegments;
    for (let i = ballSegments - 1; i >= ballSegments / 4; i--) {
      section(ball * cos(i * step), ball * sin(i * step), ballAngle, ballSegments);
    }
    // Interpolate along the original polygon between the 45° band and the
    // next latitude. A small inset avoids coplanar faces at the seam.
    const edge = ball * cos(PI / 4);
    const slope = (ball * sin(PI / 4 - step) - edge) / (ball * cos(PI / 4 - step) - edge);
    section(transition, edge + (transition - edge) * slope - 0.00008, ballAngle, ballSegments);
    const bands = ceil((start - end) / angularStep);
    for (let i = 1; i <= bands; i++) {
      const a = start + (end - start) * i / bands;
      section(shoulder * cos(a), shoulder * sin(a), ballAngle + (stemAngle - ballAngle) * i / bands);
    }
    const steps = ceil(filletAngle / angularStep);
    for (let i = 1; i <= steps; i++) {
      const a = filletAngle * (1 - i / steps);
      section(filletCenter - f * sin(a), r + f * (1 - cos(a)), stemAngle);
    }
    return rings;
  }

  const rings = ballEnd(-1);
  const arcCenter = (bend - halfSpan * sin(stemAngle)) / cos(stemAngle);
  const steps = 2 * ceil(stemAngle / angularStep);
  for (let i = 0; i <= steps; i++) {
    const a = stemAngle * (2 * i / steps - 1);
    rings.push(ring(bend * sin(a), arcCenter - bend * cos(a), a, r));
  }
  rings.push(...ballEnd(1).reverse());
  for (let i = 1; i < rings.length; i++) bridge(rings[i - 1], rings[i]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

export async function buildConnector(short = true, location: Vec3 = [0, 0, 0], signal?: AbortSignal): Promise<ConnectorBuildResult> {
  signal?.throwIfAborted();
  // Retain the mating centres, slot cutters and tip planes of the original joint.
  const frame = connectorFrame(short);
  const { left, right } = frame;
  const blank = connectorBlank(frame, short ? 4.90 : 9.75);
  const tokens = [CUT_TOKEN]; // Bare white plastic, including both spring slots.
  const cutters: ConnectorBuildResult['cutters'] = [];
  for (const x of [right.x, -right.x]) {
    const slot = createBeveledBox([x, right.y - 0.7, 0], [4, 3, 0.6], 0.9, 8);
    const tip = boxAt([x, right.y - ballRadiusUnits, 0], [3, 1, 3], 0);
    if (x < 0) {
      slot.rotateZ(CONNECTOR_ANGLE);
      tip.rotateZ(CONNECTOR_ANGLE);
    }
    cutters.push(
      { geometry: slot, label: '弹性开槽', color: CUTTER_COLORS.split },
      { geometry: tip, label: '端部切平', color: CUTTER_COLORS.split },
    );
  }
  let slotted: THREE.BufferGeometry | null = null;
  try {
    slotted = await buildPartGeometry(blank, undefined, tokens, cutters, 0, signal);
    if (!slotted) throw new Error('连接件开槽结果为空');
    // +Y points down in the exported STL. Measure after removing the tips.
    slotted.computeBoundingBox();
    const bounds = slotted.boundingBox!;
    const bed = boxAt([left.x, bounds.max.y, 0], [3, 2 * bedTrimMm / MODEL_MM_PER_UNIT, 3], 0);
    const trim = { geometry: bed, label: '贴床切平', color: CUTTER_COLORS.split };
    cutters.push(trim);
    const geometry = await buildPartGeometry(slotted, undefined, tokens, [trim], 0, signal);
    if (!geometry) throw new Error('连接件切平结果为空');
    geometry.translate(...location);
    for (const tool of cutters) tool.geometry.translate(...location);
    return { geometry, cutters };
  } catch (error) {
    for (const tool of cutters) tool.geometry.dispose();
    throw error;
  } finally {
    blank.dispose();
    slotted?.dispose();
  }
}

import type {
  DogConfig,
  DogGlbOptions,
  DogMarkRegionKey,
  DogMarkingGridKey,
  DogMarkingMap,
  DogPresetId,
} from './dog.d.ts';
import type { HexColor, VoxelModel } from './common.d.ts';

export interface PhotoImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type LandmarkPoint = readonly [x: number, y: number, confidence?: number];

export interface PhotoAnalysis {
  subject?: 'dog' | 'other' | 'multiple' | 'unknown' | string;
  points?: Record<string, LandmarkPoint | null | undefined>;
  labels?: Record<string, number>;
  traits?: Record<string, unknown>;
}

export interface FaceFrame {
  pt(id: string, confidence?: number): [number, number] | null;
  at(x: number, y: number, origin?: [number, number]): [number, number];
  d: number;
  down(point: [number, number]): number;
  across(point: [number, number]): number;
  nose: [number, number];
  c: [number, number];
}

export interface FitDogResult {
  dog: DogConfig;
  guessed: string[];
  origin: 'traits' | 'coat' | 'vision' | 'fallback' | 'landmarks';
  sampledCoat: boolean;
  hasFace: boolean;
  hasSemantics: boolean;
  thinBlaze: boolean;
}

export type KeepDetailGroup = 'eyes' | 'brows' | 'snout' | 'patches' | 'feet' | 'painted';

export const regions: Readonly<Record<DogMarkRegionKey, string>>;
export const shapeKeys: readonly string[];
export const swatches: Readonly<Record<string, string>>;

export function faceFrame(
  dimensions: Pick<PhotoImageData, 'width' | 'height'>,
  points?: Record<string, LandmarkPoint | null | undefined>,
): FaceFrame | null;

export function fitDog(
  photo: PhotoImageData,
  analysis: PhotoAnalysis,
  lockTo?: DogConfig | null,
): FitDogResult;

export function applyCoat(target: DogConfig, source: DogConfig): DogConfig;
export function swapTemplate(source: DogConfig, preset: DogPresetId): DogConfig;
export function keepDetails(
  next: DogConfig,
  before: DogConfig | null | undefined,
  groups: readonly KeepDetailGroup[],
): DogConfig;
export function readDogConfig(data: unknown): DogConfig;
export function buildPhotoDog(dog: DogConfig): VoxelModel;
export function exportGlb(dog: DogConfig, options?: DogGlbOptions): Promise<ArrayBuffer>;
export function pigment(dog: DogConfig, swatchKey: string): HexColor | undefined;
export function gridSize(dog: Pick<DogConfig, 'muzzle'>, key: DogMarkingGridKey): [number, number];
export function nativeMap(map: DogMarkingMap, dog: Pick<DogConfig, 'muzzle'>): DogMarkingMap;
export function protectedCell(dog: Pick<DogConfig, 'muzzle'>, key: DogMarkingGridKey, x: number, y: number): boolean;

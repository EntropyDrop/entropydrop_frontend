import type {
  AnimationOptionTuple,
  HexColor,
  OptionGroup,
  PetPlayer,
  VoxelAnimationClip,
  VoxelModel,
  WorkshopCallbacks,
  WorkshopHandle,
} from './common.d.ts';

export type DogPresetId =
  | 'corgi'
  | 'bulldog'
  | 'dalmatian'
  | 'shepherd'
  | 'shiba'
  | 'husky'
  | 'pug'
  | 'retriever'
  | 'poodle'
  | 'sighthound'
  | 'dachshund'
  | 'bloodhound'
  | 'labrador'
  | 'borderCollie'
  | 'beagle'
  | 'samoyed'
  | 'pomeranian'
  | 'frenchie'
  | 'chihuahua'
  | 'bichon'
  | 'schnauzer'
  | 'rottweiler'
  | 'aussie'
  | 'jackRussell';

export type DogEarStyle =
  | 'upright'
  | 'small-upright'
  | 'folded'
  | 'floppy'
  | 'long-floppy'
  | 'semi'
  | 'bat';

export type DogBodyStyle =
  | 'compact'
  | 'long'
  | 'balanced'
  | 'stocky'
  | 'slim'
  | 'low-slung'
  | 'toy';

export type DogTailStyle =
  | 'stub'
  | 'curl'
  | 'button-curl'
  | 'bushy'
  | 'long'
  | 'pom'
  | 'otter'
  | 'plume'
  | 'whip';

export type DogHeadStyle = 'narrow' | 'standard' | 'wide';
export const OPTIONAL_SHAPES: {
  readonly faceStyle: readonly ['hound', 'bulldog', 'chihuahua'];
  readonly earStyle: readonly ['butterfly', 'drop', 'pointed', 'button'];
  readonly headHeight: readonly ['tall'];
  readonly bodyLength: readonly ['long'];
};
export type DogMuzzleStyle = 'flat' | 'short' | 'regular' | 'long';
export type DogFurStyle = 'smooth' | 'feathered' | 'plush' | 'curly' | 'wire';

export type DogPattern =
  | 'bicolor'
  | 'shiba'
  | 'husky'
  | 'mask'
  | 'saddle'
  | 'spots'
  | 'solid'
  | 'points'
  | 'tricolor'
  | 'merle'
  | 'brindle'
  | 'patches';

export type DogEyeMode = 'same' | 'split';
export type DogAccessory = 'none' | 'collar' | 'bandana';

export type DogMarkRegionKey =
  | 'brows'
  | 'blaze'
  | 'cheeks'
  | 'muzzleFur'
  | 'chest'
  | 'ankles'
  | 'paws'
  | 'earFur'
  | 'patchL'
  | 'patchR'
  | 'back'
  | 'earL'
  | 'earR'
  | 'innerEar'
  | 'chin'
  | 'bridge'
  | 'flecks'
  | 'lightFur'
  | 'darkFur'
  | 'tag'
  | 'paint1'
  | 'paint2'
  | 'paint3'
  | 'paint4';

export type DogMarks = Partial<Record<DogMarkRegionKey, HexColor>>;

export type DogMarkingGridKey = 'face' | 'bib' | 'shoeR' | 'shoeL' | 'snout' | 'lips';
export type DogMarkingMap = Partial<Record<DogMarkingGridKey, string[]>>;

export interface DogConfig {
  preset: DogPresetId;
  faceStyle?: typeof OPTIONAL_SHAPES.faceStyle[number];
  earStyle?: typeof OPTIONAL_SHAPES.earStyle[number];
  headHeight?: typeof OPTIONAL_SHAPES.headHeight[number];
  bodyLength?: typeof OPTIONAL_SHAPES.bodyLength[number];
  ears: DogEarStyle;
  body: DogBodyStyle;
  tail: DogTailStyle;
  head: DogHeadStyle;
  muzzle: DogMuzzleStyle;
  fur: DogFurStyle;
  coat: HexColor;
  accent: HexColor;
  pattern: DogPattern;
  trim: HexColor;
  eyes: HexColor;
  eyeMode: DogEyeMode;
  leftEye: HexColor;
  nose: HexColor;
  accessory: DogAccessory;
  accessoryColor: HexColor;
  legScale: number;
  bodyScale: number;
  marks?: DogMarks;
  markingMap?: DogMarkingMap;
}

export interface DogPresetMeta extends Omit<DogConfig, 'preset' | 'marks' | 'markingMap'> {
  readonly name: string;
  readonly tint: HexColor;
  readonly heightCm: number;
}

export interface DogBreedHabits {
  heatBuild: number;
  heatCool: number;
  mouthPantAt: number;
  tongueOutAt: number;
  maxTongue: number;
  previewTongue: number;
  lickInterval: readonly [number, number];
}

export type DogShapeOptionKey = 'ears' | 'body' | 'tail' | 'head' | 'muzzle';
export type DogCoatOptionKey =
  | 'fur'
  | 'coat'
  | 'accent'
  | 'pattern'
  | 'trim'
  | 'eyes'
  | 'eyeMode'
  | 'leftEye'
  | 'nose'
  | 'accessory'
  | 'accessoryColor';

export const PRESETS: Readonly<Record<DogPresetId, DogPresetMeta>>;
export const SHAPE_OPTIONS: readonly OptionGroup<DogShapeOptionKey>[];
export const COAT_OPTIONS: readonly OptionGroup<DogCoatOptionKey>[];
export const BREED_HABITS: Readonly<Record<string, DogBreedHabits>>;
export const MARK_REGIONS: Readonly<Record<DogMarkRegionKey, string>>;
export const MARK_SWATCHES: Readonly<Record<string, string>>;
export const ANIMATION_OPTIONS: readonly AnimationOptionTuple[];
export const CM_PER_UNIT: number;

export function presetDog(id: DogPresetId): DogConfig;
export function randomDog(): DogConfig;
export function selectOption<K extends keyof DogConfig>(dog: DogConfig, key: K, value: DogConfig[K]): DogConfig;
export function usesTrim(pattern: DogPattern | string): boolean;
export function normalizeDog(raw: unknown): DogConfig | null;
export function readDogJSON(json: string): DogConfig | null;
export function getBreedHabits(dog: Partial<DogConfig> | null | undefined): DogBreedHabits;

export function gridSize(dog: Pick<DogConfig, 'muzzle'>, key: DogMarkingGridKey): [number, number];
export function nativeMap(map: DogMarkingMap, dog: Pick<DogConfig, 'muzzle'>): DogMarkingMap;
export function protectedCell(dog: Pick<DogConfig, 'muzzle'>, key: DogMarkingGridKey, x: number, y: number): boolean;
export function pigment(dog: DogConfig, swatchKey: string): HexColor | undefined;

export function getBreedUnitScale(dog: Partial<DogConfig> | null | undefined): number;
export function shoulderHeightCm(dog: Pick<DogConfig, 'preset' | 'body' | 'legScale' | 'bodyScale'>): number;
export function buildDog(dog: DogConfig, options?: { paintOn?: VoxelModel }): VoxelModel;
export function disposeDog(model: VoxelModel): void;

export interface DogGlbOptions {
  studioUnits?: boolean;
}

export function encodeDogGLB(model: VoxelModel, options?: DogGlbOptions): Promise<ArrayBuffer>;
export function exportDogGLB(dog: DogConfig, options?: DogGlbOptions): Promise<ArrayBuffer>;
export function buildDogAnimations(model: VoxelModel, only?: string | null): Record<string, VoxelAnimationClip>;
export function createPlayer(model: VoxelModel, initial: string, previous?: Record<string, unknown>): PetPlayer;
export function createViewport(canvas: HTMLCanvasElement, callbacks: WorkshopCallbacks): WorkshopHandle<DogConfig> | null;
export function icon(name: string): string;

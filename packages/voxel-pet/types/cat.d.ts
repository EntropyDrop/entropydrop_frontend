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

export type CatPresetId =
  | 'orange-tabby'
  | 'calico'
  | 'tuxedo'
  | 'siamese'
  | 'ragdoll'
  | 'british'
  | 'scottish'
  | 'american'
  | 'bengal'
  | 'maine'
  | 'munchkin'
  | 'white-odd';

export type CatEarStyle = 'pointed' | 'big-pointed' | 'tufted' | 'folded' | 'curled';
export type CatHeadWidth = 'narrow' | 'standard' | 'wide';
export type CatFace = 'classic' | 'ragdoll';
export type CatCheeks = 'auto' | 'slim' | 'round' | 'full';
export type CatBodyStyle = 'sleek' | 'oriental' | 'fluffy' | 'chubby' | 'munchkin';
export type CatTailStyle = 'high' | 'fluffy' | 'curved' | 'bob' | 'curled-up';
export type CatMuzzleStyle = 'flat' | 'regular' | 'wedge';
export type CatPattern = 'tabby' | 'calico' | 'tuxedo' | 'point' | 'ragdoll' | 'spotted' | 'tortie' | 'solid';
export type CatEyeColor = HexColor | 'odd';
export type CatAccessory = 'none' | 'bell' | 'bowtie' | 'bandana';

export interface CatConfig {
  preset: CatPresetId;
  face: CatFace;
  head: CatHeadWidth;
  cheeks: CatCheeks;
  ears: CatEarStyle;
  body: CatBodyStyle;
  tail: CatTailStyle;
  muzzle: CatMuzzleStyle;
  coat: HexColor;
  accent: HexColor;
  bellyColor?: HexColor;
  pawColor?: HexColor;
  backColor?: HexColor;
  muzzleColor?: HexColor;
  cheekColor?: HexColor;
  calicoFace?: typeof OPTIONAL_PATTERNS.calicoFace[number];
  pattern: CatPattern;
  eyes: CatEyeColor;
  nose: HexColor | 'auto';
  accessory: CatAccessory;
  accessoryColor: HexColor;
  legScale: number;
  bodyScale: number;
}

export interface CatPresetMeta extends Omit<CatConfig, 'preset' | 'bodyScale' | 'face' | 'head' | 'cheeks' | 'nose'> {
  readonly name: string;
  readonly face?: CatFace;
  readonly bodyScale?: number;
}

export type CatShapeOptionKey = 'face' | 'head' | 'cheeks' | 'muzzle' | 'ears' | 'body' | 'tail';
export type CatCoatOptionKey = 'coat' | 'accent' | 'pattern' | 'eyes' | 'nose' | 'accessory' | 'accessoryColor';

export const PRESETS: Readonly<Record<CatPresetId, CatPresetMeta>>;
export const SHAPE_OPTIONS: readonly OptionGroup<CatShapeOptionKey>[];
export const COAT_OPTIONS: readonly OptionGroup<CatCoatOptionKey>[];
export const OPTIONAL_COLORS: readonly ['bellyColor', 'pawColor', 'backColor', 'muzzleColor', 'cheekColor'];
export const OPTIONAL_PATTERNS: { readonly calicoFace: readonly ['flipped'] };
export const ANIMATION_OPTIONS: readonly AnimationOptionTuple[];

export function presetCat(id: CatPresetId): CatConfig;
export function randomCat(): CatConfig;
export function distinctColors(a: string, b: string): boolean;
export function normalizeCat(raw: unknown): CatConfig | null;
export function readCatJSON(json: string): CatConfig | null;

export function buildCat(cat: CatConfig, options?: { paintOn?: VoxelModel }): VoxelModel;
export function disposeCat(model: VoxelModel): void;
export function buildCatAnimations(model: VoxelModel, only?: string | null): Record<string, VoxelAnimationClip>;
export function encodeCatGLB(catOrModel: CatConfig | VoxelModel): Promise<ArrayBuffer>;
export function createPlayer(model: VoxelModel, initial: string, previous?: Record<string, unknown>): PetPlayer;
export function createViewport(canvas: HTMLCanvasElement, callbacks: WorkshopCallbacks): WorkshopHandle<CatConfig> | null;
export function icon(name: string): string;

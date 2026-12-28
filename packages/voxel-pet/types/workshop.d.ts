import type {
  ExpressionContext,
  ExpressionId,
  ExpressionOptionTuple,
  FrozenPose,
  PetPlayer,
  StageTheme,
  VoxelModel,
  WorkshopCallbacks,
  WorkshopHandle,
} from './common.d.ts';

export type {
  ExpressionContext,
  ExpressionId,
  ExpressionOptionTuple,
  FrozenPose,
  PetPlayer,
  StageTheme,
  VoxelModel,
  WorkshopCallbacks,
  WorkshopHandle,
};

export interface WorkshopAdapter<TPet = Record<string, unknown>> {
  build(pet: TPet, options?: { paintOn?: VoxelModel }): VoxelModel;
  dispose(model: VoxelModel): void;
  createPlayer(model: VoxelModel, initial: string, previous?: Record<string, unknown>): PetPlayer;
}

export interface StageStyle {
  gridColor: { r: number; g: number; b: number; getHex(): number; clone(): unknown };
  gridAlpha: number;
  shadowColor: number;
  shadowOpacity: number;
  contactOpacity: number;
  pawOpacity: number;
}

export interface ExpressionOverlayHandle {
  readonly group: VoxelModel;
  setMode(mode: ExpressionId): void;
  syncPalette(model?: VoxelModel, options?: Record<string, unknown>): void;
  setBackdrop(theme: StageTheme): void;
  setReducedMotion(value: boolean): void;
  update(dt: number, animation?: string, event?: ExpressionContext, camera?: unknown): void;
  isAnimated(): boolean;
  nextFrameIn(): number;
  getActiveExpression(): ExpressionId;
  dispose(): void;
}

export const EXPRESSION_OPTIONS: readonly ExpressionOptionTuple[];
export const STAGE_STYLES: Readonly<Record<StageTheme, StageStyle>>;

/** Transparent Head +Z eye and cheek decals at two pixels per voxel. */
export function getFrozenFace(model: VoxelModel, snapshot: FrozenPose): HTMLCanvasElement | null;

export function applyFrozenPose(model: VoxelModel, snapshot: FrozenPose): boolean;

export function createWorkshop<TPet = Record<string, unknown>>(
  canvas: HTMLCanvasElement,
  callbacks: WorkshopCallbacks,
  adapter: WorkshopAdapter<TPet>,
): WorkshopHandle<TPet> | null;

export function resolveAutoExpression(
  petKind: 'dog' | 'cat',
  animName: string,
  context?: ExpressionContext,
): ExpressionId;

export function createExpressionOverlay(
  model: VoxelModel,
  options?: { petKind?: 'dog' | 'cat'; options?: Record<string, unknown> },
): ExpressionOverlayHandle;

export function requestDownload(file: ArrayBuffer | Uint8Array | BlobPart, filename: string): string;
export function icon(name: string): string;
export function catIcon(name: string): string;
export function expressionIcon(name: string): string;

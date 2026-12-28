export type HexColor = `#${string}`;

export type OptionTuple = readonly [value: string, label: string, icon?: string];

export interface OptionGroup<TKey extends string = string> {
  readonly key: TKey;
  readonly label: string;
  readonly items: readonly OptionTuple[];
}

export type AnimationOptionTuple = readonly [id: string, label: string, icon: string];

export type ExpressionId =
  | 'auto'
  | 'normal'
  | 'happy'
  | 'grin'
  | 'sparkle'
  | 'love'
  | 'wink'
  | 'teary'
  | 'angry'
  | 'dizzy'
  | 'shy'
  | 'surprised'
  | 'sleepy'
  | 'smug';

export type ExpressionOptionTuple = readonly [id: ExpressionId, label: string, icon: string];

export type StageTheme = 'teal' | 'light' | 'dark';

export interface VoxelModel {
  readonly isObject3D?: boolean;
  name: string;
  userData: Record<string, unknown>;
  scale: {
    x: number;
    y: number;
    z: number;
    setScalar(scalar: number): unknown;
    clone(): unknown;
    copy(source: unknown): unknown;
    multiplyScalar(scalar: number): unknown;
  };
  position: { x: number; y: number; z: number };
  updateMatrixWorld(force?: boolean): void;
  getObjectByName(name: string): unknown;
  traverse(callback: (node: unknown) => void): void;
}

export interface VoxelAnimationClip {
  name: string;
  duration: number;
  tracks: unknown[];
}

export interface PlayerPointerContext {
  model: VoxelModel;
  camera: unknown;
  ndcX: number;
  ndcY: number;
  inside: boolean;
  enabled: boolean;
  managed?: boolean;
  touching?: boolean;
}

export interface ExpressionContext {
  activeAction?: string | null;
  nuzzle?: boolean;
  rub?: number;
  sniff?: boolean;
}

export interface PetPlayer {
  play(name: string, options?: { shakeSide?: number }): void;
  readonly reactionDuration?: number;
  update(dt: number, pointer?: PlayerPointerContext): void;
  snapshot(): Record<string, unknown>;
  drag?(dx: number, dy: number): void;
  expressionContext?(): ExpressionContext;
  dispose?(): void;
}

export interface WorkshopCallbacks {
  onZoom(percent: number): void;
  onCamera(azimuth: number, elevation: number): void;
  onError(message: string): void;
  onNeckView?(enabled: boolean): void;
  onFaceView?(enabled: boolean): void;
  onPlayback?(motion: string, expression: ExpressionId, ready: boolean): void;
  onGesture?(gesture: 'tap' | 'stroke', clientX: number, clientY: number): void;
  interactive?: boolean;
  wheelZoom?: boolean;
  initialAnimation?: string;
}

export interface FrozenPose {
  readonly version: 1;
  readonly motion: string;
  /** Seconds in the displayed action. A still pose has a duration of zero. */
  readonly time: number;
  readonly duration: number;
  readonly camera: { azimuth: number; elevation: number; zoom: number };
  readonly rig: string;
  readonly joints: readonly number[];
  readonly face: Record<string, unknown>;
  readonly timeline: Record<string, unknown>;
}

export interface WorkshopHandle<TPet = Record<string, unknown>> {
  prepareRandomize(pet: TPet): void;
  update(pet: TPet): void;
  thumbnails(pets: readonly TPet[]): string[];
  reset(): void;
  setBackdrop(theme: StageTheme): void;
  setAnimation(name: string, options?: {
    rest?: 'sit' | 'idle';
    greeting?: { zone: 'paw' | 'nose'; expression?: ExpressionId };
  }): void;
  getCustomView(): { azimuth: number; elevation: number; zoom: number } | null;
  setCamera(azimuth: number, elevation: number, zoom?: number): void;
  setPaused(paused: boolean): void;
  /** Repeated calls return the current selection and camera without advancing playback. */
  freezePose(): FrozenPose | null;
  seekPose(time: number): void;
  resumePose(): void;
  /** Read synchronously while frozen. The viewport owns and disposes the model. */
  readPose(): import('three').Group | null;
  restorePose(snapshot: FrozenPose): boolean;
  setExpression(id: ExpressionId): void;
  toggleGrid(visible: boolean): void;
  toggleScale(enabled: boolean): void;
  toggleFace(): void;
  toggleNeck(): void;
  zoomBy(step: number): void;
  dispose(): void;
}

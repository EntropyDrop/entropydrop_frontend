import type { AssemblySettings } from '../../../shared/assemblySettings.js';
import type { ProcessedSkin } from './skinHelper.js';
export const STICKER_FONT_FAMILY: string;
export interface StickerPage {
    pageCanvas: HTMLCanvasElement;
    cutterCanvas: HTMLCanvasElement | null;
    cutterLayers: HTMLCanvasElement[];
    cutterTraceOptions: { vectorPaths: { points: [number, number][]; closed: boolean }[] };
    vectorCutterPaths?: { points: [number, number][]; closed: boolean }[] | null;
    cutterViewBox?: [number, number];
    infoArea: { x: number; y: number; width: number; height: number };
    bleedMm?: number;
    cutSizeCompensationMm?: number;
    faceCount: number;
}
export interface MergedSheetFacePiece {
    kind: 'whole' | 'upper' | 'lower';
    x: number;
    y: number;
    width: number;
    height: number;
    centerX: number;
    centerY: number;
}
export interface MergedSheetFaceSlot {
    partIndex: number;
    faceIndex: number;
    label: string;
    labelX: number;
    labelY: number;
    labelSize: number;
    x: number;
    y: number;
    width: number;
    height: number;
    centerX: number;
    centerY: number;
    split: boolean;
    pieces: MergedSheetFacePiece[];
}
export interface MergedSheetGroupBox {
    partIndex: number;
    title: string;
    x: number;
    y: number;
    width: number;
    height: number;
    titleX: number;
    titleY: number;
    titleSize: number;
    titleAlign: 'left' | 'center';
    faces: MergedSheetFaceSlot[];
}
export interface MergedSheetLayout {
    pageWidth: number;
    pageHeight: number;
    pixelsPerModelUnit: number;
    compact: boolean;
    groups: MergedSheetGroupBox[];
    faces: MergedSheetFaceSlot[];
    faceMap: Map<string, MergedSheetFaceSlot>;
    groupsBottom: number;
    infoArea: { x: number; y: number; width: number; height: number };
}
export function computeMergedSheetLayout(options?: {
    isSlim?: boolean;
    cuteMode?: boolean;
    modelScale?: number;
    bleedMm?: number;
    cutSizeCompensationMm?: number;
    assemblySettings?: AssemblySettings;
}): MergedSheetLayout;
export function composeMergedPages(
    skin: ProcessedSkin,
    options: {
        alphaThreshold: number;
        cuteMode: boolean;
        modelScale?: number;
        bleedMm?: number;
        cutSizeCompensationMm?: number;
        preview?: boolean;
        assemblySettings: AssemblySettings;
        signal?: AbortSignal;
    },
    onProgress?: (percent: number, message: string) => void,
): Promise<StickerPage[]>;

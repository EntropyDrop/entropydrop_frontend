import { getModelProfile, type ModelType } from '../../../lib/minefigure/shared/characterProportions.js'

export type PrintModelType = ModelType

export interface FigureModel {
    id: Exclude<PrintModelType, 'cute7'>
    name: string
    orderModelType: string | null
}

const modelLabels = {
    cute7: { name: 'CUTE-7cm', heightCm: 7 },
    cute10: { name: 'CUTE-10cm', heightCm: 10 },
    standard: { name: 'STD-10cm', heightCm: 10 },
    std13cm: { name: 'STD-13cm', heightCm: 13 },
} satisfies Record<PrintModelType, { name: string; heightCm: number }>

export const FIGURE_MODELS: readonly FigureModel[] = [
    { id: 'cute10', name: modelLabels.cute10.name, orderModelType: 'Cute DIY Kit' },
    { id: 'standard', name: modelLabels.standard.name, orderModelType: null },
    { id: 'std13cm', name: modelLabels.std13cm.name, orderModelType: null },
] as const

export const DEFAULT_PRINT_MODEL: PrintModelType = 'cute10'
export type MCModalPreviewMode = 'voxel' | 'plane' | 'cute'

export function getPrintModelForPreviewMode(mode: MCModalPreviewMode): FigureModel['id'] {
    return mode === 'cute' ? 'cute10' : 'standard'
}

export function getFigureModelFromSearch(search: string): FigureModel {
    const value = new URLSearchParams(search).get('model')?.toLowerCase()
    return FIGURE_MODELS.find(item => item.id === value || item.name.toLowerCase() === value) ?? FIGURE_MODELS[0]
}

export function getPrintModelProfile(modelType: PrintModelType = DEFAULT_PRINT_MODEL) {
    return { ...getModelProfile(modelType), ...modelLabels[modelType] }
}

export function getOrderPrintModel(modelName?: string | null): PrintModelType {
    // Existing order snapshots keep their original manufacturing configuration.
    if (modelName && /\b(?:std|standard)[-\s_]*13\s*cm\b/i.test(modelName)) return 'std13cm'
    if (modelName && /\bSTD\b|standard/i.test(modelName)) return 'standard'
    return modelName?.includes('10cm') ? 'cute10' : 'cute7'
}

export function getFigureModelName(orderModelType: string) {
    return FIGURE_MODELS.find(model => model.orderModelType && model.orderModelType === orderModelType)?.name ?? orderModelType
}

import { getModelProfile, type ModelType } from '../../../lib/minefigure/shared/characterProportions.js'

export interface FigureModel {
    id: 'cute10' | 'standard'
    name: string
    orderModelType: string | null
}

export const FIGURE_MODELS: readonly FigureModel[] = [
    { id: 'cute10', name: 'CUTE-10cm', orderModelType: 'Cute DIY Kit' },
    { id: 'standard', name: 'STD-10cm', orderModelType: null },
] as const

export type PrintModelType = Extract<ModelType, 'standard' | 'cute7' | 'cute10'>
export const DEFAULT_PRINT_MODEL: PrintModelType = 'cute10'
export type MCModalPreviewMode = 'voxel' | 'plane' | 'cute'

export function getPrintModelForPreviewMode(mode: MCModalPreviewMode): FigureModel['id'] {
    return mode === 'cute' ? 'cute10' : 'standard'
}

export function getFigureModelFromSearch(search: string): FigureModel {
    const value = new URLSearchParams(search).get('model')
    return FIGURE_MODELS.find(item => item.id === value) ?? FIGURE_MODELS[0]
}

export function getPrintModelProfile(modelType: PrintModelType = DEFAULT_PRINT_MODEL) {
    const name = modelType === 'standard' ? 'STD-10cm' : modelType === 'cute7' ? 'CUTE-7cm' : 'CUTE-10cm'
    const heightCm = modelType === 'cute7' ? 7 : 10
    return { ...getModelProfile(modelType), name, heightCm }
}

export function getOrderPrintModel(modelName?: string | null): PrintModelType {
    // Existing order snapshots keep their original manufacturing configuration.
    if (modelName && /\bSTD\b|standard/i.test(modelName)) return 'standard'
    return modelName?.includes('10cm') ? 'cute10' : 'cute7'
}

export function getFigureModelName(orderModelType: string) {
    return FIGURE_MODELS.find(model => model.orderModelType && model.orderModelType === orderModelType)?.name ?? orderModelType
}

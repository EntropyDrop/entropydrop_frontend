import { track, trackOnce } from '../../utils/analytics'
import type { PetSpecies } from '../../utils/petRoute'

export function trackPetExport(species: PetSpecies, format: 'paper' | 'png' | 'obj' | 'codex_zip' | 'codex_install') {
    track('pet_export', { species, format })
    track('pet_use', { species, action: 'export', format })
}

export function petProGate(reason: 'private' | 'priority' | 'commercial') {
    trackOnce('pro_gate_view', 'pet-' + reason, { product: 'pet', reason })
}

export function petWait(start: number | undefined): Record<string, string> {
    if (start === undefined) return {}
    const ms = Date.now() - start
    return { wait: ms < 15_000 ? 'lt15' : ms < 30_000 ? '15to30' : ms < 60_000 ? '30to60'
        : ms < 120_000 ? '60to120' : 'gte120' }
}

export function photoFailure(detail: unknown, status?: number) {
    switch (detail) {
        case 'pet_private_pro_required': return 'pro_required'
        case 'insufficient_credits': return 'insufficient_credits'
        case 'worker_unavailable': return 'unavailable'
        case 'pet_limit': return 'limit'
        case 'not_a_single_pet':
        case 'multiple_pets':
        case 'no_clear_cat_or_dog':
        case 'invalid_image': return 'invalid_image'
        default: return status === 429 ? 'busy' : status ? 'request' : 'generation'
    }
}

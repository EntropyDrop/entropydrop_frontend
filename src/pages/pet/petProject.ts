import { normalizeDog, PRESETS as DOG_PRESETS, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { normalizeCat, OPTIONAL_COLORS, OPTIONAL_PATTERNS, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { readDogConfig } from '@entropydrop/voxel-pet/photo'

export type PetProject = { species: 'dog', pet: DogConfig } | { species: 'cat', pet: CatConfig }
export type ApplyPhoto = (project: PetProject, jobId: string, licenseCode: string, isPublic?: boolean | null, mode?: 'photo' | 'text') => void
export const MAX_PROJECT_BYTES = 64 * 1024
const CAT_OVERRIDES = [...OPTIONAL_COLORS, ...Object.keys(OPTIONAL_PATTERNS)]

// Storage recovery tolerates bad fields. Opening a file must be all-or-nothing.
export function parsePetProject(text: string): PetProject | null {
    try {
        const raw = JSON.parse(text.replace(/^\uFEFF/, ''))
        if (typeof raw?.preset !== 'string') return null
        if (Object.hasOwn(DOG_PRESETS, raw.preset)) {
            // The photo lab validates optional marks and maps legacy 12×10 grids to native pixels.
            const dog = normalizeDog(readDogConfig(raw))
            return dog && { species: 'dog', pet: dog }
        }
        const cat = normalizeCat(raw)
        if (!cat) return null
        if (CAT_OVERRIDES.some(key => Object.hasOwn(raw, key) && !Object.hasOwn(cat, key))) return null
        for (const [key, value] of Object.entries(cat)) {
            if (!Object.hasOwn(raw, key)) continue
            const original = raw[key]
            const normalized = typeof original === 'string' && original.startsWith('#')
                ? original.toLowerCase()
                : original
            if (normalized !== value) return null
        }
        return { species: 'cat', pet: cat }
    } catch {
        return null
    }
}

import { normalizeDog, PRESETS as DOG_PRESETS, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { normalizeCat, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { readDogConfig } from '@entropydrop/voxel-pet/photo'

export type PetProject = { species: 'dog', pet: DogConfig } | { species: 'cat', pet: CatConfig }
export const MAX_PROJECT_BYTES = 64 * 1024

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

export function downloadPetProject(species: PetProject['species'], pet: DogConfig | CatConfig) {
    // Keep the raw config format accepted by both standalone editors and photo_lab.
    const blob = new Blob([JSON.stringify(pet, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    try {
        link.href = url
        link.download = `${species === 'dog' ? 'voxelpup' : 'voxelcat'}-${pet.preset}.json`
        document.body.append(link)
        link.click()
    } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    }
}

import { presetDog, readDogJSON, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { presetCat, readCatJSON, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { readLocal, savePreference } from '../../utils/browserStorage'
import type { PetSpecies } from '../../utils/petRoute'
import { photoJob, withPhotoJob } from './petHistory'

export const PET_STORAGE_KEYS: Readonly<Record<PetSpecies, string>> = {
    dog: 'voxelPet.dog.v1',
    cat: 'voxelPet.cat.v1',
}
type WritePet = (key: string, value: string) => boolean | void

export function loadPetFromStorage<T extends { preset: string }>(
    key: string,
    parseJson: (json: string) => T | null,
    fallback: () => T,
    read: (storageKey: string) => string | null = readLocal,
): T {
    try {
        const raw = read(key)
        const pet = raw ? parseJson(raw) : null
        // A single-item array can pass a property lookup through string coercion.
        if (raw && pet && typeof pet.preset === 'string') {
            const job = JSON.parse(raw)?._photoJob
            return typeof job?.id === 'string' && job.id ? withPhotoJob(pet, job.id, job.code, job.isPublic) : pet
        }
    } catch {
        // Storage or a previous save format may be unavailable.
    }
    return fallback()
}

export function savePetToStorage<T>(
    key: string,
    value: T,
    save: WritePet = savePreference,
): boolean {
    try {
        // Store the job and this exact draft atomically, retaining the v1 config format.
        const job = value && typeof value === 'object' ? photoJob(value) : undefined
        return save(key, JSON.stringify(job ? { ...value, _photoJob: job } : value)) !== false
    } catch {
        return false
    }
}

export function loadSavedDog(read: (key: string) => string | null = readLocal): DogConfig {
    return loadPetFromStorage(PET_STORAGE_KEYS.dog, readDogJSON, () => presetDog('corgi'),
        key => read(key) ?? read('voxelpup.dog.v2'))
}

export function saveSavedDog(
    dog: DogConfig,
    save: WritePet = savePreference,
): boolean {
    return savePetToStorage(PET_STORAGE_KEYS.dog, dog, save)
}

export function loadSavedCat(read: (key: string) => string | null = readLocal): CatConfig {
    return loadPetFromStorage(PET_STORAGE_KEYS.cat, readCatJSON, () => presetCat('orange-tabby'),
        key => read(key) ?? read('voxelcat.cat.v1'))
}

export function saveSavedCat(
    cat: CatConfig,
    save: WritePet = savePreference,
): boolean {
    return savePetToStorage(PET_STORAGE_KEYS.cat, cat, save)
}

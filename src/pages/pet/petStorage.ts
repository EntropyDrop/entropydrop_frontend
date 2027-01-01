import { presetDog, readDogJSON, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { presetCat, readCatJSON, type CatConfig } from '@entropydrop/voxel-pet/cat'
import { readLocal, savePreference } from '../../utils/browserStorage'
import type { PetSpecies } from '../../utils/petRoute'
import { photoJob, samePetConfig, withPhotoJob } from './petHistory'
import { parsePetProject } from './petProject'

export const PET_STORAGE_KEYS: Readonly<Record<PetSpecies, string>> = {
    dog: 'voxelPet.dog.v1',
    cat: 'voxelPet.cat.v1',
}
const STANDALONE_KEYS: Readonly<Record<PetSpecies, string>> = {
    dog: 'voxelpup.dog.v2',
    cat: 'voxelcat.cat.v1',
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
            return typeof job?.id === 'string' && job.id ? withPhotoJob(pet, job.id, job.code, job.isPublic, job.mode) : pet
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

// Run after mount, never during rendering. Read the local draft itself, not a
// potentially stale editor snapshot or a project opened from the cloud.
export function migrateSavedPet(
    species: PetSpecies,
    read: (key: string) => string | null = key => localStorage.getItem(key),
    save: WritePet = savePreference,
): boolean {
    try {
        const key = PET_STORAGE_KEYS[species]
        const current = read(key)
        const source = current === null ? STANDALONE_KEYS[species] : key
        const text = current ?? read(source)
        if (!text) return false

        // Recovery may discard individual invalid fields. Migration must not.
        const project = parsePetProject(text)
        if (project?.species !== species) return false
        const raw = JSON.parse(text)
        for (const field of Object.keys(raw)) {
            if (field === '_photoJob' || Object.hasOwn(project.pet, field)) continue
            if (species === 'dog' && field === 'marks' && !Object.keys(raw.marks).length) continue
            return false
        }
        const job = raw._photoJob
        if (job !== undefined) {
            if (typeof job?.id !== 'string' || !job.id) return false
            const checked = photoJob(withPhotoJob(project.pet, job.id, job.code, job.isPublic, job.mode))
            if (!samePetConfig(job, checked)) return false
        }
        const next = job ? { ...project.pet, _photoJob: job } : project.pet
        if (current !== null && samePetConfig(raw, next)) return false
        // Downsampling an early hand-painted face is irreversible. Standalone
        // imports keep their source key. Keep an original for in-place imports too.
        if (source === key && species === 'dog' && raw.markingMap?.face?.length === 10) {
            const backupKey = key + '.original-grid'
            if (read(backupKey) === null && read(key) === text && save(backupKey, text) === false) return false
            if (read(backupKey) !== text) return false
        }
        // Recheck both slots before writing in case another tab saved a newer draft.
        if (read(source) !== text || (source !== key && read(key) !== null)) return false
        return savePetToStorage(key, next, save)
    } catch {
        return false
    }
}

export function loadSavedDog(read: (key: string) => string | null = readLocal): DogConfig {
    return loadPetFromStorage(PET_STORAGE_KEYS.dog, readDogJSON, () => presetDog('corgi'),
        key => read(key) ?? read(STANDALONE_KEYS.dog))
}

export function saveSavedDog(
    dog: DogConfig,
    save: WritePet = savePreference,
): boolean {
    return savePetToStorage(PET_STORAGE_KEYS.dog, dog, save)
}

export function loadSavedCat(read: (key: string) => string | null = readLocal): CatConfig {
    return loadPetFromStorage(PET_STORAGE_KEYS.cat, readCatJSON, () => presetCat('orange-tabby'),
        key => read(key) ?? read(STANDALONE_KEYS.cat))
}

export function saveSavedCat(
    cat: CatConfig,
    save: WritePet = savePreference,
): boolean {
    return savePetToStorage(PET_STORAGE_KEYS.cat, cat, save)
}

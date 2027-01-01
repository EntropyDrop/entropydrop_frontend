import type { LangData } from '../../constants/lang'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, removeLocal } from '../../utils/browserStorage'

export const photoEndpoint = '/api/pets/photo-jobs'
export const textEndpoint = '/api/pets/text-jobs'
export type PetMode = 'photo' | 'text'
export const pendingPhotoKey = (session: string | null) => 'pet.photo.pending.' + session

export interface PhotoRecord {
    id: string
    mode?: PetMode
    species?: 'cat' | 'dog'
    license: { code: string }
    is_public?: boolean | null
    saved_pet_id?: string | null
    deleted?: boolean
    result?: { species: string, config: object } | null
}

// Text jobs always auto-save. Only older photo jobs support an unlinked preview.
export function removedGeneration(record: PhotoRecord) {
    return record.deleted === true || (record.mode === 'text' && !record.saved_pet_id)
}

interface Receipt extends PhotoRecord {
    status: 'pending' | 'processing' | 'completed' | 'failed'
    queue_position: number | null
    error: string | null
    credits_refunded: boolean
}

export function petPhotoError(current: LangData, code: string | null) {
    const t = current.pet.fromPhoto
    switch (code) {
        case 'pet_text_rejected': return current.pet.fromText.rejected
        case 'no_clear_cat_or_dog': return t.noClearPet
        case 'multiple_pets': return t.multiplePets
        case 'not_a_single_pet': return t.notPet
        case 'invalid_image': return t.invalidImage
        case 'pet_limit': return current.petLibrary.quota
        case 'pet_private_pro_required': return current.edit.privateProRequired
        default: return t.generationFailed
    }
}

// A second tab can start a newer job while the first one is still running.
export function clearPendingPhoto(key: string, requestId: string) {
    if (readLocal(key) === requestId) removeLocal(key)
}

export function watchPhotoReceipt(requestId: string, onReceipt: (job: Receipt) => void,
    onError?: (missing: boolean) => void) {
    const controller = new AbortController()
    let timer: number | undefined
    let missing = 0
    const poll = async () => {
        try {
            const response = await apiFetch(photoEndpoint + '/' + encodeURIComponent(requestId), {
                cache: 'no-store', auth: 'required', skipGlobalError: true, signal: controller.signal,
            })
            if (response.status === 404) {
                // A navigation or lost acknowledgement can race the initial submission.
                if (++missing < 4) timer = window.setTimeout(poll, 1500)
                else onError?.(true)
                return
            }
            if (!response.ok) throw Error()
            const job: Receipt = await apiResponseJson(response)
            if (controller.signal.aborted) return
            onReceipt(job)
            if (job.status === 'pending' || job.status === 'processing') {
                timer = window.setTimeout(poll, 1300)
            }
        } catch {
            if (!controller.signal.aborted) onError?.(false)
        }
    }
    void poll()
    return () => { controller.abort(); window.clearTimeout(timer) }
}

import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, removeLocal } from '../../utils/browserStorage'

export const photoEndpoint = '/api/pets/photo-jobs'
export const pendingPhotoKey = (session: string | null) => 'pet.photo.pending.' + session

export interface PhotoRecord {
    id: string
    license: { code: string }
    is_public?: boolean | null
    saved_pet_id?: string | null
    result?: { species: string, config: object }
}

interface Receipt extends PhotoRecord {
    status: 'pending' | 'processing' | 'completed' | 'failed'
    queue_position: number | null
    error?: string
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

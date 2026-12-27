import { useEffect, useRef, useState } from 'react'
import type { LangData } from '../../constants/lang'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, removeLocal, savePreference } from '../../utils/browserStorage'
import { parsePetProject, type PetProject } from '../pet/petProject'

const endpoint = '/api/pets/photo-jobs'

interface Receipt {
    id: string
    status: 'pending' | 'processing' | 'completed' | 'failed'
    queue_position: number | null
    license: { code: string }
    result?: { species: string, config: object }
    error?: string
}

// Keep camera metadata off the wire and fit the account API's 512 KiB request limit.
async function resize(file: File): Promise<Blob> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw Error()
    const bitmap = await createImageBitmap(file)
    try {
        const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(bitmap.width * scale)
        canvas.height = Math.round(bitmap.height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx || Math.min(canvas.width, canvas.height) < 64) throw Error()
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        for (const quality of [.92, .78, .62]) {
            const photo = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
            if (photo && photo.size < 500 * 1024) return photo
        }
        throw Error()
    } finally {
        bitmap.close()
    }
}

export function usePetPhoto({ current, session, open, apply }: {
    open: boolean
    current: LangData
    session: string | null
    apply: (project: PetProject, jobId: string, licenseCode: string) => void
}) {
    const t = current.pet.fromPhoto
    const localKey = 'pet.photo.pending.' + session
    const [requestId, setRequestId] = useState(() => session && readLocal(localKey))
    const [photo, setPhoto] = useState<Blob>()
    const [preview, setPreview] = useState('')
    const [error, setError] = useState('')
    const [phase, setPhase] = useState('')
    const [retry, setRetry] = useState(0)
    const active = useRef<AbortController | null>(null)
    const applyRef = useRef(apply)
    useEffect(() => { applyRef.current = apply }, [apply])
    useEffect(() => () => active.current?.abort(), [])
    useEffect(() => {
        if (!photo) return
        const url = URL.createObjectURL(photo)
        setPreview(url)
        return () => URL.revokeObjectURL(url)
    }, [photo])

    function reset() {
        setPhoto(undefined)
        setPreview('')
        setPhase('')
        setError('')
    }

    async function select(file: File) {
        if (phase || requestId) return
        const controller = new AbortController()
        active.current = controller
        setError('')
        setPhase(current.pet.photo.loading)
        setPhoto(undefined)
        try {
            const resized = await resize(file)
            if (!controller.signal.aborted) setPhoto(resized)
        } catch {
            setError(current.pet.photo.failed)
        } finally { setPhase('') }
    }

    async function generate() {
        if (!photo || phase || requestId || !session) return
        const id = crypto.randomUUID()
        const form = new FormData()
        form.append('request_id', id)
        form.append('file', photo, 'pet.jpg')
        const controller = new AbortController()
        active.current = controller
        setPhase(t.waiting)
        setError('')
        savePreference(localKey, id)
        try {
            const response = await apiFetch(endpoint, {
                method: 'POST', auth: 'required', body: form, skipGlobalError: true, signal: controller.signal,
            })
            if (!response.ok && (response.status < 500 || response.status === 503)) {
                const { detail } = await apiResponseJson(response)
                removeLocal(localKey)
                setError(detail === 'insufficient_credits' ? t.insufficient : detail === 'worker_unavailable'
                    ? t.unavailable : detail === 'invalid_image' ? current.pet.photo.failed
                    : response.status === 429 ? t.busy : current.common.requestFailed)
                setPhase('')
                return
            }
            window.dispatchEvent(new Event('user-updated'))
        } catch {
            // A lost acknowledgement can still mean the job was paid. Look up the same ID.
            if (controller.signal.aborted) return
        }
        setRequestId(id)
    }

    useEffect(() => {
        if (!open || !requestId || !session) return
        const controller = new AbortController()
        let timer: number | undefined
        let missing = 0
        const finish = () => {
            removeLocal(localKey)
            setRequestId(null)
            setPhase('')
            window.dispatchEvent(new Event('user-updated'))
        }
        const poll = async () => {
            try {
                const response = await apiFetch(endpoint + '/' + encodeURIComponent(requestId), {
                    cache: 'no-store', auth: 'required', skipGlobalError: true, signal: controller.signal,
                })
                if (response.status === 404) {
                    if (++missing < 4) { timer = window.setTimeout(poll, 1500); return }
                    finish()
                    setError(current.common.requestFailed)
                    return
                }
                if (!response.ok) throw Error()
                const job: Receipt = await apiResponseJson(response)
                if (controller.signal.aborted) return
                if (job.status === 'failed') {
                    finish()
                    setError(job.error === 'not_a_single_pet' ? t.notPet : t.refunded)
                } else if (job.status === 'completed') {
                    const project = parsePetProject(JSON.stringify(job.result?.config))
                    if (!project || project.species !== job.result?.species) throw Error()
                    applyRef.current(project, job.id, job.license.code)
                    finish()
                } else {
                    setPhase(job.status === 'processing' ? t.working : job.queue_position
                        ? t.ahead.replace('{count}', String(job.queue_position)) : t.waiting)
                    timer = window.setTimeout(poll, 1300)
                }
            } catch {
                if (!controller.signal.aborted) {
                    setPhase('')
                    setError(current.common.requestFailed)
                }
            }
        }
        setError('')
        setPhase(t.waiting)
        void poll()
        return () => { controller.abort(); window.clearTimeout(timer) }
    }, [open, requestId, session, retry, localKey, current, t])

    return { requestId, photo, preview, error, phase, reset, select, generate, retry: () => setRetry(n => n + 1) }
}

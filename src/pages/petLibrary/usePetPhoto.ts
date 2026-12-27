import { useEffect, useRef, useState } from 'react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import type { LangData } from '../../constants/lang'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, removeLocal, savePreference } from '../../utils/browserStorage'
import { encodeGenerationImage } from '../../utils/generationImage'
import { parsePetProject, type ApplyPhoto } from '../pet/petProject'

const endpoint = '/api/pets/photo-jobs'

interface Receipt {
    id: string
    status: 'pending' | 'processing' | 'completed' | 'failed'
    queue_position: number | null
    license: { code: string }
    is_public?: boolean | null
    result?: { species: string, config: object }
    error?: string
}

async function preparePetPhoto(file: File) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Invalid photo type')
    const bitmap = await createImageBitmap(file)
    try {
        const { file: photo } = await encodeGenerationImage(bitmap, 'pet.jpg')
        return photo
    } finally {
        bitmap.close()
    }
}

export function usePetPhoto({ current, session, apply }: {
    current: LangData
    session: string | null
    apply: ApplyPhoto
}) {
    const t = current.pet.fromPhoto
    const { user, profileUnavailable, refresh } = useCurrentUser()
    const isPro = user?.is_pro === true
    // Match SavePet's existing defaults until the owner makes an explicit choice.
    const [privateChoice, setPrivateChoice] = useState<boolean>()
    const isPrivate = isPro && (privateChoice ?? true)
    const localKey = 'pet.photo.pending.' + session
    const [requestId, setRequestId] = useState(() => session && readLocal(localKey))
    const [photo, setPhoto] = useState<File>()
    const [preview, setPreview] = useState('')
    const [error, setError] = useState('')
    const [phase, setPhase] = useState<string | { ahead: number }>('')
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
            const resized = await preparePetPhoto(file)
            if (!controller.signal.aborted) setPhoto(resized)
        } catch {
            setError(t.invalidImage)
        } finally { setPhase('') }
    }

    async function generate() {
        if (!photo || phase || requestId || !session || !user) return
        const id = crypto.randomUUID()
        const form = new FormData()
        form.append('request_id', id)
        form.append('is_public', String(!isPrivate))
        form.append('file', photo)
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
                if (detail === 'pet_private_pro_required') void refresh(true)
                setError(detail === 'pet_private_pro_required' ? current.edit.privateProRequired
                    : detail === 'insufficient_credits' ? t.insufficient : detail === 'worker_unavailable'
                    ? t.unavailable : detail === 'invalid_image' ? t.invalidImage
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
        if (!requestId || !session) return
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
                    applyRef.current(project, job.id, job.license.code, job.is_public)
                    finish()
                } else {
                    const ahead = job.queue_position
                    setPhase(job.status === 'processing' ? t.working
                        : ahead != null && Number.isSafeInteger(ahead) && ahead >= 0 ? { ahead } : t.waiting)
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
    }, [requestId, session, retry, localKey, current, t])

    const visibility = { isPro, isPrivate, disabled: !user || !!phase || !!requestId, onChange: setPrivateChoice }
    return {
        userId: user?.id, requestId, photo, preview, error, phase, reset, select, generate, visibility,
        retry: () => setRetry(n => n + 1),
        retryProfile: profileUnavailable ? () => void refresh(true) : undefined,
    }
}

import { useEffect, useRef, useState } from 'react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { usePublicationConsent } from '../../hooks/usePublicationConsent'
import type { LangData } from '../../constants/lang'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, savePreference } from '../../utils/browserStorage'
import { encodeGenerationImage } from '../../utils/generationImage'
import { parsePetProject } from '../pet/petProject'
import type { Design } from './useThumbnails'
import { clearPendingPhoto, pendingPhotoKey, photoEndpoint, watchPhotoReceipt, type PhotoRecord } from './photoReceipt'

export type GeneratedPet = Design & { code: string, isPublic?: boolean | null, savedPetId?: string | null }

export function readGeneratedPet(job: PhotoRecord): GeneratedPet | null {
    const project = parsePetProject(JSON.stringify(job.result?.config))
    if (!project || project.species !== job.result?.species) return null
    // The receipt identifies the original design. Only the separate pet ID can be opened for edits.
    return { id: job.id, species: project.species, config: project.pet,
        code: job.license.code, isPublic: job.is_public, savedPetId: job.saved_pet_id }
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
    apply: (pet: GeneratedPet) => void
}) {
    const t = current.pet.fromPhoto
    const { user, profileUnavailable, refresh } = useCurrentUser()
    const isPro = user?.is_pro === true
    // Match SavePet's existing defaults until the owner makes an explicit choice.
    const [privateChoice, setPrivateChoice] = useState<boolean>()
    const isPrivate = isPro && (privateChoice ?? true)
    const localKey = pendingPhotoKey(session)
    const [requestId, setRequestId] = useState(() => session && readLocal(localKey))
    const [photo, setPhoto] = useState<File>()
    const [preview, setPreview] = useState('')
    const [error, setError] = useState('')
    const [phase, setPhase] = useState<string | { ahead: number }>('')
    const consent = usePublicationConsent(photo && user && !isPrivate && !phase && !requestId
        ? { scope: user.id, file: photo } : null)
    const canGenerate = !!photo && !!session && !!user && !phase && !requestId && (isPrivate || consent.checked)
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
        if (!canGenerate || !photo) return
        const id = crypto.randomUUID()
        const form = new FormData()
        form.append('request_id', id)
        form.append('auto_save', 'true')
        form.append('retain_reference', 'true')
        form.append('is_public', String(!isPrivate))
        form.append('public_license_consent', String(consent.checked))
        form.append('file', photo)
        consent.onChange(false)
        const controller = new AbortController()
        active.current = controller
        setPhase(t.waiting)
        setError('')
        savePreference(localKey, id)
        try {
            const response = await apiFetch(photoEndpoint, {
                method: 'POST', auth: 'required', body: form, skipGlobalError: true, signal: controller.signal,
            })
            if (!response.ok && (response.status < 500 || response.status === 503)) {
                const { detail } = await apiResponseJson(response)
                clearPendingPhoto(localKey, id)
                if (detail === 'pet_private_pro_required') void refresh(true)
                setError(detail === 'pet_private_pro_required' ? current.edit.privateProRequired
                    : detail === 'pet_limit' ? current.petLibrary.quota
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
        const finish = () => {
            clearPendingPhoto(localKey, requestId)
            setRequestId(null)
            setPhase('')
            window.dispatchEvent(new Event('user-updated'))
        }
        setError('')
        setPhase(t.waiting)
        return watchPhotoReceipt(requestId, job => {
            if (job.status === 'failed') {
                finish()
                setError(job.error === 'not_a_single_pet' ? t.notPet
                    : job.error === 'pet_limit' ? current.petLibrary.quota + ' ' + t.refunded
                    : job.error === 'pet_private_pro_required' ? current.edit.privateProRequired + ' ' + t.refunded
                    : t.refunded)
            } else if (job.status === 'completed') {
                const pet = readGeneratedPet(job)
                if (!pet) throw Error()
                applyRef.current(pet)
                finish()
            } else {
                const ahead = job.queue_position
                setPhase(job.status === 'processing' ? t.working
                    : ahead != null && Number.isSafeInteger(ahead) && ahead >= 0 ? { ahead } : t.waiting)
            }
        }, missing => {
            if (missing) finish()
            else setPhase('')
            setError(current.common.requestFailed)
        })
    }, [requestId, session, retry, localKey, current, t])

    const visibility = { isPro, isPrivate, disabled: !user || !!phase || !!requestId, onChange: setPrivateChoice }
    return {
        userId: user?.id, requestId, photo, preview, error, phase, select, generate, visibility, consent, canGenerate,
        retry: () => setRetry(n => n + 1),
        retryProfile: profileUnavailable ? () => void refresh(true) : undefined,
    }
}

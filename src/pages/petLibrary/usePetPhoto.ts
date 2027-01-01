import { track, trackOnce } from '../../utils/analytics'
import { petProGate, petWait, photoFailure } from './metrics'
import { useEffect, useRef, useState } from 'react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import type { LangData } from '../../constants/lang'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { readLocal, savePreference } from '../../utils/browserStorage'
import { encodeGenerationImage } from '../../utils/generationImage'
import { parsePetProject } from '../pet/petProject'
import type { PetSpecies } from '../../utils/petRoute'
import type { Design } from './useThumbnails'
import { PET_PROMPT_LIMIT, petSubmission } from './petSubmission'
import { clearPendingPhoto, pendingPhotoKey, petPhotoError, photoEndpoint, removedGeneration, textEndpoint, watchPhotoReceipt, type PetMode, type PhotoRecord } from './photoReceipt'

export type GeneratedPet = Design & { mode: PetMode, code: string, wait?: string, isPublic?: boolean | null, savedPetId?: string | null }

export function readGeneratedPet(job: PhotoRecord): GeneratedPet | null {
    if (removedGeneration(job)) return null
    const project = parsePetProject(JSON.stringify(job.result?.config))
    if (!project || project.species !== job.result?.species) return null
    // The receipt identifies the original design. Only the separate pet ID can be opened for edits.
    return { id: job.id, mode: job.mode === 'text' ? 'text' : 'photo', species: project.species, config: project.pet,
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

export function usePetPhoto({ current, session, textEnabled, apply }: {
    current: LangData
    session: string | null
    textEnabled: boolean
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
    // Keep drafts in component memory only. A restored receipt contains no prompt.
    const [mode, setMode] = useState<PetMode>('photo')
    const [species, setSpecies] = useState<PetSpecies>('dog')
    const [drafts, setDrafts] = useState({ dog: '', cat: '' })
    const prompt = drafts[species]
    const text = mode === 'text'
    const hasInput = text ? textEnabled && !!prompt.trim() && prompt.length <= PET_PROMPT_LIMIT : !!photo
    const canGenerate = hasInput && !!session && !!user && !phase && !requestId
    const [retry, setRetry] = useState(0)
    const active = useRef<AbortController | null>(null)
    const submission = useRef<{ id: string, start: number, visibility: string, accepted: boolean } | null>(null)
    const applyRef = useRef(apply)
    useEffect(() => { applyRef.current = apply }, [apply])
    useEffect(() => () => active.current?.abort(), [])
    useEffect(() => {
        if (!photo) return
        const url = URL.createObjectURL(photo)
        setPreview(url)
        return () => URL.revokeObjectURL(url)
    }, [photo])

    function changeMode(next: PetMode) {
        if (phase || requestId || (next === 'text' && !textEnabled)) return
        setMode(next)
        setError('')
    }

    function chooseSpecies(next: PetSpecies) {
        if (phase || requestId) return
        setSpecies(next)
        setError('')
    }

    function describe(value: string) {
        if (phase || requestId) return
        setDrafts(previous => ({ ...previous, [species]: value }))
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
            if (!controller.signal.aborted) {
                setPhoto(resized)
                track('pet_upload')
            }
        } catch {
            if (!controller.signal.aborted) track('pet_upload_failed', { reason: 'invalid_image' })
            setError(t.invalidImage)
        } finally { setPhase('') }
    }

    async function generate(action: string) {
        if (!canGenerate || submission.current) return
        const id = crypto.randomUUID()
        const form = text
            ? petSubmission(id, isPrivate, action, { mode: 'text', species, prompt })
            : photo && petSubmission(id, isPrivate, action, { mode: 'photo', file: photo })
        if (!form) return
        const attempt = { id, start: Date.now(), visibility: isPrivate ? 'private' : 'public', accepted: false }
        submission.current = attempt
        const controller = new AbortController()
        active.current = controller
        setPhase(t.waiting)
        setError('')
        savePreference(localKey, id)
        try {
            const response = await apiFetch(text ? textEndpoint : photoEndpoint, {
                method: 'POST', auth: 'required', body: form, skipGlobalError: true, signal: controller.signal,
            })
            if (!response.ok && (response.status < 500 || response.status === 503)) {
                const { detail } = await apiResponseJson(response)
                submission.current = null
                clearPendingPhoto(localKey, id)
                trackOnce('pet_generate_failed', id, { mode, reason: photoFailure(detail, response.status) })
                if (detail === 'insufficient_credits') track('credits_insufficient', { product: 'pet' })
                if (detail === 'pet_private_pro_required') petProGate('private')
                if (detail === 'pet_private_pro_required') void refresh(true)
                setError(detail === 'pet_private_pro_required' ? current.edit.privateProRequired
                    : detail === 'pet_limit' ? current.petLibrary.quota
                    : detail === 'insufficient_credits' ? t.insufficient : detail === 'worker_unavailable'
                    ? (text ? current.pet.fromText.unavailable : t.unavailable)
                    : detail === 'invalid_pet_prompt' ? current.pet.fromText.invalid : detail === 'invalid_image' ? t.invalidImage
                    : response.status === 429 ? t.busy : current.common.requestFailed)
                setPhase('')
                return
            }
            if (response.ok) {
                attempt.accepted = true
                trackOnce('pet_generate', id, { visibility: attempt.visibility, mode })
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
            submission.current = null
            clearPendingPhoto(localKey, requestId)
            setRequestId(null)
            setPhase('')
            window.dispatchEvent(new Event('user-updated'))
        }
        setError('')
        setPhase(t.waiting)
        return watchPhotoReceipt(requestId, job => {
            const receiptMode = job.mode === 'text' ? 'text' : 'photo'
            setMode(receiptMode)
            if (job.species === 'dog' || job.species === 'cat') setSpecies(job.species)
            const attempt = submission.current?.id === requestId ? submission.current : null
            // After a lost acknowledgement, only the first valid receipt confirms acceptance.
            if (attempt && !attempt.accepted) {
                attempt.accepted = true
                trackOnce('pet_generate', requestId, { visibility: attempt.visibility, mode: receiptMode })
            }
            if (job.status === 'failed') {
                trackOnce('pet_generate_failed', requestId, { mode: receiptMode, reason: photoFailure(job.error), ...petWait(attempt?.start) })
                finish()
                const reason = petPhotoError(current, job.error)
                setError(job.credits_refunded ? reason + ' ' + t.refunded : reason)
            } else if (job.status === 'completed') {
                if (removedGeneration(job)) {
                    finish()
                    setError(current.petLibrary.unavailable)
                    return
                }
                const pet = readGeneratedPet(job)
                if (!pet) {
                    trackOnce('pet_generate_failed', requestId, { mode: receiptMode, reason: 'invalid_result' })
                    throw Error()
                }
                if (pet.mode === 'text') setDrafts(previous => ({ ...previous, [pet.species]: '' }))
                applyRef.current({ ...pet, ...petWait(attempt?.start) })
                finish()
            } else {
                const ahead = job.queue_position
                setPhase(job.status === 'processing' ? (receiptMode === 'text' ? current.pet.fromText.working : t.working)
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
        mode, text, changeMode, species, chooseSpecies, prompt, describe, hasInput,
        userId: user?.id, requestId, photo, preview, error, phase, select, generate, visibility, canGenerate,
        retry: () => setRetry(n => n + 1),
        retryProfile: profileUnavailable ? () => void refresh(true) : undefined,
    }
}

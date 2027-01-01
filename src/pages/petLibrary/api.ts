import { useEffect, useState } from 'react'
import type { LangData } from '../../constants/lang'
import type { SkinLicense } from '../../types/log'
import { apiFetch, apiResponseJson } from '../../utils/api'
import type { PetSpecies } from '../../utils/petRoute'
import type { PetConfigUnion } from '../pet/PetViewportStage'

export interface CloudPet {
    id: string
    name: string
    species: PetSpecies
    schema_version: 1
    config: PetConfigUnion
    revision: number
    is_mine: boolean
    is_public: boolean
    is_primary: boolean
    source_type: 'image-to-pet' | 'text-to-pet' | 'human-edited'
    has_reference?: boolean
    // Only the original text pet's detail request may include a user prompt.
    prompt?: string
    parent_id: string | null
    license: SkinLicense
    creator: string | null
    creator_id: string
    likes: number
    liked: boolean
    updated_at: string
    published_at: string | null
}

export function petSourceMode(source: CloudPet['source_type']) {
    return source === 'text-to-pet' ? 'text' : source === 'image-to-pet' ? 'photo' : 'manual'
}

export function canRemix(pet: CloudPet) {
    return pet.is_mine || (pet.is_public && pet.license.public_license === 'cc-by-nc-4.0')
}

// The creator's commercial license never transfers to a visitor.
export function viewerRights(pet: CloudPet) {
    return pet.is_mine ? pet.license.code : pet.license.public_license ?? 'unknown'
}

type Selected = Pick<CloudPet, 'schema_version' | 'species' | 'config' | 'id' | 'name' | 'is_public'>
export type CompanionChoice = { owner_id: string, pet: Selected | null }

export function publicCompanion(choice: CompanionChoice | undefined, session: string | null) {
    if (!session || choice?.pet?.is_public !== true || choice.owner_id !== session) return null
    return choice.pet
}

// Use only the freshly checked appearance. Never hand off names, IDs or credentials.
export function offlineAppearance(choice: CompanionChoice, session: string | null, id: string, nonce: string) {
    const pet = publicCompanion(choice, session)
    if (!pet || pet.id !== id) throw new Error('pet_changed')
    return {
        nonce, expires: Date.now() + 120000, species: pet.species, is_public: pet.is_public,
        schema_version: pet.schema_version, config: pet.config,
    }
}

export interface PetList {
    owner?: { id: string, username: string | null }
    items: CloudPet[]
    page: number
    page_size: number
    total: number
    usage: { total: number, limit: number } | null
}

export function choosePrimary(pet: CloudPet) {
    return petRequest<Pick<CloudPet, 'is_primary'>>('/' + pet.id + '/primary', 'PUT', {
        primary: !pet.is_primary, revision: pet.revision,
    })
}

export function explain(error: unknown, current: LangData) {
    const text = current.petLibrary
    switch (error instanceof Error ? error.message : error) {
        case 'pet_limit': return text.quota
        case 'pet_changed': return text.conflict
        case 'pet_unavailable': return text.unavailable
        case 'pet_private_pro_required': return current.edit.privateProRequired
        case 'pet_remix_forbidden': return current.skinLicense.publicUnknown
        case 'invalid_photo_job': return text.photoUnavailable
        case 'login_required': return text.login
        case 'invalid_pet': return current.pet.files.invalid
        default: return current.common.requestFailed
    }
}

export async function petRequest<T>(suffix: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
    const response = await apiFetch('/api/pets' + suffix, {
        method, signal, cache: 'no-store', skipGlobalError: true,
        auth: method === 'GET' ? 'optional' : 'required',
        body: body && JSON.stringify(body),
    })
    if (response.status === 204) return undefined as T
    const data = await apiResponseJson(response)
    if (!response.ok) {
        if (response.status === 401) throw new Error('login_required')
        throw new Error(typeof data.detail === 'string' ? data.detail : 'request_failed')
    }
    return data as T
}

// Callers are keyed by account. Never display a previous filter or another viewer’s likes
// while navigating, even if two requests finish out of order.
export function usePetResource<T>(suffix: string | null) {
    const [generation, setGeneration] = useState(0)
    const [result, setResult] = useState<{ key: string, data?: T, error?: Error }>()
    const key = JSON.stringify([suffix, generation])
    useEffect(() => {
        if (suffix === null) return
        const controller = new AbortController()
        petRequest<T>(suffix, 'GET', undefined, controller.signal).then(data => {
            if (!controller.signal.aborted) setResult({ key, data })
        }).catch(error => {
            if (!controller.signal.aborted) setResult({ key, error })
        })
        return () => controller.abort()
    }, [key, suffix])
    function update(transform: (data: T) => T) {
        setResult(previous => previous?.key === key && previous.data
            ? { key, data: transform(previous.data) } : previous)
    }
    return { ...(result?.key === key ? result : {}), reload: () => setGeneration(n => n + 1), update }
}

import { useEffect, useState } from 'react'
import type { LangData } from '../../constants/lang'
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
    is_public: boolean
    is_mine: boolean
    is_primary: boolean
    creator: string | null
    likes: number
    liked: boolean
    updated_at: string
    published_at: string | null
}

export interface PetList {
    items: CloudPet[]
    primary: Pick<CloudPet, 'id' | 'name'> | null
    page: number
    page_size: number
    total: number
    usage: { total: number, public: number, limit: number, public_limit: number } | null
}

export function choosePrimary(pet: CloudPet) {
    return petRequest<Pick<CloudPet, 'is_primary'> & Pick<PetList, 'primary'>>('/' + pet.id + '/primary', 'PUT', {
        primary: !pet.is_primary, revision: pet.revision,
    })
}

export function explain(error: unknown, current: LangData) {
    const text = current.petLibrary
    switch (error instanceof Error ? error.message : error) {
        case 'pet_limit': return text.quota
        case 'pet_public_limit': return text.publicQuota
        case 'pet_changed': return text.conflict
        case 'pet_unavailable': return text.unavailable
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

// Callers are keyed by account. Never display a previous filter or a private record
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

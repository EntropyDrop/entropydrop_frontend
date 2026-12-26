import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { getAuthSessionKey } from '../../utils/authSession'
import {
    SPACE_DEFAULT_ENTRANCE_WORLD, SPACE_LAUNCH_UNDER_MAINTENANCE,
    spaceOfflineWorldLaunchUrl, spaceWorldLaunchUrl, type SpaceEntranceWorld,
} from '../../utils/spaceWorlds'
import { explain, petRequest, usePetResource, type CloudPet } from './api'

type Selected = Pick<CloudPet, 'schema_version' | 'species' | 'config' | 'id' | 'name'>
type Choice = { owner_id: string, pet: Selected | null }

export function SpacePetLaunch({ current, id, world = SPACE_DEFAULT_ENTRANCE_WORLD, className = 'vp-btn vp-main' }: {
    current: LangData, id: string, world?: SpaceEntranceWorld, className?: string
}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const pending = useRef<AbortController | null>(null)
    useEffect(() => () => pending.current?.abort(), [id])
    const label = current.petLibrary.playTogether
    const arrow = <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
    if (!SPACE_LAUNCH_UNDER_MAINTENANCE) {
        const app = import.meta.env.VITE_SPACE_URL || (import.meta.env.DEV ? '/space/app/' : 'https://space.entropydrop.com/')
        return <a className={className} href={spaceWorldLaunchUrl(app, world, location.href)}>{label}{arrow}</a>
    }

    async function launch() {
        if (busy) return
        const controller = pending.current = new AbortController()
        setBusy(true)
        setError('')
        try {
            const { owner_id, pet } = await petRequest<Choice>('/primary', 'GET', undefined, controller.signal)
            if (controller.signal.aborted) return
            if (!pet || pet.id !== id || owner_id !== getAuthSessionKey()) throw new Error('pet_changed')
            // The offline client consumes a short-lived copy in the same tab. Neither
            // the URL nor the world save contains the pet, its ID or any credentials.
            const nonce = crypto.randomUUID()
            sessionStorage.setItem('space.offline.pet.v1', JSON.stringify({
                nonce, expires: Date.now() + 120000, species: pet.species,
                schema_version: pet.schema_version, config: pet.config,
            }))
            location.assign(spaceOfflineWorldLaunchUrl(world) + '#pet=' + nonce)
        } catch (reason) {
            if (!controller.signal.aborted) setError(explain(reason, current))
        } finally { setBusy(false) }
    }
    return <>
        <button type="button" className={className} onClick={launch} disabled={busy} title={current.space_page.offlineCta}>
            {busy ? current.common.pageLoading : label}{arrow}
        </button>
        {error && <span role="alert">{error}</span>}
    </>
}

export function WorldPet({ current, world, session }: { current: LangData, world: SpaceEntranceWorld, session: string }) {
    const { data } = usePetResource<Choice>('/primary')
    if (!data?.pet || data.owner_id !== session) return null
    return <div className="flex items-center gap-3 flex-wrap bg-black/60 border border-amber-300/35 px-4 py-2 text-sm text-amber-200">
        <Icon icon="pixelarticons:crown" aria-hidden="true" />
        <bdi className="break-all">{data.pet.name}</bdi>
        <SpacePetLaunch current={current} id={data.pet.id} world={world}
            className="inline-flex items-center gap-2 text-white min-h-10 px-3 cursor-pointer bg-[#3c8527] hover:bg-[#4ea632]" />
    </div>
}

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { getAuthSessionKey } from '../../utils/authSession'
import {
    SPACE_DEFAULT_ENTRANCE_WORLD, SPACE_LAUNCH_UNDER_MAINTENANCE,
    spaceOfflineWorldLaunchUrl, spaceWorldLaunchUrl, type SpaceEntranceWorld,
} from '../../utils/spaceWorlds'
import { explain, offlineAppearance, petRequest, publicCompanion, usePetResource, type CompanionChoice } from './api'

export function SpacePetLaunch({ current, id, world = SPACE_DEFAULT_ENTRANCE_WORLD, className = 'vp-together' }: {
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
            const choice = await petRequest<CompanionChoice>('/primary', 'GET', undefined, controller.signal)
            if (controller.signal.aborted) return
            const nonce = crypto.randomUUID()
            const appearance = offlineAppearance(choice, getAuthSessionKey(), id, nonce)
            sessionStorage.setItem('space.offline.pet.v1', JSON.stringify(appearance))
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
    const { data } = usePetResource<CompanionChoice>('/primary')
    const pet = publicCompanion(data, session)
    if (!pet) return null
    return <div className="inline-flex flex-wrap items-center gap-2 text-sm text-white/80">
        <Icon icon={'pixelarticons:pet-' + pet.species} aria-hidden="true" />
        <bdi className="break-all">{pet.name}</bdi>
        <SpacePetLaunch current={current} id={pet.id} world={world}
            className="inline-flex items-center gap-1 min-h-10 cursor-pointer text-[#b4e99c] hover:underline" />
    </div>
}

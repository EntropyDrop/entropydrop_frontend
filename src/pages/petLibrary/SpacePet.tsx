import { track } from '../../utils/analytics'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { getAuthSessionKey } from '../../utils/authSession'
import { spaceOfflineWorldLaunchUrl, type SpaceEntranceWorld } from '../../utils/spaceWorlds'
import { explain, offlineAppearance, petRequest, publicCompanion, usePetResource, type CompanionChoice } from './api'

function SpacePetLaunch({ current, id, world }: {
    current: LangData, id: string, world: SpaceEntranceWorld
}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const pending = useRef<AbortController | null>(null)
    useEffect(() => () => pending.current?.abort(), [id])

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
            track('space_launch', { mode: 'offline', world, source: 'pet' })
            location.assign(spaceOfflineWorldLaunchUrl(world) + '#pet=' + nonce)
        } catch (reason) {
            if (!controller.signal.aborted) setError(explain(reason, current))
        } finally { setBusy(false) }
    }
    return <>
        <button type="button" className="inline-flex items-center gap-1 min-h-10 cursor-pointer text-[#b4e99c] hover:underline"
            onClick={launch} disabled={busy} title={current.space_page.offlineCta}>
            {busy ? current.common.pageLoading : current.petLibrary.playTogether}
            <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
        </button>
        {error && <span role="alert">{error}</span>}
    </>
}

export function OfflineWorldPet({ current, world, session }: { current: LangData, world: SpaceEntranceWorld, session: string }) {
    const { data } = usePetResource<CompanionChoice>('/primary')
    const pet = publicCompanion(data, session)
    if (!pet) return null
    return <div className="inline-flex flex-wrap items-center gap-2 text-sm text-white/80">
        <Icon icon={'pixelarticons:pet-' + pet.species} aria-hidden="true" />
        <bdi className="break-all">{pet.name}</bdi>
        <SpacePetLaunch current={current} id={pet.id} world={world} />
    </div>
}

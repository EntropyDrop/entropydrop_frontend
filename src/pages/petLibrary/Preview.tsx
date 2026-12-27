import { Link } from 'react-router-dom'
import { speciesPath } from '../../utils/petRoute'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'
import type { WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../../constants/lang'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import type { CloudPet } from './api'
import { callbacks, release, useThumbnails, type Design } from './useThumbnails'

export function ProfilePetPreview({ design }: { design: Design }) {
    const designs = useMemo(() => [design], [design])
    const images = useThumbnails(designs)
    return images[design.id] ? <img src={images[design.id]} width={320} height={200} alt=""
        className="h-40 w-full bg-zinc-900 object-contain" /> : null
}

export function Thumbnail({ design, url, current }: { design: Design, url?: string, current: LangData }) {
    return <div className={'vp-thumb vp-' + design.species}>
        {url ? <img src={url} width={320} height={200} alt="" />
            : url === '' ? <span>{current.mcmodal.previewUnavailable}</span>
            : <Icon icon={'pixelarticons:pet-' + design.species} aria-hidden="true" />}
    </div>
}

export function LivePet({ design, current }: { design: Pick<CloudPet, 'name' | 'species' | 'config'>, current: LangData }) {
    const { species, config } = design
    const canvas = useRef<HTMLCanvasElement>(null)
    const viewport = useRef<WorkshopHandle<PetConfigUnion> | null>(null)
    const [motion, setMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'idle')
    const [failed, setFailed] = useState(false)
    const engine = species === 'dog' ? dog : cat
    const labels: Readonly<Record<string, string>> = current.pet[species].animations
    useEffect(() => {
        const element = canvas.current!
        let cancelled = false
        queueMicrotask(() => {
            if (cancelled) return
            const handle: WorkshopHandle<PetConfigUnion> | null = engine.createViewport(element, {
                ...callbacks, onError: message => setFailed(!!message),
            })
            viewport.current = handle
            if (!handle) return setFailed(true)
            handle.toggleGrid(false)
            handle.update(config)
        })
        return () => {
            cancelled = true
            release(element, viewport.current)
            viewport.current = null
        }
    }, [engine, config])
    useEffect(() => {
        const frame = requestAnimationFrame(() => viewport.current?.setAnimation(motion))
        return () => cancelAnimationFrame(frame)
    }, [config, motion])
    return <>
        <div className={'vp-stage vp-' + species}>
            <canvas tabIndex={0} aria-label={design.name + ' · ' + current.pet.viewport.title} ref={canvas} />
            {failed && <span>{current.mcmodal.previewUnavailable}</span>}
        </div>
        <label className="vp-motion">{current.petLibrary.motion}
            <select value={motion} onChange={e => setMotion(e.target.value)} disabled={failed}>
                {engine.ANIMATION_OPTIONS.map(([id]) => <option key={id} value={id}>{id === 'none' ? current.petLibrary.still : labels[id] || id}</option>)}
            </select>
        </label>
    </>
}

const starters: Design[] = [
    { id: 'dog', species: 'dog', config: dog.presetDog('corgi') },
    { id: 'cat', species: 'cat', config: cat.presetCat('orange-tabby') },
]

export function FirstPets({ current }: { current: LangData }) {
    const images = useThumbnails(starters)
    return <div className="vp-starters">{starters.map(design =>
        <Link to={speciesPath(design.species)} key={design.id}>
            <Thumbnail design={design} url={images[design.id]} current={current} />
            <span>{design.species === 'dog' ? current.petLibrary.newDog : current.petLibrary.newCat}
                <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
            </span>
        </Link>
    )}</div>
}

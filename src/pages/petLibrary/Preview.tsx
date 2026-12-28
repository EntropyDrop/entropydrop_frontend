import { Link } from 'react-router-dom'
import { speciesPath } from '../../utils/petRoute'
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@iconify/react'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'
import type { WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../../constants/lang'
import { SkinPreviewStars } from '../../components/SkinPreviewStars'
import { readLocal, removeLocal, savePreference } from '../../utils/browserStorage'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import { usePetFeedback } from '../pet/usePetFeedback'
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

const viewKey = 'voxelPet.preview.view.v1'
const shortcuts = ['auto', 'idle', 'walk', 'none']

function restoreView(handle: WorkshopHandle<PetConfigUnion>) {
    try {
        const view = JSON.parse(readLocal(viewKey) || 'null')
        if (view && [view.azimuth, view.elevation, view.zoom].every(Number.isFinite)
            && view.elevation >= -.12 && view.elevation <= 1.24 && view.zoom > 0) {
            handle.setCamera(view.azimuth, view.elevation, view.zoom)
        }
    } catch { removeLocal(viewKey) }
}

export function LivePet({ design, current, children, action }: {
    design: Pick<CloudPet, 'name' | 'species' | 'config'>
    current: LangData
    children?: ReactNode
    action?: ReactNode
}) {
    const { species, config } = design
    const help = useId()
    const canvas = useRef<HTMLCanvasElement>(null)
    const { onGesture, feedback } = usePetFeedback()
    const viewport = useRef<WorkshopHandle<PetConfigUnion> | null>(null)
    const [motion, setMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'auto')
    const initialMotion = useEffectEvent(() => motion)
    const [failed, setFailed] = useState(false)
    const engine = species === 'dog' ? dog : cat
    const labels: Readonly<Record<string, string>> = {
        ...current.pet[species].animations, auto: current.pet.expressions.items.auto, none: current.petLibrary.still,
    }
    const more = !shortcuts.includes(motion)
    useEffect(() => {
        const element = canvas.current!
        let cancelled = false
        function rememberView() {
            if (!viewport.current) return
            const view = viewport.current.getCustomView()
            if (view) savePreference(viewKey, JSON.stringify(view))
            else removeLocal(viewKey)
        }
        queueMicrotask(() => {
            if (cancelled) return
            const handle: WorkshopHandle<PetConfigUnion> | null = engine.createViewport(element, {
                ...callbacks, initialAnimation: initialMotion(), interactive: true, onGesture,
                onError: message => setFailed(!!message),
            })
            viewport.current = handle
            if (!handle) return setFailed(true)
            handle.toggleGrid(false)
            handle.setBackdrop('dark')
            handle.update(config)
            restoreView(handle)
            window.addEventListener('pagehide', rememberView)
        })
        return () => {
            cancelled = true
            window.removeEventListener('pagehide', rememberView)
            rememberView()
            release(element, viewport.current)
            viewport.current = null
        }
    }, [engine, config, onGesture])
    function play(id: string) {
        setMotion(id)
        viewport.current?.setAnimation(id)
    }
    return <div className={'vp-stage skin-preview-background vp-' + species}>
        <SkinPreviewStars />
        <canvas tabIndex={failed ? -1 : 0} aria-label={design.name + ' · ' + current.pet.viewport.title}
            aria-describedby={help} ref={canvas} />
        {feedback}
        <span id={help} hidden>{current.pet.viewport.helpKeyboard}</span>
        {children}
        {failed ? <span className="vp-preview-error" role="status">{current.mcmodal.previewUnavailable}</span> : <>
            <div className="vp-view-tools">
                <button type="button" aria-label={current.headSymmetry.resetView} title={current.headSymmetry.resetView}
                    onClick={() => viewport.current?.reset()}>
                    <Icon icon="pixelarticons:reload" aria-hidden="true" />
                </button>
            </div>
            <div className="vp-stage-controls">
                <div className="vp-motion" role="group" aria-label={current.pet.actions.groupLabel}>
                    {shortcuts.map(id => <button key={id} type="button" value={id} aria-pressed={motion === id}
                        aria-label={labels[id]} title={id === 'auto' ? current.pet.viewport.tapPet : labels[id]} onClick={() => play(id)}>
                        {id === 'none' ? <Icon icon="pixelarticons:pause" aria-hidden="true" /> : labels[id]}
                    </button>)}
                    <select aria-label={current.petLibrary.motion} value={more ? motion : ''} data-active={more}
                        onChange={e => play(e.target.value)}>
                        <option value="" disabled>{current.petLibrary.motion}</option>
                        {engine.ANIMATION_OPTIONS.filter(([id]) => id !== 'grab' && !shortcuts.includes(id)).map(([id]) =>
                            <option key={id} value={id}>{labels[id] || id}</option>)}
                    </select>
                </div>
                {action}
            </div>
        </>}
    </div>
}

// Fixed workshop poses from scripts/render-pet-examples.mjs. No WebGL
// contexts are needed for the manual creation links.
const starters = [
    { species: 'dog', image: '/images/pet-starters/corgi.webp' },
    { species: 'cat', image: '/images/pet-starters/orange-tabby.webp' },
] as const

export function FirstPets({ current }: { current: LangData }) {
    return <div className="vp-starters">{starters.map(({ species, image }) =>
        <Link to={speciesPath(species)} key={species}>
            <div className={'vp-thumb vp-' + species}>
                <img src={image} width={608} height={400} alt="" />
            </div>
            <span>{species === 'dog' ? current.petLibrary.newDog : current.petLibrary.newCat}
                <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
            </span>
        </Link>
    )}</div>
}

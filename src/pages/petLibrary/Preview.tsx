import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'
import type { WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../../constants/lang'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import type { CloudPet } from './api'

export type Design = Pick<CloudPet, 'id' | 'species' | 'config'>

const callbacks = { onZoom() {}, onCamera() {}, onError() {}, initialAnimation: 'none' }
function release(canvas: HTMLCanvasElement, handle: WorkshopHandle<PetConfigUnion> | null) {
    handle?.dispose()
    if (handle && !canvas.isConnected) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
}

// Use a short-lived renderer per species, never a WebGL context or animation loop per card.
// One snapshot per frame keeps the search and pagination controls responsive.
export function useThumbnails(designs: readonly Design[], cache?: Map<string, string>) {
    const [images, setImages] = useState<Record<string, string>>({})
    useEffect(() => {
        const urls: Record<string, string> = {}
        const queue = designs.filter(design => {
            const cached = cache?.get(JSON.stringify(design.config))
            if (cached) urls[design.id] = cached
            return !cached
        }).sort((a, b) => a.species.localeCompare(b.species))
        if (Object.keys(urls).length) setImages({ ...urls })
        if (!queue.length) return
        let canvas: HTMLCanvasElement
        let kind: Design['species'] | undefined
        let handle: WorkshopHandle<PetConfigUnion> | null = null
        function dispose() {
            if (handle) release(canvas, handle)
            handle = null
        }
        function next() {
            const design = queue.shift()
            if (!design) return dispose()
            if (design.species !== kind) {
                dispose()
                kind = design.species
                canvas = document.createElement('canvas')
                handle = (kind === 'dog' ? dog : cat).createViewport(canvas, callbacks)
            }
            try {
                urls[design.id] = handle?.thumbnails([design.config])[0] || ''
                if (cache && urls[design.id]) {
                    // Cache only for this account and page lifetime, at most three pages.
                    if (cache.size >= 36) cache.delete(cache.keys().next().value!)
                    cache.set(JSON.stringify(design.config), urls[design.id])
                }
            } catch { urls[design.id] = '' }
            setImages({ ...urls })
            frame = requestAnimationFrame(next)
        }
        let frame = requestAnimationFrame(next)
        return () => { cancelAnimationFrame(frame); dispose() }
    }, [designs, cache])
    return images
}

export function Thumbnail({ design, url, current }: { design: Design, url?: string, current: LangData }) {
    return <div className={'vp-thumb vp-' + design.species}>
        {url ? <img src={url} width={320} height={200} alt="" />
            : url === '' ? <span>{current.mcmodal.previewUnavailable}</span>
            : <Icon icon={'pixelarticons:pet-' + design.species} aria-hidden="true" />}
    </div>
}

export function LivePet({ design, current }: { design: CloudPet, current: LangData }) {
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

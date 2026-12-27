import { useEffect, useState } from 'react'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'
import type { WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import type { CloudPet } from './api'

export type Design = Pick<CloudPet, 'id' | 'species' | 'config'>

export const callbacks = { onZoom() {}, onCamera() {}, onError() {}, initialAnimation: 'none' }
export function release(canvas: HTMLCanvasElement, handle: WorkshopHandle<PetConfigUnion> | null) {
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
        if (!queue.length) {
            const frame = requestAnimationFrame(() => setImages(urls))
            return () => cancelAnimationFrame(frame)
        }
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

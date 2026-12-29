import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import { createViewport as createCat } from '@entropydrop/voxel-pet/cat'
import { createViewport as createDog } from '@entropydrop/voxel-pet/dog'
import type { WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../../constants/lang'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import { usePetFeedback } from '../pet/usePetFeedback'
import { designs } from './photoDesigns'
import { callbacks, release } from './useThumbnails'

const examples = {
    shiba: {
        photo: '/articles/images/dog_original.webp', design: designs.shiba, create: createDog,
    },
    ragdoll: {
        photo: '/articles/images/cat_original.webp', design: designs.ragdoll, create: createCat,
    },
} as const
type Breed = keyof typeof examples
const preference = '(prefers-reduced-motion: reduce)'

export function PhotoExamples({ current }: { current: LangData }) {
    const t = current.pet.fromPhoto
    const [breed, setBreed] = useState<Breed>('shiba')
    const [reduced, setReduced] = useState(() => !!window.matchMedia?.(preference).matches)
    const [ready, setReady] = useState(false)
    const canvas = useRef<HTMLCanvasElement>(null)
    const { onGesture, feedback } = usePetFeedback()
    const label = t.breeds[breed]
    const description = label + ' · ' + t.pixelPet

    useEffect(() => {
        const media = window.matchMedia?.(preference)
        const changed = () => {
            setReady(false)
            setReduced(!!media?.matches)
        }
        media?.addEventListener('change', changed)
        return () => media?.removeEventListener('change', changed)
    }, [])

    useEffect(() => {
        const element = canvas.current
        if (!element) return
        const { create, design } = examples[breed]
        let announced = false
        const handle: WorkshopHandle<PetConfigUnion> | null = create(element, {
            ...callbacks, initialAnimation: breed === 'ragdoll' ? 'sit' : 'auto', wheelZoom: false, onGesture,
            onError(message) {
                announced = false
                if (message) setReady(false)
            },
            onCamera() {
                if (!announced) setReady(true)
                announced = true
            },
        })
        if (!handle) return
        handle.toggleGrid(false)
        handle.setBackdrop('light')
        handle.update(design)
        handle.setCamera(.24, .12, 1.04)
        if (breed === 'shiba') {
            handle.setAnimation('auto', { rest: 'sit', greeting: { zone: 'paw' } })
        } else {
            // Keep the Ragdoll's natural eyes and allow taps and strokes from the seated pose.
            handle.setExpression('normal')
            handle.setAnimation('auto', { rest: 'sit' })
        }

        let visible = true
        let paused = false
        const togglePause = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.repeat) return
            paused = !paused
            handle.setPaused(paused || !visible)
        }
        element.addEventListener('keydown', togglePause)
        const observer = typeof IntersectionObserver === 'undefined' ? null :
            new IntersectionObserver(([entry]) => {
                visible = entry.isIntersecting
                handle.setPaused(paused || !visible)
            })
        observer?.observe(element)
        return () => {
            element.removeEventListener('keydown', togglePause)
            observer?.disconnect()
            release(element, handle)
        }
    }, [breed, reduced, onGesture])

    function select(id: Breed) {
        if (id === breed) return
        setReady(false)
        setBreed(id)
    }

    return <>
        <div className="pg-row">
            <h2 id="pg-preview-title"><Icon icon="pixelarticons:image" aria-hidden="true" />{t.example}</h2>
        </div>
        <div className="pg-pair" data-breed={breed}>
            <figure>
                <img src={examples[breed].photo} alt={label} width={600} height={600} />
                <figcaption>{t.original}</figcaption>
            </figure>
            <figure className="pg-model">
                {!reduced && <canvas key={breed} ref={canvas} aria-label={description} aria-hidden={!ready}
                    aria-keyshortcuts="Escape" tabIndex={ready ? 0 : -1} />}
                {feedback}
                {!ready && <img src={`/images/pet-examples/${breed}-front.webp`} alt={description}
                    width={600} height={600} />}
                <figcaption>{t.pixelPet}</figcaption>
            </figure>
            <span aria-hidden="true"><Icon icon="pixelarticons:arrow-right" /></span>
        </div>
        <div className="pg-breeds" role="group" aria-labelledby="pg-preview-title">
            {(['shiba', 'ragdoll'] as const).map(id =>
                <button key={id} type="button" className="vp-btn" aria-pressed={breed === id} onClick={() => select(id)}>
                    <img src={examples[id].photo} alt="" width={36} height={36} fetchPriority="low" />
                    {t.breeds[id]}
                </button>)}
        </div>
        <span className="sr-only" role="status">{description}</span>
    </>
}

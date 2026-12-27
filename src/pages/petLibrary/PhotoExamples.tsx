import { useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'

const photos = {
    shiba: '/articles/images/dog_original.webp',
    ragdoll: '/articles/images/cat_original.webp',
    aussie: '/images/pet-examples/aussie.jpg',
}
type Breed = keyof typeof photos
const views = ['front', 'angled', 'stand'] as const

// The comparison uses workshop renders from scripts/render-pet-examples.mjs.
// Only the user's own results need a running 3D viewport and animation controls.
export function PhotoExamples({ current }: { current: LangData }) {
    const t = current.pet.fromPhoto
    const [breed, setBreed] = useState<Breed>('ragdoll')
    const [index, setIndex] = useState(0)
    const view = views[index]
    const label = t.breeds[breed]
    return <>
        <div className="pg-row">
            <h2 id="pg-preview-title"><Icon icon="pixelarticons:image" aria-hidden="true" />{t.example}</h2>
            <button type="button" className="vp-btn pg-turn" onClick={() => setIndex(i => (i + 1) % views.length)}>
                <Icon icon="pixelarticons:reload" aria-hidden="true" />{t.changeView}
            </button>
        </div>
        <div className="pg-pair" data-breed={breed}>
            <figure>
                <img src={photos[breed]} alt={label} width={breed === 'aussie' ? 960 : 600}
                    height={breed === 'aussie' ? 720 : 600} />
                <figcaption>{t.original}</figcaption>
            </figure>
            <figure className="pg-model">
                <img src={`/images/pet-examples/${breed}-${view}.webp`} alt={label + ' · ' + t.views[view]}
                    width={600} height={600} />
                <figcaption>{t.pixelPet}</figcaption>
            </figure>
            <span aria-hidden="true"><Icon icon="pixelarticons:arrow-right" /></span>
        </div>
        <div className="pg-breeds" role="group" aria-labelledby="pg-preview-title">
            {(['shiba', 'ragdoll', 'aussie'] as const).map(id =>
                <button key={id} type="button" className="vp-btn" aria-pressed={breed === id} onClick={() => setBreed(id)}>
                    <img src={photos[id]} alt="" width={36} height={36} fetchPriority="low" />
                    {t.breeds[id]}
                </button>)}
        </div>
        <span className="sr-only" role="status">{label} · {t.views[view]}</span>
    </>
}

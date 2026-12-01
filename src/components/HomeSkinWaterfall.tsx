import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { LoadingPlaceholder } from './LoadingPlaceholder'
import { Skin2DImg } from './Skin2DImg'
import { fetchDiscoveryItems } from '../utils/discovery'
import type { LangData } from '../constants/lang'
import type { GenerationLogItem, GenerationLogItemBrief } from '../types/log'
import './HomeSkinWaterfall.css'

const MCModal = lazy(() => import('./MCModal').then(module => ({ default: module.MCModal })))
const columnCount = 9
const cardsPerColumn = 10
const stageStyle = { '--column-count': columnCount, '--cards-per-column': cardsPerColumn } as CSSProperties
const examples = [
    '/images/skin_example_rebel.webp',
    '/images/skin_example_cosmic.webp',
    '/images/home_carousel_skin.webp',
]

type WaterfallSkin = GenerationLogItemBrief & Partial<Pick<GenerationLogItem, 'name'>>

export function HomeSkinWaterfall({ current }: { current: LangData }) {
    const data = current.home.skinWaterfall
    const navigate = useNavigate()
    const sectionRef = useRef<HTMLElement>(null)
    const stageRef = useRef<HTMLDivElement>(null)
    const dialogRef = useRef<HTMLDialogElement>(null)
    const [skins, setSkins] = useState<WaterfallSkin[]>([])
    const [selected, setSelected] = useState<WaterfallSkin | null>(null)
    const [nearby, setNearby] = useState(() => typeof IntersectionObserver === 'undefined')

    useEffect(() => {
        const section = sectionRef.current
        if (!section) return
        const controller = new AbortController()
        let requested = false

        const loadSkins = () => {
            if (requested) return
            requested = true
            void fetchDiscoveryItems(controller.signal).then(items => {
                if (controller.signal.aborted) return
                const publicSkins = new Map<string, WaterfallSkin>()
                for (const item of items) {
                    if (item.is_public && !publicSkins.has(item.result)) publicSkins.set(item.result, item)
                    if (publicSkins.size === columnCount * cardsPerColumn) break
                }
                setSkins([...publicSkins.values()])
            }).catch(() => {
                // The homepage can continue showing its bundled examples if Discover is unavailable.
            })
        }

        if (typeof IntersectionObserver === 'undefined') {
            loadSkins()
            return () => controller.abort()
        }
        const observer = new IntersectionObserver(([entry]) => {
            setNearby(entry.isIntersecting)
            if (entry.isIntersecting) loadSkins()
        }, { rootMargin: '180px 0px' })
        observer.observe(section)
        return () => {
            observer.disconnect()
            controller.abort()
        }
    }, [])

    useEffect(() => {
        const stage = stageRef.current
        if (!stage || !skins.length || typeof IntersectionObserver === 'undefined') return

        // Only give previews that are visibly inside the moving field a tab stop.
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                (entry.target as HTMLButtonElement).tabIndex = entry.intersectionRatio >= 0.55 ? 0 : -1
            }
        }, { threshold: 0.55, rootMargin: '-28px' })
        stage.querySelectorAll('button').forEach(button => observer.observe(button))
        return () => observer.disconnect()
    }, [skins])

    return (
        <section ref={sectionRef} className="home-skin-waterfall" aria-labelledby="home-skin-waterfall-title">
            <div className="home-skin-waterfall__copy">
                <h2 id="home-skin-waterfall-title">{data.title}</h2>
                <p>{data.description}</p>
                <Link className="home-skin-waterfall__link" to="/skin/">
                    {data.discoverMore}
                    <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
                </Link>
            </div>
            <div
                ref={stageRef}
                className="home-skin-waterfall__stage"
                style={stageStyle}
                aria-hidden={!skins.length || undefined}
                data-moving={nearby && !selected}
            >
                <div className="home-skin-waterfall__grid">
                    {Array.from({ length: columnCount }, (_, column) => {
                        const cards = Array.from({ length: cardsPerColumn }, (_, row) =>
                            row * columnCount + column)

                        return (
                            <div className="home-skin-waterfall__column" key={column}>
                                <div className="home-skin-waterfall__track">
                                    {/* Identical groups let the track loop at the exact halfway point. */}
                                    {[0, 1].map(copy => (
                                        <div className="home-skin-waterfall__group" key={copy}>
                                            {cards.map(index => {
                                                const skin = skins.length ? skins[index % skins.length] : undefined
                                                if (!skin) return (
                                                    <div className="home-skin-waterfall__card" key={index}>
                                                        <img src={examples[index % examples.length]} alt="" loading="lazy" decoding="async" className="home-skin-waterfall__example" />
                                                    </div>
                                                )
                                                return (
                                                    <div className="home-skin-waterfall__card" key={index}>
                                                        <button
                                                            type="button"
                                                            className="home-skin-waterfall__skin"
                                                            tabIndex={typeof IntersectionObserver === 'undefined' && copy === 0 ? 0 : -1}
                                                            aria-haspopup="dialog"
                                                            aria-label={skin.name ? `${data.preview} · ${skin.name}` : data.preview}
                                                            onClick={event => {
                                                                event.currentTarget.focus({ preventScroll: true })
                                                                dialogRef.current?.showModal()
                                                                setSelected(skin)
                                                            }}
                                                        >
                                                            <Skin2DImg src={skin.result} scale={5} className="home-skin-waterfall__preview" />
                                                        </button>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
            <dialog
                ref={dialogRef}
                className="home-skin-waterfall__dialog"
                aria-label={selected?.name || data.preview}
                onClose={() => setSelected(null)}
                onClick={event => {
                    if (event.target === event.currentTarget) event.currentTarget.close()
                }}
            >
                {selected && <Suspense fallback={<LoadingPlaceholder current={current} />}>
                    <MCModal
                        embedded
                        item={selected as GenerationLogItem}
                        textureUrl={selected.result}
                        current={current}
                        closeModal={() => dialogRef.current?.close()}
                        onEdit={(textureUrl, passedLogId, isPublic, name) => navigate('/skin/edit', { state: { textureUrl, passedLogId, isPublic, name } })}
                        onAiEdit={(sourceImage, sourceId, isPublic) => navigate('/skin/generate', { state: { sourceImage, sourceId, mode: 'aigc_image_edit_to_skin', isPublic } })}
                    />
                </Suspense>}
            </dialog>
        </section>
    )
}

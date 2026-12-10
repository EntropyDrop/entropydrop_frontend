import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { LoadingPlaceholder } from './LoadingPlaceholder'
import { CanvasImage } from './CanvasImage'
import { fetchDiscoveryItems } from '../utils/discovery'
import { Skin2D } from '../utils/skinPreview'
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
type PreparedSkin = { skin: WaterfallSkin; canvas: HTMLCanvasElement }

const WaterfallCard = memo(function WaterfallCard({ example, preview, label, tabIndex, onSelect }: {
    example: string
    preview?: PreparedSkin
    label: string
    tabIndex: number
    onSelect: (skin: WaterfallSkin) => void
}) {
    return (
        <div className="home-skin-waterfall__card" data-ready={!!preview}>
            <div className="home-skin-waterfall__example">
                <img src={example} alt="" loading="lazy" decoding="async" />
            </div>
            <button
                type="button"
                className="home-skin-waterfall__skin"
                disabled={!preview}
                tabIndex={tabIndex}
                aria-haspopup="dialog"
                aria-label={preview?.skin.name ? `${label} · ${preview.skin.name}` : label}
                onClick={event => {
                    if (!preview) return
                    event.currentTarget.focus({ preventScroll: true })
                    onSelect(preview.skin)
                }}
            >
                {preview && <CanvasImage source={preview.canvas} className="home-skin-waterfall__preview" />}
            </button>
        </div>
    )
})

export function HomeSkinWaterfall({ current }: { current: LangData }) {
    const data = current.home.skinWaterfall
    const navigate = useNavigate()
    const sectionRef = useRef<HTMLElement>(null)
    const stageRef = useRef<HTMLDivElement>(null)
    const dialogRef = useRef<HTMLDialogElement>(null)
    const [previews, setPreviews] = useState<(PreparedSkin | undefined)[]>([])
    const [selected, setSelected] = useState<WaterfallSkin | null>(null)
    const [nearby, setNearby] = useState(() => typeof IntersectionObserver === 'undefined')

    useEffect(() => {
        const section = sectionRef.current
        if (!section) return
        const controller = new AbortController()
        const { signal } = controller
        const loadSkins = async () => {
            const items = await fetchDiscoveryItems(signal).catch(() => [])
            const publicSkins = new Map<string, WaterfallSkin>()
            for (const item of items) {
                if (item.is_public && !publicSkins.has(item.result)) publicSkins.set(item.result, item)
                if (publicSkins.size === columnCount * cardsPerColumn) break
            }

            // Both loop copies use the same finished canvas. Keep slow or failed skins in their own slots.
            const prepared = new Array<PreparedSkin | undefined>(publicSkins.size)
            const pending = [...publicSkins.values()].entries()
            const prepare = async () => {
                for (const [index, skin] of pending) {
                    if (signal.aborted) return
                    const canvas = await Skin2D(skin.result, { scale: 5 }).catch(() => null)
                    if (signal.aborted) return
                    if (canvas) {
                        prepared[index] = { skin, canvas }
                        setPreviews([...prepared])
                    }
                }
            }
            await Promise.all(Array.from({ length: Math.min(4, publicSkins.size) }, prepare))
        }

        if (typeof IntersectionObserver === 'undefined') {
            void loadSkins()
            return () => controller.abort()
        }
        const root = section.closest('.overflow-y-auto')
        const preloadObserver = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return
            preloadObserver.disconnect()
            void loadSkins()
        }, { root, rootMargin: '1400px 0px' })
        const observer = new IntersectionObserver(([entry]) => {
            setNearby(entry.isIntersecting)
        }, { root, rootMargin: '180px 0px' })
        preloadObserver.observe(section)
        observer.observe(section)
        return () => {
            preloadObserver.disconnect()
            observer.disconnect()
            controller.abort()
        }
    }, [])

    useEffect(() => {
        const stage = stageRef.current
        if (!stage || typeof IntersectionObserver === 'undefined') return

        // Only give previews that are visibly inside the moving field a tab stop.
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                (entry.target as HTMLButtonElement).tabIndex = entry.intersectionRatio >= 0.55 ? 0 : -1
            }
        }, { threshold: 0.55, rootMargin: '-28px' })
        stage.querySelectorAll('button').forEach(button => observer.observe(button))
        return () => observer.disconnect()
    }, [])

    const selectSkin = useCallback((skin: WaterfallSkin) => {
        dialogRef.current?.showModal()
        setSelected(skin)
    }, [])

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
                aria-hidden={!previews.length || undefined}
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
                                            {cards.map(index => (
                                                <WaterfallCard
                                                    key={index}
                                                    example={examples[index % examples.length]}
                                                    preview={previews.length ? previews[index % previews.length] : undefined}
                                                    label={data.preview}
                                                    tabIndex={typeof IntersectionObserver === 'undefined' && copy === 0 ? 0 : -1}
                                                    onSelect={selectSkin}
                                                />
                                            ))}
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

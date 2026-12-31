import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Icon } from '@iconify/react'
import { createViewport as createDogViewport, type DogConfig } from '@entropydrop/voxel-pet/dog'
import { createViewport as createCatViewport, type CatConfig } from '@entropydrop/voxel-pet/cat'
import type { ExpressionId, ExpressionOptionTuple, StageTheme, WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import { formatPetTemplate, type PetLocale } from './petLocaleHelpers'
import type { PetSpecies } from '../../utils/petRoute'
import { PetActionBar, type PetMotion, type PetOptionTuple } from './PetActionBar'
import { usePetFeedback } from './usePetFeedback'

export type PetConfigUnion = DogConfig | CatConfig

interface PetViewportStageProps {
    species: PetSpecies
    petT: PetLocale
    pet: PetConfigUnion
    historyTools: ReactNode
    shoulderHeightCmValue: number | null
    hasAccessory: boolean
    backdrop: StageTheme
    showGrid: boolean
    trueScale: boolean
    motion: PetMotion
    activeExpression: ExpressionId
    animationOptions: ReadonlyArray<PetOptionTuple>
    expressionOptions: ReadonlyArray<ExpressionOptionTuple>
    getIconMarkup: (symbol: string) => string
    viewportRef: RefObject<WorkshopHandle<PetConfigUnion> | null>
    onRenderError: () => void
    onCycleBackdrop: () => void
    onToggleGrid: () => void
    onToggleTrueScale: () => void
    onSelectAnimation: (id: string) => void
    onSelectExpression: (id: ExpressionId) => void
}

type RenderErrorKind = 'webgl' | 'contextLost' | null

export function PetViewportStage({
    species,
    petT,
    pet,
    historyTools,
    shoulderHeightCmValue,
    hasAccessory,
    backdrop,
    showGrid,
    trueScale,
    motion,
    activeExpression,
    animationOptions,
    expressionOptions,
    getIconMarkup,
    viewportRef,
    onRenderError,
    onCycleBackdrop,
    onToggleGrid,
    onToggleTrueScale,
    onSelectAnimation,
    onSelectExpression,
}: PetViewportStageProps) {
    const uid = useId()
    const canvasId = `${uid}-viewport`
    const helpId = `${uid}-viewport-help`
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const { onGesture, feedback } = usePetFeedback()
    const axisXRef = useRef<SVGPathElement>(null)
    const axisYRef = useRef<SVGPathElement>(null)
    const axisZRef = useRef<SVGPathElement>(null)

    const [neckView, setNeckView] = useState(false)
    const [renderError, setRenderError] = useState<RenderErrorKind>(null)
    const [playback, setPlayback] = useState<{ motion: string, face: ExpressionId, ready: boolean } | null>(null)

    const reportFailure = useEffectEvent(onRenderError)
    useEffect(() => { if (renderError) reportFailure() }, [renderError])

    const activeAnimation = motion.playing ? motion.id : 'none'
    const initialSettings = useEffectEvent(() => ({
        pet, backdrop, showGrid, trueScale, activeAnimation, activeExpression,
    }))

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        let cancelled = false
        let handle: WorkshopHandle<PetConfigUnion> | null = null
        let lastAzimuth: number | undefined
        let lastElevation: number | undefined
        const drawAxes = (azimuth: number, elevation: number) => {
            if (cancelled || (azimuth === lastAzimuth && elevation === lastElevation)) return
            lastAzimuth = azimuth
            lastElevation = elevation
            const sinA = Math.sin(azimuth)
            const cosA = Math.cos(azimuth)
            const sinE = Math.sin(elevation)
            const cosE = Math.cos(elevation)
            const axes: ReadonlyArray<[SVGPathElement | null, number, number]> = [
                [axisXRef.current, cosA, -sinA * sinE],
                [axisYRef.current, 0, cosE],
                [axisZRef.current, -sinA, -cosA * sinE],
            ]
            for (const [el, x, y] of axes) {
                el?.setAttribute('d', `M24 24L${24 + 17 * x} ${24 - 17 * y}`)
            }
        }

        // Skip StrictMode's throwaway mount. Reopening the same canvas with the
        // previous renderer's pixel-store flags can break 3D texture uploads.
        queueMicrotask(() => {
            if (cancelled) return
            const initial = initialSettings()
            const create = species === 'cat' ? createCatViewport : createDogViewport
            handle = create(canvas, {
                initialAnimation: initial.activeAnimation,
                interactive: true,
                onGesture,
                onPlayback: (motion, face, ready) => {
                    if (!cancelled) setPlayback({ motion, face, ready })
                },
                onZoom() {},
                onCamera: drawAxes,
                onError: message => {
                    if (!cancelled) setRenderError(message ? 'contextLost' : null)
                },
                onNeckView: enabled => { if (!cancelled) setNeckView(enabled) },
            })
            viewportRef.current = handle
            if (!handle) {
                setRenderError('webgl')
                return
            }
            handle.setBackdrop(initial.backdrop)
            handle.toggleGrid(initial.showGrid)
            if (species === 'dog' && initial.trueScale) handle.toggleScale(true)
            handle.setExpression(initial.activeExpression)
            handle.update(initial.pet)
        })

        return () => {
            cancelled = true
            viewportRef.current = null
            handle?.dispose()
            // Renderer disposal frees GPU objects but Chrome retains the context
            // until GC. Release only discarded canvases, never a StrictMode remount.
            if (handle && !canvas.isConnected && typeof WebGL2RenderingContext !== 'undefined') {
                const gl = canvas.getContext('webgl2')
                if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
            }
        }
    }, [species, viewportRef, onGesture])

    useEffect(() => {
        const handle = viewportRef.current
        if (!handle) return
        const rafId = requestAnimationFrame(() => {
            handle.update(pet)
        })
        return () => cancelAnimationFrame(rafId)
    }, [pet, viewportRef])

    useEffect(() => {
        viewportRef.current?.setBackdrop(backdrop)
    }, [backdrop, viewportRef])

    useEffect(() => {
        viewportRef.current?.toggleGrid(showGrid)
    }, [showGrid, viewportRef])

    useEffect(() => {
        if (species === 'dog') {
            viewportRef.current?.toggleScale(trueScale)
        }
    }, [species, trueScale, viewportRef])

    useEffect(() => {
        viewportRef.current?.setAnimation(activeAnimation)
    }, [activeAnimation, viewportRef])

    useEffect(() => {
        viewportRef.current?.setExpression(activeExpression)
    }, [activeExpression, viewportRef])

    const controlsDisabled = renderError !== null
    const automatic = activeAnimation === 'auto'
    const showPair = playback && !controlsDisabled && !neckView && motion.playing &&
        (automatic || (activeExpression === 'auto' && playback.face !== 'normal'))
    const backdropLabel = petT.viewport.backdrops[backdrop]
    const canvasAriaLabel = formatPetTemplate(petT.viewport.canvasLabel, { name: petT.species[species] })
    const errorMessage = renderError === 'webgl'
        ? petT.viewport.webglUnavailable
        : renderError === 'contextLost'
            ? petT.viewport.contextLost
            : ''

    return (
        <section className="pet-preview-card border border-white/10 bg-[#0d0d0f] overflow-hidden">
            <div className="pet-stage" data-backdrop={backdrop} data-motion={playback?.motion} data-expression={playback?.face}>
                <canvas
                    id={canvasId}
                    ref={canvasRef}
                    tabIndex={renderError === 'webgl' ? undefined : 0}
                    aria-label={canvasAriaLabel}
                    aria-describedby={renderError === 'webgl' ? undefined : helpId}
                    className="pet-stage-canvas"
                >
                    {petT.viewport.helpKeyboard}
                </canvas>
                {feedback}

                {renderError !== 'webgl' && <span id={helpId} hidden>{petT.viewport.helpKeyboard}</span>}

                {/* Top stage overlay */}
                <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
                    {historyTools}
                    <h2 className="pet-stage-title m-0 inline-flex items-center gap-1.5 border border-black/30 bg-[#0d0d0f]/75 px-2.5 py-1 text-xs font-semibold text-white/95 backdrop-blur-sm">
                        <Icon icon="pixelarticons:frame" aria-hidden="true" className="text-[#a6df7a] text-sm" />
                        <span>{petT.viewport.title}</span>
                    </h2>

                    <div className="pet-stage-actions pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
                        {hasAccessory && (
                            <button
                                type="button"
                                aria-pressed={neckView}
                                title={petT.viewport.neckView}
                                disabled={controlsDisabled}
                                onClick={() => viewportRef.current?.toggleNeck()}
                                className="pet-stage-btn"
                            >
                                <Icon icon="pixelarticons:search" aria-hidden="true" className="text-xs" />
                                <span>{petT.viewport.neckView}</span>
                            </button>
                        )}
                        {species === 'dog' && (
                            <button
                                type="button"
                                aria-pressed={trueScale}
                                disabled={controlsDisabled}
                                title={petT.viewport.trueScaleTitle}
                                onClick={onToggleTrueScale}
                                className="pet-stage-btn"
                            >
                                <Icon icon="pixelarticons:scale" aria-hidden="true" className="text-xs" />
                                <span>{petT.viewport.trueScale}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={controlsDisabled}
                            title={petT.viewport.backdropTitle}
                            onClick={onCycleBackdrop}
                            className="pet-stage-btn"
                        >
                            <Icon icon="pixelarticons:image" aria-hidden="true" className="text-xs" />
                            <span>{backdropLabel}</span>
                        </button>
                        <button
                            type="button"
                            aria-pressed={showGrid}
                            disabled={controlsDisabled}
                            title={petT.viewport.gridTitle}
                            onClick={onToggleGrid}
                            className="pet-stage-btn"
                        >
                            <Icon icon="pixelarticons:grid" aria-hidden="true" className="text-xs" />
                            <span>{petT.viewport.grid}</span>
                        </button>
                    </div>
                </div>

                {/* Bottom stage overlay */}
                <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-center gap-2">
                    {shoulderHeightCmValue !== null && (
                        <span className="shrink-0 border border-white/15 bg-[#0d0d0f]/80 px-2.5 py-1 text-xs text-white">
                            {formatPetTemplate(petT.viewport.shoulderHeight, { cm: shoulderHeightCmValue })}
                        </span>
                    )}
                    {showPair && (
                        <span className="pet-stage-reaction inline-flex min-w-0 items-center gap-1.5 border border-white/15 bg-[#0d0d0f]/80 px-2.5 py-1 text-xs text-white">
                            <Icon icon={playback.ready ? 'pixelarticons:heart' : 'pixelarticons:play'} className="shrink-0 text-[#a6df7a]" aria-hidden="true" />
                            <span className="truncate">
                                {playback.ready ? petT.viewport.tapPet : [
                                    petT[species].animations[playback.motion],
                                    playback.face !== 'normal' && petT.expressions.items[playback.face],
                                ].filter(Boolean).join(' · ')}
                            </span>
                        </span>
                    )}
                    <span className="pet-axes shrink-0" aria-hidden="true">
                        <svg viewBox="0 0 48 48" fill="none" strokeWidth="1.8" strokeLinecap="round">
                            <path ref={axisXRef} stroke="#ffbe8a" d="M24 24L38 20" />
                            <path ref={axisYRef} stroke="#b9f3a3" d="M24 24L24 8" />
                            <path ref={axisZRef} stroke="#9be7f2" d="M24 24L12 30" />
                            <circle cx="24" cy="24" r="1.8" fill="#e5faf7" />
                        </svg>
                    </span>
                </div>

                {/* WebGL error / fallback banner */}
                {renderError && (
                    <div
                        role="alert"
                        className="absolute inset-x-4 top-1/2 -translate-y-1/2 z-20 mx-auto max-w-md border border-amber-400/45 bg-[#0d0d0f]/95 px-4 py-3 text-center text-xs leading-relaxed text-amber-100 shadow-2xl"
                    >
                        <div className="flex items-center justify-center gap-2 mb-1 text-amber-300 font-semibold">
                            <Icon icon="pixelarticons:warning-box" aria-hidden="true" className="text-base" />
                            <span>{petT.viewport.title}</span>
                        </div>
                        <p className="m-0">{errorMessage}</p>
                    </div>
                )}
            </div>

            <div className="pet-preview-controls">
                <PetActionBar
                    species={species}
                    petT={petT}
                    canvasId={canvasId}
                    animationOptions={animationOptions}
                    expressionOptions={expressionOptions}
                    motion={motion}
                    activeExpression={activeExpression}
                    disabled={controlsDisabled}
                    getIconMarkup={getIconMarkup}
                    onSelectAnimation={onSelectAnimation}
                    onSelectExpression={onSelectExpression}
                />
            </div>
        </section>
    )
}

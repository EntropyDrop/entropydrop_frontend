import { track } from '../../utils/analytics'
import { Link, useNavigate } from 'react-router-dom'
import { speciesPath } from '../../utils/petRoute'
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@iconify/react'
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'
import { EXPRESSION_OPTIONS, type ExpressionId, type FrozenPose, type WorkshopHandle } from '@entropydrop/voxel-pet/workshop'
import type { PaperSource } from '../figure/petPaper/types'
import type { LangData } from '../../constants/lang'
import { SkinPreviewStars } from '../../components/SkinPreviewStars'
import { readLocal, removeLocal, savePreference } from '../../utils/browserStorage'
import { PetActionBar } from '../pet/PetActionBar'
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

function restoreView(handle: WorkshopHandle<PetConfigUnion>) {
    try {
        const view = JSON.parse(readLocal(viewKey) || 'null')
        if (view && [view.azimuth, view.elevation, view.zoom].every(Number.isFinite)
            && view.elevation >= -.12 && view.elevation <= 1.24 && view.zoom > 0) {
            handle.setCamera(view.azimuth, view.elevation, view.zoom)
        }
    } catch { removeLocal(viewKey) }
}

export function LivePet({ design, current, children, action, topLeftTool, paper, print = false, busy, initialPose, onConfirm, onReady }: {
    design: Pick<CloudPet, 'name' | 'species' | 'config'>
    current: LangData
    children?: ReactNode
    action?: ReactNode
    topLeftTool?: ReactNode
    paper?: PaperSource
    print?: boolean
    busy?: boolean
    initialPose?: FrozenPose
    onConfirm?: (pose: FrozenPose) => void
    onReady?: () => void
}) {
    const { species, config } = design
    const navigate = useNavigate()
    const t = current.petPaper
    const [pose, setPose] = useState(initialPose)
    const canvasId = useId()
    const help = useId()
    const confirmationId = useId()
    const trigger = useRef<HTMLButtonElement>(null)
    const [printing, setPrinting] = useState(print)
    const canvas = useRef<HTMLCanvasElement>(null)
    const { onGesture, feedback } = usePetFeedback()
    const viewport = useRef<WorkshopHandle<PetConfigUnion> | null>(null)
    const [motion, setMotion] = useState(initialPose?.motion ?? 'auto')
    const [expression, setExpression] = useState<ExpressionId>(() =>
        EXPRESSION_OPTIONS.find(([id]) => id === initialPose?.face.mode)?.[0] ?? 'auto')
    const reportReady = useEffectEvent(() => onReady?.())
    const initialPlayback = useEffectEvent(() => ({ motion, expression }))
    const [failed, setFailed] = useState(false)
    const engine = species === 'dog' ? dog : cat
    const labels: Readonly<Record<string, string>> = {
        ...current.pet[species].animations, auto: current.pet.expressions.items.auto, none: current.petLibrary.still,
    }
    const animationOptions = engine.ANIMATION_OPTIONS.filter(([id]) => id !== 'grab' && id !== 'none')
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
            const playback = initialPlayback()
            const handle: WorkshopHandle<PetConfigUnion> | null = engine.createViewport(element, {
                ...callbacks, initialAnimation: playback.motion, interactive: true, onGesture,
                onError: message => setFailed(!!message),
            })
            viewport.current = handle
            if (!handle) return setFailed(true)
            handle.toggleGrid(false)
            handle.setBackdrop('dark')
            handle.setExpression(playback.expression)
            handle.update(config)
            if (initialPose) {
                if (!handle.restorePose(initialPose)) setFailed(true)
            } else {
                restoreView(handle)
                reportReady()
            }
            window.addEventListener('pagehide', rememberView)
        })
        return () => {
            cancelled = true
            window.removeEventListener('pagehide', rememberView)
            rememberView()
            release(element, viewport.current)
            viewport.current = null
        }
    }, [engine, config, onGesture, initialPose])
    useEffect(() => {
        if (failed) track('pet_preview_failed', { species, source: 'preview' })
    }, [failed, species])
    function play(id: string) {
        track('pet_motion', { species, motion: id, source: 'preview' })
        setMotion(id)
        viewport.current?.setAnimation(id)
    }
    function express(id: ExpressionId) {
        track('pet_expression', { species, expression: id, source: 'preview' })
        setExpression(id)
        viewport.current?.setExpression(id)
    }
    function freeze(time?: number) {
        const handle = viewport.current
        if (!handle) return
        if (time !== undefined) handle.seekPose(time)
        const snapshot = handle.freezePose()
        if (snapshot) setPose(snapshot)
    }
    function confirm(toPrint = printing) {
        const snapshot = viewport.current?.freezePose()
        if (!snapshot || !paper) return
        if (onConfirm) onConfirm(snapshot)
        else navigate(toPrint ? '/figure/3dprint/pet' : '/figure/origami/pet', { state: { paper: { source: paper, pose: snapshot } } })
    }
    function openPose(button: HTMLButtonElement, toPrint: boolean) {
        trigger.current = button
        setPrinting(toPrint)
        // Only the dedicated pose editor needs a timeline. In the main
        // preview, the popover owns the pause, including light dismissal.
        if (initialPose) return freeze()
        if ('popover' in HTMLElement.prototype || !viewport.current?.freezePose()) return
        if (window.confirm(toPrint ? current.petPrint.prompt : t.prompt)) confirm(toPrint)
        else viewport.current.resumePose()
    }
    const motionLabel = pose && (labels[pose.motion] || labels[motion] || pose.motion)
    return <div className={'vp-stage skin-preview-background vp-' + species} data-frozen={!!pose}>
        <SkinPreviewStars />
        <canvas id={canvasId} tabIndex={failed ? -1 : 0} aria-label={design.name + ' · ' + current.pet.viewport.title}
            aria-describedby={help} ref={canvas} />
        {feedback}
        <span id={help} hidden>{current.pet.viewport.helpKeyboard}</span>
        {!pose && children}
        {topLeftTool && <div className="vp-view-tools">{topLeftTool}</div>}
        {failed ? <span className="vp-preview-error" role="status">{current.mcmodal.previewUnavailable}</span> : <>
            {!topLeftTool && <div className="vp-view-tools">
                <button type="button" aria-label={current.headSymmetry.resetView} title={current.headSymmetry.resetView}
                    onClick={() => viewport.current?.reset()}>
                    <Icon icon="pixelarticons:reload" aria-hidden="true" />
                </button>
            </div>}
            {pose ? <div className="vp-pose">
                <div className="vp-pose-time">
                    <span>{motionLabel}</span>
                    {pose.duration > 0 && <>
                        <button type="button" className="vp-btn vp-icon" disabled={pose.time <= 0}
                            aria-label={t.previous} onClick={() => freeze(Math.max(0, pose.time - 1 / 30))}>
                            <Icon icon="pixelarticons:chevron-left" aria-hidden="true" />
                        </button>
                        <input type="range" aria-label={t.time} min={0} max={pose.duration} step={0.001}
                            value={pose.time} onChange={e => freeze(e.currentTarget.valueAsNumber)} />
                        <button type="button" className="vp-btn vp-icon" disabled={pose.time >= pose.duration}
                            aria-label={t.next} onClick={() => freeze(Math.min(pose.duration, pose.time + 1 / 30))}>
                            <Icon icon="pixelarticons:chevron-right" aria-hidden="true" />
                        </button>
                        <output>{pose.time.toFixed(2)}s</output>
                    </>}
                </div>
                <button className="vp-btn" type="button" onClick={() => {
                    viewport.current?.resumePose()
                    setPose(undefined)
                }}>
                    <Icon icon="pixelarticons:play" aria-hidden="true" />{t.resume}
                </button>
                <button className="vp-btn vp-main vp-confirm-pose" type="button" disabled={busy} onClick={() => confirm()}>
                    <Icon icon="pixelarticons:check" aria-hidden="true" />{t.confirm}
                </button>
            </div> : <div className="vp-stage-controls">
                <div className="vp-motion">
                    <PetActionBar species={species} petT={current.pet} canvasId={canvasId} disabled={!!busy}
                        getIconMarkup={engine.icon}
                        animationOptions={[['none', current.petLibrary.still, 'anim-pause'], ...animationOptions]}
                        expressionOptions={EXPRESSION_OPTIONS} motion={{ id: motion, playing: true }}
                        activeExpression={expression} onSelectAnimation={play} onSelectExpression={express} />
                </div>
                <div className="vp-stage-actions">
                    {paper && <div className="vp-make">
                        {(!initialPose || !print) && <button type="button" className="vp-btn vp-paper" disabled={busy}
                            popoverTarget={initialPose ? undefined : confirmationId} onClick={e => openPose(e.currentTarget, false)}>
                            <Icon icon="pixelarticons:scissors" aria-hidden="true" />{current.figureOrigami.title}
                        </button>}
                        {(!initialPose || print) && <button type="button" className="vp-btn vp-paper vp-print" disabled={busy}
                            popoverTarget={initialPose ? undefined : confirmationId} onClick={e => openPose(e.currentTarget, true)}>
                            <Icon icon="pixelarticons:box" aria-hidden="true" />{current.figurePrint.title}
                        </button>}
                    </div>}
                    {paper && !initialPose && <div className="vp-paper-confirm" id={confirmationId}
                        popover="auto" role="dialog" aria-labelledby={confirmationId + '-label'}
                        onBeforeToggle={event => {
                            if (event.newState === 'closed') viewport.current?.resumePose()
                            else if (!viewport.current?.freezePose()) event.preventDefault()
                        }}>
                        <p id={confirmationId + '-label'}>{printing ? current.petPrint.prompt : t.prompt}</p>
                        <div>
                            <button type="button" className="vp-btn" popoverTarget={confirmationId} popoverTargetAction="hide"
                                onClick={() => trigger.current?.focus({ preventScroll: true })}>{current.modal.cancel}</button>
                            <button type="button" className="vp-btn vp-main vp-confirm-pose" disabled={busy} onClick={() => confirm()}>
                                {current.modal.confirm}
                            </button>
                        </div>
                    </div>}
                    {action}
                </div>
            </div>}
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

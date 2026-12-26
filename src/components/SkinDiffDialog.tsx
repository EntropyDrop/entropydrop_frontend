import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import type { SkinModalItem } from '../types/log'
import { loadSkinSnapshot } from './utils'
import {
    compareSkins, summarizeChanges, type BodyFilter, type LayerFilter, type SkinChange, type SkinSnapshot,
} from '../utils/skinDiff'
import { type SkinFaceName } from '../utils/skinSymmetry'
import {
    CHANGE_COLORS, FACE_ANGLES, drawSkinView, makeSkinAtlas, pickSkinTexel,
    type Angle,
} from '../utils/skinDiffRenderer'

export type SavedSkin = Pick<SkinModalItem, 'id' | 'name' | 'result'>
type SavedPair = { before: SavedSkin, after: SavedSkin }
type Snapshots = { before: SkinSnapshot, after: SkinSnapshot }
type Comparison = ({ type: 'derived' } & SavedPair) | ({ type: 'edit', saved: boolean } & Snapshots)
type DialogProps = { current: LangData, comparison: Comparison, onClose: () => void }

export function DerivedSkinDiffButton({ current, before, after, compact }: SavedPair & { current: LangData, compact?: boolean }) {
    const [open, setOpen] = useState(false)
    if (!before.result || !after.result || !before.id || !after.id || before.id === after.id) return null
    const t = current.skinDiff
    return <>
        <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${compact ? t.compare : t.button} · ${after.name || after.id}`}
            title={t.button}
            onClick={() => setOpen(true)}
            className={`skin-diff-trigger inline-flex shrink-0 items-center justify-center gap-1 border border-[#84c96b]/40 bg-[#3c8527]/15 text-[#b7f29d] hover:bg-[#3c8527]/35 cursor-pointer ${current.fontClass} ${compact ? 'min-h-7 px-1.5 text-[10px]' : 'min-h-8 px-2 text-[11px]'}`}
        >
            <Icon icon="pixelarticons:git-branch" aria-hidden="true" className="text-sm" />
            {compact ? t.compare : t.button}
        </button>
        {open && <SkinDiffDialog current={current} comparison={{ type: 'derived', before, after }} onClose={() => setOpen(false)} />}
    </>
}

export function SkinDiffDialog({ current, comparison, onClose }: DialogProps) {
    const dialog = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    const t = current.skinDiff
    useLayoutEffect(() => {
        const element = dialog.current!
        element.showModal()
        return () => { if (element.open) element.close() }
    }, [])

    return (
        <dialog
            ref={dialog}
            aria-labelledby={titleId}
            {...{ closedby: 'any' }}
            onClose={e => {
                // Ignore a queued close from React StrictMode's setup/cleanup cycle.
                if (!e.currentTarget.open) onClose()
            }}
            className={`skin-diff-dialog m-auto w-[calc(100%-1rem)] max-w-[960px] max-h-[94dvh] overflow-y-auto custom-scrollbar border border-white/20 bg-[#141715] text-white shadow-2xl p-0 ${current.fontClass}`}
        >
            <header className="sticky top-0 z-10 flex items-center gap-3 bg-[#141715] border-b border-white/10 p-3 sm:px-5">
                <Icon icon="pixelarticons:git-branch" className="shrink-0 text-xl text-[#9ce77c]" aria-hidden="true" />
                <div className="min-w-0 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                    <h1 id={titleId} className="text-base leading-tight font-semibold shrink-0">{comparison.type === 'edit' ? t.unsaved : t.derivedTitle}</h1>
                    {comparison.type === 'derived' && (
                        <div className="min-w-0 flex items-center gap-2 text-xs text-white/70">
                            <span className="truncate">{comparison.before.name || comparison.before.id}</span>
                            <Icon icon="pixelarticons:arrow-right" className="shrink-0 text-[#9ce77c]" aria-hidden="true" />
                            <span className="truncate">{comparison.after.name || comparison.after.id}</span>
                        </div>
                    )}
                </div>
                <form method="dialog" className="ml-auto">
                    <button autoFocus type="submit" aria-label={current.headSymmetry.close}
                        className="grid place-items-center size-9 border border-white/15 bg-white/5 hover:bg-white/15 text-white/85 cursor-pointer">
                        <Icon icon="pixelarticons:close" aria-hidden="true" />
                    </button>
                </form>
            </header>
            {comparison.type === 'edit'
                ? <ComparisonView {...comparison} current={current} beforeTitle={comparison.saved ? t.saved : t.original} afterTitle={t.current} />
                : <SavedComparison key={JSON.stringify([comparison.before.result, comparison.after.result])} {...comparison} current={current} />}
        </dialog>
    )
}

function SavedComparison({ before, after, current }: SavedPair & { current: LangData }) {
    const [pair, setPair] = useState<Snapshots | null>(null)
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        let active = true
        Promise.all([loadSkinSnapshot(before.result), loadSkinSnapshot(after.result)]).then(([before, after]) => {
            if (active) setPair({ before, after })
        }).catch(() => { if (active) setFailed(true) })
        return () => { active = false }
    }, [before.result, after.result, attempt])

    if (pair) return <ComparisonView {...pair} current={current} beforeTitle={current.skinDiff.original} afterTitle={current.skinDiff.derived} />
    return (
        <div className="min-h-[45dvh] p-4 flex gap-3 items-center justify-center text-sm text-white/80">
            {failed ? <>
                <p role="alert">{current.skinDiff.loadFailed}</p>
                <button type="button" className="text-[#b7f29d] underline cursor-pointer"
                    onClick={() => { setFailed(false); setAttempt(value => value + 1) }}>{current.figurePrint.retry}</button>
            </> : <><Icon icon="pixelarticons:reload" className="motion-safe:animate-spin" aria-hidden="true" /><span role="status">{current.mcmodal.loading}</span></>}
        </div>
    )
}

const faces = Object.keys(FACE_ANGLES) as SkinFaceName[]
const panels = ['before', 'diff', 'after'] as const
const kinds = ['added', 'modified', 'removed'] as const
const symbols = { added: '+', modified: '◆', removed: '−' }
const button = 'skin-diff-option flex items-center justify-center gap-1.5 min-h-8 border px-2 sm:px-3 cursor-pointer'

function PixelColor({ pixels, index }: { pixels: Uint8ClampedArray, index: number }) {
    const rgba = pixels.subarray(index * 4, index * 4 + 4)
    const color = '#' + Array.from(rgba, value => value.toString(16).padStart(2, '0')).join('').toUpperCase()
    return <span className="inline-flex gap-1 items-center font-mono">
        <span className="inline-block size-3.5 border border-white/40" style={{ backgroundColor: color }} />
        {color}
    </span>
}

function initialAngle(counts: Record<SkinFaceName, number>): Angle {
    const main = faces.reduce((best, face) => counts[face] > counts[best] ? face : best, 'front')
    const side = counts.left >= counts.right ? 1 : -1
    const pitch = counts.bottom > counts.top ? -12 : 12
    if (main === 'top' || main === 'bottom') return { yaw: 16, pitch: main === 'top' ? 55 : -55 }
    if (main === 'left' || main === 'right') return { yaw: 65 * side, pitch }
    return { yaw: (main === 'front' ? 22 : 158) * side, pitch }
}

function ComparisonView({ before, after, beforeTitle, afterTitle, current }: Snapshots & {
    beforeTitle: string, afterTitle: string, current: LangData
}) {
    const t = current.skinDiff
    const [panel, setPanel] = useState<typeof panels[number]>('diff')
    const [part, setPart] = useState<BodyFilter>('all')
    const [layer, setLayer] = useState<LayerFilter>('all')
    const [angle, setAngle] = useState<Angle | null>(null)
    const [cursor, setCursor] = useState<number | null>(null)
    const { changes, original } = useMemo(() => compareSkins(before, after), [before, after])
    const aligned = useMemo(() => ({ pixels: original, slim: after.slim }), [original, after.slim])
    const { byFace, byPart, byKind, byLayer, visible } = useMemo(
        () => summarizeChanges(changes, layer, part), [changes, layer, part],
    )
    const marker = cursor === null ? undefined : visible[cursor]
    const view = marker ? FACE_ANGLES[marker.face] : angle ?? initialAngle(byFace)
    const labels = { before: beforeTitle, diff: t.diff, after: afterTitle }
    const layers = { all: t.allLayers, base: current.edit.pickerInnerLayer, overlay: current.edit.pickerOuterLayer }
    const modelName = (skin: SkinSnapshot) => skin.slim ? current.edit.slimMode : current.edit.strongMode
    const partName = (key: BodyFilter) => key === 'all' ? t.full : current.figurePrint.parts[key === 'body' ? 'torso' : key]
    const resetView = <button type="button" className={button} aria-label={current.headSymmetry.resetView}
        title={current.headSymmetry.resetView} onClick={() => setAngle(null)}>
        <Icon icon="pixelarticons:reload" aria-hidden="true" className="text-sm" />
    </button>
    return <>
        <div className="flex max-sm:flex-col flex-wrap items-center justify-between gap-2 p-2.5 sm:px-5 text-xs" title={t.pixels}>
            <div role="group" aria-label={t.allLayers} className="max-sm:w-full grid grid-cols-3 sm:flex gap-1">
                {(['all', 'base', 'overlay'] as const).map(key =>
                    <button key={key} type="button" className={`${button} max-sm:flex-wrap max-sm:gap-1`} aria-pressed={layer === key}
                        onClick={() => { setLayer(key); setCursor(null) }}>
                        {layers[key]} <span className="font-mono text-[11px]">{byLayer[key]}</span>
                    </button>)}
            </div>
            <div role="status" className="flex flex-wrap justify-center items-center gap-2 sm:gap-4">
                {before.slim !== after.slim && <span className="text-sky-200">{modelName(before)} → {modelName(after)}</span>}
                {visible.length === 0 ? <span className="text-white/80">
                    {changes.length > 0 && `${partName(part)} · ${layers[layer]} · `}{t.unchanged}
                </span> : kinds.map(kind =>
                    <span key={kind} className="flex items-center gap-1">
                        <span aria-hidden="true" style={{ color: CHANGE_COLORS[kind] }} className="font-bold">{symbols[kind]}</span>
                        {t[kind]} <strong className="font-mono" style={{ color: CHANGE_COLORS[kind] }}>{byKind[kind]}</strong>
                    </span>)}
            </div>
        </div>

        <div role="group" aria-label={t.compare} className="sm:hidden flex gap-1 px-2.5 pb-2.5 text-xs">
            {panels.map(key => <button key={key} type="button" className={`${button} flex-1 max-sm:px-1`} aria-pressed={key === panel}
                onClick={() => setPanel(key)}>{labels[key]}</button>)}
            {!marker && resetView}
        </div>
        <div className="skin-diff-stage grid sm:grid-cols-3 select-none">
            {panels.map(key => (
                <figure key={key} className={`${panel === key ? 'flex' : 'hidden sm:flex'} flex-col min-w-0 min-h-0 ${key === 'diff' ? 'skin-diff-center' : ''}`}>
                    <figcaption className="hidden sm:block text-center text-xs pt-3 text-white/85">{labels[key]}</figcaption>
                    <SkinCanvas skin={key === 'before' ? (marker ? aligned : before) : after} label={labels[key]} angle={view}
                        part={marker?.part ?? part} layer={marker?.layer ?? layer} marker={marker}
                        onRotate={setAngle} onInspect={setCursor} highlights={key === 'diff' ? visible : undefined} />
                    {!marker && <span className="sm:hidden text-center text-[10px] text-white/70 mb-1.5 px-12">
                        {key === 'diff' && visible.length ? t.pick : t.drag}
                    </span>}
                </figure>
            ))}
        </div>

        {marker && cursor !== null ? (
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-y border-white/10 p-2.5 sm:px-5 text-xs bg-black/20">
                <div role="status" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                    <span>{partName(marker.part)} · {current.headSymmetry.faces[marker.face]} · {layers[marker.layer]}</span>
                    <span className="font-mono">UV ({marker.index % 64}, {Math.floor(marker.index / 64)})</span>
                    <span style={{ color: CHANGE_COLORS[marker.kind] }}>{t[marker.kind]}</span>
                    <span className="flex gap-2 items-center">
                        <span className="sr-only">{beforeTitle}</span><PixelColor pixels={original} index={marker.index} />
                        <span aria-hidden="true">→</span>
                        <span className="sr-only">{afterTitle}</span><PixelColor pixels={after.pixels} index={marker.index} />
                    </span>
                </div>
                <div className="flex items-center justify-center gap-2 flex-auto">
                    <button type="button" className={button} aria-label={t.previous} disabled={cursor === 0}
                        onClick={() => setCursor(cursor - 1)}><Icon icon="pixelarticons:chevron-left" aria-hidden="true" /></button>
                    <span className="font-mono">{cursor + 1} / {visible.length}</span>
                    {visible.length > 1 && <input type="range" min="1" max={visible.length} value={cursor + 1}
                        className="min-w-16 w-20 flex-auto h-8 accent-[#84c96b] cursor-pointer" aria-label={t.inspect}
                        aria-valuetext={`${cursor + 1} / ${visible.length}`}
                        onChange={e => setCursor(e.target.valueAsNumber - 1)} />}
                    <button type="button" className={button} aria-label={t.next} disabled={cursor === visible.length - 1}
                        onClick={() => setCursor(cursor + 1)}><Icon icon="pixelarticons:chevron-right" aria-hidden="true" /></button>
                </div>
            </div>
        ) : (
            <div className="grid grid-cols-6 sm:flex sm:flex-wrap items-stretch justify-center gap-1 border-y border-white/10 p-2.5 text-[11px] bg-black/20">
                <span className="hidden sm:flex flex-col justify-center mr-auto text-white/65 px-2">
                    {t.drag}
                    {visible.length > 0 && <span>{t.pick}</span>}
                </span>
                {faces.map(face =>
                    <button key={face} type="button" className={`${button} max-sm:flex-col max-sm:gap-0 max-sm:px-0.5`} aria-pressed={angle === FACE_ANGLES[face]}
                        onClick={() => setAngle(FACE_ANGLES[face])}>
                        {current.headSymmetry.faces[face]}
                        {byFace[face] > 0 && <span className="text-[#b7f29d] font-mono">{byFace[face]}</span>}
                    </button>)}
                <span className="hidden sm:flex ml-auto">{resetView}</span>
            </div>
        )}
        <footer className="grid grid-cols-4 sm:flex sm:flex-wrap gap-1 p-2.5 sm:p-4 sm:px-5 text-xs">
            {(Object.keys(byPart) as BodyFilter[]).filter(key => key === 'all' || key === part || byPart[key] > 0).map(key =>
                <button key={key} type="button" className={`${button} max-sm:flex-col max-sm:gap-0 max-sm:px-1`} aria-pressed={part === key}
                    onClick={() => { setPart(key); setAngle(null); setCursor(null) }}>
                    {partName(key)}
                    <span className="font-mono text-[11px]">{byPart[key]}</span>
                </button>)}
            {visible.length > 0 && <button type="button" className={`${button} sm:ml-auto max-sm:flex-col max-sm:gap-0 max-sm:px-1`}
                data-active={!!marker} onClick={() => setCursor(marker ? null : 0)}>
                <Icon icon={marker ? 'pixelarticons:arrow-left' : 'pixelarticons:pipette'} aria-hidden="true" className="text-sm" />
                {marker ? t.overview : t.inspect}
            </button>}
        </footer>
    </>
}

function SkinCanvas({ skin, layer, part, angle, label, highlights, marker, onRotate, onInspect }: {
    skin: SkinSnapshot, layer: LayerFilter, part: BodyFilter, angle: Angle, label: string,
    highlights?: SkinChange[], marker?: SkinChange
    onRotate: (angle: Angle) => void, onInspect: (index: number) => void
}) {
    const ref = useRef<HTMLCanvasElement>(null)
    const drag = useRef<{ id: number, x: number, y: number, start: Angle, moved: boolean } | null>(null)
    const atlas = useMemo(() => makeSkinAtlas(skin, layer, highlights), [skin, layer, highlights])
    const draw = useEffectEvent(() => {
        const canvas = ref.current
        if (!canvas?.clientWidth || !canvas.clientHeight) return
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr)
        if (canvas.width !== width) canvas.width = width
        if (canvas.height !== height) canvas.height = height
        drawSkinView(canvas, atlas, part, angle, marker)
    })
    useLayoutEffect(() => { draw() }, [angle, atlas, part, marker])
    useLayoutEffect(() => {
        const observer = new ResizeObserver(() => draw())
        observer.observe(ref.current!)
        return () => observer.disconnect()
    }, [])
    return <canvas ref={ref} role="img" aria-label={label}
        className={`block w-full min-h-0 flex-1 ${marker ? '' : 'cursor-grab active:cursor-grabbing touch-pinch-zoom'}`}
        onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: angle, moved: false }
        }}
        onPointerMove={e => {
            const d = drag.current
            if (!d || d.id !== e.pointerId) return
            const dx = e.clientX - d.x, dy = e.clientY - d.y
            if (!d.moved && Math.hypot(dx, dy) < 4) return
            d.moved = true
            if (!marker) onRotate({
                yaw: d.start.yaw - dx * .85,
                pitch: Math.max(-90, Math.min(90, d.start.pitch + dy * .65)),
            })
        }}
        onPointerUp={e => {
            const d = drag.current
            if (!d || d.id !== e.pointerId || d.moved || !highlights?.length) return
            const canvas = e.currentTarget
            const bounds = canvas.getBoundingClientRect()
            const uv = pickSkinTexel(canvas, (e.clientX - bounds.left) * canvas.width / bounds.width,
                (e.clientY - bounds.top) * canvas.height / bounds.height)
            const index = highlights.findIndex(change => change.index === uv)
            if (index !== -1) onInspect(index)
        }}
        onLostPointerCapture={() => { drag.current = null }}
    />
}

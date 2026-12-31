import { trackPetExport } from '../../petLibrary/metrics'
import type { PetSpecies } from '../../../utils/petRoute'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { FrozenPose } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../../../constants/lang'
import { SkinPreviewStars } from '../../../components/SkinPreviewStars'
import { Dialog } from '../../petLibrary/Dialog'
import { FigureDownloadDialog } from '../print/FigureDownloadDialog'
import { A4_HEIGHT_MM, A4_WIDTH_MM } from '../origami/origamiLayout'
import type { captureParts } from './capture'
import { layoutSheets, renderSheet } from './nets'
import { PaperPreview } from './PaperPreview'
import { downloadPage, printPages, type Page } from './output'

type Props = {
    species: PetSpecies
    current: LangData
    pose: FrozenPose
    model: ReturnType<typeof captureParts>
    name: string
    credit: string
    edit: () => void
}

function useFoldAnimation() {
    const [progress, setProgress] = useState(1)
    const [start, setStart] = useState<number | null>(null)
    useEffect(() => {
        if (start === null) return
        const playbackStart = start
        let frame: number
        function tick(now: number) {
            const value = Math.min(1, Math.max(0, (now - playbackStart) / 7000))
            setProgress(value)
            if (value < 1) frame = requestAnimationFrame(tick)
            else setStart(null)
        }
        frame = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(frame)
    }, [start])
    function seek(value: number) {
        setStart(null)
        setProgress(value)
    }
    const playing = start !== null
    function toggle() {
        setStart(playing ? null : performance.now() - (progress === 1 ? 0 : progress * 7000))
    }
    return { progress, playing, toggle, seek }
}

export function PaperDesk({ species, current, pose, model, name, credit, edit }: Props) {
    const t = current.petPaper
    const figure = current.figureOrigami
    const labels = figure.sheetLabels
    const { parts } = model
    const [selected, setSelected] = useState<number | null>(null)
    const [index, setIndex] = useState(0)
    const [expanded, setExpanded] = useState(false)
    const [failed, setFailed] = useState(false)
    const [busy, setBusy] = useState(false)
    const [pending, setPending] = useState<'print' | 'png' | null>(null)
    const printFrame = useRef<HTMLIFrameElement | null>(null)
    const { progress, playing, toggle, seek } = useFoldAnimation()
    const sheets = useMemo(() => layoutSheets(parts), [parts])
    const pages = useMemo(() => sheets.map((sheet, i) => ({
        sheet, labels: {
            title: [t.title, name, (i + 1) + ' / ' + sheets.length].join('   ·   '),
            cut: labels.cutLine, fold: labels.foldLine, glue: labels.glueTab,
            scale: '10 mm', tip: labels.tipCut + '  ' + t.tip, credit,
        },
    })), [t, name, sheets, labels, credit])
    const page = pages[index]
    function choosePart(id: number | null) {
        setSelected(id)
        if (id !== null) setIndex(Math.max(0, sheets.findIndex(sheet => sheet.partIds.includes(id))))
    }
    function goTo(next: number) {
        setIndex(next)
        setSelected(null)
    }
    useEffect(() => () => printFrame.current?.remove(), [])
    async function output() {
        setPending(null)
        setBusy(true)
        setFailed(false)
        try {
            if (pending === 'print') {
                printFrame.current?.remove()
                printFrame.current = printPages(pages)
            } else await downloadPage(page, index)
            trackPetExport(species, pending === 'print' ? 'paper' : 'png')
        } catch { setFailed(true) }
        finally { setBusy(false) }
    }
    const pager = <div className="pp-pager">
        <button type="button" className="vp-btn vp-icon" onClick={() => goTo(index - 1)}
            aria-label={current.collection.previousPage} disabled={!index}>
            <Icon icon="pixelarticons:chevron-left" aria-hidden="true" />
        </button>
        <span aria-live="polite">{index + 1} / {pages.length}</span>
        <button type="button" className="vp-btn vp-icon" onClick={() => goTo(index + 1)}
            aria-label={current.collection.nextPage} disabled={index >= pages.length - 1}>
            <Icon icon="pixelarticons:chevron-right" aria-hidden="true" />
        </button>
    </div>
    return <div className="pp-desk">
        <section className="pp-panel">
            <header>
                <h2 dir="auto">{name}</h2>
                <button type="button" className="vp-btn pp-edit" onClick={edit}>
                    <Icon icon="pixelarticons:edit" aria-hidden="true" />{t.edit}
                </button>
            </header>
            <div className="pp-stage skin-preview-background">
                <SkinPreviewStars />
                <PaperPreview parts={parts} selected={selected} progress={progress} onSelect={choosePart} resetLabel={current.headSymmetry.resetView}
                    label={figure.model} unavailable={figure.previewFailed} view={[pose.camera.azimuth, pose.camera.elevation]} />
            </div>
            <div className="pp-tools">
                <div className="pp-animation">
                    <button className="vp-btn vp-icon" type="button" onClick={toggle}
                        aria-label={playing ? t.pause : t.play} title={figure.foldDemo}>
                        <Icon icon={playing ? 'pixelarticons:pause' : 'pixelarticons:play'} aria-hidden="true" />
                    </button>
                    <input type="range" min={0} max={1} step={.001} value={progress} aria-label={figure.foldDemo}
                        onChange={event => seek(event.currentTarget.valueAsNumber)} />
                    <button className="vp-btn" type="button" aria-pressed={progress === .75}
                        onClick={() => seek(progress === .75 ? 1 : .75)}>
                        <Icon icon="pixelarticons:box" aria-hidden="true" />{figure.assembly.toggle}
                    </button>
                </div>
                <span>{figure.specs.parts} · {parts.length}</span>
                <p>{t.select} {t.guide}</p>
            </div>
        </section>
        <section className="pp-panel">
            <header>
                <h2>{figure.sheet}</h2>
                {pager}
                <button type="button" className="vp-btn vp-icon" onClick={() => setExpanded(true)}
                    aria-label={figure.sheetAlt} aria-haspopup="dialog">
                    <Icon icon="pixelarticons:search" aria-hidden="true" />
                </button>
            </header>
            <div className="pp-sheet">
                <Sheet page={page} current={current} selected={selected} choosePart={choosePart} />
            </div>
            <div className="pp-tools">
                <p>{labels.tipCut} {labels.tipFold}</p>
                <div className="pp-outputs">
                    <button type="button" className="vp-btn" disabled={busy} onClick={() => setPending('png')}>
                        <Icon icon="pixelarticons:download" aria-hidden="true" />{figure.downloadSheet}
                    </button>
                    <button type="button" className="vp-btn vp-main" disabled={busy} onClick={() => setPending('print')}>
                        <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">
                            <path fillRule="evenodd" d="M6 2h12v5h4v12h-4v3H6v-3H2V7h4zm2 2v3h8V4zM4 9v8h2v-4h12v4h2V9zm4 6v5h8v-5z" />
                        </svg>{t.print}
                    </button>
                </div>
                {failed && <p role="alert">{figure.exportFailed}</p>}
            </div>
        </section>
        {expanded && <Dialog current={current} className="pp-enlarged" title={figure.sheet} close={() => setExpanded(false)}>
            {pager}
            <Sheet page={page} current={current} selected={selected} choosePart={choosePart} />
        </Dialog>}
        {pending && <FigureDownloadDialog current={current} onClose={() => setPending(null)} onDownload={output} />}
    </div>
}

function Sheet({ page, current, selected, choosePart }: {
    page: Page; current: LangData; selected: number | null; choosePart: (id: number | null) => void
}) {
    const paper = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const container = paper.current!
        const frame = requestAnimationFrame(() => {
            try {
                const canvas = renderSheet(page.sheet, page.labels, 5)
                canvas.setAttribute('role', 'img')
                canvas.setAttribute('aria-label', current.figureOrigami.sheetAlt)
                container.replaceChildren(canvas)
            } catch {
                container.textContent = current.figureOrigami.exportFailed
            }
        })
        return () => {
            cancelAnimationFrame(frame)
            container.replaceChildren()
        }
    }, [page, current])
    return <div className="pp-a4">
        <div ref={paper} aria-live="polite" />
        {page.sheet.pieces.map(({ part, x, y, width, height }) => (
                <button type="button" key={part.id} aria-label={current.figureOrigami.specs.parts
                    + ' ' + String(part.id).padStart(2, '0')} aria-pressed={selected === part.id}
                    onClick={() => choosePart(selected === part.id ? null : part.id)}
                    data-number={String(part.id).padStart(2, '0')}
                    style={{ left: x / A4_WIDTH_MM * 100 + '%', top: y / A4_HEIGHT_MM * 100 + '%',
                        width: width / A4_WIDTH_MM * 100 + '%', height: height / A4_HEIGHT_MM * 100 + '%' }} />
            ))}
    </div>
}

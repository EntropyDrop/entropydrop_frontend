import { trackPetExport } from './metrics'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import type { CloudPet } from './api'
import type { createCodexAtlas } from './codexAtlas'
import { codexEndpoint, codexZip, uploadCodexAtlas } from './codexInstall'
import { codexMotions, codexStates, motionFrames, type CodexState, type Motion, type MotionChoices } from './codexMotions'
import { Dialog } from './Dialog'

type Props = { pet: CloudPet, current: LangData, close: () => void }
type Link = Awaited<ReturnType<typeof uploadCodexAtlas>>
type Phase = 'idle' | 'upload' | 'package'
type Atlas = ReturnType<typeof createCodexAtlas>
type Preview = { canvas: HTMLCanvasElement, motion: Motion }
type Selection = { choices: MotionChoices, first?: CodexState }

function previewPose(event: React.PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left - box.width / 2
    const y = event.clientY - box.top - box.height / 2
    if (Math.hypot(x, y) < 8) return -1
    return (Math.round(Math.atan2(x, -y) * 8 / Math.PI) + 16) % 16
}

function Sprite({ state, preview, playback, track }: {
    state: CodexState, preview?: Preview, playback: 'loop' | 'once' | 'still', track: boolean,
}) {
    const ref = useRef<HTMLCanvasElement>(null)
    const [index, setIndex] = useState(0)
    const [pose, setPose] = useState<number>()
    const frames = motionFrames(state)
    const { duration, row, col } = frames[index]
    const gaze = track ? pose : undefined
    useEffect(() => {
        if (!preview || playback === 'still' || gaze !== undefined) return
        if (playback === 'once' && index === frames.length - 1) return
        const timer = window.setTimeout(() => setIndex(i => (i + 1) % frames.length), duration)
        return () => window.clearTimeout(timer)
    }, [preview, playback, gaze, duration, frames.length, index])

    useLayoutEffect(() => {
        if (!preview) return
        const context = ref.current?.getContext('2d')
        if (!context) return
        const [x, y] = gaze === undefined ? [col, row]
            : gaze < 0 ? [6, 0] : [gaze % 8, 9 + Math.floor(gaze / 8)]
        context.clearRect(0, 0, 192, 208)
        context.drawImage(preview.canvas, x * 192, y * 208, 192, 208, 0, 0, 192, 208)
    }, [preview, gaze, col, row])

    return <canvas ref={ref} className="vp-codex-sprite" width={192} height={208} aria-hidden="true"
        onPointerMove={track ? event => setPose(previewPose(event)) : undefined}
        onPointerLeave={() => setPose(undefined)} />
}

export function CodexExport({ pet, current, close }: Props) {
    const t = current.petApps
    const motions = codexMotions[pet.species]
    const labels: Record<string, string> = current.pet[pet.species].animations
    const [selection, setSelection] = useState<Selection>({ choices: {} })
    const [atlas, setAtlas] = useState<Atlas>()
    const [previews, setPreviews] = useState<Partial<Record<CodexState, Preview>>>({})
    const [complete, setComplete] = useState<Selection>()
    const [percent, setPercent] = useState(0)
    const [failed, setFailed] = useState(false)
    const [reducedMotion] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    const [replay, setReplay] = useState<{ state: CodexState, id: number }>()
    const [phase, setPhase] = useState<Phase>('idle')
    const { choices } = selection
    const ready = complete === selection && !failed

    useEffect(() => {
        let closed = false
        let session: Atlas | undefined
        import('./codexAtlas').then(({ createCodexAtlas }) => {
            if (closed) return
            session = createCodexAtlas(pet)
            setAtlas(session)
        }).catch(() => { if (!closed) setFailed(true) })
        return () => {
            closed = true
            session?.dispose()
        }
    }, [pet])

    useEffect(() => {
        if (!atlas) return
        const { choices, first } = selection
        const controller = new AbortController()
        const { signal } = controller
        // Paint each loop as it becomes available. Only a complete sheet can be exported.
        atlas.render(choices, signal, (done, total, state) => {
            if (done % 4 === 0) setPercent(Math.floor(done * 100 / total))
            if (state) {
                const motion = choices[state] ?? motions[state][0]
                setPreviews(old => ({ ...old, [state]: { canvas: atlas.canvas, motion } }))
            }
        }, first).then(() => {
            if (!signal.aborted) {
                setComplete(selection)
                setFailed(false)
            }
        }).catch(() => { if (!signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [atlas, selection, motions])

    function choose(state: CodexState, motion: Motion) {
        // With reduced motion, replay even the current choice without invalidating its export.
        if (reducedMotion) setReplay(last => ({ state, id: (last?.id ?? 0) + 1 }))
        if (motion === (choices[state] ?? motions[state][0])) return
        setPercent(0)
        setSelection({ first: state, choices: { ...choices, [state]: motion } })
    }

    return <Dialog title={t.codexTitle} current={current} close={close} className="vp-codex-dialog">
        <div className="vp-codex-toolbar">
            <bdi>{pet.name}</bdi>
            <strong>{t.codexState} → {current.petLibrary.motion}</strong>
        </div>
        <div className="vp-codex-meter">{!ready && !failed &&
            <progress max="100" value={percent} aria-label={t.codexRendering} />}
        </div>
        <div className="vp-codex-motions" role="group" aria-label={t.codexPreview}>
            {codexStates.map(state => {
                const selected = choices[state] ?? motions[state][0]
                const preview = previews[state]
                const loaded = preview?.motion === selected
                const replayId = replay?.state === state ? replay.id : undefined
                const playback = replayId ? 'once' : reducedMotion ? 'still' : 'loop'
                return <div key={state} data-state={state} className="vp-codex-row">
                    <div className="vp-codex-tile" aria-busy={!loaded && !failed}>
                        <Sprite key={replayId ?? preview?.motion} state={state} preview={preview}
                            track={state === 'idle' && ready} playback={loaded ? playback : 'still'} />
                        {!preview && <Icon aria-hidden="true" icon={'pixelarticons:pet-' + pet.species} />}
                    </div>
                    <div role="group" aria-label={t.codexStates[state]}>
                        <strong>{t.codexStates[state]}</strong>
                        <div className="vp-codex-choices">
                            {motions[state].map(motion =>
                                <button type="button" key={motion} data-motion={motion} disabled={phase !== 'idle'}
                                    aria-pressed={motion === selected} onClick={() => choose(state, motion)}>
                                    {labels[motion]}
                                </button>)}
                        </div>
                    </div>
                </div>
            })}
        </div>
        {failed && <p role="alert">{t.codexUnsupported}</p>}
        <ExportSession key={JSON.stringify(choices)} pet={pet} current={current} close={close}
            atlas={ready ? atlas : undefined} phase={phase} setPhase={setPhase} />
    </Dialog>
}

// Keep the live previews mounted when edits invalidate the ZIP and install link.
function ExportSession({ pet, current, close, atlas, phase, setPhase }: Props & {
    atlas?: Atlas, phase: Phase, setPhase: (phase: Phase) => void,
}) {
    const t = current.petApps
    const endpoint = codexEndpoint(pet.id)
    const pending = useRef<AbortController | null>(null)
    const png = useRef<Blob | null>(null)
    const [archive, setArchive] = useState<string>()
    const [link, setLink] = useState<Link>()
    const [error, setError] = useState('')
    const filename = 'pets-' + pet.id + '-codex.zip'
    const busy = phase !== 'idle'

    useEffect(() => () => pending.current?.abort(), [])
    useEffect(() => () => { if (archive) URL.revokeObjectURL(archive) }, [archive])
    useEffect(() => {
        if (!link) return
        const timer = window.setTimeout(() => {
            setLink(undefined)
            setError(t.codexExpired)
        }, Math.max(0, link.expires - Date.now()))
        return () => window.clearTimeout(timer)
    }, [link, t.codexExpired])

    function checkExpiry(event: React.MouseEvent) {
        if (link && Date.now() < link.expires) {
            trackPetExport(pet.species, 'codex_install')
            return true
        }
        event.preventDefault()
        setLink(undefined)
        setError(t.codexExpired)
        return false
    }

    async function prepare(action: 'upload' | 'download') {
        if (!atlas || pending.current) return
        const controller = pending.current = new AbortController()
        const { signal } = controller
        setError('')
        setPhase(action === 'upload' ? 'upload' : 'package')
        try {
            const blob = png.current ??= await atlas.encode()
            signal.throwIfAborted()
            if (action === 'upload' && endpoint) {
                const result = await uploadCodexAtlas(pet, endpoint, blob, signal, t.codexChatPrompt)
                if (!signal.aborted) setLink(result)
            } else if (action === 'download') {
                const zip = await codexZip(pet, blob, signal)
                signal.throwIfAborted()
                const url = URL.createObjectURL(zip)
                setArchive(url)
                const save = document.createElement('a')
                save.download = filename
                save.href = url
                save.click()
                trackPetExport(pet.species, 'codex_zip')
            }
        } catch (reason) {
            if (signal.aborted) return
            const code = reason instanceof Error ? reason.message : ''
            if (code === 'pet_changed') setError(current.petLibrary.conflict)
            else if (code === 'pet_unavailable') setError(current.petLibrary.unavailable)
            else if (code === 'codex_busy') setError(t.codexBusy)
            else setError(action === 'download' ? t.codexZipFailed : t.codexFailed)
        } finally {
            pending.current = null
            if (!signal.aborted) setPhase('idle')
        }
    }

    const downloadLabel = <><Icon icon="pixelarticons:download" aria-hidden="true" />{t.codexZip}</>
    return <>
        {link ? <p role="status">{t.codexInstallReady}</p>
            : <p>{endpoint ? <>{t.codexInstallInfo} {t.codexPrivacy}</> : t.codexSecure}</p>}
        {busy && <div className="vp-codex-progress" role="status">
            {phase === 'package' ? t.codexPackaging : t.codexUploading}
        </div>}
        {error && <p role="alert">{error}</p>}
        <div className="vp-actions">
            {busy ? <button type="button" className="vp-btn" onClick={close}>{current.modal.cancel}</button> : <>
                {link ? <a className="vp-btn vp-main" href={link.chatHref} rel="noreferrer" onClick={checkExpiry}>
                    <Icon icon="pixelarticons:message-text" aria-hidden="true" />{t.codexChat}
                </a> : endpoint && <button type="button" disabled={!atlas} className="vp-btn vp-main" onClick={() => void prepare('upload')}>
                    <Icon icon="pixelarticons:link" aria-hidden="true" />{t.codexStart}
                </button>}
                {archive ? <a className="vp-btn" href={archive} download={filename}
                    onClick={() => trackPetExport(pet.species, 'codex_zip')}>{downloadLabel}</a>
                    : <button type="button" className="vp-btn" disabled={!atlas}
                        onClick={() => void prepare('download')}>{downloadLabel}</button>}
            </>}
        </div>
        {link && !busy && <div className="vp-codex-chat">
            <CopyRequest link={link} t={t} checkExpiry={checkExpiry} />
        </div>}
        {archive && <p role="status">{t.codexZipHelp}</p>}
    </>
}

function CopyRequest({ link, t, checkExpiry }: {
    link: Link, t: LangData['petApps'], checkExpiry: (event: React.MouseEvent) => boolean,
}) {
    const [result, setResult] = useState<'ok' | 'manual'>()
    async function copy(event: React.MouseEvent) {
        if (!checkExpiry(event)) return
        try {
            await navigator.clipboard.writeText(link.prompt)
            setResult('ok')
        } catch {
            setResult('manual')
        }
    }
    return <>
        <button type="button" className="vp-btn" onClick={copy}>
            <Icon icon="pixelarticons:copy" aria-hidden="true" />{t.codexCopy}
        </button>
        <div role="status">{result && <p>{result === 'ok' ? t.codexCopied : t.codexCopyManual}</p>}</div>
        {result === 'manual' && <textarea aria-label={t.codexCopy} rows={4} readOnly value={link.prompt}
            onFocus={event => event.currentTarget.select()} />}
    </>
}

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import type { CloudPet } from './api'
import { codexEndpoint, codexHeight, codexZip, uploadCodexAtlas, type CodexVersion } from './codexInstall'
import { Dialog } from './Dialog'

type Props = { pet: CloudPet, current: LangData, close: () => void }
type Link = Awaited<ReturnType<typeof uploadCodexAtlas>>
type Phase = 'idle' | 'render' | 'upload' | 'package'

function previewPose(event: React.PointerEvent<HTMLDivElement>, sprite: HTMLDivElement | null) {
    if (!sprite) return -1
    const box = sprite.getBoundingClientRect()
    const x = event.clientX - box.left - box.width / 2
    const y = event.clientY - box.top - box.height / 2
    if (Math.hypot(x, y) < 8) return -1
    return (Math.round(Math.atan2(x, -y) * 8 / Math.PI) + 16) % 16
}

export function CodexExport({ pet, current, close }: Props) {
    const t = current.petApps
    const [version, setVersion] = useState<CodexVersion>(3)
    const [phase, setPhase] = useState<Phase>('idle')
    const format = useId()
    return <Dialog title={t.codexTitle} current={current} close={close} className="vp-codex-dialog">
        <fieldset className="vp-codex-format" disabled={phase !== 'idle'}>
            <legend className="sr-only">{t.codexFormat}</legend>
            {([3, 2] as const).map(value => <label key={value}>
                <input type="radio" name={format} value={value} checked={version === value} onChange={() => setVersion(value)} />
                {value === 3 ? t.codexV3 : t.codexV2}
            </label>)}
        </fieldset>
        <ExportSession key={version} pet={pet} current={current} close={close}
            version={version} phase={phase} setPhase={setPhase} />
    </Dialog>
}

// Switching formats releases all URLs and timers for the previous atlas.
function ExportSession({ pet, current, close, version, phase, setPhase }: Props & {
    version: CodexVersion, phase: Phase, setPhase: (phase: Phase) => void,
}) {
    const t = current.petApps
    const endpoint = codexEndpoint(pet.id)
    const pending = useRef<AbortController | null>(null)
    const sprite = useRef<HTMLDivElement>(null)
    const [sheet, setSheet] = useState<{ blob: Blob, url: string }>()
    const [archive, setArchive] = useState<string>()
    const [pose, setPose] = useState(-1)
    const [percent, setPercent] = useState(0)
    const [link, setLink] = useState<Link>()
    const [error, setError] = useState('')
    const v3 = version === 3
    const height = codexHeight[version]
    const filename = 'pets-' + pet.id + (v3 ? '-codex-v3.zip' : '-codex-v2.png')
    const file = v3 ? archive : sheet?.url
    const busy = phase !== 'idle'
    const hint = useId()

    useEffect(() => () => pending.current?.abort(), [])
    useEffect(() => () => { if (sheet) URL.revokeObjectURL(sheet.url) }, [sheet])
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
        if (link && Date.now() < link.expires) return true
        event.preventDefault()
        setLink(undefined)
        setError(t.codexExpired)
        return false
    }

    async function prepare(upload: boolean) {
        if (pending.current) return
        const controller = pending.current = new AbortController()
        const { signal } = controller
        setError('')
        let atlas = sheet
        try {
            if (!atlas) {
                setPercent(0)
                setPhase('render')
                const { renderCodexAtlas } = await import('./codexAtlas')
                const blob = await renderCodexAtlas(pet, signal,
                    (done, total) => setPercent(Math.floor(done * 100 / total)), version)
                signal.throwIfAborted()
                atlas = { blob, url: URL.createObjectURL(blob) }
                setSheet(atlas)
            }
            if (upload && endpoint) {
                setPhase('upload')
                const result = await uploadCodexAtlas(pet, endpoint, atlas.blob, signal, t.codexChatPrompt, version)
                if (!signal.aborted) setLink(result)
            } else {
                let url = atlas.url
                if (v3) {
                    setPhase('package')
                    const zip = await codexZip(pet, atlas.blob, signal)
                    signal.throwIfAborted()
                    url = URL.createObjectURL(zip)
                    setArchive(url)
                }
                const save = document.createElement('a')
                save.download = filename
                save.href = url
                save.click()
            }
        } catch (reason) {
            if (signal.aborted) return
            const code = reason instanceof Error ? reason.message : ''
            if (code === 'pet_changed') setError(current.petLibrary.conflict)
            else if (code === 'pet_unavailable') setError(current.petLibrary.unavailable)
            else if (code === 'codex_busy') setError(t.codexBusy)
            else if (/webgl|codex_context|codex_canvas/i.test(code)) setError(t.codexUnsupported)
            else setError(v3 && !upload && atlas ? t.codexZipFailed : t.codexFailed)
        } finally {
            pending.current = null
            if (!signal.aborted) setPhase('idle')
        }
    }

    const downloadLabel = <><Icon icon="pixelarticons:download" aria-hidden="true" />{v3 ? t.codexZip : t.codexDownload}</>
    const chat = link && <a className={'vp-btn' + (v3 ? ' vp-main' : '')} href={link.chatHref}
        rel="noreferrer" aria-describedby={hint} onClick={checkExpiry}>
        <Icon icon="pixelarticons:message-text" aria-hidden="true" />{t.codexChat}
    </a>

    return <>
        <div className="vp-codex-profile" onPointerMove={event => setPose(previewPose(event, sprite.current))} onPointerLeave={() => setPose(-1)}>
            {sheet ? <div ref={sprite} aria-hidden="true" className="vp-codex-sprite" style={{
                backgroundImage: 'url(' + sheet.url + ')',
                backgroundSize: '768px ' + height / 2 + 'px',
                backgroundPosition: pose < 0 ? '-576px 0' : -(pose % 8) * 96 + 'px ' + -(9 + Math.floor(pose / 8)) * 104 + 'px',
            }} /> : <Icon aria-hidden="true" icon={'pixelarticons:pet-' + pet.species} />}
            <div><bdi>{pet.name}</bdi><small>Codex V{version} · <span className="whitespace-nowrap">1536 × {height}</span></small></div>
        </div>
        {link ? <p id={v3 ? hint : undefined} role="status">{v3 ? t.codexV3Ready : t.codexReady}</p> : endpoint ? <>
            <p>{v3 ? t.codexV3Explain : t.codexExplain}</p>
            <p>{t.codexPrivacy}</p>
        </> : <p>{t.codexSecure}</p>}
        {busy && <div className="vp-codex-progress" role="status">
            {phase === 'render' ? <>{t.codexRendering} · {percent}%
                <progress max="100" value={percent} aria-label={t.codexRendering} /></> : phase === 'package' ? t.codexPackaging : t.codexUploading}
        </div>}
        {error && <p role="alert">{error}</p>}
        <div className="vp-actions">
            {busy ? <button type="button" className="vp-btn" onClick={close}>{current.modal.cancel}</button> : <>
                {link ? (link.href ? <a className="vp-btn vp-main" href={link.href} rel="noreferrer" onClick={checkExpiry}>
                    <Icon icon="pixelarticons:code" aria-hidden="true" />{t.codexOpen}
                </a> : chat) : endpoint && <button type="button" data-focus className="vp-btn vp-main" onClick={() => void prepare(true)}>
                    <Icon icon="pixelarticons:link" aria-hidden="true" />{t.codexStart}
                </button>}
                {file ? <a className="vp-btn" href={file} download={filename}>{downloadLabel}</a>
                    : <button type="button" className="vp-btn" data-focus={!endpoint || undefined}
                        onClick={() => void prepare(false)}>{downloadLabel}</button>}
            </>}
        </div>
        {link && !busy && <div className="vp-codex-chat">
            {!v3 && <><p id={hint}>{t.codexChatHint}</p>{chat}</>}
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

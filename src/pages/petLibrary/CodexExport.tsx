import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import type { CloudPet } from './api'
import { codexEndpoint, uploadCodexAtlas } from './codexInstall'
import { Dialog } from './Dialog'

type Props = { pet: CloudPet, current: LangData, close: () => void }
type Link = Awaited<ReturnType<typeof uploadCodexAtlas>>
type Phase = 'idle' | 'render' | 'upload'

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
    const endpoint = codexEndpoint(pet.id)
    const pending = useRef<AbortController | null>(null)
    const sprite = useRef<HTMLDivElement>(null)
    const [sheet, setSheet] = useState<{ blob: Blob, url: string }>()
    const [pose, setPose] = useState(-1)
    const [phase, setPhase] = useState<Phase>('idle')
    const [percent, setPercent] = useState(0)
    const [link, setLink] = useState<Link>()
    const [error, setError] = useState('')
    const filename = 'pets-' + pet.id + '-codex-v2.png'
    const busy = phase !== 'idle'

    useEffect(() => () => pending.current?.abort(), [])
    useEffect(() => () => { if (sheet) URL.revokeObjectURL(sheet.url) }, [sheet])
    useEffect(() => {
        if (!link) return
        const timer = window.setTimeout(() => {
            setLink(undefined)
            setError(t.codexExpired)
        }, Math.max(0, link.expires - Date.now()))
        return () => window.clearTimeout(timer)
    }, [link, t.codexExpired])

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
                const blob = await renderCodexAtlas(pet, signal, (done, total) => setPercent(Math.floor(done * 100 / total)))
                signal.throwIfAborted()
                atlas = { blob, url: URL.createObjectURL(blob) }
                setSheet(atlas)
            }
            if (upload && endpoint) {
                setPhase('upload')
                const result = await uploadCodexAtlas(pet, endpoint, atlas.blob, signal)
                if (!signal.aborted) setLink(result)
            } else {
                const save = document.createElement('a')
                save.download = filename
                save.href = atlas.url
                save.click()
            }
        } catch (reason) {
            if (signal.aborted) return
            const code = reason instanceof Error ? reason.message : ''
            if (code === 'pet_changed') setError(current.petLibrary.conflict)
            else if (code === 'pet_unavailable') setError(current.petLibrary.unavailable)
            else if (code === 'codex_busy') setError(t.codexBusy)
            else if (/webgl|codex_context|codex_canvas/i.test(code)) setError(t.codexUnsupported)
            else setError(t.codexFailed)
        } finally {
            pending.current = null
            if (!signal.aborted) setPhase('idle')
        }
    }

    return <Dialog title={t.codexTitle} current={current} close={close} className="vp-codex-dialog">
        <div className="vp-codex-profile" onPointerMove={event => setPose(previewPose(event, sprite.current))} onPointerLeave={() => setPose(-1)}>
            {sheet ? <div ref={sprite} aria-hidden="true" className="vp-codex-sprite" style={{
                backgroundImage: 'url(' + sheet.url + ')',
                backgroundPosition: pose < 0 ? '-576px 0' : -(pose % 8) * 96 + 'px ' + -(9 + Math.floor(pose / 8)) * 104 + 'px',
            }} /> : <Icon aria-hidden="true" icon={'pixelarticons:pet-' + pet.species} />}
            <div><bdi>{pet.name}</bdi><small>Codex V2 · <span className="whitespace-nowrap">1536 × 2288</span></small></div>
        </div>
        {link ? <p role="status">{t.codexReady}</p> : endpoint ? <>
            <p>{t.codexExplain}</p>
            <p>{t.codexPrivacy}</p>
        </> : <p>{t.codexSecure}</p>}
        {busy && <div className="vp-codex-progress" role="status">
            {phase === 'render' ? <>{t.codexRendering} · {percent}%
                <progress max="100" value={percent} aria-label={t.codexRendering} /></> : t.codexUploading}
        </div>}
        {error && <p role="alert">{error}</p>}
        <div className="vp-actions">
            {busy ? <button type="button" className="vp-btn" onClick={close}>{current.modal.cancel}</button> : <>
                {link ? <a className="vp-btn vp-main" href={link.href} rel="noreferrer" onClick={event => {
                    if (Date.now() < link.expires) return
                    event.preventDefault()
                    setLink(undefined)
                    setError(t.codexExpired)
                }}>
                    <Icon icon="pixelarticons:code" aria-hidden="true" />{t.codexOpen}
                </a> : endpoint && <button type="button" data-focus className="vp-btn vp-main" onClick={() => void prepare(true)}>
                    <Icon icon="pixelarticons:link" aria-hidden="true" />{t.codexStart}
                </button>}
                {sheet ? <a className="vp-btn" href={sheet.url} download={filename}>
                    <Icon icon="pixelarticons:download" aria-hidden="true" />{t.codexDownload}
                </a> : <button type="button" className="vp-btn" data-focus={!endpoint || undefined} onClick={() => void prepare(false)}>
                    <Icon icon="pixelarticons:download" aria-hidden="true" />{t.codexDownload}
                </button>}
            </>}
        </div>
    </Dialog>
}

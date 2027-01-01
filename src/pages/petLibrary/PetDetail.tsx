import { track } from '../../utils/analytics'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { DetailsGhost, PreviewGhost } from '../../components/DetailSkeleton'
import { ContentReportModal } from '../../components/ContentReportModal'
import { PreviewLicenseCard } from '../../components/PreviewLicenseCard'
import { LicenseRights } from '../../components/SkinLicenseNotice'
import type { LangData } from '../../constants/lang'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { apiFetch } from '../../utils/api'
import { formatDate } from '../../utils/date'
import { petLibraryPath, speciesPath } from '../../utils/petRoute'
import { Dialog } from './Dialog'
import { CodexExport } from './CodexExport'
import { PetPolicyNotice } from './PetPolicyNotice'
import { LivePet } from './Preview'
import { sharePetLink } from './share'
import { canRemix, petSourceMode, choosePrimary, explain, petRequest, usePetResource, viewerRights, type CloudPet } from './api'

interface Props {
    current: LangData
    id: string
    ownerId?: string
    session: string | null
    close: (refresh?: boolean, removedId?: string) => void
    onReady?: () => void
}

export function PetDetail(props: Props) {
    return <Details key={JSON.stringify([props.id, props.ownerId, props.session])} {...props} />
}

export function PetId({ id }: { id: string }) {
    return <div className="vp-id col-span-full flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 tracking-widest">
            <Icon icon="pixelarticons:sliders" aria-hidden="true" />ID
        </span>
        <code dir="ltr" title={id} className="font-mono text-right select-all">{id}</code>
    </div>
}

function ReferenceImage({ id, current, title }: Pick<Props, 'id' | 'current'> & { title: string }) {
    const [url, setUrl] = useState('')
    const [expanded, setExpanded] = useState(false)
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        const controller = new AbortController()
        let objectUrl: string | undefined
        // The API checks visibility again, even if the detail was opened before a change.
        async function load() {
            const response = await apiFetch('/api/pets/' + id + '/reference', {
                auth: 'optional', cache: 'no-store', signal: controller.signal, skipGlobalError: true,
            })
            if (!response.ok || response.headers.get('content-type') !== 'image/jpeg') throw Error()
            const image = await response.blob()
            if (controller.signal.aborted) return
            objectUrl = URL.createObjectURL(image)
            setUrl(objectUrl)
        }
        // Skip a transient mount that was already cleaned up before the request
        // starts. A real close or session change still aborts an in-flight read.
        queueMicrotask(() => {
            if (controller.signal.aborted) return
            load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
        })
        return () => {
            controller.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [id, attempt])
    if (failed) return <button type="button" className="vp-btn" onClick={() => {
        setUrl('')
        setFailed(false)
        setAttempt(n => n + 1)
    }}>{title} · {current.collection.retry}</button>
    return <>
        <button type="button" className="vp-reference" disabled={!url} aria-haspopup="dialog" onClick={() => setExpanded(true)}>
            {url ? <img src={url} alt="" onError={() => setFailed(true)} />
                : <span className="skeleton-shimmer size-[4.5rem]" aria-hidden="true" />}
            <span>{title}</span>
            <Icon icon="pixelarticons:search" aria-hidden="true" />
        </button>
        {expanded && <Dialog current={current} title={title} className="vp-reference-viewer" close={() => setExpanded(false)}>
            <img src={url} alt={title} />
        </Dialog>}
    </>
}

type Action = 'rename' | 'delete' | 'codex' | 'report'
function Details({ current, id, ownerId, close, session, onReady }: Props) {
    const valid = /^[A-Za-z0-9]{16}$/.test(id)
    const { data: initial, error: requestError, reload } = usePetResource<CloudPet>(valid ? '/' + id : null)
    const t = current.petLibrary
    const c = current.collection
    const { user, refresh } = useCurrentUser()
    const pro = user?.is_pro === true
    const [changedPet, setPet] = useState<CloudPet>()
    const [name, setName] = useState('')
    const [task, setTask] = useState<Action>()
    const renameButton = useRef<HTMLButtonElement>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [link, setLink] = useState('')
    useEffect(() => {
        if (!notice) return
        const timer = window.setTimeout(() => setNotice(''), 3000)
        return () => window.clearTimeout(timer)
    }, [notice])

    const opened = useRef<string | null>(null)
    useEffect(() => {
        if (!initial || initial.id !== id || (ownerId && initial.creator_id !== ownerId) || opened.current === id) return
        opened.current = id
        track('pet_detail', {
            species: initial.species, breed: initial.config.preset,
            mode: petSourceMode(initial.source_type),
        })
    }, [initial, ownerId, id])

    const pet = changedPet ?? initial
    if (!pet || pet.id !== id || (ownerId && pet.creator_id !== ownerId)) {
        // A pet deleted in another tab must not reopen as a draft from a stale receipt.
        const unavailable = requestError?.message === 'pet_unavailable'
        const failure = requestError ? explain(requestError, current) : !valid || pet ? t.unavailable : ''
        // Keep the same native dialog (including focus and light dismissal) through retry and success.
        return <>
            <Dialog current={current} title={failure || current.mcmodal.loading} close={() => unavailable ? close(true, id) : close()}
                preview={failure ? <div className="vp-stage skin-preview-background items-center justify-items-center col-span-full row-span-full">
                    <div className="p-6 text-center">
                        <p role="alert">{failure}</p>
                        {requestError && !unavailable && <button type="button" className="vp-btn" onClick={reload}>{c.retry}</button>}
                    </div>
                </div> : <PreviewGhost pet />}>
                {!failure && <div className="vp-detail-info overflow-hidden"><DetailsGhost label={current.mcmodal.loading} /></div>}
            </Dialog>
        </>
    }
    const dirty = pet !== initial
    const canEdit = pet.is_mine && (pet.is_public || pro)
    const remix = !pet.is_mine && canRemix(pet)
    const canRename = canEdit && name.trim() !== '' && name.trim() !== pet.name
    const mode = petSourceMode(pet.source_type)
    const photo = mode === 'photo'
    const canViewDetails = pet.is_public || (pet.is_mine && !!session)
    const done = () => close(dirty || !!error)

    const choose = (action?: Action) => {
        setTask(action)
        if (task === 'rename' && !action) requestAnimationFrame(() => renameButton.current?.focus())
        setError('')
        setNotice('')
        setLink('')
        setName(pet.name)
    }
    const act = async (action: 'rename' | 'delete' | 'like' | 'primary') => {
        if (busy || (action === 'rename' && !canRename)) return
        setBusy(true)
        setError('')
        setNotice('')
        const path = '/' + pet.id
        const revision = pet.revision
        try {
            if (action === 'delete') {
                await petRequest(path + '?revision=' + revision, 'DELETE')
                close(true, pet.id)
            } else if (action === 'primary') {
                const result = await choosePrimary(pet)
                if (result.is_primary && !pet.is_primary) {
                    const props = { species: pet.species, breed: pet.config.preset, mode }
                    track('pet_primary', props)
                    track('pet_use', { ...props, action: 'primary' })
                }
                setPet({ ...pet, is_primary: result.is_primary })
            } else if (action === 'like') {
                const result = await petRequest<Pick<CloudPet, 'likes' | 'liked'>>(path + '/like', 'PUT', { liked: !pet.liked })
                if (result.liked && !pet.liked) track('pet_like', { species: pet.species, breed: pet.config.preset })
                setPet({ ...pet, ...result })
            } else {
                const changed = await petRequest<CloudPet>(path, 'PATCH', { name: name.trim(), revision })
                // A rename returns a fresh JSON object for the same model. Keep its renderer and camera.
                setPet({ ...changed, config: pet.config })
                choose()
                setNotice(t.total)
            }
        } catch (reason) {
            setError(explain(reason, current))
            if (reason instanceof Error && reason.message === 'pet_private_pro_required') void refresh(true)
        }
        finally { setBusy(false) }
    }
    const share = async () => {
        setLink('')
        setNotice('')
        const url = new URL('/pet/discover', location.origin)
        url.searchParams.set('view', pet.id)
        const result = await sharePetLink(pet.name, url.href)
        if (result === 'copied') setNotice(c.linkCopied)
        if (result === 'manual') setLink(url.href)
    }

    return <>
        <Dialog current={current} title={pet.name} close={done} busy={busy} preview={
            <LivePet design={pet} current={current} onReady={onReady}
                topLeftTool={
                    <button type="button" className="vp-report-trigger" aria-haspopup="dialog"
                        title={current.mcmodal.report} disabled={busy} onClick={() => choose('report')}>
                        <Icon icon="pixelarticons:flag" aria-hidden="true" />
                        <span>{current.mcmodal.report}</span>
                    </button>
                }
                paper={canRemix(pet) ? { kind: 'pet', id: pet.id, revision: pet.revision } : undefined}
                busy={busy || task === 'rename'} action={canRemix(pet) &&
                <button type="button" className="vp-btn vp-main vp-install-codex"
                    aria-haspopup="dialog" disabled={busy || task === 'rename'} onClick={() => choose('codex')}>
                    <Icon icon="pixelarticons:code" aria-hidden="true" />{current.petApps.codexPrepare}
                </button>
            }>
                {(canEdit || remix) && <Link className="vp-edit"
                    to={speciesPath(pet.species) + (remix ? '?remix=' : '?edit=') + pet.id}>
                    <Icon icon={remix ? 'pixelarticons:git-branch' : 'pixelarticons:edit'} aria-hidden="true" />
                    {remix ? t.remix : current.nav.edit}
                </Link>}
            </LivePet>
        }>
            <div className="vp-detail-info">
                <div className="vp-badges">
                    <span><Icon icon={'pixelarticons:pet-' + pet.species} aria-hidden="true" />{current.pet.species[pet.species]}</span>
                    <span className={pet.is_public ? 'vp-public' : 'vp-private'}>
                        <Icon icon={pet.is_public ? 'pixelarticons:globe' : 'pixelarticons:lock'} aria-hidden="true" />
                        {pet.is_public ? c.public : c.private}
                    </span>
                </div>
                <div className="vp-detail-scroll custom-scrollbar">
                    {task === 'rename' ? <form className="vp-title" onSubmit={e => { e.preventDefault(); void act('rename') }}
                        onKeyDown={e => {
                            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                if (!busy) choose()
                            }
                        }}>
                        <input autoFocus aria-label={c.name} type="text" required maxLength={32} dir="auto" value={name}
                            onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} disabled={busy}
                            onKeyDown={e => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault() }} />
                        <button type="submit" className="vp-btn vp-icon vp-main" aria-label={c.btnRename} disabled={busy || !canRename}>
                            <Icon icon="pixelarticons:check" aria-hidden="true" />
                        </button>
                        <button type="button" className="vp-btn vp-icon" aria-label={current.modal.cancel} disabled={busy} onClick={() => choose()}>
                            <Icon icon="pixelarticons:close" aria-hidden="true" />
                        </button>
                    </form> : <div className="vp-title">
                        <h1 dir="auto">{pet.name}</h1>
                        {canEdit && <button ref={renameButton} type="button" className="vp-rename"
                            aria-label={c.btnRename} title={c.btnRename} disabled={busy} onClick={() => choose('rename')}>
                            <Icon icon="pixelarticons:edit" aria-hidden="true" />
                        </button>}
                        {pet.is_mine && <button className="vp-delete" type="button" aria-label={c.btnDelete}
                            title={c.btnDelete} disabled={busy} onClick={() => choose('delete')}>
                            <Icon icon="pixelarticons:trash" aria-hidden="true" />
                        </button>}
                    </div>}
                    <div className="vp-byline">
                        <Icon icon="pixelarticons:user" aria-hidden="true" />
                        <CreatorLink pet={pet} current={current} />
                    </div>
                    {canViewDetails && mode === 'text' && pet.prompt && <div className="vp-prompt">
                        <h2>{current.generate.textTitle}</h2>
                        <p dir="auto">{pet.prompt}</p>
                    </div>}
                    <div className="vp-origin">
                        <span><Icon icon={photo ? 'pixelarticons:camera' : mode === 'text' ? 'pixelarticons:notes' : 'pixelarticons:edit'} aria-hidden="true" />{photo ? t.photo : mode === 'text' ? current.pet.fromText.text : t.manual}</span>
                        {pet.parent_id && <Link to={'/pet/discover?view=' + pet.parent_id}>{t.source} →</Link>}
                        <PetId id={pet.id} />
                        <span><Icon icon="pixelarticons:clock" aria-hidden="true" />{current.skinDiff.saved}</span>
                        <time dateTime={pet.updated_at}>{formatDate(pet.updated_at, current.lang)}</time>
                    </div>
                    {canViewDetails && photo && pet.has_reference &&
                        <ReferenceImage key={pet.id} id={pet.id} current={current} title={t.referenceImage} />}
                    <PetLicense current={current} pet={pet} />
                    {pet.is_mine && !pet.is_public && user && !pro && <p className="vp-private-note">{t.privateExpired}</p>}
                    {pet.is_mine && pet.is_public && <div className="vp-space-option">
                        <label title={t.followHint}>
                            <input type="checkbox" checked={pet.is_primary} disabled={busy} onChange={() => void act('primary')} />
                            {t.follow}
                        </label>
                        {pet.is_primary && <Link className="vp-together" to="/space/intro">
                            {t.playTogether}<Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
                        </Link>}
                    </div>}
                </div>
                {error && task !== 'delete' && <p role="alert">{error}</p>}
                <div className="vp-feedback" role="status">{notice}</div>
                {link && <input autoFocus aria-label={c.share} className="vp-share" readOnly value={link} onFocus={e => e.target.select()} />}
                {pet.is_public && <div className="vp-social">
                    {pet.is_mine ? <span className="vp-heart">
                        <Icon icon="pixelarticons:heart" aria-hidden="true" />
                        <span className="sr-only">{t.heart} </span>{pet.likes}
                    </span> : <LikeButton current={current} pet={pet} busy={busy}
                        onClick={() => session ? void act('like') : setNotice(t.login)} />}
                    <button type="button" aria-label={c.share} title={c.share} onClick={share}>
                        <Icon icon={notice === c.linkCopied ? 'pixelarticons:check' : 'pixelarticons:forward'} aria-hidden="true" />
                    </button>
                </div>}
            </div>
        </Dialog>
        {task === 'codex' && <CodexExport current={current} pet={pet} close={() => choose()} />}
        {task === 'report' && <ContentReportModal
            current={current}
            target={{
                kind: 'pet',
                id: pet.id,
                name: pet.name,
                species: pet.species,
                hasPublicReferenceImage: photo && pet.has_reference && pet.is_public,
                url: typeof window !== 'undefined'
                    ? (pet.is_public
                        ? new URL('/pet/discover?view=' + encodeURIComponent(pet.id), window.location.origin).href
                        : window.location.href)
                    : '/pet/discover?view=' + encodeURIComponent(pet.id),
            }}
            reporter={user ? { id: user.id, username: user.username } : null}
            onClose={() => choose()}
        />}
        {task === 'delete' && <Dialog current={current} title={pet.name} close={() => choose()} busy={busy}>
            <p>{t.remove}</p>
            {error && <p role="alert">{error}</p>}
            <div className="vp-actions">
                <button type="button" data-focus className="vp-btn" disabled={busy} onClick={() => choose()}>{current.modal.cancel}</button>
                <button type="button" className="vp-btn vp-danger" disabled={busy} onClick={() => void act('delete')}>{c.btnDelete}</button>
            </div>
        </Dialog>}
    </>
}

function PetLicense({ current, pet }: { current: LangData, pet: CloudPet }) {
    const copy = current.skinLicense
    const rights = viewerRights(pet)
    const hasPublicLicense = pet.license.public_license === 'cc-by-nc-4.0'
    // A private pet can have an earlier grant, and a public pet can predate explicit sharing permissions.
    const summary = !pet.is_public
        ? { tone: 'private' as const, label: current.collection.private, description: current.mcmodal.privateLicenseDescription }
        : !hasPublicLicense
            ? { tone: 'unknown' as const, label: current.mcmodal.licenseUnknown, description: copy.publicUnknown }
            : undefined
    return <PreviewLicenseCard current={current} license={pet.license} isOwner={pet.is_mine} summary={summary}>
        {pet.is_mine && <LicenseRights current={current} code={rights} />}
        {!pet.is_public && hasPublicLicense && <p className="m-0 text-amber-300/80">{copy.previousPublic}</p>}
        <PetPolicyNotice current={current} />
    </PreviewLicenseCard>
}

export function CreatorLink({ current, pet }: { current: LangData, pet: CloudPet }) {
    return <Link className="vp-creator" to={petLibraryPath(pet.creator_id)}>
        <bdi>{pet.creator ? '@' + pet.creator : current.figurePrint.unknownPublisher}</bdi>
    </Link>
}

export function LikeButton({ current, pet, busy, onClick }: {
    current: LangData, pet: CloudPet, busy: boolean, onClick: () => void
}) {
    return <button type="button" className="vp-heart" aria-label={current.petLibrary.heart + ' · ' + pet.name}
        aria-pressed={pet.liked} disabled={busy} onClick={onClick}>
        <Icon icon="pixelarticons:heart" aria-hidden="true" />{pet.likes}
    </button>
}

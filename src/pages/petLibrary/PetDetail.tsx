import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { PublicLicenseConsent, SkinLicenseNotice } from '../../components/SkinLicenseNotice'
import type { LangData } from '../../constants/lang'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { speciesPath } from '../../utils/petRoute'
import { Dialog } from './Dialog'
import { LivePet } from './Preview'
import { SpacePetLaunch } from './SpacePet'
import { canRemix, choosePrimary, explain, petRequest, usePetResource, viewerRights, type CloudPet } from './api'

interface Props {
    current: LangData
    id: string
    session: string | null
    close: (refresh?: boolean) => void
}

export function PetDetail({ current, id, close, session }: Props) {
    const { data, error, reload } = usePetResource<CloudPet>('/' + encodeURIComponent(id))
    const title = error ? explain(error, current) : current.common.pageLoading
    if (!data) return <Dialog current={current} title={title} close={() => close()}>
        {error && <button type="button" className="vp-btn" onClick={reload}>{current.collection.retry}</button>}
    </Dialog>
    return <Details current={current} initial={data} close={close} session={session} />
}

type Action = 'rename' | 'delete' | 'visibility'
function Details({ current, initial, session, close }: Omit<Props, 'id'> & { initial: CloudPet }) {
    const t = current.petLibrary
    const c = current.collection
    const { user, refresh } = useCurrentUser()
    const pro = user?.is_pro === true
    const [pet, setPet] = useState(initial)
    const [name, setName] = useState(pet.name)
    const [task, setTask] = useState<Action>()
    const [consent, setConsent] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [link, setLink] = useState('')
    const dirty = pet !== initial
    const canEdit = pet.is_public || pro
    const canToggle = !pet.is_public || pro
    const visibilityAction = pet.is_public ? t.unpublish : t.publish
    const done = () => close(dirty || !!error)

    function choose(action?: Action) {
        setTask(action)
        setConsent(false)
        setError('')
        setNotice('')
        setLink('')
        setName(pet.name)
    }
    async function act(action: Action | 'like' | 'primary') {
        if (busy || (action === 'rename' && !canEdit)
            || (action === 'visibility' && (!canToggle || (!pet.is_public && !consent)))) return
        setBusy(true)
        setError('')
        setNotice('')
        const path = '/' + pet.id
        const revision = pet.revision
        try {
            if (action === 'delete') {
                await petRequest(path + '?revision=' + revision, 'DELETE')
                close(true)
            } else if (action === 'primary') {
                const result = await choosePrimary(pet)
                setPet({ ...pet, is_primary: result.is_primary })
            } else if (action === 'like') {
                const result = await petRequest<Pick<CloudPet, 'likes' | 'liked'>>(path + '/like', 'PUT', { liked: !pet.liked })
                setPet({ ...pet, ...result })
            } else {
                const change = action === 'visibility' ? { is_public: !pet.is_public } : { name: name.trim() }
                const changed = await petRequest<CloudPet>(path, 'PATCH', { ...change, revision })
                setPet(changed)
                setNotice(t.total)
                setTask(undefined)
            }
        } catch (reason) {
            setError(explain(reason, current))
            if (reason instanceof Error && reason.message === 'pet_private_pro_required') void refresh(true)
        }
        finally { setBusy(false) }
    }
    async function share() {
        const url = new URL('/pet/discover', location.origin)
        url.searchParams.set('view', pet.id)
        try {
            await navigator.clipboard.writeText(url.href)
            setNotice(c.linkCopied)
        } catch { setLink(url.href) }
    }

    if (task) {
        const label = task === 'rename' ? c.btnRename : task === 'delete' ? c.btnDelete : visibilityAction
        return <Dialog key={task} current={current} title={pet.name} close={() => choose()} busy={busy}>
            <form onSubmit={e => { e.preventDefault(); void act(task) }}>
                {task === 'rename' ? <label>{c.name}
                    <input required maxLength={32} autoComplete="off" value={name} onChange={e => setName(e.target.value)} data-focus />
                </label> : task === 'delete' ? <p>{t.remove}</p> : <div className="vp-license">
                    <p>{pet.is_public ? t.hideHint : t.hint}</p>
                    <SkinLicenseNotice current={current} code={viewerRights(pet)} isPublic={!pet.is_public}
                        publicLicense={pet.is_public ? pet.license.public_license : 'cc-by-nc-4.0'} />
                    {!pet.is_public && <PublicLicenseConsent current={current} checked={consent} onChange={setConsent} />}
                </div>}
                {error && <p role="alert">{error}</p>}
                <div className="vp-actions">
                    <button type="button" data-focus={task !== 'rename' ? '' : undefined} className="vp-btn" disabled={busy} onClick={() => choose()}>{current.modal.cancel}</button>
                    <button type="submit" className={'vp-btn ' + (task === 'delete' ? 'vp-danger' : 'vp-main')}
                        disabled={busy || (task === 'rename' && (!canEdit || !name.trim() || name.trim() === pet.name))
                            || (task === 'visibility' && (!canToggle || (!pet.is_public && !consent)))}>{label}</button>
                </div>
            </form>
        </Dialog>
    }
    return <Dialog key="view" current={current} title={pet.name} close={done} busy={busy}>
        <LivePet design={pet} current={current} />
        <div className="vp-byline">
            <span>{current.pet.species[pet.species]} · <bdi>{pet.creator ? '@' + pet.creator : current.figurePrint.unknownPublisher}</bdi></span>
            {pet.is_public && (pet.is_mine ? <span>♥ {pet.likes}</span>
                : <LikeButton current={current} pet={pet} busy={busy}
                    onClick={() => session ? void act('like') : setNotice(t.login)} />)}
        </div>
        <div className="vp-origin">
            <span>{pet.is_public ? c.public : c.private} · {pet.source_type === 'image-to-pet' ? t.photo : t.manual}</span>
            {pet.parent_id && <Link to={'/pet/discover?view=' + pet.parent_id}>{t.source} →</Link>}
        </div>
        <details className="vp-license">
            <summary>{current.skinLicense.sharing} · {pet.is_public
                ? pet.license.public_license ? current.skinLicense.publicSharing : current.skinLicense.publicUnknown
                : current.skinLicense.privateSharing}</summary>
            <SkinLicenseNotice current={current} code={viewerRights(pet)} isPublic={pet.is_public}
                publicLicense={pet.license.public_license} />
        </details>
        <div className="vp-actions">
            {pet.is_mine && <>
                {canEdit && <Link to={speciesPath(pet.species) + '?edit=' + pet.id} className="vp-btn vp-main">{current.nav.edit}</Link>}
                <button className="vp-btn" type="button" disabled={!canToggle} onClick={() => choose('visibility')}
                    title={!canToggle ? current.edit.privateProRequired : undefined}>
                    {visibilityAction}
                    {!canToggle && <span className="vp-pro-note" aria-hidden="true">PRO</span>}
                </button>
                {canEdit && <button className="vp-btn" type="button" onClick={() => choose('rename')}>{c.btnRename}</button>}
            </>}
            {!pet.is_mine && canRemix(pet) && <Link className="vp-btn vp-main"
                to={speciesPath(pet.species) + '?remix=' + pet.id}>{t.remix}</Link>}
            {pet.is_public && <button type="button" className="vp-btn" onClick={share}>{c.share}</button>}
            {pet.is_mine && <button className="vp-btn vp-danger vp-icon" type="button" aria-label={c.btnDelete}
                onClick={() => choose('delete')}><Icon icon="pixelarticons:trash" aria-hidden="true" /></button>}
        </div>
        {pet.is_mine && !pet.is_public && <p className="vp-private-note">{user && !pro ? t.privateExpired : t.publicNotice}</p>}
        {pet.is_mine && pet.is_public && <div className="vp-space-option">
            <label title={t.followHint}>
                <input type="checkbox" checked={pet.is_primary} disabled={busy} onChange={() => void act('primary')} />
                {t.follow}
            </label>
            {pet.is_primary && <SpacePetLaunch current={current} id={pet.id} />}
        </div>}
        {link && <input aria-label={c.share} className="vp-share" readOnly value={link} onFocus={e => e.target.select()} />}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
    </Dialog>
}

export function LikeButton({ current, pet, busy, onClick }: {
    current: LangData, pet: CloudPet, busy: boolean, onClick: () => void
}) {
    return <button type="button" className="vp-heart" aria-label={current.petLibrary.heart + ' · ' + pet.name}
        aria-pressed={pet.liked} disabled={busy} onClick={onClick}>
        <Icon icon="pixelarticons:heart" aria-hidden="true" />{pet.likes}
    </button>
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { speciesPath } from '../../utils/petRoute'
import { Dialog } from './Dialog'
import { LivePet } from './Preview'
import { choosePrimary, explain, petRequest, usePetResource, type CloudPet } from './api'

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

type Action = 'rename' | 'visibility' | 'delete'
function Details({ current, initial, session, close }: Omit<Props, 'id'> & { initial: CloudPet }) {
    const t = current.petLibrary
    const c = current.collection
    const [pet, setPet] = useState(initial)
    const [name, setName] = useState(pet.name)
    const [task, setTask] = useState<Action>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [link, setLink] = useState('')
    const visibility = pet.is_public ? t.hide : t.publish
    const dirty = pet !== initial
    const done = () => close(dirty || !!error)

    function choose(action?: Action) {
        setTask(action)
        setError('')
        setNotice('')
        setLink('')
        setName(pet.name)
    }
    async function act(action: Action | 'like' | 'primary') {
        if (busy) return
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
                const fields = action === 'rename' ? { name: name.trim() } : { is_public: !pet.is_public }
                const changed = await petRequest<CloudPet>(path, 'PATCH', { ...fields, revision })
                setPet(changed)
                setNotice(t.total)
                setTask(undefined)
            }
        } catch (reason) { setError(explain(reason, current)) }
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
        const label = task === 'rename' ? c.btnRename : task === 'delete' ? c.btnDelete : visibility
        return <Dialog key={task} current={current} title={pet.name} close={() => choose()} busy={busy}>
            <form onSubmit={e => { e.preventDefault(); void act(task) }}>
                {task === 'rename' ? <label>{c.name}
                    <input required maxLength={32} autoComplete="off" value={name} onChange={e => setName(e.target.value)} data-focus />
                </label> : <p>{task === 'delete' ? t.remove : pet.is_public ? t.hideHint : t.publishHint}</p>}
                {error && <p role="alert">{error}</p>}
                <div className="vp-actions">
                    <button type="button" data-focus={task !== 'rename' ? '' : undefined} className="vp-btn" disabled={busy} onClick={() => choose()}>{current.modal.cancel}</button>
                    <button type="submit" className={'vp-btn ' + (task === 'delete' ? 'vp-danger' : 'vp-main')}
                        disabled={busy || (task === 'rename' && (!name.trim() || name.trim() === pet.name))}>{label}</button>
                </div>
            </form>
        </Dialog>
    }
    return <Dialog key="view" current={current} title={pet.name} close={done} busy={busy}>
        <LivePet design={pet} current={current} />
        <div className="vp-byline">
            <span>{current.pet.species[pet.species]} · {pet.creator ? '@' + pet.creator : current.figurePrint.unknownPublisher}</span>
            {pet.is_mine ? <span>{pet.is_public ? c.public : c.private} · ♥ {pet.likes}</span>
                : <LikeButton current={current} pet={pet} busy={busy}
                    onClick={() => session ? void act('like') : setNotice(t.login)} />}
        </div>
        {pet.is_mine && <div className="vp-companion">
            <span>{t.primaryHint}</span>
            <button className="vp-btn" type="button" disabled={busy} onClick={() => void act('primary')}>
                <Icon icon="pixelarticons:crown" aria-hidden="true" />{pet.is_primary ? t.unsetPrimary : t.setPrimary}
            </button>
        </div>}
        <div className="vp-actions">
            {pet.is_mine && <>
                <Link to={speciesPath(pet.species) + '?edit=' + pet.id} className="vp-btn vp-main">{current.nav.edit}</Link>
                <button className="vp-btn" type="button" onClick={() => choose('rename')}>{c.btnRename}</button>
                <button className="vp-btn" type="button" onClick={() => choose('visibility')}>{visibility}</button>
            </>}
            {pet.is_public && <button type="button" className="vp-btn" onClick={share}>{c.share}</button>}
            {pet.is_mine && <button className="vp-btn vp-danger vp-icon" type="button" aria-label={c.btnDelete}
                onClick={() => choose('delete')}><Icon icon="pixelarticons:trash" aria-hidden="true" /></button>}
        </div>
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

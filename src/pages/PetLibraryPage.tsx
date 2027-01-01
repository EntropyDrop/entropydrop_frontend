import { track } from '../utils/analytics'
import { useEffect, useEffectEvent, useState } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { PET_PHOTO_ENABLED } from '../constants/petPhoto'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import { PageContainer } from '../components/PageContainer'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCurrentUser, type CurrentUser } from '../hooks/useCurrentUser'
import { readLocal } from '../utils/browserStorage'
import { petLibraryPath, speciesPath } from '../utils/petRoute'
import { explain, petRequest, usePetResource, type CloudPet, type PetList } from './petLibrary/api'
import { clearPendingPhoto, pendingPhotoKey, removedGeneration, watchPhotoReceipt } from './petLibrary/photoReceipt'
import { FirstPets, Thumbnail } from './petLibrary/Preview'
import { useThumbnails } from './petLibrary/useThumbnails'
import { CreatorLink, PetDetail, LikeButton } from './petLibrary/PetDetail'
import { sharePetLink } from './petLibrary/share'
import PendingDetail from './petLibrary/PendingDetail'
import './petLibrary/library.css'

type Props = { current: LangData, mine?: boolean }

// The owner can switch to a list before generation finishes, or leave it open in another tab.
function useGeneratedPetRefresh(session: string | null, reload: () => void) {
    const refresh = useEffectEvent(reload)
    useEffect(() => {
        if (!PET_PHOTO_ENABLED || !session) return
        const key = pendingPhotoKey(session)
        const requestId = readLocal(key)
        const stop = requestId ? watchPhotoReceipt(requestId, job => {
            // Leave failures and legacy previews available for recovery on the generator.
            if (job.status !== 'completed' || (!job.saved_pet_id && !removedGeneration(job))) return
            clearPendingPhoto(key, requestId)
            refresh()
        }) : undefined
        function changed(event: StorageEvent) {
            if (event.key !== key || event.newValue !== null) return
            if (event.oldValue === requestId) stop?.()
            refresh()
        }
        window.addEventListener('storage', changed)
        return () => { stop?.(); window.removeEventListener('storage', changed) }
    }, [session])
}

export default function PetLibraryPage({ current, mine: mineAlias }: Props) {
    const session = useAuthSession()
    const { user, isLoading } = useCurrentUser()
    const { userId } = useParams()
    const { search, hash } = useLocation()
    if (mineAlias && user) {
        return <Navigate replace to={{ pathname: petLibraryPath(user.id), search, hash }} />
    }
    // Resolve the signed-in viewer before deciding whether to show management controls.
    if ((mineAlias || userId) && session && isLoading) {
        if (new URLSearchParams(search).get('view')) return <PendingDetail current={current} />
        return <PageContainer><p role="status">{current.common.pageLoading}</p></PageContainer>
    }
    const mine = mineAlias || (!!userId && userId === user?.id)
    return <Library key={JSON.stringify([session, userId, mine])} current={current} session={session}
        mine={mine} ownerId={userId} viewer={user} />
}

function Library({ current, mine, session, ownerId, viewer }: Props & {
    session: string | null, ownerId?: string, viewer: CurrentUser | null
}) {
    const [params, setParams] = useSearchParams()
    const c = current.collection
    const t = current.petLibrary
    const discover = !mine && !ownerId
    const recent = mine ? t.updated : t.recent
    const scope = mine ? 'mine' : discover && params.get('scope') === 'liked' ? 'liked' : 'discover'
    const order = params.get('order') === 'popular' ? 'popular' : 'recent'
    const species = ['dog', 'cat'].find(kind => kind === params.get('species')) || ''
    const q = (params.get('q') || '').trim().slice(0, 64)
    const view = params.get('view')
    const page = Math.min(100000, Math.max(1, parseInt(params.get('page') || '') || 1))
    const [input, setInput] = useState(q)
    const [notice, setNotice] = useState('')
    const [shareLink, setShareLink] = useState('')
    const [busy, setBusy] = useState(false)
    const [thumbnails] = useState(() => new Map<string, string>())
    const locked = !session && scope !== 'discover'
    const query = new URLSearchParams({ scope, order, page: String(page) })
    if (ownerId && !mine) query.set('owner_id', ownerId)
    if (species) query.set('species', species)
    if (q) query.set('q', q)
    const { data, error, reload, update } = usePetResource<PetList>(locked ? null : '?' + query)
    useGeneratedPetRefresh(mine || discover ? session : null, reload)
    const ownerName = mine ? viewer?.username : data?.owner?.username
    const publicTitle = ownerName ? t.ownerTitle.replace('{name}', () => '@' + ownerName) : t.publicPets
    const title = mine ? current.nav.myPets : discover ? t.title : publicTitle
    // Never present an unfiltered Discover response as someone's public page.
    const invalidOwner = ownerId && !mine && (error?.message === 'pet_unavailable' || (data && data.owner?.id !== ownerId))
    const pageUrl = ownerId && (mine || data?.owner?.id === ownerId)
        ? new URL(petLibraryPath(ownerId), window.location.origin).href : undefined
    const usage = mine && data?.usage
    const pages = !invalidOwner && data && Math.ceil(data.total / data.page_size)
    const isEmpty = !q && !species && scope !== 'liked'
    useEffect(() => { setInput(q) }, [q])
    useEffect(() => {
        if (notice !== c.linkCopied) return
        const timer = window.setTimeout(() => setNotice(''), 3000)
        return () => window.clearTimeout(timer)
    }, [notice, c.linkCopied])

    async function sharePage() {
        if (!pageUrl) return
        setNotice('')
        setShareLink('')
        const result = await sharePetLink(publicTitle, pageUrl)
        if (result === 'copied') setNotice(c.linkCopied)
        if (result === 'manual') setShareLink(pageUrl)
    }

    function setFilter(name: string, value: string, replace = false) {
        // BrowserRouter updates history before its transition commits. A fast search
        // must build on the last species click, even if React still shows the old grid.
        const next = new URLSearchParams(window.location.search)
        if (name !== 'view' && name !== 'page') next.delete('page')
        if (value) next.set(name, value)
        else next.delete(name)
        setNotice('')
        setShareLink('')
        setParams(next, { replace })
    }
    async function like(pet: CloudPet) {
        if (!session) return setNotice(t.login)
        if (busy) return
        setBusy(true)
        setNotice('')
        try {
            const vote = await petRequest<Pick<CloudPet, 'liked' | 'likes'>>('/' + pet.id + '/like', 'PUT', { liked: !pet.liked })
            if (vote.liked && !pet.liked) track('pet_like', { species: pet.species, breed: pet.config.preset })
            if (scope === 'liked' || order === 'popular') reload()
            else update(list => ({ ...list, items: list.items.map(item => item.id === pet.id ? { ...item, ...vote } : item) }))
        } catch (reason) { setNotice(explain(reason, current)) }
        finally { setBusy(false) }
    }

    return <PageContainer className={'pet-library ' + current.fontClass} bg="bg-[#101110]" gap="gap-4" innerPadding="p-3 sm:p-6">
        <SEO siteName={current.pet.title} title={title} description={t.description} canonicalUrl={pageUrl} />
        <div className="vp-heading">
            <div className="vp-page-title">
                <h1><Icon icon={discover ? 'pixelarticons:image-new' : 'pixelarticons:folder'} aria-hidden="true" />{title}</h1>
                {pageUrl && <button type="button" className="vp-btn vp-icon" title={t.sharePage} aria-label={t.sharePage} onClick={sharePage}>
                    <Icon icon={notice === c.linkCopied ? 'pixelarticons:check' : 'pixelarticons:forward'} aria-hidden="true" />
                </button>}
            </div>
            <div className="vp-tools">
                {!discover && <Link className="vp-btn" to="/pet/discover">
                    <Icon icon="pixelarticons:image-new" aria-hidden="true" />{current.nav.discover}
                </Link>}
                {!mine && <Link className="vp-btn" to={petLibraryPath(viewer?.id)}>
                    <Icon icon="pixelarticons:folder" aria-hidden="true" />{current.nav.myPets}
                </Link>}
                {discover && (PET_PHOTO_ENABLED ? <Link className="vp-btn vp-main" to="/pet/generate">
                    <Icon icon="pixelarticons:camera" aria-hidden="true" />{current.pet.fromPhoto.title}
                </Link> : <Link className="vp-btn vp-main" to={species === 'cat' ? '/pet/cat' : '/pet/dog'}>
                    <Icon icon="pixelarticons:plus" aria-hidden="true" />{c.btnCreate}
                </Link>)}
                {mine && !locked && (['dog', 'cat'] as const).map(kind => <Link className="vp-btn vp-main" key={kind} to={speciesPath(kind)}>
                    <Icon icon={'pixelarticons:pet-' + kind} aria-hidden="true" />
                    {kind === 'dog' ? t.newDog : t.newCat}
                </Link>)}
            </div>
        </div>
        {shareLink && <input autoFocus aria-label={t.sharePage} className="vp-share" readOnly value={shareLink} onFocus={e => e.target.select()} />}
        {usage && <div className="vp-quota">
            <span>{t.total} <strong>{usage.total} / {usage.limit}</strong></span>
            {usage.total >= usage.limit && <span>{t.quota}</span>}
        </div>}
        {!locked && <div className="vp-filters">
            <div className="vp-switch" role="group" aria-label={current.pet.species.switcherLabel}>
                {(['', 'dog', 'cat'] as const).map(kind =>
                    <button type="button" key={kind} aria-pressed={species === kind} onClick={() => setFilter('species', kind)}>
                        {kind && <Icon icon={'pixelarticons:pet-' + kind} aria-hidden="true" />}
                        {kind ? current.pet.species[kind] : t.all}
                    </button>)}
            </div>
            {discover && session && <button type="button" className="vp-btn vp-liked" aria-pressed={scope === 'liked'}
                onClick={() => setFilter('scope', scope === 'liked' ? '' : 'liked')}>
                <Icon icon="pixelarticons:heart" aria-hidden="true" />{c.myLikes}
            </button>}
            <form role="search" onSubmit={e => { e.preventDefault(); setFilter('q', input.trim()) }} className="vp-search">
                <input type="search" aria-label={t.search} placeholder={t.search} maxLength={64} value={input}
                    onChange={e => { setInput(e.target.value); if (!e.target.value && q) setFilter('q', '', true) }} />
                <button type="submit" className="vp-btn vp-icon" aria-label={c.search}><Icon icon="pixelarticons:search" aria-hidden="true" /></button>
            </form>
            <select value={order} aria-label={recent + ' / ' + t.popular} onChange={e => setFilter('order', e.target.value)}>
                <option value="recent">{recent}</option>
                <option value="popular">{t.popular}</option>
            </select>
        </div>}
        {notice && <div role="status" className="vp-notice">{notice}</div>}
        {locked ? <div className="vp-state"><p>{t.login}</p><FirstPets current={current} /></div>
            : invalidOwner ? <div className="vp-state"><p role="alert">{t.pageUnavailable}</p></div>
            : error ? <div className="vp-state"><p role="alert">{explain(error, current)}</p>
                <button type="button" className="vp-btn" onClick={reload}>{t.tryAgain}</button></div>
            : !data ? <div className="vp-state" role="status">{current.common.pageLoading}</div>
            : !data.items.length ? <div className="vp-state">
                <p role="status">{isEmpty ? (mine ? t.start : t.empty) : scope === 'liked' && !q && !species ? t.noLikes : t.noMatches}</p>
                {isEmpty && (mine || discover) && <FirstPets current={current} />}
                {!isEmpty && <button type="button" className="vp-btn" onClick={() => setParams({})}>{current.pet.toolbar.reset}</button>}
            </div>
            : <Grid current={current} items={data.items} mine={mine} busy={busy} like={like} cache={thumbnails}
                open={id => setFilter('view', id, true)} />}
        {data && pages && pages > 1 ? <nav className="vp-pager" aria-label={current.common.navigation}>
            <button type="button" className="vp-btn vp-icon" aria-label={c.previousPage} disabled={data.page <= 1}
                onClick={() => setFilter('page', String(data.page - 1))}><Icon icon="pixelarticons:chevron-left" /></button>
            <span aria-live="polite">{data.page} / {pages}</span>
            <button type="button" className="vp-btn vp-icon" aria-label={c.nextPage} disabled={data.page >= pages}
                onClick={() => setFilter('page', String(data.page + 1))}><Icon icon="pixelarticons:chevron-right" /></button>
        </nav> : null}
        {view && <PetDetail key={view} current={current} id={view} ownerId={ownerId} session={session} close={refresh => {
            setFilter('view', '', true)
            if (refresh) reload()
        }} />}
        <div className="mt-auto pt-6"><Footer current={current} /></div>
    </PageContainer>
}

function Grid({ current, items, mine, busy, open, like, cache }: Props & {
    items: CloudPet[], busy: boolean, open: (id: string) => void, like: (pet: CloudPet) => void, cache: Map<string, string>
}) {
    const images = useThumbnails(items, cache)
    return <ul className="vp-grid" role="list">
        {items.map(pet => <li key={pet.id}>
            <button type="button" className="vp-open" aria-label={pet.name} onClick={() => open(pet.id)}>
                <Thumbnail design={pet} current={current} url={images[pet.id]} />
                <span className="vp-species"><Icon icon={'pixelarticons:pet-' + pet.species} aria-hidden="true" />
                    {current.pet.species[pet.species]}</span>
                {mine && <span className={'vp-visibility' + (pet.is_public ? '' : ' vp-private')}>
                    <Icon icon={pet.is_public ? 'pixelarticons:globe' : 'pixelarticons:lock'} aria-hidden="true" />
                    {pet.is_public ? current.collection.public : current.collection.private}
                </span>}
            </button>
            <div className="vp-meta">
                <div className={mine ? 'vp-owner-name' : undefined}>
                    <bdi title={pet.name}>{pet.name}</bdi>
                    {mine && pet.is_public && pet.is_primary && <span role="img" aria-label={current.petLibrary.companion} title={current.petLibrary.companion}>
                        <Icon icon="pixelarticons:gamepad" aria-hidden="true" />
                    </span>}
                    {!mine && <CreatorLink pet={pet} current={current} />}
                </div>
                {pet.is_public && (pet.is_mine ? <span className="vp-heart"><Icon icon="pixelarticons:heart" aria-hidden="true" />{pet.likes}</span>
                    : <LikeButton pet={pet} current={current} busy={busy} onClick={() => like(pet)} />)}
            </div>
            {mine && <div className="vp-manage">
                <Link className="vp-btn" to={speciesPath(pet.species) + '?edit=' + pet.id}>
                    <Icon icon="pixelarticons:edit" aria-hidden="true" />{current.nav.edit}
                </Link>
                <button type="button" className="vp-btn" onClick={() => open(pet.id)}>
                    <Icon icon="pixelarticons:sliders" aria-hidden="true" />{current.petLibrary.manage}
                </button>
            </div>}
        </li>)}
    </ul>
}

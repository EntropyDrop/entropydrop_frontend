import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { presetDog } from '@entropydrop/voxel-pet/dog'
import { presetCat } from '@entropydrop/voxel-pet/cat'
import type { LangData } from '../constants/lang'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import { PageContainer } from '../components/PageContainer'
import { useAuthSession } from '../hooks/useAuthSession'
import { speciesPath } from '../utils/petRoute'
import { SpacePetLaunch } from './petLibrary/SpacePet'
import { choosePrimary, explain, petRequest, usePetResource, type CloudPet, type PetList } from './petLibrary/api'
import { Thumbnail, useThumbnails, type Design } from './petLibrary/Preview'
import { PetDetail, LikeButton } from './petLibrary/PetDetail'
import './petLibrary/library.css'

const starters: Design[] = [
    { id: 'dog', species: 'dog', config: presetDog('corgi') },
    { id: 'cat', species: 'cat', config: presetCat('orange-tabby') },
]

function FirstPets({ current }: { current: LangData }) {
    const images = useThumbnails(starters)
    return <div className="vp-starters">{starters.map(design =>
        <Link to={speciesPath(design.species)} key={design.id}>
            <Thumbnail design={design} url={images[design.id]} current={current} />
            <span>{design.species === 'dog' ? current.petLibrary.newDog : current.petLibrary.newCat}
                <Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
            </span>
        </Link>
    )}</div>
}

type Props = { current: LangData, mine?: boolean }

export default function PetLibraryPage(props: Props) {
    const session = useAuthSession()
    return <Library key={JSON.stringify([session, props.mine])} session={session} {...props} />
}

function Library({ current, mine, session }: Props & { session: string | null }) {
    const [params, setParams] = useSearchParams()
    const c = current.collection
    const t = current.petLibrary
    const title = mine ? current.nav.myPets : t.title
    const recent = mine ? t.updated : t.recent
    const scope = mine ? 'mine' : params.get('scope') === 'liked' ? 'liked' : 'discover'
    const order = params.get('order') === 'popular' ? 'popular' : 'recent'
    const species = ['dog', 'cat'].find(kind => kind === params.get('species')) || ''
    const q = (params.get('q') || '').trim().slice(0, 64)
    const view = params.get('view')
    const page = Math.min(100000, Math.max(1, parseInt(params.get('page') || '') || 1))
    const [input, setInput] = useState(q)
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [thumbnails] = useState(() => new Map<string, string>())
    const locked = !session && scope !== 'discover'
    const query = new URLSearchParams({ scope, order, page: String(page) })
    if (species) query.set('species', species)
    if (q) query.set('q', q)
    const { data, error, reload, update } = usePetResource<PetList>(locked ? null : '?' + query)
    const usage = data?.usage
    const primary = data?.primary
    const pages = data && Math.ceil(data.total / data.page_size)
    const isEmpty = !q && !species && scope !== 'liked'
    useEffect(() => { setInput(q) }, [q])

    function setFilter(name: string, value: string, replace = false) {
        // BrowserRouter updates history before its transition commits. A fast search
        // must build on the last species click, even if React still shows the old grid.
        const next = new URLSearchParams(window.location.search)
        if (name !== 'view' && name !== 'page') next.delete('page')
        if (value) next.set(name, value)
        else next.delete(name)
        setNotice('')
        setParams(next, { replace })
    }
    async function selectCompanion(pet: CloudPet) {
        if (busy) return
        setBusy(true)
        setNotice('')
        try {
            const { primary } = await choosePrimary(pet)
            update(list => ({ ...list, primary, items: list.items.map(item => ({
                ...item, is_primary: item.id === primary?.id,
            })) }))
        } catch (reason) { setNotice(explain(reason, current)) }
        finally { setBusy(false) }
    }
    async function like(pet: CloudPet) {
        if (!session) return setNotice(t.login)
        if (busy) return
        setBusy(true)
        setNotice('')
        try {
            const vote = await petRequest<Pick<CloudPet, 'liked' | 'likes'>>('/' + pet.id + '/like', 'PUT', { liked: !pet.liked })
            if (scope === 'liked' || order === 'popular') reload()
            else update(list => ({ ...list, items: list.items.map(item => item.id === pet.id ? { ...item, ...vote } : item) }))
        } catch (reason) { setNotice(explain(reason, current)) }
        finally { setBusy(false) }
    }

    return <PageContainer className={'pet-library ' + current.fontClass} bg="bg-[#101110]" gap="gap-4" innerPadding="p-3 sm:p-6">
        <SEO title={title} description={current.pet.title} />
        <div className="vp-heading">
            <h1><Icon icon={mine ? 'pixelarticons:folder' : 'pixelarticons:image-new'} aria-hidden="true" />{title}</h1>
            <div className="vp-tools">
                <Link className="vp-btn" to={mine ? '/pet/discover' : '/pet/mine'}>
                    <Icon icon={mine ? 'pixelarticons:image-new' : 'pixelarticons:folder'} aria-hidden="true" />
                    {mine ? current.nav.discover : current.nav.myPets}
                </Link>
                {!mine && <Link className="vp-btn vp-main" to={species === 'cat' ? '/pet/cat' : '/pet/dog'}>
                    <Icon icon="pixelarticons:plus" aria-hidden="true" />{c.btnCreate}
                </Link>}
                {mine && !locked && (['dog', 'cat'] as const).map(kind => <Link className="vp-btn vp-main" key={kind} to={speciesPath(kind)}>
                    <Icon icon={'pixelarticons:pet-' + kind} aria-hidden="true" />
                    {kind === 'dog' ? t.newDog : t.newCat}
                </Link>)}
            </div>
        </div>
        {usage && <div className="vp-quota">
            <span>{t.total} <strong>{usage.total} / {usage.limit}</strong></span>
            <span>{t.active} <strong>{usage.public} / {usage.public_limit}</strong></span>
            {usage.total >= usage.limit && <span>{t.quota}</span>}
            {usage.public >= usage.public_limit && <span>{t.publicQuota}</span>}
        </div>}
        {mine && !!usage?.total && <div className="vp-companion" role="status">
            <Icon icon="pixelarticons:crown" aria-hidden="true" />
            {primary ? <>
                <button type="button" onClick={() => setFilter('view', primary.id, true)}>
                    {t.primary} · <bdi>{primary.name}</bdi>
                </button>
                <SpacePetLaunch current={current} id={primary.id} />
            </> : <span>{t.primaryHint}</span>}
        </div>}
        {!locked && <div className="vp-filters">
            <div className="vp-switch" role="group" aria-label={current.pet.species.switcherLabel}>
                {(['', 'dog', 'cat'] as const).map(kind =>
                    <button type="button" key={kind} aria-pressed={species === kind} onClick={() => setFilter('species', kind)}>
                        {kind && <Icon icon={'pixelarticons:pet-' + kind} aria-hidden="true" />}
                        {kind ? current.pet.species[kind] : t.all}
                    </button>)}
            </div>
            {!mine && session && <button type="button" className="vp-btn vp-liked" aria-pressed={scope === 'liked'}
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
            : error ? <div className="vp-state"><p role="alert">{explain(error, current)}</p>
                <button type="button" className="vp-btn" onClick={reload}>{t.tryAgain}</button></div>
            : !data ? <div className="vp-state" role="status">{current.common.pageLoading}</div>
            : !data.items.length ? <div className="vp-state">
                <p role="status">{isEmpty ? (mine ? t.start : t.empty) : scope === 'liked' && !q && !species ? t.noLikes : t.noMatches}</p>
                {isEmpty && <FirstPets current={current} />}
                {!isEmpty && <button type="button" className="vp-btn" onClick={() => setParams({})}>{current.pet.toolbar.reset}</button>}
            </div>
            : <Grid current={current} items={data.items} mine={mine} busy={busy} like={like} select={selectCompanion} cache={thumbnails}
                open={id => setFilter('view', id, true)} />}
        {data && pages && pages > 1 ? <nav className="vp-pager" aria-label={current.common.navigation}>
            <button type="button" className="vp-btn vp-icon" aria-label={c.previousPage} disabled={data.page <= 1}
                onClick={() => setFilter('page', String(data.page - 1))}><Icon icon="pixelarticons:chevron-left" /></button>
            <span aria-live="polite">{data.page} / {pages}</span>
            <button type="button" className="vp-btn vp-icon" aria-label={c.nextPage} disabled={data.page >= pages}
                onClick={() => setFilter('page', String(data.page + 1))}><Icon icon="pixelarticons:chevron-right" /></button>
        </nav> : null}
        {view && <PetDetail key={view} current={current} id={view} session={session} close={refresh => {
            setFilter('view', '', true)
            if (refresh) reload()
        }} />}
        <div className="mt-auto pt-6"><Footer current={current} /></div>
    </PageContainer>
}

function Grid({ current, items, mine, busy, open, like, select, cache }: Props & {
    select: (pet: CloudPet) => void
    items: CloudPet[], busy: boolean, open: (id: string) => void, like: (pet: CloudPet) => void, cache: Map<string, string>
}) {
    const images = useThumbnails(items, cache)
    return <ul className="vp-grid" role="list">
        {items.map(pet => <li key={pet.id}>
            <button type="button" className="vp-open" aria-label={pet.name} onClick={() => open(pet.id)}>
                <Thumbnail design={pet} current={current} url={images[pet.id]} />
                <span className="vp-species"><Icon icon={'pixelarticons:pet-' + pet.species} aria-hidden="true" />
                    {current.pet.species[pet.species]}</span>
            </button>
            {mine && <button type="button" className="vp-crown" disabled={busy}
                aria-label={current.petLibrary.primary + ' · ' + pet.name}
                title={pet.is_primary ? current.petLibrary.unsetPrimary : current.petLibrary.setPrimary}
                aria-pressed={pet.is_primary} onClick={() => select(pet)}>
                <Icon icon="pixelarticons:crown" aria-hidden="true" />
                {pet.is_primary && <span>{current.petLibrary.primary}</span>}
            </button>}
            <div className="vp-meta">
                <div>
                    <bdi title={pet.name}>{pet.name}</bdi>
                    {mine ? <span className={pet.is_public ? 'vp-published' : ''}>
                        <Icon icon={pet.is_public ? 'pixelarticons:earth' : 'pixelarticons:lock'} aria-hidden="true" />
                        {pet.is_public ? current.collection.public : current.collection.private}
                    </span> : <bdi>{pet.creator ? '@' + pet.creator : current.figurePrint.unknownPublisher}</bdi>}
                </div>
                {pet.is_mine ? <span className="vp-heart"><Icon icon="pixelarticons:heart" aria-hidden="true" />{pet.likes}</span>
                    : <LikeButton pet={pet} current={current} busy={busy} onClick={() => like(pet)} />}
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

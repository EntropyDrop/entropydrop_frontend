import { trackOnce } from '../utils/analytics'
import { useAnalyticsExposure } from '../hooks/useAnalyticsExposure'
import { petProGate } from './petLibrary/metrics'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { GeneratedLicenseCard } from '../components/GeneratedLicenseCard'
import { GenerationQueueNotice } from '../components/GenerationQueueNotice'
import { GenerationModePicker } from '../components/GenerationModePicker'
import { GenerationVisibility } from '../components/GenerationVisibility'
import { PageContainer } from '../components/PageContainer'
import { SEO } from '../components/SEO'
import { useAuthSession } from '../hooks/useAuthSession'
import { formatDate } from '../utils/date'
import { petLibraryPath, speciesPath } from '../utils/petRoute'
import { GenerationSignIn } from './GenerationSignIn'
import { petRequest, usePetResource, type CloudPet } from './petLibrary/api'
import { Dialog } from './petLibrary/Dialog'
import { PetDetail, PetId } from './petLibrary/PetDetail'
import type { PetMode, PhotoRecord } from './petLibrary/photoReceipt'
import { PET_PROMPT_LIMIT } from './petLibrary/petSubmission'
import { textDesigns } from './petLibrary/textDesigns'
import { PhotoExamples } from './petLibrary/PhotoExamples'
import { FirstPets, LivePet, Thumbnail } from './petLibrary/Preview'
import { readGeneratedPet, usePetPhoto, type GeneratedPet } from './petLibrary/usePetPhoto'
import { useThumbnails } from './petLibrary/useThumbnails'
import './petLibrary/library.css'
import './petLibrary/generate.css'

type History = { text_enabled?: boolean, items: (PhotoRecord & { created_at: string })[] }
type RecentPet = GeneratedPet & { date: string }

function workshopLink(pet: GeneratedPet, savedPetId?: string | null) {
    return savedPetId
        ? { to: speciesPath(pet.species) + '?edit=' + savedPetId }
        : { to: speciesPath(pet.species), state: { petPhoto: {
            id: pet.id, config: pet.config, code: pet.code, isPublic: pet.isPublic, mode: pet.mode,
        } } }
}

// An old preview or a deleted pet has only a private receipt, with no live pet to manage.
function ReceiptPreview({ current, item, close }: { current: LangData, item: RecentPet, close: () => void }) {
    const name = current.pet.species[item.species]
    return <Dialog current={current} title={name} close={close}
        preview={<LivePet design={{ ...item, name }} paper={{ kind: 'photo', id: item.id }} current={current} />}>
        <div className="vp-detail-info">
            <div className="vp-badges">
                <span><Icon icon={item.mode === 'text' ? 'pixelarticons:notes' : 'pixelarticons:camera'} aria-hidden="true" />
                    {item.mode === 'text' ? current.pet.fromText.text : current.petLibrary.photo}</span>
            </div>
            <div className="vp-detail-scroll custom-scrollbar">
                <div className="vp-title"><h1>{name}</h1></div>
                <time className="vp-byline" dateTime={item.date}>{formatDate(item.date, current.lang)}</time>
                <div className="vp-actions">
                    <Link className="vp-btn vp-main" {...workshopLink(item)}>
                        <Icon icon="pixelarticons:edit" aria-hidden="true" />{current.pet.fromPhoto.edit}
                    </Link>
                </div>
            </div>
        </div>
    </Dialog>
}

// The preview is for a new job. After submission the receipt provides the actual position.
function PetQueuePreview({ current, isPro, mode }: { current: LangData, isPro: boolean, mode: PetMode }) {
    type Queue = { queued_count: number, estimated_minutes: number | null }
    const [queue, setQueue] = useState<Queue>()
    useEffect(() => {
        const controller = new AbortController()
        let timer: number | undefined
        async function refresh() {
            const status = await petRequest<Queue>('/photo-jobs/queue-status' + (mode === 'text' ? '?mode=text' : ''), 'GET', undefined, controller.signal)
                .catch(() => undefined)
            if (controller.signal.aborted) return
            setQueue(status)
            timer = window.setTimeout(refresh, 30000)
        }
        void refresh()
        return () => { controller.abort(); window.clearTimeout(timer) }
    }, [mode])
    return queue && <GenerationQueueNotice current={current} isPro={isPro} onUpgrade={() => petProGate('priority')}
        count={queue.queued_count} estimatedMinutes={queue.estimated_minutes} />
}

export default function PetGeneratePage({ current }: { current: LangData }) {
    const session = useAuthSession()
    return <Generator key={session} current={current} session={session} />
}

function Generator({ current, session }: { current: LangData, session: string | null }) {
    const t = current.pet.fromPhoto
    const tx = current.pet.fromText
    const navigate = useNavigate()
    useAnalyticsExposure(session ? undefined : 'guest', () => trackOnce('pet_login_gate', 'generation'))
    const [shown, setShown] = useState<string>()
    const [result, setResult] = useState<GeneratedPet>()
    const [selected, setSelected] = useState<RecentPet>()
    const description = useRef<HTMLTextAreaElement>(null)
    const [dragging, setDragging] = useState(false)
    const resultHeading = useRef<HTMLHeadingElement>(null)
    const history = usePetResource<History>(session ? '/photo-jobs' : null)
    const textEnabled = !!session && history.data?.text_enabled === true
    const recent = useMemo(() => history.data?.items.flatMap(item => {
        const pet = readGeneratedPet(item)
        return pet ? [{ ...pet, date: item.created_at }] : []
    }) ?? [], [history.data])
    const thumbs = useThumbnails(recent)
    // A resumed receipt can predate the link returned by the refreshed history.
    // An explicit null in the newer record means the pet has been removed.
    const currentRecord = recent.find(item => item.id === result?.id)
    const savedPetId = currentRecord?.savedPetId === undefined ? result?.savedPetId : currentRecord.savedPetId

    useAnalyticsExposure(selected || shown !== result?.id ? undefined : shown, () => {
        if (!result) return
        trackOnce('pet_result_view', result.id, {
            species: result.species, breed: result.config.preset, mode: result.mode,
            ...(result.wait ? { wait: result.wait } : {}),
        })
    }, resultHeading)

    function closeDetail(refresh = false) {
        setSelected(undefined)
        if (refresh) history.reload()
    }

    const job = usePetPhoto({
        current, session, textEnabled,
        apply(pet) {
            setResult(pet)
            history.reload()
            if (!selected) requestAnimationFrame(() => {
                resultHeading.current?.focus({ preventScroll: true })
                resultHeading.current?.closest('section')?.scrollIntoView({ block: 'nearest' })
            })
        },
    })
    const busy = !!job.requestId || !!job.phase
    const { isPro, isPrivate } = job.visibility
    const publish = !!job.userId && !isPrivate
    const showVisibility = !result && !job.requestId
    const submitDescription = job.hasInput && job.userId && showVisibility
        ? !job.text && isPrivate ? 'pet-photo-private' : 'pet-photo-scope' : undefined
    const intro = job.text ? tx : t
    const textNotice = isPrivate ? tx.privateDetails : `${tx.publicDetails} ${tx.training}`
    // A refresh during generation loses the in-memory draft. Read the saved
    // owner's prompt only for that result, without putting it in the receipt.
    const { data: restored } = usePetResource<CloudPet>(
        result?.mode === 'text' && !job.prompt && savedPetId && session ? '/' + savedPetId : null,
    )
    const prompt = restored?.is_mine && restored.id === savedPetId ? restored.prompt ?? '' : job.prompt

    function describe(value: string) {
        if (busy) return
        setResult(undefined)
        job.describe(value)
    }

    function select(file?: File) {
        if (!session || busy || !file) return
        setResult(undefined)
        void job.select(file)
    }

    return <PageContainer alignItems="items-start" outerClassName="max-h-dvh" className={'pet-generator ' + current.fontClass}>
        <SEO siteName={current.pet.title} title={intro.heading} description={intro.intro} />
        <div className="pg-layout">
            <div className="pg-create">
                <h1 className="sr-only">{intro.heading}</h1>
                <GenerationModePicker<PetMode> className="pg-mode" current={current} value={job.mode} busy={busy}
                    options={[
                        { value: 'photo', label: tx.modePhoto, icon: 'pixelarticons:image' },
                        { value: 'text', label: tx.modeText, icon: 'pixelarticons:notes', unavailable: !textEnabled },
                    ]}
                    onChange={mode => {
                        if (job.mode === mode) return
                        setResult(undefined)
                        setDragging(false)
                        job.changeMode(mode)
                    }} />
                <form className="pg-upload" aria-labelledby="pg-upload-title" action={job.text ? '/api/pets/text-jobs' : '/api/pets/photo-jobs'}
                    method="post" encType="multipart/form-data" onSubmit={event => {
                        event.preventDefault()
                        const submitter = event.nativeEvent.submitter
                        if (!result && submitter instanceof HTMLButtonElement) void job.generate(submitter.value)
                    }}>
                    <h2 id="pg-upload-title">{job.text
                        ? <label htmlFor="pg-prompt">{current.generate.textTitle}</label>
                        : current.generate.uploadTitle}</h2>
                    {job.text ? <>
                        <div className="vp-switch pg-species" role="group" aria-label={current.pet.species.switcherLabel}>
                            {(['dog', 'cat'] as const).map(species => <button type="button" key={species}
                                aria-pressed={job.species === species} disabled={busy}
                                onClick={() => {
                                    if (job.species === species) return
                                    setResult(undefined)
                                    job.chooseSpecies(species)
                                }}>
                                <Icon icon={'pixelarticons:pet-' + species} aria-hidden="true" />
                                {current.pet.species[species]}
                            </button>)}
                        </div>
                        <div className="pg-description">
                            <textarea ref={description} id="pg-prompt" required dir="auto"
                                aria-describedby={showVisibility ? 'pg-count pet-photo-scope' : 'pg-count'}
                                value={prompt} maxLength={PET_PROMPT_LIMIT} rows={5}
                                placeholder={busy || result ? undefined : tx[job.species]} autoComplete="off" disabled={busy}
                                onChange={event => describe(event.target.value)} />
                            <small id="pg-count">{prompt.length} / {PET_PROMPT_LIMIT}</small>
                        </div>
                    </> : session ? <label className="pg-drop" htmlFor="pg-file" data-dragging={dragging}
                        onDragOver={event => {
                            event.preventDefault()
                            if (!busy) setDragging(true)
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={event => {
                            event.preventDefault()
                            setDragging(false)
                            select(event.dataTransfer.files[0])
                        }}>
                        <input id="pg-file" type="file" name="file" accept="image/jpeg,image/png,image/webp"
                            aria-describedby={showVisibility ? 'pet-photo-scope' : undefined}
                            disabled={busy} onChange={event => {
                                select(event.currentTarget.files?.[0])
                                event.currentTarget.value = ''
                            }} />
                        {job.photo && job.preview ? <img src={job.preview} alt="" /> :
                            <><Icon icon="pixelarticons:image-plus" aria-hidden="true" />
                                <span className="pg-drop-hint">{t.drop}</span></>}
                        <span className="pg-choose">{job.photo ? t.another : current.pet.photo.choose}</span>
                        {!job.photo && <small>JPG · PNG · WebP</small>}
                    </label> : <div className="pg-guest">
                        <Icon icon="pixelarticons:camera" aria-hidden="true" />
                        <p>{t.login}</p>
                        <GenerationSignIn current={current} />
                    </div>}
                    {job.error && <p role="alert">{job.error}</p>}
                    {showVisibility && <>
                        <GenerationVisibility current={current} {...job.visibility} onUpgrade={() => petProGate('private')} helpId="pet-photo-scope"
                            helpText={`${job.text ? textNotice : current.petLibrary.photoVisibility} ${current.petLibrary.visibilityLocked}`} />
                        {job.userId && <>
                            <GeneratedLicenseCard current={current} isPublic={!isPrivate} isPro={isPro} hasParent={false}
                                code={isPro ? 'entropydrop-commercial-1.0' : 'cc-by-nc-4.0'} onUpgrade={() => { petProGate('commercial'); void navigate('/pro') }} />
                            <PetQueuePreview key={job.mode + String(isPro)} current={current} isPro={isPro} mode={job.mode} />
                            {!job.text && job.photo && isPrivate && <div id="pet-photo-private" className="text-xs leading-relaxed text-white/75">
                                {current.skinLicense.referenceConsent}
                            </div>}
                        </>}
                    </>}
                    {showVisibility && job.retryProfile && <button type="button" className="vp-btn" onClick={job.retryProfile}>
                        {current.common.requestFailed} · {current.collection.retry}
                    </button>}
                    {job.requestId && job.error
                        ? <button className="vp-btn" type="button" onClick={job.retry}>{current.collection.retry}</button>
                        : !result && <button className="vp-btn vp-main pg-submit" type="submit"
                            name="action" value={publish ? 'publish' : 'generate'}
                            aria-describedby={submitDescription}
                            disabled={!job.canGenerate}>
                            <Icon icon={busy ? 'pixelarticons:clock' : 'pixelarticons:zap'} aria-hidden="true" />
                            {busy ? current.generate.btnGenerating : publish ? t.generatePublic : t.generate}
                        </button>}
                </form>
                <section className="pg-preview" aria-labelledby="pg-preview-title">
                    {result || (busy && !job.error) ? <>
                        <div className="pg-row">
                            <h2 id="pg-preview-title" tabIndex={-1} ref={resultHeading}>
                                {result ? t.result : current.nav.generate}
                            </h2>
                            {result?.mode === 'text' && savedPetId && currentRecord &&
                                <button type="button" className="pg-link pg-view-details" aria-haspopup="dialog"
                                    onClick={() => setSelected(currentRecord)}>
                                    <Icon icon="pixelarticons:notes" aria-hidden="true" />
                                    {tx.details}
                                </button>}
                            {savedPetId && <div className="ml-auto flex flex-col items-end gap-1 text-xs text-white/70">
                                <span className="pg-saved" role="status">
                                    <Icon icon="pixelarticons:check" aria-hidden="true" />{current.petLibrary.total}
                                </span>
                                <PetId id={savedPetId} />
                            </div>}
                        </div>
                        {result ? <LivePet key={result.id} current={current} onReady={() => setShown(result.id)} paper={{ kind: 'photo', id: result.id }}
                            design={{ ...result, name: current.pet.species[result.species] }} />
                            : <div className="pg-wait">
                                {typeof job.phase === 'object'
                                    ? <GenerationQueueNotice current={current} isPro={isPro} onUpgrade={() => petProGate('priority')} count={job.phase.ahead}
                                        positionLabel={job.phase.ahead ? t.ahead.replace('{count}', String(job.phase.ahead)) : t.waiting} />
                                    : <div role="status" className="flex flex-col items-center gap-3">
                                        <Icon icon="pixelarticons:reload" className="text-[2.6rem] text-[#a6df7a] motion-safe:animate-spin" aria-hidden="true" />
                                        {job.phase || current.generate.btnGenerating}
                                    </div>}
                            </div>}
                    </> : job.text ? <>
                        <div className="pg-row">
                            <h2 id="pg-preview-title"><Icon icon="pixelarticons:notes" aria-hidden="true" />{t.example}</h2>
                            <button type="button" className="pg-example-action" onClick={() => {
                                describe(tx[job.species])
                                description.current?.focus()
                            }}>{tx.useExample}<Icon icon="pixelarticons:arrow-right" aria-hidden="true" /></button>
                        </div>
                        <LivePet key={job.species} current={current} design={{ species: job.species,
                            name: current.pet.species[job.species], config: textDesigns[job.species] }} />
                        <p className="pg-example-copy">{tx[job.species]}</p>
                    </> : <PhotoExamples current={current} />}
                    {result && <div className="pg-actions">
                        <Link className="vp-btn" {...workshopLink(result, savedPetId)}>
                            <Icon icon="pixelarticons:edit" aria-hidden="true" />{t.edit}
                        </Link>
                        {savedPetId && <Link className="vp-btn vp-main" to={petLibraryPath(job.userId) + '?view=' + savedPetId}>
                            <Icon icon="pixelarticons:folder" aria-hidden="true" />{current.nav.myPets}
                        </Link>}
                    </div>}
                </section>
            </div>
            <aside className="pg-history" aria-labelledby="pg-history-title">
                <div className="pg-row">
                    <h2 id="pg-history-title"><Icon icon="pixelarticons:book-open" aria-hidden="true" />{t.recent}</h2>
                    <Link className="pg-link" to={petLibraryPath(job.userId)}><Icon icon="pixelarticons:folder" aria-hidden="true" />{current.nav.myPets}</Link>
                </div>
                {history.error ? <div className="pg-empty">
                    <p role="alert">{current.common.requestFailed}</p>
                    <button className="vp-btn" type="button" onClick={history.reload}>{current.collection.retry}</button>
                </div> : recent.length ? <div className="pet-recent-list custom-scrollbar">
                    {recent.map(item => <button type="button" key={item.id} aria-haspopup="dialog"
                        onClick={() => setSelected(item)}>
                        <Thumbnail design={item} url={thumbs[item.id]} current={current} />
                        <span>{current.pet.species[item.species]}{item.mode === 'text' && <span className="pg-text-label"> · {tx.text}</span>}<time dateTime={item.date}>{formatDate(item.date, current.lang)}</time></span>
                    </button>)}
                </div> : <div className="pg-empty">
                    <Icon icon="pixelarticons:notes-delete" aria-hidden="true" />
                    <p>{session && !history.data ? current.common.pageLoading : t.empty}</p>
                    <Link className="pg-link" to="/pet/discover">{current.nav.discover}<Icon icon="pixelarticons:chevron-right" aria-hidden="true" /></Link>
                </div>}
                <h2><Icon icon="pixelarticons:edit" aria-hidden="true" />{t.manual}</h2>
                <FirstPets current={current} />
            </aside>
        </div>
        {selected && (selected.savedPetId
            ? <PetDetail current={current} id={selected.savedPetId} session={session} ownerId={job.userId}
                close={closeDetail} unavailable={<ReceiptPreview current={current} item={selected} close={() => closeDetail(true)} />} />
            : <ReceiptPreview current={current} item={selected} close={() => closeDetail()} />)}
    </PageContainer>
}

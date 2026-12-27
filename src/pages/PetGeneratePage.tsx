import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { PageContainer } from '../components/PageContainer'
import { SEO } from '../components/SEO'
import { useAuthSession } from '../hooks/useAuthSession'
import { formatDate } from '../utils/date'
import { speciesPath, type PetSpecies } from '../utils/petRoute'
import { GenerationSignIn } from './GenerationSignIn'
import { withPhotoJob } from './pet/petHistory'
import { parsePetProject } from './pet/petProject'
import { usePetResource } from './petLibrary/api'
import { PhotoExamples } from './petLibrary/PhotoExamples'
import { FirstPets, LivePet, Thumbnail } from './petLibrary/Preview'
import { SavePet } from './petLibrary/SavePet'
import { usePetPhoto } from './petLibrary/usePetPhoto'
import { useThumbnails, type Design } from './petLibrary/useThumbnails'
import './petLibrary/library.css'
import './petLibrary/generate.css'

type Result = Design & { code: string }
type History = { items: { id: string, created_at: string, license: { code: string },
    result: { species: PetSpecies, config: object } }[] }

export default function PetGeneratePage({ current }: { current: LangData }) {
    const session = useAuthSession()
    return <Generator key={session} current={current} session={session} />
}

function Generator({ current, session }: { current: LangData, session: string | null }) {
    const t = current.pet.fromPhoto
    const navigate = useNavigate()
    const [result, setResult] = useState<Result>()
    const [dragging, setDragging] = useState(false)
    const resultHeading = useRef<HTMLHeadingElement>(null)
    const history = usePetResource<History>(session ? '/photo-jobs' : null)
    const recent = useMemo(() => history.data?.items.flatMap(item => {
        const project = parsePetProject(JSON.stringify(item.result.config))
        if (project?.species !== item.result.species) return []
        return [{ id: item.id, species: project.species, config: project.pet,
            code: item.license.code, date: item.created_at }]
    }) ?? [], [history.data])
    const thumbs = useThumbnails(recent)

    function showResult(next: Result) {
        setResult(next)
        requestAnimationFrame(() => {
            resultHeading.current?.focus({ preventScroll: true })
            resultHeading.current?.closest('section')?.scrollIntoView({ block: 'nearest' })
        })
    }

    const job = usePetPhoto({
        current, session, open: true,
        apply(project, id, code) {
            showResult({ id, code, species: project.species, config: project.pet })
            history.reload()
        },
    })
    const busy = !!job.requestId || !!job.phase

    function select(file?: File) {
        if (!session || busy || !file) return
        setResult(undefined)
        void job.select(file)
    }

    return <PageContainer alignItems="items-start" outerClassName="max-h-dvh" className={'pet-generator ' + current.fontClass}>
        <SEO title={t.heading} description={t.intro} />
        <div className="pg-layout">
            <div className="pg-create">
                <div className="pg-heading">
                    <h1><Icon icon="pixelarticons:camera" aria-hidden="true" />{t.heading}</h1>
                    <p>{t.intro}</p>
                </div>
                <form className="pg-upload" aria-labelledby="pg-upload-title" action="/api/pets/photo-jobs"
                    method="post" encType="multipart/form-data" onSubmit={event => {
                        event.preventDefault()
                        if (!result) void job.generate()
                    }}>
                    <h2 id="pg-upload-title">{current.generate.uploadTitle}</h2>
                    {session ? <label className="pg-drop" htmlFor="pg-file" data-dragging={dragging}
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
                            disabled={busy} aria-describedby="pg-help" onChange={event => {
                                select(event.currentTarget.files?.[0])
                                event.currentTarget.value = ''
                            }} />
                        {job.photo && job.preview ? <img src={job.preview} alt="" /> :
                            <><Icon icon="pixelarticons:image-plus" aria-hidden="true" />
                                <span className="pg-drop-hint">{t.drop}</span></>}
                        <span className="pg-choose">{job.photo ? t.another : current.pet.photo.choose}</span>
                        {!job.photo && <small>JPG · PNG · WebP · ≤ 20 MB</small>}
                    </label> : <div className="pg-guest">
                        <Icon icon="pixelarticons:camera" aria-hidden="true" />
                        <p>{t.login}</p>
                        <GenerationSignIn current={current} />
                    </div>}
                    <p id="pg-help">{t.help}</p>
                    {job.error && <p role="alert">{job.error}</p>}
                    {job.requestId && job.error
                        ? <button className="vp-btn" type="button" onClick={job.retry}>{current.collection.retry}</button>
                        : !result && <button className="vp-btn vp-main pg-submit" type="submit"
                            disabled={!session || !job.photo || busy}>
                            <Icon icon={busy ? 'pixelarticons:clock' : 'pixelarticons:zap'} aria-hidden="true" />
                            {busy ? current.generate.btnGenerating : t.generate}
                        </button>}
                </form>
                <section className="pg-preview" aria-labelledby="pg-preview-title">
                    {result || (busy && !job.error) ? <>
                        <div className="pg-row">
                            <h2 id="pg-preview-title" tabIndex={-1} ref={resultHeading}>
                                {result ? t.result : current.nav.generate}
                            </h2>
                        </div>
                        {result ? <LivePet key={result.id} current={current}
                            design={{ ...result, name: current.pet.species[result.species] }} />
                            : <div className="pg-wait" role="status">
                                <Icon icon="pixelarticons:reload" className="motion-safe:animate-spin" aria-hidden="true" />
                                {job.phase || current.generate.btnGenerating}
                            </div>}
                    </> : <PhotoExamples current={current} />}
                    {result && <div className="pg-actions">
                        <button className="vp-btn" type="button" onClick={() => void navigate(speciesPath(result.species), {
                            state: { petPhoto: { id: result.id, config: result.config, code: result.code } },
                        })}>
                            <Icon icon="pixelarticons:edit" aria-hidden="true" />{t.edit}
                        </button>
                        <SavePet className="vp-btn vp-main" key={result.id} current={current} species={result.species}
                            config={withPhotoJob(result.config, result.id, result.code)} />
                    </div>}
                </section>
            </div>
            <aside className="pg-history" aria-labelledby="pg-history-title">
                <div className="pg-row">
                    <h2 id="pg-history-title"><Icon icon="pixelarticons:book-open" aria-hidden="true" />{t.recent}</h2>
                    <Link className="pg-link" to="/pet/mine"><Icon icon="pixelarticons:folder" aria-hidden="true" />{current.nav.myPets}</Link>
                </div>
                {history.error ? <div className="pg-empty">
                    <p role="alert">{current.common.requestFailed}</p>
                    <button className="vp-btn" type="button" onClick={history.reload}>{current.collection.retry}</button>
                </div> : recent.length ? <div className="pet-recent-list custom-scrollbar">
                    {recent.map(item => <button type="button" key={item.id} aria-pressed={item.id === result?.id}
                        disabled={busy} onClick={() => { job.reset(); showResult(item) }}>
                        <Thumbnail design={item} url={thumbs[item.id]} current={current} />
                        <span>{current.pet.species[item.species]}<time dateTime={item.date}>{formatDate(item.date, current.lang)}</time></span>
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
    </PageContainer>
}

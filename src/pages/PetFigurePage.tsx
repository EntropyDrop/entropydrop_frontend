import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { buildCat, disposeCat } from '@entropydrop/voxel-pet/cat'
import { buildDog, disposeDog } from '@entropydrop/voxel-pet/dog'
import { applyFrozenPose, type FrozenPose } from '@entropydrop/voxel-pet/workshop'
import type { LangData } from '../constants/lang'
import { PageContainer } from '../components/PageContainer'
import { SEO } from '../components/SEO'
import { Footer } from '../components/Footer'
import { useAuthSession } from '../hooks/useAuthSession'
import { parsePetProject, type PetProject } from './pet/petProject'
import { canRemix, explain, usePetResource, type CloudPet } from './petLibrary/api'
import type { PhotoRecord } from './petLibrary/photoReceipt'
import { LivePet } from './petLibrary/Preview'
import { Dialog } from './petLibrary/Dialog'
import { FigureTabs } from './figure/FigureTabs'
import type { PaperDraft } from './figure/petPaper/types'
import { captureParts, capturePrintBlocks } from './figure/petPaper/capture'
import './petLibrary/library.css'
import './figure/petPaper/paper.css'

const PaperDesk = lazy(() => import('./figure/petPaper/PaperDesk').then(m => ({ default: m.PaperDesk })))
const PetPrintDesk = lazy(() => import('./figure/petPrint/PetPrintDesk'))

type Props = { current: LangData; print?: boolean }

export default function PetFigurePage({ current, print }: Props) {
    const session = useAuthSession()
    const { state, key } = useLocation()
    const draft: PaperDraft | undefined = state?.paper
    const t = print ? current.petPrint : current.petPaper
    return <PageContainer outerClassName="max-h-dvh" gap="gap-4" className={'pet-paper ' + current.fontClass}>
        <SEO title={t.title} description={t.empty} />
        <div className="pp-header">
            <h1><Icon icon={print ? "pixelarticons:box" : "pixelarticons:scissors"} aria-hidden="true" />{t.title}</h1>
            <FigureTabs current={current} pet print={print} />
        </div>
        {draft?.pose && draft.source?.id
            ? <ResolvePet print={print} key={JSON.stringify([session, key])} current={current} draft={draft} />
            : <ChoosePet print={print} current={current} />}
        <Footer current={current} />
    </PageContainer>
}

function ChoosePet({ current, print, error, reload }: Props & { error?: string; reload?: () => void }) {
    return <section className="pp-empty">
        <div className="pp-examples" aria-hidden="true">
            <img src="/images/pet-starters/corgi.webp" alt="" width={608} height={400} />
            <img src="/images/pet-starters/orange-tabby.webp" alt="" width={608} height={400} />
        </div>
        <p role={error ? 'alert' : undefined}>{error ?? (print ? current.petPrint.empty : current.petPaper.empty)}</p>
        <div className="pp-row">
            {reload && <button className="vp-btn" type="button" onClick={reload}>{current.collection.retry}</button>}
            <Link to="/pet/discover" className="vp-btn vp-main">
                <Icon icon="pixelarticons:search" aria-hidden="true" />{current.petLibrary.title}
            </Link>
            <Link to="/pet/mine" className="vp-btn">
                <Icon icon="pixelarticons:folder" aria-hidden="true" />{current.nav.myPets}
            </Link>
        </div>
    </section>
}

// Only the joint snapshot and the source ID travel through browser history.
// Ask for the currently authorized design again on refresh or account change.
function ResolvePet({ current, draft, print }: Props & { draft: PaperDraft }) {
    const { source, pose } = draft
    const path = source.kind === 'photo' ? '/photo-jobs'
        : source.kind === 'pet' && /^[A-Za-z0-9]{16}$/.test(source.id) ? '/' + source.id : null
    const { data, error, reload } = usePetResource<CloudPet | { items: PhotoRecord[] }>(path)
    const pet = data && 'config' in data ? data : undefined
    const receipt = data && 'items' in data ? data.items.find(item => item.id === source.id) : undefined
    const design = pet ?? receipt?.result
    const project = useMemo(() => design && parsePetProject(JSON.stringify(design.config)), [design])
    if (error) return <ChoosePet print={print} current={current} error={explain(error, current)} reload={reload} />
    if (path && !data) return <p role="status">{current.common.pageLoading}</p>
    if (source.kind === 'pet' && (!pet || pet.id !== source.id || !canRemix(pet))) {
        return <ChoosePet print={print} current={current} error={current.petLibrary.unavailable} />
    }
    if (source.kind === 'pet' && pet?.revision !== source.revision) {
        return <ChoosePet print={print} current={current} error={current.petLibrary.conflict} />
    }
    if (!project || project.species !== design?.species) return <ChoosePet print={print} current={current} error={current.petPaper.failed} />
    const name = pet?.name ?? current.pet.species[project.species]
    const credit = pet?.is_public && pet.license.public_license === 'cc-by-nc-4.0'
        ? (pet.creator || pet.creator_id) + ' · ' + pet.id + ' · CC BY-NC 4.0' : 'EntropyDrop Pets'
    return <Project print={print} current={current} draft={draft} project={project} pose={pose} name={name} credit={credit} />
}

function makeModel(project: PetProject, pose: FrozenPose, print = false) {
    const model = project.species === 'cat' ? buildCat(project.pet) : buildDog(project.pet)
    try {
        if (!applyFrozenPose(model, pose) || !Number.isFinite(pose.camera?.azimuth) || !Number.isFinite(pose.camera?.elevation)) return null
        return print ? capturePrintBlocks(model, pose) : captureParts(model, pose)
    } finally {
        if (project.species === 'cat') disposeCat(model)
        else disposeDog(model)
    }
}

function Project({ current, draft, project, pose, name, credit, print }: Props & {
    project: PetProject; draft: PaperDraft; pose: FrozenPose; name: string; credit: string
}) {
    const [editing, setEditing] = useState<{ height?: number } | null>(null)
    const { state, pathname } = useLocation()
    const navigate = useNavigate()
    const model = useMemo(() => {
        try { return makeModel(project, pose, print) }
        catch { return null }
    }, [project, pose, print])
    const props = { current, name, credit, pose, species: project.species }
    return <>
        <Suspense fallback={<p role="status">{current.common.pageLoading}</p>}>
            {Array.isArray(model) ? <PetPrintDesk {...props} blocks={model} initialHeight={state?.height} edit={height => setEditing({ height })} />
                : model ? <PaperDesk {...props} model={model} edit={() => setEditing({})} />
                : <ChoosePet print={print} current={current} error={current.petPaper.failed} />}
        </Suspense>
        {editing && <Dialog current={current} title={current.petPaper.edit} className="pp-editor" close={() => setEditing(null)}>
            <LivePet current={current} design={{ name, species: project.species, config: project.pet }}
                initialPose={pose} print={print} paper={draft.source} onConfirm={next => {
                    navigate(pathname, { replace: true, state: { ...state, ...editing, paper: { ...draft, pose: next } } })
                }} />
        </Dialog>}
    </>
}

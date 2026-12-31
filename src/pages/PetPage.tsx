import { track } from '../utils/analytics'
import { Link, useLocation } from 'react-router-dom'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import { PageContainer } from '../components/PageContainer'
import type { LangData } from '../constants/lang'
import { PET_PHOTO_ENABLED } from '../constants/petPhoto'
import { useAuthSession } from '../hooks/useAuthSession'
import { petLibraryPath, resolveSpeciesFromLocation, type PetSpecies } from '../utils/petRoute'
import { PetWorkshop } from './PetWorkshop'
import { parsePetProject } from './pet/petProject'
import { SavePet } from './petLibrary/SavePet'
import { FromPhoto } from './petLibrary/FromPhoto'
import { canRemix, explain, usePetResource, type CloudPet } from './petLibrary/api'

export function PetPage({ current }: { current: LangData }) {
    const location = useLocation()
    const params = new URLSearchParams(location.search)
    const remix = params.has('remix')
    const editing = params.get(remix ? 'remix' : 'edit')
    const session = useAuthSession()
    const species = resolveSpeciesFromLocation(location.pathname, location.search)
    return <SiteWorkshop key={editing ? JSON.stringify([editing, remix, session, species]) : 'local'}
        current={current} editing={editing} remix={remix} species={species} session={session} />
}

function SiteWorkshop({ current, editing, remix, species, session }: {
    current: LangData, editing: string | null, remix: boolean, species: PetSpecies, session: string | null
}) {
    const valid = editing && /^[A-Za-z0-9]{16}$/.test(editing)
    const { data, error, reload } = usePetResource<CloudPet>(valid && (session || remix) ? '/' + editing : null)
    const source = data && (remix ? canRemix(data) : data.is_mine) &&
        data.species === species && data.schema_version === 1 ? data : undefined
    const initial = source && parsePetProject(JSON.stringify(source.config))
    if (editing && initial?.species !== species) {
        const reason = !session && !remix ? current.petLibrary.login : error ? explain(error, current)
            : !valid || data ? current.petLibrary.unavailable : current.common.pageLoading
        return <PageContainer className="items-center justify-center">
            <p role="status">{reason}</p>
            {error && <button type="button" className="vp-btn" onClick={reload}>{current.collection.retry}</button>}
            <Link to="/pet/mine">{current.nav.myPets} →</Link>
        </PageContainer>
    }
    const cat = species === 'cat'
    const copy = current.pet.seo
    return <PetWorkshop
        current={current}
        onInteraction={track}
        initialProject={initial ?? undefined}
        compactSpecies={!PET_PHOTO_ENABLED}
        photoTool={PET_PHOTO_ENABLED && !editing ? apply => <FromPhoto key={session} current={current} session={session} apply={apply} /> : undefined}
        accountTools={(kind, config) => <SavePet key={JSON.stringify([session, kind])}
            current={current} species={kind} config={config} source={source} updating={!!source && !remix} />}
        seo={<>
            <SEO siteName={current.pet.title} title={cat ? copy.catTitle : copy.dogTitle} description={cat ? copy.catDescription : copy.dogDescription} />
            {source && <div className="vp-editing">
                <Link to={remix ? '/pet/discover?view=' + source.id : petLibraryPath(source.creator_id)}>
                    ← {remix ? current.petLibrary.source : current.nav.myPets}
                </Link>
                <bdi>{source.name}</bdi>
                {remix && source.creator && <bdi>@{source.creator}</bdi>}
            </div>}
        </>}
        footer={<Footer current={current} />}
    />
}

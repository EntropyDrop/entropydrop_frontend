import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import { PageContainer } from '../components/PageContainer'
import type { LangData } from '../constants/lang'
import { useAuthSession } from '../hooks/useAuthSession'
import { resolveSpeciesFromLocation, type PetSpecies } from '../utils/petRoute'
import { PetWorkshop } from './PetWorkshop'
import { parsePetProject } from './pet/petProject'
import type { PetConfigUnion } from './pet/PetViewportStage'
import { Dialog } from './petLibrary/Dialog'
import { explain, petRequest, usePetResource, type CloudPet } from './petLibrary/api'

function SavePet({ current, species, config, existing }: {
    current: LangData, species: PetSpecies, config: PetConfigUnion, existing?: CloudPet
}) {
    const t = current.petLibrary
    const session = useAuthSession()
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState(existing?.name ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const title = existing ? t.update : t.save

    async function save(copy: boolean) {
        if (busy || !name.trim() || !session) return
        setError('')
        setBusy(true)
        try {
            const design = { name: name.trim(), config, schema_version: 1 }
            if (!existing || copy) await petRequest('', 'POST', { ...design, species })
            else await petRequest('/' + existing.id, 'PATCH', { ...design, revision: existing.revision })
            void navigate('/pet/mine', { replace: !!existing })
        } catch (reason) {
            setError(explain(reason, current))
        } finally { setBusy(false) }
    }

    return <>
        <button type="button" title={title} aria-label={title} className="pet-tool-btn pet-cloud"
            onClick={() => { setError(''); setOpen(true) }}>
            <Icon icon="pixelarticons:cloud-upload" aria-hidden="true" className="text-lg" />
            <span>{title}</span>
        </button>
        {open && <Dialog current={current} title={title} busy={busy} close={() => setOpen(false)}>
            {!session ? <p>{t.login}</p> : <form onSubmit={(event: FormEvent) => { event.preventDefault(); void save(false) }}>
                <label>{current.collection.name}
                    <input data-focus required maxLength={32} value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
                </label>
                <p>{existing?.is_public ? t.editPublic : t.hint}</p>
                {error && <p role="alert">{error}</p>}
                <div className="vp-actions">
                    {existing && <button type="button" className="vp-btn" disabled={busy || !name.trim()} onClick={() => void save(true)}>{t.copy}</button>}
                    <button type="submit" className="vp-btn vp-main" disabled={busy || !name.trim()}>{busy ? current.mcmodal.saving : title}</button>
                </div>
            </form>}
            <Link className="vp-text-link" to="/pet/mine">{current.nav.myPets} →</Link>
        </Dialog>}
    </>
}

export function PetPage({ current }: { current: LangData }) {
    const location = useLocation()
    const editing = new URLSearchParams(location.search).get('edit')
    const session = useAuthSession()
    const species = resolveSpeciesFromLocation(location.pathname, location.search)
    return <SiteWorkshop key={editing ? JSON.stringify([editing, session, species]) : 'local'}
        current={current} editing={editing} species={species} session={session} />
}

function SiteWorkshop({ current, editing, species, session }: {
    current: LangData, editing: string | null, species: PetSpecies, session: string | null
}) {
    const valid = editing && /^[A-Za-z0-9]{16}$/.test(editing)
    const { data, error, reload } = usePetResource<CloudPet>(valid && session ? '/' + editing : null)
    const existing = data?.is_mine && data.species === species && data.schema_version === 1 ? data : undefined
    const initial = existing && parsePetProject(JSON.stringify(existing.config))
    if (editing && initial?.species !== species) {
        const reason = !session ? current.petLibrary.login : error ? explain(error, current)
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
        initialProject={initial ?? undefined}
        accountTools={(kind, config) => <SavePet key={JSON.stringify([session, kind])}
            current={current} species={kind} config={config} existing={existing} />}
        seo={<>
            <SEO title={cat ? copy.catTitle : copy.dogTitle} description={cat ? copy.catDescription : copy.dogDescription} />
            {existing && <div className="vp-editing">
                <Link to="/pet/mine">← {current.nav.myPets}</Link>
                <bdi>{existing.name}</bdi>
                <span>{existing.is_public ? current.collection.public : current.collection.private}</span>
            </div>}
        </>}
        footer={<Footer current={current} />}
    />
}

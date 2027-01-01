import { track } from '../../utils/analytics'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { SkinLicenseNotice } from '../../components/SkinLicenseNotice'
import type { LangData } from '../../constants/lang'
import { useAuthSession } from '../../hooks/useAuthSession'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { petLibraryPath, type PetSpecies } from '../../utils/petRoute'
import { photoJob } from '../pet/petHistory'
import type { PetConfigUnion } from '../pet/PetViewportStage'
import { Dialog } from './Dialog'
import { PetPolicyNotice } from './PetPolicyNotice'
import { explain, petRequest, petSourceMode, viewerRights, type CloudPet } from './api'

export function SavePet({ current, species, config, source, updating = false, className = 'pet-tool-btn pet-cloud' }: {
    current: LangData, species: PetSpecies, config: PetConfigUnion, source?: CloudPet, updating?: boolean, className?: string
}) {
    const t = current.petLibrary
    const session = useAuthSession()
    const { user, isLoading, refresh } = useCurrentUser()
    const pro = user?.is_pro === true
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState(source?.name ?? '')
    const [publish, setPublish] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const title = updating ? t.update : t.save
    const job = photoJob(config)
    const isPublic = source && updating ? source.is_public : !pro || publish
    const privateReadOnly = !isPublic && !pro
    const rights = source ? viewerRights(source) : job?.code ?? 'original-work'
    // A legacy public design may be visible without a reuse license. Editing preserves it.
    const legacyPublic = updating && isPublic && source?.license.public_license === null
    const notice = !isPublic || legacyPublic ? current.skinLicense.uploadConsent : t.publishNotice

    const canSave = !busy && !!name.trim() && !!session && !!user && !privateReadOnly

    async function save(copy: boolean) {
        if (!canSave) return
        setError('')
        setBusy(true)
        try {
            const design = { name: name.trim(), config, schema_version: 1 }
            if (updating && source && !copy) {
                await petRequest('/' + source.id, 'PATCH', { ...design, revision: source.revision })
            } else {
                const provenance = source ? { parent_id: source.id }
                    : job ? { photo_job_id: job.id } : {}
                await petRequest('', 'POST', { ...design, species, is_public: copy ? !pro : isPublic, ...provenance })
            }
            const props = {
                species, breed: config.preset,
                visibility: (copy ? !pro : isPublic) ? 'public' : 'private',
                mode: source ? petSourceMode(source.source_type) : job ? (job.mode ?? 'photo') : 'manual',
            }
            track('pet_save', props)
            if (source && !updating) track('pet_remix', props)
            void navigate(petLibraryPath(user.id), { replace: !!source })
        } catch (reason) {
            setError(explain(reason, current))
            if (reason instanceof Error && reason.message === 'pet_private_pro_required') void refresh(true)
        } finally { setBusy(false) }
    }

    return <>
        <button type="button" title={title} aria-label={title} className={className}
            onClick={() => { setError(''); setPublish(job?.isPublic === true); setOpen(true) }}>
            <Icon icon="pixelarticons:cloud-upload" aria-hidden="true" className="text-lg" />
            <span>{title}</span>
        </button>
        {open && <Dialog current={current} title={title} busy={busy} close={() => setOpen(false)}>
            {!session ? <p>{t.login}</p> : isLoading ? <p role="status">{current.common.pageLoading}</p>
                : !user ? <button type="button" className="vp-btn" onClick={() => void refresh(true)}>{t.tryAgain}</button>
                : privateReadOnly ? <p>{t.privateExpired}</p>
                : <form onSubmit={(event: FormEvent) => { event.preventDefault(); void save(false) }}>
                <label>{current.collection.name}
                    <input data-focus required maxLength={32} value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
                </label>
                <div className="vp-license">
                    {!updating && <label>{current.collection.visibility}
                        <select value={isPublic ? 'public' : 'private'} onChange={e => setPublish(e.target.value === 'public')}>
                            <option value="private" disabled={!pro}>{current.collection.private} · Pro</option>
                            <option value="public">{current.collection.public}</option>
                        </select>
                    </label>}
                    <p>
                        {updating && <strong>{isPublic ? current.collection.public : current.collection.private} · </strong>}
                        {t.visibilityLocked}
                    </p>
                    {!updating && !pro && <p className="vp-pro-note">{current.edit.privateProRequired}</p>}
                    {isPublic && <p>{updating ? t.editPublic : t.hint}</p>}
                    <SkinLicenseNotice current={current} code={rights} isPublic={isPublic}
                        publicLicense={updating ? source?.license.public_license : undefined} />
                    {legacyPublic && !pro && <p>{t.publicCopy} · {t.publishNotice}</p>}
                    <PetPolicyNotice current={current} message={notice} />
                </div>
                {error && <p role="alert">{error}</p>}
                <div className="vp-actions">
                    {updating && <button type="button" className="vp-btn" disabled={!canSave}
                        onClick={() => void save(true)}>{pro ? t.copy : t.publicCopy}</button>}
                    <button type="submit" className="vp-btn vp-main" disabled={!canSave}>{busy ? current.mcmodal.saving : title}</button>
                </div>
            </form>}
            <Link className="vp-text-link" to={petLibraryPath(user?.id)}>{current.nav.myPets} →</Link>
        </Dialog>}
    </>
}

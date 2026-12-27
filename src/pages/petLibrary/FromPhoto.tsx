import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { parsePetProject, type PetProject } from '../pet/petProject'
import { Dialog } from './Dialog'
import { usePetPhoto } from './usePetPhoto'
import './fromPhoto.css'

export function FromPhoto({ current, session, apply }: {
    current: LangData
    session: string | null
    apply: (project: PetProject, jobId: string, licenseCode: string) => void
}) {
    const t = current.pet.fromPhoto
    const { user } = useCurrentUser()
    const [open, setOpen] = useState(false)
    const { requestId, photo, preview, phase, error, reset, select, generate, retry } = usePetPhoto({
        current, session, open,
        apply(project, id, code) {
            apply(project, id, code)
            close()
        },
    })
    function close() {
        reset()
        setOpen(false)
    }

    // Apply once as an undoable edit. Only a generated config and receipt cross routes.
    const location = useLocation()
    const navigate = useNavigate()
    const applied = useRef(false)
    useEffect(() => {
        const incoming = location.state?.petPhoto
        if (!incoming || applied.current) return
        applied.current = true
        const project = parsePetProject(JSON.stringify(incoming.config))
        if (session && project && typeof incoming.id === 'string' && typeof incoming.code === 'string') {
            apply(project, incoming.id, incoming.code)
        }
        void navigate(location.pathname, { replace: true, state: null })
    }, [location, session, apply, navigate])

    return <>
        <button type="button" className="pet-tool-btn pet-from-photo" title={t.title}
            onClick={() => setOpen(true)}>
            <Icon icon="pixelarticons:camera" aria-hidden="true" className="text-base text-[#a6df7a]" />
            <span>{requestId ? t.resume : t.title}</span>
        </button>
        {open && <Dialog current={current} title={t.title} close={close} busy={!!phase && !requestId}>
            {!session ? <p>{t.login}</p> : <>
                {!requestId && <>
                    <p>{t.help}</p>
                    {user && !user.is_pro && <p className="vp-pro-note">{current.edit.privateProRequired}</p>}
                    <label className="vp-photo-target">
                        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!phase} data-focus
                            onChange={event => {
                                const file = event.target.files?.[0]
                                event.target.value = ''
                                if (file) void select(file)
                            }} />
                        {photo && preview ? <img src={preview} alt="" /> :
                            <Icon icon="pixelarticons:image" aria-hidden="true" className="text-4xl" />}
                        <span>{current.pet.photo.choose}</span>
                    </label>
                </>}
                {phase && <p role="status" className="vp-photo-status">{phase}</p>}
                {error && <p role="alert">{error}</p>}
                {!requestId && <div className="vp-actions">
                    <button type="button" className="vp-btn vp-main" disabled={!photo || !!phase}
                        onClick={() => void generate()}>{t.generate}</button>
                </div>}
                {requestId && error && <button type="button" className="vp-btn" onClick={retry}>
                    {current.collection.retry}
                </button>}
                {requestId && <p>{t.pending}</p>}
            </>}
        </Dialog>}
    </>
}

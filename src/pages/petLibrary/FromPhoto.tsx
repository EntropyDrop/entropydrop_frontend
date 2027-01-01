import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import { parsePetProject, type ApplyPhoto } from '../pet/petProject'

export function FromPhoto({ current, session, apply }: {
    current: LangData
    session: string | null
    apply: ApplyPhoto
}) {
    const t = current.pet.fromPhoto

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
            apply(project, incoming.id, incoming.code, incoming.isPublic, incoming.mode === 'text' ? 'text' : 'photo')
        }
        void navigate(location.pathname, { replace: true, state: null })
    }, [location, session, apply, navigate])

    return <Link to="/pet/generate" className="pet-tool-btn pet-from-photo no-underline" title={t.title}>
        <Icon icon="pixelarticons:camera" aria-hidden="true" className="text-base text-[#a6df7a]" />
        <span>{t.title}</span>
    </Link>
}

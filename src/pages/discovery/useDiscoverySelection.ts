import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { GenerationLogItemBrief } from '../../types/log'
import type { DiscoverySearchState } from './useDiscoverySearch'

export type ResultPosition = { id: string, scrollTop: number, outerScrollTop?: number }
type DiscoveryOrigin = { search: DiscoverySearchState, position?: ResultPosition }
type DiscoveryEntry = { depth: number, origin?: DiscoveryOrigin }

/** Router state owns the selection, including deep links and browser back/forward. */
export function useDiscoverySelection() {
    const navigate = useNavigate()
    const { state } = useLocation()
    const entry: DiscoveryEntry | undefined = state?.discovery
    const [params, setParams] = useSearchParams()
    const [preview, setPreview] = useState<GenerationLogItemBrief | null>(null)
    const [closing, setClosing] = useState(false)
    const view: 'list' | '3d' = params.get('view') === 'list' ? 'list' : '3d'
    const id = params.get('id')
    if (closing && !id) setClosing(false)
    const selected = id && !closing ? (preview?.id === id ? preview : { id, result: '', prompt: '', is_public: true }) : null

    // If the preview chain started at a shared URL, the first entry still has an id.
    // Strip it in place so Back won't reopen that preview or leave the site on close.
    useEffect(() => {
        if (!closing || !id || entry) return
        const next = new URLSearchParams(params)
        next.delete('id')
        setParams(next, { replace: true, state })
    }, [closing, id, entry, params, setParams, state])

    const select = (item: GenerationLogItemBrief | null, origin?: DiscoveryOrigin) => {
        setPreview(item)
        if (!item) {
            setClosing(true)
            if (entry) navigate(-entry.depth)
            return
        }
        const next = new URLSearchParams(params)
        next.set('id', item.id)
        const discovery: DiscoveryEntry = {
            depth: (entry?.depth ?? 0) + 1,
            origin: origin ?? entry?.origin,
        }
        setParams(next, { state: { ...state, discovery } })
    }
    const setView = (mode: 'list' | '3d') => setParams(previous => {
        const next = new URLSearchParams(previous)
        if (mode === 'list') next.set('view', 'list')
        else next.delete('view')
        return next
    }, { replace: !!id, state })
    return { view, selected, select, setView, origin: entry?.origin }
}

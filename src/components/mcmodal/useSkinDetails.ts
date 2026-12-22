import { useCallback, useEffectEvent, useLayoutEffect, useState } from 'react'
import { apiFetch, apiJson, apiResponseJson } from '../../utils/api'
import { useLatestRequest } from '../../hooks/useLatestRequest'
import { useAuthSession } from '../../hooks/useAuthSession'
import type { GenerationLogItem, SkinModalItem } from '../../types/log'

/** Detail, ancestry and counts belong to one cancellable selection. */
export function useSkinDetails(initialItem: SkinModalItem, initialTextureUrl: string) {
    const [item, setItem] = useState<SkinModalItem>(initialItem)
    const [textureUrl, setTextureUrl] = useState(initialTextureUrl)
    const [isLoadingDetails, setIsLoadingDetails] = useState(true)
    const [parentItem, setParentItem] = useState<GenerationLogItem | null>(null)
    const [isParentDeleted, setIsParentDeleted] = useState(false)
    const [failedId, setFailedId] = useState<string | null>(null)
    const [isNotFound, setIsNotFound] = useState(false)
    const [derivedCount, setDerivedCount] = useState<number | null>(null)
    const [relatedCollectionsCount, setRelatedCollectionsCount] = useState<number | null>(null)
    const requests = useLatestRequest()
    const session = useAuthSession()
    const loadDetails = useCallback(async (id: string) => {
        const ticket = requests.begin()
        setIsLoadingDetails(Boolean(id))
        setIsNotFound(false)
        setFailedId(null)
        setParentItem(null)
        setIsParentDeleted(false)
        setDerivedCount(null)
        setRelatedCollectionsCount(null)
        if (!id) return
        setItem(prev => prev.id === id ? prev : { id, result: '', prompt: '', is_public: true })
        const options = { signal: ticket.signal, skipGlobalError: true }
        try {
            const response = await apiFetch(`/api/logs/${id}`, options)
            const data: GenerationLogItem | null = response.ok ? await apiResponseJson(response) : null
            if (!ticket.isCurrent()) return
            if (!data?.result || data.id !== id) {
                setTextureUrl('')
                if (response.status === 403 || response.status === 404 || (response.ok && !data?.result)) {
                    setIsNotFound(true)
                } else setFailedId(id)
                return
            }
            setItem(data)
            setTextureUrl(data.result)
            setIsLoadingDetails(false)
            const tasks: Promise<void>[] = []
            if (data.parent) tasks.push((async () => {
                const response = await apiFetch(`/api/logs/${data.parent}`, options)
                const parent: GenerationLogItem | null = response.ok ? await apiResponseJson(response) : null
                if (ticket.isCurrent()) { setParentItem(parent); setIsParentDeleted(response.status === 404) }
            })())
            if (session) {
                tasks.push(apiJson<{ items?: unknown[] }>(`/api/logs/${id}/derived`, options).then(data => {
                    if (ticket.isCurrent()) setDerivedCount(data.items?.length ?? 0)
                }))
                tasks.push(apiJson<{ total?: number }>(`/api/logs/${id}/public_collections?page=1&page_size=1`, options).then(data => {
                    if (ticket.isCurrent()) setRelatedCollectionsCount(data.total ?? 0)
                }))
            }
            await Promise.allSettled(tasks)
        } catch {
            if (ticket.isCurrent()) {
                setTextureUrl('')
                setFailedId(id)
            }
        }
        finally { if (ticket.isCurrent()) setIsLoadingDetails(false) }
    }, [requests, session])
    // Reset the preview before paint when the parent selects another skin.
    const resetPreview = useEffectEvent(() => {
        setItem(initialItem)
        setTextureUrl(initialTextureUrl)
    })
    useLayoutEffect(() => {
        resetPreview()
        const scope = requests
        void loadDetails(initialItem.id)
        return () => scope.cancel()
    }, [initialItem.id, loadDetails, requests])
    return { failedId, item, setItem, textureUrl, setTextureUrl, isLoadingDetails, parentItem, isParentDeleted, isNotFound, derivedCount, relatedCollectionsCount, setRelatedCollectionsCount, loadDetails }
}

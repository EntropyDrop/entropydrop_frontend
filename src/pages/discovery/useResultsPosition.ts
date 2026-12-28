import { useLayoutEffect, useRef } from 'react'
import type { GenerationLogItemBrief } from '../../types/log'
import type { ResultPosition } from './useDiscoverySelection'
import type { DiscoverySearchController } from './useDiscoverySearch'

export type DiscoveryResultsProps = {
    search: DiscoverySearchController
    selectedItem: GenerationLogItemBrief | null
    onSelect: (item: GenerationLogItemBrief, position: ResultPosition) => void
    initialPosition?: ResultPosition
}

// The list scrolls inside the site layout on desktop and inside its own panel on phones.
function outerScroller(panel: HTMLElement) {
    return panel.closest('main')?.closest('.overflow-y-auto')
}

export function useResultsPosition({ search, selectedItem, onSelect, initialPosition }: DiscoveryResultsProps) {
    const panelRef = useRef<HTMLDivElement>(null)
    const opener = useRef<HTMLButtonElement | null>(null)
    const pending = useRef(initialPosition)
    const { page, sortBy, modelSeries, submittedQuery, isLoading, isOpen } = search

    useLayoutEffect(() => {
        const panel = panelRef.current
        // The loading placeholder is too short to restore a scrolled grid.
        if (!panel || isLoading) return
        const position = pending.current
        pending.current = undefined
        panel.scrollTop = position?.scrollTop ?? 0
        if (position) {
            const outer = outerScroller(panel)
            if (outer && position.outerScrollTop !== undefined) outer.scrollTop = position.outerScrollTop
            opener.current = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-skin-id]'))
                .find(button => button.dataset.skinId === position.id) ?? null
        } else if (!isOpen) {
            const workspace = panel.firstElementChild
            if (workspace && workspace.getBoundingClientRect().top < 0) workspace.scrollIntoView({ block: 'start' })
        }
    }, [page, sortBy, modelSeries, submittedQuery, isLoading, isOpen])

    useLayoutEffect(() => {
        if (!selectedItem && !isLoading && opener.current) {
            opener.current.focus({ preventScroll: true })
            opener.current = null
        }
    }, [selectedItem, isLoading])

    function openResult(item: GenerationLogItemBrief, button: HTMLButtonElement) {
        const panel = panelRef.current
        if (!panel) return
        opener.current = button
        onSelect(item, { id: item.id, scrollTop: panel.scrollTop, outerScrollTop: outerScroller(panel)?.scrollTop })
    }
    return { panelRef, openResult }
}

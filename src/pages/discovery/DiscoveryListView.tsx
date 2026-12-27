import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Icon } from '@iconify/react'
import { Footer } from '../../components/Footer'
import { Skin2DImg } from '../../components/Skin2DImg'
import type { LangData } from '../../constants/lang'
import type { ModelSeries } from '../../types/discovery'
import type { GenerationLogItemBrief } from '../../types/log'
import type { DiscoverySearchController } from './useDiscoverySearch'

const sortButton = 'flex items-center justify-center gap-1.5 min-w-9 px-2 sm:px-3 cursor-pointer text-white/70 hover:text-white hover:bg-white/10 aria-pressed:bg-[#3c8527] aria-pressed:text-white'
const pageButton = 'grid place-items-center min-w-9 text-base cursor-pointer hover:bg-white/10 aria-disabled:opacity-30 aria-disabled:cursor-default aria-disabled:hover:bg-transparent'

function navigateSkins(event: KeyboardEvent<HTMLUListElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
    if (!vertical && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

    const cards = Array.from(event.currentTarget.querySelectorAll('li'))
    const index = cards.findIndex(card => card.firstElementChild === event.target)
    if (index < 0) return

    // Read the rendered first row so keyboard navigation follows the responsive grid.
    const step = vertical ? cards.findIndex(card => card.offsetTop !== cards[0].offsetTop) : 1
    if (step < 1) return
    const backwards = event.key === 'ArrowUp' || event.key === 'ArrowLeft'
    const next = cards[index + (backwards ? -step : step)]?.querySelector('button')
    if (next) {
        event.preventDefault()
        next.focus()
    }
}

function DiscoveryToolbar({ current, search, onView3D }: {
    current: LangData; search: DiscoverySearchController; onView3D: () => void
}) {
    const { query, setQuery, handleSearch, modelSeries, setModelSeries, sortBy, setSortBy, page, totalPages, isLoading, goToPage } = search
    const labels = current.discovery
    const canGoBack = !isLoading && page > 1
    const canGoForward = !isLoading && page < totalPages

    return <div className="discovery-toolbar sticky top-0 z-30 flex flex-wrap items-center gap-2 bg-[#101010] py-3 text-xs sm:gap-4 sm:py-4">
        <div className="flex min-w-0 basis-full items-stretch gap-2 sm:gap-3 @min-[55rem]:flex-1">
            <form
                role="search"
                onSubmit={event => { event.preventDefault(); handleSearch(1) }}
                className="flex min-w-0 flex-1 border border-white/15 bg-white/[0.025] focus-within:border-[#84c96b] @min-[55rem]:max-w-sm"
            >
                <input
                    type="search"
                    aria-label={current.collection.search}
                    placeholder={labels.searchPlaceholder}
                    className="min-w-0 flex-1 px-2.5 outline-none placeholder:text-white/50"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                />
                <button type="submit" aria-label={current.collection.search}
                    className="grid min-w-9 cursor-pointer place-items-center text-white/70 hover:bg-white/10 hover:text-white">
                    <Icon icon="pixelarticons:search" className="text-base" />
                </button>
            </form>
            <select
                aria-label={labels.modelSeries}
                value={modelSeries}
                onChange={e => setModelSeries(e.target.value as ModelSeries)}
                className="min-h-9 min-w-0 max-w-[48%] cursor-pointer border border-white/15 bg-[#181818] px-2"
            >
                <option value="">{labels.allModelSeries}</option>
                <option value="SKING_DDJ">SKING_DDJ</option>
                <option value="sking">sking</option>
            </select>
        </div>

        <div className="flex min-h-9 border border-white/15 bg-black/30 p-0.5">
            <button type="button" className={sortButton} onClick={() => setSortBy('created_at')}
                aria-pressed={sortBy === 'created_at'} aria-label={labels.sortByTime} title={labels.sortByTime}>
                <Icon icon="pixelarticons:clock" className="text-base" />
                <span className="hidden @min-[34rem]:inline">{labels.sortByTime}</span>
            </button>
            <button type="button" className={sortButton} onClick={() => setSortBy('likes')}
                aria-pressed={sortBy === 'likes'} aria-label={labels.sortByLikes} title={labels.sortByLikes}>
                <Icon icon="pixelarticons:heart" className="text-base" />
                <span className="hidden @min-[34rem]:inline">{labels.sortByLikes}</span>
            </button>
        </div>

        <button type="button" onClick={onView3D} aria-label={labels.mode3D}
            className="flex min-h-9 cursor-pointer items-center gap-1.5 px-2 text-white/80 hover:bg-white/10 hover:text-white sm:px-3">
            <Icon icon="pixelarticons:box" className="text-base text-[#a0da86]" />
            <span className="@min-[34rem]:hidden">3D</span>
            <span className="hidden @min-[34rem]:inline">{labels.mode3D}</span>
        </button>

        {(isLoading || page > 1 || totalPages > 1) && (
            <nav aria-label={labels.searchResult} className="ms-auto flex min-h-9 items-stretch">
                <button type="button" className={pageButton} aria-label={labels.prev} title={labels.prev}
                    aria-disabled={!canGoBack} onClick={() => canGoBack && goToPage(page - 1)}>
                    <Icon icon="pixelarticons:chevron-left" />
                </button>
                <span className="flex min-w-14 items-center justify-center gap-1 px-1 font-mono sm:min-w-16 sm:gap-2" aria-live="polite" aria-atomic="true" aria-busy={isLoading}>
                    <span className="text-[#a0da86]">{page}</span>
                    <span className="text-white/40">/</span>
                    <span className="text-white/70">{totalPages || '–'}</span>
                </span>
                <button type="button" className={pageButton} aria-label={labels.next} title={labels.next}
                    aria-disabled={!canGoForward} onClick={() => canGoForward && goToPage(page + 1)}>
                    <Icon icon="pixelarticons:chevron-right" />
                </button>
            </nav>
        )}
    </div>
}

export function DiscoveryListView({ current, search, selectedItem, onSelect, onView3D }: {
    current: LangData; search: DiscoverySearchController; selectedItem: GenerationLogItemBrief | null
    onSelect: (item: GenerationLogItemBrief) => void; onView3D: () => void
}) {
    const { submittedQuery, items, sortBy, modelSeries, page, isLoading, handleLike } = search
    const workspaceRef = useRef<HTMLDivElement>(null)
    const openerRef = useRef<HTMLButtonElement>(null)

    useLayoutEffect(() => {
        const workspace = workspaceRef.current
        // Wait for the new grid. A short loading placeholder can temporarily
        // clamp the scroll position, then restore it when the cards arrive.
        if (!workspace || isLoading) return
        // Reset the phone scroller, or align a scrolled desktop list under its toolbar.
        if (workspace.parentElement) workspace.parentElement.scrollTop = 0
        if (workspace.getBoundingClientRect().top < 0) workspace.scrollIntoView({ block: 'start' })
    }, [page, sortBy, modelSeries, submittedQuery, isLoading])

    useEffect(() => {
        if (!selectedItem && openerRef.current) {
            openerRef.current.focus({ preventScroll: true })
            openerRef.current = null
        }
    }, [selectedItem])

    return <div className={`discovery-list custom-scrollbar relative z-10 px-2 sm:px-3 ${current.fontClass}`}>
        <div ref={workspaceRef} inert={!!selectedItem}
            className="@container mx-auto flex min-h-dvh max-w-7xl flex-col bg-[#101010] px-3 text-white sm:px-5 xl:px-6">
            <DiscoveryToolbar current={current} search={search} onView3D={onView3D} />

            {isLoading ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-white/60">
                    <Icon icon="pixelarticons:loader" className="text-3xl motion-safe:animate-spin" />
                    <span>{current.discovery.searching}</span>
                </div>
            ) : items.length === 0 ? (
                <div role="status" className="grid flex-1 place-items-center py-6 text-white/60">
                    {current.discovery.noResults}
                </div>
            ) : (
                <ul role="list" aria-label={current.discovery.searchResult} onKeyDown={navigateSkins} className="discovery-grid grid">
                    {items.map(item => (
                        <li key={item.id} className="group relative min-w-0">
                            <button
                                type="button"
                                className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f29d]"
                                aria-label={`${current.discovery.openSkin} ${item.name || item.id}`}
                                title={item.name}
                                onClick={event => {
                                    openerRef.current = event.currentTarget
                                    onSelect(item)
                                }}
                            />
                            <div className={`discovery-preview flex items-center justify-center bg-[#1a1a1a] py-3 transition-colors group-hover:bg-[#222820] ${selectedItem?.id === item.id ? 'outline-1 outline-[#84c96b]' : ''}`}>
                                <Skin2DImg
                                    src={item.result}
                                    scale={5}
                                    showRawFallback
                                    className="h-full w-auto min-w-0 object-contain drop-shadow-md motion-safe:transition-transform motion-safe:group-hover:scale-105"
                                />
                            </div>
                            <div className="discovery-meta flex items-center gap-2 px-1 pt-1">
                                <div className="min-w-0 flex-1 text-xs">
                                    <div className="truncate">{item.name || current.mcmodal.noName}</div>
                                    <div className="mt-0.5 truncate text-[11px] leading-[14px] text-white/60">
                                        {item.creator?.username ? `@${item.creator.username}` : current.figurePrint.unknownPublisher}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    aria-label={`${current.discovery.likeSkin} ${item.name || item.id} (${item.likes_count || 0})`}
                                    aria-pressed={!!item.is_liked}
                                    onClick={() => handleLike(item)}
                                    className="relative z-20 flex min-h-10 min-w-10 cursor-pointer items-center justify-end gap-1 font-mono text-[11px] text-white/60 hover:text-red-300 aria-pressed:text-red-400 focus-visible:outline-2 focus-visible:outline-[#b7f29d]"
                                >
                                    <Icon icon="pixelarticons:heart" className="text-sm" />
                                    {item.likes_count || 0}
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            <div className="mt-auto pt-8"><Footer current={current} /></div>
        </div>
    </div>
}

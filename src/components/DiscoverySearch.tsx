import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { Skin2DImg } from './Skin2DImg'
import { useResultsPosition, type DiscoveryResultsProps } from '../pages/discovery/useResultsPosition'

export function DiscoverySearch(props: DiscoveryResultsProps & { current: LangData }) {
    const { current, selectedItem, search } = props
    const { panelRef, openResult } = useResultsPosition(props)
    const { query, setQuery, submittedQuery, isLoading: isSearching, items: results, isOpen, closeSearch, page, total, totalPages, handleSearch, goToPage } = search
    const submitRef = useRef<HTMLButtonElement>(null)
    function dismissResults() {
        closeSearch()
        // Focus the button once the form is interactive, without reopening the mobile keyboard.
        window.requestAnimationFrame(() => submitRef.current?.focus({ preventScroll: true }))
    }
    return (
        <>
            <form role="search" inert={!!selectedItem || isOpen}
                onSubmit={event => { event.preventDefault(); handleSearch(1) }}
                className={`flex items-center bg-white border-2 border-black/10 focus-within:border-[#3c8527] shadow-2xl ${current.fontClass}`}>
                <input
                    type="search"
                    aria-label={current.collection.search}
                    placeholder={current.discovery.searchPlaceholder}
                    className="bg-transparent text-black px-3 py-1 text-base outline-none w-44 max-w-[60vw] sm:w-56 placeholder:text-black/60"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                />
                <button ref={submitRef} type="submit" aria-label={current.collection.search}
                    className="grid size-11 place-items-center text-black/70 hover:text-black cursor-pointer border-l border-black/10 hover:bg-black/5 transition-colors">
                    <Icon icon="pixelarticons:search" className="text-base sm:text-lg" />
                </button>
            </form>

            {isOpen && createPortal(
                <div inert={!!selectedItem} role="dialog" aria-label={current.discovery.searchResult}
                    onKeyDown={event => { if (event.key === 'Escape' && !selectedItem) dismissResults() }}
                    className="fixed inset-x-0 bottom-0 top-16 sm:top-20 z-[99990] flex items-center justify-center bg-black/90 pointer-events-auto sm:px-8 sm:pb-10 sm:pt-2">
                    <div className="bg-[#121212] sm:border-2 border-white/10 sm:shadow-[0_0_50px_rgba(0,0,0,0.8)] w-full h-full sm:max-w-5xl sm:max-h-[85vh] flex flex-col relative animate-in fade-in slide-in-from-bottom-4 duration-300">
                        <button autoFocus type="button" aria-label={current.orders.closePreview}
                            className="absolute top-4 right-4 text-white/50 hover:text-white p-2 cursor-pointer bg-black/60 backdrop-blur-md border border-white/10 z-20"
                            onClick={dismissResults}
                        >
                            <Icon icon="pixelarticons:close" className="text-2xl" />
                        </button>

                        <div className="flex gap-3 items-center min-h-18 py-4 pl-4 pr-20 border-b border-white/10">
                            <h2 className={`text-lg sm:text-2xl text-white m-0 truncate ${current.fontClass}`}>
                                {current.discovery.searchResult}: "{submittedQuery}"
                            </h2>
                            <span className={`text-white/50 text-xs ${current.fontClass}`}>({total})</span>
                        </div>

                        <div ref={panelRef} className="flex-1 overflow-y-auto min-h-0 bg-black/20 p-3 sm:p-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 md:gap-6 content-start custom-scrollbar">
                            {isSearching ? (
                                <div className={`col-span-full text-center text-white/50 py-32 flex flex-col items-center gap-4 ${current.fontClass}`}>
                                    <Icon icon="pixelarticons:loader" className="text-4xl animate-spin" />
                                    <span>{current.discovery.searching}</span>
                                </div>
                            ) : results.length === 0 ? (
                                <div className={`col-span-full text-center text-white/50 py-20 ${current.fontClass}`}>
                                    {current.discovery.noResults}
                                </div>
                            ) : (
                                results.map(item => (
                                    <button type="button" key={item.id} data-skin-id={item.id}
                                        aria-label={`${current.discovery.openSkin} ${item.name || item.id}`}
                                        className={`relative w-full aspect-square border transition-all cursor-pointer group bg-black/40 ${selectedItem?.id === item.id ? 'border-[#4ea632] ring-1 ring-[#4ea632]/50' : 'border-white/5 hover:border-white/20'}`}
                                        onClick={event => openResult(item, event.currentTarget)}
                                    >
                                        <span className="absolute inset-0 flex flex-col overflow-hidden">
                                            <span className="flex-[3] relative min-h-0 flex items-center justify-center p-3 sm:p-4">
                                                <Skin2DImg
                                                    src={item.result}
                                                    scale={5}
                                                    showRawFallback
                                                    className="max-w-full max-h-full object-contain drop-shadow-[0_0_12px_rgba(0,0,0,0.5)]"
                                                />
                                            </span>
                                            <span className={`flex-1 bg-black/40 backdrop-blur-sm border-t border-white/5 flex flex-col justify-center text-left px-2.5 sm:px-3 min-h-0 transition-colors ${selectedItem?.id === item.id ? 'bg-[#4ea632]/20' : 'group-hover:bg-black/60'}`}>
                                                <span className={`text-xs text-white truncate font-medium leading-tight ${current.fontClass}`}>{item.name || current.mcmodal.noName}</span>
                                                <span className={`text-[11px] text-white/65 truncate leading-tight mt-0.5 ${current.fontClass}`}>{item.creator?.username ? `@${item.creator.username}` : current.figurePrint.unknownPublisher}</span>
                                            </span>
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>

                        {/* Pagination */}
                        {total > 0 && (
                            <div className={`p-4 bg-black/40 border-t border-white/10 flex items-center justify-between text-white/70 ${current.fontClass}`}>
                                <button
                                    aria-label={current.discovery.prev}
                                    disabled={page <= 1 || isSearching}
                                    onClick={() => goToPage(page - 1)}
                                    className="min-h-11 px-4 py-2 bg-black border border-white/20 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/10 cursor-pointer transition-colors text-xs flex items-center gap-2"
                                >
                                    <Icon icon="pixelarticons:chevron-left" />
                                    <span className="hidden sm:inline">{current.discovery.prev}</span>
                                </button>

                                <span className="text-xs tracking-widest bg-black/50 px-4 py-1.5 border border-white/5 rounded-full">
                                    {page} <span className="text-white/40 mx-1">/</span> {Math.max(1, totalPages)}
                                </span>

                                <button
                                    aria-label={current.discovery.next}
                                    disabled={page >= totalPages || isSearching}
                                    onClick={() => goToPage(page + 1)}
                                    className="min-h-11 px-4 py-2 bg-black border border-white/20 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/10 cursor-pointer transition-colors text-xs flex items-center gap-2"
                                >
                                    <span className="hidden sm:inline">{current.discovery.next}</span>
                                    <Icon icon="pixelarticons:chevron-right" />
                                </button>
                            </div>
                        )}
                    </div>
                </div>,
                document.body
            )}
        </>
    )
}

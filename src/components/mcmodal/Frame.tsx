import { Icon } from '@iconify/react'
import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { MCModalProps } from '../MCModal'
import { DetailsGhost, PreviewGhost } from '../DetailSkeleton'

type FrameProps = Pick<MCModalProps, 'current' | 'closeModal' | 'embedded'> & {
    children?: ReactNode
    sidebar?: ReactNode
    showSidebar?: boolean
    error?: string
    retry?: () => void
}

// The same geometry applies from the first lazy import through every selection.
// Keep the custom stacking order for UserMenu. Home already owns a native dialog.
export function SkinModalFrame({ current, closeModal, embedded, children, sidebar, showSidebar, error, retry }: FrameProps) {
    const dismiss = useRef<HTMLButtonElement>(null)
    useLayoutEffect(() => {
        const trigger = document.activeElement
        dismiss.current?.focus({ preventScroll: true })
        return () => {
            if (trigger instanceof window.HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
        }
    }, [])

    const dialog = <div className="fixed top-[64px] sm:top-0 inset-x-0 bottom-0 sm:inset-0 z-[99999] pointer-events-auto flex items-center justify-center bg-black/60"
        onClick={event => { if (event.currentTarget === event.target) closeModal() }}>
        <div className={`pointer-events-auto flex items-center justify-center sm:p-4 w-full h-full lg:h-auto [@media(max-height:850px)]:lg:h-full transition-[max-width] duration-300 ${showSidebar ? 'max-w-[1280px]' : 'max-w-[1020px]'}`}
            onClick={event => { if (event.currentTarget === event.target) closeModal() }}>
            <div className="bg-[#121212] sm:border-2 border-white/10 w-full h-full sm:h-[min(828px,100dvh)] sm:w-[402px] lg:w-fit flex flex-col lg:flex-row text-white shadow-[0_0_100px_rgba(0,0,0,0.8)] relative overflow-y-auto lg:overflow-hidden max-h-screen lg:max-h-[90vh] lg:h-[760px] [@media(max-height:850px)]:lg:h-full [@media(max-height:850px)]:lg:max-h-full"
                role={embedded ? undefined : 'dialog'} aria-label={embedded ? undefined : current.home.skinWaterfall.preview}
                onKeyDown={event => {
                    if (embedded || event.defaultPrevented || event.key !== 'Escape' || event.nativeEvent.isComposing) return
                    const target = event.target
                    // Key events from nested portals and from rename fields belong to those controls.
                    if (target instanceof window.Element && event.currentTarget.contains(target)
                        && !target.closest('dialog, input, textarea, select, [contenteditable]')) closeModal()
                }}>
                <button ref={dismiss} type="button" onClick={closeModal}
                    className="absolute top-3 right-3 lg:right-4 z-50 w-8 h-8 flex focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b1ed98] items-center justify-center text-white/60 hover:text-white transition-all cursor-pointer bg-black/40 hover:bg-black/60 active:translate-y-0.5 border border-white/10 hover:border-white/20 backdrop-blur-sm"
                    aria-label={current.orders.closePreview} title={current.orders.closePreview}>
                    <Icon icon="pixelarticons:close" className="text-lg" aria-hidden="true" />
                </button>
                {error ? <div className="w-full lg:w-[960px] min-h-72 flex flex-col items-center justify-center gap-3 p-6 text-center">
                    <Icon icon="pixelarticons:warning-box" className="text-4xl text-red-500/80" aria-hidden="true" />
                    <p role="alert" className="font-pixel-hans text-sm text-white/90">{error}</p>
                    {retry && <button type="button" className="underline cursor-pointer" onClick={retry}>{current.figurePrint.retry}</button>}
                </div> : <>
                    {sidebar}
                    <div className="absolute top-0 left-0 w-24 h-24 bg-gradient-to-br from-[#4ea632]/20 to-transparent pointer-events-none" />
                    {/* The real preview follows a toast slot. Keep React from recycling
                        the lower details placeholder as the top preview on phones. */}
                    {children ?? <Fragment key="loading">
                        <div className={showSidebar ? 'hidden lg:block lg:h-full' : 'block lg:h-full'}><PreviewGhost /></div>
                        <div className={`w-full lg:w-[360px] grow lg:grow-0 shrink-0 flex-col lg:h-full border-t lg:border-t-0 lg:border-l border-white/10 ${showSidebar ? 'hidden lg:flex' : 'flex'}`}>
                            <DetailsGhost label={current.mcmodal.loading} />
                        </div>
                    </Fragment>}
                </>}
            </div>
        </div>
    </div>
    return embedded ? dialog : typeof document !== 'undefined' ? createPortal(dialog, document.body) : null
}

import { useCallback, useEffect, useId, useRef } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'

export interface SaveSuccessModalProps {
    current: LangData
    isPublic: boolean
    onContinue: () => void
    onGoToCollections: () => void
}

export function SaveSuccessModal({
    current,
    isPublic,
    onContinue,
    onGoToCollections,
}: SaveSuccessModalProps) {
    const titleId = useId()
    const dialogRef = useRef<HTMLDialogElement>(null)
    const unmountingRef = useRef(false)
    const closedRef = useRef(false)

    const notifyClose = useCallback(() => {
        if (closedRef.current) return
        closedRef.current = true
        onContinue()
    }, [onContinue])

    const handleNativeClose = useCallback(() => {
        const element = dialogRef.current
        if (!element) return
        element.returnValue = ''
        if (element.open) return
        if (!unmountingRef.current) notifyClose()
    }, [notifyClose])

    const requestContinue = useCallback(() => {
        const element = dialogRef.current
        if (element?.open && typeof element.close === 'function') element.close()
        notifyClose()
    }, [notifyClose])

    const handleCollectionsClick = useCallback(() => {
        closedRef.current = true
        const element = dialogRef.current
        if (element?.open && typeof element.close === 'function') element.close()
        onGoToCollections()
    }, [onGoToCollections])

    useEffect(() => {
        const element = dialogRef.current
        if (!element) return
        unmountingRef.current = false
        closedRef.current = false
        if (!element.open) {
            if (typeof element.showModal === 'function') {
                element.showModal()
            } else {
                element.setAttribute('open', '')
            }
        }

        let removeFallback: (() => void) | undefined
        const DialogCtor = typeof window !== 'undefined' ? window.HTMLDialogElement : undefined
        if (DialogCtor && !('closedBy' in DialogCtor.prototype)) {
            const isOutside = (event: PointerEvent) => {
                const rect = element.getBoundingClientRect()
                return (
                    event.clientX < rect.left
                    || event.clientX > rect.right
                    || event.clientY < rect.top
                    || event.clientY > rect.bottom
                )
            }
            let pressedOutside = false
            const onPointerDown = (event: PointerEvent) => {
                pressedOutside = isOutside(event)
            }
            const onPointerUp = (event: PointerEvent) => {
                if (pressedOutside && isOutside(event) && element.open) {
                    if (typeof element.close === 'function') element.close()
                    notifyClose()
                }
                pressedOutside = false
            }
            const onPointerCancel = () => {
                pressedOutside = false
            }
            element.addEventListener('pointerdown', onPointerDown)
            element.addEventListener('pointerup', onPointerUp)
            element.addEventListener('pointercancel', onPointerCancel)
            removeFallback = () => {
                element.removeEventListener('pointerdown', onPointerDown)
                element.removeEventListener('pointerup', onPointerUp)
                element.removeEventListener('pointercancel', onPointerCancel)
            }
        }

        return () => {
            unmountingRef.current = true
            removeFallback?.()
            if (element.open && typeof element.close === 'function') element.close()
        }
    }, [notifyClose])

    const closedByProps = { closedby: 'any' } as Record<string, string>

    return (
        <dialog
            ref={dialogRef}
            {...closedByProps}
            onClose={handleNativeClose}
            aria-labelledby={titleId}
            data-save-success-modal="true"
            className={`save-success-dialog m-auto w-[calc(100%-2rem)] max-w-sm border border-[#84c96b]/35 bg-[#111711] p-5 sm:p-6 text-white shadow-2xl overflow-y-auto overflow-x-hidden ${current.fontClass}`}
        >
            <div className="flex items-center gap-2.5">
                <Icon icon="pixelarticons:check" className="text-lg text-[#84c96b] shrink-0" aria-hidden="true" />
                <h1 id={titleId} className="m-0 text-base sm:text-lg font-semibold text-white text-balance">
                    {isPublic ? current.edit.publishSuccess : current.edit.privateSaveSuccess}
                </h1>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
                <button
                    type="button"
                    autoFocus
                    onClick={requestContinue}
                    className="inline-flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2 text-xs text-white/80 hover:text-white transition-colors cursor-pointer"
                >
                    {current.edit.continueEditing}
                </button>
                <button
                    type="button"
                    onClick={handleCollectionsClick}
                    className="inline-flex items-center justify-center gap-1.5 border border-[#84c96b]/55 bg-[#3c8527] hover:bg-[#4ea632] px-4 py-2 text-xs font-medium text-white transition-colors cursor-pointer active:translate-y-px"
                >
                    <Icon icon="pixelarticons:folder" className="text-sm shrink-0" aria-hidden="true" />
                    <span>{current.edit.goToCollections}</span>
                </button>
            </div>
        </dialog>
    )
}

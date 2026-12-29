import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import {
    buildContentReportPayload,
    type ContentReportReporter,
    type ContentReportTarget,
} from './contentReport'

export interface ContentReportModalProps {
    current: LangData
    target: ContentReportTarget
    reporter?: ContentReportReporter | null
    onClose: () => void
}

function isOutsideDialog(event: { clientX: number; clientY: number }, dialog: HTMLDialogElement): boolean {
    const rect = dialog.getBoundingClientRect()
    return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
    )
}

function legacyCopyText(text: string): boolean {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0'
    document.body.append(field)
    field.select()
    try {
        return document.execCommand('copy')
    } catch {
        return false
    } finally {
        field.remove()
        previousFocus?.focus({ preventScroll: true })
    }
}

export function ContentReportModal({ current, target, reporter, onClose }: ContentReportModalProps) {
    const m = current.mcmodal
    const reasons = m?.reasons?.length
        ? m.reasons
        : ['Inappropriate Content', 'Plagiarism/Infringement', 'Spam', 'Other']

    const [selectedReason, setSelectedReason] = useState<string>(reasons[0])
    const [details, setDetails] = useState('')
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
    const [liveMessage, setLiveMessage] = useState('')

    const dialogRef = useRef<HTMLDialogElement>(null)
    const summaryRef = useRef<HTMLPreElement>(null)
    const pressedOutsideRef = useRef(false)
    const copyTimerRef = useRef<number | null>(null)
    const lastAnnouncementRef = useRef('')

    const titleId = useId()
    const reasonGroupName = useId()
    const detailsId = useId()
    const summaryId = useId()

    const effectiveReason = reasons.includes(selectedReason) ? selectedReason : reasons[0]

    const payload = useMemo(() => buildContentReportPayload({
        target,
        reason: effectiveReason,
        details,
        reporter,
        emailSubjectPrefix: m?.reportEmailSubject || 'Content Report',
    }), [target, effectiveReason, details, reporter, m?.reportEmailSubject])

    const clearCopyTimer = useCallback(() => {
        if (copyTimerRef.current !== null && typeof window !== 'undefined') {
            window.clearTimeout(copyTimerRef.current)
            copyTimerRef.current = null
        }
    }, [])

    useEffect(() => clearCopyTimer, [clearCopyTimer])

    const announceCopyResult = useCallback((ok: boolean) => {
        clearCopyTimer()
        const baseMessage = ok
            ? (m?.reportCopied || 'Copied')
            : (m?.reportCopyFailed || 'Copy failed. Select and copy the details manually.')
        let message = baseMessage
        if (message === lastAnnouncementRef.current) {
            message += '\u00A0'
        }
        lastAnnouncementRef.current = message

        setCopyState(ok ? 'copied' : 'failed')
        setLiveMessage(message)

        if (typeof window !== 'undefined') {
            copyTimerRef.current = window.setTimeout(() => {
                copyTimerRef.current = null
                setCopyState('idle')
                setLiveMessage('')
            }, ok ? 2500 : 4000)
        }
    }, [clearCopyTimer, m?.reportCopied, m?.reportCopyFailed])

    const copySummary = useCallback(async () => {
        const text = summaryRef.current?.innerText?.trim() || payload.copyText
        if (!text) return
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text)
                announceCopyResult(true)
                return
            }
            if (legacyCopyText(text)) {
                announceCopyResult(true)
                return
            }
            announceCopyResult(false)
        } catch {
            if (legacyCopyText(text)) {
                announceCopyResult(true)
            } else {
                announceCopyResult(false)
            }
        }
    }, [payload.copyText, announceCopyResult])

    useLayoutEffect(() => {
        const element = dialogRef.current
        if (!element) return
        if (!element.open && typeof element.showModal === 'function') {
            element.showModal()
        }
        return () => {
            if (element.open && typeof element.close === 'function') {
                element.close()
            }
        }
    }, [])

    // Progressive enhancement: listen for native Invoker Commands (`command="--copy"`)
    // only when `CommandEvent` is supported; otherwise use the button click handler.
    useEffect(() => {
        if (typeof window === 'undefined' || !('CommandEvent' in window)) return
        const handleCommand = (event: Event) => {
            const commandEvent = event as Event & { command?: string }
            if (commandEvent.command !== '--copy') return
            if (commandEvent.target !== summaryRef.current) return
            void copySummary()
        }
        document.addEventListener('command', handleCommand, true)
        return () => document.removeEventListener('command', handleCommand, true)
    }, [copySummary])

    const handleCopyButtonClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (event.defaultPrevented) return
        if (typeof window !== 'undefined' && 'CommandEvent' in window) return
        void copySummary()
    }

    const requestClose = useCallback(() => {
        const element = dialogRef.current
        if (element?.open && typeof element.close === 'function') {
            element.close()
        } else {
            onClose()
        }
    }, [onClose])

    const closeLabel = current.petLibrary?.close || current.headSymmetry?.close || 'Close'
    const reportTitle = m?.reportTitle || 'Report this content'
    const reportGuide = m?.reportGuide || 'No sign-in required. Choose a reason and send the prefilled report to support@entropydrop.com via your email app, or copy the details below and email us directly.'
    const reportPetScopeNote = m?.reportPetScopeNote || 'You can report either this pet’s appearance or its public reference image.'
    const reportReasonLabel = m?.reportReasonLabel || 'Reason'
    const reportDetailsLabel = m?.reportDetailsLabel || 'Additional details (optional)'
    const reportDetailsPlaceholder = m?.reportDetailsPlaceholder || 'Describe the issue or include any helpful links...'
    const reportSummaryLabel = m?.reportSummaryLabel || 'Prefilled report details'
    const reportOpenEmail = m?.reportOpenEmail || 'Open email app'
    const reportCopyDetails = m?.reportCopyDetails || 'Copy report details'
    const reportEmailHint = m?.reportEmailHint || 'Your report is only sent after you send the email. If no email app opens, copy the details and email support@entropydrop.com.'
    const kindBadgeLabel = target.kind === 'pet'
        ? (m?.reportTypePet || 'Pet')
        : (m?.reportTypeSkin || 'Skin')

    const dialogNode = (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            {...({ closedby: 'any' } as Record<string, string>)}
            onClose={event => {
                event.stopPropagation()
                event.currentTarget.returnValue = ''
                if (!event.currentTarget.open) onClose()
            }}
            onCancel={event => {
                // Keep Esc scoped to this modal so an underlying PetDetail <dialog> stays open.
                event.stopPropagation()
            }}
            onPointerDown={event => {
                event.stopPropagation()
                const dialog = dialogRef.current
                const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
                pressedOutsideRef.current = !supportsClosedBy && !!dialog && event.target === dialog && isOutsideDialog(event, dialog)
            }}
            onPointerUp={event => {
                event.stopPropagation()
                const dialog = dialogRef.current
                const shouldClose = pressedOutsideRef.current && !!dialog && event.target === dialog && isOutsideDialog(event, dialog)
                pressedOutsideRef.current = false
                if (shouldClose) requestClose()
            }}
            onPointerCancel={() => {
                pressedOutsideRef.current = false
            }}
            onClick={event => {
                // Prevent React portal synthetic clicks from reaching MCModal's outer backdrop onClick.
                event.stopPropagation()
            }}
            className={`content-report-dialog m-auto w-[calc(100%-1.5rem)] max-w-[520px] max-h-[90dvh] open:flex open:flex-col overflow-hidden border border-white/20 bg-[#141715] text-white shadow-[0_20px_70px_rgba(0,0,0,0.85)] p-0 backdrop:bg-black/75 backdrop:backdrop-blur-[2px] ${current.fontClass || 'font-pixel-hans'}`}
        >
            <header className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#141715] px-4 py-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    <Icon icon="pixelarticons:flag" aria-hidden="true" className="text-base text-red-400 shrink-0" />
                    <h1 id={titleId} className="m-0 text-sm sm:text-base font-bold leading-snug text-white truncate">
                        {reportTitle}
                    </h1>
                </div>
                <button
                    type="button"
                    aria-label={closeLabel}
                    title={closeLabel}
                    onClick={requestClose}
                    className="grid place-items-center min-w-9 min-h-9 [@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:min-h-11 border border-white/15 bg-white/5 hover:bg-white/15 text-white/75 hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f29d] shrink-0"
                >
                    <Icon icon="pixelarticons:close" aria-hidden="true" className="text-base" />
                </button>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-3.5 flex flex-col gap-3.5 text-xs">
                <p className="m-0 text-white/75 leading-relaxed">
                    {reportGuide}
                </p>

                {target.kind === 'pet' && (
                    <div className="flex items-start gap-2 border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                        <Icon icon="pixelarticons:info-box" aria-hidden="true" className="text-sm shrink-0 mt-0.5 text-amber-300" />
                        <span>{reportPetScopeNote}</span>
                    </div>
                )}

                <div className="flex flex-col gap-1.5 border border-white/10 bg-black/35 px-3 py-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="px-1.5 py-0.5 border border-white/15 bg-white/5 text-white/80 uppercase tracking-wider text-[10px]">
                            {kindBadgeLabel}
                        </span>
                        <span className="text-white/60 flex items-center gap-1.5 min-w-0">
                            <span className="uppercase tracking-wider text-[10px]">{m?.id || 'ID'}:</span>
                            <code dir="ltr" className="font-mono text-white/90 select-all break-all">{target.id}</code>
                        </span>
                    </div>
                    <code dir="ltr" className="font-mono text-[10px] text-white/60 break-all select-all">
                        {target.url}
                    </code>
                </div>

                <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
                    <legend className="p-0 mb-1.5 text-[11px] text-white/70 uppercase tracking-wider">
                        {reportReasonLabel}
                    </legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {reasons.map((reason, index) => {
                            const checked = effectiveReason === reason
                            return (
                                <label
                                    key={reason}
                                    className={`flex items-center gap-2 min-h-9 [@media(pointer:coarse)]:min-h-11 px-2.5 py-1.5 border cursor-pointer transition-colors ${
                                        checked
                                            ? 'border-[#84c96b] bg-[#3c8527]/25 text-[#d4fac3]'
                                            : 'border-white/15 bg-white/[0.03] text-white/80 hover:bg-white/10'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name={reasonGroupName}
                                        value={reason}
                                        checked={checked}
                                        autoFocus={index === 0}
                                        onChange={() => setSelectedReason(reason)}
                                        className="accent-[#84c96b] m-0 shrink-0 cursor-pointer"
                                    />
                                    <span className="leading-snug break-words">{reason}</span>
                                </label>
                            )
                        })}
                    </div>
                </fieldset>

                <div className="flex flex-col gap-1.5">
                    <label htmlFor={detailsId} className="text-[11px] text-white/70">
                        {reportDetailsLabel}
                    </label>
                    <textarea
                        id={detailsId}
                        value={details}
                        onChange={event => setDetails(event.target.value)}
                        rows={2}
                        maxLength={1000}
                        placeholder={reportDetailsPlaceholder}
                        className="w-full bg-black/45 border border-white/15 px-2.5 py-2 text-xs text-white placeholder:text-white/35 resize-y focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#b7f29d]"
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <div className="text-[11px] text-white/70">
                        {reportSummaryLabel}
                    </div>
                    <pre
                        id={summaryId}
                        ref={summaryRef}
                        tabIndex={0}
                        dir="ltr"
                        className="m-0 max-h-36 overflow-auto custom-scrollbar whitespace-pre-wrap break-all border border-white/15 bg-black/55 p-2.5 font-mono text-[11px] leading-relaxed text-white/85 select-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#b7f29d]"
                    >
                        {payload.copyText}
                    </pre>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                        href={payload.mailtoHref}
                        className="inline-flex items-center justify-center gap-1.5 min-h-10 [@media(pointer:coarse)]:min-h-11 px-3.5 py-2 border border-[#65a34f] bg-[#347721] hover:bg-[#428c2c] text-white hover:text-white no-underline text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f29d]"
                    >
                        <Icon icon="pixelarticons:mail" aria-hidden="true" className="text-sm shrink-0" />
                        <span>{reportOpenEmail}</span>
                    </a>

                    <span className="inline-flex items-center gap-2 flex-wrap">
                        <button
                            type="button"
                            {...({ command: '--copy', commandfor: summaryId } as Record<string, string>)}
                            data-copied={copyState === 'copied' ? '' : undefined}
                            data-failed={copyState === 'failed' ? '' : undefined}
                            onClick={handleCopyButtonClick}
                            className="inline-flex items-center justify-center gap-1.5 min-h-10 [@media(pointer:coarse)]:min-h-11 min-w-10 px-3 py-2 border border-white/20 bg-white/5 hover:bg-white/15 text-white/90 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f29d]"
                        >
                            <Icon
                                icon={copyState === 'copied' ? 'pixelarticons:check' : 'pixelarticons:copy'}
                                aria-hidden="true"
                                className={`text-sm shrink-0 ${copyState === 'copied' ? 'text-[#9ce77c]' : ''}`}
                            />
                            <span>{reportCopyDetails}</span>
                        </button>
                        <span
                            role="status"
                            className={`text-[11px] leading-snug transition-opacity duration-150 ${
                                copyState === 'copied'
                                    ? 'opacity-100 text-[#9ce77c]'
                                    : copyState === 'failed'
                                        ? 'opacity-100 text-red-400'
                                        : 'opacity-0'
                            }`}
                        >
                            {liveMessage}
                        </span>
                    </span>
                </div>

                <p className="m-0 text-[11px] leading-relaxed text-white/55 border-t border-white/10 pt-2.5">
                    {reportEmailHint}
                </p>
            </div>
        </dialog>
    )

    return typeof document !== 'undefined' ? createPortal(dialogNode, document.body) : null
}

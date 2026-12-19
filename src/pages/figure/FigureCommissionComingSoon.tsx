import { useId } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'

interface FigureCommissionComingSoonProps {
    current: LangData
}

export function FigureCommissionComingSoon({ current }: FigureCommissionComingSoonProps) {
    const t = current.figurePrint
    const reasonId = useId()

    return (
        <>
            <span className="text-xs leading-relaxed text-white/50">{current.checkout.figuresPaused}</span>
            <span className="inline-flex max-w-full flex-wrap items-center justify-end gap-2">
                <button
                    type="button"
                    aria-disabled="true"
                    aria-describedby={reasonId}
                    onClick={event => {
                        event.preventDefault()
                    }}
                    onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                        }
                    }}
                    className="inline-flex min-h-9 max-w-full items-center justify-center gap-2 border border-white/15 bg-white/[0.04] px-3 py-0 text-xs text-white/45 cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a]"
                >
                    <Icon icon="pixelarticons:box" aria-hidden="true" />
                    <span>{t.commission}</span>
                </button>
                <span
                    id={reasonId}
                    className="inline-flex max-w-full items-center gap-1 border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-[11px] leading-none text-amber-200"
                >
                    <Icon icon="pixelarticons:clock" aria-hidden="true" className="text-xs text-amber-300 shrink-0" />
                    <span>{current.common.paymentUnderMaintenanceBtn}</span>
                </span>
            </span>
        </>
    )
}

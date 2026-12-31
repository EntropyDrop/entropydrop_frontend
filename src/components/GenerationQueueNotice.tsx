import { Icon } from '@iconify/react'
import { useNavigate } from 'react-router-dom'
import type { LangData } from '../constants/lang'

type Props = {
    current: LangData
    isPro: boolean
    count: number
    estimatedMinutes?: number | null
    positionLabel?: string
    onUpgrade?: () => void
}

export function GenerationQueueNotice({ current, isPro, count, estimatedMinutes, positionLabel, onUpgrade }: Props) {
    const navigate = useNavigate()
    if (!Number.isSafeInteger(count) || count < 0 || (!count && !positionLabel)) return null
    const t = current.generate
    const label = positionLabel ?? (count === 1 && t.queueStatusWaitingSingle
        ? t.queueStatusWaitingSingle : t.queueStatusWaiting.replace('{count}', String(count)))

    return <div className={`px-3 py-2 border flex flex-col gap-1.5 text-xs ${current.fontClass} bg-amber-950/30 border-amber-500/40 text-amber-300`}>
        <div role="status" className="flex items-center justify-between gap-2 text-left">
            <div className="flex items-center gap-2 min-w-0">
                <Icon icon="pixelarticons:hourglass" className="text-amber-400 text-sm shrink-0 motion-safe:animate-spin" style={{ animationDuration: '6s' }} />
                <span>{label}</span>
            </div>
            {positionLabel ? <span className="font-mono shrink-0">Q: {count ? '#' + count : t.queueReady}</span>
                : estimatedMinutes != null && estimatedMinutes > 0 && <span className="text-[11px] font-mono tracking-wide shrink-0 opacity-90 flex items-center gap-1 font-bold">
                    <Icon icon="pixelarticons:clock" className="text-xs shrink-0 opacity-80" />
                    {t.queueEstimatedTime.replace('{minutes}', String(estimatedMinutes))}
                </span>}
        </div>
        {isPro ? <div className="pt-1.5 border-t border-amber-500/20 flex items-center gap-1.5 text-[10px] text-[#a6df7a]">
            <Icon icon="pixelarticons:crown" className="text-xs shrink-0 text-yellow-400" />
            <span>{t.queueProActiveHint}</span>
        </div> : <button type="button" onClick={() => { onUpgrade?.(); void navigate('/pro') }}
            className="pt-1.5 border-t border-amber-500/20 flex items-center justify-between gap-2 text-left text-[10px] text-yellow-400 hover:text-yellow-300 cursor-pointer transition-colors group">
            <span className="flex items-center gap-1.5 min-w-0">
                <Icon icon="pixelarticons:crown" className="text-xs shrink-0 group-hover:scale-110 transition-transform text-yellow-400" />
                {t.queueProUpgradeHint}
            </span>
            <span className="underline shrink-0 opacity-80 group-hover:opacity-100 flex items-center gap-0.5">
                {t.queueProUpgradeAction}
                <Icon icon="pixelarticons:chevron-right" className="text-xs" />
            </span>
        </button>}
    </div>
}

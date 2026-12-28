import { Icon } from '@iconify/react'
import { useNavigate } from 'react-router-dom'
import type { LangData } from '../constants/lang'

export function PublicationConsent({ checked, onChange, label, describedBy }: {
    checked: boolean
    onChange: (value: boolean) => void
    label: string
    describedBy: string
}) {
    return <label className="flex min-h-11 cursor-pointer items-start gap-2 border border-amber-300/30 bg-amber-300/5 p-2.5 text-xs leading-relaxed text-amber-100 font-pixel-hans [overflow-wrap:anywhere]">
        <input type="checkbox" name="public_license_consent" required checked={checked}
            aria-describedby={describedBy} onChange={event => onChange(event.currentTarget.checked)}
            className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[#a6df7a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
        <span>{label}</span>
    </label>
}

export function GenerationVisibility({ current, isPrivate, isPro, disabled, onChange, helpId, helpText }: {
    current: LangData
    isPrivate: boolean
    isPro: boolean
    disabled?: boolean
    onChange: (value: boolean) => void
    helpId: string
    helpText: string
}) {
    const t = current.generate
    const navigate = useNavigate()
    function option(value: boolean) {
        const checked = isPrivate === value
        const locked = disabled || (value && !isPro)
        return <label className={`group flex shrink-0 items-center gap-2 ${locked ? 'opacity-50' : 'cursor-pointer hover:text-white'}`}>
            <input type="radio" name="privacy" value={value ? 'private' : 'public'}
                className="peer sr-only" checked={checked} disabled={locked} onChange={() => onChange(value)} />
            <span aria-hidden="true" className={`flex size-5 items-center justify-center rounded-full border-2 border-black
                peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#a6df7a]
                ${checked ? 'bg-[#3c8527]' : 'bg-[#555] group-hover:bg-[#666]'}`}>
                {checked && <span className="size-2 rounded-full bg-white" />}
            </span>
            {value ? t.private : t.public}
        </label>
    }

    return <div role="radiogroup" aria-label={t.visibility}
        className={`generation-visibility flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-white/70 lg:text-xs ${current.fontClass}`}>
        <span className="inline-flex items-center">
            {t.visibility}
            <button type="button" popoverTarget={helpId} aria-describedby={helpId}
                aria-label={`${t.visibility} · ${t.licenseViewDetails}`}
                className="grid size-7 cursor-pointer place-items-center hover:text-[#a6df7a] focus-visible:outline-2 focus-visible:outline-[#a6df7a]">
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor" shapeRendering="crispEdges">
                    <path d="M2 0h14v2H2zM0 2h2v14H0zM16 2h2v14h-2zM2 16h14v2H2z" />
                    <path d="M5 4h8v5h-3v2H8V7h3V6H7v1H5zM8 12h2v2H8z" />
                </svg>
            </button>
        </span>
        {option(false)}
        <div className="flex flex-wrap items-center gap-2">
            {option(true)}
            {!isPro && <button type="button" onClick={() => void navigate('/pro')} className="flex cursor-pointer items-center gap-1.5 border border-yellow-400/20 bg-yellow-400/10 px-2 py-1 text-[10px] font-bold text-yellow-400 hover:bg-yellow-400/20">
                <Icon icon="pixelarticons:crown" className="shrink-0 text-xs" aria-hidden="true" />
                {t.privateTip}
            </button>}
        </div>
        <div id={helpId} popover="auto" className="generation-visibility-help">{helpText}</div>
    </div>
}

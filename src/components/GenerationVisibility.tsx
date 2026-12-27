import { Icon } from '@iconify/react'
import { useNavigate } from 'react-router-dom'
import type { LangData } from '../constants/lang'

export function GenerationVisibility({ current, isPrivate, isPro, disabled, onChange }: {
    current: LangData
    isPrivate: boolean
    isPro: boolean
    disabled?: boolean
    onChange: (value: boolean) => void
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
        <span>{t.visibility}:</span>
        {option(false)}
        <div className="flex flex-wrap items-center gap-2">
            {option(true)}
            {!isPro && <button type="button" onClick={() => void navigate('/pro')} className="flex cursor-pointer items-center gap-1.5 border border-yellow-400/20 bg-yellow-400/10 px-2 py-1 text-[10px] font-bold text-yellow-400 hover:bg-yellow-400/20">
                <Icon icon="pixelarticons:crown" className="shrink-0 text-xs" aria-hidden="true" />
                {t.privateTip}
            </button>}
        </div>
    </div>
}

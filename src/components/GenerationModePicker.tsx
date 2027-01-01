import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'

type Option<Mode> = {
    value: Mode
    label: string
    icon: string
    unavailable?: boolean
}

export function GenerationModePicker<Mode extends string>({ current, options, value, onChange, busy, className }: {
    current: LangData
    options: readonly Option<Mode>[]
    value: Mode
    onChange: (mode: Mode) => void
    busy?: boolean
    className?: string
}) {
    return <fieldset className={`m-0 min-w-0 w-full border-0 p-0 ${className ?? ''}`}>
        <legend className={`mb-3 lg:mb-4 p-0 text-xs lg:text-sm text-white/80 ${current.fontClass}`}>
            {current.generate.modeLabel}
        </legend>
        <div className={`grid grid-cols-2 gap-2 ${options.length === 3 ? 'sm:grid-cols-3' : ''}`}>
            {options.map(option => {
                const active = value === option.value
                return <button key={option.value} type="button" aria-pressed={active}
                    disabled={busy || option.unavailable} onClick={() => onChange(option.value)}
                    title={option.unavailable ? current.monitor.temporarilyUnavailable : undefined}
                    className={`min-w-0 min-h-11 px-3 py-3 flex items-center justify-center lg:justify-start gap-2 cursor-pointer border
                        motion-safe:transition-colors disabled:opacity-40 disabled:cursor-not-allowed
                        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a]
                        ${active ? 'bg-[#3c8527]/20 border-[#3c8527] text-white shadow-[0_0_15px_-3px_rgba(60,133,39,0.3)]'
                            : 'bg-white/5 border-white/10 text-white/65 enabled:hover:bg-white/10 enabled:hover:border-white/20'}`}>
                    <Icon icon={option.icon} aria-hidden="true"
                        className={`shrink-0 text-lg lg:text-xl ${active ? 'text-[#a6df7a]' : 'opacity-60'}`} />
                    <span className={`text-[11px] lg:text-xs font-bold wrap-anywhere ${current.fontClass}`}>{option.label}</span>
                </button>
            })}
        </div>
    </fieldset>
}

import { Icon } from '@iconify/react'
import { AnimatePresence, motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import type { LangData } from '../constants/lang'
import type { SkinLicense } from '../types/log'

const tones = {
    commercial: {
        card: 'bg-emerald-500/5 border-emerald-500/20',
        badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
    },
    public: {
        card: 'bg-blue-500/5 border-blue-500/20',
        badge: 'text-blue-300 border-blue-500/30 bg-blue-500/10',
    },
    unknown: {
        card: 'bg-orange-500/5 border-orange-500/20',
        badge: 'text-orange-300 border-orange-500/30 bg-orange-500/10',
    },
    private: {
        card: 'bg-white/5 border-white/20',
        badge: 'text-white/80 border-white/30 bg-white/10',
    },
}

interface Props {
    current: LangData
    license: SkinLicense
    isOwner: boolean
    summary?: { tone: keyof typeof tones, label: string, description: string }
    children?: ReactNode
}

export function PreviewLicenseCard({ current, license, isOwner, summary, children }: Props) {
    const [expanded, setExpanded] = useState(false)
    const copy = current.mcmodal
    const commercial = license.code === 'entropydrop-commercial-1.0'
    const hasPublicLicense = license.public_license === 'cc-by-nc-4.0'
    const { tone, label, description } = summary ?? (isOwner && commercial
        ? { tone: 'commercial', label: copy.creatorCommercialLicense, description: copy.creatorCommercialDescription }
        : hasPublicLicense
            ? { tone: 'public', label: 'CC BY-NC 4.0', description: copy.publicNonCommercialDescription }
            : { tone: 'unknown', label: copy.licenseUnknown, description: copy.licenseUnknownDescription })
    const styles = tones[tone]

    return <div className={`border p-2.5 flex flex-col gap-2 text-xs font-pixel-hans [overflow-wrap:anywhere] ${styles.card}`}>
        <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-white/70 font-semibold">
                <Icon icon="pixelarticons:shield" className="text-sm shrink-0" aria-hidden="true" />
                <span>{copy.licenseTitle}</span>
            </div>
            <span className={`text-xs px-2 py-0.5 border font-bold ${styles.badge}`}>{label}</span>
        </div>
        <p className="m-0 text-xs leading-relaxed text-white/90">{description}</p>
        {(hasPublicLicense || copy.thirdPartyRightsNotice || children) && <>
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
                className="flex items-center justify-between text-[11px] text-white/50 hover:text-white/80 transition-colors pt-1.5 border-t border-white/5 cursor-pointer font-pixel-hans w-full text-left">
                <span>{expanded ? copy.licenseHideDetails : copy.licenseViewDetails}</span>
                <Icon icon={expanded ? 'pixelarticons:chevron-up' : 'pixelarticons:chevron-down'} className="text-sm shrink-0" aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
                {expanded && <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="flex flex-col gap-2 overflow-hidden pt-1"
                >
                    {hasPublicLicense && commercial && <p className="m-0 text-[11px] leading-relaxed text-amber-300/80">
                        {isOwner ? copy.publicDoesNotGrantCommercial : copy.otherUserNoCommercial}
                    </p>}
                    {hasPublicLicense && <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noreferrer"
                        className="text-xs text-blue-300 hover:text-blue-200 underline underline-offset-2 flex items-center gap-1 w-fit">
                        <Icon icon="pixelarticons:external-link" className="text-xs shrink-0" aria-hidden="true" />
                        <span>{copy.viewLicenseTerms}</span>
                    </a>}
                    {children}
                    <p className="m-0 pt-1.5 border-t border-white/5 text-[10px] leading-relaxed text-white/40">
                        {copy.thirdPartyRightsNotice}
                    </p>
                </motion.div>}
            </AnimatePresence>
        </>}
    </div>
}

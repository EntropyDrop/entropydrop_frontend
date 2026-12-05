import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import type { HeadSymmetryEditState, HeadSymmetryReport } from './headSymmetry'

interface HeadSymmetryWarningProps {
    report: HeadSymmetryReport
    current: LangData
    editState?: HeadSymmetryEditState | null
    onViewDetails: () => void
    onIgnore: () => void
}

export function HeadSymmetryWarning({
    report,
    current,
    editState,
    onViewDetails,
    onIgnore,
}: HeadSymmetryWarningProps) {
    if (report.isSymmetric) return null

    const t = current.headSymmetry
    const count = report.missingVoxels.length
    const message = (count === 1 ? t.warningMessageOne : t.warningMessageMany).replace('{count}', String(count))

    return (
        <div
            role="status"
            data-head-symmetry-warning="true"
            className="shrink-0 border border-amber-400/35 bg-gradient-to-r from-amber-500/15 via-amber-500/8 to-transparent p-3 sm:px-4 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs backdrop-blur-sm"
        >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Icon
                    icon="pixelarticons:warning-box"
                    className="text-base text-amber-300 shrink-0 mt-0.5 sm:mt-0"
                    aria-hidden="true"
                />
                <div className="min-w-0 leading-relaxed">
                    <span className="font-semibold text-amber-200 mr-2">{t.warningTitle}</span>
                    <span className="text-amber-50/85">{message}</span>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                <button
                    type="button"
                    onClick={onViewDetails}
                    className="inline-flex items-center justify-center gap-1.5 border border-amber-300/45 bg-amber-400/20 hover:bg-amber-400/30 px-3 py-1.5 text-xs font-medium text-amber-100 hover:text-white transition-colors cursor-pointer active:translate-y-px"
                >
                    <Icon icon="pixelarticons:eye" className="text-sm" aria-hidden="true" />
                    <span>{t.viewDetails}</span>
                </button>
                {editState && (
                    <Link
                        to="/skin/edit"
                        state={{ ...editState, openSymmetryFix: true }}
                        data-head-symmetry-fix="true"
                        className="inline-flex items-center justify-center gap-1.5 border border-[#84c96b]/45 bg-[#3c8527] hover:bg-[#4ea632] px-3 py-1.5 text-xs font-medium text-white transition-colors no-underline active:translate-y-px"
                    >
                        <Icon icon="pixelarticons:edit" className="text-sm" aria-hidden="true" />
                        <span>{t.fix}</span>
                    </Link>
                )}
                <button
                    type="button"
                    onClick={onIgnore}
                    className="inline-flex items-center justify-center gap-1 border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs text-white/70 hover:text-white transition-colors cursor-pointer active:translate-y-px"
                >
                    <span>{t.ignore}</span>
                </button>
            </div>
        </div>
    )
}

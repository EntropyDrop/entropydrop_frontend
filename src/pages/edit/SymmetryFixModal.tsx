import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import * as THREE from 'three'
import { MC } from '../../components/MC'
import type { LangData } from '../../constants/lang'
import {
    repairBodyOuterSymmetry,
    type SymmetryGroupId,
    type SymmetryScope,
} from '../../utils/skinSymmetry'

const GROUP_ORDER: readonly SymmetryGroupId[] = ['head', 'body', 'arms', 'legs'] as const

function createRgbaImageData(ctx: CanvasRenderingContext2D, pixels: Uint8ClampedArray): ImageData {
    if (typeof ctx.createImageData === 'function') {
        const imageData = ctx.createImageData(64, 64)
        imageData.data.set(pixels)
        return imageData
    }
    const copy = new Uint8ClampedArray(pixels)
    if (typeof ImageData !== 'undefined') {
        return new ImageData(copy, 64, 64)
    }
    return { data: copy, width: 64, height: 64 } as ImageData
}

export interface SymmetryFixModalProps {
    sourcePixels: Uint8ClampedArray
    isSlim: boolean
    initialScope?: SymmetryScope
    lightingEnabled?: boolean
    current: LangData
    onClose: () => void
    onApply: (repairedPixels: Uint8ClampedArray, scope: SymmetryScope) => void
}

export function SymmetryFixModal({
    sourcePixels,
    isSlim,
    initialScope = 'head',
    lightingEnabled = true,
    current,
    onClose,
    onApply,
}: SymmetryFixModalProps) {
    const t = current.edit.symmetryFix
    const titleId = useId()
    const descId = useId()
    const dialogRef = useRef<HTMLDialogElement>(null)
    const unmountingRef = useRef(false)
    const closedRef = useRef(false)

    const [scope, setScope] = useState<SymmetryScope>(initialScope)
    const [showOriginal, setShowOriginal] = useState(false)

    const headRepair = useMemo(
        () => repairBodyOuterSymmetry(sourcePixels, 'head', { isSlim }),
        [sourcePixels, isSlim],
    )
    const fullRepair = useMemo(
        () => repairBodyOuterSymmetry(sourcePixels, 'full', { isSlim }),
        [sourcePixels, isSlim],
    )

    const activeRepair = scope === 'head' ? headRepair : fullRepair
    const displayedPixels = showOriginal ? sourcePixels : activeRepair.repairedPixels

    const previewTexture = useMemo(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 64
        canvas.height = 64
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
            ctx.clearRect(0, 0, 64, 64)
            ctx.putImageData(createRgbaImageData(ctx, displayedPixels), 0, 0)
        }
        const texture = new THREE.CanvasTexture(canvas)
        texture.magFilter = THREE.NearestFilter
        texture.minFilter = THREE.NearestFilter
        texture.colorSpace = THREE.SRGBColorSpace
        texture.needsUpdate = true
        return texture
    }, [displayedPixels])

    useEffect(() => () => {
        previewTexture.dispose()
    }, [previewTexture])

    const notifyClose = useCallback(() => {
        if (closedRef.current) return
        closedRef.current = true
        onClose()
    }, [onClose])

    const handleNativeClose = useCallback(() => {
        const element = dialogRef.current
        if (!element) return
        element.returnValue = ''
        // Native dialog.close() queues the 'close' event asynchronously. During React StrictMode's
        // setup->cleanup->setup cycle, the cleanup's close() queues a stale event that fires after
        // the second setup has already reopened the dialog (element.open === true). Ignore it.
        if (element.open) return
        if (!unmountingRef.current) notifyClose()
    }, [notifyClose])

    const requestClose = useCallback(() => {
        const element = dialogRef.current
        if (element?.open) element.close()
        notifyClose()
    }, [notifyClose])

    useEffect(() => {
        const element = dialogRef.current
        if (!element) return
        unmountingRef.current = false
        closedRef.current = false
        if (!element.open && typeof element.showModal === 'function') {
            element.showModal()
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
                    element.close()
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
            if (element.open) element.close()
        }
    }, [notifyClose])

    const handleSelectScope = (nextScope: SymmetryScope) => {
        setScope(nextScope)
        setShowOriginal(false)
    }

    const handleApplyClick = () => {
        if (activeRepair.repairedVoxelCount === 0) return
        onApply(activeRepair.repairedPixels, scope)
        requestClose()
    }

    const activeCount = activeRepair.repairedVoxelCount
    const activeBadge = activeCount === 0
        ? t.alreadySymmetricBadge
        : (activeCount === 1 ? t.addedVoxelsOne : t.addedVoxelsMany).replace('{count}', String(activeCount))

    const affectedGroups = useMemo(
        () => GROUP_ORDER.filter(group => activeRepair.repairedByGroup[group] > 0),
        [activeRepair.repairedByGroup],
    )

    const summaryText = activeCount === 0
        ? (scope === 'head' ? t.headSymmetric : t.fullSymmetric)
        : t.addedPixelsSummary
            .replace('{voxels}', String(activeCount))
            .replace('{pixels}', String(activeRepair.repairedPixelCount))

    const closedByProps = { closedby: 'any' } as Record<string, string>

    return (
        <dialog
            ref={dialogRef}
            {...closedByProps}
            onClose={handleNativeClose}
            aria-labelledby={titleId}
            aria-describedby={descId}
            data-symmetry-fix-modal="true"
            className={`symmetry-fix-dialog m-auto w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] max-w-2xl overflow-y-auto overflow-x-hidden custom-scrollbar border border-[#84c96b]/35 bg-[#111711] p-0 text-white shadow-2xl ${current.fontClass}`}
        >
            <div
                data-symmetry-fix-body="true"
                className="flex-auto min-h-[min(180px,48dvh)] overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar"
            >
                <header className="flex items-start justify-between gap-3 sm:gap-4 border-b border-white/10 p-3 sm:p-4">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <Icon icon="pixelarticons:sparkles" className="text-base text-[#84c96b] shrink-0" aria-hidden="true" />
                            <h1 id={titleId} className="m-0 text-sm sm:text-base font-semibold text-white text-balance">
                                {t.modalTitle}
                            </h1>
                            <span
                                data-symmetry-fix-badge="true"
                                className={`border px-2 py-0.5 text-[11px] ${
                                    activeCount > 0
                                        ? 'border-[#84c96b]/45 bg-[#3c8527]/30 text-[#b7f29d]'
                                        : 'border-white/15 bg-white/5 text-white/70'
                                }`}
                            >
                                {activeBadge}
                            </span>
                        </div>
                        <p id={descId} className="m-0 mt-1 text-xs text-white/60 leading-relaxed text-pretty">
                            {t.modalSubtitle}
                        </p>
                    </div>
                    <button
                        type="button"
                        autoFocus
                        onClick={requestClose}
                        aria-label={t.close}
                        title={t.close}
                        className="shrink-0 inline-flex items-center justify-center w-8 h-8 border border-white/15 bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer"
                    >
                        <Icon icon="pixelarticons:close" className="text-sm" aria-hidden="true" />
                    </button>
                </header>

                <div className="border-b border-white/10 bg-[#0d120d] px-3 py-2 sm:px-4 sm:py-2.5">
                    <div
                        role="tablist"
                        aria-label={t.scopeLabel}
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={scope === 'head'}
                            data-symmetry-scope="head"
                            onClick={() => handleSelectScope('head')}
                            className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs transition-colors cursor-pointer ${
                                scope === 'head'
                                    ? 'border-[#84c96b]/70 bg-[#3c8527]/35 text-white'
                                    : 'border-white/10 bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                            }`}
                        >
                            <span className="inline-flex items-center gap-2 font-medium">
                                <Icon icon="pixelarticons:avatar" className="text-sm shrink-0" aria-hidden="true" />
                                <span>{t.scopeHead}</span>
                            </span>
                            <span
                                className={`px-1.5 py-0.5 text-[10px] border ${
                                    headRepair.repairedVoxelCount > 0
                                        ? 'border-amber-300/40 bg-amber-400/15 text-amber-200'
                                        : 'border-white/15 bg-white/5 text-white/55'
                                }`}
                            >
                                {headRepair.repairedVoxelCount > 0 ? `+${headRepair.repairedVoxelCount}` : t.alreadySymmetricBadge}
                            </span>
                        </button>

                        <button
                            type="button"
                            role="tab"
                            aria-selected={scope === 'full'}
                            data-symmetry-scope="full"
                            onClick={() => handleSelectScope('full')}
                            className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs transition-colors cursor-pointer ${
                                scope === 'full'
                                    ? 'border-[#84c96b]/70 bg-[#3c8527]/35 text-white'
                                    : 'border-white/10 bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                            }`}
                        >
                            <span className="inline-flex items-center gap-2 font-medium">
                                <Icon icon="pixelarticons:human" className="text-sm shrink-0" aria-hidden="true" />
                                <span>{t.scopeFull}</span>
                            </span>
                            <span
                                className={`px-1.5 py-0.5 text-[10px] border ${
                                    fullRepair.repairedVoxelCount > 0
                                        ? 'border-amber-300/40 bg-amber-400/15 text-amber-200'
                                        : 'border-white/15 bg-white/5 text-white/55'
                                }`}
                            >
                                {fullRepair.repairedVoxelCount > 0 ? `+${fullRepair.repairedVoxelCount}` : t.alreadySymmetricBadge}
                            </span>
                        </button>
                    </div>
                </div>

                <div
                    data-symmetry-fix-preview="true"
                    className="relative h-[clamp(200px,42dvh,440px)] sm:h-[clamp(220px,48dvh,440px)] bg-[radial-gradient(ellipse_at_center,#263323_0%,#111711_75%)] overflow-hidden"
                >
                    <div className="absolute inset-0">
                        <MC
                            texture={previewTexture}
                            mode="voxel"
                            action="idle"
                            showOverlay
                            litMaterials={lightingEnabled}
                            flatLighting={!lightingEnabled}
                        />
                    </div>

                    <div className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-10 flex items-center border border-white/15 bg-black/65 p-0.5 backdrop-blur-sm">
                        <button
                            type="button"
                            aria-pressed={!showOriginal}
                            data-symmetry-preview-mode="after"
                            onClick={() => setShowOriginal(false)}
                            className={`px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                                !showOriginal
                                    ? 'bg-[#3c8527] text-white'
                                    : 'text-white/65 hover:text-white'
                            }`}
                        >
                            {t.previewAfter}
                        </button>
                        <button
                            type="button"
                            aria-pressed={showOriginal}
                            data-symmetry-preview-mode="before"
                            onClick={() => setShowOriginal(true)}
                            className={`px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                                showOriginal
                                    ? 'bg-white/20 text-white'
                                    : 'text-white/65 hover:text-white'
                            }`}
                        >
                            {t.previewBefore}
                        </button>
                    </div>

                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 sm:bottom-3 sm:left-3 sm:right-3 flex items-end text-[11px]">
                        <div
                            role="status"
                            className="bg-black/65 border border-white/10 px-3 py-1.5 text-white/85"
                        >
                            {summaryText}
                        </div>
                    </div>
                </div>
            </div>

            <footer
                className={`flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 border-t border-white/10 bg-[#0d120d] p-3 sm:p-4 shrink-0 ${
                    affectedGroups.length > 0 ? 'sm:justify-between' : 'sm:justify-end'
                }`}
            >
                {affectedGroups.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/65 min-w-0">
                        <span className="text-white/45 mr-1">{t.affectedParts}:</span>
                        {affectedGroups.map(group => (
                            <span
                                key={group}
                                className="border border-[#84c96b]/30 bg-[#3c8527]/20 px-2 py-0.5 text-[#c7f7b4]"
                            >
                                {t.groups[group]} (+{activeRepair.repairedByGroup[group]})
                            </span>
                        ))}
                    </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={requestClose}
                        className="inline-flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs text-white/75 hover:text-white transition-colors cursor-pointer"
                    >
                        {t.cancel}
                    </button>
                    <button
                        type="button"
                        disabled={activeCount === 0}
                        data-symmetry-fix-apply="true"
                        onClick={handleApplyClick}
                        className={`inline-flex items-center justify-center gap-1.5 border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                            activeCount === 0
                                ? 'border-white/10 bg-white/5 text-white/35 cursor-not-allowed'
                                : 'border-[#84c96b]/55 bg-[#3c8527] hover:bg-[#4ea632] text-white cursor-pointer active:translate-y-px'
                        }`}
                    >
                        <Icon icon="pixelarticons:check" className="text-sm" aria-hidden="true" />
                        <span>{t.apply}</span>
                    </button>
                </div>
            </footer>
        </dialog>
    )
}

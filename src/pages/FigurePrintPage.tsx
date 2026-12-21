import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { SEO } from '../components/SEO'
import type { LangData } from '../constants/lang'
import { request } from '../utils/httpClient'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { disposeFigure, exportPartStl, generateFigure, generateFullFigureAssets, type FigureOutput, type PrintPartId } from './figure/print/figureEngine'
import { FigurePreview } from './figure/print/FigurePreview'
import { FigureDownloadDialog } from './figure/print/FigureDownloadDialog'
import { downloadUrl } from './figure/print/download'
import { figureSourcePath, figureSourceUrl, readFigureSource, type FigureSkinSource } from './figure/print/figureSource'
import { orderStickerInfo } from './figure/print/orderSticker'
import { useOrderProductionSource } from './figure/print/useOrderProductionSource'
import { useFigureSourceById } from './figure/print/useFigureSourceById'
import { getFigureModelFromSearch, getOrderPrintModel, FIGURE_MODELS, type FigureModel } from './figure/print/figureModels'
import { FigureKitPrice } from './figure/print/FigureKitPrice'
import { FigureCommissionComingSoon } from './figure/FigureCommissionComingSoon'
import { analyzeHeadSymmetryFromSource, type HeadSymmetryReport } from './figure/headSymmetry'
import { HeadSymmetryWarning } from './figure/HeadSymmetryWarning'
import { LocalSkinImportError, readLocalSkinPng, type LocalSkinImportFailure } from './figure/localSkinImport'
import { SkinPngImportControl } from './figure/SkinPngImportControl'

const FigureCommissionDialog = lazy(() => import('./figure/print/FigureCommissionDialog').then(m => ({ default: m.FigureCommissionDialog })))
const HeadSymmetryModal = lazy(() => import('./figure/HeadSymmetryModal').then(m => ({ default: m.HeadSymmetryModal })))

interface PrintSource { textureUrl?: string; name?: string; source?: unknown; localImport?: boolean }
interface LocalSkinFallback { search: string; state: unknown; nextState: PrintSource }
type DownloadTarget = { kind: 'part'; id: string } | { kind: 'sticker' | 'cutter' }
type Failure = 'loadFailed' | 'invalidSkin' | 'buildFailed' | 'exportFailed'
const buttonClass = 'inline-flex items-center justify-center gap-2 border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors'

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('Image decode failed'))
        image.src = url
    })
}

export function FigurePrintPage({ current }: { current: LangData }) {
    const t = current.figurePrint
    const payment = usePaymentStatus()
    const { user: currentUser } = useCurrentUser()
    const isPro = currentUser?.is_pro === true
    const [hasDownloaded, setHasDownloaded] = useState(false)
    const [proPromptDismissed, setProPromptDismissed] = useState(() => {
        try {
            return typeof sessionStorage !== 'undefined' && sessionStorage.getItem('dismissed_figure_pro_prompt') === '1'
        } catch {
            return false
        }
    })
    const dismissProPrompt = useCallback(() => {
        setProPromptDismissed(true)
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem('dismissed_figure_pro_prompt', '1')
            }
        } catch {
            // ignore
        }
    }, [])
    const location = useLocation()
    const navigate = useNavigate()
    const currentSearch = location.search || ''
    const [modelState, setModelState] = useState<{ search: string; model: FigureModel }>(() => ({
        search: currentSearch,
        model: getFigureModelFromSearch(currentSearch),
    }))
    if (modelState.search !== currentSearch) {
        setModelState({ search: currentSearch, model: getFigureModelFromSearch(currentSearch) })
    }
    const model = modelState.search === currentSearch ? modelState.model : getFigureModelFromSearch(currentSearch)
    const production = useOrderProductionSource(currentSearch)
    const [localSkin, setLocalSkin] = useState<LocalSkinFallback | null>(null)
    if (localSkin && (production.active || location.state === localSkin.nextState)) {
        setLocalSkin(null)
    }
    const isLocalFallbackActive = !production.active && localSkin !== null && currentSearch === localSkin.search && location.state === localSkin.state
    const linkedSource = useFigureSourceById(production.active || isLocalFallbackActive ? '' : location.search || '')
    const savedSticker = production.data?.sticker_snapshot
    const printModelType = production.active ? getOrderPrintModel(savedSticker?.model_name) : model.id
    const state = isLocalFallbackActive ? localSkin.nextState : (location.state as PrintSource | null)
    const isLocalImport = !production.active && !linkedSource.active && state?.localImport === true
    const textureUrl = production.active ? production.data?.skin_url || '' : linkedSource.active ? linkedSource.data?.textureUrl || '' : typeof state?.textureUrl === 'string' ? state.textureUrl : ''
    const source = useMemo(() => production.active ? savedSticker ? { id: savedSticker.skin_id, name: savedSticker.skin_name, publisher: savedSticker.publisher_name, publisherId: savedSticker.publisher_id, parentId: '', publicLicense: '' } : null : linkedSource.active ? linkedSource.data?.source || null : isLocalImport ? null : readFigureSource(state?.source), [production.active, savedSticker, linkedSource.active, linkedSource.data, isLocalImport, state?.source])
    const name = source?.name || (!linkedSource.active && !production.active && typeof state?.name === 'string' ? state.name : '')
    const canCommission = payment.isFigurePaymentEnabled && !production.active && Boolean(model.orderModelType)
    const stickerInfo = useMemo(() => savedSticker ? orderStickerInfo(savedSticker) : ({
        modelName: model.name,
        name: name || t.unnamedSkin,
        publisher: source?.publisher || (isLocalImport ? t.localPngSource : t.unknownPublisher),
        publisherId: source?.publisherId || '',
        sourceId: source?.id || '',
        sourceUrl: source ? figureSourceUrl(source.id) : '',
        sourceIsPublic: source?.isPublic,
        labels: t.stickerInfo,
    }), [savedSticker, model.name, name, source, isLocalImport, t.unnamedSkin, t.localPngSource, t.unknownPublisher, t.stickerInfo])
    const [output, setOutput] = useState<FigureOutput | null>(null)
    const [progress, setProgress] = useState(0)
    const [busy, setBusy] = useState(!!textureUrl)
    const [busyLabel, setBusyLabel] = useState<string | null>(null)
    const [failure, setFailure] = useState<Failure | null>(null)
    const [retry, setRetry] = useState(0)
    const [previewFailed, setPreviewFailed] = useState(false)
    const [pendingDownload, setPendingDownload] = useState<{ output: FigureOutput; target: DownloadTarget } | null>(null)
    const [commissionSource, setCommissionSource] = useState<FigureSkinSource | null>(null)
    const [headSymmetryState, setHeadSymmetryState] = useState<{ textureUrl: string; report: HeadSymmetryReport } | null>(null)
    const [ignoredSymmetryUrl, setIgnoredSymmetryUrl] = useState<string | null>(null)
    const [symmetryModalUrl, setSymmetryModalUrl] = useState<string | null>(null)
    const [importFailureState, setImportFailureState] = useState<{ search: string; state: unknown; code: LocalSkinImportFailure } | null>(null)
    const [isHeroDragOver, setIsHeroDragOver] = useState(false)
    const downloadAbortRef = useRef<AbortController | null>(null)
    const importAbortRef = useRef<AbortController | null>(null)
    const heroImportHintId = useId()
    const heroImportErrorId = useId()
    const workspaceImportErrorId = useId()
    const downloadLicenseNoticeId = useId()
    const importFailure = !production.active && importFailureState && importFailureState.search === currentSearch && importFailureState.state === location.state
        ? importFailureState.code
        : null

    useEffect(() => () => {
        importAbortRef.current?.abort()
    }, [])

    const handleLocalSkinFile = useCallback((file: File) => {
        if (production.active) return
        importAbortRef.current?.abort()
        const controller = new AbortController()
        importAbortRef.current = controller
        setImportFailureState(null)
        void (async () => {
            try {
                const imported = await readLocalSkinPng(file, controller.signal)
                if (controller.signal.aborted) return
                setCommissionSource(null)
                setPendingDownload(null)
                const params = new URLSearchParams(currentSearch)
                const hadId = params.has('id')
                params.delete('id')
                const nextSearch = params.toString() ? `?${params.toString()}` : ''
                const nextState: PrintSource = {
                    textureUrl: imported.textureUrl,
                    name: imported.name,
                    localImport: true,
                }
                setLocalSkin({
                    search: currentSearch,
                    state: location.state,
                    nextState,
                })
                navigate({ search: nextSearch }, { replace: !hadId, state: nextState })
            } catch (error) {
                if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return
                const code: LocalSkinImportFailure = error instanceof LocalSkinImportError ? error.code : 'invalidSkin'
                setImportFailureState({ search: currentSearch, state: location.state, code })
            }
        })()
    }, [production.active, currentSearch, location.state, navigate])

    const handleHeroDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
        if (production.active || !Array.from(event.dataTransfer?.types || []).includes('Files')) return
        event.preventDefault()
        setIsHeroDragOver(true)
    }, [production.active])

    const handleHeroDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setIsHeroDragOver(false)
    }, [])

    const handleHeroDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
        if (production.active || !Array.from(event.dataTransfer?.types || []).includes('Files')) return
        event.preventDefault()
        setIsHeroDragOver(false)
        const file = event.dataTransfer?.files?.[0]
        if (file) handleLocalSkinFile(file)
    }, [production.active, handleLocalSkinFile])
    const hasVerifiedSource = production.active || Boolean(source)
    const canDownload = !!output && !busy && hasVerifiedSource
    const closeDownload = useCallback(() => setPendingDownload(null), [])
    const onPreviewError = useCallback(() => setPreviewFailed(true), [])
    const closeCommission = useCallback(() => setCommissionSource(null), [])
    const headSymmetry = !production.active && headSymmetryState?.textureUrl === textureUrl ? headSymmetryState.report : null
    const showHeadSymmetryWarning = !!headSymmetry && !headSymmetry.isSymmetric && ignoredSymmetryUrl !== textureUrl
    const showHeadSymmetryModal = !!headSymmetry && !headSymmetry.isSymmetric && symmetryModalUrl === textureUrl
    const openSymmetryDetails = useCallback(() => {
        if (textureUrl) setSymmetryModalUrl(textureUrl)
    }, [textureUrl])
    const closeSymmetryDetails = useCallback(() => setSymmetryModalUrl(null), [])
    const ignoreSymmetryWarning = useCallback(() => {
        if (textureUrl) setIgnoredSymmetryUrl(textureUrl)
        setSymmetryModalUrl(null)
    }, [textureUrl])

    useEffect(() => {
        const controller = new AbortController()
        let result: FigureOutput | null = null
        let imageUrl: string | undefined
        async function generate() {
            setOutput(null)
            setFailure(null)
            setPreviewFailed(false)
            setProgress(0)
            setBusy(!!textureUrl)
            setBusyLabel(null)
            setPendingDownload(null)
            setCommissionSource(null)
            if (!textureUrl) return
            let stage: Failure = 'loadFailed'
            try {
                let source: HTMLImageElement
                if (!production.active && textureUrl.startsWith('data:image/')) {
                    source = await loadImage(textureUrl)
                } else {
                    const response = await request(textureUrl, { signal: controller.signal, skipGlobalError: true })
                    if (!response.ok) throw new Error(`Skin request failed: ${response.status}`)
                    imageUrl = URL.createObjectURL(await response.blob())
                    source = await loadImage(imageUrl)
                }
                controller.signal.throwIfAborted()
                stage = 'invalidSkin'
                if (source.width !== 64 || ![32, 64].includes(source.height)) throw new Error('Invalid skin dimensions')
                if (!production.active) {
                    const symmetryReport = analyzeHeadSymmetryFromSource(source)
                    if (symmetryReport && !controller.signal.aborted) {
                        setHeadSymmetryState({ textureUrl, report: symmetryReport })
                    }
                }
                stage = 'buildFailed'
                result = await generateFigure(source, controller.signal, setProgress, stickerInfo, { modelType: printModelType })
                if (controller.signal.aborted) { disposeFigure(result); result = null; return }
                setOutput(result)
            } catch (error) {
                if (!controller.signal.aborted) { console.error('Figure generation failed', error); setFailure(stage) }
            } finally {
                if (imageUrl) URL.revokeObjectURL(imageUrl)
                if (!controller.signal.aborted) setBusy(false)
            }
        }
        // The microtask also avoids duplicate work during StrictMode's setup/cleanup probe.
        void Promise.resolve().then(() => { if (!controller.signal.aborted) return generate() })
        return () => {
            controller.abort()
            downloadAbortRef.current?.abort()
            if (result) disposeFigure(result)
        }
    }, [textureUrl, retry, stickerInfo, printModelType, production.active])

    function requestDownload(target: DownloadTarget) {
        if (hasVerifiedSource && output && !busy) setPendingDownload({ output, target })
    }

    const completeDownload = useCallback(async () => {
        // A completed request must never download a replaced/disposed model.
        if (!hasVerifiedSource || !pendingDownload || pendingDownload.output !== output || busy) return
        const target = pendingDownload.target
        const activeOutput = output
        setPendingDownload(null)
        try {
            if (target.kind === 'part') {
                const part = activeOutput.parts.find(part => part.id === target.id)
                if (!part) return
                const url = URL.createObjectURL(exportPartStl(part))
                downloadUrl(url, `${printModelType}_${part.id}.stl`)
                setTimeout(() => URL.revokeObjectURL(url), 1000)
            } else {
                let stickerUrl = activeOutput.fullStickerUrl
                let cutterUrl = activeOutput.fullCutterUrl || activeOutput.cutterUrl
                const needsFull = !stickerUrl || !cutterUrl || activeOutput.isPreviewSticker
                if (needsFull && activeOutput.source && typeof generateFullFigureAssets === 'function') {
                    downloadAbortRef.current?.abort()
                    const controller = new AbortController()
                    downloadAbortRef.current = controller
                    setBusy(true)
                    setBusyLabel(t.generatingFull || t.generating)
                    setProgress(0)
                    try {
                        const full = await generateFullFigureAssets(activeOutput, controller.signal, setProgress)
                        if (controller.signal.aborted) return
                        stickerUrl = full.stickerUrl
                        cutterUrl = full.cutterUrl
                        setOutput({ ...activeOutput, ...full, isPreviewSticker: false })
                    } finally {
                        if (!controller.signal.aborted) {
                            setBusy(false)
                            setBusyLabel(null)
                        }
                    }
                } else if (!stickerUrl || !cutterUrl) {
                    stickerUrl = activeOutput.stickerUrl
                    cutterUrl = activeOutput.cutterUrl
                }
                if (target.kind === 'sticker') {
                    if (!stickerUrl) return
                    downloadUrl(stickerUrl, `${printModelType}_sticker_A4.png`)
                } else {
                    if (!cutterUrl) return
                    downloadUrl(cutterUrl, `${printModelType}_sticker_cut_A4.svg`)
                }
            }
            setHasDownloaded(true)
        } catch (error: unknown) {
            if (error instanceof Error && error.name === 'AbortError') return
            console.error(error)
            setFailure('exportFailed')
        }
    }, [hasVerifiedSource, pendingDownload, output, busy, printModelType, t.generatingFull, t.generating])

    if (production.active && !production.data) return (
        <PageContainer outerClassName="max-h-dvh" className={current.fontClass}>
            <div className="flex min-h-full shrink-0 flex-col gap-6">
                <p role={production.failed ? 'alert' : 'status'} className="text-sm text-white/65">
                    {production.failed ? t.productionSourceFailed : t.productionSourceLoading}
                </p>
                {production.failed && <button type="button" className={buttonClass} onClick={production.retry}>{t.retry}</button>}
                <Link to="/figure/manage" className="text-xs text-[#a6df7a] underline">{t.backToManagement}</Link>
            </div>
            <div className="shrink-0"><Footer current={current} /></div>
        </PageContainer>
    )

    if (linkedSource.active && !linkedSource.data) return <PageContainer outerClassName="max-h-dvh" className={current.fontClass}>
        <SEO title={t.title} description={t.description} />
        <div className="flex min-h-full shrink-0 flex-col gap-6">
            <p role={linkedSource.error ? 'alert' : 'status'} className="text-sm text-white/65">{linkedSource.error === 'unavailable' ? t.sharedSourceUnavailable : linkedSource.error ? t.loadFailed : t.sharedSourceLoading}</p>
            <div className="flex flex-wrap gap-3">
                {linkedSource.error === 'loadFailed' && <button type="button" className={buttonClass} onClick={linkedSource.retry}>{t.retry}</button>}
                <Link to="/skin/" className={buttonClass}>{t.discoverSkins}</Link>
            </div>
        </div>
        <div className="shrink-0"><Footer current={current} /></div>
    </PageContainer>

    if (!textureUrl) return (
        <div className={`absolute inset-0 z-10 flex max-h-dvh flex-col overflow-x-hidden overflow-y-auto custom-scrollbar ${current.fontClass}`}>
            <SEO title={t.title} description={t.description} />
            {/* Background Physical Figure Showcase spanning entire screen from behind nav down */}
            <div className="fixed inset-0 pointer-events-none select-none overflow-hidden" aria-hidden="true">
                <img
                    src="/images/figure_physical_showcase.webp"
                    alt="Physical 3D printed voxel figures"
                    className="w-full h-full object-cover object-center filter brightness-[0.98] contrast-[1.02]"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                />
                {/* Subtle gradient: soft darkening at top behind nav for contrast, gentle darkening at bottom behind dock */}
                <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/55" />
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_65%,rgba(0,0,0,0.25)_100%)]" />
            </div>

            {/* Full-viewport Hero Showcase */}
            <div className="relative z-10 min-h-full shrink-0 flex flex-col justify-end pt-24 sm:pt-32">
                {/* Bottom Floating Glassmorphism Hero Dock */}
                <div className="pb-6 sm:pb-8 lg:pb-10 px-4 w-full">
                    <div
                        onDragOver={handleHeroDragOver}
                        onDragLeave={handleHeroDragLeave}
                        onDrop={handleHeroDrop}
                        className={`flex flex-col items-center text-center gap-3.5 max-w-2xl mx-auto w-full p-4 sm:p-5 backdrop-blur-md border shadow-2xl transition-colors ${isHeroDragOver ? 'bg-black/50 border-[#84c96b]' : 'bg-black/30 border-white/20'}`}
                    >
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <h1 className="m-0 px-2.5 py-0.5 text-xs sm:text-sm uppercase tracking-wider border border-amber-500/40 bg-black/40 text-amber-200">
                                {t.title}
                            </h1>
                            <span className="px-2.5 py-0.5 text-[10px] sm:text-xs border border-white/20 bg-black/40 text-white/90">
                                {t.commissionOrder.collectibleBadge}
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-white/85 m-0 leading-relaxed max-w-md">
                            {t.empty}
                        </p>
                        {importFailure && (
                            <p id={heroImportErrorId} role="alert" className="m-0 w-full max-w-lg border border-red-400/35 bg-red-950/70 px-3 py-2 text-xs leading-relaxed text-red-200">
                                {importFailure === 'fileTooLarge' ? current.collection.fileTooLarge : t.invalidSkin}
                            </p>
                        )}
                        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2.5 w-full sm:w-auto">
                            <SkinPngImportControl
                                label={t.importSkinPng}
                                wrapperClassName="relative inline-flex w-full sm:w-auto"
                                className="w-full sm:w-auto min-h-11 px-5 py-2.5 bg-[#3c8527] hover:bg-[#4ea632] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-950/60 border border-black active:translate-y-px"
                                describedBy={importFailure ? `${heroImportErrorId} ${heroImportHintId}` : heroImportHintId}
                                invalid={!!importFailure}
                                onFileSelected={handleLocalSkinFile}
                            />
                            <Link
                                to="/skin/collection"
                                className="w-full sm:w-auto min-h-11 px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-all backdrop-blur-md border border-white/20 hover:border-white/35 active:translate-y-px no-underline"
                            >
                                <Icon icon="pixelarticons:folder" className="text-base" />
                                <span>{t.chooseCollection}</span>
                            </Link>
                            <Link
                                to="/skin/"
                                className="w-full sm:w-auto min-h-11 px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-all backdrop-blur-md border border-white/20 hover:border-white/35 active:translate-y-px no-underline"
                            >
                                <Icon icon="pixelarticons:search" className="text-base" />
                                <span>{t.discoverSkins}</span>
                            </Link>
                            <Link
                                to="/figure/showcase"
                                className="w-full sm:w-auto min-h-11 px-5 py-2.5 bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-all backdrop-blur-md border border-white/20 hover:border-white/35 active:translate-y-px no-underline"
                            >
                                <Icon icon="pixelarticons:image" className="text-base" />
                                <span>{current.nav.showcase}</span>
                            </Link>
                        </div>
                        <p id={heroImportHintId} className="m-0 text-[11px] leading-relaxed text-white/65 max-w-lg">
                            {t.importSkinHint}
                        </p>
                    </div>
                </div>
            </div>

            {/* Footer */}
            <div className="relative z-10 w-full shrink-0 bg-black/75 backdrop-blur-md border-t border-white/15">
                <div className="max-w-7xl mx-auto px-4 sm:px-8 [&>footer]:border-t-0">
                    <Footer current={current} />
                </div>
            </div>
        </div>
    )

    const partLabel = (id: string) => t.parts[id as PrintPartId] || id
    return <PageContainer gap="gap-3 sm:gap-6" outerClassName="max-h-dvh" className={current.fontClass}>
        <SEO title={t.title} description={t.description} />
        <div className="flex min-h-full shrink-0 flex-col gap-4">
            <header className="flex flex-wrap items-center justify-between gap-3 shrink-0 border-b border-white/10 pb-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                        <div className="flex items-center gap-3"><Icon icon="pixelarticons:box" className="text-[#71bc56] text-2xl" /><h1 className="text-xl sm:text-2xl m-0">{t.title}</h1></div>
                        <div className="flex flex-wrap items-center gap-3">
                            <label className="flex items-center gap-2 text-xs text-white/60">{t.modelType}<span className="relative inline-flex"><select aria-label={t.modelType} value={printModelType} disabled={production.active} onChange={event => {
                                const selected = FIGURE_MODELS.find(item => item.id === event.target.value)
                                if (selected) {
                                    setCommissionSource(null)
                                    setPendingDownload(null)
                                    setModelState({ search: currentSearch, model: selected })
                                    const params = new URLSearchParams(currentSearch)
                                    if (linkedSource.active || params.has('model')) {
                                        if (isLocalFallbackActive) params.delete('id')
                                        params.set('model', selected.id)
                                        navigate({ search: `?${params.toString()}` }, { replace: true, state: state ?? location.state })
                                    }
                                }
                            }} className="figure-header-select h-9 inline-flex items-center appearance-none rounded-none border border-white/15 bg-white/5 pl-3 pr-8 py-2 text-xs leading-4 text-white/80 cursor-pointer hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] focus:border-[#84c96b]">{production.active && printModelType === 'cute7' && <option value="cute7" className="bg-[#182018]">CUTE-7cm</option>}{FIGURE_MODELS.map(item => <option key={item.id} value={item.id} className="bg-[#182018]">{item.name}</option>)}</select><Icon icon="pixelarticons:chevron-down" aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs" /></span></label>
                            {!production.active && (
                                <SkinPngImportControl
                                    label={t.importSkinPng}
                                    className={`${buttonClass} h-9 shrink-0 !py-0`}
                                    iconClassName="text-sm shrink-0"
                                    describedBy={importFailure ? workspaceImportErrorId : undefined}
                                    invalid={!!importFailure}
                                    onFileSelected={handleLocalSkinFile}
                                />
                            )}
                            <Link to="/figure/showcase" className={`${buttonClass} h-9 shrink-0 !py-0 no-underline`}><Icon icon="pixelarticons:image" />{current.nav.showcase}</Link>
                            {!production.active && <Link to="/skin/collection" className={`${buttonClass} h-9 shrink-0 !py-0 no-underline`}><Icon icon="pixelarticons:folder" />{t.chooseCollection}</Link>}
                        </div>
                    </div>
                </div>
                <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-2">
                    {!production.active && (
                        canCommission ? <>
                            <span className="text-xs leading-relaxed text-white/50">{t.commissionIntro}</span>
                            <button
                                type="button"
                                disabled={!source || !canDownload}
                                onClick={() => { if (source) setCommissionSource(source) }}
                                className={`${buttonClass} h-9 shrink-0 !py-0 !bg-[#3c8527] hover:!bg-[#4ea632] !text-white`}
                            >
                                <Icon icon="pixelarticons:box" aria-hidden="true" />
                                {t.commission}
                                {model.orderModelType && <FigureKitPrice modelType={model.orderModelType} current={current} />}
                            </button>
                        </> : <FigureCommissionComingSoon current={current} />
                    )}
                    {production.active && <Link to="/figure/manage" className={buttonClass}>{t.backToManagement}</Link>}
                </div>
            </header>
            {!hasVerifiedSource && (
                <div
                    id={downloadLicenseNoticeId}
                    data-local-preview-notice="true"
                    className="shrink-0 border border-amber-400/30 bg-amber-500/10 p-3 sm:px-4 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-100/90"
                >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                        <Icon icon="pixelarticons:info-box" aria-hidden="true" className="text-base text-amber-300 shrink-0 mt-0.5 sm:mt-0" />
                        <span className="leading-relaxed">{t.localPreviewDownloadNotice}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                        <Link
                            to="/skin/collection"
                            className="inline-flex items-center justify-center gap-1.5 border border-[#84c96b]/45 bg-[#3c8527] hover:bg-[#4ea632] px-3 py-1.5 text-xs font-medium text-white transition-colors no-underline active:translate-y-px"
                        >
                            <Icon icon="pixelarticons:folder" aria-hidden="true" className="text-sm" />
                            <span>{t.chooseCollection}</span>
                        </Link>
                        <Link
                            to="/skin/"
                            className="inline-flex items-center justify-center gap-1.5 border border-white/20 bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-white transition-colors no-underline active:translate-y-px"
                        >
                            <Icon icon="pixelarticons:search" aria-hidden="true" className="text-sm" />
                            <span>{t.discoverSkins}</span>
                        </Link>
                    </div>
                </div>
            )}
            {hasDownloaded && !production.active && !isPro && !proPromptDismissed && (
                <div className="shrink-0 border border-[#a6df7a]/25 bg-gradient-to-r from-[#a6df7a]/12 via-[#a6df7a]/5 to-transparent p-3 sm:px-4 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs backdrop-blur-sm relative">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Icon icon="pixelarticons:crown" className="text-base text-[#a6df7a] shrink-0 animate-pulse" />
                        <span className="text-white/85 leading-relaxed">
                            {t.proSupportPrompt}
                        </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
                        <Link
                            to="/pro"
                            className="inline-flex items-center gap-1 border border-[#a6df7a]/40 bg-[#a6df7a]/15 hover:bg-[#a6df7a]/25 px-3 py-1.5 text-xs font-medium text-[#a6df7a] hover:text-[#c4f09e] transition-all no-underline shadow-[0_0_10px_rgba(166,223,122,0.1)] active:translate-y-px"
                        >
                            <span>{t.proSupportAction}</span>
                            <Icon icon="pixelarticons:chevron-right" className="text-xs" />
                        </Link>
                        <button
                            type="button"
                            onClick={dismissProPrompt}
                            className="text-white/40 hover:text-white p-1 cursor-pointer transition-colors bg-transparent border-none inline-flex items-center justify-center"
                            aria-label={t.dismissProPrompt}
                            title={t.dismissProPrompt}
                        >
                            <Icon icon="pixelarticons:close" className="text-xs" />
                        </button>
                    </div>
                </div>
            )}
            {showHeadSymmetryWarning && headSymmetry && (
                <HeadSymmetryWarning
                    report={headSymmetry}
                    current={current}
                    editState={{ textureUrl, name, passedLogId: source?.id, isPublic: source?.isPublic }}
                    onViewDetails={openSymmetryDetails}
                    onIgnore={ignoreSymmetryWarning}
                />
            )}
            {importFailure && (
                <div id={workspaceImportErrorId} role="alert" className="flex flex-wrap items-center gap-3 border border-red-400/25 bg-red-400/10 p-3 text-xs text-red-200 shrink-0">
                    <span className="flex-1">{importFailure === 'fileTooLarge' ? current.collection.fileTooLarge : t.invalidSkin}</span>
                </div>
            )}
            {failure && <div role="alert" className="flex flex-wrap items-center gap-3 border border-red-400/25 bg-red-400/10 p-3 text-xs text-red-200 shrink-0"><span className="flex-1">{t[failure]}</span>{textureUrl && !busy && <button type="button" className={buttonClass} onClick={production.active ? production.retry : () => setRetry(value => value + 1)}>{t.retry}</button>}</div>}
            {busy && <div role="status" className="shrink-0"><div className="flex justify-between text-xs text-white/60 mb-2"><span>{busyLabel || t.generating}</span><span>{progress}%</span></div><div role="progressbar" aria-label={busyLabel || t.generating} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-1 bg-white/10"><div className="h-full bg-[#4ea632] transition-[width]" style={{ width: `${progress}%` }} /></div></div>}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0 lg:min-h-[430px] max-lg:flex-none">
                <section className="flex flex-col min-h-0 border border-white/10 bg-[#101510]/75">
                    <div className="flex items-center justify-between gap-3 p-3 border-b border-white/10 text-sm">
                        <h3 className="m-0 shrink-0 text-sm">{t.model}</h3>
                        <div className="flex min-w-0 items-center justify-end gap-1.5 text-[11px] text-white/55">
                            <span className="shrink-0">{t.source}:</span>
                            {source ? <Link to={figureSourcePath(source.id)} title={source.name || t.unnamedSkin} className="truncate text-[#84c96b] underline underline-offset-2">{source.name || t.unnamedSkin}</Link>
                                : isLocalImport ? (
                                    <span className="flex min-w-0 items-center gap-1.5 text-white/80">
                                        <span className="shrink-0 border border-[#84c96b]/35 bg-[#3c8527]/20 px-1.5 py-0.5 text-[10px] text-[#a6df7a]">
                                            {t.localPngSource}
                                        </span>
                                        {name && (
                                            <span className="flex min-w-0 whitespace-nowrap text-white/75">
                                                <span className="overflow-hidden text-ellipsis">{name}</span>.png
                                            </span>
                                        )}
                                    </span>
                                ) : <Link to="/skin/collection" className="truncate underline underline-offset-2" title={t.sourceUnavailable}>{t.sourceUnavailable}</Link>}
                        </div>
                    </div>
                    <div className="relative flex-1 min-h-[320px] lg:min-h-[240px] bg-[radial-gradient(ellipse_at_center,#263323_0%,#111711_75%)]">
                        {output ? <><FigurePreview modelType={output.modelType} parts={output.parts} isSlim={output.isSlim} assemblyLabels={t.assembly} partLabels={t.parts} onError={onPreviewError} />{previewFailed && <p className="absolute inset-x-4 bottom-3 text-xs bg-black/70 p-3">{hasVerifiedSource ? t.previewFailed : t.previewFailedNoDownload}</p>}</> : <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center text-white/35"><Icon icon="pixelarticons:box" className={`text-5xl ${busy ? 'animate-pulse' : ''}`} /><p className="text-sm m-0">{busy ? t.generating : t.empty}</p></div>}
                        {!production.active && <Link to="/skin/edit" state={{ textureUrl, name, passedLogId: source?.id, isPublic: source?.isPublic }} className={`${buttonClass} absolute left-3 top-3 z-10 !py-1.5 !bg-black/50`}><Icon icon="pixelarticons:edit" />{current.nav.edit}</Link>}
                    </div>
                    {output && <div className="p-3 border-t border-white/10"><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{output.parts.map(part => <button type="button" key={part.id} disabled={!canDownload} aria-describedby={!hasVerifiedSource ? downloadLicenseNoticeId : undefined} title={!hasVerifiedSource ? t.localPreviewDownloadNotice : undefined} onClick={() => requestDownload({ kind: 'part', id: part.id })} className={`${buttonClass} !px-2`} aria-label={`${partLabel(part.id)} STL`}><Icon icon="pixelarticons:download" className="shrink-0" /><span>{partLabel(part.id)}<span className="block text-[9px] text-white/35 mt-0.5">STL</span></span></button>)}</div></div>}
                </section>
                <section className="flex flex-col min-h-0 border border-white/10 bg-[#151515]/80">
                    <div className="p-3 border-b border-white/10"><h3 className="m-0 text-sm">{t.stickers}</h3></div>
                    <div onContextMenu={event => event.preventDefault()} className="relative flex-1 min-h-[400px] lg:min-h-0 lg:[contain:size] overflow-auto p-4 flex items-center justify-center bg-[#222] select-none [-webkit-touch-callout:none]">
                        {output ? <div className="h-full max-h-full aspect-[210/297] max-w-full shadow-[0_4px_25px_#0006]"><img src={output.previewStickerUrl || output.stickerUrl} alt={t.stickerAlt} draggable={false} onDragStart={event => event.preventDefault()} className="block w-full h-full object-contain bg-white" /></div> : <div className="text-center text-white/30 p-8"><Icon icon="pixelarticons:note" className="text-5xl mx-auto mb-4" /><p className="text-sm">{busy ? t.generating : t.stickerEmpty}</p></div>}
                    </div>
                    <div className="p-3 border-t border-white/10"><div className="flex flex-wrap gap-2"><button type="button" disabled={!canDownload} aria-describedby={!hasVerifiedSource ? downloadLicenseNoticeId : undefined} title={!hasVerifiedSource ? t.localPreviewDownloadNotice : undefined} onClick={() => requestDownload({ kind: 'cutter' })} className={`${buttonClass} flex-1`}><Icon icon="pixelarticons:download" />{t.exportSvg}</button><button type="button" disabled={!canDownload} aria-describedby={!hasVerifiedSource ? downloadLicenseNoticeId : undefined} title={!hasVerifiedSource ? t.localPreviewDownloadNotice : undefined} onClick={() => requestDownload({ kind: 'sticker' })} className={`${buttonClass} flex-1`}><Icon icon="pixelarticons:download" />{t.downloadSticker}</button></div></div>
                </section>
            </div>
        </div>
        <div className="shrink-0">
            <Footer current={current} />
        </div>
        {hasVerifiedSource && pendingDownload && pendingDownload.output === output && !busy && <FigureDownloadDialog current={current} onClose={closeDownload} onDownload={completeDownload} />}
        {canCommission && model.orderModelType && commissionSource && commissionSource === source && canDownload && <Suspense fallback={null}><FigureCommissionDialog key={model.id} current={current} source={commissionSource} model={{ ...model, orderModelType: model.orderModelType }} onClose={closeCommission} /></Suspense>}
        {showHeadSymmetryModal && headSymmetry && (
            <Suspense fallback={null}>
                <HeadSymmetryModal
                    report={headSymmetry}
                    current={current}
                    editState={{ textureUrl, name, passedLogId: source?.id, isPublic: source?.isPublic }}
                    onClose={closeSymmetryDetails}
                    onIgnore={ignoreSymmetryWarning}
                />
            </Suspense>
        )}
    </PageContainer>
}

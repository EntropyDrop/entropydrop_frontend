import { useSkinLicensePolicy } from '../hooks/useSkinLicensePolicy'
import { GeneratedLicenseCard } from '../components/GeneratedLicenseCard'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { request } from '../utils/httpClient'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useAuthSession } from '../hooks/useAuthSession'
import { PageContainer } from '../components/PageContainer';
import { Footer } from '../components/Footer';
import { useState, useEffect, useRef, useCallback, useLayoutEffect, useEffectEvent, lazy, Suspense } from 'react'
import { Icon } from '@iconify/react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { getGoogleSignInLocale, type LangData } from '../constants/lang'
import { SEO } from '../components/SEO'
import { Skin2D } from '../components/utils'
import { LoadingSpinner } from '../components/LoadingPlaceholder'
import { motion, AnimatePresence } from 'framer-motion'
import { lazyPreview } from '../components/lazyPreview'
import { ConfirmModal } from '../components/ConfirmModal'
import type { GenerationLogItem } from '../types/log'
import { showError } from '../utils/alert'
import { apiFetch, apiResponseJson } from '../utils/api'
import { formatDate } from '../utils/date'
import { generationModelLabel, generationModelParams, preferredGenerationModel, resolveGenerationModel, type GenerationModelOption } from '../utils/generationModels'

const MCModal = lazyPreview(() => import('../components/MCModal').then(m => m.MCModal))
const GoogleSignInButton = lazy(() => import('../components/GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))

interface GeneratePageProps {
    current: LangData
}

interface QueueStatusData {
    queued_count: number;
    processing_count: number;
    total_queue_count: number;
}

const max_seed = 100000000;
const GENERATION_IMAGE_SIZE = 768;
const MAX_GENERATION_IMAGE_BYTES = 480 * 1024;
const INITIAL_JPEG_QUALITY = 0.82;
const MIN_JPEG_QUALITY = 0.1;
const JPEG_QUALITY_STEP = 0.08;

async function encodeGenerationImage(
    canvas: HTMLCanvasElement,
    filename: string
): Promise<{ file: File; quality: number }> {
    let quality = INITIAL_JPEG_QUALITY;

    while (true) {
        const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((result) => {
                if (result) {
                    resolve(result);
                } else {
                    reject(new Error('Failed to encode image as JPEG'));
                }
            }, 'image/jpeg', quality);
        });

        if (blob.size <= MAX_GENERATION_IMAGE_BYTES) {
            return {
                file: new File([blob], filename, {
                    type: 'image/jpeg',
                    lastModified: Date.now()
                }),
                quality
            };
        }

        if (quality <= MIN_JPEG_QUALITY) {
            throw new Error('Unable to compress image below the upload limit');
        }

        quality = Math.max(
            MIN_JPEG_QUALITY,
            Number((quality - JPEG_QUALITY_STEP).toFixed(2))
        );
    }
}

type Reference = {
    file: File | null
    preview: string | null
    parent: string | null
    type: 'source' | 'intermediate' | null
    private: boolean
    pending: boolean
}
const emptyReference: Reference = { file: null, preview: null, parent: null, type: null, private: false, pending: false }

async function prepareReference(blob: Blob, filename: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const url = URL.createObjectURL(blob)
    try {
        const img = new Image()
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve()
            img.onerror = () => reject(new Error('Invalid reference image'))
            img.src = url
        })
        signal.throwIfAborted()
        const skin = img.width === 64 && (img.height === 64 || img.height === 32)
        const source = skin ? await Skin2D(url, { cuteMode: false }) : img
        signal.throwIfAborted()
        const canvas = document.createElement('canvas')
        const size = GENERATION_IMAGE_SIZE
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas unavailable')
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, size, size)
        const scale = size / Math.max(img.width, img.height)
        const width = skin ? size : img.width * scale
        const height = skin ? size : img.height * scale
        ctx.drawImage(source, (size - width) / 2, (size - height) / 2, width, height)
        const name = filename.replace(/\.[^/.]+$/, '') + (skin ? '_rendered.jpg' : '.jpg')
        const encoded = await encodeGenerationImage(canvas, name)
        signal.throwIfAborted()
        return { file: encoded.file, preview: canvas.toDataURL('image/jpeg', encoded.quality) }
    } finally {
        URL.revokeObjectURL(url)
    }
}

type GenMode = 'aigc_image_to_skin' | 'aigc_text_to_skin' | 'aigc_image_edit_to_skin'
export function GeneratePage({ current }: GeneratePageProps) {
    const authSession = useAuthSession();
    const navigate = useNavigate()
    const location = useLocation()
    const [genMode, setGenMode] = useState<GenMode>('aigc_image_to_skin')
    const [selectedModelVersion, setSelectedModelVersion] = useState<string>('unknown')
    const [modelOptions, setModelOptions] = useState<Record<string, GenerationModelOption>>({})
    const [modelMaintenanceStates, setModelMaintenanceStates] = useState<Record<string, boolean>>({})
    const [isGenerating, setIsGenerating] = useState(false)
    const [isPrivate, setIsPrivate] = useState(false)
    const { user: currentUser, refresh: refreshCurrentUser } = useCurrentUser()
    const isPro = currentUser?.is_pro === true
    const modelVersion = resolveGenerationModel(selectedModelVersion, modelOptions, isPro, modelMaintenanceStates)
    const [prompt, setPrompt] = useState('')
    const imageRequests = useLatestRequest()
    const [reference, setReference] = useState(emptyReference)
    const { file: imageFile, preview: imagePreviewUrl, parent: sourceId, type: editSourceType } = reference
    const isSourcePrivate = reference.private
    const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false)
    const modelDropdownRef = useRef<HTMLDivElement>(null)

    const [history, setHistory] = useState<GenerationLogItem[]>([])
    const [totalPages, setTotalPages] = useState(0)
    const [selectedHistory, setSelectedHistory] = useState<GenerationLogItem>()
    const [seed, setSeed] = useState<number>()
    const [nStep, setNStep] = useState<number | undefined>(100)
    const [guidance, setGuidance] = useState<number | undefined>(4)
    const [submittedIds, setSubmittedIds] = useState<string[]>([])
    const isTextToSkinEnabled = currentUser?.text_to_skin_enabled !== false
    const isImageToSkinEnabled = currentUser?.image_to_skin_enabled !== false
    const isImageEditToSkinEnabled = currentUser?.image_edit_to_skin_enabled !== false
    const [infoModal, setInfoModal] = useState<{ isOpen: boolean; title: string; message: string; type?: 'info' | 'error' | 'success' }>({ isOpen: false, title: '', message: '' })
    const [isHistoryLoading, setIsHistoryLoading] = useState(false)
    const [isAdvancedOpen, setIsAdvancedOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024)
    const hasLocalReference = genMode !== 'aigc_text_to_skin' && !sourceId && imageFile !== null
    const licensePolicy = useSkinLicensePolicy({ operation: 'generate', parentId: sourceId,
        sourceRights: hasLocalReference ? 'external' : undefined, isPublic: !isPrivate })
    const effectiveLicense = licensePolicy.code
    useEffect(() => {
        if (sourceId && licensePolicy.policy) {
            const parentPrivate = licensePolicy.policy.parent_is_private
            setIsPrivate(parentPrivate)
            setReference(previous => previous.parent === sourceId ? { ...previous, private: parentPrivate } : previous)
        }
    }, [sourceId, licensePolicy.policy])
    const queueRequests = useLatestRequest()
    const queueKey = `${authSession ?? ''}:${genMode}:${modelVersion}`
    const [queueStatusSnapshot, setQueueStatusSnapshot] = useState<{ key: string; data: QueueStatusData } | null>(null)
    const queueStatus = queueStatusSnapshot?.key === queueKey ? queueStatusSnapshot.data : null

    const fetchQueueStatus = useCallback(async (overrideModel?: string) => {
        const currentModel = overrideModel ?? modelVersion
        if (!authSession || !currentModel || currentModel === 'unknown') {
            queueRequests.cancel()
            return
        }
        const ticket = queueRequests.begin()
        const requestKey = `${authSession}:${genMode}:${currentModel}`
        try {
            const params = generationModelParams(currentModel, modelOptions)
            params.delete('pricing_tier') // Both options share the same model queue.
            if (genMode) {
                params.append('mode', genMode)
            }
            const res = await apiFetch(`/api/generate/queue_status?${params.toString()}`, {
                signal: ticket.signal,
                skipGlobalError: true,
            })
            if (res.ok && ticket.isCurrent()) {
                const data: QueueStatusData = await apiResponseJson(res)
                if (ticket.isCurrent()) {
                    setQueueStatusSnapshot({ key: requestKey, data })
                }
            }
        } catch {
            // Ignore queue status error
        }
    }, [authSession, modelVersion, modelOptions, genMode, queueRequests])

    useEffect(() => {
        if (!authSession || !modelVersion || modelVersion === 'unknown') {
            queueRequests.cancel()
            return
        }
        void fetchQueueStatus(modelVersion)
        const timer = setInterval(() => {
            void fetchQueueStatus(modelVersion)
        }, 30000)
        return () => {
            clearInterval(timer)
            queueRequests.cancel()
        }
    }, [authSession, modelVersion, genMode, fetchQueueStatus, queueRequests])

    const [queueToast, setQueueToast] = useState<{ message: string; isProUser: boolean } | null>(null)
    const queueToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const getQueueItemHint = (item: GenerationLogItem) => {
        const count = item.queue_position || 0
        const waitingText = count === 1 && current.generate.queueStatusWaitingSingle
            ? current.generate.queueStatusWaitingSingle
            : current.generate.queueStatusWaiting.replace('{count}', String(count))
        const proHint = isPro ? current.generate.queueProActiveHint : current.generate.queueProUpgradeHint
        const separator = current.fontClass.includes('hans') ? '，' : ', '
        return `${waitingText}${separator}${proHint}`
    }

    const showQueueHint = (item: GenerationLogItem) => {
        const message = getQueueItemHint(item)
        if (queueToastTimerRef.current) {
            clearTimeout(queueToastTimerRef.current)
        }
        setQueueToast({ message, isProUser: !!isPro })
        queueToastTimerRef.current = setTimeout(() => {
            setQueueToast(null)
        }, 4000)
    }

    useEffect(() => {
        return () => {
            if (queueToastTimerRef.current) {
                clearTimeout(queueToastTimerRef.current)
            }
        }
    }, [])

    const renderQueueStatusText = () => {
        if (!queueStatus || queueStatus.queued_count <= 0) return null
        if (queueStatus.queued_count === 1 && current.generate.queueStatusWaitingSingle) {
            return current.generate.queueStatusWaitingSingle
        }
        return current.generate.queueStatusWaiting.replace('{count}', String(queueStatus.queued_count))
    }

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (modelDropdownRef.current && !modelDropdownRef.current.contains(event.target as Node)) {
                setIsModelDropdownOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const clearReference = useCallback(() => {
        imageRequests.cancel()
        setReference(emptyReference)
        setIsPrivate(false)
    }, [imageRequests])

    const loadReference = useCallback(async (input: string | File, initial: Reference, failure: string) => {
        const ticket = imageRequests.begin()
        setReference({ ...initial, pending: true })
        try {
            let blob: Blob
            let name: string
            if (typeof input === 'string') {
                const response = await request(input, { signal: ticket.signal, skipGlobalError: true })
                if (!response.ok) throw new Error('Image unavailable')
                blob = await response.blob()
                name = input.split(/[?#]/)[0].split('/').pop() || 'source.jpg'
            } else {
                blob = input
                name = input.name
            }
            const prepared = await prepareReference(blob, name, ticket.signal)
            if (ticket.isCurrent()) setReference(previous => ({ ...previous, ...prepared, pending: false }))
        } catch {
            if (!ticket.isCurrent()) return
            setReference(previous => ({ ...previous, pending: false }))
            showError(failure)
        }
    }, [imageRequests])

    const importSource = useEffectEvent(() => {
        const source = location.state
        if (source?.sourceImage && source.mode === 'aigc_image_edit_to_skin') {
            setGenMode(source.mode)
            setIsPrivate(source.isPublic === false)
            void loadReference(source.sourceImage, {
                ...emptyReference, parent: source.sourceId || null, type: source.sourceType || null,
                preview: source.sourceImage, private: source.isPublic === false,
            }, current.common.requestFailed)
        }
    })
    useLayoutEffect(() => {
        clearReference()
        if (authSession) importSource()
        return () => imageRequests.cancel()
    }, [location.state, authSession, clearReference, imageRequests])

    const [modelsConfig, setModelsConfig] = useState<Record<string, string[]>>({})
    const [modelCosts, setModelCosts] = useState<Record<string, number>>({})
    const [modelProStates, setModelProStates] = useState<Record<string, boolean>>({})

    const generationCreditCost = modelCosts[modelVersion] ?? null
    const fetchModels = async (signal: AbortSignal) => {
        try {
            const response = await apiFetch('/api/models', { signal })
            if (response.ok) {
                const data = await apiResponseJson(response)
                
                const textOptions: GenerationModelOption[] = []
                for (const base of data.text_to_image_models || []) {
                    for (const lora of data.image_to_skin_models || []) {
                        textOptions.push({ id: `${base} + ${lora}`, model_version: lora, aux_model_version: base })
                    }
                }

                const editOptions: GenerationModelOption[] = []
                for (const base of data.image_edit_models || []) {
                    for (const lora of data.image_to_skin_models || []) {
                        editOptions.push({ id: `${base} + ${lora}`, model_version: lora, aux_model_version: base })
                    }
                }

                const imageOptions: GenerationModelOption[] = data.image_to_skin_options
                    || (data.image_to_skin_models || []).map((model: string) => ({ id: model, model_version: model }))
                const textToSkinOptions: GenerationModelOption[] = data.text_to_skin_options || textOptions
                const imageEditToSkinOptions: GenerationModelOption[] = data.image_edit_to_skin_options || editOptions
                const allOptions = [...imageOptions, ...textToSkinOptions, ...imageEditToSkinOptions]
                const options = Object.fromEntries(allOptions.map(option => [option.id, option]))
                const imageToSkin = imageOptions.map(option => option.id)
                const textToSkin = textToSkinOptions.map(option => option.id)
                const imageEditToSkin = imageEditToSkinOptions.map(option => option.id)

                const formattedConfig = {
                    aigc_text_to_skin: textToSkin,
                    aigc_image_edit_to_skin: imageEditToSkin,
                    aigc_image_to_skin: imageToSkin
                }

                // Fetch credit costs for all unique models in parallel
                const allUniqueModels = Array.from(new Set([
                    ...textToSkin,
                    ...imageEditToSkin,
                    ...imageToSkin
                ]))
                
                const costs: Record<string, number> = {}
                const proStates: Record<string, boolean> = Object.fromEntries(
                    allOptions.map(option => [option.id, option.pricing_tier === 'pro'])
                )
                const maintenanceStates: Record<string, boolean> = {}
                await Promise.all(
                    allUniqueModels.map(async (m) => {
                        try {
                            const url = `/api/generation_credit_cost?${generationModelParams(m, options)}`
                            const res = await apiFetch(url, { signal, skipGlobalError: true })
                            if (res.ok) {
                                const costData = await apiResponseJson(res)
                                costs[m] = costData.credits
                                proStates[m] = !!costData.is_pro
                                maintenanceStates[m] = !!costData.under_maintenance
                            }
                        } catch (e) {
                            console.error(`Failed to fetch cost for ${m}`, e)
                        }
                    })
                )
                if (signal.aborted) return
                setModelCosts(costs)
                setModelProStates(proStates)
                setModelMaintenanceStates(maintenanceStates)
                setModelOptions(options)
                // A model may become Pro-only between loading the catalog and its prices.
                setModelsConfig(Object.fromEntries(Object.entries(formattedConfig).map(([mode, ids]) => [
                    mode, ids.filter(id => options[id]?.pricing_tier !== 'standard' || !proStates[id])
                ])))
            }
        } catch (e) {
            console.error('Failed to fetch models', e)
        }
    }

    const [currentPage, setCurrentPage] = useState(1)
    const [prevAuthSession, setPrevAuthSession] = useState(authSession)
    if (prevAuthSession !== authSession) {
        setPrevAuthSession(authSession)
        setCurrentPage(1)
        setTotalPages(0)
        setQueueStatusSnapshot(null)
    }

    useEffect(() => {
        const controller = new AbortController()
        setHistory([])
        setSubmittedIds([])
        setSelectedHistory(undefined)
        setModelCosts({})
        setModelsConfig({})
        setSelectedModelVersion('unknown')
        queueRequests.cancel()
        if (authSession) void fetchModels(controller.signal)
        return () => controller.abort()
    }, [authSession, queueRequests])

    useEffect(() => {
        if (!authSession || !modelVersion || modelVersion === 'unknown' || generationCreditCost !== null) return
        const controller = new AbortController()
        const model = modelVersion
        const retry = async () => {
            const response = await apiFetch(`/api/generation_credit_cost?${generationModelParams(model, modelOptions)}`,
                { signal: controller.signal })
            if (!response.ok) return
            const data = await apiResponseJson(response)
            if (controller.signal.aborted) return
            setModelCosts(prev => ({ ...prev, [model]: data.credits }))
            setModelProStates(prev => ({ ...prev, [model]: !!data.is_pro }))
            setModelMaintenanceStates(prev => ({ ...prev, [model]: !!data.under_maintenance }))
        }
        void retry().catch(error => {
            if (!controller.signal.aborted) console.error('Failed to fetch generation credit cost', error)
        })
        return () => controller.abort()
    }, [authSession, modelVersion, generationCreditCost, modelOptions])

    useEffect(() => {
        const options = modelsConfig[genMode] ?? []
        setSelectedModelVersion(previous => options.includes(previous) && !modelMaintenanceStates[previous]
            ? previous : preferredGenerationModel(options, modelMaintenanceStates))
    }, [genMode, modelsConfig, modelMaintenanceStates])

    const itemsPerPage = 6

    const historyRequestRef = useRef<AbortController | null>(null)
    const historyRendersRef = useRef(new Map<string, string>())
    useEffect(() => {
        historyRendersRef.current.clear()
        return () => historyRequestRef.current?.abort()
    }, [authSession])

    const fetchHistory = useCallback(async (page: number) => {
        historyRequestRef.current?.abort()
        const controller = new AbortController()
        historyRequestRef.current = controller
        setIsHistoryLoading(true)
        try {
            const response = await apiFetch(`/api/history?page=${page}&page_size=${itemsPerPage}`, { signal: controller.signal })
            if (response.ok) {
                const data = await apiResponseJson(response)
                if (controller.signal.aborted) return
                const mappedItems = data.items.map((item: GenerationLogItem) => ({
                    ...item, result_render_2d: historyRendersRef.current.get(item.result) || '',
                }))

                setHistory(mappedItems)
                setTotalPages(data.total_pages)
                setCurrentPage(data.page)

                mappedItems.forEach(async (item: GenerationLogItem) => {
                    if (item.status && item.status !== 'success') return; // Skip if processing or pending
                    if (item.result_render_2d) return; // Skip if already loaded
                    if (!item.result) return;
                    try {
                        const render = (await Skin2D(item.result)).toDataURL('image/png')
                        if (controller.signal.aborted) return
                        historyRendersRef.current.set(item.result, render)
                        setHistory(prev => prev.map(p => p.id === item.id ? { ...p, result_render_2d: render } : p))
                    } catch (e) {
                        console.error('Failed to render 2D skin for item:', item.id, e)
                    }
                })
            } else {
                const errorData = await apiResponseJson(response).catch(() => ({ detail: `Error: ${response.status}` }))
                console.error('History API error:', errorData)
            }
        } catch (e) {
            if (!controller.signal.aborted) console.error('Failed to fetch history', e)
        } finally {
            if (!controller.signal.aborted) setIsHistoryLoading(false)
        }
    }, [itemsPerPage])

    useEffect(() => {
        if (authSession) {
            fetchHistory(currentPage)
        }
    }, [authSession, currentPage, fetchHistory])

    const hasActiveTask = history.some(item => ['pending', 'processing', 'pending_skin', 'processing_skin'].includes(item.status || ''))

    useEffect(() => {
        if (hasActiveTask && authSession) {
            const timer = setInterval(() => {
                fetchHistory(currentPage)
            }, 30000)
            return () => clearInterval(timer)
        }
    }, [authSession, hasActiveTask, currentPage, fetchHistory])

    // The visible history page can change before a submitted task finishes.
    const settleTask = useEffectEvent((item: GenerationLogItem) => {
        if (!submittedIds.includes(item.id) || (item.status !== 'success' && item.status !== 'failed')) return
        setSubmittedIds(ids => ids.filter(id => id !== item.id))
        if (item.status === 'failed') showError(current.generate.generationFailed + (item.error_msg || 'Unknown Error'))
        else if (item.id === submittedIds.at(-1)) setSelectedHistory(previous => previous ?? item)
    })
    useEffect(() => {
        if (!authSession || !submittedIds.length) return
        const visible = new Map(history.map(item => [item.id, item]))
        for (const id of submittedIds) {
            const item = visible.get(id)
            if (item) settleTask(item)
        }
    }, [history, submittedIds, authSession])

    const pollMissing = useEffectEvent(async (signal: AbortSignal) => {
        for (const id of submittedIds) {
            if (signal.aborted) return
            if (history.some(item => item.id === id)) continue
            try {
                const response = await apiFetch(`/api/logs/${id}`, { signal, skipGlobalError: true })
                if (response.ok) {
                    const task = await apiResponseJson(response)
                    if (!signal.aborted && task.id === id) settleTask(task)
                } else if (!signal.aborted && (response.status === 403 || response.status === 404)) {
                    setSubmittedIds(ids => ids.filter(value => value !== id))
                }
            } catch {
                // Retry transient failures on the next tick.
            }
        }
    })
    const hasSubmittedTasks = submittedIds.length > 0
    useEffect(() => {
        if (!authSession || !hasSubmittedTasks) return
        const controller = new AbortController()
        let busy = false
        const timer = setInterval(async () => {
            if (busy) return
            busy = true
            try { await pollMissing(controller.signal) } finally { busy = false }
        }, 30_000)
        return () => { clearInterval(timer); controller.abort() }
    }, [authSession, hasSubmittedTasks])

    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (isGenerating) {
                e.preventDefault()
                e.returnValue = ''
            }
        }
        window.addEventListener('beforeunload', handleBeforeUnload)
        return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }, [isGenerating])

    const handleGenerate = async () => {
        if (isGenerating || reference.pending || generationCreditCost === null || modelVersion === 'unknown' || !modelVersion || !licensePolicy.ready) return

        const isModelMaintenance = modelMaintenanceStates[modelVersion]
        if (isModelMaintenance) {
            setInfoModal({
                isOpen: true,
                title: current.generate.modelUnderMaintenanceTitle,
                message: current.generate.modelUnderMaintenanceMsg,
                type: 'info'
            })
            return
        }

        const isModelPro = modelProStates[modelVersion]
        if (isModelPro && !isPro) {
            setInfoModal({
                isOpen: true,
                title: current.generate.proModelTitle,
                message: current.generate.proModelDesc,
                type: 'info'
            })
            return
        }

        if (genMode === 'aigc_text_to_skin' && !isTextToSkinEnabled) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.monitor.systemMaintenanceMsg, type: 'info' })
            return
        }

        if (genMode === 'aigc_image_to_skin' && !isImageToSkinEnabled) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.monitor.systemMaintenanceMsg, type: 'info' })
            return
        }

        if (genMode === 'aigc_image_edit_to_skin' && !isImageEditToSkinEnabled) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.monitor.systemMaintenanceMsg, type: 'info' })
            return
        }

        if ((genMode === 'aigc_image_to_skin' || genMode === 'aigc_image_edit_to_skin') && !imageFile) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.generate.pleaseUploadImage, type: 'info' })
            return
        }

        if (imageFile && imageFile.size > MAX_GENERATION_IMAGE_BYTES) {
            showError(current.generate.fileTooLarge)
            return
        }

        if ((genMode === 'aigc_text_to_skin' || genMode === 'aigc_image_edit_to_skin') && !prompt.trim()) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.generate.pleaseEnterDesc, type: 'info' })
            return
        }

        if (guidance !== undefined && (guidance < 0.1 || guidance > 15)) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.generate.guidanceWarning, type: 'info' })
            return
        }

        if (nStep !== undefined && (nStep < 20 || nStep > 120)) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.generate.stepsWarning, type: 'info' })
            return
        }
        if (seed !== undefined && (seed < 0 || seed > max_seed)) {
            setInfoModal({ isOpen: true, title: current.generate.notice, message: current.generate.seedWarning, type: 'info' })
            return
        }

        const newSeed = seed ?? Math.floor(Math.random() * max_seed)

        setIsGenerating(true)
        // setShowResult removed



        try {
            const formData = new FormData()
            if (genMode === 'aigc_image_to_skin' || genMode === 'aigc_image_edit_to_skin') {
                formData.append('file', imageFile!)
            }
            if (prompt) {
                formData.append('prompt', prompt)
            }
            formData.append('mode', genMode)
            formData.append('is_public', String(!isPrivate))
            formData.append('public_license_consent', String(!isPrivate))
            if (sourceId) {
                formData.append('parent', sourceId)
            }
            if (editSourceType) {
                formData.append('edit_source_type', editSourceType)
            }
            if (modelVersion && modelVersion !== 'unknown') {
                generationModelParams(modelVersion, modelOptions).forEach((value, key) => formData.append(key, value))
            }
            formData.append('seed', String(newSeed))
            if (nStep !== undefined) formData.append('n_step', String(nStep))
            if (guidance !== undefined) formData.append('guidance', String(guidance))

            const response = await apiFetch("/api/generate", {
                method: 'POST',
                body: formData
            })

            if (!response.ok) {
                const errorData = await apiResponseJson(response).catch(() => ({ detail: `${current.generate.serverError}: ${response.status}` }))
                throw new Error(errorData.detail || `${current.generate.serverError}: ${response.status}`)
            }

            const data = await apiResponseJson(response)
            const logId = data.id

            if (!logId) {
                throw new Error(current.generate.failedGetTaskId)
            }

            setSubmittedIds(ids => [...ids, logId])
            setIsGenerating(false) // Unlock immediately
            if (currentPage === 1) {
                fetchHistory(1) // Refresh immediately
            } else {
                setCurrentPage(1) // Switching to page 1 will trigger fetchHistory(1) automatically via useEffect
            }
            void refreshCurrentUser(true) // Refresh quota
            fetchQueueStatus() // Refresh queue status immediately
            //setInfoModal({ isOpen: true, title: current.generate.submitSuccess, message: current.generate.submitSuccessMsg, type: 'success' })

        } catch (e) {
            console.error(e)
            // setInfoModal({ isOpen: true, title: current.generate.submitFailed, message: current.generate.submitFailedMsg + e.message, type: 'error' })
            setIsGenerating(false)
        }
    }

    const selectHistory = (item: GenerationLogItem) => {
        if (['pending', 'processing', 'pending_skin', 'processing_skin'].includes(item.status ?? '')) return
        if (item.status === 'failed') {
            showError(current.generate.generationFailed + (item.error_msg || 'Unknown Error'))
            return
        }
        setSelectedHistory(item)
    }


    const handleModeChange = (mode: GenMode) => {
        if (genMode !== mode) {
            setGenMode(mode)
            setPrompt('')
            clearReference()
            setSelectedHistory(undefined)

            setSeed(undefined)
            setNStep(100)
            setGuidance(4)

            if (location.state) {
                navigate(location.pathname, { replace: true, state: {} });
            }
        }
    }



    if (!authSession) {
        return <GuestGenerateGate current={current} />
    }

    const activeTasks = history.filter(item => ['pending', 'processing', 'pending_skin', 'processing_skin'].includes(item.status || ''))
    const completedHistory = history.filter(item => !['pending', 'processing', 'pending_skin', 'processing_skin'].includes(item.status || ''))

    return (
        <PageContainer
            alignItems="items-start"
            outerClassName="max-h-dvh"
            gap="gap-3 lg:gap-6"
            overflow="overflow-y-auto custom-scrollbar"
            animate="animate-in fade-in zoom-in duration-300"
        >
            <SEO title={current.nav.generate} description={current.subtitle} />

            <div className="flex min-h-full w-full shrink-0 flex-col gap-3 lg:h-full lg:flex-row lg:gap-6">
                {/* Left: History Sidebar */}
                <div className="w-full lg:w-80 flex flex-col gap-4 order-last lg:order-first border-t lg:border-t-0 lg:border-r border-white/10 pt-4 lg:pt-0 lg:pr-6 shrink-0 h-auto lg:h-full">
                    <div className="flex items-center justify-between gap-2 shrink-0">
                        <h3 className={`text-white text-sm lg:text-lg m-0 flex items-center gap-2 opacity-80 lg:opacity-100 min-w-0 truncate ${current.fontClass}`}>
                            <Icon icon="pixelarticons:book-open" className="shrink-0" /> {current.generate.historyTitle}
                        </h3>
                        <Link
                            to="/skin/collection"
                            className={`shrink-0 px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-[#3c8527]/60 text-white/75 hover:text-white text-[10px] lg:text-xs transition-all flex items-center gap-1.5 no-underline ${current.fontClass}`}
                        >
                            <Icon icon="pixelarticons:folder" className="text-xs lg:text-sm text-[#a6df7a]" />
                            <span>{current.generate.manageSkins}</span>
                        </Link>
                    </div>

                    <div className="flex flex-col gap-3 pb-2 custom-scrollbar lg:flex-1 overflow-y-auto">
                        {history.length === 0 ? (
                            <div className="text-white flex flex-col items-center justify-center py-6 lg:py-0 lg:h-full w-full gap-3 shrink-0">
                                <div className="flex flex-col items-center gap-2 opacity-25 text-[10px]">
                                    <Icon icon="pixelarticons:notes-delete" className="text-xl lg:text-2xl" />
                                    <span className={current.fontClass}>{current.generate.historyEmpty}</span>
                                </div>
                                <Link
                                    to="/skin/"
                                    className={`px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-[#3c8527]/60 text-white/70 hover:text-white text-[10px] lg:text-xs transition-all flex items-center gap-1.5 no-underline ${current.fontClass}`}
                                >
                                    <Icon icon="pixelarticons:image-new" className="text-xs text-[#a6df7a]" />
                                    <span>{current.generate.discoverPublicSkins}</span>
                                    <Icon icon="pixelarticons:chevron-right" className="text-xs opacity-70" />
                                </Link>
                            </div>
                        ) : (
                            <>
                                {/* 1. Active Task Queue Dashboard */}
                                {activeTasks.length > 0 && (
                                    <div className="flex flex-col gap-2 shrink-0">
                                        <h4 className={`text-[10px] text-[#a6df7a] m-0 uppercase tracking-wider flex items-center gap-1.5 font-bold ${current.fontClass}`}>
                                            <span className="w-1.5 h-1.5 bg-[#a6df7a] rounded-none animate-ping" />
                                            {current.generate.activeTasksTitle}
                                        </h4>
                                        <div className="flex flex-col gap-2">
                                            {activeTasks.map(item => {
                                                let progressPercent = 10;
                                                let phaseText = '';
                                                let isQueueing = false;

                                                if (item.status === 'pending') {
                                                    progressPercent = 10;
                                                    phaseText = current.generate.statusPending;
                                                    isQueueing = true;
                                                } else if (item.status === 'processing') {
                                                    progressPercent = 25;
                                                    phaseText = current.generate.statusProcessing;
                                                } else if (item.status === 'pending_skin') {
                                                    progressPercent = 40;
                                                    phaseText = current.generate.statusPendingSkin;
                                                    isQueueing = true;
                                                } else if (item.status === 'processing_skin') {
                                                    progressPercent = 60;
                                                    phaseText = current.generate.statusProcessingSkin;
                                                }

                                                return (
                                                    <div
                                                        key={item.id}
                                                        className="p-3 bg-black/60 border border-[#3c8527]/30 hover:border-[#3c8527]/60 transition-all flex flex-col gap-2 shrink-0 w-full rounded-none animate-pixel-glow"
                                                    >
                                                        {/* Header Row: Icon + Mode & Queue Position */}
                                                        <div className="flex items-start gap-2.5">
                                                            <div className="w-10 h-10 bg-black/40 border border-white/10 flex items-center justify-center shrink-0 text-[#a6df7a]">
                                                                <Icon
                                                                    icon={isQueueing ? "pixelarticons:hourglass" : "pixelarticons:reload"}
                                                                    className={`text-xl ${isQueueing ? 'animate-pixel-blink' : 'animate-spin'}`}
                                                                    style={isQueueing ? {} : { animationDuration: '4s' }}
                                                                />
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex items-center justify-between gap-1">
                                                                    <span className={`text-[9px] text-white/50 uppercase truncate ${current.fontClass}`}>
                                                                        {item.mode === 'aigc_image_to_skin' ? current.generate.modeImageToSkin : item.mode === 'aigc_image_edit_to_skin' ? current.generate.modeImageEditToSkin : current.generate.modeTextToSkin}
                                                                    </span>
                                                                    {item.queue_position && item.queue_position > 0 ? (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                showQueueHint(item);
                                                                            }}
                                                                            className="shrink-0 px-1.5 py-0.5 bg-[#a6df7a]/15 text-[#a6df7a] border border-[#a6df7a]/30 hover:bg-[#a6df7a]/25 hover:border-[#a6df7a]/60 active:scale-95 transition-all text-[8px] font-mono font-bold leading-none uppercase cursor-pointer"
                                                                            title={getQueueItemHint(item)}
                                                                        >
                                                                            Q: #{item.queue_position}
                                                                        </button>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                showQueueHint(item);
                                                                            }}
                                                                            className="shrink-0 px-1.5 py-0.5 bg-[#a6df7a]/10 text-[#a6df7a]/85 border border-[#a6df7a]/20 hover:bg-[#a6df7a]/20 hover:border-[#a6df7a]/40 active:scale-95 transition-all text-[8px] font-mono font-bold leading-none uppercase animate-pulse cursor-pointer"
                                                                            title={getQueueItemHint(item)}
                                                                        >
                                                                            Q: {current.generate.queueReady}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                                                                    <span className={`text-[11px] font-bold text-[#a6df7a] truncate ${current.fontClass}`}>
                                                                        {phaseText}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            showQueueHint(item);
                                                                        }}
                                                                        className="shrink-0 text-[10px] text-white/50 hover:text-white/90 active:scale-95 transition-all font-mono flex items-center gap-1 bg-transparent border-none p-0 cursor-pointer group"
                                                                        title={getQueueItemHint(item)}
                                                                    >
                                                                        <Icon icon="pixelarticons:clock" className="text-[10px] text-white/40 group-hover:text-white/70" />
                                                                        <span>
                                                                            {current.generate.queueEstimatedTime.replace('{minutes}', String(2 * ((item.queue_position || 0) + 1)))}
                                                                        </span>
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Description Prompt Row */}
                                                        {item.mode !== 'aigc_image_to_skin' && (
                                                            <div className={`text-[9px] text-white/60 truncate italic px-1 ${current.fontClass}`}>
                                                                "{item.prompt || (item.mode === 'aigc_image_edit_to_skin' ? current.generate.imageUploadDesc : current.generate.noPrompt)}"
                                                            </div>
                                                        )}

                                                        {/* Retro Progress Bar */}
                                                        <div className="relative w-full h-3 bg-black/60 border border-white/10 p-[1px] flex items-center">
                                                            <div
                                                                className="h-full bg-[#3c8527] transition-all duration-1000 ease-out relative overflow-hidden flex items-center justify-end pr-1"
                                                                style={{ width: `${progressPercent}%` }}
                                                            >
                                                                <div className="absolute inset-0 animate-retro-stripe opacity-25" />
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <Link
                                            to="/skin/"
                                            className={`px-2.5 py-2 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-[#3c8527]/60 text-white/75 hover:text-white text-[10px] transition-all flex items-center justify-between gap-2 no-underline group ${current.fontClass}`}
                                        >
                                            <span className="flex items-center gap-1.5 min-w-0">
                                                <Icon icon="pixelarticons:image-new" className="text-xs text-[#a6df7a] shrink-0" />
                                                <span className="truncate">{current.generate.discoverWhileWaiting}</span>
                                            </span>
                                            <Icon icon="pixelarticons:chevron-right" className="text-xs text-white/50 group-hover:text-white shrink-0" />
                                        </Link>
                                    </div>
                                )}

                                {/* 2. Completed History */}
                                {completedHistory.length > 0 && (
                                    <div className="flex flex-col gap-2 shrink-0">
                                        {activeTasks.length > 0 && (
                                            <h4 className={`text-[10px] text-white/30 m-0 uppercase tracking-wider flex items-center gap-1.5 font-bold mt-2 ${current.fontClass}`}>
                                                <Icon icon="pixelarticons:book-open" className="text-xs" />
                                                {current.generate.completedHistoryTitle}
                                            </h4>
                                        )}
                                        <div className="flex flex-col gap-3">
                                            {completedHistory.map(item => (
                                                <div
                                                    key={item.id}
                                                    onClick={() => selectHistory(item)}
                                                    className="group p-2 bg-white/5 border border-transparent hover:border-green-500/30 hover:bg-white/10 cursor-pointer transition-all flex gap-3 items-center shrink-0 w-full"
                                                >
                                                    <div className="w-14 h-14 lg:w-20 lg:h-20 bg-black/40 overflow-hidden shrink-0 border border-white/5 flex items-center justify-center">
                                                        {item.status === 'success' || !item.status ? (
                                                            item.result_render_2d ? (
                                                                <img
                                                                    src={item.result_render_2d}
                                                                    className="w-full h-full object-contain p-1"
                                                                    style={{ imageRendering: 'pixelated' }}
                                                                    alt="thumb"
                                                                />
                                                            ) : (
                                                                <LoadingSpinner className="w-3 h-3 border-2" />
                                                            )
                                                        ) : (
                                                            <Icon icon="pixelarticons:close" className="text-red-500 text-lg" />
                                                        )}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="text-[10px] lg:text-xs text-white/40 truncate flex justify-between">
                                                            <div className="flex items-center gap-1">
                                                                <span>{formatDate(item.timestamp, current.lang)}</span>
                                                            </div>
                                                            {item.status === 'failed' && <span className="text-red-500/80">{current.generate.statusFailed}</span>}
                                                        </div>
                                                        <div className="flex items-center gap-2 mt-1 min-w-0">
                                                            <div className={`flex-1 text-xs lg:text-sm text-white/80 truncate ${current.fontClass}`}>
                                                                {item.prompt || (item.mode === 'aigc_image_to_skin' || item.mode === 'aigc_image_edit_to_skin' ? current.generate.imageUploadDesc : current.generate.noPrompt)}
                                                            </div>
                                                            {item.license?.code === 'entropydrop-commercial-1.0' && (
                                                                <span className="shrink-0 px-1 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[7px] font-pixel-hans tracking-wider uppercase">
                                                                    {current.generate.licenseCommercialBadge}
                                                                </span>
                                                            )}
                                                            {item.license?.code === 'cc-by-nc-4.0' && (
                                                                <span className="shrink-0 px-1 py-0.5 bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[7px] font-pixel-hans tracking-wider">
                                                                    {current.generate.licenseNonCommercialBadge}
                                                                </span>
                                                            )}
                                                            {item.license?.code === 'unknown' && (
                                                                <span className="shrink-0 px-1 py-0.5 bg-orange-500/15 text-orange-300 border border-orange-500/30 text-[7px] font-pixel-hans tracking-wider uppercase">
                                                                    {current.generate.licenseUnknownBadge}
                                                                </span>
                                                            )}
                                                            {(item.pro_priority ?? item.is_pro) && (
                                                                <span className="shrink-0 px-1 bg-yellow-500/20 text-yellow-500 text-[6px] lg:text-[7px] border border-yellow-500/30 flex items-center gap-0.5">
                                                                    <Icon icon="pixelarticons:crown" className="text-[6px]" />
                                                                    {current.generate.proTag}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Pagination Controls */}
                    {totalPages > 1 && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5 shrink-0">
                            <button
                                disabled={currentPage === 1 || isHistoryLoading}
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer transition-colors"
                            >
                                <Icon icon={isHistoryLoading ? "pixelarticons:reload" : "pixelarticons:chevron-left"} className={isHistoryLoading ? "animate-spin" : ""} />
                            </button>
                            <span className={`text-white/40 text-[10px] ${current.fontClass}`}>
                                {currentPage} / {totalPages}
                            </span>
                            <button
                                disabled={currentPage === totalPages || isHistoryLoading}
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer transition-colors"
                            >
                                <Icon icon={isHistoryLoading ? "pixelarticons:reload" : "pixelarticons:chevron-right"} className={isHistoryLoading ? "animate-spin" : ""} />
                            </button>
                        </div>
                    )}
                </div>

                {/* Middle: Input Controls */}
                <div className="flex-1 flex flex-col gap-4 lg:gap-6 lg:h-full min-w-0">
                    <div className="flex flex-col gap-3 lg:gap-4 w-full">
                        <h3 className={`text-white text-xs lg:text-sm m-0 opacity-80 ${current.fontClass}`}>{current.generate.modeLabel}</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 shrink-0">
                            <button
                                onClick={() => handleModeChange('aigc_image_to_skin')}
                                className={`flex-1 py-3 px-3 flex items-center justify-center lg:justify-start gap-2 transition-all cursor-pointer border ${genMode === 'aigc_image_to_skin' ? 'bg-[#3c8527]/20 border-[#3c8527] text-white shadow-[0_0_15px_-3px_rgba(60,133,39,0.3)]' : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:border-white/20'}`}
                            >
                                <div key={genMode} className="flex items-center">
                                    <Icon icon="pixelarticons:image" className={`text-lg lg:text-xl ${genMode === 'aigc_image_to_skin' ? 'text-[#a6df7a]' : 'opacity-60'}`} />
                                </div>
                                <span className={`text-[10px] lg:text-xs font-bold ${current.fontClass}`}>Image to skin</span>
                            </button>
                            <button
                                onClick={() => handleModeChange('aigc_text_to_skin')}
                                className={`flex-1 py-3 px-3 flex items-center justify-center lg:justify-start gap-2 transition-all cursor-pointer border ${genMode === 'aigc_text_to_skin' ? 'bg-[#3c8527]/20 border-[#3c8527] text-white shadow-[0_0_15px_-3px_rgba(60,133,39,0.3)]' : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:border-white/20'}`}
                            >
                                <div key={genMode} className="flex items-center">
                                    <Icon icon="pixelarticons:notes" className={`text-lg lg:text-xl ${genMode === 'aigc_text_to_skin' ? 'text-[#a6df7a]' : 'opacity-60'}`} />
                                </div>
                                <span className={`text-[10px] lg:text-xs font-bold ${current.fontClass}`}>Text to skin</span>
                            </button>
                            <button
                                onClick={() => handleModeChange('aigc_image_edit_to_skin')}
                                className={`flex-1 py-3 px-3 flex items-center justify-center lg:justify-start gap-2 transition-all cursor-pointer border ${genMode === 'aigc_image_edit_to_skin' ? 'bg-[#3c8527]/20 border-[#3c8527] text-white shadow-[0_0_15px_-3px_rgba(60,133,39,0.3)]' : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:border-white/20'}`}
                            >
                                <div key={genMode} className="flex items-center">
                                    <Icon icon="pixelarticons:edit" className={`text-lg lg:text-xl ${genMode === 'aigc_image_edit_to_skin' ? 'text-[#a6df7a]' : 'opacity-60'}`} />
                                </div>
                                <span className={`text-[10px] lg:text-xs font-bold ${current.fontClass}`}>Image Edit to skin</span>
                            </button>
                        </div>
                    </div>

                    <div className="flex-1 flex flex-col lg:flex-row gap-4 lg:gap-4 xl:gap-6 min-h-0">
                        {/* Area 1: Upload & Prompt */}
                        <div className="w-full lg:w-60 xl:w-72 2xl:flex-1 flex flex-col gap-4 overflow-y-auto custom-scrollbar pr-1 shrink-0">
                            <div className="flex flex-col gap-4">
                                {(genMode === 'aigc_image_to_skin' || genMode === 'aigc_image_edit_to_skin') && (
                                    <div className="flex flex-col gap-3 lg:gap-4 animate-in fade-in duration-300">
                                        <h3 className={`text-white text-xs lg:text-sm m-0 opacity-60 ${current.fontClass}`}>{current.generate.uploadTitle}</h3>
                                        {sourceId ? (
                                            <div className="w-full aspect-square border-2 border-yellow-500/40 bg-yellow-500/5 flex flex-col items-center justify-center gap-2 relative overflow-hidden group">
                                                <div className="absolute top-2 right-2 z-10">
                                                    <button
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            clearReference()
                                                            navigate(location.pathname, { replace: true, state: null })
                                                        }}
                                                        className="bg-red-500 hover:bg-red-600 text-white p-1 cursor-pointer shadow-sm active:translate-y-px"
                                                        title={current.generate.unlockAndClear}
                                                    >
                                                        <Icon icon="pixelarticons:close" className="text-base" />
                                                    </button>
                                                </div>
                                                <div className="absolute top-2 left-2 z-10 px-1.5 py-0.5 bg-yellow-500/80 text-black text-[9px] font-bold flex items-center gap-1">
                                                    <Icon icon="pixelarticons:lock" className="text-xs" />
                                                    {current.generate.lockedSource}
                                                </div>
                                                <img src={imagePreviewUrl || ''} className="w-full h-full object-contain" alt="locked" />
                                                {sourceId && (
                                                    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/80 px-2 py-0.5 text-white/60 text-[8px] font-mono">
                                                        ID: {sourceId.toString().substring(0, 8).toUpperCase()}
                                                    </div>
                                                )}
                                            </div>
                                        ) : (
                                            <label
                                                className="w-full aspect-square border-2 border-dashed border-white/10 flex flex-col items-center justify-center gap-2 lg:gap-3 cursor-pointer hover:bg-white/5 transition-colors group relative overflow-hidden"
                                            >
                                                <input
                                                    type="file"
                                                    className="hidden"
                                                    accept="image/*"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0]
                                                        e.target.value = ''
                                                        if (file) void loadReference(file, emptyReference, current.generate.fileTooLarge)
                                                    }}
                                                />
                                                {imagePreviewUrl ? (
                                                    <div key="preview" className="absolute inset-0 w-full h-full overflow-hidden">
                                                        <img src={imagePreviewUrl} className="w-full h-full object-contain" alt="preview" />
                                                        <div className="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/50">
                                                            <Icon icon="pixelarticons:image-gallery" className="text-3xl text-white" />
                                                            <span className={`text-white text-[10px] mt-2 ${current.fontClass}`}>{current.generate.clickReupload}</span>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div key="upload-hint" className="flex flex-col items-center justify-center gap-2 lg:gap-3 pointer-events-none">
                                                        <Icon icon="pixelarticons:cloud-upload" className="text-3xl lg:text-4xl text-white/10 group-hover:text-white/30" />
                                                        <span className={`text-white/20 group-hover:text-white/40 text-[9px] lg:text-[10px] text-center px-4 ${current.fontClass} whitespace-pre-line`}>{current.generate.uploadHint}</span>
                                                    </div>
                                                )}
                                            </label>
                                        )}
                                    </div>
                                )}
                                {(genMode === 'aigc_text_to_skin' || genMode === 'aigc_image_edit_to_skin') && (
                                    <div className="flex flex-col gap-3 lg:gap-4 animate-in fade-in duration-300 h-full">
                                        <h3 className={`text-white text-xs lg:text-sm m-0 opacity-60 ${current.fontClass}`}>{current.generate.textTitle}</h3>
                                        <textarea
                                            value={prompt}
                                            onChange={(e) => setPrompt(e.target.value)}
                                            placeholder={genMode === 'aigc_image_edit_to_skin' ? current.generate.imageEditTextPlaceholder : current.generate.textPlaceholder}
                                            className={`w-full h-32 lg:flex-1 bg-white/5 border border-white/10 p-3 text-white text-[11px] lg:text-xs resize-none focus:outline-none focus:border-green-500/30 transition-colors ${current.fontClass}`}
                                        />
                                    </div>
                                )}
                            </div>
                        </div> {/* End Area 1 */}

                        {/* Area 2: Settings & Action */}
                        <div className="flex-1 flex flex-col gap-4 min-h-0">
                            {/* Unified Settings Card: Model Version & Advanced Settings */}
                            <div className={`bg-white/5 border border-white/10 p-4 flex flex-col gap-4 overflow-y-auto custom-scrollbar ${isAdvancedOpen ? 'flex-1 min-h-0' : 'shrink-0'}`}>
                                {/* Model Version Dropdown */}
                                <div className="flex flex-col gap-2 relative" ref={modelDropdownRef}>
                                    <span className={`text-white/60 text-[10px] ${current.fontClass}`}>
                                        {current.generate.modelVersion}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={current.generate.modelVersion}
                                        aria-expanded={isModelDropdownOpen}
                                        onClick={() => {
                                            if (modelVersion !== 'unknown' && modelVersion) {
                                                setIsModelDropdownOpen(!isModelDropdownOpen);
                                            }
                                        }}
                                        disabled={modelVersion === 'unknown' || !modelVersion}
                                        className={`w-full flex items-center justify-between bg-white/10 border border-white/10 p-2 text-white text-[11px] lg:text-xs focus:outline-none focus:border-green-500/30 transition-colors cursor-pointer text-left ${current.fontClass} disabled:opacity-50 disabled:cursor-not-allowed`}
                                    >
                                        <span className="flex items-center gap-1.5 min-w-0">
                                            <span className="truncate">
                                                {modelVersion === 'unknown' ? current.generate.loadingModels : generationModelLabel(modelVersion, modelOptions)}
                                            </span>
                                            {modelVersion !== 'unknown' && modelVersion && modelProStates[modelVersion] && (
                                                <span className="text-[9px] bg-yellow-500/10 border border-yellow-500/20 text-yellow-500 px-1 py-0.2 rounded font-bold uppercase tracking-wider scale-90 shrink-0">
                                                    PRO ONLY
                                                </span>
                                            )}
                                            {modelOptions[modelVersion]?.pricing_tier === 'standard' && (
                                                <span className="text-[9px] text-white/60 shrink-0">{current.generate.allUsersBadge}</span>
                                            )}
                                            {modelVersion !== 'unknown' && modelVersion && modelMaintenanceStates[modelVersion] && (
                                                <span className="text-[9px] bg-red-500/10 border border-red-500/20 text-red-500 px-1 py-0.2 rounded font-bold uppercase tracking-wider scale-90 shrink-0">
                                                    {current.monitor.underMaintenance}
                                                </span>
                                            )}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            {modelVersion !== 'unknown' && modelVersion && (
                                                <span className="flex items-center gap-0.5 text-[#a6df7a] font-mono text-[10px]">
                                                    {modelMaintenanceStates[modelVersion] ? (
                                                        <span className="text-red-500 font-bold uppercase tracking-wider scale-90">{current.monitor.underMaintenance}</span>
                                                    ) : (
                                                        <>{generationCreditCost !== null ? generationCreditCost : '...'} <Icon icon="pixelarticons:zap" className="text-[#a6df7a]" /></>
                                                    )}
                                                </span>
                                            )}
                                            <Icon
                                                icon="pixelarticons:chevron-down"
                                                className={`text-white/60 transition-transform ${isModelDropdownOpen ? 'rotate-180' : ''}`}
                                            />
                                        </div>
                                    </button>

                                    {isModelDropdownOpen && (
                                        <div className="mt-1 bg-[#1a1a1a] border border-white/10 max-h-48 overflow-y-auto custom-scrollbar flex flex-col">
                                            {(modelsConfig[genMode] || []).map(m => {
                                                const isUnderMaintenance = !!modelMaintenanceStates[m];
                                                return (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        disabled={isUnderMaintenance}
                                                        onClick={() => {
                                                            if (!isUnderMaintenance) {
                                                                setSelectedModelVersion(m);
                                                                setIsModelDropdownOpen(false);
                                                            }
                                                        }}
                                                        className={`w-full flex items-center justify-between p-2 text-left text-white text-[11px] lg:text-xs transition-colors border-none bg-transparent ${isUnderMaintenance ? 'opacity-40 cursor-not-allowed' : 'hover:bg-white/5 cursor-pointer'} ${current.fontClass} ${m === modelVersion ? 'bg-white/5 font-bold text-green-400' : ''}`}
                                                    >
                                                        <span className="flex items-center gap-1.5 min-w-0">
                                                            <span className="truncate">{generationModelLabel(m, modelOptions)}</span>
                                                            {modelProStates[m] && (
                                                                <span className="text-[9px] bg-yellow-500/10 border border-yellow-500/20 text-yellow-500 px-1 py-0.2 rounded font-bold uppercase tracking-wider scale-90 shrink-0">
                                                                    PRO ONLY
                                                                </span>
                                                            )}
                                                            {modelOptions[m]?.pricing_tier === 'standard' && (
                                                                <span className="text-[9px] text-white/60 shrink-0">{current.generate.allUsersBadge}</span>
                                                            )}
                                                            {isUnderMaintenance && (
                                                                <span className="text-[9px] bg-red-500/10 border border-red-500/20 text-red-500 px-1 py-0.2 rounded font-bold uppercase tracking-wider scale-90 shrink-0">
                                                                    {current.monitor.underMaintenance}
                                                                </span>
                                                            )}
                                                        </span>
                                                        <span className="flex items-center gap-0.5 text-[#a6df7a] font-mono text-[10px] shrink-0">
                                                            {isUnderMaintenance ? (
                                                                <span className="text-red-500">{current.monitor.underMaintenance}</span>
                                                            ) : (
                                                                <>{modelCosts[m] ?? '...'} <Icon icon="pixelarticons:zap" className="text-[#a6df7a]" /></>
                                                            )}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* Advanced Settings */}
                                <div className="flex flex-col gap-3 pt-3 border-t border-white/10 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => setIsAdvancedOpen(!isAdvancedOpen)}
                                        className="w-full flex items-center justify-between text-left cursor-pointer focus:outline-none group select-none shrink-0"
                                    >
                                        <h3 className={`text-white text-xs lg:text-sm m-0 opacity-80 group-hover:opacity-100 flex items-center gap-2 ${current.fontClass}`}>
                                            <Icon icon="pixelarticons:sliders" />
                                            {current.generate.advancedSettings}
                                        </h3>
                                        <Icon
                                            icon="pixelarticons:chevron-down"
                                            className={`text-white/60 group-hover:text-white transition-transform duration-200 text-sm lg:text-base ${isAdvancedOpen ? '' : 'rotate-180'}`}
                                        />
                                    </button>

                                    {isAdvancedOpen && (
                                        <div className="flex flex-col gap-4 animate-in fade-in duration-200 pt-1">
                                            {/* Advanced Settings: Seed & Steps */}
                                            <div className="flex flex-col gap-4">
                                                <div className="flex flex-col gap-2">
                                                    <span className={`text-white/60 text-[10px] ${current.fontClass}`}>
                                                        {current.generate.inferenceSteps}
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min={20}
                                                        max={120}
                                                        placeholder={current.generate.default}
                                                        value={nStep ?? ''}
                                                        onChange={(e) => setNStep(e.target.value ? parseInt(e.target.value) : undefined)}
                                                        className={`bg-white/10 border border-white/10 p-2 text-white text-[11px] lg:text-xs focus:outline-none focus:border-green-500/30 transition-colors ${current.fontClass}`}
                                                    />
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    <span className={`text-white/60 text-[10px] ${current.fontClass}`}>
                                                        {current.generate.guidanceScale}
                                                    </span>
                                                    <input
                                                        type="number"
                                                        step="0.1"
                                                        min={0.1}
                                                        max={15}
                                                        placeholder={current.generate.default}
                                                        value={guidance ?? ''}
                                                        onChange={(e) => setGuidance(e.target.value ? parseFloat(e.target.value) : undefined)}
                                                        className={`bg-white/10 border border-white/10 p-2 text-white text-[11px] lg:text-xs focus:outline-none focus:border-green-500/30 transition-colors ${current.fontClass}`}
                                                    />
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    <span className={`text-white/60 text-[10px] ${current.fontClass}`}>
                                                        {current.generate.seed}
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step={1}
                                                        max={max_seed}
                                                        placeholder={current.generate.random}
                                                        value={seed ?? ''}
                                                        onChange={(e) => setSeed(e.target.value ? parseInt(e.target.value) : undefined)}
                                                        className={`bg-white/10 border border-white/10 p-2 text-white text-[11px] lg:text-xs focus:outline-none focus:border-green-500/30 transition-colors ${current.fontClass}`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-col gap-3 mt-auto shrink-0">
                                <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
                                    <span className={`text-white/60 text-[10px] lg:text-xs shrink-0 ${current.fontClass}`}>
                                        {current.generate.visibility}:
                                    </span>

                                    {/* Public Option */}
                                    <label className={`flex items-center gap-2 cursor-pointer group shrink-0 ${sourceId ? 'opacity-60' : ''}`}>
                                        <div className="relative">
                                            <input
                                                type="radio"
                                                className="sr-only"
                                                name="privacy"
                                                checked={!isPrivate}
                                                disabled={!!sourceId}
                                                onChange={() => {
                                                    if (sourceId) return;
                                                    setIsPrivate(false);
                                                }}
                                            />
                                            <div className={`w-5 h-5 border-2 border-black rounded-full transition-colors flex items-center justify-center ${!isPrivate ? 'bg-[#3c8527]' : 'bg-[#555] group-hover:bg-[#666]'}`}>
                                                {!isPrivate && (
                                                    <div className="w-2 h-2 bg-white rounded-full" />
                                                )}
                                            </div>
                                        </div>
                                        <span className={`text-white/60 group-hover:text-white/80 text-[10px] lg:text-xs transition-colors ${current.fontClass}`}>
                                            {current.generate.public}
                                        </span>
                                    </label>

                                    {/* Private Option & Pro Badge Group */}
                                    <div className="flex items-center gap-2 shrink-0">
                                        <label className={`flex items-center gap-2 cursor-pointer group shrink-0 ${(!isPro || !!sourceId) ? 'opacity-50' : ''}`}>
                                            <div className="relative">
                                                <input
                                                    type="radio"
                                                    className="sr-only"
                                                    name="privacy"
                                                    checked={isPrivate}
                                                    disabled={!!sourceId || !isPro}
                                                    onChange={() => {
                                                        if (sourceId || !isPro) return;
                                                        setIsPrivate(true);
                                                    }}
                                                />
                                                <div className={`w-5 h-5 border-2 border-black rounded-full transition-colors flex items-center justify-center ${isPrivate ? 'bg-[#3c8527]' : 'bg-[#555] group-hover:bg-[#666]'}`}>
                                                    {isPrivate && (
                                                        <div className="w-2 h-2 bg-white rounded-full" />
                                                    )}
                                                </div>
                                            </div>
                                            <span className={`text-white/60 group-hover:text-white/80 text-[10px] lg:text-xs transition-colors ${current.fontClass}`}>
                                                {current.generate.private}
                                            </span>
                                        </label>

                                        {!isPro && (
                                            <div
                                                onClick={() => navigate('/pro')}
                                                className="flex items-center gap-1.5 px-2 py-1 bg-yellow-400/10 border border-yellow-400/20 text-yellow-400 cursor-pointer hover:bg-yellow-400/20 transition-all animate-in fade-in slide-in-from-left-2 duration-300 shrink-0"
                                            >
                                                <Icon icon="pixelarticons:crown" className="text-xs" />
                                                <span className={`text-[9px] lg:text-[10px] font-bold ${current.fontClass}`}>
                                                    {current.generate.privateTip}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                {sourceId && (
                                    <div className="text-yellow-500/80 text-[10px] flex items-center gap-1 -mt-1 animate-in fade-in duration-200">
                                        <Icon icon={isSourcePrivate ? "pixelarticons:lock" : "pixelarticons:bullseye"} className="text-xs" />
                                        {isSourcePrivate ? current.generate.privateWarning : current.generate.publicWarning}
                                    </div>
                                )}

                                <GeneratedLicenseCard key={licensePolicy.key} current={current} code={effectiveLicense}
                                    isPublic={!isPrivate} isPro={isPro} hasParent={!!sourceId}
                                    onUpgrade={() => navigate('/pro')} />

                                {effectiveLicense === 'unavailable' && (
                                    <button
                                        type="button"
                                        onClick={licensePolicy.reload}
                                        className={`self-start px-3 py-1.5 border border-orange-400/40 bg-orange-500/10 hover:bg-orange-500/20 text-orange-200 text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${current.fontClass}`}
                                    >
                                        <Icon icon="pixelarticons:reload" className="text-xs" />
                                        <span>{current.collection.retry}</span>
                                    </button>
                                )}

                                {queueStatus && queueStatus.queued_count > 0 && (
                                    <div className={`mb-2.5 px-3 py-2 border flex flex-col gap-1.5 text-xs ${current.fontClass} transition-colors select-none bg-amber-950/30 border-amber-500/40 text-amber-300`}>
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <Icon icon="pixelarticons:hourglass" className="text-amber-400 text-sm shrink-0 animate-spin" style={{ animationDuration: '6s' }} />
                                                <span className="truncate">{renderQueueStatusText()}</span>
                                            </div>
                                            <span className="text-[11px] font-mono tracking-wide shrink-0 ml-2 opacity-90 flex items-center gap-1 font-bold">
                                                <Icon icon="pixelarticons:clock" className="text-xs shrink-0 opacity-80" />
                                                <span>
                                                    {current.generate.queueEstimatedTime.replace('{minutes}', String(2 * (queueStatus.queued_count + 1)))}
                                                </span>
                                            </span>
                                        </div>

                                        {isPro ? (
                                            <div className="pt-1.5 border-t border-amber-500/20 flex items-center gap-1.5 text-[10px] text-[#a6df7a]">
                                                <Icon icon="pixelarticons:crown" className="text-xs shrink-0 text-yellow-400" />
                                                <span className="truncate">{current.generate.queueProActiveHint}</span>
                                            </div>
                                        ) : (
                                            <div
                                                onClick={() => navigate('/pro')}
                                                className="pt-1.5 border-t border-amber-500/20 flex items-center justify-between text-[10px] text-yellow-400 hover:text-yellow-300 cursor-pointer transition-colors group"
                                            >
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <Icon icon="pixelarticons:crown" className="text-xs shrink-0 group-hover:scale-110 transition-transform text-yellow-400" />
                                                    <span className="truncate">{current.generate.queueProUpgradeHint}</span>
                                                </div>
                                                <span className="underline shrink-0 opacity-80 group-hover:opacity-100 flex items-center gap-0.5">
                                                    {current.generate.queueProUpgradeAction}
                                                    <Icon icon="pixelarticons:chevron-right" className="text-xs" />
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {(() => {
                                    const isCurrentModeDisabled = (genMode === 'aigc_text_to_skin' && !isTextToSkinEnabled)
                                        || (genMode === 'aigc_image_to_skin' && !isImageToSkinEnabled)
                                        || (genMode === 'aigc_image_edit_to_skin' && !isImageEditToSkinEnabled)
                                    const isModelLoading = modelVersion === 'unknown' || !modelVersion || generationCreditCost === null
                                    const shouldSubscribePro = Boolean(!isModelLoading && !isCurrentModeDisabled && modelProStates[modelVersion] && !isPro)
                                    return (
                                        <button
                                            disabled={
                                                isGenerating || reference.pending || (Boolean(sourceId) && !imageFile) ||
                                                isModelLoading ||
                                                isCurrentModeDisabled ||
                                                (!licensePolicy.ready && !shouldSubscribePro)
                                            }
                                            onClick={() => {
                                                if (isCurrentModeDisabled) return
                                                if (shouldSubscribePro) {
                                                    navigate('/pro')
                                                    return
                                                }
                                                void handleGenerate()
                                            }}
                                            className={`py-3 lg:py-4 border-2 border-black cursor-pointer disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 text-xs lg:text-sm active:transform active:translate-y-0.5 w-full ${current.fontClass} ${
                                                (isCurrentModeDisabled || (!licensePolicy.ready && !shouldSubscribePro))
                                                    ? 'bg-gray-700 text-white/40 cursor-not-allowed border-black'
                                                    : shouldSubscribePro
                                                        ? 'bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:to-amber-400 text-black font-bold border-yellow-400'
                                                        : 'bg-[#3c8527] hover:bg-[#4ea632] disabled:bg-gray-700 text-white'
                                            }`}
                                        >
                                            {isGenerating ? (
                                                <span key="generating" className="flex items-center justify-center gap-2">
                                                    <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                    {current.generate.btnGenerating}
                                                </span>
                                            ) : isCurrentModeDisabled ? (
                                                <span key="disabled" className="flex items-center justify-center gap-2 opacity-50">
                                                    <Icon icon="pixelarticons:close" />
                                                    {current.monitor.temporarilyUnavailable}
                                                </span>
                                            ) : isModelLoading ? (
                                                <span key="loading-model" className="flex items-center justify-center gap-2">
                                                    <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                    {current.generate.btnLoadingModel}
                                                </span>
                                            ) : shouldSubscribePro ? (
                                                <span key="subscribe" className="flex items-center justify-center gap-1.5">
                                                    <Icon icon="pixelarticons:crown" className="text-black" />
                                                    <span>{current.generate.btnSubscribePro}</span>
                                                </span>
                                            ) : effectiveLicense === 'loading' ? (
                                                <span key="loading-license" className="flex items-center justify-center gap-2">
                                                    <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                    {current.generate.licenseLoading}
                                                </span>
                                            ) : effectiveLicense === 'unavailable' ? (
                                                <span key="failed-license" className="flex items-center justify-center gap-2 opacity-60">
                                                    <Icon icon="pixelarticons:close" />
                                                    {current.generate.licenseUnavailable}
                                                </span>
                                            ) : (
                                                <span key="start" className="flex items-center justify-center gap-1.5">
                                                    <span className="flex items-center gap-0.5 text-white font-mono">
                                                        {generationCreditCost !== null ? generationCreditCost : '...'} <Icon icon="pixelarticons:zap" className="text-white" />
                                                    </span>
                                                    <span>{current.generate.btnStart}</span>
                                                </span>
                                            )}
                                        </button>
                                    )
                                })()}
                            </div>
                        </div>

                    </div>

                </div> {/* End Main Content Split Frame */}
            </div>
            {/* End Middle Section */}

            <Footer current={current} />

            <ConfirmModal
                isOpen={infoModal.isOpen}
                title={infoModal.title}
                message={infoModal.message}
                onClose={() => setInfoModal({ ...infoModal, isOpen: false })}
                current={current}
                type={infoModal.type || 'info'}
                confirmText={current.generate.ok}
            />

            <AnimatePresence>
                {selectedHistory && (
                    <MCModal
                        item={selectedHistory}
                        current={current}
                        textureUrl={selectedHistory.result}
                        closeModal={() => setSelectedHistory(undefined)}
                        onEdit={(texUrl, logId, isPublic) => navigate('/skin/edit', { state: { textureUrl: texUrl, passedLogId: logId, isPublic } })}
                        onAiEdit={(source: string, id: string, isPublic: boolean) => navigate('/skin/generate', { state: { sourceImage: source, sourceId: id, mode: 'aigc_image_edit_to_skin', isPublic } })}
                    />
                )}
            </AnimatePresence>

            {/* Queue Item Hint Toast */}
            <AnimatePresence>
                {queueToast && (
                    <motion.div
                        key="queue-toast"
                        initial={{ opacity: 0, y: -20, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -20, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className={`fixed top-20 sm:top-24 left-1/2 -translate-x-1/2 z-[200] max-w-[92vw] sm:max-w-md bg-[#141414]/95 backdrop-blur-md border border-amber-500/50 text-amber-300 px-4 py-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.8)] flex items-center gap-2.5 ${current.fontClass} text-xs`}
                        onClick={e => e.stopPropagation()}
                    >
                        <Icon icon="pixelarticons:hourglass" className="text-amber-400 text-sm shrink-0 animate-spin" style={{ animationDuration: '6s' }} />
                        <span className="flex-1 leading-relaxed text-white/90">
                            {queueToast.message}
                        </span>
                        {!queueToast.isProUser && (
                            <button
                                onClick={() => {
                                    setQueueToast(null)
                                    navigate('/pro')
                                }}
                                className="shrink-0 underline text-yellow-400 hover:text-yellow-300 cursor-pointer flex items-center gap-0.5 text-xs bg-transparent border-none p-0 transition-colors font-bold"
                            >
                                {current.generate.queueProUpgradeAction}
                                <Icon icon="pixelarticons:chevron-right" className="text-xs" />
                            </button>
                        )}
                        <button
                            onClick={() => setQueueToast(null)}
                            className="shrink-0 text-white/40 hover:text-white cursor-pointer bg-transparent border-none p-0 ml-1 text-sm transition-colors flex items-center justify-center w-5 h-5"
                            aria-label="Close"
                        >
                            <Icon icon="pixelarticons:close" />
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </PageContainer>
    )
}

function GuestGenerateGate({ current }: { current: LangData }) {
    const [loggingIn, setLoggingIn] = useState(false)
    const [loginError, setLoginError] = useState('')
    const pendingRef = useRef<AbortController | null>(null)

    useEffect(() => () => pendingRef.current?.abort(), [])

    const handleGoogleLogin = async ({ credential }: { credential?: string }) => {
        if (!credential || loggingIn) return
        pendingRef.current?.abort()
        const controller = new AbortController()
        pendingRef.current = controller
        setLoggingIn(true)
        setLoginError('')
        try {
            const response = await apiFetch('/api/auth/google', {
                method: 'POST',
                signal: controller.signal,
                skipGlobalError: true,
                body: JSON.stringify({ token: credential }),
            })
            if (!response.ok) throw new Error(current.figurePrint.commissionOrder.loginFailed)
            const data = await apiResponseJson(response)
            if (controller.signal.aborted) return
            if (typeof data?.access_token !== 'string' || !data.access_token) {
                throw new Error(current.figurePrint.commissionOrder.loginFailed)
            }
            localStorage.setItem('token', data.access_token)
            window.dispatchEvent(new Event('auth-token-updated'))
        } catch {
            if (!controller.signal.aborted) {
                setLoginError(current.figurePrint.commissionOrder.loginFailed)
            }
        } finally {
            if (!controller.signal.aborted) {
                setLoggingIn(false)
            }
        }
    }

    return (
        <PageContainer
            alignItems="items-start"
            outerClassName="max-h-dvh"
            overflow="overflow-y-auto custom-scrollbar"
            animate="animate-in fade-in zoom-in duration-300"
        >
            <SEO title={current.nav.generate} description={current.home.services.skin.desc} />
            <div className={`flex min-h-full w-full max-w-3xl mx-auto shrink-0 flex-col items-center justify-center gap-6 py-6 text-center ${current.fontClass}`}>
                <div className="flex flex-col items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold uppercase text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
                        <Icon icon="pixelarticons:robot" className="text-sm" />
                        <span>{current.home.services.skin.tag}</span>
                    </span>
                    <h1 className="m-0 text-2xl sm:text-3xl font-bold text-white leading-tight">
                        {current.home.services.skin.title}
                    </h1>
                    <p className="m-0 max-w-xl text-xs sm:text-sm text-white/65 leading-relaxed">
                        {current.home.services.skin.desc}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-white/80">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white/5 border border-white/10">
                            <Icon icon="pixelarticons:image" className="text-[#a6df7a] text-sm" />
                            <span>{current.generate.modeImageToSkin}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white/5 border border-white/10">
                            <Icon icon="pixelarticons:notes" className="text-[#a6df7a] text-sm" />
                            <span>{current.generate.modeTextToSkin}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white/5 border border-white/10">
                            <Icon icon="pixelarticons:edit" className="text-[#a6df7a] text-sm" />
                            <span>{current.generate.modeImageEditToSkin}</span>
                        </span>
                    </div>
                </div>

                <div className="grid w-full grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                    <div className="flex flex-col gap-1.5 border border-white/10 bg-black/35 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                                <Icon icon="pixelarticons:gift" className="text-[#a6df7a] text-sm shrink-0" />
                                <span>{current.credits.earnMonthlyTitle}</span>
                            </span>
                            <span className="text-[11px] font-bold text-[#a6df7a]">
                                {current.credits.earnMonthlyReward}
                            </span>
                        </div>
                        <p className="m-0 text-xs text-white/60 leading-relaxed">
                            {current.credits.earnMonthlyDesc}
                        </p>
                    </div>
                    <div className="flex flex-col gap-1.5 border border-white/10 bg-black/35 p-4">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <Icon icon="pixelarticons:zap" className="text-[#a6df7a] text-sm shrink-0" />
                            <span>{current.credits.exchangeRateHint}</span>
                        </div>
                        <p className="m-0 text-xs text-white/60 leading-relaxed">
                            {current.checkout.intro}
                        </p>
                    </div>
                </div>

                <div className="flex w-full max-w-md flex-col items-center gap-3 border border-white/15 bg-black/45 px-6 py-5">
                    <div className="flex flex-col gap-1">
                        <h2 className="m-0 text-base font-bold text-white">
                            {current.common.authRequired}
                        </h2>
                        <p className="m-0 text-xs text-white/60">
                            {current.generate.loginPrompt}
                        </p>
                    </div>
                    {loggingIn ? (
                        <p role="status" className="m-0 text-xs text-white/75">
                            {current.figurePrint.loggingIn}
                        </p>
                    ) : (
                        <Suspense fallback={<p className="m-0 text-xs text-white/60">{current.user.googleSignInLoading}</p>}>
                            <GoogleSignInButton
                                onSuccess={handleGoogleLogin}
                                onError={() => setLoginError(current.figurePrint.commissionOrder.loginFailed)}
                                locale={getGoogleSignInLocale(current.lang)}
                                configErrorText={current.user.googleSignInUnavailable}
                                loadingText={current.user.googleSignInLoading}
                            />
                        </Suspense>
                    )}
                    {loginError && (
                        <p role="alert" className="m-0 text-xs text-amber-300">
                            {loginError}
                        </p>
                    )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                    <Link
                        to="/skin/"
                        className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/15 hover:border-[#3c8527]/70 text-white/85 hover:text-white text-xs transition-all flex items-center gap-2 no-underline"
                    >
                        <Icon icon="pixelarticons:image-new" className="text-sm text-[#a6df7a]" />
                        <span>{current.generate.discoverPublicSkins}</span>
                        <Icon icon="pixelarticons:chevron-right" className="text-xs opacity-70" />
                    </Link>
                    <Link
                        to="/credits"
                        className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/15 hover:border-[#3c8527]/70 text-white/85 hover:text-white text-xs transition-all flex items-center gap-2 no-underline"
                    >
                        <Icon icon="pixelarticons:zap" className="text-sm text-[#a6df7a]" />
                        <span>{current.credits.topUpTitle}</span>
                        <Icon icon="pixelarticons:chevron-right" className="text-xs opacity-70" />
                    </Link>
                    <Link
                        to="/pro"
                        className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/15 hover:border-amber-400/50 text-white/85 hover:text-white text-xs transition-all flex items-center gap-2 no-underline"
                    >
                        <Icon icon="pixelarticons:crown" className="text-sm text-amber-300" />
                        <span>{current.pro.title}</span>
                        <Icon icon="pixelarticons:chevron-right" className="text-xs opacity-70" />
                    </Link>
                </div>
            </div>
            <Footer current={current} />
        </PageContainer>
    )
}

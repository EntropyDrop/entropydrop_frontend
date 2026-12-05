import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { LangData } from '../../constants/lang'
import { createVoxelGeometry } from '../../utils/voxelGeometry'
import {
    computeBreathingLevel,
    computeInitialCameraDirection,
    HEAD_SIZE,
    type HeadFaceName,
    type HeadSymmetryEditState,
    type HeadSymmetryReport,
} from './headSymmetry'
import {
    buildMissingVoxelShellGeometry,
    MISSING_CORE_SIZE,
    MISSING_HALO_SIZE,
    OUTER_VOXEL_SIZE,
} from './headSymmetryMesh'

const STATIC_BREATH_LEVEL = 0.78

// Three.js BoxGeometry material order: [+X, -X, +Y, -Y, +Z, -Z]
const BASE_HEAD_BOX_FACES: readonly { name: HeadFaceName; u: number; v: number; flipV?: boolean }[] = [
    { name: 'left', u: 16, v: 8 },
    { name: 'right', u: 0, v: 8 },
    { name: 'top', u: 8, v: 0 },
    { name: 'bottom', u: 16, v: 0, flipV: true },
    { name: 'front', u: 8, v: 8 },
    { name: 'back', u: 24, v: 8 },
] as const

const FACE_ORDER: readonly HeadFaceName[] = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const

function createBaseHeadTextures(skinData: Uint8ClampedArray): THREE.CanvasTexture[] {
    return BASE_HEAD_BOX_FACES.map(({ u, v, flipV }) => {
        const canvas = document.createElement('canvas')
        canvas.width = HEAD_SIZE
        canvas.height = HEAD_SIZE
        const ctx = canvas.getContext('2d')
        if (ctx) {
            const imgData = ctx.createImageData(HEAD_SIZE, HEAD_SIZE)
            const out = imgData.data

            for (let dy = 0; dy < HEAD_SIZE; dy++) {
                const sy = flipV ? HEAD_SIZE - 1 - dy : dy
                for (let dx = 0; dx < HEAD_SIZE; dx++) {
                    const srcIdx = ((v + sy) * 64 + (u + dx)) * 4
                    const dstIdx = (dy * HEAD_SIZE + dx) * 4
                    const a = skinData[srcIdx + 3]
                    if (a >= 128) {
                        out[dstIdx] = skinData[srcIdx]
                        out[dstIdx + 1] = skinData[srcIdx + 1]
                        out[dstIdx + 2] = skinData[srcIdx + 2]
                    } else {
                        out[dstIdx] = 226
                        out[dstIdx + 1] = 232
                        out[dstIdx + 2] = 240
                    }
                    out[dstIdx + 3] = 255
                }
            }
            ctx.putImageData(imgData, 0, 0)
        }

        const texture = new THREE.CanvasTexture(canvas)
        texture.magFilter = THREE.NearestFilter
        texture.minFilter = THREE.NearestFilter
        texture.generateMipmaps = false
        texture.colorSpace = THREE.SRGBColorSpace
        texture.needsUpdate = true
        return texture
    })
}

function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface HeadSymmetryViewportProps {
    report: HeadSymmetryReport
    isPaused: boolean
    resetSignal: number
    onError: () => void
}

function HeadSymmetryViewport({ report, isPaused, resetSignal, onError }: HeadSymmetryViewportProps) {
    const hostRef = useRef<HTMLDivElement>(null)
    const isPausedRef = useRef(isPaused)
    const resetViewRef = useRef<() => void>(() => {})
    const setBreathingPausedRef = useRef<(paused: boolean) => void>(() => {})

    useEffect(() => {
        isPausedRef.current = isPaused
        setBreathingPausedRef.current(isPaused)
    }, [isPaused])

    useEffect(() => {
        if (resetSignal > 0) resetViewRef.current()
    }, [resetSignal])

    useEffect(() => {
        const container = hostRef.current
        if (!container) return

        let renderer: THREE.WebGLRenderer
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
        } catch {
            onError()
            return
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.outputColorSpace = THREE.SRGBColorSpace
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.toneMappingExposure = 1.05
        renderer.domElement.style.touchAction = 'none'
        renderer.domElement.style.display = 'block'
        renderer.domElement.style.width = '100%'
        renderer.domElement.style.height = '100%'
        renderer.domElement.tabIndex = 0
        container.appendChild(renderer.domElement)

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200)

        const ambientLight = new THREE.AmbientLight(0xffffff, 0.42)
        scene.add(ambientLight)

        const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.45)
        scene.add(hemiLight)

        const lightRig = new THREE.Group()
        scene.add(lightRig)

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.95)
        keyLight.position.set(-10, 14, 28)
        lightRig.add(keyLight)
        lightRig.add(keyLight.target)

        const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.45)
        fillLight.position.set(16, -8, -14)
        lightRig.add(fillLight)
        lightRig.add(fillLight.target)

        const headGroup = new THREE.Group()
        scene.add(headGroup)

        // 1. Inner 8x8x8 base head cube with nearest-neighbor skin textures
        const baseTextures = createBaseHeadTextures(report.skinData)
        const baseGeometry = new THREE.BoxGeometry(HEAD_SIZE, HEAD_SIZE, HEAD_SIZE)
        const baseMaterials = baseTextures.map(tex => new THREE.MeshLambertMaterial({ map: tex }))
        const baseMesh = new THREE.Mesh(baseGeometry, baseMaterials)
        headGroup.add(baseMesh)

        const baseEdgesGeo = new THREE.EdgesGeometry(baseGeometry)
        const baseEdgesMat = new THREE.LineBasicMaterial({ color: 0x0b0f0b, transparent: true, opacity: 0.24 })
        const baseEdges = new THREE.LineSegments(baseEdgesGeo, baseEdgesMat)
        baseMesh.add(baseEdges)

        // 2. Existing occupied outer-layer voxels
        let occupiedGeo: THREE.BufferGeometry | null = null
        let occupiedMat: THREE.MeshLambertMaterial | null = null
        if (report.occupiedVoxels.length > 0) {
            const cells = report.occupiedVoxels.map(v => ({
                x: v.x - 3,
                y: v.y - 3,
                z: v.z - 3,
                left: v.faceColors.left ?? v.fallbackColor,
                right: v.faceColors.right ?? v.fallbackColor,
                top: v.faceColors.top ?? v.fallbackColor,
                bottom: v.faceColors.bottom ?? v.fallbackColor,
                front: v.faceColors.front ?? v.fallbackColor,
                back: v.faceColors.back ?? v.fallbackColor,
            }))
            occupiedGeo = createVoxelGeometry(cells, [OUTER_VOXEL_SIZE, OUTER_VOXEL_SIZE, OUTER_VOXEL_SIZE])
            occupiedMat = new THREE.MeshLambertMaterial({ vertexColors: true })
            const occupiedMesh = new THREE.Mesh(occupiedGeo, occupiedMat)
            headGroup.add(occupiedMesh)
        }

        // 3. Asymmetric & missing outer-layer voxels — red breathing light (core + halo + crisp edges)
        const missingCoreGeo = buildMissingVoxelShellGeometry(report.missingVoxels, MISSING_CORE_SIZE)
        const missingCoreMat = new THREE.MeshStandardMaterial({
            color: 0xe61919,
            emissive: 0xdc1414,
            emissiveIntensity: 0.75,
            roughness: 0.4,
            metalness: 0.0,
            transparent: true,
            opacity: 0.68,
            depthWrite: false,
            toneMapped: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
        })
        const missingCoreMesh = new THREE.Mesh(missingCoreGeo, missingCoreMat)
        missingCoreMesh.renderOrder = 2
        headGroup.add(missingCoreMesh)

        const missingHaloGeo = buildMissingVoxelShellGeometry(report.missingVoxels, MISSING_HALO_SIZE)
        const missingHaloMat = new THREE.MeshBasicMaterial({
            color: 0xff1e1e,
            transparent: true,
            opacity: 0.16,
            depthWrite: false,
            toneMapped: false,
            blending: THREE.AdditiveBlending,
        })
        const missingHaloMesh = new THREE.Mesh(missingHaloGeo, missingHaloMat)
        missingHaloMesh.renderOrder = 3
        headGroup.add(missingHaloMesh)

        const missingEdgesGeo = new THREE.EdgesGeometry(missingCoreGeo, 1)
        const missingEdgesMat = new THREE.LineBasicMaterial({
            color: 0xff3b3b,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
            toneMapped: false,
        })
        const missingEdges = new THREE.LineSegments(missingEdgesGeo, missingEdgesMat)
        missingEdges.renderOrder = 4
        headGroup.add(missingEdges)

        // Subtle per-voxel inner grid lines so multi-voxel missing patches show individual cells clearly
        const cellGridGeo = new THREE.BufferGeometry()
        const gridVerts: number[] = []
        const unitBox = new THREE.BoxGeometry(MISSING_CORE_SIZE, MISSING_CORE_SIZE, MISSING_CORE_SIZE)
        const unitEdges = new THREE.EdgesGeometry(unitBox)
        const edgeAttr = unitEdges.getAttribute('position')
        for (const v of report.missingVoxels) {
            const cx = (v.x - 3.5) * OUTER_VOXEL_SIZE
            const cy = (v.y - 3.5) * OUTER_VOXEL_SIZE
            const cz = (v.z - 3.5) * OUTER_VOXEL_SIZE
            for (let i = 0; i < edgeAttr.count; i++) {
                gridVerts.push(edgeAttr.getX(i) + cx, edgeAttr.getY(i) + cy, edgeAttr.getZ(i) + cz)
            }
        }
        unitEdges.dispose()
        unitBox.dispose()
        cellGridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3))
        const cellGridMat = new THREE.LineBasicMaterial({
            color: 0xff6b6b,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
            toneMapped: false,
        })
        const cellGrid = new THREE.LineSegments(cellGridGeo, cellGridMat)
        cellGrid.renderOrder = 4
        headGroup.add(cellGrid)

        // 4. Subtle vertical symmetry center plane at X = 0
        const planeGeo = new THREE.PlaneGeometry(10.4, 10.4)
        const planeMat = new THREE.MeshBasicMaterial({
            color: 0xfcd34d,
            transparent: true,
            opacity: 0.045,
            side: THREE.DoubleSide,
            depthWrite: false,
        })
        const planeMesh = new THREE.Mesh(planeGeo, planeMat)
        planeMesh.rotation.y = Math.PI / 2
        planeMesh.renderOrder = 1
        headGroup.add(planeMesh)

        const planeBorderGeo = new THREE.EdgesGeometry(planeGeo)
        const planeBorderMat = new THREE.LineBasicMaterial({
            color: 0xfcd34d,
            transparent: true,
            opacity: 0.32,
            depthWrite: false,
        })
        const planeBorder = new THREE.LineSegments(planeBorderGeo, planeBorderMat)
        planeBorder.rotation.y = Math.PI / 2
        planeBorder.renderOrder = 1
        headGroup.add(planeBorder)

        const controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = false
        controls.enablePan = false
        controls.minDistance = 13
        controls.maxDistance = 38
        controls.target.set(0, 0, 0)

        const initialDir = computeInitialCameraDirection(report.missingVoxels)
        const applyBreath = (level: number) => {
            missingCoreMat.opacity = 0.24 + level * 0.62
            missingCoreMat.emissiveIntensity = 0.22 + level * 0.68
            missingHaloMat.opacity = 0.03 + level * 0.2
            missingEdgesMat.opacity = 0.45 + level * 0.55
            cellGridMat.opacity = 0.18 + level * 0.32
        }

        const renderFrame = () => {
            lightRig.quaternion.copy(camera.quaternion)
            renderer.render(scene, camera)
        }

        const positionCamera = () => {
            const { width, height } = container.getBoundingClientRect()
            const aspect = width && height ? width / height : 1
            const distance = aspect < 1 ? 23 / Math.max(aspect, 0.68) : 22
            camera.position.set(initialDir[0] * distance, initialDir[1] * distance, initialDir[2] * distance)
            controls.target.set(0, 0, 0)
            controls.update()
            renderFrame()
        }
        resetViewRef.current = positionCamera

        controls.addEventListener('change', renderFrame)

        const resize = () => {
            const { width, height } = container.getBoundingClientRect()
            if (!width || !height) return
            camera.aspect = width / height
            camera.updateProjectionMatrix()
            renderer.setSize(width, height, false)
            renderFrame()
        }

        const observer = new ResizeObserver(resize)
        observer.observe(container)
        positionCamera()
        resize()

        let rafId = 0
        let startMs = performance.now()
        let pausedElapsedSec = 0

        const stopLoop = () => {
            if (rafId) {
                cancelAnimationFrame(rafId)
                rafId = 0
            }
        }

        const tick = (nowMs: number) => {
            rafId = 0
            if (isPausedRef.current || document.hidden) return
            const elapsedSec = pausedElapsedSec + (nowMs - startMs) / 1000
            applyBreath(computeBreathingLevel(elapsedSec))
            renderFrame()
            rafId = requestAnimationFrame(tick)
        }

        const syncAnimationLoop = () => {
            stopLoop()
            if (isPausedRef.current) {
                applyBreath(STATIC_BREATH_LEVEL)
                renderFrame()
                return
            }
            if (document.hidden) return
            startMs = performance.now()
            applyBreath(computeBreathingLevel(pausedElapsedSec))
            renderFrame()
            rafId = requestAnimationFrame(tick)
        }

        setBreathingPausedRef.current = (paused: boolean) => {
            if (paused) {
                pausedElapsedSec += (performance.now() - startMs) / 1000
            } else {
                startMs = performance.now()
            }
            syncAnimationLoop()
        }

        const handleVisibilityChange = () => {
            if (document.hidden) {
                if (!isPausedRef.current) {
                    pausedElapsedSec += (performance.now() - startMs) / 1000
                }
                stopLoop()
            } else {
                syncAnimationLoop()
            }
        }

        const handleContextLost = (event: Event) => {
            event.preventDefault()
            stopLoop()
            onError()
        }

        document.addEventListener('visibilitychange', handleVisibilityChange)
        renderer.domElement.addEventListener('webglcontextlost', handleContextLost)
        syncAnimationLoop()

        return () => {
            stopLoop()
            resetViewRef.current = () => {}
            setBreathingPausedRef.current = () => {}
            observer.disconnect()
            document.removeEventListener('visibilitychange', handleVisibilityChange)
            renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
            controls.removeEventListener('change', renderFrame)
            controls.dispose()
            baseGeometry.dispose()
            baseMaterials.forEach(mat => mat.dispose())
            baseTextures.forEach(tex => tex.dispose())
            baseEdgesGeo.dispose()
            baseEdgesMat.dispose()
            occupiedGeo?.dispose()
            occupiedMat?.dispose()
            missingCoreGeo.dispose()
            missingCoreMat.dispose()
            missingHaloGeo.dispose()
            missingHaloMat.dispose()
            missingEdgesGeo.dispose()
            missingEdgesMat.dispose()
            cellGridGeo.dispose()
            cellGridMat.dispose()
            planeGeo.dispose()
            planeMat.dispose()
            planeBorderGeo.dispose()
            planeBorderMat.dispose()
            ambientLight.dispose()
            hemiLight.dispose()
            keyLight.dispose()
            fillLight.dispose()
            renderer.dispose()
            renderer.forceContextLoss()
            renderer.domElement.remove()
        }
    }, [report, onError])

    return <div ref={hostRef} className="absolute inset-0" />
}

export interface HeadSymmetryModalProps {
    report: HeadSymmetryReport
    current: LangData
    editState?: HeadSymmetryEditState | null
    onClose: () => void
    onIgnore: () => void
}

export function HeadSymmetryModal({
    report,
    current,
    editState,
    onClose,
    onIgnore,
}: HeadSymmetryModalProps) {
    const t = current.headSymmetry
    const titleId = useId()
    const descId = useId()
    const dialogRef = useRef<HTMLDialogElement>(null)
    const unmountingRef = useRef(false)
    const closedRef = useRef(false)
    const [previewFailed, setPreviewFailed] = useState(false)
    const [isPaused, setIsPaused] = useState(() => prefersReducedMotion())
    const [resetSignal, setResetSignal] = useState(0)

    const onPreviewError = useCallback(() => setPreviewFailed(true), [])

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

    // Open native <dialog> via showModal() and attach light-dismiss fallback for browsers lacking closedby.
    useEffect(() => {
        const element = dialogRef.current
        if (!element) return
        unmountingRef.current = false
        closedRef.current = false
        if (!element.open) {
            element.showModal()
        }

        let removeFallback: (() => void) | undefined
        if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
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
            element.addEventListener('pointerdown', onPointerDown)
            element.addEventListener('pointerup', onPointerUp)
            removeFallback = () => {
                element.removeEventListener('pointerdown', onPointerDown)
                element.removeEventListener('pointerup', onPointerUp)
            }
        }

        return () => {
            unmountingRef.current = true
            removeFallback?.()
            if (element.open) element.close()
        }
    }, [notifyClose])

    const missingCount = report.missingVoxels.length
    const missingCountLabel = (missingCount === 1 ? t.missingCountOne : t.missingCountMany)
        .replace('{count}', String(missingCount))

    const affectedFaces = useMemo(
        () => FACE_ORDER.filter(face => report.missingByFace[face] > 0),
        [report.missingByFace],
    )

    const handleIgnoreClick = () => {
        onIgnore()
        requestClose()
    }

    const closedByProps = { closedby: 'any' } as Record<string, string>

    return createPortal(
        <dialog
            ref={dialogRef}
            {...closedByProps}
            onClose={handleNativeClose}
            aria-labelledby={titleId}
            aria-describedby={descId}
            data-head-symmetry-modal="true"
            className={`head-symmetry-dialog m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[90dvh] overflow-hidden border border-amber-400/30 bg-[#111711] p-0 text-white shadow-2xl ${current.fontClass}`}
        >
            <header className="flex items-start justify-between gap-4 border-b border-white/10 p-4 shrink-0">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <Icon icon="pixelarticons:warning-box" className="text-base text-amber-300 shrink-0" aria-hidden="true" />
                        <h1 id={titleId} className="m-0 text-sm sm:text-base font-semibold text-white">
                            {t.modalTitle}
                        </h1>
                        <span className="border border-red-400/40 bg-red-500/20 px-2 py-0.5 text-[11px] text-red-200">
                            {missingCountLabel}
                        </span>
                    </div>
                    <p id={descId} className="m-0 mt-1 text-xs text-white/60 leading-relaxed">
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

            <div className="relative flex-1 min-h-[320px] h-[min(56dvh,440px)] bg-[radial-gradient(ellipse_at_center,#263323_0%,#111711_75%)] overflow-hidden">
                {previewFailed ? (
                    <div role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-white/75">
                        {t.previewFailed}
                    </div>
                ) : (
                    <>
                        <HeadSymmetryViewport
                            report={report}
                            isPaused={isPaused}
                            resetSignal={resetSignal}
                            onError={onPreviewError}
                        />
                        <div className="absolute top-3 right-3 z-10 flex flex-wrap items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setIsPaused(value => !value)}
                                className="inline-flex items-center gap-1.5 border border-white/15 bg-black/55 hover:bg-black/75 px-2.5 py-1.5 text-[11px] text-white/80 hover:text-white transition-colors cursor-pointer"
                            >
                                <span>{isPaused ? t.resumeBreathing : t.pauseBreathing}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setResetSignal(value => value + 1)}
                                className="inline-flex items-center gap-1.5 border border-white/15 bg-black/55 hover:bg-black/75 px-2.5 py-1.5 text-[11px] text-white/80 hover:text-white transition-colors cursor-pointer"
                            >
                                <Icon icon="pixelarticons:reload" className="text-xs" aria-hidden="true" />
                                <span>{t.resetView}</span>
                            </button>
                        </div>
                        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 text-[11px]">
                            <div className="bg-black/65 border border-white/10 px-3 py-2 flex flex-col gap-1">
                                <div className="flex items-center gap-2 text-red-200">
                                    <span
                                        data-paused={isPaused ? 'true' : 'false'}
                                        className="head-symmetry-breath-dot inline-block w-2.5 h-2.5 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)] shrink-0"
                                        aria-hidden="true"
                                    />
                                    <span>{t.legendMissing}</span>
                                </div>
                                <div className="flex items-center gap-2 text-amber-200/80">
                                    <span className="inline-block w-2.5 h-0.5 bg-amber-300/75 shrink-0" aria-hidden="true" />
                                    <span>{t.legendMirrorPlane}</span>
                                </div>
                            </div>
                            <span className="bg-black/55 border border-white/10 px-2.5 py-1 text-[10px] text-white/60">
                                {t.dragHint}
                            </span>
                        </div>
                    </>
                )}
            </div>

            <footer className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-white/10 bg-[#0d120d] p-4 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/65 min-w-0">
                    <span className="text-white/45 mr-1">{t.affectedFaces}:</span>
                    {affectedFaces.map(face => (
                        <span
                            key={face}
                            className="border border-white/10 bg-white/5 px-2 py-0.5 text-white/85"
                        >
                            {t.faces[face]} ({report.missingByFace[face]})
                        </span>
                    ))}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                    {editState && (
                        <Link
                            to="/skin/edit"
                            state={{ ...editState, openSymmetryFix: true }}
                            onClick={requestClose}
                            className="inline-flex items-center justify-center gap-1.5 border border-[#84c96b]/45 bg-[#3c8527] hover:bg-[#4ea632] px-3 py-1.5 text-xs text-white transition-colors no-underline"
                        >
                            <Icon icon="pixelarticons:edit" className="text-sm" aria-hidden="true" />
                            <span>{t.editSkin}</span>
                        </Link>
                    )}
                    <button
                        type="button"
                        onClick={handleIgnoreClick}
                        className="inline-flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs text-white/75 hover:text-white transition-colors cursor-pointer"
                    >
                        {t.ignore}
                    </button>
                    <button
                        type="button"
                        onClick={requestClose}
                        className="inline-flex items-center justify-center border border-white/20 bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs text-white transition-colors cursor-pointer"
                    >
                        {t.close}
                    </button>
                </div>
            </footer>
        </dialog>,
        document.body,
    )
}

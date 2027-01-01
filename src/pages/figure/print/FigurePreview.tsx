import { useEffect, useId, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { FigurePart, PrintPartId } from './figureEngine'
import type { LangData } from '../../../constants/lang'
import { ARM_TUBE_LENGTH_MM, createAssemblyPreview, type AssemblyItem } from './explodedView'
import { isStickerPartId } from './previewStickers'
import { sampleFigureAssemblyProgress } from './figureAssemblyAnimation'
import { STD10_SHOWCASE_CYCLE_MS, STD10_VIRTUAL_FRAMES } from './std10Showcase'
import { projectHeightRuler } from './heightRuler'
import { DEFAULT_PRINT_MODEL, getPrintModelProfile, type PrintModelType } from './figureModels'

function isReducedMotionPreferred(): boolean {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function FigurePreview({ parts, isSlim, modelType = DEFAULT_PRINT_MODEL, headOuterScale, partLabels, assemblyLabels, onError, covered = false }: {
    parts: FigurePart[]
    isSlim: boolean
    modelType?: PrintModelType
    headOuterScale?: number
    partLabels: Record<PrintPartId, string>
    assemblyLabels: LangData['figurePrint']['assembly']
    onError: () => void
    covered?: boolean
}) {
    const { heightCm, cuteMode } = getPrintModelProfile(modelType)
    const assemblyDemoInputId = useId()
    const host = useRef<HTMLDivElement>(null)
    const ruler = useRef<SVGSVGElement>(null)
    const applyAssemblyDemo = useRef<(active: boolean) => void>(() => {})
    const [assemblyDemoActive, setAssemblyDemoActive] = useState(true)
    const assemblyDemoActiveRef = useRef(true)
    const coveredRef = useRef(covered)
    const recheckVisibility = useRef<() => void>(null)
    useEffect(() => {
        coveredRef.current = covered
        recheckVisibility.current?.()
    }, [covered])
    const [selected, setSelected] = useState<{ parts: FigurePart[]; item: AssemblyItem } | null>(null)
    const selectedItem = selected?.parts === parts ? selected.item : null

    useEffect(() => {
        const container = host.current!
        let renderer: THREE.WebGLRenderer
        try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) }
        catch { onError(); return }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.outputColorSpace = THREE.SRGBColorSpace
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.toneMappingExposure = 1.0
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFShadowMap
        renderer.domElement.style.touchAction = 'none'
        renderer.domElement.tabIndex = 0
        container.appendChild(renderer.domElement)

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000)
        const world = new THREE.Group()
        world.rotation.x = -Math.PI / 2
        scene.add(world)

        const assembly = createAssemblyPreview(parts, isSlim, modelType, headOuterScale)
        assembly.setVoxelMode(false)
        const previews = assembly.items
        const selectable = previews.flatMap(preview => preview.meshes)
        const owners = new Map(previews.flatMap(preview => preview.meshes.map(mesh => [mesh, preview] as const)))
        previews.forEach(preview => world.add(preview.pivot))
        world.add(assembly.guides)
        world.add(assembly.stickerSheet)

        const computeLiveBounds = (target: THREE.Box3) => {
            world.updateMatrixWorld(true)
            target.makeEmpty()
            previews.filter(preview => preview.pivot.visible).forEach(preview => target.expandByObject(preview.pivot))
            if (assembly.stickerSheet.visible) target.expandByObject(assembly.stickerSheet)
            return target
        }

        // Measure assembled standing bounds for height ruler and floor placement
        assembly.setAnimationProgress(1)
        const assembledBounds = computeLiveBounds(new THREE.Box3())
        const bodyBounds = new THREE.Box3()
        previews.filter(item => isStickerPartId(item.key))
            .forEach(item => bodyBounds.expandByObject(item.pivot))
        const rulerBaseY = bodyBounds.isEmpty() ? assembledBounds.min.y : bodyBounds.min.y

        // Sample full assembly envelope (body/connectors + flat sticker sheet separately to avoid phantom sky corners)
        const figureEnvelopeBounds = assembledBounds.clone()
        const scratchBounds = new THREE.Box3()
        const computePartsBounds = (target: THREE.Box3) => {
            world.updateMatrixWorld(true)
            target.makeEmpty()
            previews.filter(preview => preview.pivot.visible).forEach(preview => target.expandByObject(preview.pivot))
            return target
        }
        for (const sampleP of [0, 0.25, 0.55, 0.8]) {
            assembly.setAnimationProgress(sampleP)
            figureEnvelopeBounds.union(computePartsBounds(scratchBounds))
        }
        if (assembly.hasArticulatedShowcase) {
            // Also envelope grounded articulation poses (arm raise F170, forward stride F204, opposite stride F244, hero pose F286)
            for (const sampleFrame of [170, 204, 244, 286]) {
                assembly.setShowcaseTime((sampleFrame / STD10_VIRTUAL_FRAMES) * STD10_SHOWCASE_CYCLE_MS, false)
                figureEnvelopeBounds.union(computePartsBounds(scratchBounds))
            }
        }
        assembly.setAnimationProgress(0)
        world.updateMatrixWorld(true)
        const sheetBounds = new THREE.Box3()
        if (assembly.stickerSheet.visible) {
            sheetBounds.setFromObject(assembly.stickerSheet)
        }

        const assembledCenter = assembledBounds.getCenter(new THREE.Vector3())
        const assembledSize = assembledBounds.getSize(new THREE.Vector3())
        const figureEnvelopeCenter = figureEnvelopeBounds.getCenter(new THREE.Vector3())
        const sheetCenter = sheetBounds.isEmpty() ? assembledCenter : sheetBounds.getCenter(new THREE.Vector3())
        const cameraCenter = new THREE.Vector3(
            THREE.MathUtils.lerp(assembledCenter.x, sheetCenter.x, 0.28),
            THREE.MathUtils.lerp(assembledCenter.y, figureEnvelopeCenter.y, 0.42),
            assembledCenter.z,
        )

        const rulerElement = ruler.current!
        const rulerPath = rulerElement.querySelector('path')!
        const rulerLabels = Array.from(rulerElement.querySelectorAll('text'))

        const grid = new THREE.GridHelper(160, 80, '#3a493d', '#242c27')
        grid.position.y = rulerBaseY - 0.1
        scene.add(grid)

        // Lighting rig configured to match EditPage (ambient + hemisphere + view-locked key directional shadow light)
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.18)
        scene.add(ambientLight)

        const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdce5f0, 0.28)
        scene.add(hemiLight)

        const lightRig = new THREE.Group()
        scene.add(lightRig)

        const dirLight = new THREE.DirectionalLight(0xffffff, 2.8)
        dirLight.position.set(-14, 18, 52)
        dirLight.castShadow = true
        dirLight.shadow.mapSize.set(1024, 1024)
        dirLight.shadow.camera.left = -76
        dirLight.shadow.camera.right = 76
        dirLight.shadow.camera.top = 76
        dirLight.shadow.camera.bottom = -76
        dirLight.shadow.camera.near = 1
        dirLight.shadow.camera.far = 220
        dirLight.shadow.normalBias = 0.05
        dirLight.shadow.bias = -0.0005
        lightRig.add(dirLight)
        lightRig.add(dirLight.target)
        dirLight.target.position.set(0, 0, 0)

        const shadowFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(160, 160),
            new THREE.ShadowMaterial({ opacity: 0.35 }),
        )
        shadowFloor.rotation.x = -Math.PI / 2
        shadowFloor.position.y = rulerBaseY - 0.1
        shadowFloor.receiveShadow = true
        scene.add(shadowFloor)

        // Register the gizmo first so it can suspend OrbitControls before a drag starts.
        const transform = new TransformControls(camera, renderer.domElement)
        transform.setMode('translate')
        transform.setSpace('world')
        transform.setSize(0.85)
        scene.add(transform.getHelper())

        const controls = new OrbitControls(camera, renderer.domElement)
        controls.target.copy(cameraCenter)
        controls.enableDamping = false
        controls.minDistance = 10
        controls.maxDistance = 320

        let currentRulerOpacity = assemblyDemoActiveRef.current ? 0 : 1
        let contextIsLost = false
        const liveBounds = new THREE.Box3()

        const applyBuildProgress = (progress: number) => {
            const stage = assembly.setAnimationProgress(progress)
            currentRulerOpacity = stage.rulerOpacity
        }

        const applyDemoFrame = (ms: number, reduced: boolean) => {
            if (assembly.hasArticulatedShowcase) {
                const { rulerOpacity } = assembly.setShowcaseTime(ms, reduced)
                currentRulerOpacity = rulerOpacity
            } else {
                applyBuildProgress(sampleFigureAssemblyProgress(ms, reduced))
            }
        }

        const render = () => {
            if (contextIsLost) return
            if (assembly.guides.visible) assembly.updateGuides()
            lightRig.position.copy(cameraCenter)
            lightRig.quaternion.copy(camera.quaternion)
            renderer.render(scene, camera)

            if (currentRulerOpacity <= 0.01) {
                rulerElement.style.visibility = 'hidden'
                return
            }
            const rulerBounds = assemblyDemoActiveRef.current ? assembledBounds : computeLiveBounds(liveBounds)
            const { width, height } = container.getBoundingClientRect()
            const projected = projectHeightRuler(rulerBounds, rulerBaseY, camera, width, height, heightCm)
            rulerElement.style.visibility = projected ? 'visible' : 'hidden'
            rulerElement.style.opacity = String(currentRulerOpacity)
            if (!projected) return
            rulerElement.setAttribute('viewBox', `0 0 ${width} ${height}`)
            rulerPath.setAttribute('d', projected.path)
            projected.labels.forEach((label, index) => {
                rulerLabels[index]?.setAttribute('x', String(label.x))
                rulerLabels[index]?.setAttribute('y', String(label.y))
                rulerLabels[index]?.setAttribute('display', label.visible ? 'inline' : 'none')
            })
        }

        transform.addEventListener('change', render)
        transform.addEventListener('dragging-changed', () => { controls.enabled = !transform.dragging })

        const viewDir = new THREE.Vector3(1, 0.56, 0.82).normalize()
        const worldUp = new THREE.Vector3(0, 1, 0)
        const camRight = new THREE.Vector3().crossVectors(worldUp, viewDir).normalize()
        const camUp = new THREE.Vector3().crossVectors(viewDir, camRight).normalize()
        const envelopeCorners: THREE.Vector3[] = []
        for (const box of [figureEnvelopeBounds, sheetBounds]) {
            if (box.isEmpty()) continue
            for (let mask = 0; mask < 8; mask++) {
                envelopeCorners.push(new THREE.Vector3(
                    mask & 1 ? box.max.x : box.min.x,
                    mask & 2 ? box.max.y : box.min.y,
                    mask & 4 ? box.max.z : box.min.z,
                ))
            }
        }

        let cameraAdjusted = false
        controls.addEventListener('start', () => { cameraAdjusted = true })
        const frame = () => {
            cameraAdjusted = false
            const { height } = container.getBoundingClientRect()
            const paddingScale = Math.max(1, height / Math.max(height - 80, height / 2, 1))
            const halfFovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
            const assembledSpan = Math.max(assembledSize.y, assembledSize.x / camera.aspect) * 1.42 * paddingScale
            let distance = assembledSpan / (2 * halfFovTan)
            const targetCenter = assemblyDemoActiveRef.current ? cameraCenter : assembledCenter
            if (assemblyDemoActiveRef.current && envelopeCorners.length > 0) {
                const margin = Math.min(paddingScale, 1.1)
                const rel = new THREE.Vector3()
                for (const corner of envelopeCorners) {
                    rel.subVectors(corner, targetCenter)
                    const rx = Math.abs(rel.dot(camRight))
                    const ry = Math.abs(rel.dot(camUp))
                    const rz = rel.dot(viewDir)
                    const neededV = rz + (ry * margin) / halfFovTan
                    const neededH = rz + (rx * margin) / (halfFovTan * camera.aspect)
                    distance = Math.max(distance, neededV, neededH)
                }
            }
            camera.position.copy(targetCenter).addScaledVector(viewDir, distance)
            controls.target.copy(targetCenter)
            controls.update()
            render()
        }

        controls.addEventListener('change', render)

        const raycaster = new THREE.Raycaster()
        let pointer: { id: number; x: number; y: number; moved: boolean; gizmo: boolean } | null = null

        const clearSelection = () => {
            transform.detach()
            transform.dragging = false
            controls.enabled = true
            setSelected(null)
            render()
        }

        let rafId: number | null = null
        let lastFrameMs: number | null = null
        let elapsedMs = 0
        let reducedMotion = isReducedMotionPreferred()

        const cancelLoop = () => {
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId)
                rafId = null
            }
            lastFrameMs = null
        }

        const isPreviewHidden = () => coveredRef.current || document.visibilityState === 'hidden'

        const tick = (nowMs: number) => {
            rafId = null
            if (contextIsLost || !assemblyDemoActiveRef.current || isPreviewHidden()) {
                lastFrameMs = null
                return
            }
            if (lastFrameMs !== null) {
                elapsedMs += Math.min(Math.max(0, nowMs - lastFrameMs), 100)
            }
            lastFrameMs = nowMs
            applyDemoFrame(elapsedMs, reducedMotion)
            render()
            if (!contextIsLost) {
                rafId = window.requestAnimationFrame(tick)
            }
        }

        const startLoop = (resetElapsed: boolean, draw = render) => {
            cancelLoop()
            if (contextIsLost) return
            if (resetElapsed) elapsedMs = 0
            applyDemoFrame(elapsedMs, reducedMotion)
            draw()
            if (!contextIsLost && !isPreviewHidden()) {
                rafId = window.requestAnimationFrame(tick)
            }
        }

        applyAssemblyDemo.current = (active: boolean) => {
            assemblyDemoActiveRef.current = active
            pointer = null
            // The assembled figure needs much less space than the spread-out
            // parts and A4 sheet. Respect a manual orbit or zoom in either mode.
            const draw = cameraAdjusted ? render : frame
            if (active) {
                transform.detach()
                transform.dragging = false
                controls.enabled = true
                setSelected(null)
                if (!contextIsLost) startLoop(true, draw)
            } else {
                cancelLoop()
                applyBuildProgress(1)
                if (!contextIsLost) draw()
            }
        }

        const handleVisibilityChange = () => {
            if (contextIsLost || !assemblyDemoActiveRef.current) return
            if (isPreviewHidden()) {
                cancelLoop()
            } else if (rafId === null) {
                lastFrameMs = null
                rafId = window.requestAnimationFrame(tick)
            }
        }
        recheckVisibility.current = handleVisibilityChange
        document.addEventListener('visibilitychange', handleVisibilityChange)

        const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-reduced-motion: reduce)')
            : null
        const handleMotionChange = () => {
            reducedMotion = Boolean(mql?.matches)
        }
        mql?.addEventListener?.('change', handleMotionChange)

        // Initialize initial pose before first resize/frame
        if (assemblyDemoActiveRef.current) {
            applyDemoFrame(0, reducedMotion)
        } else {
            applyBuildProgress(1)
        }

        const pointerDown = (event: PointerEvent) => {
            if (event.button !== 0 || !event.isPrimary) { pointer = null; return }
            renderer.domElement.focus({ preventScroll: true })
            pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, gizmo: transform.dragging }
        }
        const pointerMove = (event: PointerEvent) => {
            if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) pointer.moved = true
        }
        const pointerUp = (event: PointerEvent) => {
            const click = pointer
            pointer = null
            if (!click || click.id !== event.pointerId || click.moved || click.gizmo || assemblyDemoActiveRef.current) return
            const rect = renderer.domElement.getBoundingClientRect()
            raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera)
            const hit = raycaster.intersectObjects(selectable.filter(mesh => owners.get(mesh)?.pivot.visible), false)[0]
            const preview = hit ? owners.get(hit.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>) : undefined
            if (!preview) { clearSelection(); return }
            transform.attach(preview.pivot)
            setSelected({ parts, item: preview })
            render()
        }
        const cancelPointer = () => {
            pointer = null
            transform.dragging = false
            transform.axis = null
            controls.enabled = true
        }
        const keyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { pointer = null; clearSelection() }
        }

        renderer.domElement.addEventListener('pointerdown', pointerDown)
        renderer.domElement.addEventListener('pointermove', pointerMove)
        renderer.domElement.addEventListener('pointerup', pointerUp)
        renderer.domElement.addEventListener('pointercancel', cancelPointer)
        renderer.domElement.addEventListener('lostpointercapture', cancelPointer)
        renderer.domElement.addEventListener('keydown', keyDown)

        const resize = () => {
            if (contextIsLost) return
            const { width, height } = container.getBoundingClientRect()
            if (!width || !height) return
            camera.aspect = width / height
            camera.updateProjectionMatrix()
            renderer.setSize(width, height)
            frame()
        }
        const observer = new ResizeObserver(resize)
        observer.observe(container)
        resize()

        if (assemblyDemoActiveRef.current) {
            startLoop(true)
        }

        const contextLost = (event: Event) => {
            event.preventDefault()
            contextIsLost = true
            cancelLoop()
            onError()
        }
        const contextRestored = () => {
            contextIsLost = false
            resize()
            if (assemblyDemoActiveRef.current) {
                startLoop(false)
            } else {
                render()
            }
        }
        renderer.domElement.addEventListener('webglcontextlost', contextLost)
        renderer.domElement.addEventListener('webglcontextrestored', contextRestored)

        return () => {
            cancelLoop()
            applyAssemblyDemo.current = () => {}
            recheckVisibility.current = null
            document.removeEventListener('visibilitychange', handleVisibilityChange)
            mql?.removeEventListener?.('change', handleMotionChange)
            observer.disconnect()
            renderer.domElement.removeEventListener('pointerdown', pointerDown)
            renderer.domElement.removeEventListener('pointermove', pointerMove)
            renderer.domElement.removeEventListener('pointerup', pointerUp)
            renderer.domElement.removeEventListener('pointercancel', cancelPointer)
            renderer.domElement.removeEventListener('lostpointercapture', cancelPointer)
            renderer.domElement.removeEventListener('keydown', keyDown)
            transform.removeEventListener('change', render)
            transform.dispose()
            controls.dispose()
            assembly.dispose()
            shadowFloor.geometry.dispose()
            shadowFloor.material.dispose()
            ambientLight.dispose()
            hemiLight.dispose()
            dirLight.dispose()
            grid.geometry.dispose()
            ;(Array.isArray(grid.material) ? grid.material : [grid.material]).forEach(material => material.dispose())
            renderer.domElement.removeEventListener('webglcontextlost', contextLost)
            renderer.domElement.removeEventListener('webglcontextrestored', contextRestored)
            renderer.dispose()
            renderer.forceContextLoss()
            renderer.domElement.remove()
            rulerElement.style.visibility = 'hidden'
        }
    }, [parts, isSlim, modelType, headOuterScale, heightCm, onError])

    const selectedLabel = selectedItem ? (selectedItem.label in partLabels
        ? partLabels[selectedItem.label as PrintPartId]
        : assemblyLabels.parts[selectedItem.label as keyof typeof assemblyLabels.parts]) : ''

    return <div className="relative h-full">
        <div ref={host} className="absolute inset-0" />
        <svg ref={ruler} aria-label={`${heightCm} cm`} role="img" className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden text-white/70" style={{ visibility: 'hidden' }}>
            <path fill="none" stroke="currentColor" strokeWidth="1" />
            {Array.from({ length: heightCm + 1 }, (_, index) => <text key={index} dominantBaseline="middle" fill="currentColor" stroke="#111711" strokeWidth="3" strokeLinejoin="round" paintOrder="stroke" className="text-[10px]">{index === heightCm ? `${heightCm} cm` : index}</text>)}
        </svg>
        <div className="absolute top-3 left-24 right-3 flex flex-wrap justify-end gap-2">
            <label
                htmlFor={assemblyDemoInputId}
                title={assemblyLabels.hint}
                className={`relative flex items-center gap-2 border px-3 py-1.5 text-xs cursor-pointer select-none transition-colors after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 ${
                    assemblyDemoActive
                        ? 'border-[#84c96b]/50 bg-black/60 text-white'
                        : 'border-white/15 bg-black/50 text-white/70 hover:text-white'
                }`}
            >
                <input
                    id={assemblyDemoInputId}
                    name="assemblyDemo"
                    type="checkbox"
                    checked={assemblyDemoActive}
                    onChange={event => {
                        const next = event.target.checked
                        assemblyDemoActiveRef.current = next
                        setAssemblyDemoActive(next)
                        applyAssemblyDemo.current(next)
                    }}
                    className="w-[1.1em] aspect-square m-0 shrink-0 accent-[#4ea632] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#84c96b]"
                />
                <span>{assemblyLabels.toggle}</span>
            </label>
        </div>
        <div className="absolute bottom-3 left-1.5 max-w-[32%] bg-black/65 px-1.5 py-2 text-[10px] leading-relaxed pointer-events-none sm:left-3 sm:max-w-[36%] sm:px-3">
            <div aria-label={assemblyLabels.legend}>
                <div className="text-[#9bd278]">{assemblyLabels.neck}</div>
                <div className="text-[#8cbbe8]">{assemblyLabels.hips}</div>
                <div className="text-[#e9c37b]">{modelType === 'cute7' ? assemblyLabels.tubes.replace('{length}', String(ARM_TUBE_LENGTH_MM)) : assemblyLabels.shoulders}</div>
                {!cuteMode && assemblyLabels.limbs && <div className="text-[#c8a6e8]">{assemblyLabels.limbs}</div>}
            </div>
            {selectedItem && <div className="mt-1 flex flex-wrap items-center gap-3 border-t border-white/15 pt-1 text-xs" role="status"><span className="text-white/80">{selectedLabel}</span><span className="text-red-400">X</span><span className="text-green-400">Y</span><span className="text-blue-400">Z</span></div>}
        </div>
    </div>
}

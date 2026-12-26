import { useEffect, useId, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { MODEL_MM_PER_UNIT } from '../../../lib/minefigure/shared/assemblySettings.js'
import { getCutePartPose } from '../../../lib/minefigure/shared/characterProportions.js'
import { STICKER_FONT_FAMILY } from '../../../lib/minefigure/web_sticker/src/sticker/mergedComposer.js'
import { projectHeightRuler } from '../print/heightRuler'
import type { OrigamiFaceName, OrigamiLayout, OrigamiPartId } from './origamiLayout'
import { getOverlayFaceMetrics, type DualLayerPlan, type SupportAnchor } from './origamiDualLayer'
import type { PartFaceCanvasMap } from './origamiEngine'
import {
    buildMiteredPrismWallPositions,
    computeSafeMinSupportFold,
    computeUnfoldedPartPoses,
    evaluateOrigamiGlobalStage,
    evaluateOrigamiPartStage,
    sampleOrigamiDemoProgress,
} from './origamiFoldAnimation'

const HALF_PI = Math.PI / 2
const TRI_FOLD_ANGLE = (2 * Math.PI) / 3

interface FloatingOverlayRef {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>
    baseZ: number
    hoverOffsetZ: number
}

interface SupportMaterialEntry {
    material: THREE.MeshLambertMaterial
    baseColor: THREE.Color
}

interface AnimatedSupportRef {
    root: THREE.Group
    leftWingPivot: THREE.Group
    rightWingPivot: THREE.Group
    topCapPivot: THREE.Group
    bottomCapPivot: THREE.Group
    hoverOffsetZ: number
    minFold: number
}

interface GlueTabHingeRef {
    pivot: THREE.Group
    maxAngle: number
}

interface OrigamiPreviewItem {
    id: OrigamiPartId
    pivot: THREE.Group
    faceMeshes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>[]
    faceFrontMaterials: Record<OrigamiFaceName, THREE.MeshLambertMaterial>
    faceFrames: Record<OrigamiFaceName, THREE.Group>
    widthWorld: number
    heightWorld: number
    depthWorld: number
    taper: number
    topHinge: THREE.Group
    bottomHinge: THREE.Group
    leftHinge: THREE.Group
    rightHinge: THREE.Group
    backHinge: THREE.Group
    backHingeAxis: 'x' | 'y'
    tabHinges: GlueTabHingeRef[]
    assembledPos: THREE.Vector3
    assembledQuat: THREE.Quaternion
    assembledInvMatrix: THREE.Matrix4
    unfoldedPos: THREE.Vector3
    unfoldedQuat: THREE.Quaternion
}

interface JointGuide {
    from: { item: OrigamiPreviewItem; local: THREE.Vector3 }
    to: { item: OrigamiPreviewItem; local: THREE.Vector3 }
    line: THREE.LineSegments<THREE.BufferGeometry, THREE.LineDashedMaterial>
    baseOpacity: number
}

export interface OrigamiPreviewProps {
    layout: OrigamiLayout
    faceCanvases: PartFaceCanvasMap
    overlayFaceCanvases?: PartFaceCanvasMap
    dualPlan?: DualLayerPlan
    includeOverlay: boolean
    onToggleOverlay: (next: boolean) => void
    partLabels: Record<OrigamiPartId, string>
    foldDemoLabel: string
    foldDemoHint?: string
    overlayLabel: string
    overlayHint: string
    xrayLabel?: string
    xrayHint?: string
    onError: () => void
}

const ALL_FACES: readonly OrigamiFaceName[] = ['front', 'back', 'top', 'bottom', 'left', 'right']
const PART_INDEX_MAP: Record<OrigamiPartId, number> = {
    head: 0,
    torso: 1,
    leftArm: 2,
    rightArm: 3,
    leftLeg: 4,
    rightLeg: 5,
}

function createFaceTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas)
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.generateMipmaps = false
    tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    return tex
}

function createMarkedBaseFaceTexture(
    baseFaceCanvas: HTMLCanvasElement,
    baseW: number,
    baseH: number,
    taperTopFactor: number,
    markers: ReadonlyArray<{ anchor: SupportAnchor; lx: number; ly: number; side: number }>,
): THREE.CanvasTexture | null {
    if (typeof document === 'undefined' || markers.length === 0) return null
    const cellPx = 64
    const canvasW = Math.max(64, baseFaceCanvas.width * cellPx)
    const canvasH = Math.max(64, baseFaceCanvas.height * cellPx)
    const canvas = document.createElement('canvas')
    canvas.width = canvasW
    canvas.height = canvasH
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof ctx.drawImage !== 'function' || typeof ctx.beginPath !== 'function') return null

    ctx.imageSmoothingEnabled = false
    ctx.drawImage(baseFaceCanvas, 0, 0, canvasW, canvasH)

    const baseData = baseFaceCanvas.getContext('2d')?.getImageData(0, 0, baseFaceCanvas.width, baseFaceCanvas.height).data
    const pxPerWorld = Math.min(canvasW / Math.max(1e-4, baseW), canvasH / Math.max(1e-4, baseH))

    const toCanvasPt = (x3d: number, y3d: number): [number, number] => {
        const v = 0.5 - y3d / baseH
        const rowW = baseW * (1 - taperTopFactor * (1 - v))
        const u = x3d / Math.max(1e-4, rowW) + 0.5
        return [u * canvasW, v * canvasH]
    }

    for (const { anchor, lx, ly, side } of markers) {
        let lum = 200
        if (baseData) {
            const vSample = Math.min(0.999, Math.max(0, 0.5 - ly / baseH))
            const rowWSample = baseW * (1 - taperTopFactor * (1 - vSample))
            const uSample = Math.min(0.999, Math.max(0, lx / Math.max(1e-4, rowWSample) + 0.5))
            const px = Math.min(baseFaceCanvas.width - 1, Math.max(0, Math.floor(uSample * baseFaceCanvas.width)))
            const py = Math.min(baseFaceCanvas.height - 1, Math.max(0, Math.floor(vSample * baseFaceCanvas.height)))
            const idx = (py * baseFaceCanvas.width + px) * 4
            lum = 0.299 * baseData[idx] + 0.587 * baseData[idx + 1] + 0.114 * baseData[idx + 2]
        }

        const isDark = lum < 135
        const fg = isDark ? '#ffffff' : '#0f172a'
        const halo = isDark ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.88)'
        const badgeFill = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.13)'

        const markerSide = side * 0.94
        const hTri = markerSide * (Math.sqrt(3) / 2)
        const apex = toCanvasPt(lx, ly + hTri / 2)
        const br = toCanvasPt(lx + markerSide / 2, ly - hTri / 2)
        const bl = toCanvasPt(lx - markerSide / 2, ly - hTri / 2)
        const centroid = toCanvasPt(lx, ly - hTri / 6)

        const traceTriangle = () => {
            ctx.beginPath()
            ctx.moveTo(apex[0], apex[1])
            ctx.lineTo(br[0], br[1])
            ctx.lineTo(bl[0], bl[1])
            ctx.closePath()
        }

        ctx.save()
        ctx.lineJoin = 'round'

        traceTriangle()
        ctx.fillStyle = badgeFill
        ctx.fill()

        traceTriangle()
        ctx.strokeStyle = halo
        ctx.lineWidth = Math.max(2, markerSide * pxPerWorld * 0.11)
        ctx.stroke()

        traceTriangle()
        ctx.strokeStyle = fg
        ctx.lineWidth = Math.max(1.2, markerSide * pxPerWorld * 0.06)
        ctx.stroke()

        const text = String(anchor.index)
        const digits = text.length
        const fontRatio = digits >= 3 ? 0.27 : digits === 2 ? 0.34 : 0.42
        const fontPx = Math.max(9, Math.round(markerSide * pxPerWorld * fontRatio))
        ctx.font = `${fontPx}px ${STICKER_FONT_FAMILY}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const ty = centroid[1] + fontPx * 0.03
        if (typeof ctx.strokeText === 'function') {
            ctx.strokeStyle = halo
            ctx.lineWidth = Math.max(1.6, fontPx * 0.2)
            ctx.strokeText(text, centroid[0], ty)
        }
        ctx.fillStyle = fg
        ctx.fillText(text, centroid[0], ty)
        ctx.restore()
    }

    const tex = new THREE.CanvasTexture(canvas)
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 4
    tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    return tex
}

function applyLinearTaperX(geometry: THREE.BufferGeometry, height: number, taper: number) {
    if (!taper) return
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
        const t = Math.max(0, Math.min(1, (pos.getY(i) + height / 2) / height))
        pos.setX(i, pos.getX(i) * (1 - taper * t))
    }
    pos.needsUpdate = true
    geometry.computeVertexNormals()
}

function isReducedMotionPreferred(): boolean {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function OrigamiPreview({
    layout,
    faceCanvases,
    overlayFaceCanvases,
    dualPlan,
    includeOverlay,
    onToggleOverlay,
    partLabels,
    foldDemoLabel,
    foldDemoHint,
    overlayLabel,
    overlayHint,
    xrayLabel,
    xrayHint,
    onError,
}: OrigamiPreviewProps) {
    const isDual = Boolean(dualPlan && overlayFaceCanvases)
    const foldDemoInputId = useId()
    const host = useRef<HTMLDivElement>(null)
    const ruler = useRef<SVGSVGElement>(null)
    const applyXray = useRef<(value: boolean) => void>(() => {})
    const applyFoldDemo = useRef<(active: boolean) => void>(() => {})

    const [foldDemoActive, setFoldDemoActive] = useState(true)
    const foldDemoActiveRef = useRef(true)

    const [selected, setSelected] = useState<{ key: PartFaceCanvasMap; id: OrigamiPartId } | null>(null)
    const [xrayState, setXrayState] = useState<{ key: PartFaceCanvasMap; active: boolean } | null>(null)
    const selectedId = selected?.key === faceCanvases ? selected.id : null
    const xrayActive = xrayState?.key === faceCanvases && xrayState.active
    const xrayActiveRef = useRef(false)
    const lastXrayKeyRef = useRef<PartFaceCanvasMap | null>(null)

    useEffect(() => {
        if (lastXrayKeyRef.current !== faceCanvases) {
            lastXrayKeyRef.current = faceCanvases
            xrayActiveRef.current = false
        }
        const container = host.current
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
        renderer.toneMappingExposure = 1.0
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFShadowMap
        renderer.domElement.style.touchAction = 'none'
        renderer.domElement.tabIndex = 0
        container.appendChild(renderer.domElement)

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(35, 1, 1.0, 420)

        const unit = layout.mmPerPixel / MODEL_MM_PER_UNIT
        const mmToWorld = 1 / MODEL_MM_PER_UNIT
        const tabWorld = layout.tabMm * mmToWorld
        const isCute = layout.shape === 'cute'
        const armW = layout.isSlim ? 3 : 4
        const hasDualElements = Boolean(dualPlan && dualPlan.islands.length > 0 && overlayFaceCanvases)

        const getPose = (id: OrigamiPartId): { pos: [number, number, number]; rotZ: number } => {
            if (isCute) {
                const pose = getCutePartPose(PART_INDEX_MAP[id], layout.isSlim)
                return { pos: pose.position as [number, number, number], rotZ: pose.rotationZ }
            }
            const armCenterX = 4 + armW / 2
            const stdCenters: Record<OrigamiPartId, [number, number, number]> = {
                head: [0, 28, 0],
                torso: [0, 18, 0],
                leftArm: [armCenterX, 18, 0],
                rightArm: [-armCenterX, 18, 0],
                leftLeg: [2, 6, 0],
                rightLeg: [-2, 6, 0],
            }
            return { pos: stdCenters[id], rotZ: 0 }
        }

        const textures: THREE.CanvasTexture[] = []
        const disposableGeometries = new Set<THREE.BufferGeometry>()
        const disposableMaterials = new Set<THREE.Material>()
        const allOverlays: FloatingOverlayRef[] = []
        const supportMaterials = new Map<string, SupportMaterialEntry>()
        const sharedSupportWallGeometries = new Map<string, THREE.BufferGeometry>()
        const sharedSupportCapGeometries = new Map<string, THREE.BufferGeometry>()
        const animatedSupports: AnimatedSupportRef[] = []
        const items: OrigamiPreviewItem[] = []
        const byId = new Map<OrigamiPartId, OrigamiPreviewItem>()

        const paperBackMat = new THREE.MeshLambertMaterial({ color: 0xebe8e0, side: THREE.BackSide })
        const glueTabMat = new THREE.MeshLambertMaterial({ color: 0xdfdcd2, side: THREE.DoubleSide })
        const edgesMat = new THREE.LineBasicMaterial({ color: 0x0b0f0b, transparent: true, opacity: 0.2 })
        const tabEdgesMat = new THREE.LineBasicMaterial({ color: 0x4b5249, transparent: true, opacity: 0.25 })
        disposableMaterials.add(paperBackMat)
        disposableMaterials.add(glueTabMat)
        disposableMaterials.add(edgesMat)
        disposableMaterials.add(tabEdgesMat)

        const anchorsByFace = new Map<string, SupportAnchor[]>()
        const islandPixelsById = new Map<string, Set<string>>()
        if (dualPlan) {
            for (const island of dualPlan.islands) {
                islandPixelsById.set(island.id, new Set(island.pixels.map(([x, y]) => `${x},${y}`)))
            }
            for (const anchor of dualPlan.supports) {
                const key = `${anchor.partId}:${anchor.faceName}`
                const list = anchorsByFace.get(key)
                if (list) list.push(anchor)
                else anchorsByFace.set(key, [anchor])
            }
        }

        interface OverlayFaceCollider {
            partId: OrigamiPartId
            faceFrame: THREE.Group
            invMatrix: THREE.Matrix4
            standoffWorld: number
            shiftYWorld: number
            outerW: number
            outerH: number
            taperTopFactor: number
            gridW: number
            gridH: number
            occupiedSet: Set<string>
        }
        const overlayColliders: OverlayFaceCollider[] = []

        for (const part of layout.parts) {
            const W = part.sizeMm[0] * mmToWorld
            const H = part.sizeMm[1] * mmToWorld
            const D = part.sizeMm[2] * mmToWorld
            const taper = part.taper
            const Wtop = W * (1 - taper)
            const dx = (W - Wtop) / 2
            const Hside = taper ? Math.hypot(H, dx) : H
            const tilt = taper ? Math.atan2(dx, H) : 0
            const midX = (W + Wtop) / 4

            const pivot = new THREE.Group()
            const faceMeshes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>[] = []
            const faceFrontMaterials = {} as Record<OrigamiFaceName, THREE.MeshLambertMaterial>
            const faceFrames = {} as Record<OrigamiFaceName, THREE.Group>
            const tabHinges: GlueTabHingeRef[] = []

            const makeFacePanel = (faceName: OrigamiFaceName, planeW: number, planeH: number, faceTaper = 0) => {
                const panelGroup = new THREE.Group()
                const geo = faceTaper
                    ? new THREE.PlaneGeometry(planeW, planeH, 8, 8)
                    : new THREE.PlaneGeometry(planeW, planeH)
                if (faceTaper) applyLinearTaperX(geo, planeH, faceTaper)
                disposableGeometries.add(geo)

                const tex = createFaceTexture(faceCanvases[part.id][faceName])
                textures.push(tex)
                const frontMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.FrontSide })
                disposableMaterials.add(frontMat)
                faceFrontMaterials[faceName] = frontMat

                const frontMesh = new THREE.Mesh(geo, frontMat)
                frontMesh.castShadow = true
                frontMesh.receiveShadow = true

                const backMesh = new THREE.Mesh(geo, paperBackMat)
                backMesh.castShadow = true
                backMesh.receiveShadow = true

                const edgesGeo = new THREE.EdgesGeometry(geo)
                disposableGeometries.add(edgesGeo)
                const edges = new THREE.LineSegments(edgesGeo, edgesMat)
                frontMesh.add(edges)

                panelGroup.add(frontMesh, backMesh)
                faceMeshes.push(frontMesh)
                faceFrames[faceName] = panelGroup
                return panelGroup
            }

            const addGlueTab = (
                parentPanel: THREE.Group,
                px: number,
                py: number,
                mountRotZ: number,
                edgeLen: number,
                maxAngle = HALF_PI + 0.04,
            ) => {
                const tabMount = new THREE.Group()
                tabMount.position.set(px, py, 0)
                tabMount.rotation.z = mountRotZ
                parentPanel.add(tabMount)

                const tabPivot = new THREE.Group()
                tabMount.add(tabPivot)

                const bevel = Math.min(tabWorld * 0.75, edgeLen * 0.22)
                const tabShape = new THREE.Shape()
                tabShape.moveTo(-edgeLen / 2, 0)
                tabShape.lineTo(edgeLen / 2, 0)
                tabShape.lineTo(edgeLen / 2 - bevel, tabWorld)
                tabShape.lineTo(-edgeLen / 2 + bevel, tabWorld)
                tabShape.closePath()

                const tabGeo = new THREE.ShapeGeometry(tabShape)
                disposableGeometries.add(tabGeo)
                const tabMesh = new THREE.Mesh(tabGeo, glueTabMat)
                const tabEdgeGeo = new THREE.EdgesGeometry(tabGeo)
                disposableGeometries.add(tabEdgeGeo)
                tabMesh.add(new THREE.LineSegments(tabEdgeGeo, tabEdgesMat))
                tabPivot.add(tabMesh)

                tabHinges.push({ pivot: tabPivot, maxAngle })
            }

            const frontPanel = makeFacePanel('front', W, H, taper)
            frontPanel.position.set(0, 0, D / 2)
            pivot.add(frontPanel)

            const topHinge = new THREE.Group()
            topHinge.position.set(0, H / 2, 0)
            frontPanel.add(topHinge)
            const topPanel = makeFacePanel('top', Wtop, D, 0)
            topPanel.position.set(0, D / 2, 0)
            topHinge.add(topPanel)

            const bottomHinge = new THREE.Group()
            bottomHinge.position.set(0, -H / 2, 0)
            frontPanel.add(bottomHinge)
            const bottomPanel = makeFacePanel('bottom', W, D, 0)
            bottomPanel.position.set(0, -D / 2, 0)
            bottomHinge.add(bottomPanel)

            const leftMount = new THREE.Group()
            leftMount.position.set(midX, 0, 0)
            leftMount.rotation.z = tilt
            frontPanel.add(leftMount)
            const leftHinge = new THREE.Group()
            leftMount.add(leftHinge)
            const leftPanel = makeFacePanel('left', D, Hside, 0)
            leftPanel.position.set(D / 2, 0, 0)
            leftHinge.add(leftPanel)

            const rightMount = new THREE.Group()
            rightMount.position.set(-midX, 0, 0)
            rightMount.rotation.z = -tilt
            frontPanel.add(rightMount)
            const rightHinge = new THREE.Group()
            rightMount.add(rightHinge)
            const rightPanel = makeFacePanel('right', D, Hside, 0)
            rightPanel.position.set(-D / 2, 0, 0)
            rightHinge.add(rightPanel)

            const backHinge = new THREE.Group()
            let backHingeAxis: 'x' | 'y'
            if (taper > 0) {
                backHingeAxis = 'x'
                backHinge.position.set(0, D, 0)
                topHinge.add(backHinge)
                const backPanel = makeFacePanel('back', W, H, taper)
                backPanel.position.set(0, H / 2, 0)
                backPanel.rotation.z = Math.PI
                backHinge.add(backPanel)
            } else {
                backHingeAxis = 'y'
                backHinge.position.set(D, 0, 0)
                leftHinge.add(backHinge)
                const backPanel = makeFacePanel('back', W, H, 0)
                backPanel.position.set(W / 2, 0, 0)
                backHinge.add(backPanel)
            }

            // 7 beveled trapezoidal glue tabs matching origamiLayout.ts
            addGlueTab(topPanel, -Wtop / 2, 0, HALF_PI, D)
            addGlueTab(topPanel, Wtop / 2, 0, -HALF_PI, D)
            addGlueTab(bottomPanel, -W / 2, 0, HALF_PI, D, HALF_PI + tilt + 0.04)
            addGlueTab(bottomPanel, 0, -D / 2, Math.PI, W)
            addGlueTab(bottomPanel, W / 2, 0, -HALF_PI, D, HALF_PI + tilt + 0.04)
            if (taper > 0) {
                addGlueTab(leftPanel, D / 2, 0, -HALF_PI, Hside)
                addGlueTab(rightPanel, -D / 2, 0, HALF_PI, Hside)
            } else {
                addGlueTab(topPanel, 0, D / 2, 0, Wtop)
                addGlueTab(faceFrames.back, W / 2, 0, -HALF_PI, H)
            }

            if (dualPlan && overlayFaceCanvases) {
                for (const faceName of ALL_FACES) {
                    const faceIslands = dualPlan.islands.filter(i => i.partId === part.id && i.faceName === faceName)
                    if (faceIslands.length === 0) continue

                    const faceSpec = part.faces.find(f => f.name === faceName)
                    if (!faceSpec) continue
                    const metrics = getOverlayFaceMetrics(part, faceSpec, layout.modelId)
                    const standoffWorld = metrics.standoffMm * mmToWorld
                    const shiftYWorld = metrics.shiftYMm * mmToWorld
                    const faceGroup = faceFrames[faceName]

                    const ovTex = createFaceTexture(overlayFaceCanvases[part.id][faceName])
                    textures.push(ovTex)
                    const outerW = metrics.outerWidthMm * mmToWorld
                    const outerH = metrics.outerHeightMm * mmToWorld
                    const planeGeo = metrics.taperTopFactor
                        ? new THREE.PlaneGeometry(outerW, outerH, 8, 8)
                        : new THREE.PlaneGeometry(outerW, outerH)
                    if (metrics.taperTopFactor) applyLinearTaperX(planeGeo, outerH, metrics.taperTopFactor)
                    disposableGeometries.add(planeGeo)

                    const planeMat = new THREE.MeshLambertMaterial({
                        map: ovTex,
                        transparent: true,
                        alphaTest: 0.5,
                        opacity: 1,
                        side: THREE.DoubleSide,
                    })
                    disposableMaterials.add(planeMat)

                    const ovMesh = new THREE.Mesh(planeGeo, planeMat)
                    ovMesh.position.set(0, shiftYWorld, standoffWorld)
                    ovMesh.castShadow = true
                    ovMesh.receiveShadow = true
                    faceGroup.add(ovMesh)

                    allOverlays.push({
                        mesh: ovMesh,
                        baseZ: standoffWorld,
                        hoverOffsetZ: Math.max(standoffWorld * 2.8, 5.5 * mmToWorld),
                    })

                    const occupiedSet = new Set<string>()
                    for (const isl of faceIslands) {
                        for (const [px, py] of isl.pixels) occupiedSet.add(`${px},${py}`)
                    }
                    overlayColliders.push({
                        partId: part.id,
                        faceFrame: faceGroup,
                        invMatrix: new THREE.Matrix4(),
                        standoffWorld,
                        shiftYWorld,
                        outerW,
                        outerH,
                        taperTopFactor: metrics.taperTopFactor,
                        gridW: faceSpec.gridW,
                        gridH: faceSpec.gridH,
                        occupiedSet,
                    })
                }
            }

            const pose = getPose(part.id)
            const assembledPos = new THREE.Vector3(pose.pos[0] * unit, pose.pos[1] * unit, pose.pos[2] * unit)
            const assembledQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, pose.rotZ))
            pivot.position.copy(assembledPos)
            pivot.quaternion.copy(assembledQuat)
            scene.add(pivot)

            const item: OrigamiPreviewItem = {
                id: part.id,
                pivot,
                faceMeshes,
                faceFrontMaterials,
                faceFrames,
                widthWorld: W,
                heightWorld: H,
                depthWorld: D,
                taper,
                topHinge,
                bottomHinge,
                leftHinge,
                rightHinge,
                backHinge,
                backHingeAxis,
                tabHinges,
                assembledPos,
                assembledQuat,
                assembledInvMatrix: new THREE.Matrix4(),
                unfoldedPos: assembledPos.clone(),
                unfoldedQuat: assembledQuat.clone(),
            }
            items.push(item)
            byId.set(part.id, item)
        }

        // Fold all 6 base parts to their assembled 3D matrices so we can build non-clipping 3D supports
        for (const item of items) {
            item.topHinge.rotation.x = -HALF_PI
            item.bottomHinge.rotation.x = HALF_PI
            item.leftHinge.rotation.y = HALF_PI
            item.rightHinge.rotation.y = -HALF_PI
            if (item.backHingeAxis === 'x') item.backHinge.rotation.x = -HALF_PI
            else item.backHinge.rotation.y = HALF_PI
            item.pivot.position.copy(item.assembledPos)
            item.pivot.quaternion.copy(item.assembledQuat)
        }
        scene.updateMatrixWorld(true)
        for (const item of items) {
            item.assembledInvMatrix.copy(item.pivot.matrixWorld).invert()
        }
        for (const oc of overlayColliders) {
            oc.invMatrix.copy(oc.faceFrame.matrixWorld).invert()
        }

        if (dualPlan && overlayFaceCanvases) {
            const acceptedCrossPartSupports: { partId: OrigamiPartId; worldCenter: THREE.Vector3; radius: number }[] = []
            const scratchWorld = new THREE.Vector3()
            const scratchLocal = new THREE.Vector3()
            const solidClearance = 0.04 * mmToWorld

            const isSupportPrismCollisionFree = (
                partId: OrigamiPartId,
                faceMatrixWorld: THREE.Matrix4,
                lx: number,
                ly: number,
                side: number,
                zBot: number,
                zTop: number,
            ): boolean => {
                const hTri = side * (Math.sqrt(3) / 2)
                const xySamples: [number, number][] = [
                    [lx - side / 2, ly - hTri / 2],
                    [lx + side / 2, ly - hTri / 2],
                    [lx, ly + hTri / 2],
                    [lx, ly - hTri / 2],
                    [lx - side / 4, ly],
                    [lx + side / 4, ly],
                    [lx, ly - hTri / 6],
                ]
                const zMid = (zBot + zTop) / 2
                const zSamples = [zBot, zMid, zTop]

                for (const pz of zSamples) {
                    for (const [px, py] of xySamples) {
                        scratchWorld.set(px, py, pz).applyMatrix4(faceMatrixWorld)

                        for (const other of items) {
                            if (other.id === partId) continue
                            scratchLocal.copy(scratchWorld).applyMatrix4(other.assembledInvMatrix)
                            if (
                                Math.abs(scratchLocal.y) < other.heightWorld / 2 + solidClearance
                                && Math.abs(scratchLocal.z) < other.depthWorld / 2 + solidClearance
                            ) {
                                const ty = Math.max(0, Math.min(1, (scratchLocal.y + other.heightWorld / 2) / other.heightWorld))
                                const halfW = (other.widthWorld * (1 - other.taper * ty)) / 2
                                if (Math.abs(scratchLocal.x) < halfW + solidClearance) {
                                    return false
                                }
                            }
                        }

                        for (const oc of overlayColliders) {
                            if (oc.partId === partId) continue
                            scratchLocal.copy(scratchWorld).applyMatrix4(oc.invMatrix)
                            if (scratchLocal.z > -0.02 * mmToWorld && scratchLocal.z < oc.standoffWorld + solidClearance) {
                                const ovV = 0.5 - (scratchLocal.y - oc.shiftYWorld) / oc.outerH
                                if (ovV >= -0.005 && ovV <= 1.005) {
                                    const clampedV = Math.max(0, Math.min(0.999999, ovV))
                                    const rowW = oc.outerW * (1 - oc.taperTopFactor * (1 - clampedV))
                                    const ovU = scratchLocal.x / rowW + 0.5
                                    if (ovU >= -0.005 && ovU <= 1.005) {
                                        const gx = Math.min(oc.gridW - 1, Math.max(0, Math.floor(ovU * oc.gridW)))
                                        const gy = Math.min(oc.gridH - 1, Math.max(0, Math.floor(clampedV * oc.gridH)))
                                        if (oc.occupiedSet.has(`${gx},${gy}`)) {
                                            return false
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                const worldCenter = new THREE.Vector3(lx, ly - hTri / 6, zMid).applyMatrix4(faceMatrixWorld)
                const radius = Math.hypot(side * 0.58, (zTop - zBot) * 0.5)
                for (const peer of acceptedCrossPartSupports) {
                    if (peer.partId === partId) continue
                    if (worldCenter.distanceTo(peer.worldCenter) < radius + peer.radius + 0.025 * mmToWorld) {
                        return false
                    }
                }
                return true
            }

            for (const part of layout.parts) {
                const item = byId.get(part.id)!
                for (const faceName of ALL_FACES) {
                    const faceAnchors = anchorsByFace.get(`${part.id}:${faceName}`) || []
                    if (faceAnchors.length === 0) continue

                    const faceSpec = part.faces.find(f => f.name === faceName)
                    if (!faceSpec) continue
                    const metrics = getOverlayFaceMetrics(part, faceSpec, layout.modelId)
                    const standoffWorld = metrics.standoffMm * mmToWorld
                    const baseW = metrics.baseWidthMm * mmToWorld
                    const baseH = metrics.baseHeightMm * mmToWorld
                    const outerW = metrics.outerWidthMm * mmToWorld
                    const outerH = metrics.outerHeightMm * mmToWorld
                    const shiftY = metrics.shiftYMm * mmToWorld
                    const faceGroup = item.faceFrames[faceName]
                    const faceMatrixWorld = faceGroup.matrixWorld

                    // Inset prism vertically below standoffWorld and above z = 0 to eliminate top/bottom bleed
                    const zGap = Math.min(0.03 * mmToWorld, standoffWorld * 0.045)
                    const zBot = zGap
                    const zTop = Math.max(zGap + 0.04 * mmToWorld, standoffWorld - zGap)
                    const prismH = zTop - zBot
                    const zMid = (zBot + zTop) / 2
                    const paperThick = Math.min(0.18 * mmToWorld, prismH * 0.22)

                    interface ResolvedFaceSupport {
                        anchor: SupportAnchor
                        lx: number
                        ly: number
                        side: number
                    }
                    const resolvedFaceSupports: ResolvedFaceSupport[] = []

                    const staysInsideIslandAndBase = (
                        lx: number,
                        ly: number,
                        side: number,
                        islandSet: Set<string> | undefined,
                    ): boolean => {
                        const hTri = side * (Math.sqrt(3) / 2)
                        const edgeMargin = 0.05 * mmToWorld
                        const corners: [number, number][] = [
                            [lx - side / 2, ly - hTri / 2],
                            [lx + side / 2, ly - hTri / 2],
                            [lx, ly + hTri / 2],
                        ]
                        for (const [cx, cy] of corners) {
                            if (Math.abs(cy) > baseH / 2 - edgeMargin) return false
                            const baseV = 0.5 - cy / baseH
                            const baseRowW = baseW * (1 - metrics.taperTopFactor * (1 - baseV))
                            if (Math.abs(cx) > baseRowW / 2 - edgeMargin) return false

                            if (islandSet) {
                                const ovV = 0.5 - (cy - shiftY) / outerH
                                if (ovV <= 0.002 || ovV >= 0.998) return false
                                const ovRowW = outerW * (1 - metrics.taperTopFactor * (1 - ovV))
                                const ovU = cx / ovRowW + 0.5
                                if (ovU <= 0.002 || ovU >= 0.998) return false
                                const gx = Math.floor(ovU * faceSpec.gridW)
                                const gy = Math.floor(ovV * faceSpec.gridH)
                                if (!islandSet.has(`${gx},${gy}`)) return false
                            }
                        }
                        for (const peer of resolvedFaceSupports) {
                            const peerH = peer.side * (Math.sqrt(3) / 2)
                            if (
                                Math.abs(lx - peer.lx) < (side + peer.side) * 0.54
                                && Math.abs(ly - peer.ly) < (hTri + peerH) * 0.54
                            ) {
                                return false
                            }
                        }
                        return true
                    }

                    const maxWingArcReachYFactor = 1 - Math.sqrt(3) / 4 // sin(90°) - sqrt(3)/4 = 0.5670 at 90° mid-fold
                    for (const anchor of faceAnchors) {
                        const lx0 = anchor.faceOffsetXMm * mmToWorld
                        const ly0 = -anchor.faceOffsetYMm * mmToWorld
                        const maxArcSide = Math.max(
                            0.25 * mmToWorld,
                            (baseH / 2 - Math.abs(ly0) - 0.04 * mmToWorld) / maxWingArcReachYFactor,
                        )
                        const side0 = Math.min(anchor.sideMm * 0.95 * mmToWorld, maxArcSide)
                        const islandSet = islandPixelsById.get(anchor.islandId)

                        let chosen: { lx: number; ly: number; side: number } | null = null
                        if (isSupportPrismCollisionFree(part.id, faceMatrixWorld, lx0, ly0, side0, zBot, zTop)) {
                            chosen = { lx: lx0, ly: ly0, side: side0 }
                        } else {
                            // Try gentle nudge/trim within the same opaque outer island & base face to rescue grazed exterior corners
                            const dirs: [number, number][] = [
                                [0, -1], [0, 1], [-1, 0], [1, 0],
                                [-1, -1], [1, -1], [-1, 1], [1, 1],
                            ]
                            search: for (const scale of [0.88, 0.74, 0.60]) {
                                const candSide = side0 * scale
                                for (const stepMul of [0.35, 0.75, 1.2]) {
                                    const step = side0 * stepMul
                                    for (const [dxDir, dyDir] of dirs) {
                                        const candLx = lx0 + dxDir * step
                                        const candLy = ly0 + dyDir * step
                                        if (
                                            staysInsideIslandAndBase(candLx, candLy, candSide, islandSet)
                                            && isSupportPrismCollisionFree(part.id, faceMatrixWorld, candLx, candLy, candSide, zBot, zTop)
                                        ) {
                                            chosen = { lx: candLx, ly: candLy, side: candSide }
                                            break search
                                        }
                                    }
                                }
                            }
                        }

                        if (!chosen) continue
                        resolvedFaceSupports.push({ anchor, ...chosen })
                        const hTri = chosen.side * (Math.sqrt(3) / 2)
                        acceptedCrossPartSupports.push({
                            partId: part.id,
                            worldCenter: new THREE.Vector3(chosen.lx, chosen.ly - hTri / 6, zMid).applyMatrix4(faceMatrixWorld),
                            radius: Math.hypot(chosen.side * 0.58, prismH * 0.5),
                        })
                    }

                    if (resolvedFaceSupports.length > 0) {
                        const markedTex = createMarkedBaseFaceTexture(
                            faceCanvases[part.id][faceName],
                            baseW,
                            baseH,
                            metrics.taperTopFactor,
                            resolvedFaceSupports,
                        )
                        if (markedTex) {
                            textures.push(markedTex)
                            item.faceFrontMaterials[faceName].map = markedTex
                            item.faceFrontMaterials[faceName].needsUpdate = true
                        }
                    }

                    for (let idx = 0; idx < resolvedFaceSupports.length; idx++) {
                        const { anchor, lx, ly, side } = resolvedFaceSupports[idx]
                        const peers = resolvedFaceSupports.filter((_, j) => j !== idx)
                        const baseV = Math.max(0, Math.min(1, 0.5 - ly / baseH))
                        const baseHalfRowW = (baseW * (1 - metrics.taperTopFactor * (1 - baseV))) / 2
                        const minFold = computeSafeMinSupportFold(lx, ly, side, baseHalfRowW, peers)

                        const baseColor = new THREE.Color(
                            anchor.color[0] / 255,
                            anchor.color[1] / 255,
                            anchor.color[2] / 255,
                        ).lerp(new THREE.Color('#d8dee6'), 0.35)

                        const getSupportMaterial = (doubleSide: boolean) => {
                            const matKey = `${baseColor.getHexString()}:${doubleSide ? 'd' : 's'}`
                            const existing = supportMaterials.get(matKey)
                            if (existing) return existing.material
                            const material = new THREE.MeshLambertMaterial({
                                color: baseColor.clone(),
                                ...(doubleSide ? { side: THREE.DoubleSide } : {}),
                            })
                            disposableMaterials.add(material)
                            supportMaterials.set(matKey, { material, baseColor: baseColor.clone() })
                            return material
                        }
                        const wallMat = getSupportMaterial(false)
                        const capMat = getSupportMaterial(true)

                        const hTri = side * (Math.sqrt(3) / 2)
                        const mitered = buildMiteredPrismWallPositions(side, paperThick, prismH)
                        const wallGeoKey = `${side.toFixed(4)}:${paperThick.toFixed(4)}:${prismH.toFixed(4)}`
                        let wallGeo = sharedSupportWallGeometries.get(wallGeoKey)
                        if (!wallGeo) {
                            wallGeo = new THREE.BufferGeometry()
                            wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(mitered.positions, 3))
                            wallGeo.computeVertexNormals()
                            disposableGeometries.add(wallGeo)
                            sharedSupportWallGeometries.set(wallGeoKey, wallGeo)
                        }

                        const supportRoot = new THREE.Group()
                        supportRoot.position.set(lx, ly, 0)
                        faceGroup.add(supportRoot)

                        const centerWall = new THREE.Mesh(wallGeo, wallMat)
                        centerWall.position.set(0, -hTri / 2, zMid)
                        supportRoot.add(centerWall)

                        const rightWingPivot = new THREE.Group()
                        rightWingPivot.position.set(side / 2, -hTri / 2, zMid)
                        supportRoot.add(rightWingPivot)
                        const rightWall = new THREE.Mesh(wallGeo, wallMat)
                        rightWall.position.set(side / 2, 0, 0)
                        rightWingPivot.add(rightWall)

                        const leftWingPivot = new THREE.Group()
                        leftWingPivot.position.set(-side / 2, -hTri / 2, zMid)
                        supportRoot.add(leftWingPivot)
                        const leftWall = new THREE.Mesh(wallGeo, wallMat)
                        leftWall.position.set(-side / 2, 0, 0)
                        leftWingPivot.add(leftWall)

                        const innerSide = Math.max(1e-4, mitered.innerWidth)
                        const innerH = innerSide * (Math.sqrt(3) / 2)
                        const capGeoKey = innerSide.toFixed(4)
                        let capGeo = sharedSupportCapGeometries.get(capGeoKey)
                        if (!capGeo) {
                            const capShape = new THREE.Shape()
                            capShape.moveTo(-innerSide / 2, 0)
                            capShape.lineTo(innerSide / 2, 0)
                            capShape.lineTo(0, innerH)
                            capShape.closePath()
                            capGeo = new THREE.ShapeGeometry(capShape)
                            disposableGeometries.add(capGeo)
                            sharedSupportCapGeometries.set(capGeoKey, capGeo)
                        }

                        const capInsetZ = Math.min(mitered.thickness * 0.35, prismH * 0.12)
                        const topCapPivot = new THREE.Group()
                        topCapPivot.position.set(0, -hTri / 2 + mitered.thickness, zTop - capInsetZ)
                        topCapPivot.add(new THREE.Mesh(capGeo, capMat))
                        supportRoot.add(topCapPivot)

                        const bottomCapPivot = new THREE.Group()
                        bottomCapPivot.position.set(0, -hTri / 2 + mitered.thickness, zBot + capInsetZ)
                        bottomCapPivot.add(new THREE.Mesh(capGeo, capMat))
                        supportRoot.add(bottomCapPivot)

                        animatedSupports.push({
                            root: supportRoot,
                            leftWingPivot,
                            rightWingPivot,
                            topCapPivot,
                            bottomCapPivot,
                            hoverOffsetZ: Math.max(innerH * 1.18 + 0.35 * mmToWorld, standoffWorld * 2.2),
                            minFold,
                        })
                    }
                }
            }
        }

        // Dashed joint alignment guides shown smoothly during assembly transition
        const guidesGroup = new THREE.Group()
        guidesGroup.visible = false
        scene.add(guidesGroup)

        const torsoHalfH = (byId.get('torso') ? layout.parts.find(p => p.id === 'torso')!.sizeMm[1] / 2 : 0) * mmToWorld
        const torsoTopHalfW = (layout.parts.find(p => p.id === 'torso')!.sizeMm[0] * (1 - (isCute ? 0.3 : 0)) / 2) * mmToWorld
        const headHalfH = (layout.parts.find(p => p.id === 'head')!.sizeMm[1] / 2) * mmToWorld
        const legHalfH = (layout.parts.find(p => p.id === 'leftLeg')!.sizeMm[1] / 2) * mmToWorld
        const legOffsetX = (isCute ? 2 * 0.85 : 2) * unit
        const armHalfW = (layout.parts.find(p => p.id === 'leftArm')!.sizeMm[0] / 2) * mmToWorld
        const armShoulderY = (layout.parts.find(p => p.id === 'leftArm')!.sizeMm[1] / 3) * mmToWorld

        const guideSpecs: { from: OrigamiPartId; fromLocal: THREE.Vector3; to: OrigamiPartId; toLocal: THREE.Vector3; color: string }[] = [
            { from: 'torso', fromLocal: new THREE.Vector3(0, torsoHalfH, 0), to: 'head', toLocal: new THREE.Vector3(0, -headHalfH, 0), color: '#9bd278' },
            { from: 'torso', fromLocal: new THREE.Vector3(legOffsetX, -torsoHalfH, 0), to: 'leftLeg', toLocal: new THREE.Vector3(0, legHalfH, 0), color: '#8cbbe8' },
            { from: 'torso', fromLocal: new THREE.Vector3(-legOffsetX, -torsoHalfH, 0), to: 'rightLeg', toLocal: new THREE.Vector3(0, legHalfH, 0), color: '#8cbbe8' },
            { from: 'torso', fromLocal: new THREE.Vector3(torsoTopHalfW, torsoHalfH * 0.65, 0), to: 'leftArm', toLocal: new THREE.Vector3(-armHalfW, armShoulderY, 0), color: '#e9c37b' },
            { from: 'torso', fromLocal: new THREE.Vector3(-torsoTopHalfW, torsoHalfH * 0.65, 0), to: 'rightArm', toLocal: new THREE.Vector3(armHalfW, armShoulderY, 0), color: '#e9c37b' },
        ]
        const guides: JointGuide[] = []
        for (const spec of guideSpecs) {
            const fromItem = byId.get(spec.from)
            const toItem = byId.get(spec.to)
            if (!fromItem || !toItem) continue
            const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3))
            const mat = new THREE.LineDashedMaterial({ color: spec.color, dashSize: 0.45, gapSize: 0.28, transparent: true, opacity: 0.78 })
            const line = new THREE.LineSegments(geo, mat)
            guidesGroup.add(line)
            guides.push({
                from: { item: fromItem, local: spec.fromLocal },
                to: { item: toItem, local: spec.toLocal },
                line,
                baseOpacity: 0.78,
            })
        }

        const updateGuides = () => {
            if (!guidesGroup.visible) return
            for (const guide of guides) {
                const start = guide.from.local.clone().applyQuaternion(guide.from.item.pivot.quaternion).add(guide.from.item.pivot.position)
                const end = guide.to.local.clone().applyQuaternion(guide.to.item.pivot.quaternion).add(guide.to.item.pivot.position)
                const pos = guide.line.geometry.getAttribute('position') as THREE.BufferAttribute
                pos.setXYZ(0, start.x, start.y, start.z)
                pos.setXYZ(1, end.x, end.y, end.z)
                pos.needsUpdate = true
                guide.line.computeLineDistances()
                guide.line.geometry.computeBoundingSphere()
            }
        }

        let currentProgress = 1
        let currentRulerOpacity = 1
        let contextIsLost = false

        const syncSupportMaterials = () => {
            const xray = xrayActiveRef.current
            for (const { material, baseColor } of supportMaterials.values()) {
                if (xray) {
                    material.color.set('#4ade80')
                    material.transparent = true
                    material.opacity = 0.58
                    material.depthWrite = false
                } else {
                    material.color.copy(baseColor)
                    material.transparent = false
                    material.opacity = 1
                    material.depthWrite = true
                }
                material.needsUpdate = true
            }
        }
        syncSupportMaterials()

        const syncOverlayMaterials = (overlayDrop: number) => {
            const xray = xrayActiveRef.current
            const targetOpacity = xray ? 0.28 : 1
            for (const ov of allOverlays) {
                const visible = overlayDrop > 0.005
                ov.mesh.visible = visible
                if (!visible) continue
                ov.mesh.position.z = ov.baseZ + ov.hoverOffsetZ * (1 - overlayDrop)
                const fading = xray || overlayDrop < 0.999
                ov.mesh.material.opacity = targetOpacity * overlayDrop
                ov.mesh.material.alphaTest = fading ? 0.08 : 0.5
                ov.mesh.material.depthWrite = !fading
            }
        }

        const applyBuildProgress = (progress: number) => {
            currentProgress = progress
            const globalStage = evaluateOrigamiGlobalStage(progress, hasDualElements)
            currentRulerOpacity = globalStage.rulerOpacity

            for (const item of items) {
                const stage = evaluateOrigamiPartStage(progress, item.id, hasDualElements)
                item.topHinge.rotation.x = -stage.bodyFold * HALF_PI
                item.bottomHinge.rotation.x = stage.bodyFold * HALF_PI
                item.leftHinge.rotation.y = stage.bodyFold * HALF_PI
                item.rightHinge.rotation.y = -stage.bodyFold * HALF_PI
                if (item.backHingeAxis === 'x') {
                    item.backHinge.rotation.x = -stage.bodyFold * HALF_PI
                } else {
                    item.backHinge.rotation.y = stage.bodyFold * HALF_PI
                }

                const showTabs = stage.bodyFold < 0.995
                for (const tab of item.tabHinges) {
                    tab.pivot.visible = showTabs
                    if (showTabs) {
                        tab.pivot.rotation.x = -stage.tabFold * tab.maxAngle
                    }
                }

                if (item.id === 'leftLeg' || item.id === 'rightLeg') {
                    // Drop folded legs to hip height before sliding backward under torso so legs never clip torso front supports
                    const yAssemble = stage.assemble >= 0.62 ? 1 : stage.assemble / 0.62
                    const ySmooth = yAssemble * yAssemble * (3 - 2 * yAssemble)
                    const xzAssemble = stage.assemble <= 0.26 ? 0 : (stage.assemble - 0.26) / 0.74
                    const xzSmooth = xzAssemble * xzAssemble * (3 - 2 * xzAssemble)
                    item.pivot.position.set(
                        THREE.MathUtils.lerp(item.unfoldedPos.x, item.assembledPos.x, xzSmooth),
                        THREE.MathUtils.lerp(item.unfoldedPos.y, item.assembledPos.y, ySmooth),
                        THREE.MathUtils.lerp(item.unfoldedPos.z, item.assembledPos.z, xzSmooth),
                    )
                } else {
                    item.pivot.position.lerpVectors(item.unfoldedPos, item.assembledPos, stage.assemble)
                }
                item.pivot.quaternion.slerpQuaternions(item.unfoldedQuat, item.assembledQuat, stage.assemble)
            }

            guidesGroup.visible = globalStage.guidesOpacity > 0.01
            if (guidesGroup.visible) {
                for (const guide of guides) {
                    guide.line.material.opacity = guide.baseOpacity * globalStage.guidesOpacity
                }
            }

            const showSupports = globalStage.supportFold > 0.005
            for (const sup of animatedSupports) {
                sup.root.visible = showSupports
                if (!showSupports) continue
                const wingFold = sup.minFold + (1 - sup.minFold) * globalStage.supportFold
                sup.root.position.z = sup.hoverOffsetZ * (1 - globalStage.supportDrop)
                sup.rightWingPivot.rotation.z = wingFold * TRI_FOLD_ANGLE
                sup.leftWingPivot.rotation.z = -wingFold * TRI_FOLD_ANGLE
                sup.topCapPivot.rotation.x = (1 - globalStage.supportFold) * HALF_PI
                sup.bottomCapPivot.rotation.x = -(1 - globalStage.supportFold) * HALF_PI
            }

            syncOverlayMaterials(globalStage.overlayDrop)
        }

        // 1) Measure exact assembled character bounds at p = 1
        applyBuildProgress(1)
        const assembledBounds = new THREE.Box3()
        const liveBounds = new THREE.Box3()
        const computeLiveBounds = (target: THREE.Box3) => {
            scene.updateMatrixWorld(true)
            target.makeEmpty()
            items.forEach(item => target.expandByObject(item.pivot))
            return target
        }
        computeLiveBounds(assembledBounds)
        const rulerBaseY = assembledBounds.min.y

        // 2) Compute collision-free unfolded poses above the craft floor
        const unfoldedSpecs = computeUnfoldedPartPoses(
            layout.parts.map(part => {
                const item = byId.get(part.id)!
                return {
                    id: part.id,
                    widthWorld: part.sizeMm[0] * mmToWorld,
                    heightWorld: part.sizeMm[1] * mmToWorld,
                    depthWorld: part.sizeMm[2] * mmToWorld,
                    taper: part.taper,
                    assembledPos: [item.assembledPos.x, item.assembledPos.y, item.assembledPos.z],
                }
            }),
            tabWorld,
            unit,
            rulerBaseY,
        )
        for (const item of items) {
            const spec = unfoldedSpecs[item.id]
            item.unfoldedPos.set(...spec.position)
            item.unfoldedQuat.setFromEuler(new THREE.Euler(...spec.eulerXYZ))
        }

        // 3) Sample animation envelope across key stages so camera frames both flat nets & standing figure cleanly
        const envelopeBounds = assembledBounds.clone()
        const scratchBounds = new THREE.Box3()
        for (const sampleP of [0, 0.3, 0.65]) {
            applyBuildProgress(sampleP)
            envelopeBounds.union(computeLiveBounds(scratchBounds))
        }
        // Keep focus centered horizontally on the figure while accommodating the unfolded vertical span
        const assembledCenter = assembledBounds.getCenter(new THREE.Vector3())
        const assembledSize = assembledBounds.getSize(new THREE.Vector3())
        const envelopeCenter = envelopeBounds.getCenter(new THREE.Vector3())
        const envelopeSize = envelopeBounds.getSize(new THREE.Vector3())
        const cameraCenter = new THREE.Vector3(
            assembledCenter.x,
            THREE.MathUtils.lerp(assembledCenter.y, envelopeCenter.y, 0.42),
            assembledCenter.z,
        )

        const grid = new THREE.GridHelper(96, 48, '#3a493d', '#242c27')
        grid.position.y = rulerBaseY - 0.1
        scene.add(grid)

        const ambientLight = new THREE.AmbientLight(0xffffff, 0.28)
        scene.add(ambientLight)

        const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdce5f0, 0.36)
        scene.add(hemiLight)

        const lightRig = new THREE.Group()
        scene.add(lightRig)

        const dirLight = new THREE.DirectionalLight(0xffffff, 2.45)
        dirLight.position.set(-12, 14, 44)
        dirLight.castShadow = true
        dirLight.shadow.mapSize.set(1024, 1024)
        dirLight.shadow.camera.left = -42
        dirLight.shadow.camera.right = 42
        dirLight.shadow.camera.top = 42
        dirLight.shadow.camera.bottom = -42
        dirLight.shadow.camera.near = 1
        dirLight.shadow.camera.far = 160
        dirLight.shadow.normalBias = 0.05
        dirLight.shadow.bias = -0.0005
        lightRig.add(dirLight)
        lightRig.add(dirLight.target)
        dirLight.target.position.set(0, 0, 0)

        const shadowFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(96, 96),
            new THREE.ShadowMaterial({ opacity: 0.35 }),
        )
        shadowFloor.rotation.x = -HALF_PI
        shadowFloor.position.y = rulerBaseY - 0.1
        shadowFloor.receiveShadow = true
        scene.add(shadowFloor)

        const transform = new TransformControls(camera, renderer.domElement)
        transform.setMode('translate')
        transform.setSpace('world')
        transform.setSize(0.85)
        scene.add(transform.getHelper())

        const controls = new OrbitControls(camera, renderer.domElement)
        controls.target.copy(cameraCenter)
        controls.enableDamping = false
        controls.minDistance = 10
        controls.maxDistance = 220

        const rulerElement = ruler.current!
        const rulerPath = rulerElement.querySelector('path')!
        const rulerLabels = Array.from(rulerElement.querySelectorAll('text'))

        const render = () => {
            if (contextIsLost) return
            updateGuides()
            lightRig.position.copy(cameraCenter)
            lightRig.quaternion.copy(camera.quaternion)
            renderer.render(scene, camera)

            if (currentRulerOpacity <= 0.01) {
                rulerElement.style.visibility = 'hidden'
                return
            }
            const rulerBounds = foldDemoActiveRef.current ? assembledBounds : computeLiveBounds(liveBounds)
            const { width, height } = container.getBoundingClientRect()
            const projected = projectHeightRuler(rulerBounds, rulerBaseY, camera, width, height, layout.heightCm)
            rulerElement.style.visibility = projected ? 'visible' : 'hidden'
            rulerElement.style.opacity = String(currentRulerOpacity)
            if (!projected) return
            rulerElement.setAttribute('viewBox', `0 0 ${width} ${height}`)
            rulerPath.setAttribute('d', projected.path)
            projected.labels.forEach((label, index) => {
                rulerLabels[index]?.setAttribute('x', String(label.x))
                rulerLabels[index]?.setAttribute('y', String(label.y))
            })
        }

        applyXray.current = (active: boolean) => {
            xrayActiveRef.current = active
            syncSupportMaterials()
            const globalStage = evaluateOrigamiGlobalStage(currentProgress, hasDualElements)
            syncOverlayMaterials(globalStage.overlayDrop)
            render()
        }

        transform.addEventListener('change', render)
        transform.addEventListener('dragging-changed', () => {
            controls.enabled = !transform.dragging
        })

        const frame = () => {
            const { height } = container.getBoundingClientRect()
            const paddingScale = Math.max(1, height / Math.max(height - 80, height / 2, 1))
            const halfFovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
            const assembledSpan = Math.max(assembledSize.y, assembledSize.x / camera.aspect) * 1.42 * paddingScale
            const envelopeSpan = Math.max(envelopeSize.y * 1.06, (envelopeSize.x * 1.06) / camera.aspect) * Math.min(paddingScale, 1.12)
            const effectiveSpan = Math.max(assembledSpan, envelopeSpan)
            const distance = effectiveSpan / (2 * halfFovTan)
            const targetCenter = foldDemoActiveRef.current ? cameraCenter : assembledCenter
            camera.position.copy(targetCenter).add(new THREE.Vector3(0.75, 0.38, 1.0).normalize().multiplyScalar(distance))
            controls.target.copy(targetCenter)
            controls.update()
            render()
        }

        controls.addEventListener('change', render)

        const selectable: THREE.Object3D[] = []
        const owners = new Map<THREE.Object3D, OrigamiPreviewItem>()
        for (const item of items) {
            for (const faceMesh of item.faceMeshes) {
                selectable.push(faceMesh)
                owners.set(faceMesh, item)
            }
        }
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

        const isDocumentHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

        const tick = (nowMs: number) => {
            rafId = null
            if (contextIsLost || !foldDemoActiveRef.current || isDocumentHidden()) {
                lastFrameMs = null
                return
            }
            if (lastFrameMs !== null) {
                // Clamp delta so returning from a background pause never causes a sudden jump
                elapsedMs += Math.min(Math.max(0, nowMs - lastFrameMs), 100)
            }
            lastFrameMs = nowMs
            const p = sampleOrigamiDemoProgress(elapsedMs, reducedMotion)
            applyBuildProgress(p)
            render()
            if (!contextIsLost) {
                rafId = window.requestAnimationFrame(tick)
            }
        }

        const startLoop = (resetElapsed: boolean) => {
            cancelLoop()
            if (contextIsLost) return
            if (resetElapsed) elapsedMs = 0
            applyBuildProgress(sampleOrigamiDemoProgress(elapsedMs, reducedMotion))
            render()
            if (!contextIsLost && !isDocumentHidden()) {
                rafId = window.requestAnimationFrame(tick)
            }
        }

        applyFoldDemo.current = (active: boolean) => {
            foldDemoActiveRef.current = active
            pointer = null
            if (active) {
                transform.detach()
                transform.dragging = false
                controls.enabled = true
                setSelected(null)
                if (!contextIsLost) startLoop(true)
            } else {
                cancelLoop()
                applyBuildProgress(1)
                render()
            }
        }

        const handleVisibilityChange = () => {
            if (contextIsLost || !foldDemoActiveRef.current) return
            if (isDocumentHidden()) {
                cancelLoop()
            } else if (rafId === null) {
                lastFrameMs = null
                rafId = window.requestAnimationFrame(tick)
            }
        }
        document.addEventListener('visibilitychange', handleVisibilityChange)

        const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-reduced-motion: reduce)')
            : null
        const handleMotionChange = () => {
            reducedMotion = Boolean(mql?.matches)
        }
        mql?.addEventListener?.('change', handleMotionChange)

        // Initialize initial pose before first resize/frame
        if (foldDemoActiveRef.current) {
            applyBuildProgress(0)
        } else {
            applyBuildProgress(1)
        }

        const pointerDown = (event: PointerEvent) => {
            if (event.button !== 0 || !event.isPrimary) {
                pointer = null
                return
            }
            renderer.domElement.focus({ preventScroll: true })
            pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, gizmo: transform.dragging }
        }
        const pointerMove = (event: PointerEvent) => {
            if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) {
                pointer.moved = true
            }
        }
        const pointerUp = (event: PointerEvent) => {
            const click = pointer
            pointer = null
            if (!click || click.id !== event.pointerId || click.moved || click.gizmo || foldDemoActiveRef.current) return
            const rect = renderer.domElement.getBoundingClientRect()
            raycaster.setFromCamera(
                new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1),
                camera,
            )
            const hit = raycaster.intersectObjects(selectable, false)[0]
            const item = hit ? owners.get(hit.object) : undefined
            if (!item) {
                clearSelection()
                return
            }
            transform.attach(item.pivot)
            setSelected({ key: faceCanvases, id: item.id })
            render()
        }
        const cancelPointer = () => {
            pointer = null
            transform.dragging = false
            transform.axis = null
            controls.enabled = true
        }
        const keyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                pointer = null
                clearSelection()
            }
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

        if (foldDemoActiveRef.current) {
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
            if (foldDemoActiveRef.current) {
                startLoop(false)
            } else {
                render()
            }
        }
        renderer.domElement.addEventListener('webglcontextlost', contextLost)
        renderer.domElement.addEventListener('webglcontextrestored', contextRestored)

        return () => {
            cancelLoop()
            applyXray.current = () => {}
            applyFoldDemo.current = () => {}
            document.removeEventListener('visibilitychange', handleVisibilityChange)
            mql?.removeEventListener?.('change', handleMotionChange)
            observer.disconnect()
            renderer.domElement.removeEventListener('pointerdown', pointerDown)
            renderer.domElement.removeEventListener('pointermove', pointerMove)
            renderer.domElement.removeEventListener('pointerup', pointerUp)
            renderer.domElement.removeEventListener('pointercancel', cancelPointer)
            renderer.domElement.removeEventListener('lostpointercapture', cancelPointer)
            renderer.domElement.removeEventListener('keydown', keyDown)
            renderer.domElement.removeEventListener('webglcontextlost', contextLost)
            renderer.domElement.removeEventListener('webglcontextrestored', contextRestored)
            transform.removeEventListener('change', render)
            transform.dispose()
            controls.dispose()
            disposableGeometries.forEach(geo => geo.dispose())
            disposableMaterials.forEach(mat => mat.dispose())
            textures.forEach(tex => tex.dispose())
            guides.forEach(guide => {
                guide.line.geometry.dispose()
                guide.line.material.dispose()
            })
            shadowFloor.geometry.dispose()
            shadowFloor.material.dispose()
            ambientLight.dispose()
            hemiLight.dispose()
            dirLight.dispose()
            grid.geometry.dispose()
            ;(Array.isArray(grid.material) ? grid.material : [grid.material]).forEach(mat => mat.dispose())
            renderer.dispose()
            renderer.forceContextLoss()
            renderer.domElement.remove()
            rulerElement.style.visibility = 'hidden'
        }
    }, [layout, faceCanvases, overlayFaceCanvases, dualPlan, onError])

    return (
        <div className="relative h-full">
            <div ref={host} className="absolute inset-0" />
            <svg
                ref={ruler}
                aria-label={`${layout.heightCm} cm`}
                role="img"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden text-white/70"
                style={{ visibility: 'hidden' }}
            >
                <path fill="none" stroke="currentColor" strokeWidth="1" />
                {Array.from({ length: layout.heightCm + 1 }, (_, index) => (
                    <text
                        key={index}
                        dominantBaseline="middle"
                        fill="currentColor"
                        stroke="#111711"
                        strokeWidth="3"
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        className="text-[10px]"
                    >
                        {index === layout.heightCm ? `${layout.heightCm} cm` : index}
                    </text>
                ))}
            </svg>
            <div className="absolute top-3 left-24 right-3 flex flex-wrap justify-end gap-2">
                <label
                    htmlFor={foldDemoInputId}
                    title={foldDemoHint}
                    className={`relative flex items-center gap-2 border px-3 py-1.5 text-xs cursor-pointer select-none transition-colors after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 ${
                        foldDemoActive
                            ? 'border-[#84c96b]/50 bg-black/60 text-white'
                            : 'border-white/15 bg-black/50 text-white/70 hover:text-white'
                    }`}
                >
                    <input
                        id={foldDemoInputId}
                        name="foldDemo"
                        type="checkbox"
                        checked={foldDemoActive}
                        onChange={event => {
                            const next = event.target.checked
                            foldDemoActiveRef.current = next
                            setFoldDemoActive(next)
                            applyFoldDemo.current(next)
                        }}
                        className="w-[1.1em] aspect-square m-0 shrink-0 accent-[#4ea632] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#84c96b]"
                    />
                    <span>{foldDemoLabel}</span>
                </label>
                {isDual ? (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={xrayActive}
                        title={xrayHint}
                        onClick={() => {
                            const next = !xrayActive
                            setXrayState({ key: faceCanvases, active: next })
                            applyXray.current(next)
                        }}
                        className="flex items-center gap-2 border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white/60 hover:text-white/80 cursor-pointer"
                    >
                        {xrayLabel}
                        <span aria-hidden="true" className="relative inline-block h-3.5 w-6 shrink-0 rounded-full bg-white/15">
                            <span className={`absolute top-0.5 left-0.5 h-2.5 w-2.5 rounded-full bg-white/60 transition-transform ${xrayActive ? 'translate-x-2.5' : 'translate-x-0'}`} />
                        </span>
                    </button>
                ) : (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={includeOverlay}
                        title={overlayHint}
                        onClick={() => onToggleOverlay(!includeOverlay)}
                        className="flex items-center gap-2 border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white/60 hover:text-white/80 cursor-pointer"
                    >
                        {overlayLabel}
                        <span aria-hidden="true" className="relative inline-block h-3.5 w-6 shrink-0 rounded-full bg-white/15">
                            <span className={`absolute top-0.5 left-0.5 h-2.5 w-2.5 rounded-full bg-white/60 transition-transform ${includeOverlay ? 'translate-x-2.5' : 'translate-x-0'}`} />
                        </span>
                    </button>
                )}
            </div>
            {selectedId && (
                <div className="absolute bottom-3 left-3 max-w-[46%] bg-black/65 px-3 py-2 text-xs leading-relaxed pointer-events-none flex flex-wrap items-center gap-3" role="status">
                    <span className="text-white/80">{partLabels[selectedId]}</span>
                    <span className="text-red-400">X</span>
                    <span className="text-green-400">Y</span>
                    <span className="text-blue-400">Z</span>
                </div>
            )}
        </div>
    )
}

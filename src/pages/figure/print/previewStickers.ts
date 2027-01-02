import * as THREE from 'three'
import { BLANK_COLOR } from './previewParts'
import type { AssemblySettings } from '../../../lib/minefigure/shared/assemblySettings.js'
import { CUTE_HEIGHT, CUTE_SCALE, CUTE_TAPER, cuteTorsoSideNormal } from '../../../lib/minefigure/shared/characterProportions.js'
import { cuteModelPose } from '../../../lib/minefigure/web_model/src/mcModel/cute'
import { standardPartOrigin } from '../../../lib/minefigure/web_model/src/mcModel/standard'
import {
    computeMergedSheetLayout,
    STICKER_FONT_FAMILY,
    type MergedSheetLayout,
} from '../../../lib/minefigure/web_sticker/src/sticker/mergedComposer.js'
import { evaluateStickerLayerSeat, smoothWindow, type StickerPartId } from './figureAssemblyAnimation'
import { DEFAULT_PRINT_MODEL, getPrintModelProfile, type PrintModelType } from './figureModels'

type StickerHalf = 'whole' | 'upper' | 'lower'

const STICKER_PART_META: Record<StickerPartId, { index: number; half: StickerHalf }> = {
    head: { index: 0, half: 'whole' },
    torso: { index: 1, half: 'whole' },
    leftArm: { index: 2, half: 'whole' },
    leftArmUpper: { index: 2, half: 'upper' },
    leftArmLower: { index: 2, half: 'lower' },
    rightArm: { index: 3, half: 'whole' },
    rightArmUpper: { index: 3, half: 'upper' },
    rightArmLower: { index: 3, half: 'lower' },
    leftLeg: { index: 4, half: 'whole' },
    leftLegUpper: { index: 4, half: 'upper' },
    leftLegLower: { index: 4, half: 'lower' },
    rightLeg: { index: 5, half: 'whole' },
    rightLegUpper: { index: 5, half: 'upper' },
    rightLegLower: { index: 5, half: 'lower' },
}

// 3D normal order: [0:+X Front, 1:-X Back, 2:+Y Left, 3:-Y Right, 4:+Z Top, 5:-Z Bottom]
// mergedComposer order: [0:Top, 1:Bottom, 2:Front, 3:Back, 4:Left, 5:Right]
const THREE_D_TO_COMPOSER_FACE = [2, 3, 4, 5, 0, 1] as const

const PART_PACK_ORDER: readonly StickerPartId[] = [
    'head', 'torso',
    'rightArm', 'rightArmUpper', 'rightArmLower',
    'leftArm', 'leftArmUpper', 'leftArmLower',
    'rightLeg', 'rightLegUpper', 'rightLegLower',
    'leftLeg', 'leftLegUpper', 'leftLegLower',
]

export interface StickerSourcePart {
    partId: StickerPartId
    pivot: THREE.Group
    content: THREE.Group
    meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]
}

interface MeshColorTrack {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
    printed: Float32Array
    working: Float32Array
    workingAttr: THREE.BufferAttribute
    isIndexed: boolean
    indexArray: THREE.TypedArray | null
}

interface StickerPatch {
    partId: StickerPartId
    partPivot: THREE.Group
    contentOffset: THREE.Vector3
    patchCenter: THREE.Vector3
    faceIndex: number
    composerFaceIndex: number
    layer: 0 | 1
    normal: THREE.Vector3
    sheetPos: THREE.Vector3
    targetQuat: THREE.Quaternion
    sheetScale: number
    slotBoundsWorld: { minX: number; maxX: number; minY: number; maxY: number }
    holder: THREE.Group
    geometry: THREE.BufferGeometry
    triRefs: Array<{ track: MeshColorTrack; triIndex: number }>
    landed: boolean
}

export interface FigureStickerSheetAnimator {
    group: THREE.Group
    backingSheet: THREE.Group
    patchCount: number
    sheetZ: number
    sheetScale: number
    sheetLayout: MergedSheetLayout
    patches: ReadonlyArray<{
        partId: StickerPartId
        faceIndex: number
        composerFaceIndex: number
        layer: 0 | 1
        normal: THREE.Vector3
        sheetPos: THREE.Vector3
        targetQuat: THREE.Quaternion
        sheetScale: number
        slotBoundsWorld: { minX: number; maxX: number; minY: number; maxY: number }
        holder: THREE.Group
    }>
    update(progress: number): void
    resetToPrinted(): void
    dispose(): void
}

export function isStickerPartId(key: string): key is StickerPartId {
    return key in STICKER_PART_META
}

function buildPartFaceNormals(
    partId: StickerPartId,
    isSlim: boolean,
    cuteMode: boolean,
    modelScale: number,
): {
    normals: THREE.Vector3[]
    partRot: THREE.Quaternion
    posePosition: THREE.Vector3
    expectedSamplePoint: THREE.Vector3
} {
    const { index: partIndex, half } = STICKER_PART_META[partId]
    if (!cuteMode) {
        const center = standardPartOrigin(partIndex, isSlim, modelScale)
        const posePosition = new THREE.Vector3(...center)
        const expectedSamplePoint = posePosition.clone()
        if (half === 'upper') expectedSamplePoint.z += 3 * modelScale
        else if (half === 'lower') expectedSamplePoint.z -= 3 * modelScale
        return {
            normals: [
                new THREE.Vector3(1, 0, 0),
                new THREE.Vector3(-1, 0, 0),
                new THREE.Vector3(0, 1, 0),
                new THREE.Vector3(0, -1, 0),
                new THREE.Vector3(0, 0, 1),
                new THREE.Vector3(0, 0, -1),
            ],
            partRot: new THREE.Quaternion(),
            posePosition,
            expectedSamplePoint,
        }
    }

    const pose = cuteModelPose(partIndex, isSlim, modelScale)
    const partRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pose.rotationX)

    const normals: THREE.Vector3[] = partIndex === 1
        ? [
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(...cuteTorsoSideNormal(8, CUTE_HEIGHT, 1)).normalize(),
            new THREE.Vector3(...cuteTorsoSideNormal(8, CUTE_HEIGHT, -1)).normalize(),
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(0, 0, -1),
        ]
        : [
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(0, -1, 0),
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(0, 0, -1),
        ]

    for (const n of normals) n.applyQuaternion(partRot).normalize()
    const posePosition = new THREE.Vector3(...pose.position)
    return {
        normals,
        partRot,
        posePosition,
        expectedSamplePoint: posePosition.clone(),
    }
}

/**
 * Builds an exact pure-rotation quaternion (`det = +1`) that lays a coplanar sticker patch
 * with outward normal `normal` flat onto the horizontal A4 sheet (`+Z` up) matching
 * `stickerCore.js` / `mergedComposer.js` 2D face orientation (`uAxis -> +Y`, `vAxis -> -X`).
 */
function computeFlatSheetQuaternion(normal: THREE.Vector3, partRot: THREE.Quaternion): THREE.Quaternion {
    const n = normal.clone().normalize()
    const vRef = Math.abs(n.z) < 0.9
        ? new THREE.Vector3(0, 0, 1).applyQuaternion(partRot)
        : new THREE.Vector3(-1, 0, 0)

    const vAxis = vRef.clone().addScaledVector(n, -vRef.dot(n))
    if (vAxis.lengthSq() < 1e-8) {
        vAxis.set(0, 1, 0).addScaledVector(n, -n.y)
    }
    vAxis.normalize()
    // Right-handed basis: uAxis x vAxis = n
    const uAxis = new THREE.Vector3().crossVectors(vAxis, n).normalize()

    // M_face maps (u, v, n) -> local part space. M_face^T maps local part space -> (u, v, n).
    // M_target maps (u, v, n) -> sheet space: u -> +Y (A4 right), v -> -X (A4 up), n -> +Z (sheet up).
    const mFace = new THREE.Matrix4().makeBasis(uAxis, vAxis, n)
    const mTarget = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(0, 0, 1),
    )
    const mToSheet = mTarget.multiply(mFace.transpose())
    return new THREE.Quaternion().setFromRotationMatrix(mToSheet)
}

function writeTriangleColor(track: MeshColorTrack, triIndex: number, usePrinted: boolean) {
    const { printed, working, isIndexed, indexArray } = track
    for (let corner = 0; corner < 3; corner++) {
        const vi = isIndexed && indexArray ? indexArray[triIndex * 3 + corner] : triIndex * 3 + corner
        const off = vi * 3
        if (usePrinted) {
            working[off] = printed[off]
            working[off + 1] = printed[off + 1]
            working[off + 2] = printed[off + 2]
        } else {
            working[off] = BLANK_COLOR.r
            working[off + 1] = BLANK_COLOR.g
            working[off + 2] = BLANK_COLOR.b
        }
    }
}

/**
 * Renders the crisp white A4 backing paper texture matching `mergedComposer.js`
 * (group borders, part titles, face labels, and light gray empty die-cut slots,
 * including upper/lower split limb rectangles for Standard sizes).
 */
function createA4BackingTexture(layout: MergedSheetLayout, modelName: string): THREE.CanvasTexture | null {
    if (typeof document === 'undefined' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
        return null
    }
    const canvas = document.createElement('canvas')
    const scale = 0.2
    canvas.width = Math.round(layout.pageWidth * scale)
    canvas.height = Math.round(layout.pageHeight * scale)
    let ctx: CanvasRenderingContext2D | null = null
    try {
        ctx = canvas.getContext('2d')
    } catch {
        return null
    }
    if (!ctx) return null

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    // Subtle paper edge outline
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 2
    ctx.strokeRect(1, 1, canvas.width - 2, canvas.height - 2)

    const drawText = (value: string, x: number, y: number, size: number, align: CanvasTextAlign = 'left', color = '#25364a') => {
        if (!ctx) return
        ctx.save()
        ctx.font = `${Math.max(10, Math.round(size))}px ${STICKER_FONT_FAMILY}`
        ctx.fillStyle = color
        ctx.textAlign = align
        ctx.textBaseline = 'top'
        ctx.fillText(value, Math.round(x), Math.round(y))
        ctx.restore()
    }

    for (const group of layout.groups) {
        ctx.save()
        ctx.strokeStyle = '#d4dde6'
        ctx.lineWidth = 1.5
        ctx.strokeRect(group.x * scale, group.y * scale, group.width * scale, group.height * scale)
        ctx.restore()

        drawText(group.title, group.titleX * scale, group.titleY * scale, group.titleSize * scale, group.titleAlign)

        for (const slot of group.faces) {
            drawText(slot.label, slot.labelX * scale, slot.labelY * scale, slot.labelSize * scale, 'center')

            const rects = slot.pieces?.length ? slot.pieces : [slot]
            for (const piece of rects) {
                const sx = piece.x * scale
                const sy = piece.y * scale
                const sw = piece.width * scale
                const sh = piece.height * scale
                ctx.fillStyle = '#f0f0f0'
                ctx.fillRect(sx, sy, sw, sh)
                ctx.strokeStyle = '#d9e0e7'
                ctx.lineWidth = 1
                ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1))
            }
        }
    }

    drawText(
        `EntropyDrop · ${modelName}`,
        layout.infoArea.x * scale,
        layout.infoArea.y * scale + 10,
        Math.max(12, 46 * scale),
        'left',
        '#64748b',
    )

    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.generateMipmaps = true
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = 4
    texture.needsUpdate = true
    return texture
}

/**
 * Extracts exact die-cut stickers for every body part (including split Standard limbs),
 * lays them out flat onto a white A4 sticker sheet matching the right-side `mergedComposer`
 * preview layout identically, and animates each sticker peeling up from its exact labeled A4 slot
 * onto the light gray 3D blanks.
 */
export function createFigureStickerSheet(
    sourceParts: StickerSourcePart[],
    isSlim: boolean,
    modelType: PrintModelType = DEFAULT_PRINT_MODEL,
    assemblySettings?: AssemblySettings,
): FigureStickerSheetAnimator {
    const { cuteMode, modelScale, name: modelName } = getPrintModelProfile(modelType)
    const group = new THREE.Group()
    group.visible = false

    const sheetLayout = computeMergedSheetLayout({ isSlim, cuteMode, modelScale, assemblySettings })

    // Measure assembled footprint of the body parts in `world` local coordinates
    const bodyLocalBounds = new THREE.Box3()
    const tempBox = new THREE.Box3()
    for (const part of sourceParts) {
        for (const mesh of part.meshes) {
            mesh.geometry.computeBoundingBox()
            if (!mesh.geometry.boundingBox) continue
            tempBox.copy(mesh.geometry.boundingBox)
            tempBox.translate(part.content.position)
            tempBox.translate(part.pivot.position)
            bodyLocalBounds.union(tempBox)
        }
    }
    const floorZ = bodyLocalBounds.isEmpty() ? -18 : bodyLocalBounds.min.z
    const figureFrontX = bodyLocalBounds.isEmpty() ? 6 * modelScale : bodyLocalBounds.max.x

    // Exact A4 portrait proportions (210mm x 297mm) laid flat on the build plate in front of the figure (+X).
    // A4 top-to-bottom (pageY: 0 -> 5940) maps to +X; A4 left-to-right (pageX: 0 -> 4200) maps to +Y.
    const visualScale = !cuteMode ? 1.4 : modelScale
    const sheetDepthX = 28 * visualScale
    const sheetWidthY = sheetDepthX * (sheetLayout.pageWidth / sheetLayout.pageHeight)
    const unitsPerPagePx = sheetDepthX / sheetLayout.pageHeight
    const sheetScale = sheetLayout.pixelsPerModelUnit * unitsPerPagePx

    const sheetMinX = figureFrontX + 2.2 * visualScale
    const sheetCenterX = sheetMinX + sheetDepthX / 2
    const sheetZ = floorZ + 0.05
    const stickerRestZ = sheetZ + 0.12

    // Build physical white A4 backing paper with exact group borders, titles, and face labels
    const backingSheet = new THREE.Group()
    const backingTexture = createA4BackingTexture(sheetLayout, modelName)
    // PlaneGeometry(width=sheetWidthY, height=sheetDepthX) rotated +90 deg around Z maps:
    // canvas top-left (u=0,v=1) -> (-sheetDepthX/2, -sheetWidthY/2) = A4 top-left (nearest figure, screen left)
    const sheetGeo = new THREE.PlaneGeometry(sheetWidthY, sheetDepthX)
    const sheetMat = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        map: backingTexture,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.98,
    })
    const sheetMesh = new THREE.Mesh(sheetGeo, sheetMat)
    sheetMesh.rotation.z = Math.PI / 2
    sheetMesh.receiveShadow = true
    backingSheet.add(sheetMesh)

    const sheetBorderGeo = new THREE.EdgesGeometry(sheetGeo)
    const sheetBorderMat = new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.6,
    })
    const sheetBorder = new THREE.LineSegments(sheetBorderGeo, sheetBorderMat)
    sheetBorder.rotation.z = Math.PI / 2
    sheetBorder.position.z = 0.01
    backingSheet.add(sheetBorder)

    backingSheet.position.set(sheetCenterX, 0, sheetZ)
    group.add(backingSheet)

    const frontMat = new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    })
    const backMat = new THREE.MeshLambertMaterial({
        color: 0xf4f3ee,
        side: THREE.BackSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    })

    const allTracks: MeshColorTrack[] = []
    const patches: StickerPatch[] = []
    const unassignedCoveredTris: Array<{ track: MeshColorTrack; triIndex: number }> = []

    const va = new THREE.Vector3()
    const vb = new THREE.Vector3()
    const vc = new THREE.Vector3()
    const ab = new THREE.Vector3()
    const ac = new THREE.Vector3()
    const tn = new THREE.Vector3()
    const vFlat = new THREE.Vector3()
    const offsetFromFaceOrigin = new THREE.Vector3()

    const planeTol = 0.03 * modelScale
    const maxDecorGap = 0.95 * modelScale

    const orderedParts = [...sourceParts].sort(
        (a, b) => PART_PACK_ORDER.indexOf(a.partId) - PART_PACK_ORDER.indexOf(b.partId),
    )

    for (const part of orderedParts) {
        const { index: partIndex, half } = STICKER_PART_META[part.partId]
        // The thinnest head setting leaves only 0.05 model units per side.
        const minDecorGap = (partIndex === 0 ? 0.04 : 0.12) * modelScale
        const { normals: faceNormals, partRot, posePosition, expectedSamplePoint } = buildPartFaceNormals(
            part.partId,
            isSlim,
            cuteMode,
            modelScale,
        )

        const partGeomBounds = new THREE.Box3()
        for (const mesh of part.meshes) {
            mesh.geometry.computeBoundingBox()
            if (mesh.geometry.boundingBox) partGeomBounds.union(mesh.geometry.boundingBox)
        }
        const usesKnownPoseOrigin = !partGeomBounds.isEmpty() && partGeomBounds.containsPoint(expectedSamplePoint)
        const partOrigin = usesKnownPoseOrigin
            ? posePosition
            : (partGeomBounds.isEmpty() ? new THREE.Vector3() : partGeomBounds.getCenter(new THREE.Vector3()))

        const candidatesByFace: Array<Array<{ track: MeshColorTrack; triIndex: number; planeD: number }>> = Array.from(
            { length: 6 },
            () => [],
        )

        for (const mesh of part.meshes) {
            const geom = mesh.geometry
            const pos = geom.getAttribute('position')
            const col = geom.getAttribute('color')
            if (!pos || !col) continue

            const index = geom.getIndex()
            const triCount = Math.floor((index ? index.count : pos.count) / 3)
            if (triCount <= 0) continue

            const printed = new Float32Array(col.count * 3)
            for (let i = 0; i < col.count; i++) {
                printed[i * 3] = col.getX(i)
                printed[i * 3 + 1] = col.getY(i)
                printed[i * 3 + 2] = col.getZ(i)
            }
            const working = new Float32Array(printed)
            const workingAttr = new THREE.BufferAttribute(working, 3)
            const track: MeshColorTrack = {
                mesh,
                printed,
                working,
                workingAttr,
                isIndexed: Boolean(index),
                indexArray: index ? index.array : null,
            }
            allTracks.push(track)

            const coverageAttr = geom.getAttribute('stickerCoverage')
            const voxelCol = geom.getAttribute('voxelColor')

            for (let t = 0; t < triCount; t++) {
                const i0 = index ? index.getX(t * 3) : t * 3
                const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
                const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2

                if (coverageAttr) {
                    if (coverageAttr.getX(i0) < 0.5 || coverageAttr.getX(i1) < 0.5 || coverageAttr.getX(i2) < 0.5) {
                        continue
                    }
                } else if (voxelCol) {
                    const r = printed[i0 * 3]
                    const g = printed[i0 * 3 + 1]
                    const b = printed[i0 * 3 + 2]
                    if (
                        Math.abs(voxelCol.getX(i0) - r) > 1e-3 ||
                        Math.abs(voxelCol.getY(i0) - g) > 1e-3 ||
                        Math.abs(voxelCol.getZ(i0) - b) > 1e-3
                    ) {
                        continue
                    }
                }

                va.fromBufferAttribute(pos, i0)
                vb.fromBufferAttribute(pos, i1)
                vc.fromBufferAttribute(pos, i2)
                ab.subVectors(vb, va)
                ac.subVectors(vc, va)
                tn.crossVectors(ab, ac)
                const lenSq = tn.lengthSq()
                if (lenSq < 1e-12) {
                    if (coverageAttr) unassignedCoveredTris.push({ track, triIndex: t })
                    continue
                }
                tn.multiplyScalar(1 / Math.sqrt(lenSq))

                let bestFace = -1
                let bestDot = 0.99
                for (let f = 0; f < 6; f++) {
                    const dot = tn.dot(faceNormals[f])
                    if (dot > bestDot) {
                        bestDot = dot
                        bestFace = f
                    }
                }
                if (bestFace < 0) {
                    if (coverageAttr) unassignedCoveredTris.push({ track, triIndex: t })
                    continue
                }
                // Skip cut split planes on split limb halves (only Top belongs to Upper, Bottom to Lower).
                if ((half === 'upper' && bestFace === 5) || (half === 'lower' && bestFace === 4)) continue

                const n = faceNormals[bestFace]
                const cx = (va.x + vb.x + vc.x) / 3
                const cy = (va.y + vb.y + vc.y) / 3
                const cz = (va.z + vb.z + vc.z) / 3
                const planeD = cx * n.x + cy * n.y + cz * n.z
                candidatesByFace[bestFace].push({ track, triIndex: t, planeD })
            }
        }

        const addPatch = (
            faceIndex: number,
            layer: 0 | 1,
            triRefs: Array<{ track: MeshColorTrack; triIndex: number }>,
        ) => {
            if (triRefs.length === 0) return
            const composerFaceIndex = THREE_D_TO_COMPOSER_FACE[faceIndex]
            const slot = sheetLayout.faceMap.get(`${partIndex}/${composerFaceIndex}`)
            if (!slot) return
            const targetPiece = slot.split
                ? slot.pieces.find(p => p.kind === half)
                : (slot.pieces?.[0] ?? slot)
            if (!targetPiece) return

            const normal = faceNormals[faceIndex]
            const sheetQuat = computeFlatSheetQuaternion(normal, partRot)
            const targetQuat = sheetQuat.clone().invert()

            let minX = Infinity, maxX = -Infinity
            let minY = Infinity, maxY = -Infinity
            let minZ = Infinity, maxZ = -Infinity
            for (const { track, triIndex } of triRefs) {
                const pos = track.mesh.geometry.getAttribute('position')
                const idx = track.isIndexed ? track.indexArray : null
                for (let c = 0; c < 3; c++) {
                    const vi = idx ? idx[triIndex * 3 + c] : triIndex * 3 + c
                    const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi)
                    if (x < minX) minX = x; if (x > maxX) maxX = x
                    if (y < minY) minY = y; if (y > maxY) maxY = y
                    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
                }
            }
            const patchCenter = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2)

            // Exact symmetric face center in part-local geometry space so partial decor (e.g. bangs)
            // aligns pixel-for-pixel inside the exact A4 face slot alongside its complementary core.
            const faceOrigin = partOrigin.clone()
            if (usesKnownPoseOrigin && cuteMode && partIndex === 1 && (faceIndex === 2 || faceIndex === 3)) {
                const side = faceIndex === 2 ? 1 : -1
                const halfWidth = layer === 1 ? 4.25 : 4
                faceOrigin.y += side * halfWidth * CUTE_SCALE * (1 - CUTE_TAPER / 2) * modelScale
            } else if (usesKnownPoseOrigin && !cuteMode && slot.split && faceIndex < 4) {
                // Split limb side faces span [lz, lz + 6.25] (upper) and [lz - 6.25, lz] (lower) in model units.
                faceOrigin.z += (half === 'upper' ? 3.125 : -3.125) * modelScale
            }

            const positions = new Float32Array(triRefs.length * 9)
            const normals = new Float32Array(triRefs.length * 9)
            const colors = new Float32Array(triRefs.length * 9)

            for (let i = 0; i < triRefs.length; i++) {
                const { track, triIndex } = triRefs[i]
                const pos = track.mesh.geometry.getAttribute('position')
                const idx = track.isIndexed ? track.indexArray : null
                for (let c = 0; c < 3; c++) {
                    const vi = idx ? idx[triIndex * 3 + c] : triIndex * 3 + c
                    const lx = pos.getX(vi) - patchCenter.x
                    const ly = pos.getY(vi) - patchCenter.y
                    const lz = pos.getZ(vi) - patchCenter.z
                    // Store vertices pre-rotated into flat sheet space (z = 0, normal = +Z)
                    vFlat.set(lx, ly, lz).applyQuaternion(sheetQuat)
                    const dst = i * 9 + c * 3
                    positions[dst] = vFlat.x
                    positions[dst + 1] = vFlat.y
                    positions[dst + 2] = vFlat.z
                    normals[dst] = 0
                    normals[dst + 1] = 0
                    normals[dst + 2] = 1
                    colors[dst] = track.printed[vi * 3]
                    colors[dst + 1] = track.printed[vi * 3 + 1]
                    colors[dst + 2] = track.printed[vi * 3 + 2]
                }
            }

            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
            geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
            geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

            // Map A4 slot/piece center & patch offset directly into horizontal tabletop coordinates
            const slotWorldX = sheetMinX + targetPiece.centerY * unitsPerPagePx
            const slotWorldY = (targetPiece.centerX - sheetLayout.pageWidth / 2) * unitsPerPagePx
            offsetFromFaceOrigin.copy(patchCenter).sub(faceOrigin).applyQuaternion(sheetQuat)

            const sheetPos = new THREE.Vector3(
                slotWorldX + offsetFromFaceOrigin.x * sheetScale,
                slotWorldY + offsetFromFaceOrigin.y * sheetScale,
                stickerRestZ + (layer === 1 ? 0.04 : 0),
            )
            const slotBoundsWorld = {
                minX: sheetMinX + targetPiece.y * unitsPerPagePx,
                maxX: sheetMinX + (targetPiece.y + targetPiece.height) * unitsPerPagePx,
                minY: (targetPiece.x - sheetLayout.pageWidth / 2) * unitsPerPagePx,
                maxY: (targetPiece.x + targetPiece.width - sheetLayout.pageWidth / 2) * unitsPerPagePx,
            }

            const frontMesh = new THREE.Mesh(geometry, frontMat)
            frontMesh.castShadow = true
            frontMesh.receiveShadow = true
            const backMesh = new THREE.Mesh(geometry, backMat)
            backMesh.receiveShadow = true

            const holder = new THREE.Group()
            holder.add(frontMesh, backMesh)
            holder.position.copy(sheetPos)
            holder.quaternion.identity()
            holder.scale.setScalar(sheetScale)
            holder.visible = false
            group.add(holder)

            patches.push({
                partId: part.partId,
                partPivot: part.pivot,
                contentOffset: part.content.position.clone(),
                patchCenter,
                faceIndex,
                composerFaceIndex,
                layer,
                normal: normal.clone(),
                sheetPos,
                targetQuat,
                sheetScale,
                slotBoundsWorld,
                holder,
                geometry,
                triRefs,
                landed: true,
            })
        }

        for (let f = 0; f < 6; f++) {
            const list = candidatesByFace[f]
            if (list.length === 0) continue

            let maxD = -Infinity
            for (const item of list) {
                if (item.planeD > maxD) maxD = item.planeD
            }

            let innerD = -Infinity
            for (const item of list) {
                const gap = maxD - item.planeD
                if (gap >= minDecorGap && gap <= maxDecorGap && item.planeD > innerD) {
                    innerD = item.planeD
                }
            }

            if (innerD > -Infinity) {
                const coreTris: Array<{ track: MeshColorTrack; triIndex: number }> = []
                const decorTris: Array<{ track: MeshColorTrack; triIndex: number }> = []
                for (const item of list) {
                    if (Math.abs(item.planeD - maxD) <= planeTol) {
                        decorTris.push({ track: item.track, triIndex: item.triIndex })
                    } else if (Math.abs(item.planeD - innerD) <= planeTol) {
                        coreTris.push({ track: item.track, triIndex: item.triIndex })
                    } else {
                        unassignedCoveredTris.push({ track: item.track, triIndex: item.triIndex })
                    }
                }
                addPatch(f, 0, coreTris)
                addPatch(f, 1, decorTris)
            } else {
                const singleTris: Array<{ track: MeshColorTrack; triIndex: number }> = []
                for (const item of list) {
                    if (Math.abs(item.planeD - maxD) <= planeTol) {
                        singleTris.push({ track: item.track, triIndex: item.triIndex })
                    } else {
                        unassignedCoveredTris.push({ track: item.track, triIndex: item.triIndex })
                    }
                }
                addPatch(f, 0, singleTris)
            }
        }
    }

    let workingColorBound = false
    const ensureWorkingColorsBound = () => {
        if (workingColorBound) return
        workingColorBound = true
        for (const track of allTracks) {
            track.mesh.geometry.setAttribute('color', track.workingAttr)
        }
    }

    let allLanded = true
    let unassignedPrinted = true
    const dirtyTracks = new Set<MeshColorTrack>()
    const identityQuat = new THREE.Quaternion()
    const worldNormal = new THREE.Vector3()
    const worldTargetQuat = new THREE.Quaternion()
    const p1 = new THREE.Vector3()
    const p2 = new THREE.Vector3()
    const p3 = new THREE.Vector3()

    const syncUnassignedCovered = (usePrinted: boolean) => {
        if (unassignedCoveredTris.length === 0 || unassignedPrinted === usePrinted) return
        unassignedPrinted = usePrinted
        for (const { track, triIndex } of unassignedCoveredTris) {
            writeTriangleColor(track, triIndex, usePrinted)
            dirtyTracks.add(track)
        }
    }

    const resetToPrinted = () => {
        if (allLanded && unassignedPrinted && !group.visible) return
        if (!allLanded || !unassignedPrinted) {
            ensureWorkingColorsBound()
            dirtyTracks.clear()
            for (const patch of patches) {
                if (!patch.landed) {
                    patch.landed = true
                    for (const { track, triIndex } of patch.triRefs) {
                        writeTriangleColor(track, triIndex, true)
                        dirtyTracks.add(track)
                    }
                }
                patch.holder.visible = false
            }
            syncUnassignedCovered(true)
            for (const track of dirtyTracks) {
                track.workingAttr.needsUpdate = true
            }
            allLanded = true
        }
        backingSheet.visible = false
        group.visible = false
    }

    const liftHeight = 3.6 * visualScale
    const approachDist = 2.4 * visualScale

    const update = (progress: number) => {
        if (patches.length === 0) return

        // Sheet backing fades cleanly out right after all stickers finish peeling off
        const sheetFade = 1 - smoothWindow(progress, 0.34, 0.46)
        if (progress >= 0.46 && allLanded) {
            group.visible = false
            backingSheet.visible = false
            return
        }

        ensureWorkingColorsBound()
        dirtyTracks.clear()
        let nextAllLanded = true
        let anyPatchVisible = false

        for (const patch of patches) {
            const seat = evaluateStickerLayerSeat(progress, patch.partId, patch.faceIndex, patch.layer)
            const nextLanded = seat >= 0.995
            if (!nextLanded) nextAllLanded = false

            if (nextLanded !== patch.landed) {
                patch.landed = nextLanded
                for (const { track, triIndex } of patch.triRefs) {
                    writeTriangleColor(track, triIndex, nextLanded)
                    dirtyTracks.add(track)
                }
            }

            if (nextLanded) {
                patch.holder.visible = false
                continue
            }

            anyPatchVisible = true
            patch.holder.visible = true

            if (seat <= 0) {
                patch.holder.position.copy(patch.sheetPos)
                patch.holder.quaternion.copy(identityQuat)
                patch.holder.scale.setScalar(patch.sheetScale)
                continue
            }

            // Live world-local resting center & outward normal on the (possibly rotated) target body part
            worldNormal.copy(patch.normal).applyQuaternion(patch.partPivot.quaternion)
            p3.copy(patch.contentOffset)
                .add(patch.patchCenter)
                .applyQuaternion(patch.partPivot.quaternion)
                .add(patch.partPivot.position)
            // Control point P1: peel straight UP (+Z) off the A4 sheet in a clear sweeping arc
            const isBackFace = worldNormal.x < -0.5
            p1.copy(patch.sheetPos)
            if (isBackFace) {
                p1.y += (patch.sheetPos.y >= 0 ? 1 : -1) * 4.5 * visualScale
            }
            const targetArcZ = p3.z + (isBackFace ? 4.5 * visualScale : 1.5 * visualScale)
            p1.z = Math.max(
                patch.sheetPos.z + liftHeight + (patch.layer === 1 ? 1.2 * visualScale : 0),
                THREE.MathUtils.lerp(patch.sheetPos.z + liftHeight, targetArcZ, isBackFace ? 0.85 : 0.45),
            )
            // Control point P2: hover perpendicularly in front of the target 3D face along +worldNormal
            p2.copy(p3).addScaledVector(worldNormal, approachDist)
            if (p2.z < floorZ + 0.15) p2.z = floorZ + 0.15

            // Smooth cubic Bezier from P0 (A4 slot) -> P1 (peel up) -> P2 (face approach) -> P3 (flush press)
            // Blend with accelerating magnetic pull right into contact (matches Blender v3 flight curve)
            const t = Math.min(1, 0.72 * seat + 0.28 * Math.pow(seat, 2.2))
            const omt = 1 - t
            const b0 = omt * omt * omt
            const b1 = 3 * omt * omt * t
            const b2 = 3 * omt * t * t
            const b3 = t * t * t
            patch.holder.position.set(
                b0 * patch.sheetPos.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
                b0 * patch.sheetPos.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
                b0 * patch.sheetPos.z + b1 * p1.z + b2 * p2.z + b3 * p3.z,
            )

            // Rotate and expand smoothly from A4 sheet scale to exact 1:1 3D face placement before final press
            const orientT = smoothWindow(seat, 0.08, 0.78)
            worldTargetQuat.copy(patch.partPivot.quaternion).multiply(patch.targetQuat)
            patch.holder.quaternion.copy(identityQuat).slerp(worldTargetQuat, orientT)
            patch.holder.scale.setScalar(THREE.MathUtils.lerp(patch.sheetScale, 1, orientT))
        }

        syncUnassignedCovered(nextAllLanded)
        for (const track of dirtyTracks) {
            track.workingAttr.needsUpdate = true
        }
        allLanded = nextAllLanded

        const showBacking = sheetFade > 0.01
        backingSheet.visible = showBacking
        if (showBacking) {
            sheetMat.opacity = 0.98 * sheetFade
            sheetBorderMat.opacity = 0.6 * sheetFade
        }
        group.visible = anyPatchVisible || showBacking
    }

    const dispose = () => {
        group.removeFromParent()
        for (const patch of patches) {
            patch.geometry.dispose()
        }
        frontMat.dispose()
        backMat.dispose()
        backingTexture?.dispose()
        sheetGeo.dispose()
        sheetMat.dispose()
        sheetBorderGeo.dispose()
        sheetBorderMat.dispose()
    }

    return {
        group,
        backingSheet,
        patchCount: patches.length,
        sheetZ,
        sheetScale,
        sheetLayout,
        patches,
        update,
        resetToPrinted,
        dispose,
    }
}

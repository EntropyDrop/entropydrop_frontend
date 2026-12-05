export type SkinFaceName = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'
export type SkinPartId = 'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg'
export type SymmetryScope = 'head' | 'full'
export type SymmetryGroupId = 'head' | 'body' | 'arms' | 'legs'

export interface VoxelCoord {
    /** 0 = part right (-X), W-1 = part left (+X) */
    x: number
    /** 0 = bottom (-Y), H-1 = top (+Y) */
    y: number
    /** 0 = back (-Z), D-1 = front (+Z) */
    z: number
}

export interface PartMissingVoxel extends VoxelCoord {
    part: SkinPartId
    mirrorPart: SkinPartId
    mirror: VoxelCoord
    faces: SkinFaceName[]
}

export interface PartSymmetrySummary {
    part: SkinPartId
    occupiedCount: number
    missingVoxels: PartMissingVoxel[]
    isSymmetric: boolean
}

export interface BodySymmetryReport {
    isSlim: boolean
    isSymmetric: boolean
    isHeadSymmetric: boolean
    totalMissingCount: number
    headMissingCount: number
    missingByGroup: Record<SymmetryGroupId, number>
    parts: Record<SkinPartId, PartSymmetrySummary>
}

export interface SymmetryRepairResult {
    scope: SymmetryScope
    repairedPixels: Uint8ClampedArray
    repairedVoxelCount: number
    repairedPixelCount: number
    repairedByGroup: Record<SymmetryGroupId, number>
    before: BodySymmetryReport
    after: BodySymmetryReport
}

export const DEFAULT_ALPHA_CUTOFF = 128

interface FaceRectDef {
    name: SkinFaceName
    priority: number
    /** Base (inner layer) UV top-left corner */
    u: number
    v: number
    w: number
    h: number
}

interface PartSpec {
    id: SkinPartId
    group: SymmetryGroupId
    mirrorPart: SkinPartId
    size: [number, number, number] // [W, H, D]
    decorOffset: [number, number]
    faces: readonly FaceRectDef[]
}

const FACE_MIRROR_MAP: Record<SkinFaceName, SkinFaceName> = {
    front: 'front',
    back: 'back',
    top: 'top',
    bottom: 'bottom',
    left: 'right',
    right: 'left',
}

export function getSkinPartSpecs(isSlim: boolean): readonly PartSpec[] {
    const armW = isSlim ? 3 : 4
    return [
        {
            id: 'head',
            group: 'head',
            mirrorPart: 'head',
            size: [8, 8, 8],
            decorOffset: [32, 0],
            faces: [
                { name: 'front', priority: 0, u: 8, v: 8, w: 8, h: 8 },
                { name: 'back', priority: 1, u: 24, v: 8, w: 8, h: 8 },
                { name: 'top', priority: 2, u: 8, v: 0, w: 8, h: 8 },
                { name: 'bottom', priority: 3, u: 16, v: 0, w: 8, h: 8 },
                { name: 'left', priority: 4, u: 16, v: 8, w: 8, h: 8 },
                { name: 'right', priority: 5, u: 0, v: 8, w: 8, h: 8 },
            ],
        },
        {
            id: 'body',
            group: 'body',
            mirrorPart: 'body',
            size: [8, 12, 4],
            decorOffset: [0, 16],
            faces: [
                { name: 'front', priority: 0, u: 20, v: 20, w: 8, h: 12 },
                { name: 'back', priority: 1, u: 32, v: 20, w: 8, h: 12 },
                { name: 'top', priority: 2, u: 20, v: 16, w: 8, h: 4 },
                { name: 'bottom', priority: 3, u: 28, v: 16, w: 8, h: 4 },
                { name: 'left', priority: 4, u: 28, v: 20, w: 4, h: 12 },
                { name: 'right', priority: 5, u: 16, v: 20, w: 4, h: 12 },
            ],
        },
        {
            id: 'rightArm',
            group: 'arms',
            mirrorPart: 'leftArm',
            size: [armW, 12, 4],
            decorOffset: [0, 16],
            faces: [
                { name: 'front', priority: 0, u: 44, v: 20, w: armW, h: 12 },
                { name: 'back', priority: 1, u: 48 + armW, v: 20, w: armW, h: 12 },
                { name: 'top', priority: 2, u: 44, v: 16, w: armW, h: 4 },
                { name: 'bottom', priority: 3, u: 44 + armW, v: 16, w: armW, h: 4 },
                { name: 'left', priority: 4, u: 44 + armW, v: 20, w: 4, h: 12 },
                { name: 'right', priority: 5, u: 40, v: 20, w: 4, h: 12 },
            ],
        },
        {
            id: 'leftArm',
            group: 'arms',
            mirrorPart: 'rightArm',
            size: [armW, 12, 4],
            decorOffset: [16, 0],
            faces: [
                { name: 'front', priority: 0, u: 36, v: 52, w: armW, h: 12 },
                { name: 'back', priority: 1, u: 40 + armW, v: 52, w: armW, h: 12 },
                { name: 'top', priority: 2, u: 36, v: 48, w: armW, h: 4 },
                { name: 'bottom', priority: 3, u: 36 + armW, v: 48, w: armW, h: 4 },
                { name: 'left', priority: 4, u: 36 + armW, v: 52, w: 4, h: 12 },
                { name: 'right', priority: 5, u: 32, v: 52, w: 4, h: 12 },
            ],
        },
        {
            id: 'rightLeg',
            group: 'legs',
            mirrorPart: 'leftLeg',
            size: [4, 12, 4],
            decorOffset: [0, 16],
            faces: [
                { name: 'front', priority: 0, u: 4, v: 20, w: 4, h: 12 },
                { name: 'back', priority: 1, u: 12, v: 20, w: 4, h: 12 },
                { name: 'top', priority: 2, u: 4, v: 16, w: 4, h: 4 },
                { name: 'bottom', priority: 3, u: 8, v: 16, w: 4, h: 4 },
                { name: 'left', priority: 4, u: 8, v: 20, w: 4, h: 12 },
                { name: 'right', priority: 5, u: 0, v: 20, w: 4, h: 12 },
            ],
        },
        {
            id: 'leftLeg',
            group: 'legs',
            mirrorPart: 'rightLeg',
            size: [4, 12, 4],
            decorOffset: [-16, 0],
            faces: [
                { name: 'front', priority: 0, u: 20, v: 52, w: 4, h: 12 },
                { name: 'back', priority: 1, u: 28, v: 52, w: 4, h: 12 },
                { name: 'top', priority: 2, u: 20, v: 48, w: 4, h: 4 },
                { name: 'bottom', priority: 3, u: 24, v: 48, w: 4, h: 4 },
                { name: 'left', priority: 4, u: 24, v: 52, w: 4, h: 12 },
                { name: 'right', priority: 5, u: 16, v: 52, w: 4, h: 12 },
            ],
        },
    ]
}

function facePixelToVoxel(
    face: SkinFaceName,
    dx: number,
    dy: number,
    size: [number, number, number],
): VoxelCoord {
    const [W, H, D] = size
    switch (face) {
        case 'front': return { x: dx, y: H - 1 - dy, z: D - 1 }
        case 'back': return { x: W - 1 - dx, y: H - 1 - dy, z: 0 }
        case 'top': return { x: dx, y: H - 1, z: dy }
        case 'bottom': return { x: dx, y: 0, z: dy }
        case 'left': return { x: W - 1, y: H - 1 - dy, z: D - 1 - dx }
        case 'right': return { x: 0, y: H - 1 - dy, z: dx }
    }
}

function voxelToFacePixel(
    face: SkinFaceName,
    coord: VoxelCoord,
    size: [number, number, number],
): [number, number] | null {
    const [W, H, D] = size
    switch (face) {
        case 'front': return coord.z === D - 1 ? [coord.x, H - 1 - coord.y] : null
        case 'back': return coord.z === 0 ? [W - 1 - coord.x, H - 1 - coord.y] : null
        case 'top': return coord.y === H - 1 ? [coord.x, coord.z] : null
        case 'bottom': return coord.y === 0 ? [coord.x, coord.z] : null
        case 'left': return coord.x === W - 1 ? [D - 1 - coord.z, H - 1 - coord.y] : null
        case 'right': return coord.x === 0 ? [coord.z, H - 1 - coord.y] : null
    }
}

function voxelIdx(coord: VoxelCoord, size: [number, number, number]): number {
    const [W, , D] = size
    return (coord.y * D + coord.z) * W + coord.x
}

function getSurfaceFaces(coord: VoxelCoord, size: [number, number, number]): SkinFaceName[] {
    const [W, H, D] = size
    const faces: SkinFaceName[] = []
    if (coord.z === D - 1) faces.push('front')
    if (coord.z === 0) faces.push('back')
    if (coord.y === H - 1) faces.push('top')
    if (coord.y === 0) faces.push('bottom')
    if (coord.x === W - 1) faces.push('left')
    if (coord.x === 0) faces.push('right')
    return faces
}

export function normalizeSkin64(
    pixels: Uint8ClampedArray,
    width = 64,
    height = 64,
): Uint8ClampedArray {
    if (width !== 64 || (height !== 64 && height !== 32)) {
        throw new Error(`Unsupported skin dimensions: ${width}x${height}`)
    }
    const out = new Uint8ClampedArray(64 * 64 * 4)
    out.set(pixels.subarray(0, 64 * height * 4))
    return out
}

export function detectSlimFromPixels(pixels: Uint8ClampedArray, alphaCutoff = DEFAULT_ALPHA_CUTOFF): boolean {
    if (pixels.length < 64 * 64 * 4) return false
    // Same slim discriminator as skinHelper.js: pixel (47, 52) is transparent on Alex (3px) arms.
    return pixels[(52 * 64 + 47) * 4 + 3] < alphaCutoff
}

function readRgba(pixels: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
    const offset = (y * 64 + x) * 4
    return [pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]]
}

function writeRgba(pixels: Uint8ClampedArray, x: number, y: number, rgba: [number, number, number, number]) {
    const offset = (y * 64 + x) * 4
    pixels[offset] = rgba[0]
    pixels[offset + 1] = rgba[1]
    pixels[offset + 2] = rgba[2]
    pixels[offset + 3] = rgba[3]
}

function buildPartOccupancyMap(
    skinData: Uint8ClampedArray,
    specs: readonly PartSpec[],
    alphaCutoff: number,
): Map<SkinPartId, { spec: PartSpec; occupied: Uint8Array; occupiedCount: number }> {
    const map = new Map<SkinPartId, { spec: PartSpec; occupied: Uint8Array; occupiedCount: number }>()
    for (const spec of specs) {
        const [W, H, D] = spec.size
        const occupied = new Uint8Array(W * H * D)
        let occupiedCount = 0
        const [du, dv] = spec.decorOffset
        for (const face of spec.faces) {
            for (let dy = 0; dy < face.h; dy++) {
                for (let dx = 0; dx < face.w; dx++) {
                    const ox = face.u + dx + du
                    const oy = face.v + dy + dv
                    const alpha = skinData[(oy * 64 + ox) * 4 + 3]
                    if (alpha < alphaCutoff) continue
                    const coord = facePixelToVoxel(face.name, dx, dy, spec.size)
                    const idx = voxelIdx(coord, spec.size)
                    if (!occupied[idx]) {
                        occupied[idx] = 1
                        occupiedCount++
                    }
                }
            }
        }
        map.set(spec.id, { spec, occupied, occupiedCount })
    }
    return map
}

/**
 * Analyzes left-right symmetry of outer-layer voxel protrusions across all 6 Minecraft body parts
 * (head, body, left/right arms, left/right legs), ignoring pixel colors/textures.
 *
 * For the head, the front face plane (z = 7) is excluded so intentional facial overlays
 * (e.g. side-swept bangs, eyepatches) are neither flagged nor extruded during repair.
 */
export function analyzeBodyOuterSymmetry(
    pixels: Uint8ClampedArray,
    options: { width?: number; height?: number; isSlim?: boolean; alphaCutoff?: number } = {},
): BodySymmetryReport {
    const width = options.width ?? 64
    const height = options.height ?? 64
    const alphaCutoff = options.alphaCutoff ?? DEFAULT_ALPHA_CUTOFF
    const skinData = normalizeSkin64(pixels, width, height)
    const isSlim = options.isSlim ?? detectSlimFromPixels(skinData, alphaCutoff)
    const specs = getSkinPartSpecs(isSlim)
    const occupancy = buildPartOccupancyMap(skinData, specs, alphaCutoff)

    const parts = {} as Record<SkinPartId, PartSymmetrySummary>
    const missingByGroup: Record<SymmetryGroupId, number> = {
        head: 0,
        body: 0,
        arms: 0,
        legs: 0,
    }
    let totalMissingCount = 0

    for (const spec of specs) {
        const current = occupancy.get(spec.id)!
        const mirrorEntry = occupancy.get(spec.mirrorPart)!
        const [W, H, D] = spec.size
        const missingVoxels: PartMissingVoxel[] = []
        // Exclude the front face plane (z = D - 1) on the head so facial features/bangs stay untouched.
        const maxZ = spec.id === 'head' ? D - 2 : D - 1

        for (let y = H - 1; y >= 0; y--) {
            for (let z = maxZ; z >= 0; z--) {
                for (let x = 0; x < W; x++) {
                    if (x !== 0 && x !== W - 1 && y !== 0 && y !== H - 1 && z !== 0 && z !== D - 1) continue
                    const coord: VoxelCoord = { x, y, z }
                    if (current.occupied[voxelIdx(coord, spec.size)]) continue
                    const mirror: VoxelCoord = { x: W - 1 - x, y, z }
                    if (!mirrorEntry.occupied[voxelIdx(mirror, mirrorEntry.spec.size)]) continue

                    missingVoxels.push({
                        ...coord,
                        part: spec.id,
                        mirrorPart: spec.mirrorPart,
                        mirror,
                        faces: getSurfaceFaces(coord, spec.size),
                    })
                }
            }
        }

        parts[spec.id] = {
            part: spec.id,
            occupiedCount: current.occupiedCount,
            missingVoxels,
            isSymmetric: missingVoxels.length === 0,
        }
        missingByGroup[spec.group] += missingVoxels.length
        totalMissingCount += missingVoxels.length
    }

    return {
        isSlim,
        isSymmetric: totalMissingCount === 0,
        isHeadSymmetric: parts.head.isSymmetric,
        totalMissingCount,
        headMissingCount: parts.head.missingVoxels.length,
        missingByGroup,
        parts,
    }
}

function findInnerLayerColor(
    skinData: Uint8ClampedArray,
    spec: PartSpec,
    faceDef: FaceRectDef,
    dx: number,
    dy: number,
    coord: VoxelCoord,
    mirrorOuterRgba: [number, number, number, number],
    alphaCutoff: number,
): [number, number, number, number] {
    // 1. Primary: inner-layer pixel directly beneath this exact outer-layer pixel.
    const direct = readRgba(skinData, faceDef.u + dx, faceDef.v + dy)
    if (direct[3] >= alphaCutoff) {
        return [direct[0], direct[1], direct[2], 255]
    }

    // 2. Fallback: another opaque inner-layer face pixel on the same voxel (priority order).
    for (const altFace of spec.faces) {
        const altPx = voxelToFacePixel(altFace.name, coord, spec.size)
        if (!altPx) continue
        const alt = readRgba(skinData, altFace.u + altPx[0], altFace.v + altPx[1])
        if (alt[3] >= alphaCutoff) {
            return [alt[0], alt[1], alt[2], 255]
        }
    }

    // 3. Fallback: nearest opaque inner-layer pixel on the same base face.
    let bestDist = Infinity
    let bestColor: [number, number, number, number] | null = null
    for (let fy = 0; fy < faceDef.h; fy++) {
        for (let fx = 0; fx < faceDef.w; fx++) {
            const candidate = readRgba(skinData, faceDef.u + fx, faceDef.v + fy)
            if (candidate[3] < alphaCutoff) continue
            const dist = Math.abs(fx - dx) + Math.abs(fy - dy)
            if (dist < bestDist) {
                bestDist = dist
                bestColor = [candidate[0], candidate[1], candidate[2], 255]
            }
        }
    }
    if (bestColor) return bestColor

    // 4. Last resort (completely blank inner face): mirror outer pixel color.
    return [mirrorOuterRgba[0], mirrorOuterRgba[1], mirrorOuterRgba[2], 255]
}

/**
 * Repairs left-right outer-layer asymmetry for either the head ('head') or full body ('full').
 *
 * Every asymmetric & missing outer-layer voxel is extruded on the exact face(s) present on its
 * left-right mirrored counterpart, using the inner-layer (base) texture at the same position.
 * Existing outer-layer pixels and all inner-layer pixels remain untouched.
 */
export function repairBodyOuterSymmetry(
    pixels: Uint8ClampedArray,
    scope: SymmetryScope,
    options: { width?: number; height?: number; isSlim?: boolean; alphaCutoff?: number } = {},
): SymmetryRepairResult {
    const width = options.width ?? 64
    const height = options.height ?? 64
    const alphaCutoff = options.alphaCutoff ?? DEFAULT_ALPHA_CUTOFF
    const sourceData = normalizeSkin64(pixels, width, height)
    const isSlim = options.isSlim ?? detectSlimFromPixels(sourceData, alphaCutoff)

    const before = analyzeBodyOuterSymmetry(sourceData, { width: 64, height: 64, isSlim, alphaCutoff })
    const repairedPixels = new Uint8ClampedArray(sourceData)
    const specs = getSkinPartSpecs(isSlim)
    const specById = new Map<SkinPartId, PartSpec>(specs.map(spec => [spec.id, spec]))
    const targetParts: readonly SkinPartId[] = scope === 'head'
        ? ['head']
        : ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg']

    const repairedByGroup: Record<SymmetryGroupId, number> = {
        head: 0,
        body: 0,
        arms: 0,
        legs: 0,
    }
    let repairedVoxelCount = 0
    let repairedPixelCount = 0

    for (const partId of targetParts) {
        const spec = specById.get(partId)!
        const mirrorSpec = specById.get(spec.mirrorPart)!
        const faceMap = new Map<SkinFaceName, FaceRectDef>(spec.faces.map(f => [f.name, f]))
        const mirrorFaceMap = new Map<SkinFaceName, FaceRectDef>(mirrorSpec.faces.map(f => [f.name, f]))
        const [du, dv] = spec.decorOffset
        const [mdu, mdv] = mirrorSpec.decorOffset

        for (const missing of before.parts[partId].missingVoxels) {
            let voxelChanged = false
            for (const faceName of missing.faces) {
                const faceDef = faceMap.get(faceName)!
                const mirrorFaceName = FACE_MIRROR_MAP[faceName]
                const mirrorFaceDef = mirrorFaceMap.get(mirrorFaceName)!

                const localPx = voxelToFacePixel(faceName, missing, spec.size)
                const mirrorPx = voxelToFacePixel(mirrorFaceName, missing.mirror, mirrorSpec.size)
                if (!localPx || !mirrorPx) continue

                const mirrorOuter = readRgba(
                    sourceData,
                    mirrorFaceDef.u + mirrorPx[0] + mdu,
                    mirrorFaceDef.v + mirrorPx[1] + mdv,
                )
                if (mirrorOuter[3] < alphaCutoff) continue

                const targetX = faceDef.u + localPx[0] + du
                const targetY = faceDef.v + localPx[1] + dv
                if (sourceData[(targetY * 64 + targetX) * 4 + 3] >= alphaCutoff) continue

                const fillColor = findInnerLayerColor(
                    sourceData,
                    spec,
                    faceDef,
                    localPx[0],
                    localPx[1],
                    missing,
                    mirrorOuter,
                    alphaCutoff,
                )
                writeRgba(repairedPixels, targetX, targetY, fillColor)
                repairedPixelCount++
                voxelChanged = true
            }
            if (voxelChanged) {
                repairedVoxelCount++
                repairedByGroup[spec.group]++
            }
        }
    }

    const after = analyzeBodyOuterSymmetry(repairedPixels, { width: 64, height: 64, isSlim, alphaCutoff })
    return {
        scope,
        repairedPixels,
        repairedVoxelCount,
        repairedPixelCount,
        repairedByGroup,
        before,
        after,
    }
}

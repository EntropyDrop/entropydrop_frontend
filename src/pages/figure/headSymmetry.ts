export type HeadFaceName = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'

export interface HeadVoxelCoord {
    /** 0 = character right (-X), 7 = character left (+X) */
    x: number
    /** 0 = bottom (-Y), 7 = top (+Y) */
    y: number
    /** 0 = back (-Z), 7 = front (+Z) */
    z: number
}

export interface OccupiedHeadVoxel extends HeadVoxelCoord {
    /** Per-face RGB hex colors sampled from opaque outer-layer pixels (0xRRGGBB). */
    faceColors: Partial<Record<HeadFaceName, number>>
    /** Highest-priority fallback RGB hex color (front > back > top > bottom > left > right). */
    fallbackColor: number
}

export interface MissingHeadVoxel extends HeadVoxelCoord {
    /** Occupied counterpart voxel across the left-right symmetry plane: (7 - x, y, z). */
    mirror: HeadVoxelCoord
    /** Outer head face(s) touched by this surface voxel. */
    faces: HeadFaceName[]
    /** Character side where this voxel is missing: 'right' (x < 4) or 'left' (x >= 4). */
    side: 'right' | 'left'
}

export interface HeadSymmetryEditState {
    textureUrl: string
    name?: string
    passedLogId?: string
    isPublic?: boolean
}

export interface HeadSymmetryReport {
    isSymmetric: boolean
    occupiedCount: number
    occupiedVoxels: OccupiedHeadVoxel[]
    missingVoxels: MissingHeadVoxel[]
    missingByFace: Record<HeadFaceName, number>
    /** Normalized 64×64 RGBA pixel snapshot (alpha thresholded at cutoff for overlay/base preview). */
    skinData: Uint8ClampedArray
}

export const HEAD_SIZE = 8
export const DEFAULT_SKIN_ALPHA_CUTOFF = 128
export const BREATHING_PERIOD_SECONDS = 1.8

/**
 * Smooth sinusoidal breathing curve in [0, 1] (~0.556 Hz, well below WCAG 2.3.1 flash threshold).
 */
export function computeBreathingLevel(elapsedSec: number): number {
    return 0.5 + 0.5 * Math.sin((elapsedSec / BREATHING_PERIOD_SECONDS) * Math.PI * 2 + Math.PI / 4)
}

/**
 * Computes an ideal initial camera direction vector aimed toward the centroid of
 * the missing asymmetric voxels so the user sees them immediately on open.
 */
export function computeInitialCameraDirection(missingVoxels: readonly MissingHeadVoxel[]): [number, number, number] {
    if (missingVoxels.length === 0) return [0.62, 0.34, 0.78]
    let sumX = 0
    let sumY = 0
    let sumZ = 0
    for (const v of missingVoxels) {
        sumX += v.x - 3.5
        sumY += v.y - 3.5
        sumZ += v.z - 3.5
    }
    const avgX = sumX / missingVoxels.length
    const avgY = sumY / missingVoxels.length
    const avgZ = sumZ / missingVoxels.length

    const dirX = avgX >= 0 ? 0.68 : -0.68
    const dirZ = avgZ >= -0.01 ? 0.85 : -0.85
    const dirY = avgY > 2.2 ? 0.72 : avgY < -2.2 ? -0.62 : avgY >= -1.2 ? 0.36 : -0.32
    const len = Math.hypot(dirX, dirY, dirZ) || 1
    return [dirX / len, dirY / len, dirZ / len]
}

interface HeadOverlayFaceDef {
    name: HeadFaceName
    /** Priority matches resolveVoxelConsistency (front > back > top > bottom > left > right). */
    priority: number
    u: number
    v: number
    toVoxel: (dx: number, dy: number) => HeadVoxelCoord
}

/**
 * Exact head outer-layer (hat) UV-to-3D voxel mapping matching MC.tsx,
 * minefigure skinBlocks.ts, skinHelper.js (resolveVoxelConsistency), and origamiLayout.ts.
 *
 * Coordinate convention:
 * - x: 0 (character right / -X) .. 7 (character left / +X)
 * - y: 0 (bottom / -Y)          .. 7 (top / +Y)
 * - z: 0 (back / -Z)            .. 7 (front / +Z)
 */
export const HEAD_OVERLAY_FACES: readonly HeadOverlayFaceDef[] = [
    { name: 'front', priority: 0, u: 40, v: 8, toVoxel: (dx, dy) => ({ x: dx, y: 7 - dy, z: 7 }) },
    { name: 'back', priority: 1, u: 56, v: 8, toVoxel: (dx, dy) => ({ x: 7 - dx, y: 7 - dy, z: 0 }) },
    { name: 'top', priority: 2, u: 40, v: 0, toVoxel: (dx, dy) => ({ x: dx, y: 7, z: dy }) },
    { name: 'bottom', priority: 3, u: 48, v: 0, toVoxel: (dx, dy) => ({ x: dx, y: 0, z: dy }) },
    { name: 'left', priority: 4, u: 48, v: 8, toVoxel: (dx, dy) => ({ x: 7, y: 7 - dy, z: 7 - dx }) },
    { name: 'right', priority: 5, u: 32, v: 8, toVoxel: (dx, dy) => ({ x: 0, y: 7 - dy, z: dx }) },
] as const

export function headVoxelIndex(x: number, y: number, z: number): number {
    return (y * HEAD_SIZE + z) * HEAD_SIZE + x
}

export function getHeadSurfaceFaces(x: number, y: number, z: number): HeadFaceName[] {
    const faces: HeadFaceName[] = []
    if (z === 7) faces.push('front')
    if (z === 0) faces.push('back')
    if (y === 7) faces.push('top')
    if (y === 0) faces.push('bottom')
    if (x === 7) faces.push('left')
    if (x === 0) faces.push('right')
    return faces
}

function normalizeSkinPixels(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
): Uint8ClampedArray {
    const normalized = new Uint8ClampedArray(64 * 64 * 4)
    const copyHeight = Math.min(height, 64)
    if (width === 64) {
        normalized.set(pixels.subarray(0, 64 * copyHeight * 4))
        return normalized
    }
    for (let y = 0; y < copyHeight; y++) {
        for (let x = 0; x < Math.min(width, 64); x++) {
            const src = (y * width + x) * 4
            const dst = (y * 64 + x) * 4
            normalized[dst] = pixels[src]
            normalized[dst + 1] = pixels[src + 1]
            normalized[dst + 2] = pixels[src + 2]
            normalized[dst + 3] = pixels[src + 3]
        }
    }
    return normalized
}

/**
 * Checks whether the head outer-layer (hat) 3D voxel protrusion is left-right symmetric,
 * excluding the front face plane (z = 7), ignoring pixel colors/textures, and comparing
 * only voxel occupancy across X <-> (7 - X).
 *
 * A surface voxel (x, y, z) on the 8x8x8 head shell is occupied if at least one touching
 * head-overlay UV pixel has alpha >= alphaCutoff (matching processSkin(..., 0.5)).
 */
export function analyzeHeadOuterSymmetry(
    pixels: Uint8ClampedArray,
    width = 64,
    height = 64,
    alphaCutoff = DEFAULT_SKIN_ALPHA_CUTOFF,
): HeadSymmetryReport {
    if (width !== 64 || (height !== 64 && height !== 32)) {
        throw new Error(`Unsupported skin dimensions: ${width}x${height}`)
    }

    const skinData = normalizeSkinPixels(pixels, width, height)
    const occupied = new Uint8Array(HEAD_SIZE * HEAD_SIZE * HEAD_SIZE)
    const voxelMap = new Map<number, {
        x: number
        y: number
        z: number
        faceColors: Partial<Record<HeadFaceName, number>>
        fallbackColor: number
        fallbackPriority: number
    }>()

    for (const face of HEAD_OVERLAY_FACES) {
        for (let dy = 0; dy < HEAD_SIZE; dy++) {
            for (let dx = 0; dx < HEAD_SIZE; dx++) {
                const px = face.u + dx
                const py = face.v + dy
                const offset = (py * 64 + px) * 4
                const a = skinData[offset + 3]
                if (a < alphaCutoff) continue

                const coord = face.toVoxel(dx, dy)
                const idx = headVoxelIndex(coord.x, coord.y, coord.z)
                occupied[idx] = 1

                const color = (skinData[offset] << 16) | (skinData[offset + 1] << 8) | skinData[offset + 2]
                let entry = voxelMap.get(idx)
                if (!entry) {
                    entry = {
                        ...coord,
                        faceColors: {},
                        fallbackColor: color,
                        fallbackPriority: face.priority,
                    }
                    voxelMap.set(idx, entry)
                }
                entry.faceColors[face.name] = color
                if (face.priority < entry.fallbackPriority) {
                    entry.fallbackColor = color
                    entry.fallbackPriority = face.priority
                }
            }
        }
    }

    const occupiedVoxels: OccupiedHeadVoxel[] = []
    for (const entry of voxelMap.values()) {
        occupiedVoxels.push({
            x: entry.x,
            y: entry.y,
            z: entry.z,
            faceColors: entry.faceColors,
            fallbackColor: entry.fallbackColor,
        })
    }

    const missingVoxels: MissingHeadVoxel[] = []
    const missingByFace: Record<HeadFaceName, number> = {
        front: 0,
        back: 0,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
    }

    // Iterate over all non-face surface voxels on the 8x8x8 shell in deterministic order.
    // Exclude the front face plane (z = HEAD_SIZE - 1) so intentional facial overlays
    // (such as side-swept bangs or eyepatches) do not trigger asymmetry warnings.
    for (let y = HEAD_SIZE - 1; y >= 0; y--) {
        for (let z = HEAD_SIZE - 2; z >= 0; z--) {
            for (let x = 0; x < HEAD_SIZE; x++) {
                if (x !== 0 && x !== 7 && y !== 0 && y !== 7 && z !== 0) continue
                const idx = headVoxelIndex(x, y, z)
                if (occupied[idx]) continue
                const mirrorX = HEAD_SIZE - 1 - x
                if (!occupied[headVoxelIndex(mirrorX, y, z)]) continue

                const faces = getHeadSurfaceFaces(x, y, z)
                for (const faceName of faces) {
                    missingByFace[faceName]++
                }
                missingVoxels.push({
                    x,
                    y,
                    z,
                    mirror: { x: mirrorX, y, z },
                    faces,
                    side: x < HEAD_SIZE / 2 ? 'right' : 'left',
                })
            }
        }
    }

    return {
        isSymmetric: missingVoxels.length === 0,
        occupiedCount: occupiedVoxels.length,
        occupiedVoxels,
        missingVoxels,
        missingByFace,
        skinData,
    }
}

/**
 * Decodes an HTMLImageElement or HTMLCanvasElement into 64×64 RGBA pixels and
 * runs the head outer-layer symmetry check. Returns null if 2D canvas context
 * is unavailable (e.g. minimal headless DOM environments).
 */
export function analyzeHeadSymmetryFromSource(
    source: HTMLImageElement | HTMLCanvasElement,
    alphaCutoff = DEFAULT_SKIN_ALPHA_CUTOFF,
): HeadSymmetryReport | null {
    const width = source.width
    const height = source.height
    if (width !== 64 || (height !== 64 && height !== 32)) return null

    if (typeof document === 'undefined') return null
    const ImgCtor = typeof window !== 'undefined' ? window.HTMLImageElement : undefined
    const CanvasCtor = typeof window !== 'undefined' ? window.HTMLCanvasElement : undefined
    const isDomImage = typeof ImgCtor === 'function' && source instanceof ImgCtor
    const isDomCanvas = typeof CanvasCtor === 'function' && source instanceof CanvasCtor
    if ((typeof ImgCtor === 'function' || typeof CanvasCtor === 'function') && !isDomImage && !isDomCanvas) {
        return null
    }
    try {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return null
        ctx.imageSmoothingEnabled = false
        ctx.clearRect(0, 0, width, height)
        ctx.drawImage(source, 0, 0)
        const imageData = ctx.getImageData(0, 0, width, height)
        canvas.width = canvas.height = 1
        return analyzeHeadOuterSymmetry(imageData.data, width, height, alphaCutoff)
    } catch {
        return null
    }
}

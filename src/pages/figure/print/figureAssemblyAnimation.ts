export const FIGURE_ASSEMBLY_CYCLE_MS = 12000
export const FIGURE_ASSEMBLY_REDUCED_CYCLE_MS = 22000

export type StickerPartId =
    | 'head'
    | 'torso'
    | 'leftArm'
    | 'rightArm'
    | 'leftLeg'
    | 'rightLeg'
    | 'leftArmUpper'
    | 'leftArmLower'
    | 'rightArmUpper'
    | 'rightArmLower'
    | 'leftLegUpper'
    | 'leftLegLower'
    | 'rightLegUpper'
    | 'rightLegLower'

export interface FigureAssemblyStage {
    stickerPhase: number
    limbJointConnectorInsert: number
    hipConnectorInsert: number
    shoulderConnectorInsert: number
    neckConnectorInsert: number
    limbJoin: number
    legAlign: number
    legSeat: number
    armSeat: number
    headSeat: number
    limbGuideOpacity: number
    hipGuideOpacity: number
    shoulderGuideOpacity: number
    neckGuideOpacity: number
    rulerOpacity: number
}

const STICKER_PART_STAGGER: Record<StickerPartId, number> = {
    head: 0.0,
    torso: 0.025,
    leftArm: 0.045,
    rightArm: 0.045,
    leftArmUpper: 0.042,
    rightArmUpper: 0.042,
    leftArmLower: 0.052,
    rightArmLower: 0.052,
    leftLeg: 0.06,
    rightLeg: 0.06,
    leftLegUpper: 0.056,
    rightLegUpper: 0.056,
    leftLegLower: 0.066,
    rightLegLower: 0.066,
}

// Face order: 0:+X (front), 1:-X (back), 2:+Y (left), 3:-Y (right), 4:+Z (top), 5:-Z (bottom)
const STICKER_FACE_STAGGER: readonly number[] = [0.0, 0.045, 0.02, 0.02, 0.06, 0.06]

export function clamp01(value: number): number {
    if (value <= 0) return 0
    if (value >= 1) return 1
    return value
}

export function smoothstep01(t: number): number {
    const x = clamp01(t)
    return x * x * (3 - 2 * x)
}

export function smoothWindow(value: number, start: number, end: number): number {
    if (end <= start) return value >= end ? 1 : 0
    return smoothstep01((value - start) / (end - start))
}

/**
 * Maps elapsed animation time (ms) to normalized build progress `p` in `[0, 1]`:
 * - `0.00..0.07`: white blank kit + flat sticker sheet showcase hold (`p = 0`)
 * - `0.07..0.62`: Act 1 stickers peel from flat sheet onto blanks -> Act 2 connectors inserted -> Act 3 parts assembled (`p: 0 -> 1`)
 * - `0.62..0.80`: finished standing 3D figure hold (`p = 1`)
 * - `0.80..1.00`: smooth reverse disassembly & stickers return to flat sheet (`p: 1 -> 0`)
 */
export function sampleFigureAssemblyProgress(elapsedMs: number, reducedMotion = false): number {
    const period = reducedMotion ? FIGURE_ASSEMBLY_REDUCED_CYCLE_MS : FIGURE_ASSEMBLY_CYCLE_MS
    const wrapped = ((elapsedMs % period) + period) % period
    const u = wrapped / period

    if (u < 0.07) return 0
    if (u < 0.62) return clamp01((u - 0.07) / 0.55)
    if (u < 0.80) return 1
    return clamp01(1 - (u - 0.80) / 0.20)
}

/**
 * Evaluates normalized seating progress `[0, 1]` for a specific die-cut sticker layer
 * on a body part during Act 1 (`p in [0.02, 0.42]`):
 * - `layer = 0` (base/core face stickers) land first (`0.02..0.29`)
 * - `layer = 1` (raised outer-layer relief stickers) land right after (`0.16..0.43`)
 */
export function evaluateStickerLayerSeat(
    progress: number,
    partId: StickerPartId,
    faceIndex: number,
    layer: 0 | 1,
): number {
    const p = clamp01(progress)
    if (p <= 0) return 0
    if (p >= 0.43) return 1

    const partDelay = STICKER_PART_STAGGER[partId] ?? 0
    const faceDelay = STICKER_FACE_STAGGER[faceIndex] ?? 0
    const layerOffset = layer === 0 ? 0.02 : 0.16
    const start = layerOffset + partDelay + faceDelay
    const end = start + 0.14
    return smoothWindow(p, start, end)
}

/**
 * Evaluates staggered physical DIY assembly stages for progress `p` in `[0, 1]`:
 * 1) Pre-cut stickers press onto pure-white 3D-printed blanks (`0.02..0.42`)
 * 2) Connectors & tubes insert coaxially into sockets (`0.44..0.66`)
 * 3) Split lower/upper limb halves join coaxially on both Standard sizes (`0.55..0.67`)
 * 4) Standing legs align & torso lowers onto hip connectors (`0.60..0.78`)
 * 5) Arms glide coaxially onto seated shoulder connectors / PTFE tubes (`0.72..0.87`)
 * 6) Head lowers straight onto the seated long neck connector (`0.81..0.96`)
 */
export function evaluateFigureAssemblyStage(progress: number): FigureAssemblyStage {
    const p = clamp01(progress)
    if (p <= 0) {
        return {
            stickerPhase: 0,
            limbJointConnectorInsert: 0,
            hipConnectorInsert: 0,
            shoulderConnectorInsert: 0,
            neckConnectorInsert: 0,
            limbJoin: 0,
            legAlign: 0,
            legSeat: 0,
            armSeat: 0,
            headSeat: 0,
            limbGuideOpacity: 0.75,
            hipGuideOpacity: 0.75,
            shoulderGuideOpacity: 0.75,
            neckGuideOpacity: 0.75,
            rulerOpacity: 0,
        }
    }
    if (p >= 1) {
        return {
            stickerPhase: 1,
            limbJointConnectorInsert: 1,
            hipConnectorInsert: 1,
            shoulderConnectorInsert: 1,
            neckConnectorInsert: 1,
            limbJoin: 1,
            legAlign: 1,
            legSeat: 1,
            armSeat: 1,
            headSeat: 1,
            limbGuideOpacity: 0,
            hipGuideOpacity: 0,
            shoulderGuideOpacity: 0,
            neckGuideOpacity: 0,
            rulerOpacity: 1,
        }
    }

    const stickerPhase = smoothWindow(p, 0.02, 0.42)

    const limbJointConnectorInsert = smoothWindow(p, 0.44, 0.55)
    const hipConnectorInsert = smoothWindow(p, 0.44, 0.56)
    const shoulderConnectorInsert = smoothWindow(p, 0.49, 0.61)
    const neckConnectorInsert = smoothWindow(p, 0.54, 0.66)

    const limbJoin = smoothWindow(p, 0.55, 0.67)
    const legAlign = smoothWindow(p, 0.60, 0.70)
    const legSeat = smoothWindow(p, 0.64, 0.78)
    const armSeat = smoothWindow(p, 0.72, 0.87)
    const headSeat = smoothWindow(p, 0.81, 0.96)

    return {
        stickerPhase,
        limbJointConnectorInsert,
        hipConnectorInsert,
        shoulderConnectorInsert,
        neckConnectorInsert,
        limbJoin,
        legAlign,
        legSeat,
        armSeat,
        headSeat,
        limbGuideOpacity: 0.75 * (1 - smoothWindow(limbJoin, 0.72, 0.98)),
        hipGuideOpacity: 0.75 * (1 - smoothWindow(legSeat, 0.72, 0.98)),
        shoulderGuideOpacity: 0.75 * (1 - smoothWindow(armSeat, 0.72, 0.98)),
        neckGuideOpacity: 0.75 * (1 - smoothWindow(headSeat, 0.72, 0.98)),
        rulerOpacity: smoothWindow(p, 0.92, 0.99),
    }
}

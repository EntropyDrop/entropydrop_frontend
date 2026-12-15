import type { OrigamiPartId } from './origamiLayout'

export const ORIGAMI_DEMO_CYCLE_MS = 9600
export const ORIGAMI_DEMO_REDUCED_CYCLE_MS = 18000

const PART_STAGGER: Record<OrigamiPartId, number> = {
    torso: 0.0,
    head: 0.02,
    leftArm: 0.035,
    rightArm: 0.035,
    leftLeg: 0.05,
    rightLeg: 0.05,
}

export interface FlatNetLocalExtents {
    minX: number
    maxX: number
    minY: number
    maxY: number
    cx: number
    cy: number
    cz: number
    halfW: number
    halfH: number
}

export interface UnfoldedPartPoseSpec {
    position: [number, number, number]
    eulerXYZ: [number, number, number]
}

export interface OrigamiPartStageState {
    tabFold: number
    bodyFold: number
    assemble: number
}

export interface OrigamiGlobalStageState {
    guidesOpacity: number
    supportFold: number
    supportDrop: number
    overlayDrop: number
    rulerOpacity: number
}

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
 * Maps elapsed demo time (ms) to normalized build progress `p` in `[0, 1]`:
 * - `0.00..0.08`: brief flat-cutout showcase hold (`p = 0`)
 * - `0.08..0.48`: forward crease folding, joint assembly & dual-layer mounting (`p: 0 -> 1`)
 * - `0.48..0.75`: finished 3D origami figure showcase hold (`p = 1`)
 * - `0.75..1.00`: smooth reverse unfold back to flat paper nets (`p: 1 -> 0`)
 */
export function sampleOrigamiDemoProgress(elapsedMs: number, reducedMotion = false): number {
    const period = reducedMotion ? ORIGAMI_DEMO_REDUCED_CYCLE_MS : ORIGAMI_DEMO_CYCLE_MS
    const wrapped = ((elapsedMs % period) + period) % period
    const u = wrapped / period

    if (u < 0.08) return 0
    if (u < 0.48) return clamp01((u - 0.08) / 0.40)
    if (u < 0.75) return 1
    return clamp01(1 - (u - 0.75) / 0.25)
}

export function evaluateOrigamiPartStage(
    progress: number,
    partId: OrigamiPartId,
    hasDualLayer: boolean,
): OrigamiPartStageState {
    const p = clamp01(progress)
    if (p <= 0) return { tabFold: 0, bodyFold: 0, assemble: 0 }
    if (p >= 1) return { tabFold: 1, bodyFold: 1, assemble: 1 }

    const s = PART_STAGGER[partId]
    if (hasDualLayer) {
        // Real papercraft order:
        // 1) Fold glue tabs & crease all 6 separated base blocks completely closed (0.00..0.48)
        // 2) Fold & glue triangular supports + outer-layer stickers onto each separated block (0.49..0.77)
        // 3) Assemble the 6 finished dual-layer blocks together along joint guides (0.76..1.00)
        return {
            tabFold: smoothWindow(p, s * 0.4, 0.20 + s * 0.4),
            bodyFold: smoothWindow(p, 0.05 + s, 0.43 + s),
            assemble: smoothWindow(p, 0.76 + s * 0.3, 0.98 + s * 0.4),
        }
    }

    return {
        tabFold: smoothWindow(p, s * 0.5, 0.28 + s * 0.5),
        bodyFold: smoothWindow(p, 0.08 + s, 0.64 + s),
        assemble: smoothWindow(p, 0.56 + s * 0.6, 0.95 + s),
    }
}

export function evaluateOrigamiGlobalStage(
    progress: number,
    hasDualLayer: boolean,
): OrigamiGlobalStageState {
    const p = clamp01(progress)
    if (p <= 0) {
        return {
            guidesOpacity: 0,
            supportFold: 0,
            supportDrop: 0,
            overlayDrop: 0,
            rulerOpacity: 0,
        }
    }
    if (p >= 1) {
        return {
            guidesOpacity: 0,
            supportFold: 1,
            supportDrop: 1,
            overlayDrop: 1,
            rulerOpacity: 1,
        }
    }

    if (hasDualLayer) {
        // Strictly sequential dual-layer mounting while parts are still separated:
        // - 0.49..0.60: supports fold 100% closed in mid-air above the face (caps never dip into base face)
        // - 0.59..0.67: closed triangular prisms seat cleanly onto base anchor spots
        // - 0.66..0.77: outer-layer stickers lower onto the already-seated supports
        // - 0.74..0.98: completed dual-layer blocks glide together along joint guides
        return {
            guidesOpacity: smoothWindow(p, 0.73, 0.82) * (1 - smoothWindow(p, 0.92, 0.99)),
            supportFold: smoothWindow(p, 0.49, 0.60),
            supportDrop: smoothWindow(p, 0.59, 0.67),
            overlayDrop: smoothWindow(p, 0.66, 0.77),
            rulerOpacity: smoothWindow(p, 0.88, 0.98),
        }
    }

    return {
        guidesOpacity: smoothWindow(p, 0.52, 0.66) * (1 - smoothWindow(p, 0.86, 0.98)),
        supportFold: 1,
        supportDrop: 1,
        overlayDrop: 1,
        rulerOpacity: smoothWindow(p, 0.86, 0.98),
    }
}

/**
 * Computes the flat unfolded bounding box of a part net in `partRoot` local coordinates
 * (where `front` face center sits at `(0, 0, +D/2)` when `bodyFold = 0`).
 */
export function computeFlatNetLocalExtents(
    widthWorld: number,
    heightWorld: number,
    depthWorld: number,
    tabWorld: number,
    taper: number,
): FlatNetLocalExtents {
    const W = widthWorld
    const H = heightWorld
    const D = depthWorld
    const t = tabWorld

    if (taper > 0) {
        const Wtop = W * (1 - taper)
        const dx = (W - Wtop) / 2
        const Hside = Math.hypot(H, dx)
        const cosA = H / Hside
        const halfW = W / 2 + (D + t) * cosA
        const minX = -halfW
        const maxX = halfW
        const minY = -H / 2 - D - t
        const maxY = H / 2 + D + H
        return {
            minX,
            maxX,
            minY,
            maxY,
            cx: 0,
            cy: (minY + maxY) / 2,
            cz: D / 2,
            halfW,
            halfH: (maxY - minY) / 2,
        }
    }

    const minX = -W / 2 - Math.max(D, t)
    const maxX = W / 2 + D + W + t
    const minY = -H / 2 - D - t
    const maxY = H / 2 + D + t
    return {
        minX,
        maxX,
        minY,
        maxY,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        cz: D / 2,
        halfW: (maxX - minX) / 2,
        halfH: (maxY - minY) / 2,
    }
}

/**
 * Computes collision-free unfolded 3D poses for all 6 parts above `floorY` in a compact
 * triptych stage so flat paper cutouts neither overlap each other nor clip the ground grid.
 */
export function computeUnfoldedPartPoses(
    parts: ReadonlyArray<{
        id: OrigamiPartId
        widthWorld: number
        heightWorld: number
        depthWorld: number
        taper: number
        assembledPos: [number, number, number]
    }>,
    tabWorld: number,
    unit: number,
    floorY: number,
): Record<OrigamiPartId, UnfoldedPartPoseSpec> {
    const extents = {} as Record<OrigamiPartId, FlatNetLocalExtents>
    const byId = {} as Record<OrigamiPartId, (typeof parts)[number]>
    for (const part of parts) {
        byId[part.id] = part
        extents[part.id] = computeFlatNetLocalExtents(
            part.widthWorld,
            part.heightWorld,
            part.depthWorld,
            tabWorld,
            part.taper,
        )
    }

    const torso = byId.torso
    const head = byId.head
    const torsoExt = extents.torso
    const headExt = extents.head
    const armExt = extents.leftArm
    const legExt = extents.leftLeg

    const torsoCenterY = Math.max(
        torso.assembledPos[1] + 2.0 * unit,
        floorY + torsoExt.halfH + 1.2 * unit,
    )
    const torsoCenterZ = -2.4 * unit

    const headCenterY = Math.max(
        torsoCenterY + torso.heightWorld / 2 + head.heightWorld / 2 + head.depthWorld * 0.85 + 2.4 * unit,
        floorY + headExt.halfH + 2.0 * unit,
    )
    const headCenterZ = 3.4 * unit

    const armYaw = 0.68
    const armAbsX = torsoExt.halfW + armExt.halfW * Math.cos(armYaw) + 1.6 * unit
    const armCenterY = Math.max(torsoCenterY, floorY + armExt.halfH + 1.0 * unit)
    const armCenterZ = 2.8 * unit

    const legYaw = 0.28
    const legPitch = -0.20
    const legAbsX = legExt.halfW * Math.cos(legYaw) + 1.4 * unit
    const legCenterY = floorY + legExt.halfH * Math.cos(legPitch) + Math.abs(legExt.cz * Math.sin(legPitch)) + 0.9 * unit
    const legCenterZ = 9.2 * unit

    const rootFromNetCenter = (
        ext: FlatNetLocalExtents,
        targetCenter: [number, number, number],
        euler: [number, number, number],
    ): UnfoldedPartPoseSpec => {
        const [rx, ry, rz] = euler
        // Rotate local net center (cx, cy, cz) by Euler XYZ (rx, ry, rz=0) so the rotated flat net centers on targetCenter
        const cosX = Math.cos(rx)
        const sinX = Math.sin(rx)
        const cosY = Math.cos(ry)
        const sinY = Math.sin(ry)
        const cosZ = Math.cos(rz)
        const sinZ = Math.sin(rz)

        // R = R_x(rx) * R_y(ry) * R_z(rz) (Three.js default 'XYZ' applies Z? Wait: Three.js Euler 'XYZ' matrix is R_x * R_y * R_z!)
        const x1 = ext.cx * cosZ - ext.cy * sinZ
        const y1 = ext.cx * sinZ + ext.cy * cosZ
        const z1 = ext.cz

        const x2 = x1 * cosY + z1 * sinY
        const y2 = y1
        const z2 = -x1 * sinY + z1 * cosY

        const wx = x2
        const wy = y2 * cosX - z2 * sinX
        const wz = y2 * sinX + z2 * cosX

        return {
            position: [targetCenter[0] - wx, targetCenter[1] - wy, targetCenter[2] - wz],
            eulerXYZ: euler,
        }
    }

    return {
        torso: rootFromNetCenter(torsoExt, [0, torsoCenterY, torsoCenterZ], [0, 0, 0]),
        head: rootFromNetCenter(headExt, [0, headCenterY, headCenterZ], [0.10, 0, 0]),
        leftArm: rootFromNetCenter(armExt, [armAbsX, armCenterY, armCenterZ], [0, -armYaw, 0]),
        rightArm: rootFromNetCenter(extents.rightArm, [-armAbsX, armCenterY, armCenterZ], [0, armYaw, 0]),
        leftLeg: rootFromNetCenter(legExt, [legAbsX, legCenterY, legCenterZ], [legPitch, -legYaw, 0]),
        rightLeg: rootFromNetCenter(extents.rightLeg, [-legAbsX, legCenterY, legCenterZ], [legPitch, legYaw, 0]),
    }
}

const SQRT3 = Math.sqrt(3)
const TRI_FOLD_RAD = (2 * Math.PI) / 3

/**
 * Builds non-indexed triangle vertex positions (12 triangles = 36 vertices = 108 floats) for one
 * equilateral-prism wall whose outer face lies strictly on `y = 0, x in [-outerWidth/2, +outerWidth/2]`
 * and whose thickness grows strictly inward (`+Y`) with exact 30° mitered ends (`dx = t * sqrt(3)`).
 * When 3 identical walls fold by ±120°, their mitered corners meet flush with zero outward overhang
 * and zero corner self-intersection.
 */
export function buildMiteredPrismWallPositions(
    outerWidth: number,
    requestedThickness: number,
    prismHeight: number,
): { positions: Float32Array; thickness: number; innerWidth: number } {
    const s = Math.max(1e-4, outerWidth)
    const h = Math.max(1e-4, prismHeight)
    const t = Math.max(1e-5, Math.min(requestedThickness, (s * 0.36) / SQRT3))
    const dx = t * SQRT3

    const x0 = -s / 2
    const x1 = s / 2
    const ix0 = x0 + dx
    const ix1 = x1 - dx
    const z0 = -h / 2
    const z1 = h / 2

    const OBL: [number, number, number] = [x0, 0, z0]
    const OBR: [number, number, number] = [x1, 0, z0]
    const OTR: [number, number, number] = [x1, 0, z1]
    const OTL: [number, number, number] = [x0, 0, z1]
    const IBL: [number, number, number] = [ix0, t, z0]
    const IBR: [number, number, number] = [ix1, t, z0]
    const ITR: [number, number, number] = [ix1, t, z1]
    const ITL: [number, number, number] = [ix0, t, z1]

    const out = new Float32Array(12 * 3 * 3)
    let cursor = 0
    const pushTri = (
        a: [number, number, number],
        b: [number, number, number],
        c: [number, number, number],
    ) => {
        out[cursor++] = a[0]; out[cursor++] = a[1]; out[cursor++] = a[2]
        out[cursor++] = b[0]; out[cursor++] = b[1]; out[cursor++] = b[2]
        out[cursor++] = c[0]; out[cursor++] = c[1]; out[cursor++] = c[2]
    }
    const pushQuad = (
        a: [number, number, number],
        b: [number, number, number],
        c: [number, number, number],
        d: [number, number, number],
    ) => {
        pushTri(a, b, c)
        pushTri(a, c, d)
    }

    // Outer face (-Y), inner face (+Y), top rim (+Z), bottom rim (-Z), left & right 30° miter bevels
    pushQuad(OBL, OBR, OTR, OTL)
    pushQuad(IBR, IBL, ITL, ITR)
    pushQuad(OTL, OTR, ITR, ITL)
    pushQuad(IBL, IBR, OBR, OBL)
    pushQuad(IBL, OBL, OTL, ITL)
    pushQuad(OBR, IBR, ITR, OTR)

    return {
        positions: out,
        thickness: t,
        innerWidth: ix1 - ix0,
    }
}

/**
 * Computes the minimum normalized wing-fold fraction `minFold` in `[0, 0.75]` (`0°..90°`) so an
 * unfolding triangular support strip never overhangs its base face edges or collides with another
 * support on the same face.
 */
export function computeSafeMinSupportFold(
    lx: number,
    ly: number,
    side: number,
    baseHalfRowW: number,
    sameFacePeers: ReadonlyArray<{ lx: number; ly: number; side: number }>,
): number {
    if (side <= 1e-6) return 0
    const hTri = side * (SQRT3 / 2)
    let maxHalfSpanX = Math.max(side * 0.5, Math.min(baseHalfRowW - lx, baseHalfRowW + lx) - side * 0.04)

    for (const peer of sameFacePeers) {
        const peerH = peer.side * (SQRT3 / 2)
        if (Math.abs(ly - peer.ly) < (hTri + peerH) * 0.62) {
            const sharedGapHalf = Math.abs(lx - peer.lx) * 0.48
            if (sharedGapHalf < maxHalfSpanX) {
                maxHalfSpanX = Math.max(side * 0.5, sharedGapHalf)
            }
        }
    }

    if (maxHalfSpanX >= side * 1.5) return 0
    if (maxHalfSpanX <= side * 0.5) return 0.75
    const cosTheta = Math.max(0, Math.min(1, (maxHalfSpanX - side * 0.5) / side))
    return Math.min(0.75, Math.max(0, Math.acos(cosTheta) / TRI_FOLD_RAD))
}


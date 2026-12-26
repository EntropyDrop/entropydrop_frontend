import { renderCuteSkin } from './cuteSkin2dRenderer'
import { isLegacySkinDimensions, mirrorLegacyLimbsOnCanvas } from './skin64'

export type Skin2DRenderOptions = {
    scale: number
    showOverlay: boolean
    overlayInflated: boolean
    cuteMode?: boolean
}

export type SkinImageSource = CanvasImageSource & {
    width: number
    height: number
}

type FaceUV = {
    u1: number
    v1: number
    u2: number
    v2: number
}

export type BoxUV = {
    right: FaceUV
    front: FaceUV
    left: FaceUV
    back: FaceUV
    top: FaceUV
    bottom: FaceUV
}

type Point3 = [number, number, number]

type StandardPartSpec = {
    inner: BoxUV
    outer: BoxUV | null
    center: Point3
    size: Point3
    outerInflation: number
}

type ProjectedFace = {
    a: Point3
    b: Point3
    c: Point3
    d: Point3
    uv: FaceUV
}

type TranslucentHit = {
    depth: number
    pixel: number
    from: number
    order: number
}

const DEPTH_RATIO = 0.5
const DEPTH_EPSILON = 1e-5
// Slight algebraically independent sample bias avoids double-blending or cracks on shared edges.
const SAMPLE_BIAS_X = 0.5 + 1e-5
const SAMPLE_BIAS_Y = 0.5 + 1.37e-5

function createBoxUV(x: number, y: number, width: number, height: number, depth: number): BoxUV {
    const rightU1 = x
    const frontU1 = rightU1 + depth
    const leftU1 = frontU1 + width
    const backU1 = leftU1 + depth
    const sideV1 = y + depth
    const sideV2 = sideV1 + height

    return {
        right: { u1: rightU1, v1: sideV1, u2: frontU1, v2: sideV2 },
        front: { u1: frontU1, v1: sideV1, u2: leftU1, v2: sideV2 },
        left: { u1: leftU1, v1: sideV1, u2: backU1, v2: sideV2 },
        back: { u1: backU1, v1: sideV1, u2: backU1 + width, v2: sideV2 },
        top: { u1: frontU1, v1: y, u2: leftU1, v2: y + depth },
        bottom: { u1: leftU1, v1: y, u2: leftU1 + width, v2: y + depth },
    }
}

function getSkinUV(slim: boolean) {
    const armWidth = slim ? 3 : 4

    return {
        head: {
            inner: createBoxUV(0, 0, 8, 8, 8),
            outer: createBoxUV(32, 0, 8, 8, 8),
        },
        body: {
            inner: createBoxUV(16, 16, 8, 12, 4),
            outer: createBoxUV(16, 32, 8, 12, 4),
        },
        rightArm: {
            inner: createBoxUV(40, 16, armWidth, 12, 4),
            outer: createBoxUV(40, 32, armWidth, 12, 4),
        },
        leftArm: {
            inner: createBoxUV(32, 48, armWidth, 12, 4),
            outer: createBoxUV(48, 48, armWidth, 12, 4),
        },
        rightLeg: {
            inner: createBoxUV(0, 16, 4, 12, 4),
            outer: createBoxUV(0, 32, 4, 12, 4),
        },
        leftLeg: {
            inner: createBoxUV(16, 48, 4, 12, 4),
            outer: createBoxUV(0, 48, 4, 12, 4),
        },
    }
}

function getPixelatedContext(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Failed to create canvas context')
    context.imageSmoothingEnabled = false
    return context
}

function createTextureCanvas(source: SkinImageSource) {
    const width = Number(source.width)
    const height = Number(source.height)
    const isLegacy = isLegacySkinDimensions(width, height)
    const isModern = width === height
    const textureScale = width / 64

    if (
        !Number.isInteger(width)
        || !Number.isInteger(height)
        || width < 64
        || !Number.isInteger(textureScale)
        || (!isLegacy && !isModern)
    ) {
        throw new Error(`Unsupported Minecraft skin dimensions: ${width}x${height}`)
    }

    const texture = document.createElement('canvas')
    texture.width = width
    texture.height = isLegacy ? width : height
    const context = getPixelatedContext(texture)
    context.clearRect(0, 0, texture.width, texture.height)
    context.drawImage(source, 0, 0, width, height)

    if (isLegacy) {
        // Legacy 2:1 skins only contain the right arm and leg. Upgrade to the
        // modern layout using Minecraft's per-face horizontal mirror rules.
        mirrorLegacyLimbsOnCanvas(context, texture.width)
    }

    return { texture, context, textureScale }
}

function detectSlim(context: CanvasRenderingContext2D, textureScale: number) {
    const x = Math.floor(55 * textureScale)
    const y = Math.floor(20 * textureScale)
    return context.getImageData(x, y, 1, 1).data[3] === 0
}

function drawFace(
    context: CanvasRenderingContext2D,
    texture: HTMLCanvasElement,
    textureScale: number,
    uv: FaceUV,
    x: number,
    y: number,
    width: number,
    height: number,
) {
    const sourceWidth = (uv.u2 - uv.u1) * textureScale
    const sourceHeight = (uv.v2 - uv.v1) * textureScale
    context.drawImage(
        texture,
        uv.u1 * textureScale,
        uv.v1 * textureScale,
        sourceWidth,
        sourceHeight,
        x,
        y,
        width,
        height,
    )
}

function projectPoint([x, y, z]: Point3): Point3 {
    return [
        x - z * DEPTH_RATIO,
        -y + z * DEPTH_RATIO * 0.5,
        x * DEPTH_RATIO + y * DEPTH_RATIO * 0.5 + z,
    ]
}

function addProjectedFace(
    faces: ProjectedFace[],
    center: Point3,
    p0: Point3,
    p1: Point3,
    p3: Point3,
    uv: FaceUV,
) {
    const a = projectPoint([center[0] + p0[0], center[1] + p0[1], center[2] + p0[2]])
    const b = projectPoint([center[0] + p1[0], center[1] + p1[1], center[2] + p1[2]])
    const d = projectPoint([center[0] + p3[0], center[1] + p3[1], center[2] + p3[2]])
    const c: Point3 = [b[0] + d[0] - a[0], b[1] + d[1] - a[1], b[2] + d[2] - a[2]]
    faces.push({ a, b, c, d, uv })
}

function addBoxFaces(
    faces: ProjectedFace[],
    center: Point3,
    [width, height, depth]: Point3,
    uv: BoxUV,
    includeHidden: boolean,
) {
    const hw = width * 0.5
    const hh = height * 0.5
    const hd = depth * 0.5

    if (includeHidden) {
        // Hidden back-facing outer faces visible through transparent front/side/top regions.
        // Back runs +X -> -X across u; right runs -Z -> +Z across u; bottom runs -Z -> +Z across v.
        addProjectedFace(faces, center, [hw, hh, -hd], [-hw, hh, -hd], [hw, -hh, -hd], uv.back)
        addProjectedFace(faces, center, [-hw, hh, -hd], [-hw, hh, hd], [-hw, -hh, -hd], uv.right)
        addProjectedFace(faces, center, [-hw, -hh, -hd], [hw, -hh, -hd], [-hw, -hh, hd], uv.bottom)
        return
    }

    addProjectedFace(faces, center, [hw, hh, hd], [hw, hh, -hd], [hw, -hh, hd], uv.left)
    addProjectedFace(faces, center, [-hw, hh, -hd], [hw, hh, -hd], [-hw, hh, hd], uv.top)
    addProjectedFace(faces, center, [-hw, hh, hd], [hw, hh, hd], [-hw, -hh, hd], uv.front)
}

function renderStandardIsometric(
    canvas: HTMLCanvasElement,
    texture: HTMLCanvasElement,
    textureContext: CanvasRenderingContext2D,
    textureScale: number,
    slim: boolean,
    uv: ReturnType<typeof getSkinUV>,
    options: Skin2DRenderOptions,
) {
    const armWidth = slim ? 3 : 4
    const outer = (value: BoxUV) => options.showOverlay ? value : null
    const inflated = options.overlayInflated
    // Ordered back-to-front along the viewing direction (+0.5, +0.25, +1) so coplanar ties
    // resolve naturally (body over legs, left arm over torso, head over shoulders).
    const parts: StandardPartSpec[] = [
        { inner: uv.rightLeg.inner, outer: outer(uv.rightLeg.outer), center: [-2, 6, 0], size: [4, 12, 4], outerInflation: inflated ? 0.5 : 0 },
        { inner: uv.leftLeg.inner, outer: outer(uv.leftLeg.outer), center: [2, 6, 0], size: [4, 12, 4], outerInflation: inflated ? 0.5 : 0 },
        { inner: uv.rightArm.inner, outer: outer(uv.rightArm.outer), center: [-4 - armWidth * 0.5, 18, 0], size: [armWidth, 12, 4], outerInflation: inflated ? 0.5 : 0 },
        { inner: uv.body.inner, outer: outer(uv.body.outer), center: [0, 18, 0], size: [8, 12, 4], outerInflation: inflated ? 0.5 : 0 },
        { inner: uv.leftArm.inner, outer: outer(uv.leftArm.outer), center: [4 + armWidth * 0.5, 18, 0], size: [armWidth, 12, 4], outerInflation: inflated ? 0.5 : 0 },
        { inner: uv.head.inner, outer: outer(uv.head.outer), center: [0, 28, 0], size: [8, 8, 8], outerInflation: inflated ? 1 : 0 },
    ]

    const faces: ProjectedFace[] = []
    for (const part of parts) {
        if (part.outer) {
            const outerSize: Point3 = [
                part.size[0] + part.outerInflation,
                part.size[1] + part.outerInflation,
                part.size[2] + part.outerInflation,
            ]
            addBoxFaces(faces, part.center, outerSize, part.outer, true)
            addBoxFaces(faces, part.center, part.size, part.inner, false)
            addBoxFaces(faces, part.center, outerSize, part.outer, false)
        } else {
            addBoxFaces(faces, part.center, part.size, part.inner, false)
        }
    }

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const face of faces) {
        for (const point of [face.a, face.b, face.c, face.d]) {
            if (point[0] < minX) minX = point[0]
            if (point[0] > maxX) maxX = point[0]
            if (point[1] < minY) minY = point[1]
            if (point[1] > maxY) maxY = point[1]
        }
    }

    const width = Math.ceil((maxX - minX) * options.scale)
    const height = Math.ceil((maxY - minY) * options.scale)
    canvas.width = width
    canvas.height = height
    const context = getPixelatedContext(canvas)
    const source = textureContext.getImageData(0, 0, texture.width, texture.height).data
    const output = context.createImageData(width, height)
    const outData = output.data
    const depths = new Float32Array(width * height).fill(-Infinity)
    const translucent: TranslucentHit[] = []
    const texWidth = texture.width
    const scale = options.scale

    for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
        const face = faces[faceIndex]
        const ax = (face.a[0] - minX) * scale
        const ay = (face.a[1] - minY) * scale
        const az = face.a[2]
        const ux = (face.b[0] - face.a[0]) * scale
        const uy = (face.b[1] - face.a[1]) * scale
        const uz = face.b[2] - az
        const vx = (face.d[0] - face.a[0]) * scale
        const vy = (face.d[1] - face.a[1]) * scale
        const vz = face.d[2] - az
        const det = ux * vy - uy * vx
        if (Math.abs(det) < 1e-8) continue

        const invDet = 1 / det
        const bx = ax + ux
        const by = ay + uy
        const cx = bx + vx
        const cy = by + vy
        const dx = ax + vx
        const dy = ay + vy
        const left = Math.max(0, Math.floor(Math.min(ax, bx, cx, dx)))
        const right = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx, dx)))
        const top = Math.max(0, Math.floor(Math.min(ay, by, cy, dy)))
        const bottom = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy, dy)))

        const duDx = vy * invDet
        const duDy = -vx * invDet
        const dvDx = -uy * invDet
        const dvDy = ux * invDet
        const u0 = face.uv.u1 * textureScale
        const v0 = face.uv.v1 * textureScale
        const uSpan = (face.uv.u2 - face.uv.u1) * textureScale
        const vSpan = (face.uv.v2 - face.uv.v1) * textureScale

        for (let py = top; py <= bottom; py++) {
            const ry = py + SAMPLE_BIAS_Y - ay
            const rx0 = left + SAMPLE_BIAS_X - ax
            let u = rx0 * duDx + ry * duDy
            let v = rx0 * dvDx + ry * dvDy
            let pixel = py * width + left

            for (let px = left; px <= right; px++, pixel++, u += duDx, v += dvDx) {
                if (u >= 0 && u < 1 && v >= 0 && v < 1) {
                    const depth = az + u * uz + v * vz
                    if (depth < depths[pixel] - DEPTH_EPSILON) continue

                    const sx = (u0 + u * uSpan) | 0
                    const sy = (v0 + v * vSpan) | 0
                    const from = (sy * texWidth + sx) << 2
                    const sa = source[from + 3]
                    if (sa === 0) continue

                    if (sa === 255) {
                        const to = pixel << 2
                        outData[to] = source[from]
                        outData[to + 1] = source[from + 1]
                        outData[to + 2] = source[from + 2]
                        outData[to + 3] = 255
                        depths[pixel] = depth
                    } else {
                        translucent.push({ depth, pixel, from, order: faceIndex })
                    }
                }
            }
        }
    }

    if (translucent.length > 0) {
        translucent.sort((a, b) => (Math.abs(a.depth - b.depth) > DEPTH_EPSILON ? a.depth - b.depth : a.order - b.order))
        for (let i = 0; i < translucent.length; i++) {
            const hit = translucent[i]
            if (hit.depth < depths[hit.pixel] - DEPTH_EPSILON) continue
            const to = hit.pixel << 2
            const alpha = source[hit.from + 3] / 255
            const behind = (outData[to + 3] / 255) * (1 - alpha)
            const combined = alpha + behind
            if (combined <= 0) continue
            outData[to] = (source[hit.from] * alpha + outData[to] * behind) / combined
            outData[to + 1] = (source[hit.from + 1] * alpha + outData[to + 1] * behind) / combined
            outData[to + 2] = (source[hit.from + 2] * alpha + outData[to + 2] * behind) / combined
            outData[to + 3] = combined * 255
        }
    }

    context.putImageData(output, 0, 0)
}

export function renderSkinIsometricFast(
    canvas: HTMLCanvasElement,
    source: SkinImageSource,
    options: Skin2DRenderOptions,
) {
    const { texture, context: textureContext, textureScale } = createTextureCanvas(source)
    const slim = detectSlim(textureContext, textureScale)
    const uv = getSkinUV(slim)
    if (options.cuteMode) {
        renderCuteSkin(canvas, texture, slim, [uv.head, uv.body, uv.leftArm, uv.rightArm, uv.leftLeg, uv.rightLeg], options)
        return
    }
    renderStandardIsometric(canvas, texture, textureContext, textureScale, slim, uv, options)
}

// A half-turn around Y swaps the visible sides and rotates the horizontal faces in place.
function backViewUV(uv: ReturnType<typeof getSkinUV>) {
    const turn = ({ u1, v1, u2, v2 }: FaceUV): FaceUV => ({ u1: u2, v1: v2, u2: u1, v2: v1 })
    const box = (faces: BoxUV): BoxUV => ({
        front: faces.back, back: faces.front, left: faces.right, right: faces.left,
        top: turn(faces.top), bottom: turn(faces.bottom),
    })
    const part = ({ inner, outer }: typeof uv.head) => ({ inner: box(inner), outer: box(outer) })
    return {
        head: part(uv.head), body: part(uv.body),
        rightArm: part(uv.leftArm), leftArm: part(uv.rightArm),
        rightLeg: part(uv.leftLeg), leftLeg: part(uv.rightLeg),
    }
}

export function renderSkinFrontBack(
    canvas: HTMLCanvasElement,
    source: SkinImageSource,
    options: Skin2DRenderOptions,
) {
    const { texture, context: textureContext, textureScale } = createTextureCanvas(source)
    const slim = detectSlim(textureContext, textureScale)
    const uv = getSkinUV(slim)
    const view = document.createElement('canvas')
    // The widest angled model spans 18.75 units including the raised sleeves.
    const halfWidth = Math.ceil(20 * options.scale)
    canvas.width = canvas.height = 2 * halfWidth
    const context = getPixelatedContext(canvas)
    for (const [index, faces] of [uv, backViewUV(uv)].entries()) {
        renderStandardIsometric(view, texture, textureContext, textureScale, slim, faces, options)
        const x = index * halfWidth + Math.floor((halfWidth - view.width) / 2)
        const y = Math.floor((canvas.height - view.height) / 2)
        context.drawImage(view, x, y, view.width, view.height)
    }
}

export function renderSkinAvatarFast(
    canvas: HTMLCanvasElement,
    source: SkinImageSource,
    options: Skin2DRenderOptions,
) {
    const { texture, textureScale } = createTextureCanvas(source)
    const uv = getSkinUV(false).head
    const inflated = options.showOverlay && options.overlayInflated
    const padding = inflated ? options.scale * 0.5 : 0

    canvas.width = 8 * options.scale + 2 * padding
    canvas.height = 8 * options.scale + 2 * padding
    const context = getPixelatedContext(canvas)
    context.clearRect(0, 0, canvas.width, canvas.height)
    drawFace(
        context,
        texture,
        textureScale,
        uv.inner.front,
        padding,
        padding,
        8 * options.scale,
        8 * options.scale,
    )

    if (options.showOverlay) {
        const offset = inflated ? options.scale * 0.5 : 0
        const size = (8 + (inflated ? 1 : 0)) * options.scale
        drawFace(
            context,
            texture,
            textureScale,
            uv.outer.front,
            padding - offset,
            padding - offset,
            size,
            size,
        )
    }
}

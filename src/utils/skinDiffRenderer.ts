import type { BodyFilter, LayerFilter, SkinChange, SkinSnapshot } from './skinDiff'
import { getSkinPartSpecs, type SkinFaceName, type SkinPartId } from './skinSymmetry'

export type Angle = { yaw: number, pitch: number }

export const CHANGE_COLORS = { added: '#50eea4', modified: '#ffca53', removed: '#ff748e' }
export const FACE_ANGLES: Record<SkinFaceName, Angle> = {
    front: { yaw: 0, pitch: 0 },
    back: { yaw: 180, pitch: 0 },
    left: { yaw: 90, pitch: 0 },
    right: { yaw: -90, pitch: 0 },
    top: { yaw: 0, pitch: 90 },
    bottom: { yaw: 0, pitch: -90 },
}

// Keep the checker on the inner surface. Overlay mode hides the base colors
// without filling holes in the raised texture or changing its geometry.
export function makeSkinAtlas(skin: SkinSnapshot, layer: LayerFilter, highlights?: SkinChange[]) {
    const pixels = skin.pixels.slice()
    let marks: (SkinPartId | 'overlay' | undefined)[] | undefined
    const parts = getSkinPartSpecs(skin.slim)
    for (const { faces } of parts) {
        for (const { u, v, w, h } of faces) {
            for (let y = v; y < v + h; y++) {
                for (let x = u; x < u + w; x++) {
                    const i = (y * 64 + x) * 4
                    const alpha = layer === 'overlay' ? 0 : pixels[i + 3] / 255
                    const empty = (x + y) % 2 ? 49 : 57
                    for (let c = 0; c < 3; c++) pixels[i + c] = pixels[i + c] * alpha + empty * (1 - alpha)
                    pixels[i + 3] = 255
                }
            }
        }
    }
    if (highlights) {
        if (layer === 'all') marks = new Array(64 * 64)
        for (let i = 0; i < pixels.length; i += 4) {
            const gray = (pixels[i] * .21 + pixels[i + 1] * .72 + pixels[i + 2] * .07) * .42 + 31
            pixels[i] = gray
            pixels[i + 1] = gray + 4
            pixels[i + 2] = gray + 8
        }
        for (const change of highlights) {
            if (layer !== 'all' && layer !== change.layer) continue
            const color = parseInt(CHANGE_COLORS[change.kind].slice(1), 16)
            const i = change.index * 4
            pixels[i] = color >> 16
            pixels[i + 1] = color >> 8 & 255
            pixels[i + 2] = color & 255
            pixels[i + 3] = 255 // Removed texels still occupy their original layer in the diff.
            if (marks) marks[change.index] = change.layer === 'base' ? change.part : 'overlay'
        }
    }
    return { pixels, marks, parts, layer, slim: skin.slim }
}

type Atlas = ReturnType<typeof makeSkinAtlas>
type Point = [number, number, number]
type Face = [Point, Point, Point]
type Transform = [number, number, number, number, number, number]
type Frame = {
    image: ImageData, colors: Uint32Array, depths: Float32Array, texels: Int16Array
    shaded: Uint8ClampedArray, shadedColors: Uint32Array
}
const frames = new WeakMap<HTMLCanvasElement, Frame>()

// Reuse the same buffers while rotating. Picking reads exactly the UV that won
// the depth test, even on an overhanging pixel outside the inner silhouette.
function beginFrame(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
    const { width, height } = canvas
    let frame = frames.get(canvas)
    if (!frame || frame.image.width !== width || frame.image.height !== height) {
        const image = ctx.createImageData(width, height)
        const shaded = new Uint8ClampedArray(64 * 64 * 4)
        frame = {
            image, colors: new Uint32Array(image.data.buffer),
            shaded, shadedColors: new Uint32Array(shaded.buffer),
            depths: new Float32Array(width * height),
            texels: new Int16Array(width * height),
        }
        frames.set(canvas, frame)
    } else {
        frame.image.data.fill(0)
    }
    frame.depths.fill(-Infinity)
    frame.texels.fill(-1)
    return frame
}

export function pickSkinTexel(canvas: HTMLCanvasElement, x: number, y: number) {
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return
    const index = frames.get(canvas)?.texels[Math.floor(y) * canvas.width + Math.floor(x)]
    return index !== undefined && index >= 0 ? index : undefined
}

// Top left, top right and bottom left in texture order. As in the editor,
// the bottom UV runs from the back of the cuboid towards its front.
function faceCorners([w, h, d]: Point): Record<SkinFaceName, Face> {
    return {
        front: [[0, 0, d], [w, 0, d], [0, h, d]],
        back: [[w, 0, 0], [0, 0, 0], [w, h, 0]],
        left: [[w, 0, d], [w, 0, 0], [w, h, d]],
        right: [[0, 0, 0], [0, 0, d], [0, h, 0]],
        top: [[0, 0, 0], [w, 0, 0], [0, 0, d]],
        bottom: [[0, h, 0], [w, h, 0], [0, h, d]],
    }
}

function paintFace(
    { image, colors, depths, texels, shaded, shadedColors }: Frame, { pixels, marks, layer }: Atlas, shell: SkinPartId | undefined,
    origin: number, w: number, h: number, [a, b, c, d, x, y]: Transform, z: number, dzU: number, dzV: number,
    shade: number,
) {
    // Shade each source texel just once, even when enlarged to thousands of screen pixels.
    let visible = false
    for (let row = 0; row < h; row++) {
        const start = (origin + row * 64) * 4
        for (let i = start; i < start + w * 4; i += 4) {
            shaded[i] = pixels[i] * shade
            shaded[i + 1] = pixels[i + 1] * shade
            shaded[i + 2] = pixels[i + 2] * shade
            shaded[i + 3] = pixels[i + 3]
            if (pixels[i + 3]) visible = true
        }
    }
    if (!visible) return
    const pickable = layer !== 'overlay' || shell !== undefined
    const { width, height, data } = image
    const left = Math.max(0, Math.floor(x + Math.min(0, a * w) + Math.min(0, c * h)))
    const right = Math.min(width, Math.ceil(x + Math.max(0, a * w) + Math.max(0, c * h)))
    const top = Math.max(0, Math.floor(y + Math.min(0, b * w) + Math.min(0, d * h)))
    const bottom = Math.min(height, Math.ceil(y + Math.max(0, b * w) + Math.max(0, d * h)))
    const det = a * d - b * c
    const du = d / det, dv = -b / det
    // Bias pixel centers slightly off shared edges as in the isometric renderer.
    const rx = left + .50001 - x
    for (let py = top; py < bottom; py++) {
        const ry = py + .5000137 - y
        let u = rx * du - ry * c / det, v = rx * dv + ry * a / det
        let p = py * width + left
        for (let px = left; px < right; px++, p++, u += du, v += dv) {
            if (u < 0 || u >= w || v < 0 || v >= h) continue
            const depth = z + u * dzU + v * dzV
            if (depth < depths[p] - 1e-5) continue
            const uv = origin + (u | 0) + 64 * (v | 0)
            const from = uv * 4
            const alpha = pixels[from + 3]
            if (!alpha) continue
            // Show an inner edit through unchanged clothing on the same part.
            if (marks && shell && texels[p] >= 0 && !marks[uv] && marks[texels[p]] === shell) continue
            if (alpha === 255) {
                colors[p] = shadedColors[uv]
            } else {
                const to = p * 4
                const behind = data[to + 3] * (1 - alpha / 255)
                const combined = alpha + behind
                for (let k = 0; k < 3; k++) {
                    data[to + k] = (pixels[from + k] * shade * alpha + data[to + k] * behind) / combined
                }
                data[to + 3] = combined
            }
            depths[p] = depth
            texels[p] = pickable ? uv : -1
        }
    }
}

/** Orthographic, nearest-neighbour rendering without allocating three more WebGL contexts. */
export function drawSkinView(
    canvas: HTMLCanvasElement, atlas: Atlas, part: BodyFilter, angle: Angle, marker?: SkinChange,
) {
    const ctx = canvas.getContext('2d')!
    const frame = beginFrame(canvas, ctx)
    const yaw = angle.yaw * Math.PI / 180
    const pitch = angle.pitch * Math.PI / 180
    const sx = Math.sin(yaw), cx = Math.cos(yaw), sy = Math.sin(pitch), cy = Math.cos(pitch)
    const facing = { front: cx * cy, back: -cx * cy, left: sx * cy, right: -sx * cy, top: sy, bottom: -sy }
    const shoulder = atlas.slim ? 5.5 : 6
    const centers: Record<SkinPartId, [number, number]> = {
        head: [0, -12], body: [0, -2], rightArm: [-shoulder, -2], leftArm: [shoulder, -2],
        rightLeg: [-2, 10], leftLeg: [2, 10],
    }
    const parts = atlas.parts.filter(p => part === 'all' || p.id === part)
    parts.sort((a, b) => (centers[b.id][1] - centers[a.id][1]) * Math.sign(sy)
        || (centers[a.id][0] - centers[b.id][0]) * sx)
    const { width, height } = canvas
    const [w, h, d] = parts[0].size
    // Allow room for the hat corners when tilting the full model.
    const fullHeight = Math.min(36, 36 * cy + 18 * Math.abs(sy))
    const scale = part === 'all' ? Math.min(width / (atlas.slim ? 17 : 19), height / fullHeight)
        : .83 * Math.min(width / (w * Math.abs(cx) + d * Math.abs(sx)),
            height / (h * cy + (w * Math.abs(sx) + d * Math.abs(cx)) * Math.abs(sy)))
    let outline: { transform: Transform, col: number, row: number } | undefined
    // Render opaque supports first, then the far and near sides of the double-sided
    // shell. Depth testing resolves intersections at the neck, shoulders and hips.
    const passes = atlas.layer === 'base' ? ['support'] : ['support', 'inside', 'outside']
    for (const pass of passes) {
        // When inspecting a face, a rear texel must not appear in a cleared cell.
        if (marker && pass === 'inside') continue
        const raised = pass !== 'support'
        for (const { id, size, faces, decorOffset: [dx, dy] } of parts) {
            const [centerX, centerY] = part === 'all' ? centers[id] : [0, 0]
            const extra = raised ? (id === 'head' ? 1 : .5) : 0
            const box: Point = [size[0] + extra, size[1] + extra, size[2] + extra]
            const corners = faceCorners(box)
            const offset = raised ? dx + dy * 64 : 0
            const project = ([x, y, z]: Point): Point => {
                x += centerX - box[0] / 2
                y += centerY - box[1] / 2
                z -= box[2] / 2
                const depth = x * sx + z * cx
                return [width / 2 + (x * cx - z * sx) * scale,
                    height / 2 + (y * cy + depth * sy) * scale, depth * cy - y * sy]
            }
            for (const { name, u, v, w, h } of faces) {
                const normal = pass === 'inside' ? -facing[name] : facing[name]
                if (normal < .0001) continue
                const [[x, y, z], [x1, y1, z1], [x2, y2, z2]] = corners[name].map(project)
                const transform: Transform = [(x1 - x) / w, (y1 - y) / w, (x2 - x) / h, (y2 - y) / h, x, y]
                paintFace(frame, atlas, raised ? id : undefined, u + v * 64 + offset, w, h, transform,
                    z, (z1 - z) / w, (z2 - z) / h, 1 - (1 - normal) * .33)
                if (marker?.part === id && marker.face === name && marker.layer === (raised ? 'overlay' : 'base')) {
                    outline = { transform, col: marker.surface % 64 - u, row: Math.floor(marker.surface / 64) - v }
                }
            }
        }
    }
    ctx.putImageData(frame.image, 0, 0)
    if (outline) {
        const { transform, col, row } = outline
        ctx.setTransform(...transform)
        ctx.strokeStyle = '#111'
        ctx.lineWidth = .17
        ctx.strokeRect(col, row, 1, 1)
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = .085
        ctx.strokeRect(col, row, 1, 1)
        ctx.resetTransform()
    }
}

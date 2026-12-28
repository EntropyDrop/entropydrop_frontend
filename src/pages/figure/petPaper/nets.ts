import {
    A4_HEIGHT_MM, A4_WIDTH_MM, CUT_SAFE_BOTTOM_MM, CUT_SAFE_TOP_MM, PAGE_MARGIN_X_MM,
    type Point2D, type RectMm,
} from '../origami/origamiLayout'
import type { PaperPart, Point3 } from './types'

type Tab = [Point2D, Point2D, Point2D, Point2D]
type Line = [Point2D, Point2D]

/** Local millimetres, Y down. The print and folding preview share these hinges. */
export function boxNet([w, h, d]: Point3) {
    // Leave room for opposing tabs behind even the smallest sides of the box.
    const sideTab = Math.min(4.5, d * 0.38, h * 0.38)
    const endTab = Math.min(4.5, w * 0.5, h * 0.38)
    const x1 = d, x2 = d + w, x3 = x2 + d, x4 = x3 + w
    const y0 = endTab, y1 = y0 + d, y2 = y1 + h, y3 = y2 + d
    // -X, +Z, +X, -Z in a strip. The caps hinge from +Z so all six use
    // BoxGeometry's native UVs, even if we rotate the whole net to fit the sheet.
    const faces: RectMm[] = [
        { x: x2, y: y1, width: d, height: h },
        { x: 0, y: y1, width: d, height: h },
        { x: x1, y: y0, width: w, height: d },
        { x: x1, y: y2, width: w, height: d },
        { x: x1, y: y1, width: w, height: h },
        { x: x3, y: y1, width: w, height: h },
    ]
    const folds: Line[] = [
        [[x1, y1], [x1, y2]], [[x2, y1], [x2, y2]], [[x3, y1], [x3, y2]],
        [[x1, y1], [x2, y1]], [[x1, y2], [x2, y2]],
    ]
    const cut: Point2D[] = [[0, y1], [x1, y1]]
    const tabs: Tab[] = []
    // Walk clockwise. First and last vertex of a flap are its fold line.
    function flap(to: Point2D, depth = sideTab) {
        const from = cut[cut.length - 1]
        const dx = to[0] - from[0], dy = to[1] - from[1]
        const length = Math.hypot(dx, dy)
        const u = dx / length, v = dy / length
        const bevel = Math.min(depth, length * 0.38)
        const a: Point2D = [from[0] + v * depth + u * bevel, from[1] - u * depth + v * bevel]
        const b: Point2D = [to[0] + v * depth - u * bevel, to[1] - u * depth - v * bevel]
        cut.push(a, b, to)
        tabs.push([from, a, b, to])
        folds.push([from, to])
    }
    flap([x1, y0])
    flap([x2, y0], endTab)
    flap([x2, y1])
    cut.push([x4, y1])
    flap([x4, y2])
    cut.push([x2, y2])
    flap([x2, y3])
    flap([x1, y3], endTab)
    flap([x1, y2])
    cut.push([0, y2])
    return { width: x4 + sideTab, height: y3 + endTab, faces, tabs, folds, cut }
}

type Piece = RectMm & { part: PaperPart, net: ReturnType<typeof boxNet>, rotated: boolean }
export type PaperSheet = { pieces: Piece[], partIds: number[] }
export type SheetLabels = {
    title: string
    cut: string
    fold: string
    glue: string
    scale: string
    tip: string
    credit: string
}

const GAP = 3
const SAFE_WIDTH = A4_WIDTH_MM - 2 * PAGE_MARGIN_X_MM
const SAFE_HEIGHT = CUT_SAFE_BOTTOM_MM - CUT_SAFE_TOP_MM
const right = (r: RectMm) => r.x + r.width
const bottom = (r: RectMm) => r.y + r.height

// Split every free rectangle intersecting the new placement. Keep maximal
// regions so a long tail can still fit alongside several rows of smaller parts.
function occupy(free: RectMm[], used: RectMm) {
    const remaining: RectMm[] = []
    for (const r of free) {
        if (r.x >= right(used) || r.y >= bottom(used) || used.x >= right(r) || used.y >= bottom(r)) {
            remaining.push(r)
            continue
        }
        if (used.x > r.x) remaining.push({ ...r, width: used.x - r.x })
        if (used.y > r.y) remaining.push({ ...r, height: used.y - r.y })
        if (right(r) > right(used)) remaining.push({ ...r, x: right(used), width: right(r) - right(used) })
        if (bottom(r) > bottom(used)) remaining.push({ ...r, y: bottom(used), height: bottom(r) - bottom(used) })
    }
    return remaining.filter((r, i) => !remaining.some((s, j) =>
        s.x <= r.x && s.y <= r.y && right(s) >= right(r) && bottom(s) >= bottom(r)
        && (j < i || s.width > r.width || s.height > r.height)))
}

function fit(net: Piece['net'], free: RectMm[]) {
    let best: (RectMm & { rotated: boolean }) | undefined
    let score = Infinity
    for (const { x, y, width: w, height: h } of free) {
        for (const rotated of [false, true]) {
            const width = rotated ? net.height : net.width
            const height = rotated ? net.width : net.height
            const dx = w - width - GAP, dy = h - height - GAP
            if (dx < -1e-6 || dy < -1e-6) continue
            const waste = Math.min(dx, dy) * 1000 + Math.max(dx, dy)
            if (waste < score) {
                best = { x, y, width, height, rotated }
                score = waste
            }
        }
    }
    return best
}

/** Pack at actual size. Only rotate complete pieces, never scale individual parts. */
export function layoutSheets(parts: PaperPart[]): PaperSheet[] {
    const pending = parts.map(part => ({ part, net: boxNet(part.size) }))
        .sort((a, b) => b.net.width * b.net.height - a.net.width * a.net.height)
    const sheets: PaperSheet[] = []
    while (pending.length) {
        const pieces: Piece[] = []
        let free: RectMm[] = [{ x: 0, y: 0, width: SAFE_WIDTH + GAP, height: SAFE_HEIGHT + GAP }]
        for (let i = 0; i < pending.length;) {
            const { part, net } = pending[i]
            const rect = fit(net, free)
            if (!rect) {
                if (!pieces.length) throw new RangeError(`Part ${part.id} exceeds printable A4 area`)
                i++
                continue
            }
            pieces.push({ part, net, ...rect })
            free = occupy(free, { ...rect, width: rect.width + GAP, height: rect.height + GAP })
            pending.splice(i, 1)
        }
        const dx = PAGE_MARGIN_X_MM + (SAFE_WIDTH - Math.max(...pieces.map(right))) / 2
        const dy = CUT_SAFE_TOP_MM + (SAFE_HEIGHT - Math.max(...pieces.map(bottom))) / 2
        for (const piece of pieces) {
            piece.x += dx
            piece.y += dy
        }
        sheets.push({ pieces, partIds: pieces.map(p => p.part.id).sort((a, b) => a - b) })
    }
    return sheets
}

type Context = CanvasRenderingContext2D
const INK = '#1e293b'
const DASH = [1.3, 0.85]
const FONT = '"Fusion-Pixel-Zh-Hans", monospace'

function polygon(ctx: Context, points: Point2D[]) {
    ctx.moveTo(...points[0])
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i])
    ctx.closePath()
}

function shadeGlue(ctx: Context, tabs: Tab[], width: number, height: number) {
    ctx.save()
    ctx.setLineDash([])
    ctx.beginPath()
    for (const tab of tabs) polygon(ctx, tab)
    ctx.fillStyle = '#edf1f5'
    ctx.fill()
    ctx.clip()
    ctx.strokeStyle = '#b0bbc8'
    ctx.lineWidth = 0.15
    ctx.beginPath()
    for (let x = 0; x < width + height; x += 1.3) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x - height, height)
    }
    ctx.stroke()
    ctx.restore()
}

function drawPiece(ctx: Context, tile: Context, { x, y, rotated, part, net }: Piece) {
    ctx.save()
    ctx.translate(x + (rotated ? net.height : 0), y)
    if (rotated) ctx.rotate(Math.PI / 2)
    shadeGlue(ctx, net.tabs, net.width, net.height)
    // Scale a raster of the native texels to avoid hairline gaps between pixels.
    net.faces.forEach((rect, i) => {
        const { width, height, pixels } = part.faces[i]
        tile.canvas.width = width
        tile.canvas.height = height
        pixels.forEach((color, index) => {
            tile.fillStyle = color
            tile.fillRect(index % width, Math.floor(index / width), 1, 1)
        })
        ctx.drawImage(tile.canvas, rect.x, rect.y, rect.width, rect.height)
    })

    ctx.beginPath()
    for (const [from, to] of net.folds) {
        ctx.moveTo(...from)
        ctx.lineTo(...to)
    }
    // White keyline keeps dashes visible on black fur.
    ctx.setLineDash(DASH)
    ctx.lineWidth = 0.4
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'
    ctx.stroke()
    ctx.lineWidth = 0.2
    ctx.strokeStyle = INK
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    polygon(ctx, net.cut)
    ctx.lineWidth = 0.25
    ctx.stroke()

    // Repeat the number on the hidden seam so the cut-out can still be identified.
    const code = String(part.id).padStart(2, '0')
    const back = net.faces[5]
    const tab = net.width - right(back)
    ctx.fillStyle = INK
    ctx.save()
    ctx.font = `bold 3.4px ${FONT}`
    if (rotated) {
        ctx.translate(net.width - 2, back.y - 0.75)
        ctx.rotate(-Math.PI / 2)
        ctx.fillText(code, 0, 0, back.y - 0.75)
    } else {
        ctx.textAlign = 'right'
        ctx.fillText(code, net.width, back.y - 2.6, back.width + net.faces[0].width - 1)
    }
    ctx.restore()
    ctx.translate(net.width - tab / 2, back.y + back.height / 2)
    ctx.rotate(rotated ? -Math.PI / 2 : Math.PI / 2)
    ctx.textAlign = 'center'
    ctx.font = `bold ${Math.min(2.6, tab * 0.74)}px monospace`
    ctx.fillText(code, 0, 0, back.height * 0.55)
    ctx.restore()
}

function drawLegend(ctx: Context, labels: SheetLabels) {
    ctx.fillStyle = INK
    ctx.font = `bold 4px ${FONT}`
    ctx.fillText(labels.title, 10, 12, 139)
    ctx.textAlign = 'right'
    ctx.font = `3px ${FONT}`
    ctx.fillText(labels.scale, 186, 12, 34)
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.25
    ctx.beginPath()
    ctx.moveTo(189.5, 12)
    ctx.lineTo(199.5, 12)
    for (const x of [189.5, 199.5]) {
        ctx.moveTo(x, 10.5)
        ctx.lineTo(x, 13.5)
    }
    ctx.stroke()
    ctx.strokeStyle = '#a8b3c1'
    ctx.lineWidth = 0.18
    for (const y of [18, 279]) {
        ctx.beginPath()
        ctx.moveTo(10, y)
        ctx.lineTo(200, y)
        ctx.stroke()
    }
    ctx.fillText(labels.credit, 200, 283, 76)
    ctx.textAlign = 'left'
    ctx.fillText(labels.tip, 10, 287.5, 190)
    ctx.translate(10, 281.5)
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.25
    for (const [i, label] of [labels.cut, labels.fold, labels.glue].entries()) {
        if (i === 2) {
            shadeGlue(ctx, [[[0, 3], [1.5, 0], [7.5, 0], [9, 3]]], 9, 3)
        } else {
            ctx.setLineDash(i ? DASH : [])
            ctx.beginPath()
            ctx.moveTo(0, 1.5)
            ctx.lineTo(9, 1.5)
            ctx.stroke()
        }
        ctx.fillText(label, 11, 1.5, 24)
        ctx.translate(38, 0)
    }
}

/** Render the same physical coordinates for the preview and high-resolution print. */
export function renderSheet(sheet: PaperSheet, labels: SheetLabels, pixelsPerMm: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(A4_WIDTH_MM * pixelsPerMm)
    canvas.height = Math.round(A4_HEIGHT_MM * pixelsPerMm)
    const ctx = canvas.getContext('2d')!
    const tile = document.createElement('canvas').getContext('2d')!
    ctx.scale(canvas.width / A4_WIDTH_MM, canvas.height / A4_HEIGHT_MM)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, A4_WIDTH_MM, A4_HEIGHT_MM)
    ctx.textBaseline = 'middle'
    ctx.imageSmoothingEnabled = false
    for (const piece of sheet.pieces) drawPiece(ctx, tile, piece)
    drawLegend(ctx, labels)
    return canvas
}

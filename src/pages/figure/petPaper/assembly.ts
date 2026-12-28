import { Vector3 } from 'three'
import { clearance, solid, sweep, type Solid } from './contact'
import { mergeDetails } from './detailPaint'
import type { PaperPart } from './types'

const edge = 5 // mm
const faceArea = 36 // mm², excludes glue flaps
const tolerance = 1e-6
type Piece = Solid & { source: PaperPart }

function printable(part: PaperPart) {
    const [short, middle] = [...part.size].sort((a, b) => a - b)
    return short >= edge && short * middle >= faceArea
}

// Fit the skeleton before optional overlapping fur. Trim at the attachment
// end, with tighter limits for pieces that carry the silhouette or face.
const trimRules = [
    { match: /^(Rear torso|Torso)$/, keep: 1 },
    { match: /^(Shoulders|Fluffy mane)$/, keep: .7 },
    { match: /^Head$/, keep: 1 },
    { match: /^(Back leg|Front leg|Forearm|Shin) /, keep: .42 },
    { match: /^(Upper muzzle|Muzzle)$|ear (R|L)$|^(Ear base|Ear flap|Ear fold|Tufted base|Big ear base) /, keep: .65 },
    { match: /tail|plume|curl arc/i, keep: .5 },
]

function priority(name: string) {
    const rank = trimRules.findIndex(rule => rule.match.test(name))
    return rank < 0 ? trimRules.length : rank
}

function volume(part: PaperPart) {
    return part.size[0] * part.size[1] * part.size[2]
}

// When two boxes overlap, translating along one of the moving box's
// local axes and cutting that same distance off its trailing end have
// the same separating plane. Use the full swept cross-section: a ray
// through the centre misses oblique corners and edge-to-edge contacts.
function trim(piece: Piece, fixed: Solid, keep: number) {
    let best = Infinity, axis = 0, offset = 0
    piece.axes.forEach((dir, i) => {
        const interval = sweep(piece, fixed, dir)
        if (!interval) return
        const move = interval.exit < -interval.enter ? interval.exit : interval.enter
        const fraction = Math.abs(move) / piece.half[i]
        if (fraction < best) {
            best = fraction
            axis = i
            offset = move
        }
    })
    const otherEdge = 2 * Math.min(piece.half[(axis + 1) % 3], piece.half[(axis + 2) % 3])
    const limit = Math.max(edge, faceArea / otherEdge, keep * piece.source.size[axis])
    const cut = Math.min(Math.abs(offset), Math.max(0, 2 * piece.half[axis] - limit))
    piece.half[axis] -= cut / 2
    piece.center.addScaledVector(piece.axes[axis], Math.sign(offset) * cut / 2)
}

// A protected part may be too small to trim further. Find the shortest
// clear translation along a face normal, considering the union of all
// occupied intervals so freeing one joint cannot push it into another.
function slide(piece: Piece, placed: Piece[], blockers: Piece[]) {
    const shift = new Vector3()
    let shortest = Infinity
    for (const direction of [piece, ...blockers].flatMap(p => p.axes)) {
        const intervals = placed.flatMap(other => sweep(piece, other, direction) ?? []).sort((a, b) => a.enter - b.enter)
        let start = Infinity, end = -Infinity
        for (const { enter, exit } of intervals) {
            if (enter >= end - tolerance) {
                if (start < 0 && end > 0) break
                start = enter
            }
            end = Math.max(end, exit)
        }
        if (start >= 0 || end <= 0) continue
        const step = end < -start ? end : start
        if (Math.abs(step) < shortest) {
            shortest = Math.abs(step)
            shift.copy(direction).multiplyScalar(step)
        }
    }
    piece.center.add(shift)
    return shortest
}

function fit(piece: Piece, placed: Piece[]) {
    const rule = trimRules[priority(piece.source.name)]
    const keep = rule?.keep ?? .3
    if (keep < 1) {
        for (const other of placed) {
            if (clearance(piece, other) < -tolerance) trim(piece, other, keep)
        }
    }
    const blockers = placed.filter(other => clearance(piece, other) < -tolerance)
    if (!blockers.length) return true
    const distance = slide(piece, placed, blockers)
    // Do not turn a buried trim piece into a new protrusion.
    return Number.isFinite(distance) && (rule !== undefined || distance < 1)
}

function closest(box: Solid, point: Vector3, target: Vector3) {
    const offset = new Vector3().subVectors(point, box.center)
    target.copy(box.center)
    box.axes.forEach((axis, i) => {
        const h = box.half[i]
        target.addScaledVector(axis, Math.max(-h, Math.min(h, offset.dot(axis))))
    })
}

// Dropping a tiny hinge sometimes leaves a paw or a tail segment loose.
// Move the whole disconnected group up to its FIRST contact. Growing the
// box independently in X/Y/Z would recreate overlaps around the joint.
function connect(pieces: Piece[]) {
    const groups = pieces.map(piece => [piece])
    for (let i = groups.length - 1; i > 0; i--) {
        for (let j = 0; j < i; j++) {
            if (groups[i].some(a => groups[j].some(b => clearance(a, b) <= tolerance))) {
                groups[j].push(...groups.splice(i, 1)[0])
                break
            }
        }
    }
    while (groups.length > 1) {
        // Alternating projections give a direction towards a nearby surface.
        const delta = new Vector3(Infinity, 0, 0)
        const p = new Vector3(), q = new Vector3()
        let index = 1
        for (let i = 1; i < groups.length; i++) for (const a of groups[i]) for (const b of groups[0]) {
            if (clearance(a, b) >= delta.length()) continue
            p.copy(a.center)
            for (let round = 0; round < 8; round++) {
                closest(b, p, q)
                closest(a, q, p)
            }
            if (p.distanceToSquared(q) < delta.lengthSq()) {
                delta.subVectors(q, p)
                index = i
            }
        }
        const moving = groups.splice(index, 1)[0]
        let first = 1, target = groups[0]
        for (const a of moving) for (const group of groups) for (const b of group) {
            const interval = sweep(a, b, delta)
            if (interval && interval.enter >= 0 && interval.enter < first) {
                first = interval.enter
                target = group
            }
        }
        for (const part of moving) part.center.addScaledVector(delta, first)
        target.push(...moving)
    }
}

export function assemble(originals: PaperPart[], faceParts: Set<PaperPart>) {
    const ordered = originals.filter(printable).sort((a, b) => priority(a.name) - priority(b.name) || volume(b) - volume(a))
    if (!ordered.length || priority(ordered[0].name) !== 0) throw new Error('Missing torso')
    const headShift = new Vector3()
    const pieces: Piece[] = []
    for (const source of ordered) {
        const piece = { source, ...solid(source) }
        if (faceParts.has(source)) piece.center.add(headShift)
        if (!fit(piece, pieces)) continue
        if (source.name === 'Head') headShift.subVectors(piece.center, new Vector3(...source.center))
        pieces.push(piece)
    }
    connect(pieces)
    const parts = pieces.map<PaperPart>(({ source, half, center }, index) => ({
        ...source, id: index + 1, size: [half[0] * 2, half[1] * 2, half[2] * 2], center: center.toArray(),
    }))
    // Include details too thin to enter the fit pass. Their projection must
    // follow the head even when connecting it has moved the whole group.
    const head = pieces.find(piece => piece.source.name === 'Head')
    if (head) headShift.subVectors(head.center, new Vector3(...head.source.center))
    mergeDetails(originals.map(source => faceParts.has(source)
        ? { ...source, center: new Vector3(...source.center).add(headShift).toArray() }
        : source), parts)
    return { parts }
}

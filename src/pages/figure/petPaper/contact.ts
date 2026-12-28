import { Quaternion, Vector3 } from 'three'
import type { PaperPart } from './types'

export type Solid = { center: Vector3; axes: Vector3[]; half: number[] }

export function solid(part: PaperPart): Solid {
    const rotation = new Quaternion(...part.rotation)
    return {
        center: new Vector3(...part.center),
        axes: [0, 1, 2].map(i => new Vector3().setComponent(i, 1).applyQuaternion(rotation)),
        half: part.size.map(length => length / 2),
    }
}

export function radius(box: Solid, axis: Vector3) {
    return Math.abs(box.axes[0].dot(axis)) * box.half[0]
        + Math.abs(box.axes[1].dot(axis)) * box.half[1]
        + Math.abs(box.axes[2].dot(axis)) * box.half[2]
}

// Both boxes' face normals and all edge/edge combinations. Near-parallel
// edges must use the same millimetre tolerance as perpendicular ones.
function testAxes(a: Solid, b: Solid, test: (axis: Vector3) => boolean) {
    if (!a.axes.every(test) || !b.axes.every(test)) return false
    const cross = new Vector3()
    for (const u of a.axes) for (const v of b.axes) {
        cross.crossVectors(u, v)
        if (cross.lengthSq() > 1e-20 && !test(cross.normalize())) return false
    }
    return true
}

// Negative means penetration, positive gives a lower bound on the gap.
export function clearance(a: Solid, b: Solid) {
    const offset = new Vector3().subVectors(a.center, b.center)
    let gap = -Infinity
    testAxes(a, b, axis => {
        gap = Math.max(gap, Math.abs(offset.dot(axis)) - radius(a, axis) - radius(b, axis))
        return true
    })
    return gap
}

/** Open interval of t where (a + t * delta) penetrates b. Merely touching
 * along a face or edge is allowed. The interval is deliberately unbounded. */
export function sweep(a: Solid, b: Solid, delta: Vector3) {
    const offset = new Vector3().subVectors(a.center, b.center)
    let enter = -Infinity, exit = Infinity
    const hit = testAxes(a, b, axis => {
        const speed = delta.dot(axis)
        const distance = offset.dot(axis)
        const reach = radius(a, axis) + radius(b, axis)
        if (Math.abs(speed) < 1e-10) return Math.abs(distance) < reach - 1e-8
        const t0 = (-reach - distance) / speed
        const t1 = (reach - distance) / speed
        enter = Math.max(enter, Math.min(t0, t1))
        exit = Math.min(exit, Math.max(t0, t1))
        return enter < exit
    })
    return hit ? { enter, exit } : null
}

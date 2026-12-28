import { Quaternion, Vector3 } from 'three'
import { radius, solid, sweep, type Solid } from './contact'
import type { PaperPart } from './types'

const depth = new Vector3(0, 0, 1)
const gap = 0.25 // mm

type Route = {
    box: Solid
    start: Solid
    slide: Vector3
    halfDepth: number
    behind: Map<Route, number>
}

// In camera-local coordinates, each box travels parallel to the screen at
// a chosen depth, then goes straight to its exploded position. If the final
// projections overlap, preserve their front/back order on this last move.
function assignDepths(routes: Route[]) {
    for (let i = 0; i < routes.length; i++) {
        const a = routes[i]
        for (let j = 0; j < i; j++) {
            const b = routes[j]
            const hit = sweep(a.box, b.box, depth)
            if (!hit) continue
            const dz = a.box.center.z - b.box.center.z
            if (hit.exit <= 0) a.behind.set(b, dz + hit.exit + gap)
            else if (hit.enter >= 0) b.behind.set(a, -dz - hit.enter + gap)
        }
    }
    const pending = new Set([...routes].sort((a, b) => a.box.center.z - b.box.center.z))
    const placed: Route[] = []
    const delta = new Vector3()
    while (pending.size) {
        const next = Array.from(pending).find(r => [...r.behind.keys()].every(other => !pending.has(other)))
        if (!next) return false // cyclic occlusion
        const floor = Math.max(...Array.from(next.behind, ([other, dz]) => other.start.center.z + dz))
        const preferred = Math.max(floor, next.box.center.z)
        const candidates = [preferred]
        for (const other of placed) {
            const pad = other.halfDepth + next.halfDepth + gap
            candidates.push(other.start.center.z + pad, other.start.center.z - pad)
        }
        // Try nearby depths first. The outermost candidate is clear by
        // construction, even when every path crosses at the same point.
        candidates.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))
        for (const z of candidates) {
            if (z < floor) continue
            next.start.center.z = z
            const blocked = placed.some(other => {
                if (Math.abs(z - other.start.center.z) >= next.halfDepth + other.halfDepth) return false
                const hit = sweep(next.start, other.start, delta.subVectors(next.slide, other.slide))
                return hit && hit.enter < 1 && hit.exit > 0
            })
            if (!blocked) break
        }
        pending.delete(next)
        placed.push(next)
    }
    return true
}

type Piece = { net: { part: PaperPart }; center: Vector3; rotation: Quaternion }

export function planRoutes(items: Piece[], flat: Vector3[], facing: Quaternion) {
    const inverse = facing.clone().invert()
    const boxes = items.map(({ net, center, rotation }) => solid({
        ...net.part, center: center.clone().applyQuaternion(inverse).toArray(),
        rotation: inverse.clone().multiply(rotation).toArray(),
    }))
    // With sufficient spacing even bounding spheres are disjoint and the
    // depth order is acyclic. Usually the normal exploded layout already fits.
    for (let spread = 2.1; ; spread *= 1.2) {
        const routes: Route[] = boxes.map((box, i) => {
            const center = box.center.clone().multiplyScalar(spread)
            return {
                box: { ...box, center }, start: { ...box, center: flat[i].clone() },
                slide: center.clone().sub(flat[i]).setZ(0),
                halfDepth: radius(box, depth), behind: new Map(),
            }
        })
        if (assignDepths(routes)) {
            return { spread, waypoints: routes.map(route => route.start.center.add(route.slide)) }
        }
    }
}

import * as THREE from 'three'
import { smoothWindow } from '../origami/origamiFoldAnimation'
import type { Point2D } from '../origami/origamiLayout'
import { boxNet } from './nets'
import { planRoutes } from './paperRoutes'
import type { PaperFace, PaperPart } from './types'

// One atlas per piece. Both the print and the unflipped DataTexture count rows from the top.
function faceAtlas(faces: PaperFace[], uv: THREE.BufferAttribute) {
    const width = faces.reduce((sum, face) => sum + face.width, 1)
    const height = Math.max(1, ...faces.map(face => face.height))
    const rgba = new Uint8Array(width * height * 4).fill(255)
    let offset = 1 // white pixel for glue tabs
    faces.forEach((face, index) => {
        face.pixels.forEach((pixel, i) => {
            const pos = (Math.floor(i / face.width) * width + offset + i % face.width) * 4
            const rgb = parseInt(pixel.slice(1), 16)
            rgba[pos] = rgb >> 16
            rgba[pos + 1] = rgb >> 8
            rgba[pos + 2] = rgb
        })
        const u = offset / width, v = face.height / height
        offset += face.width
        uv.setXY(index * 4, u, 0)
        uv.setXY(index * 4 + 1, offset / width, 0)
        uv.setXY(index * 4 + 2, offset / width, v)
        uv.setXY(index * 4 + 3, u, v)
    })
    const map = new THREE.DataTexture(rgba, width, height)
    map.colorSpace = THREE.SRGBColorSpace
    map.needsUpdate = true
    return map
}

/** Every panel keeps its printed dimensions throughout the fold. The back hinges off
 *  the moving right panel, and the seven flaps follow their respective parents. */
export function createFold(part: PaperPart) {
    const { width, height, faces, tabs } = boxNet(part.size)
    const [w, h, d] = part.size
    const cx = faces[4].x + w / 2, cy = faces[4].y + h / 2
    const corners: Point2D[][] = faces.map(({ x, y, width, height }) =>
        [[x, y], [x + width, y], [x + width, y + height], [x, y + height]])
    corners.push(...tabs)
    const rest = corners.map(quad => quad.map(([x, y]) => new THREE.Vector3(x - cx, cy - y, d / 2)))
    const transforms = rest.map(() => new THREE.Matrix4())
    const positions = new THREE.BufferAttribute(new Float32Array(rest.length * 12), 3).setUsage(THREE.DynamicDrawUsage)
    const uv = new THREE.BufferAttribute(new Float32Array(rest.length * 8), 2)
    const map = faceAtlas(part.faces, uv)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', positions)
    geometry.setAttribute('uv', uv)
    geometry.setIndex(rest.flatMap((_, i) => [0, 2, 1, 0, 3, 2].map(j => i * 4 + j)))
    const edges = new THREE.BufferGeometry()
    edges.setAttribute('position', positions)
    edges.setIndex(rest.flatMap((_, i) => [0, 1, 1, 2, 2, 3, 3, 0].map(j => i * 4 + j)))

    function hinge(index: number, parent: number, from: number, to: number, start: number, end: number) {
        const pivot = rest[index][from]
        const axis = rest[index][to].clone().sub(pivot).normalize()
        return { index, parent, pivot, axis, start, end }
    }
    const hinges = [
        hinge(0, 4, 0, 3, 0.08, 0.38), hinge(1, 4, 2, 1, 0.08, 0.38),
        hinge(2, 4, 3, 2, 0.17, 0.5), hinge(3, 4, 1, 0, 0.17, 0.5),
        hinge(5, 0, 0, 3, 0.12, 0.43),
        ...[2, 2, 2, 5, 3, 3, 3].map((parent, i) => hinge(i + 6, parent, 0, 3, 0, 0.18)),
    ]
    const temp = new THREE.Vector3()
    const origin = new THREE.Vector3(cx - width / 2, cy - height / 2, -d / 2)
    let last = -1
    function fold(progress: number) {
        const t = Math.min(progress, 0.5)
        if (t === last) return
        last = t
        for (const { index, parent, pivot, axis, start, end } of hinges) {
            // Fold tabs just past 90 degrees to tuck them inside the corresponding wall.
            const turn = -smoothWindow(t, start, end) * (Math.PI / 2 + (index >= 6 ? 0.04 : 0))
            const matrix = transforms[index].makeRotationAxis(axis, turn)
            matrix.setPosition(temp.copy(pivot).applyMatrix4(matrix).negate().add(pivot))
            matrix.premultiply(transforms[parent])
        }
        rest.forEach((panel, i) => panel.forEach((point, j) => {
            temp.copy(point).applyMatrix4(transforms[i])
            positions.setXYZ(i * 4 + j, temp.x, temp.y, temp.z)
        }))
        positions.needsUpdate = true
        geometry.computeVertexNormals()
        // Keep the shrinking net centred inside its own shelf cell as the
        // asymmetric strip of side panels swings around the front panel.
        geometry.computeBoundingBox()
        geometry.boundingBox!.getCenter(origin).negate()
        geometry.computeBoundingSphere()
        edges.boundingSphere = geometry.boundingSphere
        // Closed tabs are hidden inside; omit them from highlighting and picking too.
        geometry.setDrawRange(0, (t === 0.5 ? 6 : rest.length) * 6)
        edges.setDrawRange(0, (t === 0.5 ? 6 : rest.length) * 8)
    }
    return { part, width, height, origin, geometry, map, edges, fold }
}

/** Arrange unrotated nets on shelves sized to the actual viewport. */
export function layoutNets(nets: ReturnType<typeof createFold>[], aspect: number) {
    const gap = 5
    // A closed box can turn freely in a cell at least as wide and high as
    // its diagonal, even for a long thin tail or a very wide shallow box.
    const cells = nets.map((net, index) => {
        const diagonal = Math.hypot(...net.part.size)
        return { index, width: Math.max(net.width, diagonal), height: Math.max(net.height, diagonal) }
    })
    const area = cells.reduce((sum, cell) => sum + (cell.width + gap) * (cell.height + gap), 0)
    const limit = Math.max(...cells.map(cell => cell.width), Math.sqrt(area * aspect))
    const sorted = cells.sort((a, b) => b.height - a.height)
    const rows: { width: number, height: number, items: typeof cells }[] = []
    for (const net of sorted) {
        let row = rows.find(r => r.width + gap + net.width <= limit)
        if (!row) {
            row = { width: 0, height: net.height, items: [] }
            rows.push(row)
        }
        row.width += net.width + (row.items.length ? gap : 0)
        row.items.push(net)
    }
    const centers: THREE.Vector3[] = []
    let y = (rows.reduce((sum, row) => sum + row.height + gap, 0) - gap) / 2
    for (const row of rows) {
        let x = -row.width / 2
        for (const net of row.items) {
            centers[net.index] = new THREE.Vector3(x + net.width / 2, y - row.height / 2, 0)
            x += net.width + gap
        }
        y -= row.height + gap
    }
    return centers
}

type FoldItem = {
    net: ReturnType<typeof createFold>
    mesh: THREE.Object3D
    center: THREE.Vector3
    rotation: THREE.Quaternion
}

/** Keep the final pose large on entry. Once the timeline is used, only an
 * explicit reset on the finished model switches back to that close-up. */
export function createPaperStage(camera: THREE.OrthographicCamera, stage: THREE.Group, items: FoldItem[]) {
    const facing = camera.quaternion.clone()
    // Even a pet captured from behind should show the printed side while folding.
    const folded = facing.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.24, 0.46, 0)))
    const plane = new THREE.Quaternion()
    const point = new THREE.Vector3()
    const view = new THREE.Matrix4().makeRotationFromQuaternion(facing.clone().invert())
    const matrix = new THREE.Matrix4()
    let flat: THREE.Vector3[] = []
    let plan: ReturnType<typeof planRoutes> | undefined
    let width = 0, height = 0, overview = false

    function place(t: number) {
        const fold = smoothWindow(t, 0, 0.5)
        const turn = smoothWindow(t, 0.5, 0.56)
        const lift = smoothWindow(t, 0.53, 0.58)
        const slide = smoothWindow(t, 0.58, 0.71)
        const settle = smoothWindow(t, 0.71, 0.75)
        const join = smoothWindow(t, 0.75, 1)
        plane.copy(facing).slerp(folded, smoothWindow(t, 0.15, 0.5) * (1 - turn))
        items.forEach(({ net, mesh, rotation, center }, i) => {
            net.fold(t)
            if (t < 0.5) {
                mesh.quaternion.copy(plane)
                mesh.position.copy(flat[i]).add(net.origin).applyQuaternion(plane)
            } else if (t < 0.75) {
                const target = plan!.waypoints[i]
                mesh.quaternion.copy(folded).slerp(rotation, turn)
                mesh.position.copy(flat[i]).lerp(target, slide).setZ(target.z * lift).applyQuaternion(plane)
                mesh.position.lerp(point.copy(center).multiplyScalar(plan!.spread), settle)
            } else {
                // Scaling every centre by the same factor >= 1 preserves
                // each separating axis of the finished pose.
                mesh.quaternion.copy(rotation)
                mesh.position.copy(center).multiplyScalar(1 + ((plan?.spread ?? 1) - 1) * (1 - join))
            }
        })
        return { fold, join }
    }

    function frame() {
        // Measure the entire motion once in the initial camera's axes. Sampling
        // also covers rotating corners between flat, folded and exploded poses.
        // The final assembly is a straight translation between its two endpoints.
        const bounds = new THREE.Box3()
        function include(t: number) {
            place(t)
            stage.updateMatrixWorld()
            for (const { mesh, net } of items) {
                matrix.multiplyMatrices(view, mesh.matrixWorld)
                const vertices = net.geometry.getAttribute('position')
                for (let i = 0; i < vertices.count; i++) {
                    bounds.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(matrix))
                }
            }
        }
        if (overview) {
            for (let i = 0; i <= 30; i++) include(i / 40)
            include(0.58)
            include(0.71)
        }
        include(1)
        const { x, y } = bounds.getCenter(point)
        const scale = (overview ? 1.1 : 1.19) * Math.max((bounds.max.x - bounds.min.x) / width, (bounds.max.y - bounds.min.y) / height)
        camera.left = x - scale * width / 2
        camera.right = x + scale * width / 2
        camera.top = y + scale * height / 2
        camera.bottom = y - scale * height / 2
        camera.updateProjectionMatrix()
    }

    return function setStage(t: number, w: number, h: number, reset = false) {
        const resized = width !== w || height !== h
        if (resized) {
            width = w
            height = h
            plan = undefined
        }
        const next = t < 1 || (overview && !reset)
        if (resized || next !== overview) {
            overview = next
            if (overview && !plan) {
                flat = layoutNets(items.map(item => item.net), w / h)
                plan = planRoutes(items, flat, facing)
            }
            frame()
        }
        return place(t)
    }
}

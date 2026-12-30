import { BoxGeometry, Matrix4, Vector3 } from 'three'
import type { Manifold, ManifoldToplevel, Mesh } from 'manifold-3d'
import type { capturePrintBlocks } from '../petPaper/capture'

export type PrintBlocks = ReturnType<typeof capturePrintBlocks>
export type PetMesh = {
    positions: Float32Array
    triangles: Uint32Array
    colors: Uint32Array
    shells: number
}

// Each pair of triangles covers one atlas pixel. Manifold preserves face IDs
// across boolean cuts, so even tiny markings have hard, unlit sRGB edges.
function box(wasm: ManifoldToplevel, { matrix, faces }: PrintBlocks[number]) {
    const w = faces[2].width, h = faces[0].height, d = faces[0].width
    const geometry = new BoxGeometry(w, h, d, faces[4].width, faces[4].height, d)
    const index = geometry.index!
    const faceID = new Uint32Array(index.count / 3)
    for (const [side, { start, count }] of geometry.groups.entries()) {
        const face = faces[side]
        const columns = side < 2 ? d : faces[4].width
        const rows = count / 6 / columns
        for (let i = 0; i < count / 6; i++) {
            const x = Math.floor(i % columns * face.width / columns)
            const y = Math.floor(Math.floor(i / columns) * face.height / rows)
            const color = parseInt(face.pixels[y * face.width + x].slice(1), 16)
            const offset = start / 3 + 2 * i
            faceID[offset] = faceID[offset + 1] = (side << 24) | color
        }
    }
    // Let touching joints overlap slightly so shared planes weld even after
    // rotation. Apply the world matrix after welding the six local box faces.
    const mesh = new wasm.Mesh({
        numProp: 3, vertProperties: geometry.attributes.position.array as Float32Array,
        triVerts: Uint32Array.from(index.array), faceID,
    })
    geometry.dispose()
    mesh.merge()
    const local = wasm.Manifold.ofMesh(mesh)
    try {
        const world = new Matrix4().fromArray(matrix)
        world.scale(new Vector3(1 + .004 / w, 1 + .004 / h, 1 + .004 / d))
        return local.transform(world.elements)
    } finally { local.delete() }
}

export function buildPetMesh(wasm: ManifoldToplevel, blocks: PrintBlocks): PetMesh {
    const allocated: Manifold[] = []
    try {
        for (const block of blocks) allocated.push(box(wasm, block))
        const solid = wasm.Manifold.union(allocated)
        allocated.push(solid)
        if (solid.status() !== 'NoError' || solid.isEmpty()) throw new Error('Invalid print geometry')
        const parts = solid.decompose()
        allocated.push(...parts)
        const shells = parts.filter(part => part.volume() > 0).length
        const mesh: Mesh = solid.getMesh()
        const { min, max } = solid.boundingBox()
        const scale = 100 / (max[1] - min[1])
        if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Invalid print height')
        const positions = mesh.vertProperties
        for (let i = 0; i < positions.length; i += 3) {
            positions[i] = (positions[i] - (min[0] + max[0]) / 2) * scale
            positions[i + 1] = Math.max(0, (positions[i + 1] - min[1]) * scale)
            positions[i + 2] = (positions[i + 2] - (min[2] + max[2]) / 2) * scale
        }
        return { positions, triangles: mesh.triVerts, colors: mesh.faceID.map(id => id & 0xffffff), shells }
    } finally { allocated.reverse().forEach(item => item.delete()) }
}

// OBJ's vertex color extension uses one RGB per position index. Split color
// seams without moving the underlying points. Rotate Y-up to Z-up for slicing.
export function coloredObj({ positions, triangles, colors }: PetMesh, height: number, credit: string) {
    const vertices = ['# EntropyDrop Pets · mm · Z up · sRGB', '# ' + credit.replace(/[\r\n]/g, ' '), 'o Pet']
    const faces: string[] = []
    const indices = new Map<number, number>()
    const rgb = new Map<number, string>()
    const mm = (n: number) => Number((n * height / 100).toFixed(6))
    for (let i = 0; i < triangles.length; i += 3) {
        const color = colors[i / 3]
        if (!rgb.has(color)) rgb.set(color, [16, 8, 0].map(shift => ((color >> shift & 255) / 255).toFixed(6)).join(' '))
        let face = 'f'
        for (let j = i; j < i + 3; j++) {
            const id = triangles[j]
            const key = id * 0x1000000 + color
            if (!indices.has(key)) {
                const k = id * 3
                vertices.push(`v ${mm(positions[k])} ${mm(-positions[k + 2])} ${mm(positions[k + 1])} ${rgb.get(color)}`)
                indices.set(key, indices.size + 1)
            }
            face += ' ' + indices.get(key)
        }
        faces.push(face)
    }
    return [...vertices, ...faces, ''].join('\n')
}

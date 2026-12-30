import { Quaternion, Vector3, type BoxGeometry, type Mesh, type MeshStandardMaterial } from 'three'
import { assemble } from './assembly'
import { getFrozenFace, type FrozenPose, type VoxelModel } from '@entropydrop/voxel-pet/workshop'
import type { PaperFace, PaperPart } from './types'

type Block = Mesh<BoxGeometry, MeshStandardMaterial>

// Voxel-pet paints its six box faces on a 3×2 canvas, with one texel of bleed.
// Read the unlit sRGB atlas so printed markings are independent of stage lights.
function textures(mesh: Block): PaperFace[] {
    const canvas = mesh.material.map!.image as HTMLCanvasElement
    const context = canvas.getContext('2d')!
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
    const { width: w, height: h, depth: d } = mesh.geometry.parameters
    return [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]].map(([width, height], i) => {
        const left = 1 + i % 3 * canvas.width / 3
        const top = 1 + Math.floor(i / 3) * canvas.height / 2
        const pixels = Array.from({ length: width * height }, (_, index) => {
            const offset = 4 * ((top + Math.floor(index / width)) * canvas.width + left + index % width)
            const rgb = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2]
            return '#' + rgb.toString(16).padStart(6, '0')
        })
        return { width, height, pixels }
    })
}

// Eyelids, glints and the tip of the nose are too thin to fold. Stamp them
// onto the front face at the actual joint offset, including a mid-blink.
function paintDetails(base: Block, face: PaperFace, details: Block[], expression: HTMLCanvasElement | null): PaperFace {
    const density = 8
    const width = face.width * density, height = face.height * density
    const pixels = Array.from({ length: width * height }, (_, i) =>
        face.pixels[Math.floor(i / width / density) * face.width + Math.floor((i % width) / density)])
    for (const mesh of details) {
        const transform = base.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
        const p = new Vector3().setFromMatrixPosition(transform)
        const scale = new Vector3().setFromMatrixScale(transform)
        const tile = textures(mesh)[4]
        const w = tile.width * scale.x * density, h = tile.height * scale.y * density
        const left = width / 2 + p.x * density - w / 2, top = height / 2 - p.y * density - h / 2
        for (let y = Math.max(0, Math.round(top)); y < Math.min(height, Math.round(top + h)); y++) {
            for (let x = Math.max(0, Math.round(left)); x < Math.min(width, Math.round(left + w)); x++) {
                const u = Math.floor((x + .5 - left) / w * tile.width)
                const v = Math.floor((y + .5 - top) / h * tile.height)
                pixels[y * width + x] = tile.pixels[v * tile.width + u]
            }
        }
    }
    if (expression) {
        const rgba = expression.getContext('2d')!.getImageData(0, 0, expression.width, expression.height).data
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const i = 4 * (Math.floor(y * expression.height / height) * expression.width + Math.floor(x * expression.width / width))
            if (rgba[i + 3]) pixels[y * width + x] = '#' + ((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]).toString(16).padStart(6, '0')
        }
    }
    return { width, height, pixels }
}

function visibleBlocks(model: VoxelModel) {
    const blocks: Block[] = []
    model.updateMatrixWorld(true)
    model.traverse(node => {
        const block = node as Block
        if (block.isMesh && block.geometry.type === 'BoxGeometry' && block.visible && block.material.map) blocks.push(block)
    })
    return blocks
}

// Keep the original transforms (including shear) and protruding nose, lip and
// fur. Only the paper-thin facial details belong on the surface of the head.
export function capturePrintBlocks(model: VoxelModel, pose: FrozenPose) {
    const blocks = visibleBlocks(model)
    const detail = /^(Eyelid|Eye glint|Mouth throat)/
    return blocks.filter(block => !detail.test(block.name)).map(block => {
        const faces = textures(block)
        if (block.name === 'Head') {
            faces[4] = paintDetails(block, faces[4], blocks.filter(b => detail.test(b.name)), getFrozenFace(model, pose))
        }
        return { matrix: block.matrixWorld.toArray(), faces }
    })
}

export function captureParts(model: VoxelModel, pose?: FrozenPose) {
    const blocks = visibleBlocks(model)
    const parts: PaperPart[] = []
    const faceParts = new Set<PaperPart>()
    for (const mesh of blocks) {
        if (/^(Eyelid|Eye glint|Nose|Mouth throat|Spine|Upper lip)/.test(mesh.name)) continue
        const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
        mesh.matrixWorld.decompose(position, rotation, scale)
        const { width, height, depth } = mesh.geometry.parameters
        if (mesh.name === 'Upper muzzle') {
            // A dog's thin lip shares the muzzle footprint. Fold them as one box.
            const lip = blocks.find(item => item.name === 'Upper lip')
            if (lip) {
                const extra = lip.getWorldScale(new Vector3()).y * lip.geometry.parameters.height
                position.add(new Vector3(0, -extra / 2, 0).applyQuaternion(rotation))
                scale.y += extra / height
            }
        }
        const size = scale.multiply(new Vector3(width, height, depth)).toArray()
        const faces = textures(mesh)
        if (mesh.name === 'Head' || mesh.name === 'Upper muzzle') {
            const pattern = mesh.name === 'Head' ? /^(Eyelid|Eye glint|Mouth throat)/ : /^Nose$/
            const expression = pose && mesh.name === 'Head' ? getFrozenFace(model, pose) : null
            faces[4] = paintDetails(mesh, faces[4], blocks.filter(b => pattern.test(b.name)), expression)
        }
        const part: PaperPart = { id: 0, name: mesh.name, center: position.toArray(), size, rotation: rotation.normalize().toArray(), faces }
        parts.push(part)
        if (mesh.name !== 'Head') mesh.traverseAncestors(node => {
            if (node.name === 'HeadRig') faceParts.add(part)
        })
    }
    if (!parts.length) throw new Error('Empty pose')
    // A single scale for the entire animal. Allow room for tabs and the A4 margins.
    const mm = Math.min(...parts.map(({ size: [w, h, d] }) => Math.min(91 / (w + d), 178 / (h + 2 * d))))
    if (!(mm > 0 && Number.isFinite(mm))) throw new Error('Invalid scale')
    for (const part of parts) {
        for (const axis of [0, 1, 2]) {
            part.center[axis] *= mm
            part.size[axis] *= mm
        }
    }
    return assemble(parts, faceParts)
}

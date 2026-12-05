import * as THREE from 'three'
import type { MissingHeadVoxel } from './headSymmetry'

export const OUTER_VOXEL_SIZE = 9 / 8 // 1.125 units (matching Minecraft's 9×9×9 outer head shell)
export const MISSING_CORE_SIZE = 1.122
export const MISSING_HALO_SIZE = 1.19

interface VoxelBounds {
    x0: number
    x1: number
    y0: number
    y1: number
    z0: number
    z1: number
}

const CARDINAL_FACES = [
    {
        dir: [1, 0, 0] as const,
        normal: [1, 0, 0] as const,
        corners: (b: VoxelBounds) => [[b.x1, b.y0, b.z1], [b.x1, b.y0, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1]] as const,
    },
    {
        dir: [-1, 0, 0] as const,
        normal: [-1, 0, 0] as const,
        corners: (b: VoxelBounds) => [[b.x0, b.y0, b.z0], [b.x0, b.y0, b.z1], [b.x0, b.y1, b.z1], [b.x0, b.y1, b.z0]] as const,
    },
    {
        dir: [0, 1, 0] as const,
        normal: [0, 1, 0] as const,
        corners: (b: VoxelBounds) => [[b.x0, b.y1, b.z1], [b.x1, b.y1, b.z1], [b.x1, b.y1, b.z0], [b.x0, b.y1, b.z0]] as const,
    },
    {
        dir: [0, -1, 0] as const,
        normal: [0, -1, 0] as const,
        corners: (b: VoxelBounds) => [[b.x0, b.y0, b.z0], [b.x1, b.y0, b.z0], [b.x1, b.y0, b.z1], [b.x0, b.y0, b.z1]] as const,
    },
    {
        dir: [0, 0, 1] as const,
        normal: [0, 0, 1] as const,
        corners: (b: VoxelBounds) => [[b.x0, b.y0, b.z1], [b.x1, b.y0, b.z1], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1]] as const,
    },
    {
        dir: [0, 0, -1] as const,
        normal: [0, 0, -1] as const,
        corners: (b: VoxelBounds) => [[b.x1, b.y0, b.z0], [b.x0, b.y0, b.z0], [b.x0, b.y1, b.z0], [b.x1, b.y1, b.z0]] as const,
    },
] as const

/**
 * Builds an exterior-only merged voxel BufferGeometry for the missing voxels,
 * omitting internal faces shared between adjacent missing voxels so translucent
 * red highlighting has zero double-blended interior seams.
 */
export function buildMissingVoxelShellGeometry(
    missingVoxels: readonly MissingHeadVoxel[],
    voxelSize = MISSING_CORE_SIZE,
): THREE.BufferGeometry {
    const occupiedSet = new Set(missingVoxels.map(v => `${v.x},${v.y},${v.z}`))
    const positions: number[] = []
    const normals: number[] = []
    const indices: number[] = []
    const h = voxelSize / 2

    for (const v of missingVoxels) {
        const cx = (v.x - 3.5) * OUTER_VOXEL_SIZE
        const cy = (v.y - 3.5) * OUTER_VOXEL_SIZE
        const cz = (v.z - 3.5) * OUTER_VOXEL_SIZE
        const bounds: VoxelBounds = {
            x0: cx - h,
            x1: cx + h,
            y0: cy - h,
            y1: cy + h,
            z0: cz - h,
            z1: cz + h,
        }

        for (const face of CARDINAL_FACES) {
            const nx = v.x + face.dir[0]
            const ny = v.y + face.dir[1]
            const nz = v.z + face.dir[2]
            if (occupiedSet.has(`${nx},${ny},${nz}`)) continue

            const baseIndex = positions.length / 3
            const pts = face.corners(bounds)
            for (const pt of pts) {
                positions.push(pt[0], pt[1], pt[2])
                normals.push(face.normal[0], face.normal[1], face.normal[2])
            }
            indices.push(baseIndex, baseIndex + 1, baseIndex + 2, baseIndex, baseIndex + 2, baseIndex + 3)
        }
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setIndex(indices)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

import type { FrozenPose } from '@entropydrop/voxel-pet/workshop'

export type PaperSource = { kind: 'pet'; id: string; revision: number } | { kind: 'photo'; id: string }
export type PaperDraft = { source: PaperSource; pose: FrozenPose }

/** All distances in mm, Y up, front = +Z. Transform the local box about its centre. */
export type Point3 = [number, number, number]
export type PaperFace = {
    width: number
    height: number
    /** Row-major sRGB #rrggbb, from the upper left looking at the outside of a face. */
    pixels: string[]
}

export type PaperPart = {
    id: number
    name: string
    size: Point3
    center: Point3
    rotation: [number, number, number, number] // world quaternion xyzw
    /** Three.js BoxGeometry face order +X, -X, +Y, -Y, +Z, -Z with its native UV orientation. */
    faces: PaperFace[]
}

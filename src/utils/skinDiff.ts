import { convertSkinLayoutPixels } from './skin64'
import { getSkinPartSpecs, type SkinFaceName, type SkinPartId } from './skinSymmetry'

export interface SkinSnapshot {
    pixels: Uint8ClampedArray
    slim: boolean
}

export type SkinLayer = 'base' | 'overlay'
export type LayerFilter = SkinLayer | 'all'
export type BodyFilter = SkinPartId | 'all'
export type ChangeKind = 'added' | 'modified' | 'removed'

export interface SkinChange {
    part: SkinPartId
    face: SkinFaceName
    layer: SkinLayer
    kind: ChangeKind
    /** Texel in the edited layout, before multiplication by the four RGBA channels. */
    index: number
    /** Corresponding point on the body, shared by both layers. */
    surface: number
}

function changeAt(before: Uint8ClampedArray, after: Uint8ClampedArray, i: number): ChangeKind | null {
    // Transparent texels can retain arbitrary RGB values after PNG decoding.
    if (!before[i + 3]) return after[i + 3] ? 'added' : null
    if (!after[i + 3]) return 'removed'
    for (let channel = 0; channel < 4; channel++) {
        if (before[i + channel] !== after[i + channel]) return 'modified'
    }
    return null
}

/** Count edits on actual skin faces only. A change of arm model is reported separately. */
export function compareSkins(before: SkinSnapshot, after: SkinSnapshot) {
    if (before.pixels.length !== 64 * 64 * 4 || after.pixels.length !== 64 * 64 * 4) {
        throw new Error('Expected normalized 64×64 RGBA skins')
    }
    // Align the arms with the same resampling the editor used, so a moved UV seam
    // does not turn into a long strip of spurious paint and erase operations.
    const original = before.slim === after.slim
        ? before.pixels
        : convertSkinLayoutPixels(before.pixels, after.slim ? 'alex' : 'steve')
    const changes: SkinChange[] = []
    for (const part of getSkinPartSpecs(after.slim)) {
        const [du, dv] = part.decorOffset
        for (const face of part.faces) {
            for (const layer of ['base', 'overlay'] as const) {
                const offset = layer === 'base' ? 0 : du + dv * 64
                for (let y = face.v; y < face.v + face.h; y++) {
                    for (let x = face.u; x < face.u + face.w; x++) {
                        const index = y * 64 + x + offset
                        const kind = changeAt(original, after.pixels, index * 4)
                        if (kind) changes.push({ part: part.id, face: face.name, layer, kind, index, surface: index - offset })
                    }
                }
            }
        }
    }
    return { changes, original }
}

export function summarizeChanges(changes: SkinChange[], layer: LayerFilter, part: BodyFilter) {
    const byFace = { front: 0, back: 0, left: 0, right: 0, top: 0, bottom: 0 }
    const byPart = { all: 0, head: 0, body: 0, rightArm: 0, leftArm: 0, rightLeg: 0, leftLeg: 0 }
    const byKind = { added: 0, modified: 0, removed: 0 }
    const byLayer = { all: changes.length, base: 0, overlay: 0 }
    const visible: SkinChange[] = []
    for (const change of changes) {
        byLayer[change.layer]++
        if (layer !== 'all' && change.layer !== layer) continue
        byPart.all++
        byPart[change.part]++
        if (part !== 'all' && change.part !== part) continue
        byFace[change.face]++
        byKind[change.kind]++
        visible.push(change)
    }
    return { byFace, byPart, byKind, byLayer, visible }
}

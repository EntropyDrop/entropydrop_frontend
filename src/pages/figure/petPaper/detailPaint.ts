import { Quaternion, Vector3 } from 'three'
import type { PaperFace, PaperPart } from './types'

type Plane = 'front' | 'top' | 'chest' | 'mouth'

function pixel(face: PaperFace, u: number, v: number) {
    return face.pixels[Math.floor(v * face.height) * face.width + Math.floor(u * face.width)]
}

// The front face reads left to right and down (-Y). The top of the lower
// jaw reads towards the nose (+Z), where the dog's tongue rests.
function stamp(base: PaperPart, details: PaperPart[], plane: Plane) {
    const top = plane === 'top'
    const side = top ? 2 : 4
    const w = base.size[0], h = base.size[top ? 2 : 1]
    const center = new Vector3(...base.center)
    const inverse = new Quaternion(...base.rotation).invert()
    const tiles = details.map(part => {
        const p = new Vector3(...part.center).sub(center).applyQuaternion(inverse)
        const width = part.size[0], height = part.size[top ? 2 : 1]
        return {
            x: (w - width) / 2 + p.x, y: (h - height) / 2 + (top ? p.z : -p.y),
            width, height, front: p.z + part.size[2] / 2, face: part.faces[side],
        }
    })

    // A dangling tag or scarf can extend below the chest. Fit the whole
    // ornament together so a bow keeps its knot and a bandana keeps its tip.
    if (plane === 'chest' || plane === 'mouth') {
        const start = Math.min(...tiles.map(t => t.y))
        const end = Math.max(...tiles.map(t => t.y + t.height))
        // Keep the cat's nose intact. A partially opened mouth can still
        // be completely hidden behind the muzzle on short-faced breeds.
        if (plane === 'mouth' && end <= h && tiles.every(t => t.front <= base.size[2] / 2)) return
        const limit = plane === 'mouth' ? h / 2 : 0
        const scale = Math.min(1, (h - limit) / (end - start))
        const offset = Math.max(limit, Math.min(start, h - (end - start) * scale))
        for (const tile of tiles) {
            tile.y = offset + (tile.y - start) * scale
            tile.height *= scale
        }
    }

    if (!tiles.some(t => t.x < w && t.y < h && t.x + t.width > 0 && t.y + t.height > 0)) return
    const face = base.faces[side]
    const density = Math.ceil(40 / Math.max(face.width, face.height))
    const width = face.width * density, height = face.height * density
    const pixels = Array.from({ length: width * height }, (_, index) => {
        const u = (index % width + .5) / width
        const v = (Math.floor(index / width) + .5) / height
        let color = pixel(face, u, v)
        for (const tile of tiles) {
            const x = (u * w - tile.x) / tile.width, y = (v * h - tile.y) / tile.height
            if (x >= 0 && x < 1 && y >= 0 && y < 1) color = pixel(tile.face, x, y)
        }
        return color
    })
    base.faces = base.faces.map((f, i) => i === side ? { width, height, pixels } : f)
}

export function mergeDetails(originals: PaperPart[], fitted: PaperPart[]): void {
    const kept = new Map(fitted.map(part => [part.name, part]))
    // Ignore retracted mouths and tongues, but keep thin front-facing decals.
    const omitted = new Map(originals.filter(p => !kept.has(p.name) && p.size[0] >= .7 && p.size[1] >= .7)
        .map(p => [p.name, p]))
    function paint(base: PaperPart | undefined, plane: Plane, names: string[]) {
        const details = names.map(name => omitted.get(name)).filter((part): part is PaperPart => !!part)
        if (base && details.length) stamp(base, details, plane)
    }

    const chest = kept.get('Chest') ?? kept.get('Chest ruff') ?? kept.get('Shoulders') ??
        kept.get('Fluffy mane') ?? kept.get('Torso') ?? kept.get('Rear torso')
    paint(chest, 'chest', ['Collar', 'Bandana', 'Bandana tip', 'Collar tag', 'Bell', 'Bow left', 'Bow right', 'Bow knot'])

    const head = kept.get('Head')
    paint(head, 'front', ['Bushy brow L', 'Bushy brow R', 'Upper muzzle', 'Muzzle'])
    const muzzle = kept.get('Muzzle')
    if (muzzle || omitted.has('Muzzle')) {
        const mouth = kept.get('Open mouth')
        paint(mouth ?? muzzle ?? head, !mouth && muzzle ? 'mouth' : 'front', ['Open mouth', 'Lower jaw', 'Tongue', 'Tongue tip'])
    } else {
        const jaw = kept.get('Lower jaw')
        if (jaw) paint(jaw, 'top', ['Tongue root'])
        else paint(head, 'front', ['Lower jaw', 'Tongue root'])
    }
}

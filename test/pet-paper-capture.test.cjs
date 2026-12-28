const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const { join } = require('node:path')
const { Quaternion, Vector3 } = require('three')

// Exercise the actual atlas painter and read-back, without a browser or WebGL.
function createElement(tag) {
    assert.equal(tag, 'canvas')
    let data
    const canvas = { getContext: () => ctx }
    const ctx = {
        fillRect(x, y) {
            data ??= new Uint8ClampedArray(canvas.width * canvas.height * 4)
            const color = this.fillStyle
            const bytes = color.startsWith('#')
                ? color.slice(1).match(/../g).map(n => parseInt(n, 16))
                : color.match(/\d+/g).map(Number)
            data.set([...bytes.slice(0, 3), 255], (y * canvas.width + x) * 4)
        },
        getImageData(x, y, w, h) {
            if (w === canvas.width && h === canvas.height) return { data }
            const crop = new Uint8ClampedArray(w * h * 4)
            for (let row = 0; row < h; row++) {
                const start = ((row + y) * canvas.width + x) * 4
                crop.set(data.subarray(start, start + w * 4), row * w * 4)
            }
            return { data: crop }
        },
    }
    return canvas
}

const bundle = buildSync({
    stdin: {
        contents: `
            export * as dog from '@entropydrop/voxel-pet/dog'
            export * as cat from '@entropydrop/voxel-pet/cat'
            export { captureParts } from './src/pages/figure/petPaper/capture'
            export { layoutSheets } from './src/pages/figure/petPaper/nets'
            export { applyFrozenPose, createExpressionOverlay } from '@entropydrop/voxel-pet/workshop'
            export { createPoseController } from './packages/voxel-pet/src/frozen-pose.js'
        `,
        resolveDir: join(__dirname, '..'),
    },
    bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text
const mod = { exports: {} }
new Function('module', 'exports', 'require', 'document', bundle)(mod, mod.exports, require, { createElement })
const { dog, cat, captureParts, layoutSheets, applyFrozenPose, createExpressionOverlay, createPoseController } = mod.exports
const species = [
    { api: dog, build: dog.buildDog, preset: dog.presetDog, dispose: dog.disposeDog, sample: 'shiba' },
    { api: cat, build: cat.buildCat, preset: cat.presetCat, dispose: cat.disposeCat, sample: 'ragdoll' },
]

const tolerance = 0.001 // mm

// Independent SAT oracle. Project the actual eight folded corners onto both
// sets of face normals and all nine edge cross products. Use unit axes so a
// nearly parallel pair of edges does not change the tolerance in millimetres.
function foldedBox(part) {
    const rotation = new Quaternion(...part.rotation)
    const axes = part.size.map((_, i) => new Vector3().setComponent(i, 1).applyQuaternion(rotation))
    const corners = Array.from({ length: 8 }, (_, mask) => {
        const point = new Vector3(...part.center)
        for (let i = 0; i < 3; i++) point.addScaledVector(axes[i], part.size[i] * (mask & (1 << i) ? .5 : -.5))
        return point
    })
    return { axes, corners }
}

function overlap(a, b, axis) {
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity
    for (let i = 0; i < 8; i++) {
        const u = a.corners[i].dot(axis), v = b.corners[i].dot(axis)
        aMin = Math.min(aMin, u)
        aMax = Math.max(aMax, u)
        bMin = Math.min(bMin, v)
        bMax = Math.max(bMax, v)
    }
    return Math.min(aMax - bMin, bMax - aMin)
}

function penetration(a, b) {
    let depth = Infinity
    for (const axis of [...a.axes, ...b.axes]) {
        depth = Math.min(depth, overlap(a, b, axis))
        if (depth < -tolerance) return depth
    }
    const cross = new Vector3()
    for (const u of a.axes) for (const v of b.axes) {
        cross.crossVectors(u, v)
        if (cross.lengthSq() < 1e-20) continue
        depth = Math.min(depth, overlap(a, b, cross.normalize()))
        if (depth < -tolerance) return depth
    }
    return depth
}

test('skew edges distinguish a gap, contact and penetration even when all six face projections overlap', () => {
    const size = [30, 6, 6]
    const a = foldedBox({ size, center: [0, 0, 0], rotation: [0, 0, 0, 1] })
    // The separating axis is (0, √2, 1), perpendicular to both long edges.
    const skew = t => foldedBox({ size, center: [0, t * Math.SQRT2, t], rotation: [.5, .5, 0, Math.SQRT1_2] })
    const separated = skew(5)
    assert.ok([...a.axes, ...separated.axes].every(axis => overlap(a, separated, axis) > 0))
    assert.ok(penetration(a, separated) < -tolerance)
    assert.ok(Math.abs(penetration(a, skew(2 * (1 + Math.SQRT2)))) < tolerance)
    assert.ok(penetration(a, skew(4.8)) > tolerance)
})

function checkAssembly(pieces, torso, label) {
    const boxes = pieces.map(foldedBox)
    const contacts = new Map(pieces.map(p => [p, []]))
    for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
        const depth = penetration(boxes[i], boxes[j])
        const a = pieces[i], b = pieces[j]
        if (depth < -tolerance) continue
        assert.ok(depth <= tolerance, `${label}: ${a.name} penetrates ${b.name} by ${depth} mm`)
        contacts.get(a).push(b)
        contacts.get(b).push(a)
    }
    const connected = new Set([torso])
    for (const part of connected) for (const neighbor of contacts.get(part)) connected.add(neighbor)
    for (const part of pieces) assert.ok(connected.has(part), `${label}: detached ${part.name}`)
}

function checkSheets({ parts }, label) {
    const head = parts.find(p => p.name === 'Head')
    const torso = parts.find(p => /^(Rear torso|Torso)$/.test(p.name))
    assert.ok(head && torso, label)
    assert.ok(parts.filter(p => /leg|Forearm|Shin/.test(p.name)).length >= 4, label)
    assert.ok(new Set(head.faces[4].pixels).size > 1, label)
    assert.ok(parts.every(part => part.name !== 'Support'), label)
    checkAssembly(parts, torso, label)
    for (const part of parts) {
        const [short, middle] = [...part.size].sort((a, b) => a - b)
        assert.ok(part.size.every(Number.isFinite) && short >= 5 - 1e-8,
            `${label}: ${part.name} has a ${short} mm edge`)
        assert.ok(short * middle >= 36 - 1e-8,
            `${label}: ${part.name} has a ${short * middle} mm² face`)
        assert.ok(part.center.every(Number.isFinite) && part.rotation.every(Number.isFinite), label)
        assert.ok(Math.abs(Math.hypot(...part.rotation) - 1) < 1e-6, label)
        assert.equal(part.faces.length, 6)
        for (const face of part.faces) {
            assert.equal(face.pixels.length, face.width * face.height)
            assert.ok(face.pixels.every(pixel => /^#[0-9a-f]{6}$/.test(pixel)), label)
        }
    }
    const ids = layoutSheets(parts).flatMap(sheet => sheet.partIds).sort((a, b) => a - b)
    assert.deepEqual(ids, parts.map((_, i) => i + 1), label)
    return head.center[1]
}

function frozen({ api, build, preset, dispose, sample }, motion, frames) {
    const live = build(preset(sample))
    const restored = build(preset(sample))
    const controller = createPoseController(live, api.createPlayer)
    const player = api.createPlayer(live, motion)
    const overlay = createExpressionOverlay(live)
    overlay.setMode('normal')
    try {
        for (let i = 0; i < frames; i++) {
            player.recordPose?.()
            player.update(1 / 60, { managed: true, enabled: false })
            live.updateMatrixWorld(true)
            overlay.update(1 / 60, motion)
        }
        controller.freeze(player, overlay, motion)
        const pose = JSON.parse(JSON.stringify(controller.current))
        assert.ok(applyFrozenPose(restored, pose))
        return captureParts(restored, pose)
    } finally {
        controller.dispose()
        overlay.dispose()
        player.dispose?.()
        dispose(live)
        dispose(restored)
    }
}

for (const kind of species) {
    const { api, preset, build, dispose, sample } = kind
    test(`every ${api === dog ? 'dog' : 'cat'} preset produces complete printable parts at rest`, () => {
        for (const id of Object.keys(api.PRESETS)) {
            const model = build(preset(id))
            try {
                checkSheets(captureParts(model), id)
            } finally {
                dispose(model)
            }
        }
    })

    test(`${sample} keeps different sitting, sleeping and mid-jump poses through a JSON round trip`, () => {
        const sitting = frozen(kind, 'sit', 90)
        const sleeping = frozen(kind, 'sleep', 90)
        const jumping = frozen(kind, 'happy', 30)
        const sitHeight = checkSheets(sitting, 'sit')
        assert.ok(checkSheets(sleeping, 'sleep') < sitHeight)
        assert.ok(checkSheets(jumping, 'happy') > sitHeight)
        assert.ok(jumping.parts.every(part => foldedBox(part).corners.every(corner => corner.y > 3)),
            'a mid-jump pose stays airborne with no stand extending to the ground')
    })
}

test('bent legs stay connected and keep their paws when haunches and chest overlap', () => {
    for (const [sample, motion] of [['corgi', 'sit'], ['dachshund', 'shake'], ['pomeranian', 'bow']]) {
        checkSheets(frozen({ ...species[0], sample }, motion, 30), sample)
    }
})

test('tucked paws, folded ears and long fur do not intersect the finished pet', () => {
    for (const [kind, sample, motion] of [
        [species[1], 'scottish', 'loaf'],
        [species[1], 'munchkin', 'groom'],
        [species[0], 'poodle', 'roll'],
    ]) {
        checkSheets(frozen({ ...kind, sample }, motion, 60), sample + ' ' + motion)
    }
})

// The slow sweep is useful when changing the rig or physical joint clearances.
if (process.env.PET_PAPER_SWEEP) {
    for (const kind of species) for (const sample of Object.keys(kind.api.PRESETS)) {
        test(`all poses on ${sample} stay connected and fit on A4`, () => {
            for (const [motion] of kind.api.ANIMATION_OPTIONS) for (const frame of [1, 15, 30, 60, 100]) {
                checkSheets(frozen({ ...kind, sample }, motion, frame), [sample, motion, frame].join(' '))
            }
        })
    }
}

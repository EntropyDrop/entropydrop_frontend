const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const { join } = require('node:path')
const { Quaternion, Vector3 } = require('three')

const source = buildSync({
    stdin: {
        contents: "export { mergeDetails } from './detailPaint'; export { assemble } from './assembly'",
        resolveDir: join(__dirname, '../src/pages/figure/petPaper'),
    },
    bundle: true, external: ['three'], format: 'cjs', platform: 'node', write: false,
}).outputFiles[0].text
const mod = { exports: {} }
new Function('module', 'exports', 'require', source)(mod, mod.exports, require)
const { mergeDetails, assemble } = mod.exports

const fur = '#957c68', cloth = '#1188cc', gold = '#f8d862', pink = '#ff93a0', dark = '#451f2b'
function block(name, size, center = [0, 0, 0], color = fur) {
    const faces = Array.from({ length: 6 }, () => ({ width: 1, height: 1, pixels: [color] }))
    return { id: 1, name, size, center, rotation: [0, 0, 0, 1], faces }
}
function at({ width, height, pixels }, x, y) {
    return pixels[Math.floor(y * height) * width + Math.floor(x * width)]
}

test('a fitted head carries its ears and printed brows with it without changing the original pose', () => {
    const torso = block('Torso', [30, 30, 30])
    const head = block('Head', [20, 20, 20], [0, 17, 0])
    const ear = block('Small ear L', [8, 7.2, 5], [4, 30.6, 0])
    const brow = block('Bushy brow L', [5, 2, .2], [4, 22, 10], dark)
    const tuft = block('Crown tuft', [9, 7, 5], [0, 30.5, 0])
    const originals = [torso, head, ear, brow, tuft]
    const before = structuredClone(originals)
    const { parts } = assemble(originals, new Set([ear, brow, tuft]))
    assert.deepEqual(originals, before)
    // A 36 mm² face is printable, a 35 mm² face is not.
    assert.deepEqual(parts.map(p => p.name), ['Torso', 'Head', 'Small ear L'])
    assert.deepEqual(parts[1].center, [0, 25, 0])
    assert.deepEqual(parts[2].center, [4, 38.6, 0])
    assert.equal(at(parts[1].faces[4], .7, .25), dark)
    assert.equal(at(parts[1].faces[4], .7, .65), fur)
})

test('rotated collar markings and charm keep left/right orientation without repainting the originals or other faces', () => {
    const chest = block('Chest', [24, 20, 10])
    const collar = block('Collar', [24, 4, 2], [0, 6, 5])
    collar.faces[4] = { width: 2, height: 1, pixels: [cloth, dark] }
    const tag = block('Collar tag', [4, 4, .1], [4, 2, 6], gold)
    const originals = [tag, collar, chest]
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    for (const part of originals) {
        part.center = new Vector3(...part.center).applyQuaternion(rotation).addScalar(23).toArray()
        part.rotation = rotation.toArray()
    }
    const before = structuredClone(originals)
    const fitted = { ...chest }
    mergeDetails(originals, [fitted])
    assert.deepEqual(originals, before)
    assert.deepEqual({ ...fitted, faces: chest.faces }, chest)
    for (const i of [0, 1, 2, 3, 5]) assert.equal(fitted.faces[i], chest.faces[i])
    const face = fitted.faces[4]
    assert.equal(at(face, .2, .2), cloth)
    assert.equal(at(face, .8, .2), dark)
    assert.equal(at(face, .66, .4), gold)
    assert.equal(at(face, .33, .4), fur)
    assert.deepEqual(new Set(face.pixels), new Set([fur, cloth, dark, gold]))
})

test('an overhanging bandana keeps its tip, while retained accessories and loose fur are ignored', () => {
    const chest = block('Shoulders', [20, 20, 10])
    const retained = block('Collar', [20, 6, 7], [0, 6, 5], dark)
    const scarf = block('Bandana', [20, 6, 2], [0, -10, 6], cloth)
    const tip = block('Bandana tip', [10, 6, 2], [0, -16, 6], gold)
    const tuft = block('Crown tuft', [20, 2, 1], [0, 4, 6], pink)
    const fitted = { ...chest }
    mergeDetails([chest, retained, scarf, tip, tuft], [fitted, { ...retained }])
    const face = fitted.faces[4]
    assert.equal(at(face, .5, .55), cloth)
    assert.equal(at(face, .5, .9), gold)
    assert.equal(at(face, .1, .9), fur)
    assert.deepEqual(new Set(face.pixels), new Set([fur, cloth, gold]))
})

test('a cat mouth hidden in the muzzle leaves its face alone and a yawn preserves the nose', () => {
    const muzzle = block('Muzzle', [20, 12, 8])
    const hidden = block('Open mouth', [12, 2, 3], [0, -1, 1], dark)
    const tongue = block('Tongue', [6, .1, .1], [0, 0, 3], pink)
    const fitted = { ...muzzle }
    mergeDetails([muzzle, hidden, tongue], [fitted])
    assert.equal(fitted.faces, muzzle.faces)
    const open = block('Open mouth', [12, 12, 3], [0, -6, 4], dark)
    const extended = block('Tongue', [6, 4, 1], [0, -9, 5], pink)
    mergeDetails([muzzle, extended, open], [fitted])
    const face = fitted.faces[4]
    assert.equal(at(face, .5, .3), fur)
    assert.equal(at(face, .5, .6), dark)
    assert.equal(at(face, .5, .86), pink)
})

test('a panting dog gets its tongue on the upper surface of the lower jaw', () => {
    const jaw = block('Lower jaw', [24, 6, 12])
    const tongue = block('Tongue root', [8, 1, 10], [0, 3, 0], dark)
    tongue.faces[2].pixels = [pink]
    const fitted = { ...jaw }
    mergeDetails([jaw, tongue], [fitted])
    assert.equal(at(fitted.faces[2], .5, .5), pink)
    assert.equal(at(fitted.faces[2], .1, .5), fur)
    assert.equal(fitted.faces[4], jaw.faces[4])
})

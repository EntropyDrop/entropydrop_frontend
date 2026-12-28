const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')

const code = buildSync({
    entryPoints: [join(__dirname, '../src/pages/figure/petPaper/nets.ts')],
    bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text
const bundle = { exports: {} }
runInNewContext(code, { module: bundle })
const { boxNet, layoutSheets } = bundle.exports

function area(points) {
    return points.reduce((sum, [x, y], i) => {
        const [u, v] = points[(i + 1) % points.length]
        return sum + (x * v - y * u) / 2
    }, 0)
}

test('the print net places all six native BoxGeometry UVs around +Z', () => {
    const size = [31, 15, 8]
    const [w, h, d] = size
    const { faces } = boxNet(size)
    const front = faces[4]
    assert.deepEqual(Array.from(faces, face => [
        face.x - front.x, face.y - front.y, face.width, face.height,
    ]), [
        [w, 0, d, h], [-d, 0, d, h],
        [0, -d, w, d], [0, h, w, d],
        [0, 0, w, h], [w + d, 0, w, h],
    ])
})

test('cuts enclose exactly six faces and seven beveled tabs with twelve fold lines', () => {
    for (const size of [[4, 4, 4], [5.75, 21.2, 7.6], [18, 32, 74], [88, 4, 4]]) {
        const [w, h, d] = size
        const { width, height, cut, tabs, folds } = boxNet(size)
        assert.equal(tabs.length, 7)
        assert.equal(folds.length, 12)
        assert.ok(cut.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height))
        let expected = 2 * (w * h + w * d + d * h)
        for (const tab of tabs) {
            assert.ok(area(tab) > 0)
            assert.ok(folds.some(([a, b]) => a === tab[0] && b === tab[3]))
            expected += area(tab)
        }
        assert.ok(Math.abs(area(cut) - expected) < 1e-7)
    }
})

test('A4 packs a mixed pet on one page, rotating whole pieces without resizing', () => {
    const parts = [[38, 34, 35], [26, 35, 24], [8, 8, 4], [9, 12, 11], [9, 12, 11],
        [12, 15, 10], [12, 15, 10], [5, 9, 10], [5, 9, 10], [4, 4, 4], [6, 4, 4],
    ].map((size, i) => ({ size, id: i + 1 }))
    const sheets = layoutSheets(parts)
    assert.equal(sheets.length, 1)
    const { pieces, partIds } = sheets[0]
    assert.deepEqual([...partIds], parts.map(p => p.id))
    assert.ok(pieces.some(p => p.rotated))
    for (const { net, rotated, width, height } of pieces) {
        assert.equal(width, rotated ? net.height : net.width)
        assert.equal(height, rotated ? net.width : net.height)
    }
})

test('multi-sheet packing respects margins, label space, and cut clearance on every page', () => {
    const parts = Array.from({ length: 64 }, (_, i) => ({
        id: i + 1, size: [4 + (i * 13) % 27, 4 + (i * 7) % 40, 4 + (i * 23) % 26],
    }))
    const sheets = layoutSheets(parts)
    assert.ok(sheets.length > 1)
    const ids = Array.from(sheets.flatMap(page => page.partIds)).sort((a, b) => a - b)
    assert.deepEqual(ids, parts.map(p => p.id))
    for (const { pieces } of sheets) {
        pieces.forEach((a, i) => {
            assert.ok(a.x >= 10 && a.x + a.width <= 200)
            assert.ok(a.y >= 22 && a.y + a.height <= 275)
            for (const b of pieces.slice(0, i)) {
                assert.ok(a.x + a.width + 2.99 <= b.x || b.x + b.width + 2.99 <= a.x
                    || a.y + a.height + 2.99 <= b.y || b.y + b.height + 2.99 <= a.y)
            }
        })
    }
    assert.throws(() => layoutSheets([{ id: 5, size: [90, 90, 90] }]), /exceeds printable A4/)
})

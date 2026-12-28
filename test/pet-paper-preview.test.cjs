const test = require('node:test')
const assert = require('node:assert/strict')
const { runInNewContext } = require('node:vm')
const { buildSync } = require('esbuild')
const THREE = require('three')

const { outputFiles } = buildSync({
    entryPoints: [require.resolve('../src/pages/figure/petPaper/paperFold.ts')],
    bundle: true,
    platform: 'node',
    external: ['three'],
    write: false,
})
const compiled = { exports: {} }
runInNewContext(outputFiles[0].text, { module: compiled, require })
const { createFold, layoutNets, createPaperStage } = compiled.exports

function piece(size = [23, 16, 7]) {
    const faces = Array.from({ length: 6 }, (_, i) => ({
        width: 2, height: 2, pixels: ['#ff0000', '#00ff00', '#0000ff', '#abcdef'].map(color => color.slice(0, -1) + i),
    }))
    return { size, faces }
}

function readCorners(geometry) {
    const attr = geometry.getAttribute('position')
    return Array.from({ length: attr.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(attr, i))
}

test('pet net hinges stay joined through a reversible rigid fold, including all seven glue tabs', () => {
    const net = createFold(piece())
    net.fold(0)
    const flat = readCorners(net.geometry)
    assert.equal(flat.length, 13 * 4)
    assert.ok(flat.every(v => v.z === flat[0].z))
    for (const t of [0.15, 0.35, 0.5, 1, 0.27, 0]) {
        net.fold(t)
        const current = readCorners(net.geometry)
        for (const [i, a] of flat.entries()) {
            for (const [j, b] of flat.entries()) {
                // Compare every distance within a quad and every pair of shared hinge corners.
                if ((i >> 2) !== (j >> 2) && !a.equals(b)) continue
                assert.ok(Math.abs(a.distanceTo(b) - current[i].distanceTo(current[j])) < 1e-5)
            }
        }
        if (t === 0) assert.deepEqual(current, flat)
    }
})

test('the closed pet box preserves every printed corner and face orientation in BoxGeometry order', () => {
    const part = piece()
    const net = createFold(part)
    net.fold(1)
    const actual = readCorners(net.geometry)
    const expected = readCorners(new THREE.BoxGeometry(...part.size))
    const uv = net.geometry.getAttribute('uv')
    const { data, width, height } = net.map.image
    for (let i = 0; i < 24; i++) {
        const face = i >> 2
        const corner = [0, 1, 3, 2][i % 4]
        assert.ok(actual[i].distanceTo(expected[face * 4 + corner]) < 1e-5)
        const u = Math.round(uv.getX(i) * width) - (corner % 2)
        const v = Math.round(uv.getY(i) * height) - (corner >> 1)
        const start = (v * width + u) * 4
        assert.equal(Buffer.from(data.slice(start, start + 3)).toString('hex'), part.faces[face].pixels[corner].slice(1))
    }
    for (const point of actual.slice(24)) {
        point.toArray().forEach((v, axis) => assert.ok(Math.abs(v) <= part.size[axis] / 2 + 1e-5))
    }
})

test('flat pet parts do not overlap in either portrait or landscape', () => {
    const nets = [[48, 29, 12], [12, 6, 3], [22, 11, 25], [7, 16, 4], [4, 5, 2]].map(size => createFold(piece(size)))
    for (const aspect of [0.72, 1.8]) {
        const layout = layoutNets(nets, aspect)
        const bounds = layout.map((center, i) => {
            const net = nets[i]
            net.fold(0)
            return new THREE.Box3().setFromPoints(readCorners(net.geometry)).translate(center.clone().add(net.origin))
        })
        bounds.forEach((box, i) => assert.ok(bounds.slice(i + 1).every(other => !box.intersectsBox(other))))
    }
})

test('paper animation keeps one orthographic projection through scrubbing, assembly and replay', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
    camera.position.setFromSphericalCoords(2500, 1.29, -0.59)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const stage = new THREE.Group()
    const items = [[40, 28, 35], [21, 16, 20], [10, 7, 9], [6, 13, 16]].map((size, i) => {
        const mesh = new THREE.Object3D()
        stage.add(mesh)
        return {
            mesh, net: createFold(piece(size)),
            center: new THREE.Vector3(i * 10 - 15, (i % 2) * 16 - 8, i * 16 - 24),
            rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 0.34, i * 0.76, -0.3)),
        }
    })
    const setStage = createPaperStage(camera, stage, items)
    for (const [w, h] of [[640, 480], [320, 460]]) {
        setStage(1, w, h, true)
        const closeup = camera.projectionMatrix.clone()
        setStage(0.75, w, h)
        const wide = camera.projectionMatrix.clone()
        assert.ok(closeup.elements[0] > wide.elements[0])
        const frames = Array.from({ length: 101 }, (_, i) => i / 100)
        for (const t of [...frames, ...frames.reverse(), 1]) {
            setStage(t, w, h)
            assert.ok(camera.projectionMatrix.equals(wide), 'scale and center stay fixed at ' + t)
            stage.updateMatrixWorld()
            for (const { net, mesh } of items) {
                for (const vertex of readCorners(net.geometry)) {
                    const p = vertex.applyMatrix4(mesh.matrixWorld).project(camera)
                    assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1, 'piece fits at ' + t)
                }
            }
        }
        setStage(1, w, h, true)
        assert.ok(camera.projectionMatrix.equals(closeup))
    }
    setStage(0.3, 320, 460)
    camera.zoom = 1.75
    camera.updateProjectionMatrix()
    camera.position.x += 32
    camera.rotateY(0.4)
    const manual = camera.clone()
    for (const t of [0.45, 0.72, 1, 0]) {
        setStage(t, 320, 460)
        assert.ok(camera.projectionMatrix.equals(manual.projectionMatrix))
        assert.ok(camera.quaternion.equals(manual.quaternion))
        assert.ok(camera.position.equals(manual.position))
    }
})

test('boxes swapping places pass at different depths, then meet flush', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
    camera.position.z = 2500
    const stage = new THREE.Group()
    const items = [10, -10].map(x => {
        const mesh = new THREE.Object3D()
        stage.add(mesh)
        return { mesh, net: createFold(piece([20, 12, 8])), center: new THREE.Vector3(x, 0, 0), rotation: new THREE.Quaternion() }
    })
    const setStage = createPaperStage(camera, stage, items)
    const [a, b] = items.map(item => item.mesh.position)
    setStage(0.58, 900, 225)
    assert.ok(a.x < b.x)
    setStage(0.645, 900, 225)
    assert.ok(Math.abs(a.x - b.x) < 20 && Math.abs(a.y - b.y) < 12)
    assert.ok(Math.abs(a.z - b.z) >= 8)
    setStage(1, 900, 225)
    assert.ok(a.equals(items[0].center) && b.equals(items[1].center))
})

test('folding, turning, crossing and joining do not interpenetrate, including long thin parts', async () => {
    const { OBB } = await import('three/examples/jsm/math/OBB.js')
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.43, 1.18, -0.27))
    const blocks = []
    for (const z of [5.5, -5.5]) for (const x of [22, 11, 0, -11, -22]) {
        blocks.push({ size: [11, 7, 11], center: [x, 0, z] })
    }
    blocks.push({ size: [6, 64, 6], center: [30.5, 0, 0] }, { size: [76, 5, 8], center: [0, 34.5, 0] })
    for (const [w, h, yaw] of [[620, 460, -0.59], [360, 490, 2.7]]) {
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
        camera.position.setFromSphericalCoords(2500, 1.35, yaw)
        camera.lookAt(0, 0, 0)
        const stage = new THREE.Group()
        const items = blocks.map(({ size, center }) => {
            const mesh = new THREE.Object3D()
            stage.add(mesh)
            return { mesh, net: createFold(piece(size)), center: new THREE.Vector3(...center).applyQuaternion(rotation), rotation }
        })
        const setStage = createPaperStage(camera, stage, items)
        function verticesAt(t) {
            setStage(t, w, h)
            stage.updateMatrixWorld()
            return items.flatMap(({ mesh, net }) => readCorners(net.geometry).map(p => p.applyMatrix4(mesh.matrixWorld)))
        }
        for (const t of [0.5, 0.53, 0.56, 0.58, 0.71, 0.75]) {
            const before = verticesAt(t - 1e-8)
            const after = verticesAt(t + 1e-8)
            assert.ok(before.every((p, i) => p.distanceTo(after[i]) < 0.001), 'discontinuous transition at ' + t)
        }
        for (let frame = 0; frame <= 300; frame++) {
            setStage(frame / 300, w, h)
            stage.updateMatrixWorld()
            // Independent Three.js collision oracle. The oriented envelope also
            // covers every unclosed wall and glue tab during folding.
            const boxes = items.map(({ mesh, net }) => {
                const box = new OBB().fromBox3(net.geometry.boundingBox)
                box.halfSize.subScalar(1e-5).max(new THREE.Vector3())
                box.center.applyMatrix4(mesh.matrixWorld)
                box.rotation.setFromMatrix4(mesh.matrixWorld)
                return box
            })
            boxes.forEach((a, i) => {
                for (let j = 0; j < i; j++) {
                    assert.ok(!a.intersectsOBB(boxes[j]), 'intersection of ' + i + ' and ' + j + ' at frame ' + frame)
                }
            })
        }
    }
})

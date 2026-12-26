// Render the real, editable workshop models into a lightweight homepage asset.
// No WebGL context, animation loop or pet API request on a visitor's homepage.
import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const source = await build({
    stdin: {
        contents: `
            import * as THREE from 'three'
            import { createCompanion } from './packages/voxel-pet/src/exports/companion.js'
            globalThis.cover = { THREE, createCompanion }`,
        resolveDir: process.cwd(),
    },
    bundle: true, write: false,
})
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
    const page = await browser.newPage()
    await page.addScriptTag({ content: source.outputFiles[0].text })
    const webp = await page.evaluate(() => {
        const { THREE: T, createCompanion } = globalThis.cover
        const scene = new T.Scene()
        const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        renderer.setSize(1600, 900)
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = T.PCFShadowMap
        const camera = new T.PerspectiveCamera(32, 16 / 9, .01, 45)
        camera.position.set(0, .83, 2.73)
        camera.lookAt(0, .19, 0)
        scene.background = new T.Color('#91dbff')
        scene.fog = new T.FogExp2('#bfe4fa', .096)
        const key = new T.DirectionalLight('#fff3d6', 2.6)
        key.position.set(-3.6, 6, 3.5)
        key.castShadow = true
        key.shadow.mapSize.set(2048, 2048)
        Object.assign(key.shadow.camera, { top: 2.5, bottom: -2.5, left: -3.4, right: 3.4, near: .1, far: 16 })
        key.shadow.normalBias = .002
        scene.add(key, new T.HemisphereLight('#fffaff', '#ffefda', 1.7))
        const rim = new T.DirectionalLight('#b3faff', 1.4)
        rim.position.set(1, 1.4, -3)
        scene.add(rim)
        let seed = 64
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
        const pick = palette => palette[Math.floor(random() * palette.length)]
        const cubes = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial(), 6000)
        cubes.castShadow = cubes.receiveShadow = true
        let count = 0
        function box(x, y, z, w, h, d, color) {
            cubes.setMatrixAt(count, new T.Matrix4().makeScale(w, h, d).setPosition(x, y + h / 2, z))
            cubes.setColorAt(count++, new T.Color(color))
        }
        function flower(x, z) {
            const height = .08 + random() * .085
            box(x, 0, z, .019, height, .019, '#327238')
            box(x - .022, height * .35, z, .06, .026, .027, '#8ebd33')
            const color = pick(['#ff7b74', '#fff8e0', '#ffd143', '#fffdf9'])
            box(x, height, z, .087, .028, .035, color)
            box(x, height, z, .035, .028, .087, color)
            box(x, height + .027, z, .033, .022, .033, '#ed881d')
        }
        for (let i = -13; i <= 13; i++) for (let j = -14; j <= 10; j++) {
            const x = i * .18, z = j * .18
            const edge = Math.abs(x) > 1.05 || z < -.48 || z > .65
            box(x, -.25, z, .18, .25, .18, pick(['#8cc854', '#88be47', '#83ba46', '#8cc547']))
            if (edge && random() < .13) flower(x, z)
            else if (edge || random() < .25) {
                box(x + .01, 0, z + .03, .042, .007, .045, pick(['#669e31', '#b3d558']))
                if (edge) box(x + .04, 0, z, .022, .025 + random() * .055, .025, '#699d25')
            }
        }
        for (let i = -16; i <= 16; i++) {
            const h = .2 + Math.floor(random() * 4) * .24
            box(i * .43, -.5, -5 - random(), .55, h + .4, 2.1, pick(['#4d946d', '#67a755', '#76ac5a']))
            box(i * .62, -.5, -10, .65, 1.5 + Math.floor(random() * 4) * .38, 3, '#458ea2')
        }
        for (const [x, z, size] of [[-1.52,-1.1,1], [1.7,-1.45,1.15], [-.86,-2.35,.68], [2.5,-3.6,.75]]) {
            box(x, 0, z, .23 * size, .92 * size, .24 * size, '#88543d')
            for (let k = 0; k < 55; k++) {
                const u = Math.round(random() * 6 - 3), v = Math.round(random() * 4 - 2)
                box(x + u * .18 * size, (.66 + random() * .54) * size, z + v * .18 * size,
                    .36 * size, .27 * size, .36 * size,
                    pick(['#ffabb6', '#ff809b', '#ffd4db', '#ffb8d3']))
            }
        }
        for (let i = 0; i < 90; i++) {
            const x = random() * 3.7 - 1.85
            if (Math.abs(x) > .85) box(x, random() * 1.24, random() * 2 - 1.5, .035, .012, .025, '#ffced9')
        }
        cubes.count = count
        scene.add(cubes)
        for (const [species, config, x, z, angle, size] of [
            ['dog', { preset: 'corgi', accessory: 'bandana', accessoryColor: '#dc4536' }, -.57, -.06, .63, 1.48],
            ['cat', { preset: 'calico', accessory: 'bell', accessoryColor: '#308d9a' }, .55, -.13, -.59, 1.23],
        ]) {
            const pet = createCompanion(species, config)
            pet.root.scale.multiplyScalar(size)
            pet.root.position.set(x, 0, z)
            pet.root.rotation.y = angle
            pet.update(.36, 0)
            scene.add(pet.root)
        }
        renderer.render(scene, camera)
        return renderer.domElement.toDataURL('image/webp', .92)
    })
    await writeFile('public/images/home_carousel_pet.webp', Buffer.from(webp.split(',')[1], 'base64'))
} finally { await browser.close() }

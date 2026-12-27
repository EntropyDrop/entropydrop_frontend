// Run from the frontend root with node scripts/render-pet-examples.mjs.
// Cat and Shiba photos are existing article assets. The Aussie photo is
// PxHere, CC0 (https://commons.wikimedia.org/wiki/File:Australian_Shepherd_in_snow.jpg).
import { writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const source = await build({
    stdin: {
        contents: `
            import * as T from 'three'
            import { buildCat, buildCatAnimations, disposeCat } from '@entropydrop/voxel-pet/cat'
            import { buildDog, buildDogAnimations, disposeDog } from '@entropydrop/voxel-pet/dog'
            import { designs } from './scripts/pet-photo-designs.mjs'
            globalThis.workshop = { T, designs, buildCat, buildCatAnimations, disposeCat,
                buildDog, buildDogAnimations, disposeDog }`,
        resolveDir: process.cwd(),
    },
    bundle: true, write: false,
})

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
    const page = await browser.newPage()
    await page.addScriptTag({ content: source.outputFiles[0].text })
    const images = await page.evaluate(() => {
        const { T, designs, buildCat, buildCatAnimations, disposeCat,
            buildDog, buildDogAnimations, disposeDog } = globalThis.workshop
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
        renderer.setSize(600, 600)
        const scene = new T.Scene()
        const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 30)
        const key = new T.DirectionalLight('#fff3e5', 2.3)
        key.position.set(-3.4, 5.1, 4)
        const rim = new T.DirectionalLight('#dcecff', 1.4)
        rim.position.set(1.4, 2.7, -3)
        const fill = new T.DirectionalLight('#fffbf4', .33)
        fill.position.set(3, .75, 2.5)
        scene.add(key, rim, fill, new T.HemisphereLight('#fcfdff', '#ffede4', 1.65))
        const output = {}
        for (const design of designs) {
            const cat = design.preset === 'ragdoll'
            for (const [view, pose, angle, tilt, time] of [
                ['front', 'sit', .24, .12, .21],
                ['angled', 'sit', .52, .23, .21],
                ['stand', 'idle', .62, .26, .11],
            ]) {
                const model = cat ? buildCat(design) : buildDog(design)
                const clip = (cat ? buildCatAnimations : buildDogAnimations)(model, pose)[pose]
                const mixer = new T.AnimationMixer(model)
                mixer.clipAction(clip).play()
                mixer.setTime(time * clip.duration)
                scene.add(model)
                camera.position.set(Math.sin(angle) * 8, Math.tan(tilt) * 8, Math.cos(angle) * 8)
                camera.lookAt(0, 0, 0)
                camera.updateMatrixWorld()
                model.updateMatrixWorld(true)
                // Frame the posed silhouette in camera space, including the tail.
                const bounds = new T.Box3()
                const vertex = new T.Vector3()
                model.traverseVisible(mesh => {
                    if (!mesh.isMesh || !mesh.material.visible) return
                    const matrix = new T.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
                    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
                        bounds.expandByPoint(mesh.getVertexPosition(i, vertex).applyMatrix4(matrix))
                    }
                })
                const center = bounds.getCenter(new T.Vector3())
                const size = bounds.getSize(new T.Vector3())
                const radius = Math.max(size.x, size.y) * .505
                camera.left = center.x - radius
                camera.right = center.x + radius
                camera.top = center.y + radius
                camera.bottom = center.y - radius
                camera.updateProjectionMatrix()
                renderer.render(scene, camera)
                output[design.preset + '-' + view] = renderer.domElement.toDataURL('image/webp', .94)
                mixer.stopAllAction()
                scene.remove(model)
                if (cat) disposeCat(model)
                else disposeDog(model)
            }
        }
        renderer.dispose()
        return output
    })
    for (const [name, url] of Object.entries(images)) {
        await writeFile('public/images/pet-examples/' + name + '.webp', Buffer.from(url.split(',')[1], 'base64'))
    }
} finally { await browser.close() }

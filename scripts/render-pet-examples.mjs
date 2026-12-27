// Run from the frontend root with node scripts/render-pet-examples.mjs.
// Render the Photo to Pet fallbacks and the two Create by hand cards.
import { mkdir, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const source = await build({
    stdin: {
        contents: `
            import * as T from 'three'
            import { presetCat, buildCat, buildCatAnimations, disposeCat } from '@entropydrop/voxel-pet/cat'
            import { presetDog, buildDog, buildDogAnimations, disposeDog } from '@entropydrop/voxel-pet/dog'
            import { createExpressionOverlay } from '@entropydrop/voxel-pet/workshop'
            import { designs } from './src/pages/petLibrary/photoDesigns.ts'
            globalThis.workshop = { T, designs, presetCat, buildCat, buildCatAnimations, disposeCat,
                presetDog, buildDog, buildDogAnimations, disposeDog, createExpressionOverlay }`,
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
        const { T, designs, presetCat, buildCat, buildCatAnimations, disposeCat,
            presetDog, buildDog, buildDogAnimations, disposeDog, createExpressionOverlay } = globalThis.workshop
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
        const studio = new T.Scene()
        const warmStudio = new T.Scene()
        const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 30)
        function light(color, intensity, x, y, z) {
            const source = new T.DirectionalLight(color, intensity)
            source.position.set(x, y, z)
            return source
        }
        studio.add(light('#fff3e5', 2.3, -3.4, 5.1, 4), light('#dcecff', 1.4, 1.4, 2.7, -3),
            light('#fffbf4', .33, 3, .75, 2.5), new T.HemisphereLight('#fcfdff', '#ffede4', 1.65))
        warmStudio.add(light('#fff5ea', 2.07, 1.3, 4.8, 4), light('#ffe2ab', 2.3, 1.2, 3.2, -4),
            light('#ddecff', .58, -3, 1.1, 2), new T.HemisphereLight('#f4f7ff', '#fff0e9', 1.57))
        const output = {}
        const views = [
            ['front', 'sit', .24, .12, .21],
        ]
        const corgi = {
            ...presetDog('corgi'), coat: '#de7733', accent: '#fff9ef', muzzle: 'short', legScale: 90,
            accessory: 'bandana', accessoryColor: '#0b9589',
        }
        // The dog looks right and the tabby looks left, into the center of the pair.
        const subjects = [
            ...Object.values(designs).map(design => ({ design, cat: design.preset === 'ragdoll', poses: views })),
            { design: corgi, cat: false, poses: [['card', 'happy', -.61, .31, .47]] },
            { design: presetCat('orange-tabby'), cat: true, poses: [['card', 'idle', .56, .23, .2]] },
        ]
        // Leave the background transparent for the species-specific card tint.
        function withShadow(pet, width, height, jumping, span) {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'
            ctx.save()
            ctx.translate(width / 2, jumping ? height * .905 : 345)
            ctx.scale(jumping ? span * .61 : 215, jumping ? 23 : 32)
            const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
            if (jumping) {
                shade.addColorStop(0, 'rgba(65,36,27,.21)')
                shade.addColorStop(.56, 'rgba(73,45,32,.1218)')
                shade.addColorStop(1, 'rgba(65,40,27,0)')
            } else {
                shade.addColorStop(0, '#31241760')
                shade.addColorStop(1, '#31241700')
            }
            ctx.fillStyle = shade
            ctx.fillRect(-1, -1, 2, 2)
            ctx.restore()
            ctx.drawImage(pet, 0, 0, width, height)
            return canvas
        }
        for (const { design, cat, poses } of subjects) {
            for (const [view, pose, angle, tilt, time] of poses) {
                const card = view === 'card'
                const jumping = card && pose === 'happy'
                const scene = jumping ? warmStudio : studio
                const [width, height] = card ? [608, 400] : [600, 600]
                const aspect = width / height
                const samples = jumping ? 2 : 1
                renderer.setSize(width * samples, height * samples)
                const model = cat ? buildCat(design) : buildDog(design)
                const clip = (cat ? buildCatAnimations : buildDogAnimations)(model, pose)[pose]
                const mixer = new T.AnimationMixer(model)
                mixer.clipAction(clip).play()
                mixer.setTime(time * clip.duration)
                scene.add(model)
                const face = jumping ? createExpressionOverlay(model, { petKind: 'dog', options: design }) : null
                if (face) scene.add(face.group)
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
                const radius = Math.max(size.x / aspect, size.y) * (jumping ? .5 / .795 : card ? .615 : .505)
                if (card) center.y -= (jumping ? .095 : .03) * radius
                camera.far = jumping ? 40 : 30
                camera.left = center.x - radius * aspect
                camera.right = center.x + radius * aspect
                camera.top = center.y + radius
                camera.bottom = center.y - radius
                camera.updateProjectionMatrix()
                face?.setMode('happy')
                face?.update(0, pose, {}, camera)
                renderer.render(scene, camera)
                const name = card ? 'pet-starters/' + design.preset : 'pet-examples/' + design.preset + '-' + view
                const span = size.x / (2 * radius) * height
                const image = card ? withShadow(renderer.domElement, width, height, jumping, span) : renderer.domElement
                output[name] = image.toDataURL('image/webp', jumping ? .97 : .94)
                mixer.stopAllAction()
                scene.remove(model)
                if (face) {
                    scene.remove(face.group)
                    face.dispose()
                }
                if (cat) disposeCat(model)
                else disposeDog(model)
            }
        }
        renderer.dispose()
        return output
    })
    await mkdir('public/images/pet-starters', { recursive: true })
    for (const [name, url] of Object.entries(images)) {
        await writeFile('public/images/' + name + '.webp', Buffer.from(url.split(',')[1], 'base64'))
    }
} finally { await browser.close() }

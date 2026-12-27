// From the frontend root: node scripts/render-pet-cover.mjs
// Both homepage slots use the finished WebP. The models and reference photos
// are only loaded here, with no WebGL or pet requests on the page.
import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const source = await build({
    stdin: {
        contents: `
            import * as T from 'three'
            import { buildCat, buildCatAnimations } from '@entropydrop/voxel-pet/cat'
            import { buildDog, buildDogAnimations } from '@entropydrop/voxel-pet/dog'
            import { designs } from './scripts/pet-photo-designs.mjs'
            globalThis.cover = { T, designs, buildCat, buildCatAnimations, buildDog, buildDogAnimations }`,
        resolveDir: process.cwd(),
    },
    bundle: true, write: false,
})
const assets = await Promise.all([
    'public/articles/images/dog_original.webp',
    'public/articles/images/cat_original.webp',
].map(async file => 'data:image/webp;base64,' + await readFile(file, 'base64')))

async function render(urls) {
    const { T, designs, buildCat, buildCatAnimations, buildDog, buildDogAnimations } = globalThis.cover
    const [dog, cat] = await Promise.all(urls.map(async url => {
        const image = new Image()
        image.src = url
        await image.decode()
        return image
    }))
    const width = 1600, height = 900
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    // Light behind the black Shiba, deeper teal behind the white Ragdoll.
    const backdrop = ctx.createLinearGradient(0, 0, width, height)
    backdrop.addColorStop(0, '#b7efe0')
    backdrop.addColorStop(1, '#49b2ba')
    ctx.fillStyle = backdrop
    ctx.fillRect(0, 0, width, height)

    // Stage the pair above the carousel's desktop caption. The shadows
    // can extend into the bottom of the frame, but keep both faces high.
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(width * 2, height * 2)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    const scene = new T.Scene()
    const floorY = 597, pitch = .165
    const camera = new T.OrthographicCamera(-width / 2, width / 2, floorY, floorY - height, 1, 6000)
    camera.position.set(0, Math.tan(pitch) * 3000, 3000)
    camera.lookAt(0, 0, 0)
    const sun = new T.DirectionalLight('#ffefd9', 3.2)
    sun.position.set(-620, 2200, -620)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -1180, right: 1180, top: 1180, bottom: -1180, near: 10, far: 5000 })
    sun.shadow.normalBias = 1.2
    sun.shadow.radius = 4
    const front = new T.DirectionalLight('#fff3e7', 2.3)
    front.position.set(-2.4, 2.8, 4.5)
    const fill = new T.DirectionalLight('#afdfff', 1.25)
    fill.position.set(4, 2, -.6)
    scene.add(sun, front, fill, new T.HemisphereLight('#e2f3ff', '#ffe4d1', 1.38))

    function portrait(preset, buildModel, animations, pose, time, yaw, x, size) {
        const model = buildModel(designs.find(pet => pet.preset === preset))
        const clip = animations(model, pose)[pose]
        const mixer = new T.AnimationMixer(model)
        mixer.clipAction(clip).play()
        mixer.setTime(clip.duration * time)
        const group = new T.Group()
        group.add(model)
        group.rotation.y = yaw
        const box = new T.Box3().setFromObject(group, true)
        const center = box.getCenter(new T.Vector3())
        const scale = size / (box.max.y - box.min.y)
        group.scale.setScalar(scale)
        group.position.set(x - width / 2 - center.x * scale, -box.min.y * scale, -center.z * scale)
        scene.add(group)

        // Soft contact under the paws without a visible floor or horizon.
        ctx.save()
        ctx.translate(x, floorY + 7)
        ctx.scale((box.max.x - box.min.x) * scale * .68, 55)
        const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
        shade.addColorStop(0, '#0e414b99')
        shade.addColorStop(.54, '#0e414b50')
        shade.addColorStop(1, '#0e414b00')
        ctx.fillStyle = shade
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
    }
    portrait('shiba', buildDog, buildDogAnimations, 'shake', .32, .19, 585, 525)
    portrait('ragdoll', buildCat, buildCatAnimations, 'bat', .32, -.32, 1020, 490)
    renderer.render(scene, camera)
    ctx.drawImage(renderer.domElement, 0, 0, width, height)
    renderer.dispose()

    // Instant prints and the small pixel motifs have no baked-in language.
    function print(photo, x, y, tilt, tape) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(tilt)
        ctx.shadowColor = '#12384845'
        ctx.shadowOffsetY = 12
        ctx.shadowBlur = 26
        ctx.fillStyle = '#ece4d5'
        ctx.fillRect(-134, -141, 268, 303)
        ctx.shadowColor = 'transparent'
        ctx.fillStyle = '#fffdf6'
        ctx.fillRect(-134, -145, 268, 302)
        ctx.drawImage(photo, -122, -133, 244, 244)
        ctx.translate(0, -145)
        ctx.rotate(-tilt * .34)
        ctx.fillStyle = tape
        ctx.fillRect(-53, -15, 106, 32)
        ctx.restore()
    }
    print(dog, 197, 346, -.14, '#ffce62ed')
    print(cat, 1402, 350, .14, '#ff94a5ed')

    function pixels(rows, x, y, unit, palette) {
        for (const [symbol, color] of Object.entries(palette)) {
            ctx.beginPath()
            rows.forEach((row, j) => {
                for (let i = 0; i < row.length; i++) {
                    if (row[i] === symbol) {
                        ctx.rect(x + (i - row.length / 2) * unit, y + (j - rows.length / 2) * unit, unit, unit)
                    }
                }
            })
            ctx.fillStyle = color
            ctx.fill()
        }
    }
    const heart = [
        '.ddd...ddd.', 'drrrdddrrod', 'drwwrrrrrod', 'drwrrrrrrod', 'dorrrrrrrod',
        '.dorrrrrod.', '..dorrrod..', '...dorod...', '....dod....', '.....d.....',
    ]
    pixels(heart, 812, 110, 10, { d: '#991d3d', o: '#d92247', r: '#ff485e', w: '#fffadf' })
    const arrow = ['....w...', '....ww..', '....www.', 'wwwwwwww', 'wwwwwwww', '....www.', '....ww..', '....w...']
    for (const [x, y, sign] of [[380, 275, 1], [1178, 275, -1]]) {
        ctx.save()
        ctx.translate(x, y)
        ctx.scale(sign, 1)
        pixels(arrow, 0, 6, 10, { w: '#24868d' })
        pixels(arrow, 0, 0, 10, { w: '#fffef0' })
        ctx.restore()
    }
    return canvas.toDataURL('image/webp', .86)
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
    const page = await browser.newPage()
    await page.addScriptTag({ content: source.outputFiles[0].text })
    const webp = await page.evaluate(render, assets)
    await writeFile('public/images/home_carousel_pet.webp', Buffer.from(webp.split(',')[1], 'base64'))
} finally { await browser.close() }

// Exercise the actual production files with only local routes and fake native dialogs.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, MeshBasicMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const { species } = JSON.parse(await readFile('dist/manifest.json', 'utf8'))
assert.deepEqual(Object.values(species).map(v => [v.presets.length, v.motions.length]), [[24,26],[12,16]])
assert.ok(species.dog.motions.includes('hug'))
assert.ok(species.cat.motions.includes('shake'))

async function exportGlb(page, filename, kind) {
    const start = await page.evaluate(() => window.events.length)
    await page.click('.pet-header .pet-primary')
    const reply = await page.waitForFunction(i => window.events.slice(i).find(x => x.type === 'exportFile'), start)
    const event = await reply.jsonValue()
    assert.equal(event.filename, filename)
    const bytes = Buffer.from(event.base64, 'base64')
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    assert.equal(bytes.readUInt32LE(4), 2)
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    assert.equal(bytes.toString('ascii', 16, 20), 'JSON')
    const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    assert.equal(model.animations.length, species[kind].motions.length)
    assert.ok(model.images.length && model.images.every(image => Number.isInteger(image.bufferView) && !image.uri))
    assert.ok(model.buffers.every(buffer => !buffer.uri))
    return { scale: model.nodes[0].scale, bytes }
}

async function checkGroom(bytes) {
    // Replay the exported rig in Node without browser-only image decoding.
    const loader = new GLTFLoader().register(() => ({
        name: 'rig-only',
        loadMaterial: async () => new MeshBasicMaterial(),
    }))
    const { scene, animations } = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
    )
    assert.equal(scene.getObjectByName('HeadRig').scale.x, 1.1)
    assert.ok(scene.getObjectByName('Cheek_L'))
    assert.deepEqual(animations.map(clip => clip.name.toLowerCase()).sort(), [...species.cat.motions].sort())
    const clip = animations.find(clip => clip.name === 'Groom')
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(clip).play()
    mixer.setTime(0)
    scene.updateMatrixWorld(true)
    const held = ['ElbowL', 'WristL', 'Front_leg_L'].map(name => {
        const part = scene.getObjectByName(name)
        assert.ok(part, `Missing ${name} in the exported cat`)
        return { part, rest: part.matrixWorld.clone() }
    })
    const nose = scene.getObjectByName('Muzzle')
    const start = nose.getWorldPosition(new Vector3())
    let travel = 0
    for (let frame = 1; frame <= 61; frame++) {
        mixer.setTime(clip.duration * frame / 61)
        scene.updateMatrixWorld(true)
        for (const { part, rest } of held) {
            assert.ok(part.matrixWorld.elements.every((x, i) => Math.abs(x - rest.elements[i]) < 1e-6),
                `Groom moved ${part.name} at frame ${frame}`)
        }
        travel = Math.max(travel, nose.getWorldPosition(new Vector3()).distanceTo(start))
    }
    assert.ok(travel > scene.getObjectByName('VoxelCat').scale.y, 'Groom should move the head past the raised paw')
}

async function checkPhotoCoat(page) {
    const savedDog = () => page.evaluate(() =>
        JSON.parse(window.events.findLast(x => x.type === 'save' && x.species === 'dog').json))
    await page.locator('.pet-tab').nth(1).click()
    await page.locator('.pet-paint summary').click()
    await page.locator('.pet-paint-grid button').first().click()
    const painted = await savedDog()
    assert.equal(painted.markingMap.face[0], '1.....')
    assert.equal(painted.legScale, 125)

    // Sample a synthetic local image. Use the pointer for the eyes and keyboard for the nose.
    await page.click('.pet-photo-open')
    const dialog = page.locator('dialog.pet-photo')
    const image = await page.evaluate(() => {
        const c = document.createElement('canvas')
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#754831'
        ctx.fillRect(0, 0, c.width, c.height)
        return c.toDataURL().split(',')[1]
    })
    await dialog.locator('input').setInputFiles({
        name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
    })
    const board = dialog.locator('.pet-photo-board')
    const { width, height } = await board.boundingBox()
    for (const x of [0.38, 0.62]) {
        await board.click({ position: { x: width * x, y: height * 0.35 } })
    }
    for (let i = 0; i < 3; i++) await board.press('Shift+ArrowLeft')
    for (let i = 0; i < 8; i++) await board.press('Shift+ArrowDown')
    await board.press('Enter')
    assert.equal(await dialog.locator('.pet-photo-pin').count(), 3)
    await page.keyboard.press('Control+z')
    assert.deepEqual(await savedDog(), painted, 'dialog shortcuts must not undo model changes')
    await dialog.locator('.pet-primary').press('Enter')
    await dialog.waitFor({ state: 'hidden' })
    const sampled = await savedDog()
    assert.notEqual(sampled.coat, painted.coat)
    assert.equal(sampled.legScale, painted.legScale)
    assert.equal(sampled.markingMap.face[0][0], '1')
    assert.equal(sampled.marks.paint1, painted.marks.paint1)
    await page.keyboard.press('Control+z')
    assert.deepEqual(await savedDog(), painted)
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
    const errors = []
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
    page.setDefaultTimeout(12000)
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    await page.route('**/*', async route => {
        const { origin, pathname } = new URL(route.request().url())
        if (origin !== 'https://app.local') { errors.push(origin); return route.abort() }
        return route.fulfill({ path: 'dist' + pathname })
    })
    await page.addInitScript(() => {
        window.events = []
        window.VoxelPetAndroid = { postMessage(text) {
            const message = JSON.parse(text)
            window.events.push(message)
            const { id, type } = message
            const snapshot = { version: 1, epoch: 1, species: 'dog', dog: '{"preset":"corgi","legScale":125}', cat: '' }
            window.voxelPetReply(id, type === 'ready' ? snapshot : 'saved')
        } }
        window.voxelPetDesktop = {
            subscribe(fn) { window.onPet = fn },
            postMessage(data) { if (data.type === 'petProjection') window.projection = data },
        }
    })
    await page.goto('https://app.local/editor.html')
    await page.waitForSelector('.pet-workshop canvas')
    assert.equal(await page.title(), 'EntropyDrop Pets')
    assert.equal(await page.locator('.pet-header h1').textContent(), 'Pets')
    await page.click('.pet-species a:last-child')
    await page.waitForFunction(() => window.events.some(x => x.type === 'save' && x.species === 'cat'))
    assert.equal(await page.locator('.pet-header h1').textContent(), 'Pets')
    await page.locator('input[name$="-head"][value="wide"] + label').click()
    await page.locator('input[name$="-cheeks"][value="full"] + label').click()
    await page.waitForFunction(() => {
        const cat = JSON.parse(window.events.findLast(x => x.type === 'save' && x.species === 'cat').json)
        return cat.head === 'wide' && cat.cheeks === 'full' && cat.nose === 'auto'
    })
    await page.click('.pet-files button:last-child')
    await page.waitForFunction(() => window.events.some(x => x.filename === 'voxelcat-orange-tabby.json'))
    await page.locator('.pet-motion-strip button[value="groom"]').click()
    await checkGroom((await exportGlb(page, 'voxelcat-orange-tabby.glb', 'cat')).bytes)
    for (const [width, height] of [[320, 620], [844, 390], [1280, 800], [390, 844]]) {
        await page.setViewportSize({ width, height })
        assert.ok(await page.locator('.pet-species a[aria-current=page][href="/pet/cat"]').isVisible(), 'cat tab at ' + width)
        assert.ok(await page.evaluate(() => {
            const workshop = document.querySelector('.pet-workshop')
            return workshop.scrollWidth <= workshop.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
        }), 'overflow at ' + width)
    }
    await page.click('.pet-species a:first-child')
    await page.locator('.pet-motion-strip button[value="hug"]').click()
    assert.equal(await page.locator('.pet-motion-strip button[value="hug"]').getAttribute('aria-pressed'), 'true')
    const legacyScale = page.locator('input[id$="-legacy-scale"]')
    await legacyScale.waitFor()
    assert.equal(await legacyScale.isChecked(), false)
    const { scale: normal } = await exportGlb(page, 'voxelpup-corgi.glb', 'dog')
    await legacyScale.check()
    const { scale: legacy } = await exportGlb(page, 'voxelpup-corgi.glb', 'dog')
    assert.ok(legacy.every((scale, i) => Math.abs(scale / normal[i] - 3) < 1e-5))
    await checkPhotoCoat(page)
    await page.goto('https://app.local/pet.html')
    assert.equal(await page.title(), 'EntropyDrop Pets')
    assert.match(await page.locator('#pet-canvas').getAttribute('aria-label'), /^EntropyDrop Pets /)
    await page.waitForFunction(() => window.projection?.contacts?.length === 3)
    await page.evaluate(() => {
        window.projection = null
        window.onPet({ type: 'pet', species: 'cat', json: '{"preset":"siamese"}' })
        window.onPet({ type: 'motion', motion: 'groom' })
    })
    await page.waitForFunction(() => window.projection?.contacts?.every(p => p?.length === 2) && window.projection.contacts.length === 3)
    assert.deepEqual(errors, [])
    console.log('PASS offline workshop, mobile layouts, both bridges, photo coat and undo, cat JSON, GLB grooming and dog scale, dog and cat projections')
} finally {
    await browser.close()
}

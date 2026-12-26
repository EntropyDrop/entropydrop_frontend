// Exercise the real app router, WebGL stage and downloads without a backend or private fixtures.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { AnimationMixer, MeshBasicMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createServer, preview } from 'vite'
import { ANIMATION_OPTIONS as dogOptions, presetDog } from '@entropydrop/voxel-pet/dog'
import { ANIMATION_OPTIONS as catOptions, presetCat } from '@entropydrop/voxel-pet/cat'
import { EXPRESSION_OPTIONS } from '@entropydrop/voxel-pet/workshop'

const motionIds = options => options.map(([id]) => id).filter(id => id !== 'none').sort()
const catMotions = motionIds(catOptions)
const dogMotions = motionIds(dogOptions)

// Reopen the browser's download. An older build can have the same number of
// clips while still moving the raised paw on every pass of the wash cycle.
async function checkGroom(bytes) {
    // Skip browser-only image decoding in Node. inspectModel checks embedded textures.
    const loader = new GLTFLoader().register(() => ({
        name: 'rig-only',
        loadMaterial: async () => new MeshBasicMaterial(),
    }))
    const { scene, animations } = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
    )
    assert.deepEqual(animations.map(clip => clip.name.toLowerCase()).sort(), catMotions)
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

const built = process.argv.includes('--preview')
const address = { host: '127.0.0.1', port: 0, open: false }
const server = built
    ? await preview({ preview: address, logLevel: 'error' })
    : await createServer({ server: address, cacheDir: 'node_modules/.vite-pet-check', logLevel: 'error' })

async function check(page, origin) {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
        const url = route.request().url()
        if (url.startsWith(origin + '/')) return route.continue()
        if (url.startsWith('https://accounts.google.com/gsi/client')) {
            return route.fulfill({
                contentType: 'application/javascript',
                body: 'window.google={accounts:{id:{initialize(){},renderButton(){},cancel(){}}}}',
            })
        }
        return route.abort()
    })
    await page.addInitScript(() => {
        localStorage.setItem('lang', 'en')
        localStorage.setItem('isAuto', 'false')
    })

    const editor = kind => page.locator(`.pet-header a[aria-current="page"][href="/pet/${kind}"]`).waitFor({ state: 'attached' })
    const motion = page.locator('.pet-motion-row select').first()
    const expression = page.locator('.pet-motion-row select').last()
    const quick = page.locator('.pet-motion-row').first().getByRole('button')
    async function checkEditor(motions) {
        const options = picker => picker.evaluate(el => Array.from(el.options, option => option.value).sort())
        assert.deepEqual(await options(motion), motions)
        assert.deepEqual(await options(expression), EXPRESSION_OPTIONS.map(([id]) => id).sort())
        assert.equal(await quick.count(), 3)
        assert.equal(await page.locator('[data-preset], .pet-face-btn, .pet-presets-section, .pet-inspector a[href="/space/intro"]').count(), 0)
        assert.doesNotMatch(await page.locator('.pet-workbench').innerText(), /Still|Face Close-Up|Drag to orbit|Ready for EntropyDrop Space|Expressions are preview only/)
        assert.equal(await motion.inputValue(), 'idle')
        assert.equal(await quick.first().getAttribute('aria-pressed'), 'false', 'reduced motion stops autoplay')
        await quick.first().click()
        assert.equal(await quick.first().getAttribute('aria-pressed'), 'true')
        await quick.first().click()
        assert.equal(await quick.first().getAttribute('aria-pressed'), 'false')
    }
    const canvas = page.locator('.pet-stage-canvas')
    const storage = (species = 'dog') => page.evaluate(
        key => JSON.parse(localStorage.getItem(`voxelPet.${key}.v1`)), species,
    )
    const save = page.locator('.pet-files button').last()
    const open = data => page.locator('.pet-files input').setInputFiles({
        name: 'pet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    })
    async function openSavedDog(dog) {
        await open(dog)
        await page.waitForFunction(id => JSON.parse(localStorage.getItem('voxelPet.dog.v1'))?.preset === id, dog.preset)
    }
    async function download(button, name) {
        const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
        assert.equal(file.suggestedFilename(), name)
        assert.equal(await file.failure(), null)
        return readFile(await file.path())
    }
    async function inspectModel(name, clips) {
        const bytes = await download(page.locator('.pet-header .pet-primary'), name)
        assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
        assert.equal(bytes.readUInt32LE(4), 2)
        assert.equal(bytes.readUInt32LE(8), bytes.length)
        assert.equal(bytes.toString('ascii', 16, 20), 'JSON')
        const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
        assert.equal(model.animations.length, clips)
        assert.ok(model.images.length && model.images.every(image => Number.isInteger(image.bufferView) && !image.uri))
        assert.ok(model.buffers.every(buffer => !buffer.uri))
        return { scale: model.nodes[0].scale, bytes }
    }

    await page.goto(origin + '/pet?species=cat&ref=check#workshop')
    await editor('cat')
    await page.waitForFunction(() => document.querySelector('.pet-stage-canvas')?.width > 300)
    assert.equal(page.url(), origin + '/pet/cat?species=cat&ref=check#workshop')
    await checkEditor(catMotions)
    await open(presetCat('siamese'))
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('voxelPet.cat.v1'))?.preset === 'siamese')
    await quick.last().click()
    assert.equal(await motion.inputValue(), 'groom')
    assert.equal(await quick.last().getAttribute('aria-pressed'), 'true')
    const exportedCat = await inspectModel('voxelcat-siamese.glb', catMotions.length)
    await checkGroom(exportedCat.bytes)
    await motion.selectOption('roll')
    await expression.selectOption('wink')
    const cat = JSON.parse(await download(save, 'voxelcat-siamese.json'))
    assert.deepEqual(cat, await storage('cat'))

    const catContext = await canvas.evaluateHandle(el => el.getContext('webgl2'))
    const dog = { ...presetDog('shiba'), legScale: 125, marks: { brows: '#dbad63' } }
    await openSavedDog(dog)
    await editor('dog')
    assert.equal(page.url(), origin + '/pet/dog')
    assert.deepEqual(await storage(), dog)
    assert.ok(await catContext.evaluate(gl => gl.isContextLost()), 'detached canvas should release its WebGL context')
    await catContext.dispose()
    await checkEditor(dogMotions)
    await page.locator('.pet-tab').first().focus()
    await page.keyboard.press('ArrowRight')
    await page.locator('.pet-paint summary').click()
    const cells = page.locator('.pet-paint-grid button')
    assert.equal(await cells.count(), 30)
    assert.ok(await cells.nth(12).isDisabled())
    await cells.first().click()
    const painted = await storage()
    assert.equal(painted.markingMap.face[0], '1.....')

    // Place the eyes by pointer, then locate the nose using the keyboard.
    await page.locator('.pet-photo-open').click()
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
    assert.deepEqual(await storage(), painted, 'dialog shortcuts must not undo model changes')
    await dialog.locator('.pet-primary').press('Enter')
    await dialog.waitFor({ state: 'hidden' })
    const sampled = await storage()
    assert.notEqual(sampled.coat, dog.coat)
    assert.equal(sampled.legScale, dog.legScale)
    assert.equal(sampled.markingMap.face[0][0], '1')
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), painted)
    await page.locator('.pet-paint summary').click()

    // A continuous picker interaction becomes exactly one undo step.
    await page.locator('input[id$="-coat-custom"]').evaluate(input => {
        for (const value of ['#660000', '#661111', '#663322']) {
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const edited = { ...painted, coat: '#663322' }
    assert.deepEqual(await storage(), edited)
    const saved = JSON.parse(await download(save, 'voxelpup-shiba.json'))
    assert.deepEqual(saved, edited)
    await open({ ...dog, markingMap: { face: ['?'] } })
    await page.getByText(/64 KB/).waitFor()
    assert.deepEqual(await storage(), edited)
    const { scale: normal } = await inspectModel('voxelpup-shiba.glb', dogMotions.length)
    await page.locator('input[id$="-legacy-scale"]').check()
    const { scale: legacy } = await inspectModel('voxelpup-shiba.glb', dogMotions.length)
    assert.ok(legacy.every((scale, i) => Math.abs(scale / normal[i] - 3) < 1e-5))

    await open(cat)
    await editor('cat')
    assert.equal(await motion.inputValue(), 'roll')
    assert.equal(await expression.inputValue(), 'wink')
    await page.goBack()
    await editor('dog')
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), painted)
    await page.keyboard.press('Control+Shift+z')
    assert.deepEqual(await storage(), edited)
    await openSavedDog(presetDog('corgi'))
    await open(saved)
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('voxelPet.dog.v1')).coat === '#663322')
    await page.setViewportSize({ width: 375, height: 744 })
    await page.reload()
    await editor('dog')
    assert.deepEqual(await storage(), edited)
    await page.evaluate(() => document.fonts.ready)
    const layout = await page.locator('.pet-workshop').evaluate(el => ({
        scroll: el.scrollTop, overflow: el.scrollWidth - el.clientWidth,
        width: el.querySelector('.pet-choice-label').getBoundingClientRect().width,
    }))
    assert.equal(layout.scroll, 0)
    assert.equal(layout.overflow, 0)
    assert.ok(layout.width >= 44)
    assert.ok(await canvas.evaluate(el => Boolean(el.getContext('webgl2'))))

    // The toolbar stays available above the inspector on small screens.
    await page.locator('.pet-tab').last().click()
    await page.locator('.pet-tabpanel:not([hidden]) input:not(:checked) + .pet-choice-label').first().click()
    await page.locator('.pet-stage .pet-history button').first().click()
    assert.deepEqual(await storage(), edited)

    // Change the model while the GPU context is actually unavailable.
    const loss = await canvas.evaluateHandle(el => el.getContext('webgl2').getExtension('WEBGL_lose_context'))
    await loss.evaluate(extension => extension.loseContext())
    await page.locator('.pet-stage [role=alert]').waitFor()
    assert.ok(await motion.isDisabled())
    await openSavedDog(presetDog('corgi'))
    assert.equal((await storage()).preset, 'corgi')
    await loss.evaluate(extension => extension.restoreContext())
    await page.locator('.pet-stage [role=alert]').waitFor({ state: 'hidden' })
    assert.equal(await canvas.evaluate(el => el.getContext('webgl2').isContextLost()), false)
    await loss.dispose()
    assert.ok(await motion.isEnabled())
    assert.equal((await storage()).preset, 'corgi')
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), edited)

    // A blocked browser save must leave editing and explicit downloads usable.
    await page.evaluate(() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('voxelPet.')) throw new DOMException('Storage full', 'QuotaExceededError')
            return write.call(this, key, value)
        }
    })
    await open(presetDog('corgi'))
    await page.getByRole('alert').filter({ hasText: /Save JSON/ }).waitFor()
    assert.deepEqual(await storage(), edited)
    assert.equal(JSON.parse(await download(save, 'voxelpup-corgi.json')).preset, 'corgi')

    // Verify that the actual application still works on a non-WebGL device.
    await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === 'webgl2' ? null : getContext.call(this, type, ...args)
        }
    })
    await page.reload()
    await page.locator('.pet-stage [role=alert]').waitFor()
    assert.ok(await motion.isDisabled())
    await openSavedDog(presetDog('corgi'))
    await inspectModel('voxelpup-corgi.glb', dogMotions.length)
    assert.deepEqual(errors, [])
    console.log('Passed routes, motion and expression menus, editing, sampling, undo, JSON, GLB grooming, mobile, storage and WebGL fallback checks.')
}

let browser
try {
    if (!built) await server.listen()
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`
    browser = await chromium.launch({
        channel: process.env.CHROME_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
    })
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(15_000)
    await check(page, origin)
} finally {
    await browser?.close()
    await server.close()
}

// Exercise the actual production files with only local routes and fake native dialogs.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'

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
            const { id, type, species, filename, base64 } = JSON.parse(text)
            window.events.push({ type, species, filename, header: base64 && atob(base64).slice(0, 4) })
            const snapshot = { version: 1, epoch: 1, species: 'dog', dog: '', cat: '' }
            window.voxelPetReply(id, type === 'ready' ? snapshot : 'saved')
        } }
        window.voxelPetDesktop = {
            subscribe(fn) { window.onPet = fn },
            postMessage(data) { if (data.type === 'petProjection') window.projection = data },
        }
    })
    await page.goto('https://app.local/editor.html')
    await page.waitForSelector('.pet-workshop canvas')
    await page.click('.pet-species a:last-child')
    await page.waitForFunction(() => window.events.some(x => x.type === 'save' && x.species === 'cat'))
    await page.click('.pet-files button:last-child')
    await page.click('.pet-header .pet-primary')
    await page.waitForFunction(() => window.events.some(x => x.header === 'glTF'))
    const events = await page.evaluate(() => window.events)
    assert.match(events.find(x => x.filename?.endsWith('.json')).filename, /^voxelcat-/)
    assert.match(events.find(x => x.header === 'glTF').filename, /^voxelcat-/)
    for (const [width, height] of [[320, 620], [390, 844], [844, 390], [1280, 800]]) {
        await page.setViewportSize({ width, height })
        assert.ok(await page.evaluate(() => {
            const workshop = document.querySelector('.pet-workshop')
            return workshop.scrollWidth <= workshop.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
        }), 'overflow at ' + width)
    }
    await page.goto('https://app.local/pet.html')
    await page.waitForFunction(() => window.projection?.contacts?.length === 3)
    await page.evaluate(() => {
        window.projection = null
        window.onPet({ type: 'pet', species: 'cat', json: '{"preset":"siamese"}' })
        window.onPet({ type: 'motion', motion: 'groom' })
    })
    await page.waitForFunction(() => window.projection?.contacts?.every(p => p?.length === 2) && window.projection.contacts.length === 3)
    assert.deepEqual(errors, [])
    const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'))
    assert.deepEqual(Object.values(manifest.species).map(v => [v.presets.length, v.motions.length]), [[24,25],[12,15]])
    console.log('PASS offline workshop, mobile layouts, both bridges, cat JSON/GLB, dog and cat projections')
} finally {
    await browser.close()
}

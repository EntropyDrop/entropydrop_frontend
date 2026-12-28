// Run from the frontend root. No external requests or real desktop installs.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { presetDog } from '@entropydrop/voxel-pet/dog'

const output = process.env.PET_TEST_SCREENSHOTS
if (output) await mkdir(output, { recursive: true })
const api = 'https://api.example.invalid'
process.env.VITE_API_BASE_URL = api
const server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, watch: null, hmr: false },
    cacheDir: 'node_modules/.vite-pet-codex', logLevel: 'error',
})
const pet = {
    id: 'PetDemo012345678', creator: 'Ember', creator_id: 'Creator', name: 'Toast & 糖 + ?#',
    revision: 7, species: 'dog', schema_version: 1, config: presetDog('corgi'), is_public: true,
    is_mine: false, likes: 99, liked: false, source_type: 'human-edited', updated_at: '2026-12-28T00:00:00Z',
    license: { code: 'original-work', public_license: 'cc-by-nc-4.0' },
}
const key = 'a0'.repeat(16)
let browser
try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-networking'] })
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })
    const errors = []
    const uploads = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(25000)
    const snap = async name => {
        if (output) await page.screenshot({ path: join(output, name + '.png') })
    }
    await page.addInitScript(() => {
        localStorage.setItem('lang', sessionStorage.getItem('testLanguage') || 'en')
        localStorage.setItem('isAuto', 'false')
    })
    await page.route('**/*', async route => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.origin === origin) return route.continue()
        if (url.hostname === 'accounts.google.com') return route.fulfill({
            contentType: 'application/javascript',
            body: 'window.google={accounts:{id:{initialize(){},renderButton(){},cancel(){}}}}',
        })
        if (url.origin !== api) return route.abort()
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
        if (url.pathname === '/api/pets') return route.fulfill({ headers, json: {
            items: [pet], page: 1, page_size: 12, total: 1, usage: null,
        } })
        if (url.pathname === '/api/pets/' + pet.id) return route.fulfill({ headers, json: pet })
        if (url.pathname.endsWith('/codex')) {
            uploads.push({ url, type: req.headers()['content-type'], method: req.method(), body: req.postDataBuffer() })
            if (uploads.length === 1) return route.fulfill({ headers, status: 429, json: { detail: 'codex_unavailable' } })
            return route.fulfill({ headers, status: 201, json: { token: key, expires_in: 600 } })
        }
        return route.fulfill({ headers, status: url.pathname === '/api/auth/refresh' ? 401 : 200, json: {} })
    })
    await page.goto(origin + '/pet/discover?view=' + pet.id)
    const trigger = page.locator('.vp-stage .vp-install-codex')
    const dialog = page.locator('.vp-codex-dialog')
    const create = dialog.getByRole('button', { name: 'Prepare installation' })
    const install = dialog.locator('a[href^="codex:"]')
    await trigger.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await trigger.innerText(), 'Install in Codex')
    assert.ok(await trigger.evaluate(button => {
        const stage = button.closest('.vp-stage')
        const bounds = stage.getBoundingClientRect()
        const motion = stage.querySelector('.vp-motion').getBoundingClientRect()
        const rect = button.getBoundingClientRect()
        return bounds.right - rect.right >= 0 && bounds.right - rect.right <= 20 &&
            bounds.bottom - rect.bottom >= 0 && bounds.bottom - rect.bottom <= 20 &&
            Math.abs(rect.bottom - motion.bottom) < 1 && rect.left > motion.right &&
            button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }), 'Install belongs at the bottom-right of the preview, clear of the motion bar')
    await snap('detail')
    await trigger.click()
    await create.waitFor()
    assert.equal(uploads.length, 0)
    await snap('consent')
    await create.click()
    await dialog.locator('progress').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(uploads.length, 0)
    assert.ok(await trigger.evaluate(el => el.matches(':focus')))
    await trigger.click()
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: /Download V2/ }).click()
    const image = await readFile(await (await download).path())
    assert.equal(image.readUInt32BE(16), 1536)
    assert.equal(image.readUInt32BE(20), 2288)
    assert.equal(uploads.length, 0)
    await create.click()
    await dialog.getByRole('alert').filter({ hasText: /Too many/ }).waitFor()
    await create.click()
    await install.waitFor()
    assert.equal(await install.innerText(), 'Open Codex')
    assert.equal(uploads.length, 2)
    for (const upload of uploads) {
        assert.equal(upload.method, 'POST')
        assert.equal(upload.url.href, api + '/api/pets/' + pet.id + '/codex?revision=7')
        assert.equal(upload.type, 'image/png')
        assert.ok(image.equals(upload.body))
    }
    const url = new URL(await install.getAttribute('href'))
    assert.equal(url.protocol, 'codex:')
    assert.equal(url.host, 'pets')
    assert.equal(url.pathname, '/install')
    assert.equal(url.searchParams.get('name'), pet.name)
    assert.equal(url.searchParams.get('spriteVersionNumber'), '2')
    assert.equal(url.searchParams.get('imageUrl'), api + '/api/pets/' + pet.id + '/codex/' + key + '.webp')
    assert.match(url.searchParams.get('description'), /@Ember.*CC BY-NC 4.0/)
    const sprite = dialog.locator('.vp-codex-sprite')
    const box = await sprite.boundingBox()
    const direction = async (x, y, expected) => {
        await page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y)
        await page.waitForFunction(pos => document.querySelector('.vp-codex-sprite').style.backgroundPosition === pos, expected)
    }
    await direction(30, 0, '-384px -936px')
    await direction(-30, 0, '-384px -1040px')
    await direction(0, 0, '-576px 0px')
    await snap('install')
    // Expired links must stay on the page even when a sleeping tab's timers have not fired.
    await page.evaluate(() => { const time = Date.now(); Date.now = () => time + 610000 })
    await install.click()
    await dialog.getByRole('alert').filter({ hasText: /expired/ }).waitFor()
    assert.equal(await install.count(), 0)
    await page.keyboard.press('Escape')
    for (const [width, height] of [[320, 640], [360, 740], [844, 390]]) {
        await page.setViewportSize({ width, height })
        await trigger.waitFor({ state: 'hidden' })
        assert.equal(await page.getByRole('button', { name: 'Install in Codex' }).count(), 0)
        assert.ok(await page.locator('.vp-motion').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        assert.ok(await page.getByRole('button', { name: 'Share', exact: true }).isVisible())
        if (width === 360) await snap('mobile-detail')
    }
    await page.setViewportSize({ width: 1024, height: 768 })
    // Most visitors will create the link directly, with no existing local download.
    await trigger.click()
    await create.click()
    await install.waitFor()
    assert.equal(uploads.length, 3)
    await page.keyboard.press('Escape')
    pet.license.public_license = null
    await page.reload()
    await page.locator('.vp-detail-info').waitFor()
    assert.equal(await trigger.count(), 0)
    // An owner's private design can be exported, without attributing a private profile.
    pet.is_mine = true
    pet.is_public = false
    pet.name = '奶糖'
    await page.evaluate(() => sessionStorage.setItem('testLanguage', 'zh-hans'))
    await page.setViewportSize({ width: 1280, height: 840 })
    await page.reload()
    await trigger.waitFor()
    await snap('zh-detail')
    await trigger.click()
    await dialog.getByRole('button', { name: '准备安装' }).click()
    await install.waitFor()
    const ownerUrl = new URL(await install.getAttribute('href'))
    assert.equal(ownerUrl.searchParams.get('name'), pet.name)
    assert.equal(ownerUrl.searchParams.get('description'), 'EntropyDrop Pets')
    await snap('zh-install')
    assert.deepEqual(errors, [])
    console.log('Codex V2: cancel, local-only download, upload retry, link, expiry, layout and reuse permissions passed.')
} finally {
    await browser?.close()
    await server.close()
}

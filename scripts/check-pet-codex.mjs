// Run from the frontend root. No external requests or real desktop installs.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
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
    const strips = page.locator('.vp-motion .pet-motion-strip[role=toolbar]')
    const dialog = page.locator('.vp-codex-dialog')
    const create = dialog.getByRole('button', { name: 'Prepare installation' })
    const install = dialog.locator('a[href^="codex://pets/install?"]')
    const chat = dialog.locator('a[href^="codex://new?"]')
    await trigger.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await trigger.innerText(), 'Install in Codex')
    assert.equal(await strips.count(), 2)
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
    assert.equal(await chat.count(), 0)
    await snap('consent')
    await create.click()
    await dialog.locator('progress').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(uploads.length, 0)
    assert.ok(await trigger.evaluate(el => el.matches(':focus')))
    await trigger.click()
    await dialog.getByRole('radio', { name: /V2/ }).check()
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
    assert.equal(await chat.innerText(), 'Install via Codex Chat')
    const draft = new URL(await chat.getAttribute('href'))
    assert.deepEqual([...draft.searchParams.keys()], ['prompt'])
    const [instructions, imageUrl, metadata] = draft.searchParams.get('prompt').split('\n\n')
    assert.match(instructions, /EntropyDrop Pets V2/)
    assert.match(instructions, /1536×2288/)
    assert.equal(imageUrl, url.searchParams.get('imageUrl'))
    assert.deepEqual(JSON.parse(Buffer.from(metadata, 'base64').toString('utf8')), {
        id: 'pets-petdemo012345678', displayName: pet.name, description: url.searchParams.get('description'),
        spriteVersionNumber: 2, spritesheetPath: 'spritesheet.webp',
    })
    // Observe a real click without letting the browser launch the OS handler.
    await page.evaluate(() => window.addEventListener('click', event => {
        window.chatClick = { allowed: !event.defaultPrevented, href: event.target.closest('a')?.href }
        event.preventDefault()
    }, { once: true }))
    await chat.click()
    assert.deepEqual(await page.evaluate(() => window.chatClick), { allowed: true, href: draft.href })
    assert.equal(uploads.length, 2)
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
    assert.equal(await chat.count(), 0)
    await page.keyboard.press('Escape')
    for (const [width, height] of [[320, 640], [360, 740], [844, 390]]) {
        await page.setViewportSize({ width, height })
        await trigger.waitFor({ state: 'hidden' })
        assert.equal(await page.getByRole('button', { name: 'Install in Codex' }).count(), 0)
        assert.ok(await page.locator('.vp-motion').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        assert.ok(await strips.evaluateAll(rows => rows.length === 2 && rows.every(row =>
            row.clientWidth > 0 && row.scrollWidth > row.clientWidth && row.scrollHeight === row.clientHeight)))
        assert.ok(await page.getByRole('button', { name: 'Share', exact: true }).isVisible())
        if (width === 360) await snap('mobile-detail')
    }
    await page.setViewportSize({ width: 1024, height: 768 })
    // V3 is the default. Generate a complete desktop ZIP without an upload.
    await trigger.click()
    assert.equal(await dialog.getByRole('radio', { name: /V3/ }).isChecked(), true)
    const pkg = page.waitForEvent('download', { timeout: 60000 })
    await dialog.getByRole('button', { name: /Download V3 ZIP/ }).click()
    const archive = await readFile(await (await pkg).path())
    if (output) await writeFile(join(output, 'sample-v3.zip'), archive)
    const files = unzipSync(archive)
    const prefix = 'pets-petdemo012345678/'
    assert.deepEqual(Object.keys(files).sort(), [prefix + 'pet.json', prefix + 'spritesheet.webp'])
    const manifest = JSON.parse(new TextDecoder().decode(files[prefix + 'pet.json']))
    assert.equal(manifest.spriteVersionNumber, 3)
    assert.equal(manifest.displayName, pet.name)
    assert.equal(manifest.spritesheetPath, 'spritesheet.webp')
    assert.match(manifest.description, /@Ember.*CC BY-NC 4.0/)
    const webp = Buffer.from(files[prefix + 'spritesheet.webp'])
    assert.equal(webp.toString('ascii', 8, 16), 'WEBPVP8L')
    assert.equal(uploads.length, 2)
    await create.click()
    await chat.waitFor()
    assert.equal(uploads.length, 3)
    assert.equal(uploads[2].body.readUInt32BE(20), 3536)
    assert.equal(await install.count(), 0)
    const v3Draft = new URL(await chat.getAttribute('href')).searchParams.get('prompt')
    const [task, asset, encoded] = v3Draft.split('\n\n')
    assert.match(task, /V3/)
    assert.match(task, /1536×3536/)
    assert.equal(asset, imageUrl)
    assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64').toString()), manifest)
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { writeText: async value => { window.testCopied = value } },
    }))
    const copy = dialog.getByRole('button', { name: 'Copy install request' })
    await copy.click()
    assert.equal(await page.evaluate(() => window.testCopied), v3Draft)
    await snap('v3-install')
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await copy.click()
    assert.equal(await dialog.getByRole('textbox').inputValue(), v3Draft)
    assert.equal(uploads.length, 3)
    await page.evaluate(() => { const time = Date.now(); Date.now = () => time + 610000 })
    await chat.click()
    await dialog.getByRole('alert').filter({ hasText: /expired/ }).waitFor()
    assert.equal(await chat.count(), 0)
    assert.equal(await install.count(), 0)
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
    await chat.waitFor()
    assert.equal(await install.count(), 0)
    const v3Private = new URL(await chat.getAttribute('href')).searchParams.get('prompt')
    assert.match(v3Private, /^请在本机安装这只 EntropyDrop Pets V3 宠物/)
    assert.match(v3Private, /1536×3536/)
    await snap('zh-v3-install')
    await dialog.getByRole('radio', { name: /V2/ }).check()
    assert.equal(await chat.count(), 0)
    assert.equal(await sprite.count(), 0)
    await dialog.getByRole('button', { name: '准备安装' }).click()
    await install.waitFor()
    const ownerUrl = new URL(await install.getAttribute('href'))
    assert.equal(ownerUrl.searchParams.get('name'), pet.name)
    assert.equal(ownerUrl.searchParams.get('description'), 'EntropyDrop Pets')
    assert.equal(await chat.innerText(), '通过 Codex 对话安装')
    const ownerPrompt = new URL(await chat.getAttribute('href')).searchParams.get('prompt')
    assert.match(ownerPrompt, /^请在本机安装这只 EntropyDrop Pets V2 宠物/)
    assert.ok(ownerPrompt.includes(ownerUrl.searchParams.get('imageUrl')))
    await snap('zh-install')
    assert.deepEqual(errors, [])
    console.log('Codex V2/V3: cancel, local ZIP, copy fallback, local download, upload retry, native and chat links, expiry, layout and permissions passed.')
} finally {
    await browser?.close()
    await server.close()
}

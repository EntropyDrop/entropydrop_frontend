// Run from the frontend root. No external requests or real desktop installs.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { presetCat } from '@entropydrop/voxel-pet/cat'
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
    let downloads = 0
    page.on('download', () => downloads++)
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(25000)
    const snap = async name => {
        if (output) await page.screenshot({ path: join(output, name + '.png') })
    }
    await page.addInitScript(() => {
        localStorage.setItem('lang', sessionStorage.getItem('testLanguage') || 'en')
        localStorage.setItem('isAuto', 'false')
        // Use the silhouette so premultiplied RGB rounding on PNG/WebP decode is immaterial.
        window.frameHash = (canvas, col = 0, row = 0) => {
            const { data } = canvas.getContext('2d').getImageData(col * 192, row * 208, 192, 208)
            let hash = 0
            for (let i = 3; i < data.length; i += 4) hash = Math.imul(hash ^ data[i], 16777619)
            return hash
        }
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
    const create = dialog.getByRole('button', { name: /^(Prepare installation|准备安装)$/ })
    const zip = dialog.getByRole('button', { name: /^(Download ZIP|下载安装包)$/ })
    const chat = dialog.locator('a[href^="codex://new?"]')
    const row = state => dialog.locator('.vp-codex-row[data-state="' + state + '"]')
    const sprite = state => row(state).locator('canvas.vp-codex-sprite')
    const choice = (state, motion) => row(state).locator('button[data-motion="' + motion + '"]')
    const selected = state => row(state).locator('button[data-motion][aria-pressed=true]').getAttribute('data-motion')
    const pixels = state => sprite(state).evaluate(canvas => window.frameHash(canvas))
    const changed = (state, initial) => page.waitForFunction(({ state, initial }) => {
        const canvas = document.querySelector('.vp-codex-row[data-state="' + state + '"] canvas.vp-codex-sprite')
        const hash = canvas && window.frameHash(canvas)
        return hash && hash !== initial
    }, { state, initial })
    const ready = async () => {
        await create.and(dialog.locator('button:enabled')).waitFor()
        await zip.and(dialog.locator('button:enabled')).waitFor()
        assert.doesNotMatch(await dialog.innerText(), /\bV[23]\b|8 directions|八向移动/i)
        assert.equal(await dialog.getByRole('button', { name: /^(Play|Pause|播放|暂停)$/i }).count(), 0)
    }
    // Check that the exported working loop contains a frame from the live preview.
    const workingFrames = async bytes => page.evaluate(async base64 => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))]))
        if (image.width !== 1536 || image.height !== 3536) throw Error('Invalid V3 sheet size')
        const canvas = new OffscreenCanvas(image.width, image.height)
        canvas.getContext('2d').drawImage(image, 0, 0)
        image.close()
        return [0, 1, 2, 3].map(col => window.frameHash(canvas, col, 7))
    }, bytes.toString('base64'))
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
    await dialog.locator('progress').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(uploads.length, 0)
    assert.ok(await trigger.evaluate(el => el.matches(':focus')))

    await trigger.click()
    await page.mouse.move(0, 0)
    await ready()
    assert.equal(await dialog.locator('select, input[type=radio]').count(), 0)
    assert.equal(await dialog.getByRole('button', { name: 'Preview locally' }).count(), 0)
    assert.equal(await chat.count(), 0)
    const states = ['failed', 'idle', 'jumping', 'review', 'running', 'travel', 'waiting', 'waving']
    assert.deepEqual(await dialog.locator('.vp-codex-row').evaluateAll(rows => rows.map(r => r.dataset.state).sort()), states)
    for (const state of states) {
        assert.ok(await selected(state))
        assert.deepEqual(await sprite(state).evaluate(c => [c.width, c.height]), [192, 208])
        assert.notEqual(await pixels(state), 0, 'Blank preview for ' + state)
    }
    assert.equal(await selected('running'), 'dig')
    const dig = await pixels('running')
    await snap('consent')

    // Reduced motion keeps cards still until a choice is clicked. Only idle tracks the pointer.
    const idle = sprite('idle')
    const { width, height } = await idle.boundingBox()
    const headings = new Set()
    for (const fraction of [.8, .2, .5]) {
        const before = await pixels('idle')
        await idle.hover({ position: { x: width * fraction, y: height / 2 } })
        await changed('idle', before)
        headings.add(await pixels('idle'))
    }
    assert.equal(headings.size, 3, 'Expected right, left and neutral gaze')
    await sprite('running').hover()
    assert.equal(await pixels('running'), dig)
    const greeting = await pixels('waving')
    await choice('running', 'dig').click()
    await changed('running', dig)
    assert.equal(await pixels('waving'), greeting)

    // Change the same row while the preview is regenerating. The last choice must win.
    for (const id of ['spin', 'eat', 'sniff']) await choice('running', id).click()
    await ready()
    assert.equal(await selected('running'), 'sniff')
    assert.equal(await selected('review'), 'tilt')
    const sniff = await pixels('running')
    assert.ok(sniff && sniff !== dig)
    assert.equal(uploads.length, 0)
    assert.equal(downloads, 0)
    await snap('v3-preview')
    const pkg = page.waitForEvent('download', { timeout: 60000 })
    await zip.click()
    const download = await pkg
    assert.equal(download.suggestedFilename(), 'pets-' + pet.id + '-codex.zip')
    const archive = await readFile(await download.path())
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
    const packed = await workingFrames(webp)
    assert.ok(packed.includes(sniff), 'ZIP must match the selected motion preview')
    assert.equal(uploads.length, 0)
    assert.equal(downloads, 1)

    await create.click()
    await dialog.getByRole('alert').filter({ hasText: /Too many/ }).waitFor()
    await create.click()
    await chat.waitFor()
    assert.equal(await selected('running'), 'sniff')
    assert.equal(await dialog.locator('a[download]').count(), 1)
    assert.equal(uploads.length, 2)
    for (const upload of uploads) {
        assert.equal(upload.method, 'POST')
        assert.equal(upload.url.href, api + '/api/pets/' + pet.id + '/codex?revision=7')
        assert.equal(upload.type, 'image/png')
        assert.equal(upload.body.readUInt32BE(16), 1536)
        assert.equal(upload.body.readUInt32BE(20), 3536)
    }
    assert.ok(uploads[0].body.equals(uploads[1].body))
    assert.deepEqual(await workingFrames(uploads[1].body), packed)
    assert.equal(await dialog.locator('a[href^="codex://pets/install"]').count(), 0)
    assert.equal(await chat.innerText(), 'Install via Codex Chat')
    const draft = new URL(await chat.getAttribute('href'))
    assert.deepEqual([...draft.searchParams.keys()], ['prompt'])
    const v3Draft = draft.searchParams.get('prompt')
    const [task, asset, encoded] = v3Draft.split('\n\n')
    assert.doesNotMatch(task, /\bV[23]\b|\{version\}/i)
    assert.match(task, /1536×3536/)
    assert.equal(asset, api + '/api/pets/' + pet.id + '/codex/' + key + '.webp')
    assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64').toString()), manifest)
    // Observe a real click without letting the browser launch the OS handler.
    await page.evaluate(() => window.addEventListener('click', event => {
        if (!event.target.closest('a[href^="codex://"]')) return
        window.chatClick = { allowed: !event.defaultPrevented, href: event.target.closest('a')?.href }
        event.preventDefault()
    }))
    await chat.click()
    assert.deepEqual(await page.evaluate(() => window.chatClick), { allowed: true, href: draft.href })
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
    assert.equal(uploads.length, 2)
    // Expired links must be blocked even when a sleeping tab's timers have not fired.
    await page.evaluate(() => { const time = Date.now(); Date.now = () => time + 610000 })
    await chat.click()
    await dialog.getByRole('alert').filter({ hasText: /expired/ }).waitFor()
    assert.equal(await page.evaluate(() => window.chatClick.allowed), false)
    assert.equal(await chat.count(), 0)
    await create.click()
    await chat.waitFor()
    assert.equal(uploads.length, 3)
    await choice('jumping', 'hug').click()
    assert.equal(await chat.count(), 0)
    assert.equal(await dialog.locator('a[download]').count(), 0)
    await ready()
    assert.equal(await selected('jumping'), 'hug')
    assert.equal(await selected('running'), 'sniff')
    assert.equal(uploads.length, 3)
    assert.equal(downloads, 1)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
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
    pet.license.public_license = null
    await page.reload()
    await page.locator('.vp-detail-info').waitFor()
    assert.equal(await trigger.count(), 0)
    // An owner's private design can be exported, without attributing a private profile.
    pet.is_mine = true
    pet.is_public = false
    pet.name = '奶糖'
    pet.species = 'cat'
    pet.config = presetCat('orange-tabby')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => sessionStorage.setItem('testLanguage', 'zh-hans'))
    await page.setViewportSize({ width: 1280, height: 840 })
    await page.reload()
    await trigger.waitFor()
    await snap('zh-detail')
    await trigger.click()
    await ready()
    // Normal motion starts automatically and keeps playing after edits.
    await changed('running', await pixels('running'))
    const knead = await pixels('running')
    await choice('running', 'groom').click()
    await ready()
    assert.equal(await selected('running'), 'groom')
    const groom = await pixels('running')
    assert.ok(groom && groom !== knead)
    await changed('running', groom)
    assert.equal(uploads.length, 3)
    await snap('zh-v3-preview')
    await create.click()
    await chat.waitFor()
    assert.equal(uploads.length, 4)
    assert.ok((await workingFrames(uploads[3].body)).includes(groom))
    assert.equal(await chat.innerText(), '通过 Codex 对话安装')
    const v3Private = new URL(await chat.getAttribute('href')).searchParams.get('prompt')
    assert.match(v3Private, /^请在本机安装这只 EntropyDrop Pets 宠物/)
    assert.match(v3Private, /1536×3536/)
    const [, privateAsset, metadata] = v3Private.split('\n\n')
    assert.equal(privateAsset, asset)
    assert.deepEqual(JSON.parse(Buffer.from(metadata, 'base64').toString()), {
        id: 'pets-petdemo012345678', displayName: pet.name, description: 'EntropyDrop Pets',
        spriteVersionNumber: 3, spritesheetPath: 'spritesheet.webp',
    })
    await snap('zh-v3-install')
    await choice('jumping', 'stalk').click()
    assert.equal(await chat.count(), 0)
    await ready()
    assert.equal(await selected('running'), 'groom')
    assert.equal(await selected('jumping'), 'stalk')
    assert.equal(uploads.length, 4)
    assert.equal(downloads, 1)
    assert.deepEqual(errors, [])
    console.log('Codex V3: live motion rows, gaze, rapid changes, cancel, local ZIP, upload retry, chat, copy, expiry, layout and permissions passed.')
} finally {
    await browser?.close()
    await server.close()
}

// Started by the backend's optional test_pet_browser.py. Only ephemeral loopback accounts are used.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { presetDog, PRESETS as DOGS } from '@entropydrop/voxel-pet/dog'
import { presetCat, PRESETS as CATS } from '@entropydrop/voxel-pet/cat'

const api = process.env.VITE_API_BASE_URL
const { PET_TEST_MINT: mint, PET_TEST_MAPLE: maple, PET_TEST_SCREENSHOTS: output } = process.env
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(api) && mint && maple, 'Run via the isolated pet test server')
const server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false },
    cacheDir: 'node_modules/.vite-library-check', logLevel: 'error',
})
let browser
let page
const errors = []
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const snap = async name => {
    if (!output) return
    await mkdir(output, { recursive: true })
    await page.screenshot({ path: output + '/' + name + '.png' })
}
try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch({
        channel: process.env.CHROME_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
    })
    page = await browser.newPage({ viewport: { width: 1360, height: 930 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(15000)
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack) })
    await page.route('**/*', async route => {
        const url = new URL(route.request().url())
        if (url.origin === origin) return route.continue()
        if (url.origin === api) {
            const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
            if (url.pathname.startsWith('/api/pets')) {
                const response = await route.fetch({ maxRedirects: 0 })
                return route.fulfill({ response, headers })
            }
            if (url.pathname === '/api/users/me') {
                const id = route.request().headers().authorization === 'Bearer ' + mint ? 'Mint' : 'Maple'
                return route.fulfill({ headers, json: { id, username: id, terms_agreed: true, profile_setup_completed: true } })
            }
            if (url.pathname === '/api/auth/refresh') return route.fulfill({ headers, status: 401, json: {} })
            return route.fulfill({ headers, json: {} })
        }
        if (url.hostname === 'accounts.google.com') return route.fulfill({
            contentType: 'application/javascript',
            body: 'window.google={accounts:{id:{initialize(){},renderButton(){},cancel(){}}}}',
        })
        return route.abort()
    })
    await page.addInitScript(() => {
        localStorage.setItem('lang', sessionStorage.getItem('testLanguage') || 'en')
        localStorage.setItem('isAuto', 'false')
    })
    async function account(token) {
        await page.evaluate(value => {
            if (value) localStorage.setItem('token', value)
            else localStorage.removeItem('token')
            window.dispatchEvent(new Event('auth-token-updated'))
        }, token)
    }
    async function apiCall(token, path, method, json) {
        const response = await fetch(api + '/api/pets' + path, {
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            method, body: JSON.stringify(json),
        })
        assert.ok(response.ok, path + ': ' + response.status)
        return response.json()
    }
    const list = page.locator('.vp-grid')
    const dialog = page.getByRole('dialog')
    const follow = dialog.getByRole('checkbox', { name: 'Follow me in Space', exact: true })
    const together = dialog.getByText('Explore Space together', { exact: true })
    const marker = list.locator('[aria-label="Space companion"] svg')
    const close = async () => { await button('Close', dialog).click(); await dialog.waitFor({ state: 'hidden' }) }
    const waitThumbnails = count => page.waitForFunction(n =>
        [...document.querySelectorAll('.vp-grid img')].filter(el => el.naturalWidth > 0).length === n, count)
    const checkWidth = async () => assert.ok(await page.evaluate(() => {
        const panel = document.querySelector('.pet-library, .pet-workshop')
        return panel.clientWidth > 0 && panel.scrollWidth <= panel.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
    }))

    await page.goto(origin + '/pet')
    await page.getByText('No public pets yet').waitFor()
    await account(mint)
    await page.getByRole('link', { name: 'Create a dog', exact: true }).click()
    await page.locator('.pet-stage-canvas').waitFor()
    const draft = { ...presetDog('shiba'), marks: { paint1: '#7b78e4' }, markingMap: { face: ['..1...', '......', '......', '......', '......'] } }
    await page.locator('.pet-files input').setInputFiles({
        name: 'local.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(draft)),
    })
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('voxelPet.dog.v1'))?.preset === 'shiba')
    await button('Save to my pets').click()
    await dialog.getByText(/Anyone can see your pet’s name/).waitFor()
    await dialog.locator('input').fill('Hazel')
    await snap('save')
    await button('Save to my pets', dialog).click()
    await button('Hazel', list).waitFor()
    assert.equal(await page.locator('.vp-quota strong').innerText(), '1 / 30')
    await page.getByText('All saved pets are public', { exact: true }).waitFor()
    assert.equal(await page.locator('.vp-crown, .vp-companion, .vp-space-option').count(), 0)
    const saved = (await apiCall(mint, '?scope=mine', 'GET')).items[0]
    assert.deepEqual(saved.config, draft)
    assert.ok(saved.is_public && saved.published_at)
    assert.equal((await apiCall(maple, '', 'GET')).items[0].id, saved.id)
    const guest = await fetch(api + '/api/pets/' + saved.id)
    assert.equal((await guest.json()).name, 'Hazel')
    console.log('PASS immediate public creation, custom coat and direct guest access')
    await button('Manage', list).click()
    assert.equal(await button('Publish', dialog).count() + await button('Make private', dialog).count(), 0)
    await button('Share', dialog).waitFor()
    await follow.click()
    await together.waitFor()
    assert.deepEqual((await apiCall(mint, '/primary', 'GET')).pet.config, draft)
    assert.equal((await apiCall(maple, '/primary', 'GET')).pet, null)
    assert.equal((await apiCall(maple, '', 'GET')).items[0].is_primary, false)
    await follow.click()
    await together.waitFor({ state: 'detached' })
    assert.equal((await apiCall(mint, '/primary', 'GET')).pet, null)
    await follow.click()
    await together.waitFor()
    await close()
    await marker.waitFor()
    console.log('PASS subtle Space companion marker and owner-only controls')
    await button('Hazel', list).click()
    await button('Rename', dialog).click()
    await dialog.locator('input').fill('Toffee')
    await button('Rename', dialog).click()
    await dialog.getByRole('heading', { name: 'Toffee' }).waitFor()
    await close()
    await button('Toffee', list).waitFor()
    await list.getByRole('link', { name: 'Edit' }).click()
    await page.locator('.vp-editing').waitFor()
    await page.locator('.pet-files input').setInputFiles({
        name: 'new.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(presetDog('husky'))),
    })
    await page.getByText('Design loaded. You can undo this change.', { exact: true }).waitFor()
    await button('Save changes').click()
    await dialog.getByText(/A copy is also public/).waitFor()
    await button('Save changes', dialog).click()
    await button('Toffee', list).waitFor()
    assert.equal((await apiCall(mint, '/' + saved.id, 'GET')).config.preset, 'husky')
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('voxelPet.dog.v1')).preset), 'shiba')
    assert.equal((await apiCall(maple, '/' + saved.id, 'GET')).config.preset, 'husky')
    await list.getByRole('link', { name: 'Edit' }).click()
    await page.locator('.vp-editing').waitFor()
    await button('Save changes').click()
    await dialog.locator('input').fill('Toffee II')
    await button('Save a copy', dialog).click()
    await button('Toffee II', list).waitFor()
    const copy = (await apiCall(maple, '?q=Toffee+II', 'GET')).items[0]
    assert.ok(copy.is_public && copy.id !== saved.id)
    assert.equal((await apiCall(mint, '?scope=mine', 'GET')).usage.total, 2)
    await button('Toffee II', list).click()
    await button('Delete', dialog).click()
    await button('Delete', dialog).click()
    await page.locator('.vp-quota strong').filter({ hasText: '1 / 30' }).waitFor()
    console.log('PASS rename, public edits and copies, local draft recovery')

    for (const [species, presets, create] of [['cat', CATS, presetCat], ['dog', DOGS, presetDog]]) {
        for (const [index, id] of Object.keys(presets).entries()) {
            const record = await apiCall(maple, '', 'POST', { species, schema_version: 1, name: id, config: create(id) })
            assert.deepEqual(record.config, create(id))
            assert.ok(record.is_public && record.published_at)
            if (index >= 4) {
                const result = await fetch(api + '/api/pets/' + record.id + '?revision=1', {
                    method: 'DELETE', headers: { Authorization: 'Bearer ' + maple },
                })
                assert.equal(result.status, 204)
            }
        }
    }
    console.log('PASS all 36 engine presets round-trip via API')
    await account(maple)
    await waitThumbnails(8)
    for (const name of ['corgi', 'calico']) {
        await button(name, list).click()
        await follow.click()
        await together.waitFor()
        await close()
        await list.locator('li').filter({ has: button(name, page) }).locator('[aria-label="Space companion"] svg').waitFor()
        assert.equal(await marker.count(), 1)
    }
    assert.equal((await apiCall(maple, '/primary', 'GET')).pet.name, 'calico')
    await snap('mine')
    await page.goto(origin + '/pet/discover')
    await waitThumbnails(9)
    await snap('discover')
    await button('Cat', page.locator('.vp-switch')).click()
    await waitThumbnails(4)
    await button('All', page.locator('.vp-switch')).click()
    await page.locator('.vp-search input').fill('Mint')
    await page.locator('.vp-search input').press('Enter')
    await page.waitForURL(url => url.searchParams.get('q') === 'Mint' && !url.searchParams.has('species'))
    await waitThumbnails(1)
    const thumbnail = await list.locator('img').elementHandle()
    await button('Like · Toffee', list).click()
    await list.locator('[aria-pressed=true]').waitFor()
    assert.ok(await thumbnail.evaluate(image => image.isConnected), 'A like must not remount the whole grid')
    await button('Liked Items').click()
    await button('Toffee', list).click()
    await dialog.locator('canvas').waitFor()
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await dialog.locator('select').selectOption('walk')
    await page.waitForFunction(() => document.querySelector('.vp-stage canvas')?.width > 300)
    await snap('detail')
    await close()
    await account(null)
    await page.goto(origin + '/pet/discover?view=' + saved.id)
    await dialog.locator('canvas').waitFor()
    assert.equal(await button('Delete', dialog).count(), 0)
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await button('Share', dialog).waitFor()
    await close()
    await waitThumbnails(9)
    for (const width of [390, 320, 768]) {
        await page.setViewportSize({ width, height: 844 })
        await checkWidth()
        if (width === 390) await snap('phone')
    }
    console.log('PASS discovery, filters, like, link, live viewport and mobile widths')
    await account(mint)
    await page.goto(origin + '/pet/mine')
    await button('Toffee', list).click()
    await button('Delete', dialog).click()
    await button('Cancel', dialog).click()
    await button('Delete', dialog).click()
    await button('Delete', dialog).click()
    await page.getByText('Create your first pet in the workshop', { exact: false }).waitFor()
    assert.equal((await fetch(api + '/api/pets/' + saved.id)).status, 404)
    assert.equal((await apiCall(maple, '?scope=liked', 'GET')).total, 0)
    assert.equal((await apiCall(mint, '?scope=mine', 'GET')).usage.total, 0)
    assert.equal((await apiCall(mint, '/primary', 'GET')).pet, null)
    await page.goto(origin + '/')
    await page.locator('#section-overview [data-slide-current]').waitFor()
    await page.getByRole('button', { name: /^2 \/ 4/ }).click()
    await page.locator('#section-overview button[data-slide-current][aria-label^="2 / 4"]').waitFor()
    const workshop = page.locator('#section-pet')
    await workshop.scrollIntoViewIfNeeded()
    await page.waitForFunction(() => document.querySelector('#section-pet img')?.naturalWidth === 1600)
    for (const path of ['dog', 'cat', 'discover']) assert.equal(await workshop.locator('a[href="/pet/' + path + '"]').count(), 1)
    await workshop.locator('a[href="/pet/cat"]').click()
    await page.locator('.pet-stage-canvas').waitFor()
    console.log('PASS homepage carousel, workshop entry and pet links')
    if (output) {
        await account(maple)
        await page.evaluate(() => sessionStorage.setItem('testLanguage', 'zh-hans'))
        await page.setViewportSize({ width: 1380, height: 1000 })
        await page.goto(origin + '/pet/mine')
        await waitThumbnails(8)
        await snap('my-pets-zh')
        await button('calico', list).click()
        const chosen = dialog.getByRole('checkbox', { name: '在 Space 里跟随我', exact: true })
        await chosen.waitFor()
        assert.ok(await chosen.isChecked())
        await dialog.locator('canvas').waitFor()
        await snap('manage-zh')
        await button('关闭', dialog).click()
        await page.setViewportSize({ width: 390, height: 844 })
        await checkWidth()
        await snap('mine-mobile-zh')
        await page.setViewportSize({ width: 1380, height: 1000 })
        await page.goto(origin + '/')
        await page.locator('#section-overview [data-slide-current]').waitFor()
        await page.getByRole('button', { name: /^2 \/ 4/ }).click()
        await page.locator('#section-overview button[data-slide-current][aria-label^="2 / 4"]').waitFor()
        await page.locator('#section-overview').evaluate(el => {
            el.closest('.overflow-y-auto').scrollTo({ top: 0, left: 0, behavior: 'instant' })
        })
        await page.waitForTimeout(1000)
        await snap('home-carousel-zh')
        for (const width of [1380, 390]) {
            await page.setViewportSize({ width, height: width === 390 ? 844 : 920 })
            await workshop.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
            await page.waitForTimeout(1100)
            assert.ok(await workshop.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
            await workshop.screenshot({ path: output + '/home-' + width + '.png' })
        }
        await page.setViewportSize({ width: 1380, height: 1000 })
        await account(mint)
        await page.goto(origin + '/pet/discover')
        await waitThumbnails(8)
        await snap('discover-zh')
        await page.setViewportSize({ width: 390, height: 844 })
        await checkWidth()
        await snap('mobile-zh')
    }
    assert.deepEqual(errors, [])
    console.log('PASS link removal on deletion, cancel and quota recovery')
} catch (error) {
    if (page) {
        console.error(new URL(page.url()).pathname, (await page.locator('body').innerText()).slice(0, 450))
        await snap('failure')
    }
    throw error
} finally {
    await browser?.close()
    await server.close()
}

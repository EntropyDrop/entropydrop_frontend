// Started by the backend's optional test_pet_browser.py. Only ephemeral loopback accounts are used.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { presetDog, PRESETS as DOGS } from '@entropydrop/voxel-pet/dog'
import { presetCat, PRESETS as CATS } from '@entropydrop/voxel-pet/cat'

const api = process.env.VITE_API_BASE_URL
const { PET_TEST_MINT: mint, PET_TEST_MAPLE: maple, PET_TEST_MINT_PRO_UNTIL: proUntil, PET_TEST_SCREENSHOTS: output } = process.env
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(api) && mint && maple && Date.parse(proUntil) > Date.now(),
    'Run via the isolated pet test server')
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
    await page.screenshot({ path: output + '/' + name + '.png', timeout: 45000 })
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
                const pro = id === 'Mint'
                return route.fulfill({ headers, json: {
                    id, username: id, terms_agreed: true, profile_setup_completed: true,
                    is_pro: pro, pro_level: pro ? 'pro-plus' : 'free', pro_expires_at: pro ? proUntil : null,
                } })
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
    async function apiCall(token, path, method, json, expectedStatus) {
        const response = await fetch(api + '/api/pets' + path, {
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            method, body: JSON.stringify(json),
        })
        if (expectedStatus) assert.equal(response.status, expectedStatus, method + ' ' + path)
        else assert.ok(response.ok, path + ': ' + response.status)
        return response.json()
    }
    const list = page.locator('.vp-grid')
    const dialog = page.getByRole('dialog')
    const visibility = dialog.getByLabel('Visibility')
    const privateOption = visibility.locator('option[value="private"]')
    const follow = dialog.getByRole('checkbox', { name: 'Follow me in Space', exact: true })
    const together = dialog.getByText('Explore Space together', { exact: true })
    const marker = list.locator('[aria-label="Space companion"] svg')
    const close = async () => { await button('Close', dialog).click(); await dialog.waitFor({ state: 'hidden' }) }
    async function publish() {
        await button('Publish', dialog).click()
        assert.ok(await button('Publish', dialog).isDisabled())
        await dialog.getByRole('checkbox').check()
        await button('Publish', dialog).click()
        await button('Make private', dialog).waitFor()
    }
    async function expectPublicOnly() {
        await dialog.getByRole('checkbox').waitFor()
        assert.equal(await visibility.inputValue(), 'public')
        assert.ok(await privateOption.isDisabled())
        assert.ok(await button('Save to my pets', dialog).isDisabled())
    }
    const waitThumbnails = count => page.waitForFunction(n =>
        [...document.querySelectorAll('.vp-grid img')].filter(el => el.naturalWidth > 0).length === n, count)
    const checkWidth = async () => assert.ok(await page.evaluate(() => {
        const panel = document.querySelector('.pet-library, .pet-workshop')
        return panel.clientWidth > 0 && panel.scrollWidth <= panel.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
    }))

    await page.goto(origin + '/pet')
    await page.getByText('No public pets yet').waitFor()
    await account(mint)
    const draft = { ...presetDog('shiba'), marks: { paint1: '#7b78e4' }, markingMap: { face: ['..1...', '......', '......', '......', '......'] } }
    await page.evaluate(pet => localStorage.setItem('voxelPet.dog.v1', JSON.stringify(pet)), draft)
    await page.getByRole('link', { name: 'Create a dog', exact: true }).click()
    await page.locator('.pet-stage-canvas').waitFor()
    assert.equal(await page.locator('.pet-files, .pet-header .pet-primary, input[id$="-legacy-scale"]').count(), 0)
    await button('Save to my pets').click()
    assert.equal(await visibility.inputValue(), 'private')
    assert.equal(await dialog.getByRole('combobox').count(), 1)
    assert.equal(await dialog.getByText('Source of this work').count(), 0)
    assert.ok(await privateOption.isEnabled())
    await dialog.getByRole('textbox').fill('Hazel')
    await snap('save')
    await button('Save to my pets', dialog).click()
    await button('Hazel', list).waitFor()
    assert.equal(await page.locator('.vp-quota strong').innerText(), '1 / 30')
    await list.getByText('Private', { exact: true }).waitFor()
    assert.equal(await page.locator('.vp-crown, .vp-companion, .vp-space-option').count(), 0)
    const saved = (await apiCall(mint, '?scope=mine', 'GET')).items[0]
    assert.deepEqual(saved.config, draft)
    assert.ok(!saved.is_public && !saved.published_at)
    assert.equal(saved.license.code, 'original-work')
    assert.equal(saved.license.public_license, null)
    assert.equal((await apiCall(maple, '', 'GET')).total, 0)
    assert.equal((await fetch(api + '/api/pets/' + saved.id)).status, 404)
    await button('Manage', list).click()
    await button('Publish', dialog).waitFor()
    await page.waitForFunction(() => document.querySelector('.vp-stage canvas')?.width > 300)
    assert.equal(await follow.count() + await button('Share', dialog).count(), 0)
    await snap('private')
    await publish()
    assert.equal((await apiCall(maple, '', 'GET')).items[0].id, saved.id)
    assert.equal((await apiCall(mint, '', 'GET')).total, 0)
    const guest = await fetch(api + '/api/pets/' + saved.id)
    const published = await guest.json()
    assert.equal(published.name, 'Hazel')
    assert.equal(published.license.public_license, 'cc-by-nc-4.0')
    console.log('PASS private creation, custom coat, public licensing and discovery excluding own pets')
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
    await page.goto(origin + '/profile')
    const profile = page.locator('[aria-labelledby="companion-title"]')
    await profile.getByText('Hazel', { exact: true }).waitFor()
    await profile.locator('img').waitFor()
    await snap('profile')
    await profile.getByRole('link', { name: 'Manage' }).click()
    await button('Make private', dialog).click()
    await button('Make private', dialog).click()
    await button('Publish', dialog).waitFor()
    assert.equal(await follow.count() + await together.count(), 0)
    assert.equal((await apiCall(mint, '/primary', 'GET')).pet, null)
    assert.equal((await fetch(api + '/api/pets/' + saved.id)).status, 404)
    await publish()
    assert.equal(await follow.isChecked(), false)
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
    assert.equal(await page.locator('.pet-files, .pet-header .pet-primary, input[id$="-legacy-scale"]').count(), 0)
    await page.locator('input[name$="-ears"][value="folded"] + label').click()
    const edited = { ...draft, ears: 'folded' }
    await button('Save changes').click()
    assert.ok(await button('Save changes', dialog).isDisabled())
    await dialog.getByRole('checkbox').check()
    await button('Save changes', dialog).click()
    await button('Toffee', list).waitFor()
    assert.deepEqual((await apiCall(mint, '/' + saved.id, 'GET')).config, edited)
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('voxelPet.dog.v1'))), draft)
    assert.deepEqual((await apiCall(maple, '/' + saved.id, 'GET')).config, edited)
    await list.getByRole('link', { name: 'Edit' }).click()
    await page.locator('.vp-editing').waitFor()
    await button('Save changes').click()
    await dialog.getByRole('textbox').fill('Toffee II')
    await button('Save a private copy', dialog).click()
    await button('Toffee II', list).waitFor()
    const copy = (await apiCall(mint, '?scope=mine&q=Toffee+II', 'GET')).items[0]
    assert.ok(!copy.is_public && copy.id !== saved.id)
    assert.equal(copy.parent_id, saved.id)
    assert.equal(copy.license.code, saved.license.code)
    assert.equal((await apiCall(maple, '?q=Toffee+II', 'GET')).total, 0)
    assert.equal((await apiCall(mint, '?scope=mine', 'GET')).usage.total, 2)
    await button('Toffee II', list).click()
    await button('Delete', dialog).click()
    await button('Delete', dialog).click()
    await page.locator('.vp-quota strong').filter({ hasText: '1 / 30' }).waitFor()
    console.log('PASS rename, public edits and copies, local draft recovery')

    for (const [species, presets, create] of [['cat', CATS, presetCat], ['dog', DOGS, presetDog]]) {
        for (const [index, id] of Object.keys(presets).entries()) {
            const record = await apiCall(maple, '', 'POST', {
                species, schema_version: 1, name: id, config: create(id), is_public: true,
            })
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
    await page.getByRole('link', { name: 'Create a cat', exact: true }).click()
    await button('Save to my pets').click()
    await dialog.getByRole('textbox').fill('Peach')
    await expectPublicOnly()
    await snap('free-save')
    await dialog.getByRole('checkbox').check()
    await button('Save to my pets', dialog).click()
    await button('Peach', list).click()
    assert.ok(await button('Make private', dialog).isDisabled())
    const original = (await apiCall(maple, '?scope=mine&q=Peach', 'GET')).items[0]
    assert.ok(original.is_public && original.license.public_license === 'cc-by-nc-4.0')
    assert.equal(original.license.code, 'original-work')
    const privateDraft = {
        name: 'Hidden', species: original.species, config: original.config, schema_version: 1, is_public: false,
    }
    for (const denial of [
        await apiCall(maple, '', 'POST', privateDraft, 403),
        await apiCall(maple, '', 'POST', { ...privateDraft, parent_id: original.id }, 403),
        await apiCall(maple, '/' + original.id, 'PATCH', { revision: original.revision, is_public: false }, 403),
    ]) assert.equal(denial.detail, 'pet_private_pro_required')
    await dialog.getByRole('link', { name: 'Edit', exact: true }).click()
    await button('Save changes').click()
    await dialog.getByRole('textbox').fill('Peach II')
    const publicCopy = button('Save a public copy', dialog)
    assert.ok(await publicCopy.isDisabled())
    assert.ok(await button('Save changes', dialog).isDisabled())
    assert.equal(await button('Save a private copy', dialog).count(), 0)
    await snap('free-copy')
    await dialog.getByRole('checkbox').check()
    await publicCopy.click()
    await button('Peach II', list).waitFor()
    const publicPets = (await apiCall(maple, '?scope=mine&q=Peach', 'GET')).items
    assert.equal(publicPets.length, 2)
    assert.equal(publicPets.find(item => item.id === original.id).name, 'Peach')
    const duplicate = publicPets.find(item => item.name === 'Peach II')
    assert.ok(duplicate.is_public && duplicate.parent_id === original.id)
    assert.equal(duplicate.license.public_license, 'cc-by-nc-4.0')
    for (const name of ['Peach II', 'Peach']) {
        await button(name, list).click()
        await button('Delete', dialog).click()
        await button('Delete', dialog).click()
        await button(name, list).waitFor({ state: 'detached' })
    }
    await waitThumbnails(8)
    console.log('PASS free account requires public consent and can only create public copies')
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
    await waitThumbnails(1)
    await snap('discover')
    await button('Cat', page.locator('.vp-switch')).click()
    await page.getByText('No matching pets').waitFor()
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
    await dialog.getByRole('link', { name: 'Remix' }).click()
    await page.locator('.vp-editing').waitFor()
    await page.locator('input[name$="-ears"][value="upright"] + label').click()
    await button('Save to my pets').click()
    await dialog.getByRole('textbox').fill('Nougat')
    assert.equal(await dialog.locator('select').count(), 1)
    await dialog.getByText('Non-commercial use', { exact: true }).waitFor()
    await expectPublicOnly()
    await dialog.getByRole('checkbox').check()
    await snap('remix')
    await button('Save to my pets', dialog).click()
    await button('Nougat', list).waitFor()
    const remix = (await apiCall(maple, '?scope=mine&q=Nougat', 'GET')).items[0]
    assert.ok(remix.is_public && remix.parent_id === saved.id)
    assert.equal(remix.license.code, 'cc-by-nc-4.0')
    assert.equal(remix.config.ears, 'upright')
    assert.deepEqual((await apiCall(mint, '/' + saved.id, 'GET')).config, edited)
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('voxelPet.dog.v1'))), draft)
    await button('Nougat', list).click()
    assert.equal(await dialog.getByRole('link', { name: /Original pet/ }).getAttribute('href'), '/pet/discover?view=' + saved.id)
    await button('Delete', dialog).click()
    await button('Delete', dialog).click()
    await waitThumbnails(8)
    console.log('PASS attributed remix, license inheritance, republishing and independent drafts')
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

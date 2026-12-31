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
    // A background edit must not reload the page in the middle of a save or an account switch.
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-library-check', logLevel: 'error',
})
let browser
let page
const errors = []
const updates = []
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
                if (route.request().method() === 'PATCH') updates.push(route.request().postDataJSON())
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
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Pet-Client': '3' },
            method, body: JSON.stringify(json),
        })
        if (expectedStatus) assert.equal(response.status, expectedStatus, method + ' ' + path)
        else assert.ok(response.ok, path + ': ' + response.status)
        return response.status === 204 ? undefined : response.json()
    }
    const list = page.locator('.vp-grid')
    const dialog = page.getByRole('dialog').last() // Delete confirmation opens over the live preview.
    const visibility = dialog.getByRole('combobox', { name: 'Visibility' })
    const privateOption = visibility.locator('option[value="private"]')
    const follow = dialog.getByRole('checkbox', { name: 'Set as primary pet', exact: true })
    async function checkPrimaryRow() {
        assert.ok(await follow.evaluate(input => {
            const box = input.getBoundingClientRect()
            const text = document.createRange()
            text.selectNodeContents(input.parentElement)
            text.setStartAfter(input)
            const label = text.getBoundingClientRect()
            return label.left > box.right && label.top < box.bottom && label.bottom > box.top
        }), 'The primary pet checkbox and its label must share a row')
    }
    const together = dialog.getByRole('link', { name: 'Explore Space together', exact: true })
    const marker = list.locator('[aria-label="Primary pet"] svg')
    const close = async () => { await button('Close', dialog).click(); await dialog.waitFor({ state: 'hidden' }) }
    const canvas = dialog.locator('.vp-stage canvas')
    const controls = dialog.locator('.vp-motion')
    const motion = controls.getByRole('toolbar', { name: 'Animation preview' })
    const expression = controls.getByRole('toolbar', { name: 'Expression preview' })
    const social = dialog.locator('.vp-social')
    const detailDialog = page.locator('dialog.vp-detail[open]')
    const reportButton = detailDialog.locator('.vp-view-tools button.vp-report-trigger')
    const reportDialog = page.locator('dialog.content-report-dialog[open]')
    async function checkReportDialog(petId) {
        assert.equal(await button('Reset view', detailDialog).count(), 0)
        await reportButton.click()
        await reportDialog.waitFor()
        assert.ok((await reportDialog.locator('pre').innerText()).includes('ID: ' + petId))
        assert.equal(await reportDialog.locator('a[href^="mailto:support@entropydrop.com"]').count(), 1)
        await page.keyboard.press('Escape')
        await reportDialog.waitFor({ state: 'hidden' })
        await detailDialog.waitFor({ state: 'visible' })
    }
    const waitForZoom = expected => page.waitForFunction(percent => {
        const view = JSON.parse(localStorage.getItem('voxelPet.preview.view.v1'))
        return percent === null ? view === null : view && Math.round(view.zoom * 100) === percent
    }, expected)
    const waitForPreview = () => page.waitForFunction(() => {
        const el = document.querySelector('.vp-stage canvas')
        return el?.clientWidth && el.width === el.clientWidth && el.height === el.clientHeight
    })
    const previewSize = () => dialog.evaluate(el => [el.offsetWidth, el.offsetHeight])
    async function expectFixedVisibility() {
        await canvas.waitFor()
        assert.equal(await visibility.count(), 0)
        assert.equal(await button('Publish', dialog).count(), 0)
        assert.equal(await button('Make private', dialog).count(), 0)
    }
    async function checkPreviewLicense({ owner, publicLicense }) {
        const details = dialog.locator('.vp-detail-scroll')
        const terms = details.locator('a[href="https://creativecommons.org/licenses/by-nc/4.0/"]')
        await details.getByText('License', { exact: true }).waitFor()
        assert.equal(await details.getByText('CC BY-NC 4.0', { exact: true }).count(), Number(publicLicense))
        assert.equal(await terms.count(), 0)
        const toggle = button('View details', details)
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
        await toggle.press('Enter')
        await details.locator('a[href="/skin/tos#pets"]').waitFor()
        assert.equal(await details.locator('a[href="/skin/privacy#pets"]').count(), 1)
        assert.equal(await terms.count(), Number(publicLicense))
        assert.equal(await details.getByText('Original creator rights', { exact: true }).count(), Number(owner))
        await button('Hide details', details).click()
        await details.locator('a[href="/skin/tos#pets"]').waitFor({ state: 'detached' })
    }
    async function checkSocialLayout(owner = false) {
        await button('Share', social).waitFor()
        assert.equal(await social.getByRole('button').count(), owner ? 1 : 2, 'No favorite or self-like button')
        assert.ok(await social.evaluate(row => {
            const [heart, share] = row.children
            const a = heart.getBoundingClientRect()
            const b = share.getBoundingClientRect()
            const style = getComputedStyle(heart)
            const normal = getComputedStyle(share)
            return Math.abs(a.width - b.width) < 1 && a.height === b.height && a.y === b.y
                && style.borderBottomWidth === normal.borderBottomWidth
                && (heart.matches('[aria-pressed=true]') || (style.backgroundColor === normal.backgroundColor
                    && style.borderBottomColor === normal.borderBottomColor))
        }), 'Like count and share have matching panels, including the owner’s read-only count')
        assert.ok(await social.evaluate(row => {
            const panel = row.closest('.vp-detail-info').getBoundingClientRect()
            const actions = row.getBoundingClientRect()
            const motion = row.closest('dialog').querySelector('.vp-motion').getBoundingClientRect()
            return Math.abs(panel.right - actions.right) < 40 && Math.abs(panel.bottom - actions.bottom) < 40
                && (motion.right <= actions.left || motion.bottom <= actions.top)
                && [...row.querySelectorAll('button')].every(button => {
                    const box = button.getBoundingClientRect()
                    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
                })
        }), 'Social actions stay reachable at the bottom right, clear of the motion controls')
    }
    async function expectPublicSave(action = 'Save to my pets') {
        await dialog.getByRole('link', { name: 'CC BY-NC 4.0 terms' }).waitFor()
        await dialog.getByText(/By saving publicly.*use this design for model training/).waitFor()
        assert.equal(await dialog.locator('input[type=checkbox]').count(), 0)
        assert.ok(await button(action, dialog).isEnabled())
    }
    async function expectPublicOnly() {
        await expectPublicSave()
        assert.equal(await visibility.inputValue(), 'public')
        assert.ok(await privateOption.isDisabled())
    }
    const waitThumbnails = count => page.waitForFunction(n =>
        [...document.querySelectorAll('.vp-grid img')].filter(el => el.naturalWidth > 0).length === n, count)
    const checkWidth = async () => assert.ok(await page.evaluate(() => {
        const panel = document.querySelector('.pet-library, .pet-workshop')
        return panel.clientWidth > 0 && panel.scrollWidth <= panel.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
    }))

    for (const [path, heading] of [['tos', '7.1'], ['privacy', '5.1']]) {
        await page.goto(origin + '/skin/' + path + '#pets')
        await page.waitForFunction(prefix => {
            const title = document.querySelector('#pets h2')
            const top = title?.getBoundingClientRect().top
            return title?.textContent.startsWith(prefix) && top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight
        }, heading)
    }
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
    assert.equal(await dialog.getByText(/By saving publicly/).count(), 0)
    assert.equal(await dialog.locator('a[href="/skin/tos#pets"], a[href="/skin/privacy#pets"]').count(), 2)
    assert.equal(await dialog.getByRole('combobox').count(), 1)
    assert.equal(await dialog.getByText('Source of this work').count(), 0)
    assert.ok(await privateOption.isEnabled())
    await dialog.getByRole('textbox').fill('Cinnamon')
    await snap('save')
    await button('Save to my pets', dialog).click()
    await button('Cinnamon', list).waitFor()
    assert.equal(page.url(), origin + '/pet/Mint')
    await page.locator('header a[href="/pet/Mint"][aria-current="page"]').first().waitFor()
    assert.equal(await page.locator('.vp-quota strong').innerText(), '1 / 30')
    await list.getByText('Private', { exact: true }).waitFor()
    assert.equal(await page.locator('.vp-crown, .vp-companion, .vp-space-option').count(), 0)
    const privatePet = (await apiCall(mint, '?scope=mine', 'GET')).items[0]
    assert.deepEqual(privatePet.config, draft)
    assert.ok(!privatePet.is_public && !privatePet.published_at)
    assert.equal(privatePet.license.code, 'original-work')
    assert.equal(privatePet.license.public_license, null)
    assert.equal((await apiCall(mint, '?scope=discover', 'GET')).total, 0)
    assert.equal((await apiCall(maple, '', 'GET')).total, 0)
    assert.equal((await fetch(api + '/api/pets/' + privatePet.id)).status, 404)
    await button('Manage', list).click()
    await expectFixedVisibility()
    await waitForPreview()
    assert.equal(await follow.count() + await button('Share', dialog).count(), 0)
    assert.equal(await social.count(), 0)
    await checkPreviewLicense({ owner: true, publicLicense: false })
    await snap('private')
    await dialog.getByRole('link', { name: 'Edit', exact: true }).click()
    await button('Save changes').click()
    await dialog.getByRole('textbox').fill('Cinnamon II')
    assert.equal(await visibility.count(), 0)
    await button('Save changes', dialog).click()
    await button('Cinnamon II', list).click()
    await expectFixedVisibility()
    const privateUpdate = await apiCall(mint, '/' + privatePet.id, 'GET')
    assert.equal(privateUpdate.name, 'Cinnamon II')
    assert.equal(privateUpdate.is_public, false)
    assert.equal(privateUpdate.license.public_license, null)
    await button('Delete', dialog).click()
    await button('Delete', dialog).click()
    await page.locator('.vp-quota strong').filter({ hasText: '0 / 30' }).waitFor()

    // A separate public pet can be created from the same local draft.
    await page.locator('.vp-heading').getByRole('link', { name: 'Create a dog' }).click()
    await button('Save to my pets').click()
    await dialog.getByRole('textbox').fill('Hazel')
    await visibility.selectOption('public')
    await expectPublicSave()
    await button('Save to my pets', dialog).click()
    await button('Hazel', list).click()
    await expectFixedVisibility()
    const saved = (await apiCall(mint, '?scope=mine', 'GET')).items[0]
    assert.notEqual(saved.id, privatePet.id)
    assert.ok(saved.is_public && saved.published_at)
    assert.equal((await apiCall(maple, '', 'GET')).items[0].id, saved.id)
    const discovery = await apiCall(mint, '?scope=discover', 'GET')
    assert.equal(discovery.total, 1)
    assert.equal(discovery.items[0].id, saved.id)
    assert.equal(discovery.items[0].is_mine, true)
    const guest = await fetch(api + '/api/pets/' + saved.id)
    const published = await guest.json()
    assert.equal(published.name, 'Hazel')
    assert.equal(published.license.public_license, 'cc-by-nc-4.0')
    console.log('PASS private creation, custom coat, public licensing and discovery including own public pets')
    await checkPreviewLicense({ owner: true, publicLicense: true })
    await checkSocialLayout(true)
    assert.match(await social.innerText(), /\b0\b/)
    assert.deepEqual(await previewSize(), [964, 760], 'Match MCModal without its optional sidebar')
    await page.setViewportSize({ width: 1360, height: 768 })
    await waitForPreview()
    assert.deepEqual(await previewSize(), [964, 736], 'Short desktop windows keep 16px above and below')
    await page.setViewportSize({ width: 1360, height: 930 })
    await checkPrimaryRow()
    await follow.click()
    await together.waitFor()
    await checkPrimaryRow()
    assert.equal(await together.getAttribute('href'), '/space/intro')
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
    await profile.getByRole('heading', { name: 'Primary pet', exact: true }).waitFor()
    await profile.getByText('Hazel', { exact: true }).waitFor()
    await profile.locator('img').waitFor()
    await snap('profile')
    await profile.getByRole('link', { name: 'Manage' }).click()
    await expectFixedVisibility()
    assert.ok(await follow.isChecked())
    const profilePreview = await canvas.elementHandle()
    await follow.click()
    await together.waitFor({ state: 'detached' })
    assert.equal((await apiCall(mint, '/primary', 'GET')).pet, null)
    assert.equal((await fetch(api + '/api/pets/' + saved.id)).status, 200)
    assert.equal(await follow.isChecked(), false)
    await follow.click()
    await together.waitFor()
    assert.ok(await profilePreview.evaluate(el => el.isConnected), 'Changing the companion must keep the preview')
    await close()
    await marker.waitFor()
    console.log('PASS primary pet marker, profile and owner-only controls')
    await button('Hazel', list).click()
    const renamePreview = await canvas.elementHandle()
    await waitForPreview()
    await canvas.press('ArrowRight')
    await canvas.press('=')
    await checkReportDialog(saved.id)
    await button('Rename', dialog).click()
    await dialog.getByRole('textbox').fill('Cancelled')
    await dialog.getByRole('textbox').press('Escape')
    await dialog.getByRole('heading', { name: 'Hazel' }).waitFor()
    await button('Rename', dialog).click()
    await dialog.getByRole('textbox').fill('Toffee')
    await button('Rename', dialog).click()
    await dialog.getByRole('heading', { name: 'Toffee' }).waitFor()
    assert.ok(await renamePreview.evaluate(el => el.isConnected), 'Renaming must keep the preview')
    await close()
    await waitForZoom(115)
    // A second zoom after reopening must start from the saved camera.
    await button('Toffee', list).click()
    await waitForPreview()
    await canvas.press('=')
    await close()
    await waitForZoom(130)
    await button('Toffee', list).click()
    await waitForPreview()
    await canvas.press('Home')
    await close()
    await waitForZoom(null)
    await list.getByRole('link', { name: 'Edit' }).click()
    await page.locator('.vp-editing').waitFor()
    assert.equal(await page.locator('.pet-files, .pet-header .pet-primary, input[id$="-legacy-scale"]').count(), 0)
    await page.locator('input[name$="-ears"][value="folded"] + label').click()
    const edited = { ...draft, ears: 'folded' }
    await button('Save changes').click()
    await expectPublicSave('Save changes')
    assert.equal(await visibility.count(), 0)
    await button('Save changes', dialog).click()
    await button('Toffee', list).waitFor()
    assert.deepEqual(updates.map(change => change.name), ['Cinnamon II', 'Toffee', 'Toffee'])
    for (const change of updates) assert.ok(!Object.hasOwn(change, 'is_public'), 'A pet update must omit visibility')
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
    await page.goto(origin + '/pet/mine?q=Toffee&species=dog#pets')
    await page.waitForURL(origin + '/pet/Mint?q=Toffee&species=dog#pets')
    await button('Toffee II', list).waitFor()
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', {
            configurable: true, value: async data => { window.sharedPage = data },
        })
    })
    await button('Share pet page').click()
    const shared = await page.evaluate(() => window.sharedPage)
    assert.equal(shared.url, origin + '/pet/Mint')
    assert.ok(shared.title.includes('@Mint'))
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true, value: { writeText: async url => { window.copiedUrl = url } },
        })
    })
    await button('Share pet page').click()
    await page.getByText('Link copied to clipboard').waitFor()
    assert.equal(await page.evaluate(() => window.copiedUrl), shared.url)
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await button('Share pet page').click()
    assert.equal(await page.locator('input.vp-share').inputValue(), shared.url)
    await account(null)
    await page.goto(origin + '/pet/Unknown')
    await page.getByText('This pet page is unavailable.').waitFor()
    assert.equal(await list.count(), 0)
    await page.goto(shared.url + '?scope=mine')
    await page.locator('.vp-heading h1').filter({ hasText: '@Mint' }).waitFor()
    await button('Toffee', list).waitFor()
    assert.equal(await list.locator('li').count(), 1)
    assert.equal(await page.locator('.vp-quota, .vp-manage, .vp-visibility, .vp-liked').count(), 0)
    assert.equal(await button('Toffee II', list).count(), 0)
    await page.setViewportSize({ width: 320, height: 760 })
    await checkWidth()
    await page.setViewportSize({ width: 1360, height: 930 })
    await account(mint)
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
                    method: 'DELETE', headers: { Authorization: 'Bearer ' + maple, 'X-Pet-Client': '3' },
                })
                assert.equal(result.status, 204)
            }
        }
    }
    console.log('PASS all 36 engine presets round-trip via API')
    await account(maple)
    // Account changes must keep the URL pinned to the original public owner.
    await page.locator('.vp-heading h1').filter({ hasText: '@Mint' }).waitFor()
    await button('Like · Toffee', list).waitFor()
    assert.equal(await list.locator('li').count(), 1)
    assert.equal(await page.locator('.vp-quota, .vp-manage, .vp-liked').count(), 0)
    await page.locator('.vp-tools a[href="/pet/Maple"]').click()
    await page.waitForURL(origin + '/pet/Maple')
    console.log('PASS share clean profile URL, guest privacy, signed-in visitor and account switch')
    await waitThumbnails(8)
    await page.getByRole('link', { name: 'Create a cat', exact: true }).click()
    await button('Save to my pets').click()
    await dialog.getByRole('textbox').fill('   ')
    assert.ok(await button('Save to my pets', dialog).isDisabled())
    await dialog.getByRole('textbox').fill('Peach')
    await expectPublicOnly()
    await snap('free-save')
    await button('Save to my pets', dialog).click()
    await button('Peach', list).click()
    await expectFixedVisibility()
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
    assert.equal(await visibility.count(), 0)
    const publicCopy = button('Save a public copy', dialog)
    await expectPublicSave('Save a public copy')
    assert.ok(await button('Save changes', dialog).isEnabled())
    assert.equal(await button('Save a private copy', dialog).count(), 0)
    await snap('free-copy')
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
    console.log('PASS free accounts save public pets and copies without a separate checkbox')
    for (const name of ['corgi', 'calico']) {
        await button(name, list).click()
        await follow.click()
        await together.waitFor()
        await close()
        await list.locator('li').filter({ has: button(name, page) }).locator('[aria-label="Primary pet"] svg').waitFor()
        assert.equal(await marker.count(), 1)
    }
    assert.equal((await apiCall(maple, '/primary', 'GET')).pet.name, 'calico')
    await snap('mine')
    await page.goto(origin + '/pet/discover')
    await waitThumbnails(9)
    await button('Toffee', list).waitFor()
    assert.equal(await list.getByRole('link', { name: '@Mint' }).getAttribute('href'), '/pet/Mint')
    await snap('discover')
    await button('Cat', page.locator('.vp-switch')).click()
    await waitThumbnails(4)
    await button('calico', list).waitFor()
    assert.equal(await list.locator('button.vp-heart').count(), 0, 'Own public pets have read-only like counts')
    await button('calico', list).click()
    await checkSocialLayout(true)
    await close()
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
    await expectFixedVisibility()
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await checkPreviewLicense({ owner: false, publicLicense: true })
    await checkSocialLayout()
    const detailLike = button('Like · Toffee', social)
    assert.equal(await detailLike.getAttribute('aria-pressed'), 'true')
    await detailLike.click()
    await social.locator('button[aria-pressed=false]').waitFor()
    assert.equal(await detailLike.innerText(), '0')
    await detailLike.click()
    await social.locator('button[aria-pressed=true]').waitFor()
    assert.equal(await detailLike.innerText(), '1')
    assert.equal((await apiCall(maple, '/' + saved.id, 'GET')).liked, true)
    // Capture the native share payload without opening an OS share sheet.
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', {
            configurable: true, value: async ({ url }) => { window.sharedPetUrl = url },
        })
    })
    await button('Share', social).click()
    assert.equal(await page.evaluate(() => window.sharedPetUrl), origin + '/pet/discover?view=' + saved.id)
    assert.equal(await controls.locator('select, button[value=grab]').count(), 0)
    assert.equal(await motion.locator('button[value=auto]').getAttribute('aria-pressed'), 'true')
    assert.equal(await expression.locator('button[value=auto]').getAttribute('aria-pressed'), 'true')
    await motion.locator('button[value=none]').click()
    assert.equal(await motion.locator('button[value=none]').getAttribute('aria-pressed'), 'true')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await motion.locator('button[value=auto]').click()
    assert.equal(await motion.locator('button[value=auto]').getAttribute('aria-pressed'), 'true')
    await waitForPreview()
    await canvas.hover()
    await dialog.locator('canvas[data-pet-hand]').waitFor()
    assert.match(await canvas.evaluate(el => getComputedStyle(el).cursor), /^url\(/)
    await page.mouse.down()
    await dialog.locator('canvas[data-pet-hand=press]').waitFor()
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + box.width / 2 + 26, box.y + box.height / 2)
    await dialog.locator('canvas[data-pet-hand=stroke]').waitFor()
    await dialog.locator('.pet-touch-mark[data-gesture=stroke]').waitFor({ state: 'attached' })
    await page.mouse.up()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await motion.locator('button[value=hug]').click()
    assert.equal(await motion.locator('button[value=hug]').getAttribute('aria-pressed'), 'true')
    await expression.locator('button[value=surprised]').click()
    await motion.locator('button[value=walk]').click()
    assert.equal(await motion.locator('button[value=walk]').getAttribute('aria-pressed'), 'true')
    assert.equal(await expression.locator('button[value=surprised]').getAttribute('aria-pressed'), 'true')
    await waitForPreview()
    await snap('detail')
    await dialog.getByRole('link', { name: 'Remix' }).click()
    await page.locator('.vp-editing').waitFor()
    await page.locator('input[name$="-ears"][value="upright"] + label').click()
    await button('Save to my pets').click()
    await dialog.getByRole('textbox').fill('Nougat')
    assert.equal(await dialog.locator('select').count(), 1)
    await dialog.getByText('Non-commercial use', { exact: true }).waitFor()
    await expectPublicOnly()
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
    console.log('PASS attributed remix, license inheritance, public copy and independent drafts')
    await account(null)
    await page.goto(origin + '/pet/discover?view=' + saved.id)
    await expectFixedVisibility()
    assert.equal(await dialog.getByRole('link', { name: '@Mint' }).getAttribute('href'), '/pet/Mint')
    assert.equal(await button('Delete', dialog).count(), 0)
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await button('Share', dialog).waitFor()
    await checkReportDialog(saved.id)
    await canvas.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForURL(url => !url.searchParams.has('view'))
    await waitThumbnails(9)
    await button('Toffee', list).click()
    await canvas.waitFor()
    await page.mouse.click(5, 5)
    await dialog.waitFor({ state: 'hidden' })
    for (const width of [390, 320, 768]) {
        await page.setViewportSize({ width, height: 844 })
        await checkWidth()
        if (width === 390) await snap('phone')
        await button('Toffee', list).click()
        await waitForPreview()
        assert.deepEqual(await previewSize(), width < 640 ? [width, 844 - 64] : [402, 844])
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientWidth <= innerWidth))
        assert.ok(await controls.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        assert.equal(await controls.locator('[role=toolbar] button[value=auto][aria-pressed=true]').count(), 2)
        await checkSocialLayout()
        if (width === 390) await snap('detail-phone')
        await close()
    }
    console.log('PASS discovery, filters, like, link, live viewport and mobile widths')
    await account(mint)
    await page.goto(origin + '/pet/mine?view=' + saved.id)
    await page.waitForURL(origin + '/pet/Mint?view=' + saved.id)
    await page.setViewportSize({ width: 320, height: 844 })
    await checkPrimaryRow()
    await page.setViewportSize({ width: 768, height: 844 })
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
    const legacy = await apiCall(mint, '', 'POST', {
        name: 'Legacy', species: 'dog', schema_version: 1, config: draft,
    })
    assert.ok(legacy.is_public && legacy.license.public_license === null)
    await account(mint)
    await page.goto(origin + '/pet/dog?edit=' + legacy.id)
    await button('Save changes').click()
    await dialog.getByText(/reuse permissions unverified/).waitFor()
    assert.equal(await dialog.getByText(/By saving publicly/).count(), 0)
    await button('Save changes', dialog).click()
    await button('Legacy', list).waitFor()
    const preserved = await apiCall(mint, '/' + legacy.id, 'GET')
    assert.equal(preserved.license.public_license, null)
    await apiCall(mint, '/' + legacy.id + '?revision=' + preserved.revision, 'DELETE', undefined, 204)
    console.log('PASS editing a legacy public design grants no new license')
    if (output) {
        await account(maple)
        await page.evaluate(() => sessionStorage.setItem('testLanguage', 'zh-hans'))
        await page.setViewportSize({ width: 1380, height: 1000 })
        await page.goto(origin + '/pet/mine')
        await waitThumbnails(8)
        await snap('my-pets-zh')
        await button('calico', list).click()
        const chosen = dialog.getByRole('checkbox', { name: '设为主宠物', exact: true })
        await chosen.waitFor()
        assert.ok(await chosen.isChecked())
        await waitForPreview()
        await snap('manage-zh')
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForPreview()
        await snap('manage-mobile-zh')
        await button('关闭', dialog).click()
        await dialog.waitFor({ state: 'hidden' })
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

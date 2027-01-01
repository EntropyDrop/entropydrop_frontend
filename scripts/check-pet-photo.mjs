// Run via the backend's scripts/check_pet_photo.py with explicit local development photos.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const { VITE_API_BASE_URL: api, PET_PHOTO_TEST_TOKEN: token, PET_TEST_SCREENSHOTS: output } = process.env
const proToken = process.env.PET_PHOTO_PRO_TOKEN
assert.ok(proToken && proToken !== token)
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(api) && token && process.env.PET_TEST_CAT && process.env.PET_TEST_DOG)
const server = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-photo-check', logLevel: 'error',
})
let browser
let page
const errors = []
try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
    page = await browser.newPage({ viewport: { width: 1360, height: 930 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(20000)
    const isSubmission = req => req.method() === 'POST' && req.url() === api + '/api/pets/photo-jobs'
    let submissions = 0
    let manualSaves = 0
    let historyLoaded = false
    page.on('request', req => {
        if (isSubmission(req)) submissions++
        if (req.method() === 'POST' && req.url() === api + '/api/pets') manualSaves++
    })
    page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
    page.on('response', async res => {
        if (!res.url().includes('/photo-jobs') || res.request().method() !== 'GET') return
        if (res.ok() && new URL(res.url()).pathname === '/api/pets/photo-jobs') {
            historyLoaded = true
        }
        const data = await res.json().catch(() => ({}))
        console.log(res.status(), data.status, data.error || data.detail || data.result?.config?.preset || '')
    })
    async function routeLocal(route) {
        const url = new URL(route.request().url())
        if (url.origin === origin) return route.continue()
        if (url.origin === api) {
            const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
            if (url.pathname.startsWith('/api/pets')) {
                const response = await route.fetch({ maxRedirects: 0 })
                // Preserve the real image type and privacy policy across the test CORS shim.
                if (url.pathname.endsWith('/reference')) {
                    for (const key of ['content-type', 'cache-control']) headers[key] = response.headers()[key]
                }
                return route.fulfill({ response, headers })
            }
            if (url.pathname === '/api/users/me') {
                if (!route.request().headers().authorization) return route.fulfill({ headers, status: 401, json: {} })
                const pro = route.request().headers().authorization === 'Bearer ' + proToken
                const id = pro ? 'PhotoPro' : 'Photo'
                return route.fulfill({ headers, json: {
                    id, username: id, terms_agreed: true, profile_setup_completed: true, is_pro: pro,
                } })
            }
            return route.fulfill({ headers, json: {} })
        }
        if (url.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'application/javascript',
            body: 'window.google={accounts:{id:{initialize(){},renderButton(){},cancel(){}}}}' })
        return route.abort()
    }
    await page.route('**/*', routeLocal)
    await page.addInitScript(({ origin, token }) => {
        if (location.origin !== origin) return
        localStorage.setItem('lang', 'en')
        localStorage.setItem('isAuto', 'false')
        if (!localStorage.getItem('token')) localStorage.setItem('token', token)
    }, { origin, token })
    await page.goto(origin + '/pet/discover')
    const snap = async (name, target = page) => {
        if (output) await target.screenshot({ path: output + '/photo-' + name + '.png' })
    }
    function checkReference(response) {
        assert.equal(response.status(), 200)
        assert.equal(response.headers()['content-type'], 'image/jpeg')
        assert.match(response.headers()['cache-control'], /private, no-store/)
    }
    async function checkPetId(container, petId) {
        const id = container.locator('.vp-id code')
        assert.equal(await id.innerText(), petId)
        assert.equal(await id.getAttribute('title'), petId)
        assert.ok(await id.evaluate(node => getComputedStyle(node).userSelect === 'all'
            && node.scrollWidth <= node.clientWidth && node.offsetWidth > 0))
    }
    async function checkImage(container) {
        const image = container.locator('img')
        await image.waitFor()
        assert.deepEqual(await image.evaluate(async image => {
            await image.decode()
            return [image.naturalWidth, image.naturalHeight]
        }), [768, 768])
    }
    async function checkPublicReference(petId, name, referenceUrl) {
        // A new browser context has neither the owner's credentials nor its image cache.
        const guest = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' })
        guest.setDefaultTimeout(20000)
        guest.on('pageerror', error => errors.push(error.message))
        await guest.route('**/*', routeLocal)
        try {
            const [reference] = await Promise.all([
                guest.waitForResponse(res => res.request().method() === 'GET' && res.url() === referenceUrl),
                guest.goto(origin + '/pet/discover?view=' + petId),
            ])
            assert.equal(await guest.evaluate(() => localStorage.getItem('token')), null)
            assert.equal(await reference.request().headerValue('authorization'), null)
            checkReference(reference)
            const detail = guest.locator('dialog.vp-detail[open]')
            await detail.getByRole('heading', { name, exact: true }).waitFor()
            await checkPetId(detail, petId)
            const thumbnail = detail.locator('.vp-reference')
            await checkImage(thumbnail)
            await snap('cat-guest-detail', guest)
            await thumbnail.click()
            const viewer = guest.locator('dialog.vp-reference-viewer[open]')
            await checkImage(viewer)
            await snap('cat-guest-reference', guest)
            await guest.keyboard.press('Escape')
            await viewer.waitFor({ state: 'hidden' })
            await thumbnail.waitFor()
        } finally {
            await guest.unrouteAll({ behavior: 'wait' })
            await guest.close()
        }
    }
    const dialog = page.getByRole('dialog')
    const generator = page.locator('.pet-generator')
    const header = page.locator('header').first()
    const click = (name, root = page) => root.getByRole('button', { name, exact: true }).click()
    for (const species of ['cat', 'dog', 'invalid']) {
        const cat = species === 'cat'
        const dog = species === 'dog'
        await page.setViewportSize({ width: cat ? 1360 : 390, height: cat ? 930 : 844 })
        if (cat) {
            const generate = header.getByRole('link', { name: 'Generate', exact: true })
            assert.equal(await generate.getAttribute('href'), '/pet/generate')
            assert.equal(await header.getByRole('link', { name: 'Edit', exact: true }).getAttribute('href'), '/pet/edit')
            assert.equal(await header.locator('a[href="/pet/dog"], a[href="/pet/cat"]').count(), 0)
            await generate.click()
            await page.waitForURL('**/pet/generate')
            await header.locator('a[href="/pet/generate"][aria-current="page"]').waitFor()
        } else {
            await page.evaluate(value => localStorage.setItem('token', value), dog ? proToken : token)
            await page.goto(origin + (dog ? '/pet/cat' : '/pet/generate'))
            if (dog) {
                const link = page.locator('.pet-header').getByRole('link', { name: 'From Photo', exact: true })
                assert.equal(await link.getAttribute('href'), '/pet/generate')
                await link.click()
                await page.waitForURL('**/pet/generate')
                await generator.waitFor()
                assert.equal(await dialog.count(), 0)
            }
        }
        const input = generator.locator('input[type=file]')
        await input.waitFor({ state: 'attached' })
        assert.doesNotMatch(await generator.innerText(), /20 MB|Choose a clear photo|smaller copy for processing/)
        if (species === 'invalid') {
            const data = await page.evaluate(() => {
                const canvas = document.createElement('canvas')
                return canvas.toDataURL().split(',')[1]
            })
            await input.setInputFiles({
                name: 'empty.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64'),
            })
        } else {
            await input.setInputFiles(cat ? process.env.PET_TEST_CAT : process.env.PET_TEST_DOG)
        }
        const preview = generator.locator('.pg-drop img[src^="blob:"]')
        await preview.waitFor()
        assert.deepEqual(await preview.evaluate(async image => {
            await image.decode()
            return [image.naturalWidth, image.naturalHeight]
        }), [768, 768])
        const visibility = generator.getByRole('radiogroup', { name: 'Visibility' })
        await visibility.waitFor()
        const privateOption = visibility.getByRole('radio', { name: 'Private', exact: true })
        const publicOption = visibility.getByRole('radio', { name: 'Public', exact: true })
        await generator.locator('input[name=privacy][value=public]:enabled').waitFor({ state: 'attached' })
        assert.equal(await privateOption.isDisabled(), !dog)
        assert.equal(await privateOption.isChecked(), dog)
        assert.equal(await publicOption.isChecked(), !dog)
        const publishLabel = 'Generate & publish · 5 credits'
        const generateLabel = dog ? 'Generate 1 pet · 5 credits' : publishLabel
        const generate = generator.getByRole('button', { name: generateLabel, exact: true })
        if (dog) {
            await visibility.getByText('Public', { exact: true }).click()
            assert.ok(await publicOption.isChecked())
            assert.ok(await generator.getByRole('button', { name: publishLabel }).isEnabled())
            await visibility.getByText('Private', { exact: true }).click()
        }
        assert.ok(await generate.isEnabled())
        assert.equal(await generator.locator('a[href="/skin/tos#pets"], a[href="/skin/privacy#pets"]').count(), 0)
        assert.doesNotMatch(await generator.innerText(), /By publishing, you confirm/)
        assert.equal(await generator.getByRole('checkbox').count(), 0)
        assert.equal(await generator.getByText('Source of this work').count(), 0)
        await visibility.getByRole('button', { name: 'Visibility · View details' }).click()
        const scope = generator.locator('#pet-photo-scope')
        assert.ok(await scope.isVisible())
        assert.match(await scope.innerText(),
            /Anyone can view the processed reference image for a public pet\. Only you can view it for a private pet\./)
        await page.keyboard.press('Escape')
        assert.ok(await scope.isHidden())
        await snap(species + '-start')
        const [submitted] = await Promise.all([
            page.waitForResponse(res => isSubmission(res.request())),
            generate.click(),
        ])
        assert.equal(submitted.status(), 202)
        const request = submitted.request()
        const form = await new Response(request.postDataBuffer(), {
            headers: { 'content-type': request.headers()['content-type'] },
        }).formData()
        assert.equal(form.has('source_rights'), false)
        assert.equal(form.getAll('file').length, 1)
        const file = form.get('file')
        assert.equal(file.name, 'pet.jpg')
        assert.equal(file.type, 'image/jpeg')
        assert.ok(file.size > 0 && file.size <= 480 * 1024)
        const job = await submitted.json()
        assert.ok(job.id)
        assert.equal(form.get('auto_save'), 'true')
        assert.equal(form.get('retain_reference'), 'true')
        assert.equal(form.get('is_public'), String(!dog))
        assert.equal(form.get('public_license_consent'), String(!dog))
        assert.equal(job.is_public, !dog)
        if (species === 'invalid') {
            const failure = generator.getByRole('alert').filter({ hasText: /refunded/ })
            await failure.waitFor({ timeout: 75000 })
            assert.match(await failure.innerText(), /real cat or dog.*clear photo.*5 credits were refunded/i)
            assert.ok(await generate.isEnabled())
            await snap('invalid-refund')
            break
        }
        if (cat) {
            // The acknowledged request must resume automatically without another charge.
            await page.reload()
        }
        const actions = generator.locator('.pg-actions')
        const open = actions.getByRole('link', { name: 'Open in workshop', exact: true })
        await open.waitFor({ timeout: 75000 })
        await generator.locator('.vp-stage.vp-' + species).waitFor()
        await generator.locator('.pg-saved').waitFor()
        assert.equal(await actions.getByRole('button', { name: 'Save to my pets' }).count(), 0)
        const editPath = await open.getAttribute('href')
        const petId = new URL(editPath, origin).searchParams.get('edit')
        assert.match(petId, /^[A-Za-z0-9]{16}$/)
        assert.notEqual(petId, job.id)
        await checkPetId(generator.locator('.pg-preview'), petId)
        await snap(species + '-generated')

        // The generated pet must exist in the real lists before any workshop save.
        const ownerPath = '/pet/' + (dog ? 'PhotoPro' : 'Photo')
        const referenceUrl = api + '/api/pets/' + petId + '/reference'
        const [reference] = await Promise.all([
            page.waitForResponse(res => res.request().method() === 'GET' && res.url() === referenceUrl),
            actions.getByRole('link', { name: 'My pets', exact: true }).click(),
        ])
        await page.waitForURL(origin + ownerPath + '?view=' + petId)
        checkReference(reference)
        const detail = page.locator('dialog.vp-detail[open]')
        const thumbnail = detail.locator('.vp-reference')
        await checkImage(thumbnail)
        await checkPetId(detail, petId)
        await snap(species + '-detail')
        await thumbnail.click()
        const viewer = page.locator('dialog.vp-reference-viewer[open]')
        await viewer.locator('.vp-close svg').waitFor()
        await checkImage(viewer)
        assert.ok(await viewer.evaluate(node => {
            const close = node.querySelector('.vp-close')
            const image = node.querySelector('img')
            const visible = element => {
                const box = element.getBoundingClientRect()
                return box.width > 0 && box.height > 0 && box.top >= 0 && box.left >= 0
                    && box.bottom <= innerHeight && box.right <= innerWidth
                    && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
            }
            return visible(close) && visible(image) && close.getBoundingClientRect().bottom <= image.getBoundingClientRect().top
        }), 'The close button and reference image must fit without overlap')
        await snap(species + '-reference')
        await page.keyboard.press('Escape')
        await viewer.waitFor({ state: 'hidden' })
        await detail.locator('.vp-origin').waitFor()
        await thumbnail.click()
        await click('Close', viewer)
        await viewer.waitFor({ state: 'hidden' })
        await detail.locator('.vp-origin').waitFor()
        assert.equal(page.url(), origin + ownerPath + '?view=' + petId)
        await click('Close', dialog)
        const grid = page.locator('.vp-grid')
        await grid.locator('.vp-visibility').filter({ hasText: dog ? 'Private' : 'Public' }).waitFor()
        assert.equal(await grid.locator('li').count(), 1)
        assert.equal(await grid.locator('.vp-manage a').getAttribute('href'), editPath)
        const name = await grid.locator('.vp-open').getAttribute('aria-label')
        const [discovery] = await Promise.all([
            page.waitForResponse(res => res.url().startsWith(api + '/api/pets?scope=discover')),
            page.locator('.vp-tools a[href="/pet/discover"]').click(),
        ])
        assert.equal((await discovery.json()).items.some(item => item.id === petId), cat)
        await page.getByRole('heading', { name: 'Discover pets' }).waitFor()
        await grid.locator('.vp-thumb.vp-cat').waitFor()
        assert.equal(await grid.locator('li').count(), 1)
        assert.equal(await grid.getByRole('button', { name, exact: true }).count(), cat ? 1 : 0)
        await snap(species + '-discover')
        if (cat) await checkPublicReference(petId, name, referenceUrl)
        else {
            // Direct anonymous request from Node, without the owner's browser session.
            const response = await fetch(referenceUrl, { redirect: 'manual' })
            assert.equal(response.status, 404)
            assert.equal((await response.json()).detail, 'pet_unavailable')
        }

        // Opening a saved generation uses the live detail dialog and preserves the next upload.
        historyLoaded = false
        await page.goto(origin + '/pet/generate')
        const recent = generator.locator('.pet-recent-list button')
        await recent.first().waitFor()
        assert.equal(await recent.count(), 1)
        assert.ok(historyLoaded)
        await input.setInputFiles(cat ? process.env.PET_TEST_DOG : process.env.PET_TEST_CAT)
        await preview.waitFor()
        const photoUrl = await preview.getAttribute('src')
        assert.equal(await generator.getByRole('checkbox').count(), 0)
        assert.ok(await generate.isEnabled())
        await recent.first().click()
        await detail.getByRole('heading', { name, exact: true }).waitFor()
        await checkPetId(detail, petId)
        assert.equal(page.url(), origin + '/pet/generate')
        assert.equal(await preview.getAttribute('src'), photoUrl)
        assert.equal(await actions.count(), 0)
        assert.equal(await detail.getByRole('button', { name: 'Save to my pets' }).count(), 0)
        const edit = detail.getByRole('link', { name: 'Edit', exact: true })
        assert.equal(await edit.getAttribute('href'), editPath)
        await checkImage(thumbnail)
        await snap(species + '-history')
        await thumbnail.click()
        await viewer.locator('.vp-close svg').waitFor()
        await checkImage(viewer)
        await page.keyboard.press('Escape')
        await viewer.waitFor({ state: 'hidden' })
        await click('Close', detail)
        await detail.waitFor({ state: 'hidden' })
        assert.equal(page.url(), origin + '/pet/generate')
        assert.equal(await preview.getAttribute('src'), photoUrl)
        await generator.locator('.pg-preview .pg-pair').waitFor()
        assert.ok(await generate.isEnabled())
        assert.equal(await generator.getByRole('button', { name: 'Save to my pets' }).count(), 0)
        assert.equal(submissions, cat ? 1 : 2)
        await snap(species + '-after-history')
        await recent.first().click()
        await edit.click()
        await page.waitForURL(origin + editPath)
        await page.locator('.pet-stage-canvas').waitFor()
        await page.locator('.vp-editing').getByText(name, { exact: true }).waitFor()
        await snap(species + '-result')
        await page.getByText('Narrow', { exact: true }).first().click()
        await click('Save changes')
        await dialog.getByRole('textbox').fill('Photo ' + species)
        assert.equal(await dialog.getByLabel('Visibility').count(), 0)
        await snap(species + '-save')
        const saved = page.waitForResponse(res => res.request().method() === 'PATCH' && res.url() === api + '/api/pets/' + petId)
        await click('Save changes', dialog)
        const pet = await (await saved).json()
        assert.equal(pet.id, petId)
        assert.equal(pet.revision, 2)
        assert.equal(pet.species, species)
        assert.equal(pet.config.head, 'narrow')
        assert.equal(pet.source_type, 'image-to-pet')
        assert.equal(pet.is_public, cat)
        assert.equal(pet.license.code, cat ? 'cc-by-nc-4.0' : 'entropydrop-commercial-1.0')
        await page.waitForURL(origin + ownerPath)
        await grid.getByRole('button', { name: 'Photo ' + species, exact: true }).waitFor()
        assert.equal(await grid.locator('li').count(), 1)
        console.log('PASS', species, pet.config.preset, pet.config.ears, pet.config.pattern)
    }
    assert.equal(submissions, 3)
    assert.equal(manualSaves, 0)
    if (process.env.PET_TEXT_BROWSER_TEST === '1') {
        const { checkTextPets } = await import('./check-pet-text.mjs')
        await checkTextPets({ browser, origin, api, routeLocal, token, proToken })
    }
    assert.deepEqual(errors, [])
} catch (error) {
    if (page && output) await page.screenshot({ path: output + '/photo-failure.png' }).catch(() => {})
    if (page) console.error(await page.locator('dialog[open], .pet-generator').last().innerText({ timeout: 1000 }).catch(() => ''))
    throw error
} finally {
    // The last queue-status request can still be in flight when the refund appears.
    await page?.unrouteAll({ behavior: 'wait' })
    await browser?.close()
    await server.close()
}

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
    let historyLoaded = false
    page.on('request', req => { if (isSubmission(req)) submissions++ })
    page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
    page.on('response', async res => {
        if (!res.url().includes('/photo-jobs')) return
        if (res.ok() && res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/pets/photo-jobs') {
            historyLoaded = true
        }
        const data = await res.json().catch(() => ({}))
        console.log(res.status(), data.status, data.error || data.detail || data.result?.config?.preset || '')
    })
    await page.route('**/*', async route => {
        const url = new URL(route.request().url())
        if (url.origin === origin) return route.continue()
        if (url.origin === api) {
            const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
            if (url.pathname.startsWith('/api/pets')) return route.fulfill({ response: await route.fetch(), headers })
            if (url.pathname === '/api/users/me') {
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
    })
    await page.addInitScript(({ origin, token }) => {
        if (location.origin !== origin) return
        localStorage.setItem('lang', 'en')
        localStorage.setItem('isAuto', 'false')
        if (!localStorage.getItem('token')) localStorage.setItem('token', token)
    }, { origin, token })
    await page.goto(origin + '/pet/discover')
    const snap = async name => {
        if (output) await page.screenshot({ path: output + '/photo-' + name + '.png' })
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
        const preview = generator.locator('img[src^="blob:"]').first()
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
        if (dog) {
            // Exercise Pro's non-default selection, then override it only at save time.
            await visibility.getByText('Public', { exact: true }).click()
            assert.ok(await publicOption.isChecked())
        }
        assert.equal(await generator.getByText('Source of this work').count(), 0)
        await snap(species + '-start')
        const [submitted] = await Promise.all([
            page.waitForResponse(res => isSubmission(res.request())),
            click('Generate 1 pet · 5 credits', generator),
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
        assert.equal(job.is_public, true)
        if (species === 'invalid') {
            await generator.getByRole('alert').filter({ hasText: /refunded/ }).waitFor({ timeout: 75000 })
            await snap('invalid-refund')
            break
        }
        if (cat) {
            // The acknowledged request must resume automatically without another charge.
            historyLoaded = false
            await page.reload()
        }
        const open = generator.getByRole('button', { name: 'Open in workshop', exact: true })
        await open.waitFor({ timeout: 75000 })
        await generator.locator('.vp-stage.vp-' + species).waitFor()
        if (cat) {
            const recent = generator.locator('.pet-recent-list button')
            await recent.first().waitFor()
            assert.equal(await recent.count(), 1)
            assert.ok(historyLoaded)
            await recent.first().click()
            await generator.locator('.vp-stage.vp-cat').waitFor()
            assert.equal(submissions, 1)
            await snap('cat-generated')
            await click('Save to my pets', generator)
            await dialog.getByRole('textbox').waitFor()
            assert.equal(await dialog.getByLabel('Visibility').inputValue(), 'public')
            assert.equal(await dialog.locator('input[type=checkbox]').count(), 0)
            await click('Close', dialog)
            await dialog.waitFor({ state: 'hidden' })
        }
        await open.click()
        await page.waitForURL('**/pet/' + species)
        const waitForDraft = () => page.waitForFunction(({ kind, id }) =>
            JSON.parse(localStorage.getItem('voxelPet.' + kind + '.v1'))?._photoJob?.id === id, { kind: species, id: job.id })
        await waitForDraft()
        assert.equal(await page.evaluate(kind =>
            JSON.parse(localStorage.getItem('voxelPet.' + kind + '.v1'))._photoJob.isPublic, species), true)
        await page.locator('.pet-stage-canvas').waitFor()
        if (cat) {
            assert.equal(await header.getByRole('link', { name: 'Edit', exact: true }).getAttribute('aria-current'), 'page')
            await page.locator('.pet-species a[href="/pet/dog"]').waitFor({ state: 'visible' })
            await click('Undo')
            await page.waitForFunction(() => {
                const draft = JSON.parse(localStorage.getItem('voxelPet.cat.v1'))
                return draft?.preset && !draft._photoJob
            })
            await click('Redo')
            await waitForDraft()
        }
        await snap(species + '-result')
        // Confirm that a real manual edit retains the job's source and license.
        await page.getByText('Narrow', { exact: true }).first().click()
        await page.waitForFunction(kind => JSON.parse(localStorage.getItem('voxelPet.' + kind + '.v1'))?.head === 'narrow', species)
        await click('Save to my pets')
        await dialog.getByRole('textbox').fill('Photo ' + species)
        assert.equal(await dialog.getByLabel('Visibility').inputValue(), 'public')
        if (dog) await dialog.getByLabel('Visibility').selectOption('private')
        assert.equal(await dialog.locator('option[value=private]').isDisabled(), cat)
        assert.equal(await dialog.locator('input[type=checkbox]').count(), 0)
        assert.ok(await dialog.getByRole('button', { name: 'Save to my pets' }).isEnabled())
        await snap(species + '-save')
        const saved = page.waitForResponse(res => res.request().method() === 'POST' && res.url().endsWith('/api/pets'))
        await click('Save to my pets', dialog)
        const response = await saved
        assert.equal(response.request().postDataJSON().photo_job_id, job.id)
        const pet = await response.json()
        assert.equal(pet.species, species)
        assert.equal(pet.config.head, 'narrow')
        assert.equal(pet.source_type, 'image-to-pet')
        assert.equal(pet.is_public, cat)
        assert.equal(pet.license.code, cat ? 'cc-by-nc-4.0' : 'entropydrop-commercial-1.0')
        await page.waitForURL('**/pet/' + (dog ? 'PhotoPro' : 'Photo'))
        console.log('PASS', species, pet.config.preset, pet.config.ears, pet.config.pattern)
    }
    assert.equal(submissions, 3)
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

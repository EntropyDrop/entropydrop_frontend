// Run with node scripts/check-pet-generation-hints.mjs. All API replies are local fixtures.
import assert from 'node:assert/strict'
import { presetCat } from '@entropydrop/voxel-pet/cat'
import { chromium } from 'playwright'
import { createServer } from 'vite'

process.env.VITE_API_BASE_URL = '/'
const server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-pet-hints', logLevel: 'error',
})
const jobs = '/api/pets/photo-jobs'
const errors = []
let browser
try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
    for (const pro of [false, true]) {
        const id = pro ? 'TestPro' : 'TestFree'
        const viewport = pro ? { width: 1360, height: 930 } : { width: 390, height: 844 }
        const page = await browser.newPage({ viewport, hasTouch: !pro, reducedMotion: 'reduce', serviceWorkers: 'block' })
        page.setDefaultTimeout(15000)
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(token => {
            localStorage.setItem('token', token)
            localStorage.setItem('lang', 'en')
            localStorage.setItem('isAuto', 'false')
        }, id)
        let count, requestId, processing = false, completed = false
        let failedReceipt
        const record = {
            id: 'originalReceipt1', license: { code: 'entropydrop-commercial-1.0' },
            created_at: '2026-11-01T10:00:00Z', is_public: false,
            result: { species: 'cat', config: presetCat('ragdoll') },
        }
        const saved = { ...record, id: 'recentReceipt123', saved_pet_id: 'savedPet12345678' }
        const deleted = { ...record, id: 'deletedReceipt12', mode: 'text', saved_pet_id: null }
        let savedRemoved = false
        const removedPetId = 'removedPet123456'
        const stale = { ...record, id: 'expiredReceipt12', saved_pet_id: removedPetId }
        let completedReceipt = saved
        const libraryPet = { ...saved.result, id: saved.saved_pet_id, is_public: false, source_type: 'image-to-pet',
            name: 'Snow', creator: id, creator_id: id, is_mine: true, revision: 1, schema_version: 1,
            license: saved.license, updated_at: saved.created_at }
        const legacyPet = { ...libraryPet, id: 'olderPet12345678', is_public: true, has_reference: true,
            creator: 'Other', creator_id: 'anotherOwner1234', is_mine: false }
        const legacyPath = '/api/pets/' + legacyPet.id
        let legacyImage
        let referenceRequests = 0
        let submissions = 0
        let manualSaves = 0
        await page.route('**/*', async route => {
            const req = route.request()
            const url = new URL(req.url())
            if (url.origin !== origin) return route.abort()
            const path = url.pathname
            if (!path.startsWith('/api/')) return route.continue()
            if (path === '/api/auth/refresh') return route.fulfill({ json: { access_token: id } })
            if (path === '/api/users/me') return route.fulfill({ json: {
                id, username: id, is_pro: pro, terms_agreed: true, profile_setup_completed: true, credits: 10,
            } })
            if (path === '/api/pets' && url.searchParams.get('scope') === 'mine') {
                const items = completed ? [libraryPet] : []
                return route.fulfill({ json: { items, total: items.length, page: 1, page_size: 12,
                    usage: { total: items.length, limit: 30 } } })
            }
            if (path === '/api/pets' && url.searchParams.get('scope') === 'discover') {
                return route.fulfill({ json: { items: [legacyPet], total: 1, page: 1, page_size: 12 } })
            }
            if (path === '/api/pets/' + libraryPet.id) {
                if (req.method() === 'DELETE') {
                    savedRemoved = true
                    return route.fulfill({ status: 204 })
                }
                return route.fulfill({ json: libraryPet })
            }
            if (path === legacyPath) {
                assert.equal(req.method(), 'GET')
                return route.fulfill({ json: legacyPet })
            }
            if (path === legacyPath + '/reference') return route.fulfill({ contentType: 'image/jpeg', body: legacyImage })
            if (path === '/api/pets/' + removedPetId) {
                // Another tab deleted this pet after the history was loaded.
                stale.saved_pet_id = null
                return route.fulfill({ status: 404, json: { detail: 'pet_unavailable' } })
            }
            if (path === '/api/pets' && req.method() === 'POST') manualSaves++
            if (path.endsWith('/reference')) referenceRequests++
            if (path === jobs + '/queue-status' && req.method() === 'GET') return route.fulfill(
                count === null ? { status: 503, json: {} } : { json: { queued_count: count, estimated_minutes: count === 6 ? 9 : null } })
            if (path === jobs && req.method() === 'GET') {
                const items = completed ? [savedRemoved ? null : saved, record, deleted, stale.saved_pet_id ? stale : null].filter(Boolean) : [record]
                return route.fulfill({ json: { items } })
            }
            if (path === jobs && req.method() === 'POST') {
                submissions++
                const form = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData()
                requestId = form.get('request_id')
                assert.equal(form.get('auto_save'), 'true')
                assert.equal(form.get('retain_reference'), 'true')
                assert.equal(form.get('is_public'), String(!pro))
                assert.equal(form.get('public_license_consent'), String(!pro))
                if (!pro) return route.fulfill({ status: 409, json: { detail: 'pet_limit' } })
                return route.fulfill({ status: 202, json: { status: 'pending', request_id: requestId } })
            }
            if (requestId && path === jobs + '/' + requestId && req.method() === 'GET') {
                if (failedReceipt) return route.fulfill({ json: failedReceipt })
                if (completed) return route.fulfill({ json: { ...completedReceipt, status: 'completed' } })
                return route.fulfill({ json: processing ? { status: 'processing', queue_position: 0 }
                    : { status: 'pending', queue_position: 3 } })
            }
            return route.abort()
        })
        const generator = page.locator('.pet-generator')
        const text = value => generator.getByText(value, { exact: true })
        const button = name => generator.getByRole('button', { name, exact: true })
        async function checkPhotoDisclosure() {
            const scope = generator.locator('#pet-photo-scope')
            const help = button('Visibility · View details')
            assert.doesNotMatch(await generator.innerText(), /Your pet is saved automatically/)
            assert.equal(await generator.getByRole('checkbox').count(), 0)
            assert.ok(await scope.isHidden())
            assert.equal(await help.getAttribute('aria-describedby'), 'pet-photo-scope')
            assert.equal(await generator.locator('#pg-file').getAttribute('aria-describedby'), 'pet-photo-scope')
            if (pro) await help.press('Enter')
            else await help.tap()
            assert.ok(await scope.isVisible())
            assert.match(await scope.innerText(), /Anyone can view.*reference image.*public pet.*Only you can view.*private pet.*can’t change visibility/)
            assert.match(await scope.innerText(), /train models on public pet designs and their public reference images/)
            if (pro) await page.keyboard.press('Escape')
            else await help.tap()
            assert.ok(await scope.isHidden())
            assert.equal(await generator.locator('input[name=privacy]:checked').inputValue(), pro ? 'private' : 'public')
            assert.equal(submissions, 0)
        }
        for (count of [0, null, 1, 6]) {
            const [queue] = await Promise.all([
                page.waitForResponse(origin + jobs + '/queue-status'), page.goto(origin + '/pet/generate'),
            ])
            await queue.finished()
            await text(pro ? 'Creator Digital Commercial License' : 'CC BY-NC 4.0').waitFor()
            await checkPhotoDisclosure()
            assert.ok(await generator.locator('.pg-submit').isDisabled())
            assert.doesNotMatch(await generator.innerText(), /Use a photo you have permission|Crop out people/)
            assert.equal(await generator.locator('a[href="/skin/tos#pets"], a[href="/skin/privacy#pets"]').count(), 0)
            if (!count) assert.doesNotMatch(await generator.innerText(), /waiting in queue|priority queue access|~9 min/i)
            if (count === 1) {
                await text('1 task waiting in queue').waitFor()
                assert.doesNotMatch(await generator.innerText(), /~\d+ min/)
            }
        }
        await text('License for Generated Work').waitFor()
        await button('View details').click()
        await generator.getByText(pro ? /If public, others receive/ : /remixing with attribution/).waitFor()
        await button('Hide details').click()
        await text('6 tasks waiting in queue').waitFor()
        await text('~9 min').waitFor()
        await text(pro ? 'PRO priority queue access active' : 'Upgrade to PRO for priority queue access').waitFor()
        assert.ok(await generator.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        const image = await page.evaluate(() => {
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 32
            canvas.getContext('2d').fillRect(0, 0, 32, 32)
            return canvas.toDataURL().split(',')[1]
        })
        await generator.locator('input[type=file]').setInputFiles({
            name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
        })
        await generator.locator('.pg-drop img').waitFor()
        await checkPhotoDisclosure()
        const publish = button('Generate & publish · 5 credits')
        const generate = button('Generate 1 pet · 5 credits')
        async function checkUploadNotice(isPrivate) {
            assert.equal(await generator.locator('a[href="/skin/tos#pets"], a[href="/skin/privacy#pets"]').count(), 0)
            assert.doesNotMatch(await generator.innerText(), /By publishing, you confirm/)
            assert.equal(await generator.locator('.pg-submit').getAttribute('aria-describedby'),
                isPrivate ? 'pet-photo-private' : 'pet-photo-scope')
            const notice = generator.locator('#pet-photo-private')
            if (isPrivate) assert.match(await notice.innerText(), /Private reference images are excluded from model training/)
            else assert.equal(await notice.count(), 0)
        }
        await checkUploadNotice(pro)
        // A submit without the generation button must not grant publishing permission.
        await generator.locator('form').evaluate(form => form.requestSubmit())
        if (!pro) {
            assert.ok(await publish.isEnabled())
            await generator.locator('input[type=file]').setInputFiles({
                name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
            })
            await generator.locator('.pg-drop img').waitFor()
            await checkUploadNotice(false)
            assert.ok(await publish.isEnabled())
            assert.equal(submissions, 0)
            await publish.tap()
            await generator.getByRole('alert').filter({ hasText: /library is full/ }).waitFor()
            assert.equal(await generator.getByRole('checkbox').count(), 0)
            assert.ok(await publish.isEnabled())
            // Resuming a failed receipt should explain how to retry without another POST.
            for (const [error, explanation] of [
                ['multiple_pets', /multiple pets.*crop.*cat or dog/i],
                ['no_clear_cat_or_dog', /real cat or dog.*clear photo.*drawings/i],
                ['not_a_single_pet', /just one cat or dog.*crop/i],
                ['invalid_image', /valid JPG, PNG or WebP/],
                ['unexpected_worker_text', /Generation failed.*try again later/i],
            ]) {
                const refunded = error !== 'unexpected_worker_text'
                failedReceipt = { status: 'failed', error, credits_refunded: refunded }
                await page.evaluate(value => localStorage.setItem('pet.photo.pending.TestFree', value), requestId)
                await page.reload()
                const alert = generator.getByRole('alert').filter({ hasText: explanation })
                await alert.waitFor()
                const message = await alert.innerText()
                assert.ok(!message.includes(error))
                assert.equal(message.includes('5 credits were refunded'), refunded)
                assert.ok(await generator.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
                assert.equal(await page.evaluate(() => localStorage.getItem('pet.photo.pending.TestFree')), null)
            }
            await text('Upgrade').click()
            await page.waitForURL(origin + '/pro')
        } else {
            assert.ok(await generate.isEnabled())
            await text('Public').click()
            assert.ok(await publish.isEnabled())
            assert.equal(await generator.getByRole('checkbox').count(), 0)
            await checkUploadNotice(false)
            await text('Private').click()
            await checkUploadNotice(true)
            assert.equal(submissions, 0)
            await generate.press('Enter')
            const preview = generator.locator('.pg-preview')
            await preview.getByText('3 jobs ahead').waitFor()
            await preview.getByText('Q: #3', { exact: true }).waitFor()
            assert.match(requestId, /^[a-f0-9-]{36}$/)
            processing = true
            await preview.getByText('Matching coat, face and ears…').waitFor()
            assert.doesNotMatch(await generator.innerText(), /3 jobs ahead|Q: #3|waiting in queue|~9 min/)
            // Viewing a previous pet should leave the current job running.
            const history = generator.locator('.pet-recent-list button')
            const details = page.locator('dialog.vp-detail[open]')
            await history.first().click()
            await details.locator('.vp-stage.vp-cat').waitFor()
            await page.keyboard.press('Escape')
            await details.waitFor({ state: 'hidden' })
            await preview.getByText('Matching coat, face and ears…').waitFor()
            assert.equal(await page.evaluate(() => localStorage.getItem('pet.photo.pending.TestPro')), requestId)
            // Leave the generator early. The already-open library must update without a reload.
            await generator.getByRole('link', { name: 'My pets', exact: true }).click()
            await page.locator('.vp-quota strong').filter({ hasText: '0 / 30' }).waitFor()
            completed = true
            await page.locator('.vp-grid').getByRole('button', { name: 'Snow', exact: true }).waitFor()
            assert.equal(await page.locator('.vp-quota strong').innerText(), '1 / 30')
            assert.equal(await page.evaluate(() => localStorage.getItem('pet.photo.pending.TestPro')), null)
            // A pet without a retained photo should not request it or show a broken viewer.
            await page.locator('.vp-grid').getByRole('button', { name: 'Snow', exact: true }).click()
            await details.locator('.vp-origin').waitFor()
            assert.equal(await details.locator('.vp-reference').count(), 0)
            await details.getByRole('button', { name: 'Close', exact: true }).click()
            assert.equal(referenceRequests, 0)
            // A tab can resume an old receipt after the history has acquired its saved pet ID.
            completedReceipt = { ...record, id: saved.id }
            await page.evaluate(value => localStorage.setItem('pet.photo.pending.TestPro', value), requestId)
            await page.goto(origin + '/pet/generate')
            const edit = preview.getByRole('link', { name: 'Open in workshop' })
            async function checkCurrentResult() {
                await preview.locator('a[href="/pet/TestPro?view=' + saved.saved_pet_id + '"]').waitFor()
                await preview.locator('.pg-saved').waitFor()
                assert.equal(await preview.locator('.vp-id code').innerText(), saved.saved_pet_id)
                assert.equal(await edit.getAttribute('href'), '/pet/cat?edit=' + saved.saved_pet_id)
                assert.equal(await button('Save to my pets').count(), 0)
            }
            await checkCurrentResult()
            // Opening history must not replace the current generation or navigate to the library.
            const draft = details.getByRole('link', { name: 'Open in workshop', exact: true })
            assert.equal(await history.count(), 3, 'an unlinked text result cannot be a legacy preview')
            for (const [index, species] of [[0, 'cat'], [1, 'cat']]) {
                assert.equal(await history.nth(index).getAttribute('aria-haspopup'), 'dialog')
                await history.nth(index).click()
                await details.locator('.vp-stage.vp-' + species).waitFor()
                assert.equal(page.url(), origin + '/pet/generate')
                assert.equal(await details.getByRole('button', { name: 'Save to my pets' }).count(), 0)
                assert.equal(await details.locator('.vp-reference').count(), 0)
                if (index === 0) {
                    await details.getByRole('heading', { name: 'Snow', exact: true }).waitFor()
                    assert.equal(await details.locator('.vp-id code').innerText(), saved.saved_pet_id)
                    const editPet = details.getByRole('link', { name: 'Edit', exact: true })
                    assert.equal(await editPet.getAttribute('href'), '/pet/cat?edit=' + saved.saved_pet_id)
                } else {
                    assert.equal(await details.locator('.vp-id').count(), 0, 'A receipt ID is not a pet ID')
                    assert.equal(await draft.getAttribute('href'), '/pet/' + species)
                    assert.equal(await details.locator('a[href*="?edit="], a[href*="?view="]').count(), 0)
                }
                await details.getByRole('button', { name: 'Close', exact: true }).click()
                await details.waitFor({ state: 'hidden' })
                assert.equal(page.url(), origin + '/pet/generate')
                await checkCurrentResult()
            }
            await history.nth(2).click()
            await details.getByRole('alert').filter({ hasText: /no longer available/ }).waitFor()
            assert.equal(await draft.count(), 0, 'an unavailable pet cannot be restored from stale history')
            await details.locator('.vp-close').click()
            await history.nth(1).waitFor()
            assert.equal(await history.count(), 2)
            await checkCurrentResult()
            await history.first().click()
            await details.locator('.vp-delete').click()
            await page.locator('dialog[open] .vp-danger').click()
            await details.waitFor({ state: 'hidden' })
            await history.first().waitFor()
            assert.equal(savedRemoved, true)
            assert.equal(await history.count(), 1)
            assert.equal(await preview.locator('.pg-actions').count(), 0, 'the deleted result is no longer editable')
            completedReceipt = { ...saved, result: null, saved_pet_id: null, deleted: true }
            await page.evaluate(value => localStorage.setItem('pet.photo.pending.TestPro', value), requestId)
            await page.reload()
            await generator.getByRole('alert').filter({ hasText: /no longer available/ }).waitFor()
            assert.equal(await page.evaluate(() => localStorage.getItem('pet.photo.pending.TestPro')), null)
            assert.equal(await generator.locator('.pg-actions').count(), 0)
            assert.equal(referenceRequests, 0)
            await history.first().click()
            await draft.click()
            await page.waitForURL(origin + '/pet/cat')
            await page.waitForFunction(jobId =>
                JSON.parse(localStorage.getItem('voxelPet.cat.v1'))?._photoJob?.id === jobId, record.id)
            await page.getByRole('button', { name: 'Save to my pets', exact: true }).click()
            const dialog = page.getByRole('dialog')
            assert.equal(await dialog.getByLabel('Visibility').inputValue(), 'private')
            await dialog.getByRole('button', { name: 'Close' }).click()

            // A different account can open an existing public pet's photo directly.
            legacyImage = Buffer.from(await page.evaluate(() =>
                document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]), 'base64')
            await page.goto(origin + '/pet/discover?view=' + legacyPet.id)
            await details.locator('.vp-reference img').evaluate(img => img.decode())
            await details.locator('.vp-reference').click()
            await page.locator('dialog.vp-reference-viewer[open] img').evaluate(img => img.decode())
        }
        assert.equal(submissions, 1)
        assert.equal(manualSaves, 0)
        await page.close()
        console.log('PASS', id, viewport.width)
    }
    assert.deepEqual(errors, [])
} finally {
    await browser?.close()
    await server.close()
}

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
        const page = await browser.newPage({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' })
        page.setDefaultTimeout(15000)
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(token => {
            localStorage.setItem('token', token)
            localStorage.setItem('lang', 'en')
            localStorage.setItem('isAuto', 'false')
        }, id)
        let count, requestId, processing = false, completed = false
        const record = {
            id: 'originalReceipt1', license: { code: 'entropydrop-commercial-1.0' },
            created_at: '2026-11-01T10:00:00Z', is_public: false,
            result: { species: 'cat', config: presetCat('ragdoll') },
        }
        const saved = { ...record, id: 'recentReceipt123', saved_pet_id: 'savedPet12345678' }
        const deleted = { ...record, id: 'deletedReceipt12', saved_pet_id: null }
        let completedReceipt = saved
        const libraryPet = { ...saved.result, id: saved.saved_pet_id, is_public: false, source_type: 'image-to-pet',
            name: 'Snow', creator_id: id, is_mine: true, license: saved.license, updated_at: saved.created_at }
        let referenceRequests = 0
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
            if (path === '/api/pets/' + libraryPet.id) return route.fulfill({ json: libraryPet })
            if (path.endsWith('/reference')) referenceRequests++
            if (path === jobs + '/queue-status' && req.method() === 'GET') return route.fulfill(
                count === null ? { status: 503, json: {} } : { json: { queued_count: count, estimated_minutes: count === 6 ? 9 : null } })
            if (path === jobs && req.method() === 'GET') return route.fulfill({ json: { items: completed ? [saved, record, deleted] : [] } })
            if (path === jobs && req.method() === 'POST') {
                const form = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData()
                requestId = form.get('request_id')
                assert.equal(form.get('auto_save'), 'true')
                assert.equal(form.get('retain_reference'), 'true')
                assert.equal(form.get('is_public'), String(!pro))
                if (!pro) return route.fulfill({ status: 409, json: { detail: 'pet_limit' } })
                return route.fulfill({ status: 202, json: { status: 'pending', request_id: requestId } })
            }
            if (requestId && path === jobs + '/' + requestId && req.method() === 'GET') {
                if (completed) return route.fulfill({ json: { ...completedReceipt, status: 'completed' } })
                return route.fulfill({ json: processing ? { status: 'processing', queue_position: 0 }
                    : { status: 'pending', queue_position: 3 } })
            }
            return route.abort()
        })
        const generator = page.locator('.pet-generator')
        const text = value => generator.getByText(value, { exact: true })
        const button = name => generator.getByRole('button', { name, exact: true })
        for (count of [0, null, 1, 6]) {
            const [queue] = await Promise.all([
                page.waitForResponse(origin + jobs + '/queue-status'), page.goto(origin + '/pet/generate'),
            ])
            await queue.finished()
            await text(pro ? 'Creator Digital Commercial License' : 'CC BY-NC 4.0').waitFor()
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
        await generator.locator('a[href="/skin/tos#pets"]').waitFor()
        if (!pro) {
            await generator.getByText(/By saving publicly/).waitFor()
            await button('Generate 1 pet · 5 credits').click()
            await generator.getByRole('alert').filter({ hasText: /library is full/ }).waitFor()
            await text('Upgrade').click()
            await page.waitForURL(origin + '/pro')
        } else {
            await button('Generate 1 pet · 5 credits').click()
            const preview = generator.locator('.pg-preview')
            await preview.getByText('3 jobs ahead').waitFor()
            await preview.getByText('Q: #3', { exact: true }).waitFor()
            assert.match(requestId, /^[a-f0-9-]{36}$/)
            processing = true
            await preview.getByText('Matching coat, face and ears…').waitFor()
            assert.doesNotMatch(await generator.innerText(), /3 jobs ahead|Q: #3|waiting in queue|~9 min/)
            // Leave the generator early. The already-open library must update without a reload.
            await generator.getByRole('link', { name: 'My pets', exact: true }).click()
            await page.locator('.vp-quota strong').filter({ hasText: '0 / 30' }).waitFor()
            completed = true
            await page.locator('.vp-grid').getByRole('button', { name: 'Snow', exact: true }).waitFor()
            assert.equal(await page.locator('.vp-quota strong').innerText(), '1 / 30')
            assert.equal(await page.evaluate(() => localStorage.getItem('pet.photo.pending.TestPro')), null)
            // Older generated pets have no retained photo. Never request it or show a broken viewer.
            await page.locator('.vp-grid').getByRole('button', { name: 'Snow', exact: true }).click()
            const details = page.locator('dialog.vp-detail[open]')
            await details.locator('.vp-origin').waitFor()
            assert.equal(await details.locator('.vp-reference').count(), 0)
            await details.getByRole('button', { name: 'Close', exact: true }).click()
            assert.equal(referenceRequests, 0)
            // A tab can resume an old receipt after the history has acquired its saved pet ID.
            completedReceipt = { ...record, id: saved.id }
            await page.evaluate(value => localStorage.setItem('pet.photo.pending.TestPro', value), requestId)
            await page.goto(origin + '/pet/generate')
            const edit = preview.getByRole('link', { name: 'Open in workshop' })
            const history = generator.locator('.pet-recent-list button')
            async function checkLinked() {
                await preview.locator('a[href="/pet/TestPro?view=' + saved.saved_pet_id + '"]').waitFor()
                await preview.locator('.pg-saved').waitFor()
                assert.equal(await edit.getAttribute('href'), '/pet/cat?edit=' + saved.saved_pet_id)
                assert.equal(await button('Save to my pets').count(), 0)
            }
            await checkLinked()
            // Never offer a second save or reuse another receipt's link for deleted or legacy previews.
            for (const index of [2, 1]) {
                await history.nth(index).click()
                await history.nth(index).and(page.locator('[aria-pressed=true]')).waitFor()
                assert.equal(await edit.getAttribute('href'), '/pet/cat')
                assert.equal(await preview.locator('.pg-saved, a[href*="?view="]').count(), 0)
                assert.equal(await button('Save to my pets').count(), 0)
                await history.first().click()
                await checkLinked()
            }
            await history.nth(1).click()
            await edit.click()
            await page.waitForURL(origin + '/pet/cat')
            await page.waitForFunction(jobId =>
                JSON.parse(localStorage.getItem('voxelPet.cat.v1'))?._photoJob?.id === jobId, record.id)
            await page.getByRole('button', { name: 'Save to my pets', exact: true }).click()
            const dialog = page.getByRole('dialog')
            assert.equal(await dialog.getByLabel('Visibility').inputValue(), 'private')
            await dialog.getByRole('button', { name: 'Close' }).click()
        }
        await page.close()
        console.log('PASS', id, viewport.width)
    }
    assert.deepEqual(errors, [])
} finally {
    await browser?.close()
    await server.close()
}

// Run with node scripts/check-pet-generation-hints.mjs. All API replies are local fixtures.
import assert from 'node:assert/strict'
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
        let count, requestId, processing = false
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
            if (path === jobs + '/queue-status' && req.method() === 'GET') return route.fulfill(
                count === null ? { status: 503, json: {} } : { json: { queued_count: count, estimated_minutes: count === 6 ? 9 : null } })
            if (path === jobs && req.method() === 'GET') return route.fulfill({ json: { items: [] } })
            if (path === jobs && req.method() === 'POST') {
                const form = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData()
                requestId = form.get('request_id')
                return route.fulfill({ status: 202, json: { status: 'pending', request_id: requestId } })
            }
            if (requestId && path === jobs + '/' + requestId && req.method() === 'GET') {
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
        if (!pro) {
            await text('Upgrade').click()
            await page.waitForURL(origin + '/pro')
        } else {
            const image = await page.evaluate(() => {
                const canvas = document.createElement('canvas')
                canvas.width = canvas.height = 32
                canvas.getContext('2d').fillRect(0, 0, 32, 32)
                return canvas.toDataURL().split(',')[1]
            })
            await generator.locator('input[type=file]').setInputFiles({
                name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
            })
            await button('Generate 1 pet · 5 credits').click()
            const preview = generator.locator('.pg-preview')
            await preview.getByText('3 jobs ahead').waitFor()
            await preview.getByText('Q: #3', { exact: true }).waitFor()
            assert.match(requestId, /^[a-f0-9-]{36}$/)
            processing = true
            await preview.getByText('Matching coat, face and ears…').waitFor()
            assert.doesNotMatch(await generator.innerText(), /3 jobs ahead|Q: #3|waiting in queue|~9 min/)
        }
        await page.close()
        console.log('PASS', id, viewport.width)
    }
    assert.deepEqual(errors, [])
} finally {
    await browser?.close()
    await server.close()
}

// After a site build, run: node scripts/check-discovery-cls.mjs [dist-directory]
// Test the actual lazy chunks, fonts and styles without contacting a live service.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const root = resolve(process.argv[2] ?? 'dist')
assert.ok(existsSync(resolve(root, 'index.html')), 'Build the site before checking discovery layout')
const origin = 'https://discovery.test'
const browser = await chromium.launch({
    channel: existsSync(chromium.executablePath()) ? undefined : 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})

async function measure(viewport, list) {
    const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => {
        localStorage.setItem('lang', 'en')
        localStorage.setItem('isAuto', 'false')
        // The largest session window, excluding recent input, is the page's CLS.
        let first = 0, previous = 0, total = 0
        window.layoutScore = 0
        new PerformanceObserver(list => {
            for (const { startTime, value, hadRecentInput } of list.getEntries()) {
                if (hadRecentInput) continue
                if (!first || startTime - previous >= 1000 || startTime - first >= 5000) {
                    first = startTime
                    total = 0
                }
                previous = startTime
                total += value
                window.layoutScore = Math.max(window.layoutScore, total)
            }
        }).observe({ type: 'layout-shift', buffered: true })
    })
    const skin = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#a0da86'
        ctx.fillRect(0, 0, 64, 64)
        return canvas.toDataURL().split(',')[1]
    }), 'base64')
    const items = Array.from({ length: 24 }, (_, i) => ({
        id: 'demo-' + i, name: 'Example skin ' + i, prompt: '', is_public: true, status: 'success',
        created_at: '2026-01-01T12:00:00Z', result: origin + '/textures/' + i + '.png',
        creator: { id: 'test', username: 'example' },
    }))
    await page.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        const path = url.pathname.replace(/^\/skin\/api\//, '/api/')
        if (path.startsWith('/api/')) {
            const send = (json, status = 200) => route.fulfill({ json, status, headers: {
                'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true',
            } })
            if (request.method() === 'OPTIONS') return send({})
            if (path === '/api/auth/refresh') return send({}, 401)
            if (path === '/api/auth/config') return send({ google_client_id: 'layout-test' })
            if (path === '/api/discovery/search') {
                await delay(1350)
                return send({ items, total: 42717 })
            }
            if (path === '/api/discovery') return send(items)
            if (path === '/api/logs/demo-0') {
                // Wait longer than the 500 ms input exclusion window.
                await delay(1100)
                return send(items[0])
            }
            return send({ items: [], total: 0 })
        }
        if (url.origin !== origin) return route.abort()
        if (path.startsWith('/textures/')) {
            await delay(650)
            return route.fulfill({ body: skin, contentType: 'image/png' })
        }
        const file = resolve(root, request.isNavigationRequest() ? 'index.html' : path.slice(1))
        if (!file.startsWith(root + sep) || !existsSync(file)) return route.abort()
        if (/\.woff2?$/.test(file)) await delay(850)
        if (/(DiscoverySearch|MCModal)-/.test(file)) await delay(650)
        await route.fulfill({ path: file })
    })

    await page.goto(origin + (list ? '/skin?view=list' : '/skin?id=demo-0'), { waitUntil: 'domcontentloaded' })
    if (list) {
        await page.locator('[data-skin-id="demo-0"]').waitFor()
        await page.waitForFunction(() => document.querySelector('.discovery-preview canvas')?.width > 1)
        await page.locator('[data-skin-id="demo-0"]').click()
    } else {
        await page.locator('input[type=search]').waitFor()
    }
    const dialog = page.getByRole('dialog')
    await dialog.locator('.skin-preview-background canvas').first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForLoadState('networkidle')
    assert.deepEqual(errors, [])
    const cls = await page.evaluate(() => window.layoutScore)
    assert.ok(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes('layout-shift')))
    console.log(viewport.width + '×' + viewport.height, list ? 'list → preview' : '3D → shared preview', 'CLS', cls.toFixed(5))
    await page.close()
    return cls
}

try {
    const scores = [
        await measure({ width: 390, height: 844 }, true),
        await measure({ width: 390, height: 844 }, false),
        await measure({ width: 320, height: 640 }, true),
    ]
    assert.ok(Math.max(...scores) <= 0.1, 'Discovery loading or a delayed preview shifted the viewport')
} finally {
    await browser.close()
}

// Local fixtures only. PET_TEST_SCREENSHOTS can point to a directory for visual checks.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ANIMATION_OPTIONS as catMotions, presetCat } from '@entropydrop/voxel-pet/cat'
import { ANIMATION_OPTIONS as dogMotions, presetDog } from '@entropydrop/voxel-pet/dog'
import { EXPRESSION_OPTIONS } from '@entropydrop/voxel-pet/workshop'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Playwright's touchscreen.tap cannot exercise native horizontal scrolling.
async function swipeLeft(page, strip) {
    const { x, y, width, height } = await strip.boundingBox()
    const session = await page.context().newCDPSession(page)
    try {
        for (let i = 0; i <= 7; i++) {
            await session.send('Input.dispatchTouchEvent', {
                type: i ? 'touchMove' : 'touchStart',
                touchPoints: [{ x: x + width * (.85 - i / 10), y: y + height / 2 }],
            })
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally { await session.detach() }
}

process.env.VITE_API_BASE_URL = '/'
const output = process.env.PET_TEST_SCREENSHOTS
if (output) await mkdir(output, { recursive: true })
const server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-pet-paper', logLevel: 'error',
})
let browser
const errors = []
try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
    for (const mobile of [false, true]) {
        const pet = {
            id: 'PetDemo012345678', name: mobile ? '布丁' : 'Maple', creator: 'Winter', creator_id: 'Creator',
            revision: 7, schema_version: 1, is_public: true, is_mine: false, likes: 7, liked: false,
            source_type: 'human-edited', updated_at: '2026-12-28T00:00:00Z',
            license: { code: 'original-work', public_license: 'cc-by-nc-4.0' },
            ...mobile ? { species: 'cat', config: presetCat('ragdoll') } : { species: 'dog', config: presetDog('corgi') },
        }
        const viewport = mobile ? { width: 375, height: 812 } : { width: 1360, height: 900 }
        const page = await browser.newPage({ viewport, hasTouch: mobile, reducedMotion: 'reduce', serviceWorkers: 'block' })
        page.setDefaultTimeout(45000)
        const snap = async name => {
            if (output) await page.screenshot({ path: join(output, pet.species + '-' + name + '.png') })
        }
        page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
        await page.addInitScript(mobile => {
            localStorage.setItem('lang', mobile ? 'zh-hans' : 'en')
            localStorage.setItem('token', 'TestPaper')
            localStorage.setItem('isAuto', 'false')
            // Inspect the exact pages sent to print without opening a system dialog.
            const append = Node.prototype.appendChild
            Node.prototype.appendChild = function (child) {
                const result = append.call(this, child)
                if (child instanceof HTMLIFrameElement) child.contentWindow.print = function () {
                    window.printSizes = [...this.document.querySelectorAll('canvas')].map(c => [c.width, c.height])
                    this.dispatchEvent(new Event('afterprint'))
                }
                return result
            }
        }, mobile)
        await page.route('**/*', route => {
            const url = new URL(route.request().url())
            if (url.origin !== origin) return route.abort()
            const path = url.pathname
            if (!path.startsWith('/api/')) return route.continue()
            if (path === '/api/auth/refresh') return route.fulfill({ json: { access_token: 'TestPaper' } })
            if (path === '/api/users/me') return route.fulfill({ json: {
                id: 'TestPaper', username: 'TestPaper', is_pro: false, terms_agreed: true, profile_setup_completed: true,
            } })
            if (path === '/api/pets') return route.fulfill({ json: {
                items: [pet], total: 1, page: 1, page_size: 12, usage: null,
            } })
            if (path === '/api/pets/' + pet.id) return route.fulfill({ json: pet })
            if (path === '/api/pets/photo-jobs') return route.fulfill({ json: { items: [{
                id: 'ReceiptTest001', created_at: pet.updated_at, is_public: false, saved_pet_id: null,
                result: { species: pet.species, config: pet.config }, license: pet.license,
            }] } })
            return route.fulfill({ json: {} })
        })
        try {
            await page.goto(origin + '/pet/discover?view=' + pet.id)
            const freeze = page.locator('.vp-paper:not(.vp-print)')
            const install = page.locator('.vp-install-codex')
            await freeze.waitFor()
            await page.evaluate(() => document.fonts.ready)
            const controls = page.locator('.vp-motion')
            const strips = controls.locator('.pet-motion-strip[role=toolbar]')
            async function checkPickerLayout() {
                assert.ok(await strips.evaluateAll(rows => rows.length === 2 && rows.every(row => {
                    const { left, right } = row.getBoundingClientRect()
                    const visible = [...row.querySelectorAll('button')].map(button => button.getBoundingClientRect())
                        .filter(b => b.right > left + 1 && b.left < right - 1)
                    return visible.length >= 3 && visible.every(b => b.left >= left - 1 && b.right <= right + 1)
                })), 'Motion and expression rows show complete options at both edges')
                if (mobile) assert.ok(await controls.locator('button').evaluateAll(buttons =>
                    buttons.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)), 'Touch targets include paging arrows')
            }
            await checkPickerLayout()
            await snap('detail')
            if (!mobile) {
                const paper = await freeze.boundingBox(), codex = await install.boundingBox()
                assert.ok(paper.y + paper.height <= codex.y && Math.abs(paper.x - codex.x) < 1)
            } else {
                await page.setViewportSize({ width: 844, height: 390 })
                await checkPickerLayout()
                assert.ok(await page.locator('.vp-stage canvas').evaluate(canvas => canvas.clientHeight >= 220))
                await snap('landscape')
                for (const width of [320, 375]) {
                    await page.setViewportSize({ width, height: viewport.height })
                    await checkPickerLayout()
                    assert.ok(await freeze.evaluate(el => {
                        const rect = el.getBoundingClientRect()
                        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
                    }))
                }
            }
            assert.ok(await controls.evaluate(el => {
                const canvas = el.closest('.vp-stage').querySelector('canvas').getBoundingClientRect()
                return canvas.height > 0 && canvas.bottom <= el.getBoundingClientRect().top + 1
            }), 'Both toolbars fit below the preview canvas')
            const motion = strips.first(), expression = strips.last()
            const choices = async (action, face) => assert.deepEqual(await strips.evaluateAll(rows =>
                rows.map(row => [...row.querySelectorAll('button[aria-pressed=true]')].map(b => b.value))),
            [[action], [face]])
            assert.equal(await controls.locator('select').count(), 0)
            assert.deepEqual(await strips.evaluateAll(rows => rows.map(row => row.getAttribute('aria-label'))),
                mobile ? ['动作预览', '表情预览'] : ['Animation preview', 'Expression preview'])
            const options = row => row.locator('button').evaluateAll(items => items.map(b => b.value).sort())
            const motions = (mobile ? catMotions : dogMotions).map(([id]) => id).filter(id => id !== 'grab')
            assert.deepEqual(await options(motion), ['auto', ...motions].sort())
            assert.deepEqual(await options(expression), EXPRESSION_OPTIONS.map(([id]) => id).sort())
            await choices('auto', 'auto')
            for (const [i, row] of [motion, expression].entries()) {
                assert.ok(await row.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight === el.clientHeight))
                assert.equal(await row.locator('button[value=auto] span').last().textContent(), mobile ? '自动' : 'Auto')
                if (mobile) await swipeLeft(page, row)
                else await controls.getByRole('button', { name: i ? 'More expressions' : 'More motions' }).click()
                await page.waitForFunction(id => document.getElementById(id).scrollLeft > 1, await row.getAttribute('id'))
                if (!i) assert.equal(await expression.evaluate(el => el.scrollLeft), 0)
                await choices('auto', 'auto')
            }
            await expression.locator('button[value=wink]').click()
            await choices('auto', 'wink')
            await motion.locator('button[value=happy]').click()
            await choices('happy', 'wink')
            const confirmation = page.locator('.vp-paper-confirm')
            const canvas = page.locator('.vp-stage canvas')
            const stageBounds = await canvas.boundingBox()
            await freeze.click()
            await confirmation.waitFor()
            assert.equal(await page.locator('.vp-pose').count(), 0)
            assert.equal(await confirmation.locator('button').count(), 2)
            assert.deepEqual(await canvas.boundingBox(), stageBounds)
            const paused = await canvas.screenshot()
            assert.ok(paused.equals(await canvas.screenshot()), 'opening the popover must freeze the visible frame')
            await confirmation.locator('button').first().click()
            await confirmation.waitFor({ state: 'hidden' })
            await choices('happy', 'wink')
            assert.ok(await freeze.evaluate(button => button.matches(':focus')))
            const playing = await canvas.screenshot()
            assert.ok(!playing.equals(await canvas.screenshot()), 'cancelling the popover must resume playback')
            await freeze.click()
            await page.keyboard.press('Escape')
            await confirmation.waitFor({ state: 'hidden' })
            assert.ok(await freeze.isVisible(), 'Escape dismisses only the popover')
            await choices('happy', 'wink')
            await freeze.click()
            await page.locator('.vp-detail-info .vp-title h1').click()
            await confirmation.waitFor({ state: 'hidden' })
            await choices('happy', 'wink')
            await freeze.click()
            await confirmation.waitFor()
            assert.ok(await confirmation.evaluate(el => {
                const r = el.getBoundingClientRect()
                return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
            }))
            await snap('frozen')
            await page.locator('.vp-confirm-pose').click()
            await page.waitForURL('**/figure/origami/pet')
            await page.locator('.pp-sheet canvas').waitFor()
            await page.locator('.pp-stage canvas').waitFor()
            const captured = await page.evaluate(() => history.state.usr.paper.pose)
            assert.equal(captured.motion, 'happy')
            assert.equal(captured.face.mode, 'wink')
            assert.equal(captured.face.active, 'wink')
            assert.ok(await page.locator('.pet-paper').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
            await snap('paper')
            assert.ok(Number((await page.locator('.pp-pager span').textContent()).split('/')[1]) > 1)
            await page.locator('.pp-pager button').last().click()
            await page.locator('.pp-a4 button').first().click()
            assert.equal(await page.locator('.pp-a4 button[aria-pressed=true]').count(), 1)
            await page.locator('.pp-animation button').last().click()
            assert.equal(await page.locator('.pp-animation input').inputValue(), '0.75')
            await snap('selection')
            await page.locator('.pp-animation button').first().click()
            await page.waitForFunction(() => Number(document.querySelector('.pp-animation input').value) > .75)
            await page.locator('.pp-edit').click()
            const time = page.locator('.pp-editor .vp-pose input')
            await time.waitFor()
            assert.ok(Math.abs(Number(await time.inputValue()) - captured.time) < .002)
            await time.evaluate(el => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '0.5')
                el.dispatchEvent(new Event('input', { bubbles: true }))
            })
            await page.locator('.vp-pose-time button').last().click()
            assert.ok(Math.abs(Number(await time.inputValue()) - .533) < .002)
            await page.locator('.vp-pose-time button').first().click()
            await page.locator('.pp-editor .vp-pose > .vp-btn:not(.vp-confirm-pose)').click()
            await choices('happy', 'wink')
            await page.locator('.pp-editor .vp-paper').click()
            await page.locator('.vp-confirm-pose').click()
            await page.locator('.pp-editor').waitFor({ state: 'detached' })
            await page.reload()
            await page.locator('.pp-sheet canvas').waitFor()
            assert.equal(await page.locator('.pp-tools [type=checkbox]').count(), 0)
            const pages = Number((await page.locator('.pp-pager span').textContent()).split('/')[1])
            assert.ok(!JSON.stringify(await page.evaluate(() => history.state)).includes(pet.config.coat))
            if (!mobile) {
                const download = page.waitForEvent('download')
                await page.locator('.pp-outputs button').first().click()
                await page.locator('#print-download-dont-show-again').check()
                await page.getByRole('button', { name: 'Continue to download' }).click()
                const file = await readFile(await (await download).path())
                assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [2480, 3508])
                await page.locator('.pp-outputs button').last().click()
                await page.waitForFunction(() => window.printSizes)
                const sizes = await page.evaluate(() => window.printSizes)
                assert.equal(sizes.length, pages)
                assert.ok(sizes.every(([w, h]) => w === 2480 && h === 3508))
            }
            await page.locator('.pp-header nav a').click()
            await page.locator('nav [href="/figure/origami/pet"]').click()
            await page.locator('.pp-sheet canvas').waitFor()
            pet.revision++
            await page.reload()
            await page.locator('.pp-empty [role=alert]').waitFor()
            await page.goto(origin + '/figure/origami')
            await page.locator('nav [href="/figure/origami/pet"]').click()
            await page.locator('.pp-empty a[href="/pet/discover"]').waitFor()
            assert.equal(await page.locator('.pp-empty [role=alert]').count(), 0)
            await snap('empty')
            if (!mobile) {
                pet.license.public_license = null
                await page.goto(origin + '/pet/discover?view=' + pet.id)
                await page.locator('.vp-detail-info').waitFor()
                assert.equal(await freeze.count(), 0)
                await page.goto(origin + '/pet/generate')
                await page.locator('.pet-recent-list button').first().click()
                await freeze.click()
                await page.locator('.vp-confirm-pose').click()
                await page.locator('.pp-sheet canvas').waitFor()
                assert.equal(await page.evaluate(() => history.state.usr.paper.source.kind), 'photo')
            }
            console.log(pet.species, 'passed', pages, 'pages')
        } catch (error) {
            await snap('error')
            console.error((await page.locator('body').innerText()).slice(0, 500))
            throw error
        } finally { await page.close() }
    }
    assert.deepEqual(errors, [])
} finally {
    await browser?.close()
    await server.close()
}

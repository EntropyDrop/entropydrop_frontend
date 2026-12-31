// Exercise the real app router, WebGL stage and local drafts without a backend.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'
import { ANIMATION_OPTIONS as dogOptions, presetDog } from '@entropydrop/voxel-pet/dog'
import { ANIMATION_OPTIONS as catOptions, presetCat } from '@entropydrop/voxel-pet/cat'
import { EXPRESSION_OPTIONS } from '@entropydrop/voxel-pet/workshop'

const motionIds = options => options.map(([id]) => id).filter(id => id !== 'none' && id !== 'grab').sort()
const catMotions = motionIds(catOptions)
const dogMotions = motionIds(dogOptions)

const built = process.argv.includes('--preview')
const address = { host: '127.0.0.1', port: 0, open: false }
const server = built
    ? await preview({ preview: address, logLevel: 'error' })
    : await createServer({ server: { ...address, watch: null, hmr: false }, cacheDir: 'node_modules/.vite-pet-check', logLevel: 'error' })

async function check(page, origin) {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
        if (message.type() === 'error' && /Shader Error|WebGLProgram/.test(message.text())) errors.push(message.text())
    })
    await page.route('**/*', route => {
        const url = route.request().url()
        if (url.startsWith(origin + '/')) return route.continue()
        if (url.startsWith('https://accounts.google.com/gsi/client')) {
            return route.fulfill({
                contentType: 'application/javascript',
                body: 'window.google={accounts:{id:{initialize(){},renderButton(){},cancel(){}}}}',
            })
        }
        return route.abort()
    })
    await page.addInitScript(() => {
        localStorage.setItem('lang', 'en')
        localStorage.setItem('isAuto', 'false')
    })

    const editor = kind => page.locator(`.pet-header a[aria-current="page"][href="/pet/${kind}"]`).waitFor({ state: 'attached' })
    const motion = page.locator('.pet-motion-strip').first()
    const expression = page.locator('.pet-motion-strip').last()
    const active = row => row.locator('button[aria-pressed=true]').getAttribute('value')
    const idle = motion.locator('button[value=idle]')
    const panel = page.locator('.pet-tabpanel:not([hidden])')
    async function checkEditor(motions) {
        // Long customization lists scroll below the tabs without moving the preview.
        const scrolled = await panel.evaluate(el => {
            const preview = document.querySelector('.pet-preview-card')
            const tabs = document.querySelector('.pet-tablist')
            const top = preview.getBoundingClientRect().top
            const tabsTop = tabs.getBoundingClientRect().top
            el.scrollTop = el.scrollHeight
            return el.scrollTop > 0 && getComputedStyle(el).overscrollBehaviorY === 'contain'
                && el.closest('.pet-inspector').offsetHeight === preview.offsetHeight
                && preview.getBoundingClientRect().top === top && tabs.getBoundingClientRect().top === tabsTop
        })
        assert.ok(scrolled, 'desktop customization scrolls independently')
        await page.locator('.pet-tab').nth(1).click()
        assert.equal(await panel.evaluate(el => el.scrollTop), 0)
        await page.locator('.pet-tab').first().click()

        const options = row => row.locator('button').evaluateAll(items => items.map(item => item.value).sort())
        assert.deepEqual(await options(motion), ['auto', ...motions].sort())
        assert.deepEqual(await options(expression), EXPRESSION_OPTIONS.map(([id]) => id).sort())
        assert.equal(await page.locator('.pet-motion-row select').count(), 0)
        for (const row of [motion, expression]) {
            assert.ok(await row.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight === el.clientHeight))
        }
        assert.equal(await page.locator('.pet-files, .pet-workshop input[accept*="json" i], input[id$="-legacy-scale"]').count(), 0)
        assert.equal(await page.locator('.pet-photo-open, .pet-photo, .pet-inspector input[type=file]').count(), 0)
        assert.doesNotMatch(await page.locator('.pet-workshop').innerText(), /JSON|GLB/i)
        assert.doesNotMatch(await page.title(), /GLB/i)
        assert.equal(await page.locator('.pet-header h1').textContent(), 'Pets')
        assert.match(await page.title(), / \| EntropyDrop Pets$/)
        assert.equal(await page.locator('meta[property="og:site_name"]').getAttribute('content'), 'EntropyDrop Pets')
        for (const selector of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) {
            assert.equal(await page.locator(selector).getAttribute('content'), await page.title())
        }
        assert.ok(await page.locator('.pet-header .pet-cloud').isVisible())
        assert.equal(await page.locator('[data-preset], .pet-face-btn, .pet-presets-section, .pet-inspector a[href="/space/intro"]').count(), 0)
        assert.doesNotMatch(await page.locator('.pet-workbench').innerText(), /Still|Face Close-Up|Drag to orbit|Ready for EntropyDrop Space|Expressions are preview only/)
        assert.equal(await motion.locator('button[aria-pressed=true]').count(), 0, 'reduced motion stops autoplay')
        await idle.click()
        assert.equal(await active(motion), 'idle')
        await idle.click()
        assert.equal(await idle.getAttribute('aria-pressed'), 'false')
        assert.equal(await active(expression), 'auto')
    }
    const canvas = page.locator('.pet-stage-canvas')
    const storage = (species = 'dog') => page.evaluate(
        key => JSON.parse(localStorage.getItem(`voxelPet.${key}.v1`)), species,
    )
    const reset = page.locator('.pet-reset')

    async function checkHands(kind, previous) {
        await canvas.scrollIntoViewIfNeeded()
        const { x, y, width, height } = await canvas.boundingBox()
        const axis = page.locator('.pet-axes path').first()
        const rest = await axis.getAttribute('d')
        const centered = () => page.mouse.move(x + width / 2, y + height / 2)
        const corner = () => page.mouse.move(x + width * .09, y + height * .22)
        const resting = page.locator(`.pet-stage[data-motion="${previous}"][data-expression=normal]`)
        await resting.waitFor()
        await centered()
        await page.locator('canvas:is([data-pet-hand=palm],[data-pet-hand=point])').waitFor()
        assert.match(await canvas.evaluate(el => getComputedStyle(el).cursor), /^url\(/)
        await page.mouse.down()
        await page.locator('canvas[data-pet-hand=press]').waitFor()
        if (previous === 'idle') await page.locator('canvas[data-pet-hand=stroke]').waitFor()
        await corner()
        await page.locator('canvas[data-pet-hand=stroke]').waitFor()
        assert.ok(await resting.isVisible(), kind + ' keeps manual pose during a stroke')
        assert.equal(await axis.getAttribute('d'), rest, kind + ' stroke does not orbit')
        await page.mouse.move(x - 10, y)
        await page.mouse.up()
        await page.locator('.pet-stage-canvas:not([data-pet-hand])').waitFor()
        await resting.waitFor()

        // Crossing the pet after starting on the background still orbits.
        await corner()
        await page.mouse.down()
        await centered()
        await page.mouse.up()
        await page.waitForFunction(d => document.querySelector('.pet-axes path').getAttribute('d') !== d, rest)
        await canvas.press('Home')
        await page.waitForFunction(d => document.querySelector('.pet-axes path').getAttribute('d') === d, rest)
    }

    async function checkReactions(kind) {
        await checkHands(kind, 'none')
        const saved = await storage(kind)
        const automatic = motion.locator('button[value=auto]')
        const stage = page.locator('.pet-stage')
        const pair = (name, face) => page.locator(`.pet-stage[data-motion="${name}"][data-expression="${face}"]`).waitFor()
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await idle.click()
        await checkHands(kind, 'idle')
        await automatic.click()
        await pair('idle', 'normal')
        const { x, y, width, height } = await canvas.boundingBox()
        await page.mouse.move(x + width / 2, y + height / 2)
        await page.locator('canvas[data-pet-hand]').waitFor()
        await page.waitForTimeout(850)
        assert.equal(await stage.getAttribute('data-motion'), 'idle', 'Hover should not start an action')
        await page.mouse.down()
        await page.mouse.move(x + width / 2 + 24, y + height / 2)
        await page.locator('canvas[data-pet-hand=stroke]').waitFor()
        await page.mouse.up()
        await page.locator('.pet-stage:not([data-motion=idle]):not([data-motion=none])').waitFor()
        assert.notEqual(await stage.getAttribute('data-motion'), 'grab')
        await canvas.press('Enter')
        await pair('happy', kind === 'cat' ? 'love' : 'happy')
        await page.keyboard.down('Space')
        assert.equal(await stage.getAttribute('data-motion'), 'happy')
        await page.keyboard.up('Space')
        await pair(kind === 'cat' ? 'knead' : 'pant', 'happy')
        assert.equal(await active(motion), 'auto')
        assert.equal(await active(expression), 'auto')
        await expression.locator('button[value=surprised]').click()
        await page.locator('.pet-stage[data-expression=surprised]').waitFor()
        const curious = await stage.getAttribute('data-motion')
        assert.ok(kind === 'cat' ? curious === 'listen' : ['tilt', 'sniff'].includes(curious))
        await motion.locator('button[value=run]').click()
        await canvas.press('Enter')
        await pair('run', 'surprised')
        await expression.locator('button[value=auto]').click()
        await pair('run', 'happy')
        await motion.locator('button[value=shake]').click()
        await pair('shake', 'wink')
        await automatic.click()
        await pair('idle', 'normal')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await pair('none', 'normal')
        assert.equal(await motion.locator('[aria-pressed=true]').count(), 0)
        assert.deepEqual(await storage(kind), saved)
    }

    // Check the actual camera path with body playback paused. A second click
    // mid-reveal must leave the latest design editable and both edits undoable.
    async function checkRandomize(kind, animate) {
        const original = await storage(kind)
        if (animate) await page.emulateMedia({ reducedMotion: 'no-preference' })
        const turns = await page.evaluate(async animate => {
            const axis = document.querySelector('.pet-axes path')
            const rest = axis.getAttribute('d')
            const button = document.querySelector('.pet-random')
            button.click()
            let moved = false
            const start = performance.now()
            do {
                await new Promise(resolve => requestAnimationFrame(resolve))
                if (axis.getAttribute('d') !== rest) {
                    if (!moved && animate) button.click()
                    moved = true
                } else if (moved) break
            } while (performance.now() - start < (animate ? 5000 : 650))
            return { moved, settled: axis.getAttribute('d') === rest }
        }, animate)
        assert.deepEqual(turns, { moved: animate, settled: true })
        assert.notDeepEqual(await storage(kind), original)
        if (animate) {
            await page.emulateMedia({ reducedMotion: 'reduce' })
            await page.keyboard.press('Control+z')
        }
        await page.keyboard.press('Control+z')
        assert.deepEqual(await storage(kind), original)
    }

    // Seed drafts on the legacy entry route only. Reloading a workshop
    // later must restore the changes made through the inspector.
    const cat = presetCat('siamese')
    const dog = {
        ...presetDog('shiba'), legScale: 125, head: 'narrow', muzzle: 'long',
        marks: { brows: '#dbad63', paint2: '#623014' },
        markingMap: { face: Array(5).fill('......'), snout: ['2..', '.2.', '..2', '2.2'] },
    }
    await page.addInitScript(({ cat, dog }) => {
        if (location.pathname !== '/pet') return
        localStorage.setItem('voxelPet.cat.v1', JSON.stringify(cat))
        localStorage.setItem('voxelPet.dog.v1', JSON.stringify(dog))
    }, { cat, dog })
    if (!built) {
        await page.goto(origin + '/pet/cat')
        await page.locator('.pet-header a.pet-from-photo').click({ timeout: 30_000 })
        await page.waitForURL(origin + '/pet/generate')
        const model = page.locator('.pg-model canvas[aria-hidden=false]')
        await page.locator('.pg-model img').waitFor()
        assert.equal(await page.locator('.pg-model canvas').count(), 0)
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        for (const id of ['shiba', 'ragdoll']) {
            if (id === 'ragdoll') await page.locator('.pg-breeds button').last().click()
            await model.waitFor()
            assert.equal(await page.locator('.pg-preview .pg-row button').count(), 0)
            assert.equal(await page.locator('.pg-pair').getAttribute('data-breed'), id)
            const frame = await model.screenshot()
            await page.waitForTimeout(500)
            assert.ok(!frame.equals(await model.screenshot()), id + ' should move')
            await model.press('Escape')
            await page.waitForTimeout(150)
            const paused = await model.screenshot()
            await page.waitForTimeout(350)
            assert.ok(paused.equals(await model.screenshot()), id + ' should hold its pose')
            await model.press('Escape')
        }
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.locator('.pg-model img').waitFor()
    }
    await page.goto(origin + '/pet?species=cat&ref=check#workshop')
    await editor('cat')
    await page.waitForFunction(() => document.querySelector('.pet-stage-canvas')?.width > 300)
    assert.equal(page.url(), origin + '/pet/cat?species=cat&ref=check#workshop')
    await checkEditor(catMotions)
    await checkReactions('cat')
    const faceGroup = page.getByRole('group', { name: 'Face Shape', exact: true })
    const selectedFace = () => faceGroup.locator('input:checked').inputValue()
    const applyRagdoll = faceGroup.getByRole('button', { name: 'Apply Ragdoll look' })
    const widthGroup = page.getByRole('group', { name: 'Head Width' })
    const cheeksGroup = page.getByRole('group', { name: 'Cheeks' })
    assert.equal(await selectedFace(), 'classic')
    assert.equal(await widthGroup.locator('label svg').count(), 3)
    assert.equal(await cheeksGroup.locator('input:checked').inputValue(), 'auto')
    await faceGroup.getByText('Ragdoll', { exact: true }).click()
    assert.deepEqual(await storage('cat'), { ...cat, face: 'ragdoll' })
    await widthGroup.getByText('Wide', { exact: true }).click()
    await cheeksGroup.getByText('Full', { exact: true }).click()
    await page.getByRole('group', { name: 'Muzzle' }).getByText('Flat', { exact: true }).click()
    const shaped = { ...cat, face: 'ragdoll', head: 'wide', cheeks: 'full', muzzle: 'flat' }
    assert.deepEqual(await storage('cat'), shaped)
    // The full look is separate from the face radio and is one undo step.
    await applyRagdoll.click()
    assert.deepEqual(await storage('cat'), presetCat('ragdoll'))
    assert.ok(await applyRagdoll.isDisabled())
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage('cat'), shaped)
    await page.getByRole('tab', { name: 'Coat & Gear' }).click()
    const nose = page.getByRole('group', { name: 'Nose Color' })
    await nose.getByTitle('Rose Pink').click()
    assert.deepEqual(await storage('cat'), { ...shaped, nose: '#e4959c' })
    await nose.getByText('Auto', { exact: true }).click()
    assert.deepEqual(await storage('cat'), shaped)
    const faceColors = page.getByRole('group', { name: 'Calico Face Colors' })
    assert.equal(await faceColors.count(), 0)
    await page.getByRole('group', { name: 'Pattern', exact: true }).getByText('Calico', { exact: true }).click()
    await faceColors.getByRole('radio', { name: 'Default' }).press('ArrowRight')
    assert.deepEqual(await storage('cat'), { ...shaped, pattern: 'calico', calicoFace: 'flipped' })
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage('cat'), { ...shaped, pattern: 'calico' })
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage('cat'), shaped)
    await page.getByRole('tab', { name: 'Parts' }).click()
    for (let step = 0; step < 6; step++) await page.keyboard.press('Control+z')
    assert.deepEqual(await storage('cat'), cat)
    // Pre-face drafts keep their original geometry even when the breed is Ragdoll.
    const legacy = { ...presetCat('ragdoll'), legScale: 100, bodyScale: 100, coat: '#eef0f2', accent: '#5a4b43', eyes: '#48a3f0' }
    delete legacy.face
    await page.evaluate(pet => localStorage.setItem('voxelPet.cat.v1', JSON.stringify(pet)), legacy)
    await page.reload()
    await editor('cat')
    assert.equal(await selectedFace(), 'classic')
    // Loading the old draft persists its historic shape before the first edit.
    assert.deepEqual(await storage('cat'), { ...legacy, face: 'classic' })
    await faceGroup.getByRole('radio', { name: 'Classic' }).press('ArrowRight')
    assert.deepEqual(await storage('cat'), { ...legacy, face: 'ragdoll' })
    await page.reload()
    await editor('cat')
    assert.equal(await selectedFace(), 'ragdoll')
    await page.evaluate(pet => localStorage.setItem('voxelPet.cat.v1', JSON.stringify(pet)), cat)
    await page.reload()
    await editor('cat')
    await checkRandomize('cat', false)
    await checkRandomize('cat', true)
    await motion.locator('button[value=groom]').click()
    assert.equal(await active(motion), 'groom')
    await motion.locator('button[value=roll]').click()
    await expression.locator('button[value=wink]').click()
    assert.deepEqual(await storage('cat'), cat)

    const catContext = await canvas.evaluateHandle(el => el.getContext('webgl2'))
    await page.locator('a[href="/pet/dog"]:visible').first().click()
    await editor('dog')
    assert.equal(page.url(), origin + '/pet/dog')
    assert.deepEqual(await storage(), dog)
    assert.ok(await catContext.evaluate(gl => gl.isContextLost()), 'detached canvas should release its WebGL context')
    await catContext.dispose()
    await checkEditor(dogMotions)
    await checkReactions('dog')
    await checkRandomize('dog', true)

    const furGroup = page.getByRole('tabpanel', { name: 'Parts' }).getByRole('group', { name: 'Fur Type' })
    assert.equal(await furGroup.locator('input:checked').inputValue(), dog.fur)
    await furGroup.getByText('Curly', { exact: true }).click()
    assert.deepEqual(await storage(), { ...dog, fur: 'curly' })
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), dog)

    // Optional shape controls remain keyboard accessible and undo to the original v1 fields.
    for (const name of ['Head Height', 'Body Length']) {
        await page.getByRole('group', { name, exact: true }).getByRole('radio', { name: 'Default' }).press('ArrowRight')
    }
    const earGroup = page.getByRole('group', { name: 'Ears', exact: true })
    assert.equal(await earGroup.locator('label svg').count(), 11)
    await earGroup.getByText('Pointed Ears', { exact: true }).click()
    const shapedDog = { ...dog, headHeight: 'tall', bodyLength: 'long', earStyle: 'pointed', ears: 'upright' }
    assert.deepEqual(await storage(), shapedDog)
    await page.getByRole('tab', { name: 'Face & Gear' }).click()
    const profile = page.getByRole('group', { name: 'Face Profile' })
    await profile.getByText('Chihuahua', { exact: true }).click()
    assert.deepEqual(await storage(), { ...shapedDog, faceStyle: 'chihuahua' })
    await profile.getByText('Default', { exact: true }).click()
    assert.deepEqual(await storage(), shapedDog)
    for (let step = 0; step < 5; step++) await page.keyboard.press('Control+z')
    await page.getByRole('tab', { name: 'Parts' }).click()
    assert.deepEqual(await storage(), dog)

    // The same head setting is available immediately in Parts and in Face & Gear.
    const headGroup = page.getByRole('group', { name: 'Head Shape' })
    const selectedHead = () => headGroup.locator('input:checked').inputValue()
    assert.equal(await selectedHead(), dog.head)
    assert.equal(await headGroup.locator('label svg').count(), 3)
    await headGroup.getByText('Wide', { exact: true }).click()
    assert.deepEqual(await storage(), { ...dog, head: 'wide' })
    await page.getByRole('tab', { name: 'Face & Gear' }).click()
    assert.equal(await selectedHead(), 'wide')
    await headGroup.getByText('Narrow', { exact: true }).click()
    await page.getByRole('tab', { name: 'Parts' }).click()
    assert.equal(await selectedHead(), 'narrow')
    await page.keyboard.press('Control+z')
    assert.equal(await selectedHead(), 'wide')
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), dog)

    await page.locator('.pet-tab').first().focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.getByRole('group', { name: 'Fur Type' }).count(), 0)
    await page.locator('.pet-paint summary').click()
    const cells = page.locator('.pet-paint-grid button')
    assert.equal(await cells.count(), 30)
    assert.ok(await cells.nth(12).isDisabled())
    await cells.first().click()
    const painted = await storage()
    assert.equal(painted.markingMap.face[0], '1.....')

    await page.locator('.pet-paint summary').click()

    // A continuous picker interaction becomes exactly one undo step.
    await page.locator('input[id$="-coat-custom"]').evaluate(input => {
        for (const value of ['#660000', '#661111', '#663322']) {
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const edited = { ...painted, coat: '#663322' }
    assert.deepEqual(await storage(), edited)

    await page.locator('a[href="/pet/cat"]:visible').first().click()
    await editor('cat')
    assert.equal(await active(motion), 'roll')
    assert.equal(await active(expression), 'wink')
    await page.goBack()
    await editor('dog')
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), painted)
    await page.keyboard.press('Control+Shift+z')
    assert.deepEqual(await storage(), edited)
    await page.setViewportSize({ width: 375, height: 744 })
    await page.reload()
    await editor('dog')
    assert.deepEqual(await storage(), edited)
    await page.evaluate(() => document.fonts.ready)
    const layout = await page.locator('.pet-workshop').evaluate(el => ({
        scroll: el.scrollTop, overflow: el.scrollWidth - el.clientWidth,
        width: el.querySelector('.pet-choice-label').getBoundingClientRect().width,
    }))
    assert.equal(layout.scroll, 0)
    assert.equal(layout.overflow, 0)
    assert.ok(await panel.evaluate(el => el.scrollHeight === el.clientHeight), 'mobile uses a single page scroller')
    assert.ok(await page.locator('.pet-header .pet-cloud > span:last-child').isVisible())
    assert.ok(layout.width >= 44)
    assert.ok(await canvas.evaluate(el => Boolean(el.getContext('webgl2'))))
    assert.equal(await selectedHead(), edited.head)

    // An icon with a clipped label still has an accessible name. Hit the text itself.
    const randomLabel = page.locator('.pet-random span')
    for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 744 })
        assert.ok(await randomLabel.evaluate(label => {
            const rect = label.getBoundingClientRect()
            const save = document.querySelector('.pet-header .pet-cloud').getBoundingClientRect()
            const y = rect.y + rect.height / 2
            return rect.width > 1 && y > save.top && y < save.bottom
                && document.elementFromPoint(rect.x + rect.width / 2, y) === label
        }), `Randomize text is visible beside Save at ${width}px`)
    }
    await randomLabel.click()
    assert.notDeepEqual(await storage(), edited)
    await page.locator('.pet-stage .pet-history button').first().click()
    assert.deepEqual(await storage(), edited)

    // Each row scrolls independently, and browsing alone must not change playback.
    await page.getByRole('button', { name: 'More motions' }).click()
    assert.ok(await motion.evaluate(el => el.scrollLeft > 0))
    assert.equal(await expression.evaluate(el => el.scrollLeft), 0)
    assert.equal(await motion.locator('[aria-pressed=true]').count(), 0)
    await motion.locator('button[value=hug]').click()
    assert.equal(await active(motion), 'hug')
    await expression.locator('button[value=angry]').click()
    assert.equal(await active(expression), 'angry')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    assert.equal(await active(expression), 'smug')
    assert.equal(await active(motion), 'hug')
    await motion.locator('button[value=hug]').click()
    assert.equal(await motion.locator('[aria-pressed=true]').count(), 0)
    assert.deepEqual(await storage(), edited)

    // The toolbar stays available above the inspector on small screens.
    await page.locator('.pet-tab').last().click()
    await page.locator('.pet-tabpanel:not([hidden]) input:not(:checked) + .pet-choice-label').first().click()
    await page.locator('.pet-stage .pet-history button').first().click()
    assert.deepEqual(await storage(), edited)

    // Change the model while the GPU context is actually unavailable.
    const loss = await canvas.evaluateHandle(el => el.getContext('webgl2').getExtension('WEBGL_lose_context'))
    await loss.evaluate(extension => extension.loseContext())
    await page.locator('.pet-stage [role=alert]').waitFor()
    assert.ok(await idle.isDisabled())
    await reset.click()
    assert.deepEqual(await storage(), presetDog('shiba'))
    await loss.evaluate(extension => extension.restoreContext())
    await page.locator('.pet-stage [role=alert]').waitFor({ state: 'hidden' })
    assert.equal(await canvas.evaluate(el => el.getContext('webgl2').isContextLost()), false)
    await loss.dispose()
    assert.ok(await idle.isEnabled())
    assert.deepEqual(await storage(), presetDog('shiba'))
    await page.keyboard.press('Control+z')
    assert.deepEqual(await storage(), edited)

    // A blocked browser save must leave editing and account saves accessible.
    await page.evaluate(() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('voxelPet.')) throw new DOMException('Storage full', 'QuotaExceededError')
            return write.call(this, key, value)
        }
    })
    await reset.click()
    const warning = page.getByRole('alert').filter({ hasText: /save your changes/i })
    await warning.waitFor()
    assert.doesNotMatch(await warning.innerText(), /JSON|GLB/i)
    assert.deepEqual(await storage(), edited)
    await page.locator('.pet-header .pet-cloud').click()
    await page.getByRole('dialog').waitFor()

    // Verify that the actual application still works on a non-WebGL device.
    await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === 'webgl2' ? null : getContext.call(this, type, ...args)
        }
    })
    await page.reload()
    await page.locator('.pet-stage [role=alert]').waitFor()
    assert.ok(await idle.isDisabled())
    await reset.click()
    assert.deepEqual(await storage(), presetDog('shiba'))
    assert.doesNotMatch(await page.locator('.pet-stage [role=alert]').innerText(), /GLB/i)

    // The public announcements work without a login, an API or WebGL.
    await page.setViewportSize({ width: 1280, height: 800 })
    const appsLink = page.locator('header a[href="/pet/apps"]:visible')
    await appsLink.click()
    const apps = page.locator('.pet-apps-grid')
    await apps.waitFor()
    assert.equal(await page.title(), 'EntropyDrop Pets')
    assert.equal(await page.locator('.pet-apps-heading h1').textContent(), 'EntropyDrop Pets')
    assert.equal(await appsLink.getAttribute('aria-current'), 'page')
    assert.deepEqual(await apps.locator('h2').allTextContents(), ['macOS', 'Android', 'Windows', 'Export for Codex'])
    assert.equal(await apps.getByText('Coming soon', { exact: true }).count(), 3)
    assert.equal(await apps.locator('a, button').count(), 1)
    assert.equal(await apps.getByRole('link', { name: 'Choose a pet' }).getAttribute('href'), '/pet/discover')
    assert.deepEqual(errors, [])
    console.log('Passed routes, toolbar, customization scrolling, pixel gloves, petting and orbit, motion and expression controls, random transitions, reduced motion, editing, undo, mobile, storage and WebGL fallback checks.')
}

let browser
try {
    if (!built) await server.listen()
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`
    browser = await chromium.launch({
        channel: process.env.CHROME_CHANNEL || 'chrome',
        ignoreDefaultArgs: ['--hide-scrollbars'],
        args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
    })
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(15_000)
    await check(page, origin)
} finally {
    await browser?.close()
    await server.close()
}

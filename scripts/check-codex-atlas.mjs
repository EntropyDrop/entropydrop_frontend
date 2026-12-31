// From the frontend root: node scripts/check-codex-atlas.mjs [output-directory] [--all] [--motions]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { PRESETS as dogs } from '@entropydrop/voxel-pet/dog'
import { PRESETS as cats } from '@entropydrop/voxel-pet/cat'

const out = process.argv.slice(2).find(arg => !arg.startsWith('--'))
if (out) await mkdir(out, { recursive: true })
const source = await build({
    stdin: {
        contents: `
            import { createCodexAtlas } from './src/pages/petLibrary/codexAtlas'
            import { codexMotions } from './src/pages/petLibrary/codexMotions'
            import { presetCat } from '@entropydrop/voxel-pet/cat'
            import { presetDog } from '@entropydrop/voxel-pet/dog'
            globalThis.tools = { createCodexAtlas, codexMotions, presetCat, presetDog }
        `,
        resolveDir: process.cwd(),
    },
    bundle: true, write: false,
})
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking'] })
try {
    const page = await browser.newPage({ offline: true })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addScriptTag({ content: source.outputFiles[0].text })
    const designs = process.argv.includes('--all') ? [
        ...Object.keys(dogs).map(name => ['dog', name]),
        ...Object.keys(cats).map(name => ['cat', name]),
    ] : [
        ['dog', 'corgi'], ['cat', 'orange-tabby'],
        ['dog', 'bloodhound', { legScale: 55, bodyScale: 145, accessory: 'bandana' }],
        ['cat', 'ragdoll', { legScale: 155, bodyScale: 70, accessory: 'bell' }],
    ]
    // Exercise each option at least once without a Cartesian product.
    const motions = await page.evaluate(() => globalThis.tools.codexMotions)
    const cases = designs.flatMap(([species, preset, options]) => {
        const entries = Object.entries(motions[species])
        const length = process.argv.includes('--motions') ? Math.max(...entries.map(([, ids]) => ids.length)) : 1
        return Array.from({ length }, (_, i) => ({
            species, preset, options, name: i ? preset + '-' + i : preset,
            choices: i ? Object.fromEntries(entries.map(([key, ids]) => [key, ids[i % ids.length]])) : {},
        }))
    })
    for (const { species, preset, options, choices, name } of cases) {
        const result = await page.evaluate(async ({ species, preset, options, save, choices }) => {
            const { createCodexAtlas, presetDog, presetCat } = globalThis.tools
            const config = { ...(species === 'dog' ? presetDog : presetCat)(preset), ...options }
            const before = JSON.stringify(config)
            const controller = new AbortController()
            const start = performance.now()
            let completed = -1
            const expectedFrames = 77
            const atlas = createCodexAtlas({ species, config })
            let blob
            try {
                await atlas.render(choices, controller.signal, (count, total) => {
                    if (total !== expectedFrames || count !== completed + 1) throw Error('Invalid progress')
                    completed = count
                })
                blob = await atlas.encode()
            } finally { atlas.dispose() }
            if (completed !== expectedFrames || before !== JSON.stringify(config)) throw Error('Incomplete export or mutated design')
            const duration = Math.round(performance.now() - start)
            const image = await createImageBitmap(blob)
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const context = canvas.getContext('2d', { willReadFrequently: true })
            context.drawImage(image, 0, 0)
            image.close()
            const counts = Array.from({ length: 17 }, (_, row) => (row === 9 || row === 10) ? 8 : 4)
            const gaze = new Set()
            const travel = new Set()
            for (const [row, count] of counts.entries()) {
                const poses = new Set()
                for (let col = 0; col < 8; col++) {
                    const { data } = context.getImageData(col * 192, row * 208, 192, 208)
                    let pixels = 0
                    let hash = 0
                    for (let i = 0; i < data.length; i += 4) {
                        const alpha = data[i + 3]
                        hash = Math.imul(hash ^ alpha, 16777619) ^ (data[i] << 16 | data[i + 1] << 8 | data[i + 2])
                        if (!alpha) continue
                        const x = (i / 4) % 192
                        const y = Math.floor(i / (4 * 192))
                        if (x < 3 || x >= 189 || y < 3 || y >= 205) throw Error('Clipped cell ' + [row, col])
                        pixels++
                    }
                    const neutral = row === 0 && col === 6
                    const used = col < count || neutral
                    if (used ? pixels < 50 || pixels > 192 * 208 * .95 : pixels) throw Error('Invalid cell ' + [row, col])
                    if (col < count) poses.add(hash)
                    if (row === 9 || row === 10 || neutral) gaze.add(hash)
                    if ((row === 1 || row === 2 || row >= 11) && col < count) travel.add(hash)
                }
                if (poses.size !== count) throw Error(preset + ' repeated frames in row ' + row + JSON.stringify(choices))
            }
            if (gaze.size !== 17) throw Error(preset + ' missing gaze direction: ' + gaze.size)
            if (travel.size !== 32) throw Error(preset + ' repeated travel frames: ' + travel.size)
            const url = save && await new Promise(resolve => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result)
                reader.readAsDataURL(blob)
            })
            return { width: canvas.width, height: canvas.height, bytes: blob.size, type: blob.type, duration, url }
        }, { species, preset, options, save: !!out, choices })
        assert.equal(result.type, 'image/png')
        assert.equal(result.width, 1536)
        assert.equal(result.height, 3536)
        assert.ok(result.bytes < 2 * 1024 * 1024)
        console.log(name, result.bytes, 'bytes', result.duration, 'ms')
        if (out) await writeFile(join(out, name + '.png'), Buffer.from(result.url.split(',')[1], 'base64'))
    }
    // An interrupted render must never leave stale frames in the live atlas.
    await page.evaluate(async () => {
        const { createCodexAtlas, presetCat } = globalThis.tools
        const pet = { species: 'cat', config: presetCat('calico') }
        const atlas = createCodexAtlas(pet)
        const controller = new AbortController()
        const signal = new AbortController().signal
        const pixels = sheet => sheet.canvas.getContext('2d').getImageData(0, 0, 1536, 3536).data
        const original = createCodexAtlas(pet)
        try {
            await original.render({}, signal, () => {})
            await atlas.render({ running: 'groom', idle: 'sleep' }, signal, () => {})
            try {
                await atlas.render({ jumping: 'stalk' }, controller.signal, count => {
                    if (count === 2) controller.abort()
                    if (count > 2) throw Error('Render continued after abort')
                }, 'jumping')
                throw Error('Missed cancellation')
            } catch (error) { if (error.name !== 'AbortError') throw error }
            const order = []
            await atlas.render({}, signal, (_completed, _total, state) => {
                if (state) order.push(state)
            }, 'running')
            if (order[0] !== 'running' || new Set(order).size !== 8) throw Error('Missing live preview')
            const expected = pixels(original)
            if (!pixels(atlas).every((value, i) => expected[i] === value)) throw Error('Stale frames after edits')
        } finally {
            atlas.dispose()
            original.dispose()
        }
    })
    assert.deepEqual(errors, [])
} finally { await browser.close() }

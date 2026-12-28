// From the frontend root: node scripts/check-codex-atlas.mjs [output-directory] [--all] [--v3]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { PRESETS as dogs } from '@entropydrop/voxel-pet/dog'
import { PRESETS as cats } from '@entropydrop/voxel-pet/cat'

const version = process.argv.includes('--v3') ? 3 : 2
const out = process.argv.slice(2).find(arg => !arg.startsWith('--'))
if (out) await mkdir(out, { recursive: true })
const source = await build({
    stdin: {
        contents: `
            import { renderCodexAtlas } from './src/pages/petLibrary/codexAtlas'
            import { presetCat } from '@entropydrop/voxel-pet/cat'
            import { presetDog } from '@entropydrop/voxel-pet/dog'
            globalThis.tools = { renderCodexAtlas, presetCat, presetDog }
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
    for (const [species, preset, options] of designs) {
        const result = await page.evaluate(async ({ species, preset, options, save, version }) => {
            const { renderCodexAtlas, presetDog, presetCat } = globalThis.tools
            const config = { ...(species === 'dog' ? presetDog : presetCat)(preset), ...options }
            const before = JSON.stringify(config)
            const controller = new AbortController()
            const start = performance.now()
            let completed = -1
            const expectedFrames = version === 3 ? 77 : 74
            const blob = await renderCodexAtlas({ species, config }, controller.signal, (count, total) => {
                if (total !== expectedFrames || count !== completed + 1) throw Error('Invalid progress')
                completed = count
            }, version)
            if (completed !== expectedFrames || before !== JSON.stringify(config)) throw Error('Incomplete export or mutated design')
            const duration = Math.round(performance.now() - start)
            const image = await createImageBitmap(blob)
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const context = canvas.getContext('2d', { willReadFrequently: true })
            context.drawImage(image, 0, 0)
            image.close()
            const counts = version === 3
                ? Array.from({ length: 17 }, (_, row) => (row === 9 || row === 10) ? 8 : 4)
                : [6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8]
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
                if (poses.size < 2) throw Error('No motion in row ' + row)
            }
            if (gaze.size !== 17) throw Error(preset + ' missing gaze direction: ' + gaze.size)
            if (version === 3 && travel.size !== 32) throw Error(preset + ' repeated travel frames: ' + travel.size)
            const url = save && await new Promise(resolve => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result)
                reader.readAsDataURL(blob)
            })
            return { width: canvas.width, height: canvas.height, bytes: blob.size, type: blob.type, duration, url }
        }, { species, preset, options, save: !!out, version })
        assert.equal(result.type, 'image/png')
        assert.equal(result.width, 1536)
        assert.equal(result.height, version === 3 ? 3536 : 2288)
        assert.ok(result.bytes < 2 * 1024 * 1024)
        console.log(preset, result.bytes, 'bytes', result.duration, 'ms')
        if (out) await writeFile(join(out, preset + '.png'), Buffer.from(result.url.split(',')[1], 'base64'))
    }
    const aborted = await page.evaluate(async version => {
        const { renderCodexAtlas, presetCat } = globalThis.tools
        const controller = new AbortController()
        try {
            await renderCodexAtlas({ species: 'cat', config: presetCat('calico') }, controller.signal, count => {
                if (count === 2) controller.abort()
                if (count > 2) throw Error('Render continued after abort')
            }, version)
        } catch (error) { return error.name }
    }, version)
    assert.equal(aborted, 'AbortError')
    assert.deepEqual(errors, [])
} finally { await browser.close() }

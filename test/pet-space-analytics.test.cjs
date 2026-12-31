const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const path = require('node:path')

const script = buildSync({
    stdin: {
        contents: `
            export * from './src/utils/analytics'
            export * from './src/utils/petAnalyticsValues'
            export * from './src/pages/petLibrary/metrics'
            export * from './src/utils/spaceAnalytics'
        `,
        resolveDir: path.resolve(__dirname, '..'),
    },
    platform: 'node', write: false, bundle: true, format: 'cjs',
    define: { 'import.meta.env': '{ "MODE": "production" }' },
}).outputFiles[0].text

function setup(t, options = {}) {
    const module = { exports: {} }
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'https://entropydrop.com/space/intro?token=PRIVATE#pet=PRIVATE', pretendToBeVisual: true,
    })
    t.after(() => dom.window.close())
    const { window } = dom
    const { document, location, localStorage, sessionStorage, navigator } = window
    vm.runInNewContext(script, {
        module, window, document, location, localStorage, sessionStorage, navigator, URL, URLSearchParams,
    })
    const helpers = module.exports
    const events = []
    window.umami = { track(callback) {
        const result = window.edBeforeSend('event', callback({ website: 'website' }))
        if (result) events.push(JSON.parse(JSON.stringify(result)))
    } }
    if (options.optOut) localStorage.setItem('umami.disabled', '1')
    helpers.installAnalytics('website', 'https://analytics.entropydrop.com/script.js')
    document.querySelector('script')?.dispatchEvent(new window.Event('load'))
    helpers.setAnalyticsAudience(options.admin ? 'excluded' : 'free', 'en')
    function summary(value) {
        sessionStorage.setItem('space.offline.metrics.v1', JSON.stringify(value))
        window.dispatchEvent(new window.Event('pageshow'))
        assert.equal(sessionStorage.getItem('space.offline.metrics.v1'), null)
    }
    return { helpers, events, summary }
}

test('pet telemetry covers selectable breeds, expressions and motions without loading the workshop on entry', async t => {
    const { helpers } = setup(t)
    const [dog, cat, workshop] = await Promise.all(['dog', 'cat', 'workshop'].map(name =>
        import('@entropydrop/voxel-pet/' + name)))
    const catalog = helpers.petAnalyticsValues
    assert.deepEqual(new Set(catalog.breed), new Set([...Object.keys(dog.PRESETS), ...Object.keys(cat.PRESETS)]))
    assert.deepEqual(new Set(catalog.expression), new Set(workshop.EXPRESSION_OPTIONS.map(([id]) => id)))
    assert.deepEqual(new Set(catalog.motion), new Set(['auto', ...dog.ANIMATION_OPTIONS.concat(cat.ANIMATION_OPTIONS)
        .map(([id]) => id).filter(id => id !== 'grab')]))
})

test('pet events minimize free text and never mark auto-saving as a deliberate use', t => {
    const { helpers, events } = setup(t)
    const { track, trackOnce, trackPetExport, photoFailure, petWait } = helpers
    assert.equal(photoFailure('PRIVATE', 429), 'busy')
    assert.equal(photoFailure('PRIVATE', 503), 'request')
    assert.equal(photoFailure('pet_private_pro_required'), 'pro_required')
    assert.equal(petWait(Date.now() - 35_000).wait, '30to60')
    assert.equal(petWait(undefined).wait, undefined)
    trackOnce('pet_generate', 'PRIVATE', { visibility: 'public', mode: 'photo', filename: 'PRIVATE' })
    trackOnce('pet_generate', 'PRIVATE', {})
    track('pet_result_view', { species: 'cat', breed: 'ragdoll', motion: 'PRIVATE', expression: 'PRIVATE' })
    assert.deepEqual(events.map(event => event.name), ['pet_generate', 'pet_result_view'])
    trackPetExport('cat', 'codex_zip')
    assert.deepEqual(events.slice(-2).map(event => event.name), ['pet_export', 'pet_use'])
    assert.equal(events[1].data.breed, 'ragdoll')
    assert.equal(events.at(-1).data.format, 'codex_zip')
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/)
})

test('offline world summary is consumed exactly once on a same-tab return, never replays raw storage', t => {
    const { helpers, events, summary } = setup(t)
    helpers.installOfflineSpaceAnalytics()
    const now = Date.now()
    const valid = { updated: now, world: 'nature', ready: true, played: true, duration: '5to15m', id: 'PRIVATE' }
    summary({ ...valid, updated: now - 1800001 })
    summary({ ...valid, updated: now + 60_000 })
    summary({ ...valid, world: 'PRIVATE' })
    summary({ ...valid, ready: false })
    assert.equal(events.length, 0)
    summary(valid)
    assert.deepEqual(events.map(event => event.name), ['space_ready', 'space_play_5m', 'space_play_duration'])
    assert.equal(events[2].data.duration, '5to15m')
    assert.equal(events[0].data.source, 'offline_return')
    summary({ updated: now, failure: 'webgpu', world: 'copper-metropolis' })
    assert.equal(events[3].name, 'space_load_failed')
    assert.equal(events[3].data.reason, 'webgpu')
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/)
})

test('offline re-entry clears the summary even when admin or opted out', t => {
    for (const options of [{ admin: true }, { optOut: true }]) {
        const { helpers, events, summary } = setup(t, options)
        helpers.installOfflineSpaceAnalytics()
        summary({ updated: Date.now(), world: 'nature', ready: true })
        assert.equal(events.length, 0)
    }
})

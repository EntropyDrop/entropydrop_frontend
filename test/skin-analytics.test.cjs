const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const { build } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')
const { MemoryRouter } = require('react-router-dom')

const code = build({
    stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
        export { GeneratePage } from './src/pages/GeneratePage'
        export { useDiscoverySearch } from './src/pages/discovery/useDiscoverySearch'
        export { useAnalyticsExposure } from './src/hooks/useAnalyticsExposure'
        export * from './src/utils/skinAnalytics'
        export { default as current } from './src/constants/locales/en'
    ` },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-router-dom'],
    plugins: [{ name: 'skin-test', setup(b) {
        b.onResolve({ filter: /^(?:@iconify\/react|framer-motion|\.\/LazyMCModal|\.\/GenerationSignIn)$|\/(?:components\/(?:GeneratedLicenseCard|PageContainer|Footer|SEO|utils|LoadingPlaceholder|ConfirmModal)|hooks\/(?:useAuthSession|useCurrentUser|useSkinLicensePolicy)|utils\/(?:api|httpClient|analytics|alert|date)|analytics)$/ },
            () => ({ path: 'skin-test', external: true }))
    } }],
}).then(result => result.outputFiles[0].text)

async function setup(t, apiFetch) {
    const { window } = new JSDOM('<div id="root"></div>', { url: 'https://example.test/skin/generate', pretendToBeVisual: true })
    const { document } = window
    const old = { window: global.window, document: global.document, IS_REACT_ACT_ENVIRONMENT: global.IS_REACT_ACT_ENVIRONMENT }
    Object.assign(global, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
    const root = require('react-dom/client').createRoot(document.getElementById('root'))
    t.after(async () => {
        await React.act(() => root.unmount())
        Object.assign(global, old)
        window.close()
    })
    const events = []
    const keys = new Set()
    const passthrough = ({ children }) => children
    const mocks = {
        canMeasure: () => true,
        track(name, props) { events.push([name, { ...props }]) },
        trackOnce(name, key, props) {
            if (keys.has(name + key)) return
            keys.add(name + key)
            mocks.track(name, props)
        },
        useAuthSession: () => 'secret-account',
        useCurrentUser: () => ({ user: { is_pro: false, text_to_skin_enabled: true }, refresh() {} }),
        useSkinLicensePolicy: () => ({ ready: true, code: 'cc-by-nc-4.0' }),
        apiFetch, apiResponseJson: r => r.json(), formatDate: () => '', showError() {},
        PageContainer: passthrough, Icon: () => null, SEO: () => null, Footer: () => null, GeneratedLicenseCard: () => null,
        AnimatePresence: passthrough, motion: { div: passthrough }, ConfirmModal: () => null,
        MCModal: ({ submission }) => React.createElement('output', {}, submission ? 'new' : 'old'),
        Skin2D: async () => ({ toDataURL: () => 'data:image/png,preview' }),
    }
    const module = { exports: {} }
    vm.runInNewContext(await code, {
        module, exports: module.exports, require: name => name === 'skin-test' ? mocks : require(name),
        window, document, URLSearchParams, FormData, AbortController, setInterval, clearInterval,
        setTimeout, clearTimeout, console, Date,
    })
    return { ...module.exports, events, document, window, render: element => React.act(() => root.render(element)) }
}

test('only accepted skin submissions progress to ready, even with previous successful history', async t => {
    let submitted = false
    const env = await setup(t, async (url, init) => {
        if (url === '/api/models') return Response.json({ image_to_skin_models: ['SKING_DDJ_v137'], text_to_skin_options: [
            { id: 'text', model_version: 'SKING_DDJ_v137', aux_model_version: 'private-aux' },
        ] })
        if (url.startsWith('/api/generation_credit_cost?')) return Response.json({ credits: 5 })
        if (url.startsWith('/api/generate/queue_status?')) return Response.json({ queued_count: 6 })
        if (url === '/api/generate') {
            assert.equal(init.body.get('measure_stages'), '1')
            submitted = true
            return Response.json({ id: 'secret-job' })
        }
        if (url.startsWith('/api/history?')) {
            assert.match(url, /&timings=1$/)
            const stage_timing = { queue_wait: '15to30', processing: '120to300', poll_delay: '5to15', debug: 'secret' }
            const item = { id: 'old-job', stage_timing, status: 'success', result: '/secret.png', prompt: 'secret-history', mode: 'aigc_text_to_skin' }
            return Response.json({ items: submitted ? [{ ...item, id: 'secret-job' }, item] : [item], page: 1, total_pages: 1 })
        }
        throw new Error('Unexpected request ' + url)
    })
    const { GeneratePage, current, document, window, events } = env
    await env.render(React.createElement(MemoryRouter, null, React.createElement(GeneratePage, { current })))
    assert.deepEqual(events, [])
    const click = label => React.act(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes(label)).click())
    await click(current.generate.modeTextToSkin)
    await React.act(() => {
        const field = document.querySelector('textarea')
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, 'secret-prompt')
        field.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    await click(current.generate.btnGeneratePublic)
    const props = { mode: 'text', model: 'v137', queue: 'long', visibility: 'public', repeat: 'no' }
    assert.deepEqual(events, [
        ['skin_generate_submit', props],
        ['skin_generate_accepted', props],
        ['skin_generate_ready', { ...props, wait: 'lt15', queue_wait: '15to30', processing: '120to300', poll_delay: '5to15' }],
    ])
    assert.equal(document.querySelector('output').textContent, 'new')
    assert.doesNotMatch(JSON.stringify(events), /secret|private-aux/)
})

test('stage properties use only first-poll bands and the time from preview open to texture ready', async t => {
    const env = await setup(t)
    const task = env.skinSubmission('aigc_image_to_skin', 'v137', false, 0, false)
    const timing = { queue_wait: 'lt1', processing: '30to60', poll_delay: '5to15' }
    const ready = env.readySubmission(task, { ...timing, user_id: 'secret', result_load: 'secret' })
    const second = env.readySubmission(ready, { ...timing, poll_delay: 'gte300' })
    assert.equal(second, ready)
    assert.deepEqual({ ...env.elapsedSubmission(second) }, { ...task.props, ...timing, wait: 'lt15' })
    for (const invalid of [null, 42, 'secret', {}, { ...timing, processing: 'secret' }, { ...timing, queue_wait: 100 }]) {
        assert.equal(env.readySubmission(task, invalid), task)
    }
    for (const [ms, band] of [[0, 'lt1'], [999, 'lt1'], [1000, '1to3'], [3000, '3to5'], [5000, '5to15'],
        [15000, '15to30'], [30000, '30to60'], [60000, '60to120'], [120000, '120to300'], [300000, 'gte300']]) {
        assert.deepEqual({ ...env.previewSubmission(ready, 1000, 1000 + ms) }, { ...task.props, ...timing, wait: 'lt15', result_load: band })
    }
    for (const [start, end] of [[undefined, 20], [10, 9], [NaN, 10], [0, Infinity]]) {
        assert.equal(env.previewSubmission(ready, start, end).result_load, undefined)
    }
})

test('raw model paths and error messages are never analytics properties', async t => {
    const env = await setup(t)
    const task = env.skinSubmission('aigc_image_edit_to_skin', '/secret/SKING_DDJ_v137', true, undefined, true)
    assert.equal(task.props.model, 'unknown')
    assert.equal(env.skinSubmission('aigc_image_to_skin', 'SKING_DDJ_v101c', true, 0, false).props.model, 'v101c')
    for (const [ms, wait] of [[0, 'lt15'], [15000, '15to30'], [30000, '30to60'], [60000, '60to120'], [120000, 'gte120']]) {
        assert.equal(env.elapsedSubmission({ ...task, startedAt: Date.now() - ms }).wait, wait)
    }
    assert.equal(env.submissionFailure(403, 'Permission denied'), 'access')
    assert.equal(env.submissionFailure(503, 'Insufficient credits'), 'request')
    assert.equal(env.submissionFailure(429, 'secret rate limit details'), 'rate_limit')
    assert.deepEqual(env.events, [])
    assert.equal(env.submissionFailure(403, 'Insufficient credits'), 'credits')
    assert.deepEqual(env.events, [['credits_insufficient', { product: 'skin' }]])
})

test('background previews wait until visible, then report once under StrictMode', async t => {
    const env = await setup(t)
    const viewed = []
    function Preview({ id }) {
        env.useAnalyticsExposure(id, () => viewed.push(id))
        return null
    }
    Object.defineProperty(env.document, 'hidden', { configurable: true, value: true })
    const render = id => env.render(React.createElement(React.StrictMode, null, React.createElement(Preview, { id })))
    await render('first')
    await render('next')
    assert.deepEqual(viewed, [])
    Object.defineProperty(env.document, 'hidden', { value: false })
    for (let i = 0; i < 2; i++) env.document.dispatchEvent(new env.window.Event('visibilitychange'))
    await render('next')
    assert.deepEqual(viewed, ['next'])
})

test('discovery records only explicit searches without query text or page refetches', async t => {
    const env = await setup(t, async () => Response.json({ items: [], total: 0 }))
    let controller
    function Search() {
        controller = env.useDiscoverySearch('list', env.current)
        return null
    }
    await env.render(React.createElement(Search))
    assert.deepEqual(env.events, [])
    await React.act(() => controller.setQuery('private search term'))
    await React.act(() => controller.handleSearch())
    await React.act(() => controller.goToPage(2))
    await React.act(() => controller.setSortBy('likes'))
    assert.deepEqual(env.events, [['skin_search', { view: 'list', results: 'empty' }]])
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')
const { createRoot } = require('react-dom/client')

const bundle = buildSync({
    stdin: {
        resolveDir: path.resolve(__dirname, '..'),
        contents: `
            export * from './src/utils/analytics'
            export * from './src/pages/edit/useEditorAnalytics'
            export * from './src/utils/lazyModule'
        `,
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'],
}).outputFiles[0].text

function setup(t) {
    const { window } = new JSDOM('<div id="root"></div>', {
        url: 'https://entropydrop.com/skin/edit?id=PRIVATE', pretendToBeVisual: true,
    })
    t.after(() => window.close())
    const { document, location, navigator, localStorage, sessionStorage } = window
    const module = { exports: {} }
    vm.runInNewContext(bundle, {
        module, exports: module.exports, require, window, document, location, navigator, localStorage, sessionStorage,
        URL, URLSearchParams, HTMLScriptElement: window.HTMLScriptElement, HTMLLinkElement: window.HTMLLinkElement,
        HTMLImageElement: window.HTMLImageElement, HTMLVideoElement: window.HTMLVideoElement,
    })
    const api = module.exports
    api.installAnalytics('ed', 'https://analytics.entropydrop.com/script.js')
    const events = []
    window.umami = { track(fn) {
        const item = window.edBeforeSend('event', fn({ website: 'ed', url: 'PRIVATE' }))
        if (item) events.push(JSON.parse(JSON.stringify(item)))
    } }
    document.querySelector('script').dispatchEvent(new window.Event('load'))
    api.setAnalyticsAudience('free', 'en')
    return { ...api, events, window, document }
}

test('rapid edits and undos stay local until one bucketed editor summary on hide or exit', async t => {
    const env = setup(t)
    const old = { window: global.window, document: global.document, IS_REACT_ACT_ENVIRONMENT: global.IS_REACT_ACT_ENVIRONMENT }
    const { events, window, document } = env
    Object.assign(global, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
    const root = createRoot(document.getElementById('root'))
    let session
    function Editor() {
        session = env.useEditorAnalytics('PRIVATE')
        return null
    }
    try {
        await React.act(() => root.render(React.createElement(React.StrictMode, null, React.createElement(Editor))))
        for (let i = 0; i < 700; i++) session.record('change')
        for (let i = 0; i < 698; i++) session.record('undo')
        assert.deepEqual(events.map(e => e.name), ['skin_editor_change', 'skin_editor_undo'])
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        env.track('skin_detail')
        document.dispatchEvent(new window.Event('visibilitychange'))
        window.dispatchEvent(new window.Event('pagehide'))
        assert.equal(events.length, 3, 'hidden summary does not flush other analytics')
        assert.equal(events[2].name, 'skin_editor_session')
        assert.equal(events[2].data.entry, 'direct')
        assert.equal(events[2].data.undos, 'gte51')
        assert.equal(events[2].data.changes, 'gte51')
        Object.defineProperty(document, 'hidden', { value: false })
        document.dispatchEvent(new window.Event('visibilitychange'))
        session.record('change')
        window.history.replaceState({}, '', '/skin?view=PRIVATE')
        await React.act(() => root.unmount())
        const summaries = events.filter(e => e.name === 'skin_editor_session')
        assert.equal(summaries.length, 2)
        assert.equal(summaries[1].url, '/skin/edit')
        assert.equal(summaries[1].data.changes, '1')
        assert.equal(summaries[1].data.undos, '0')
        assert.doesNotMatch(JSON.stringify(events), /PRIVATE|698|700/)
    } finally {
        await React.act(() => root.unmount())
        Object.assign(global, old)
    }
})

test('no summary for idle editors, disabled tracking or an excluded account', t => {
    const env = setup(t)
    const session = env.editorSession()
    session.finish()
    env.window.localStorage.setItem('umami.disabled', '1')
    session.record('undo')
    env.window.localStorage.removeItem('umami.disabled')
    session.finish()
    env.setAnalyticsAudience('excluded', 'en')
    session.record('change')
    session.finish()
    assert.equal(env.events.length, 0)
})

test('module recovery retries the original loader once and emits only allowlisted reasons', async t => {
    const { loadChunk, events, window } = setup(t)
    let calls = 0
    window.setTimeout = cb => cb()
    const failure = new TypeError('Failed to fetch dynamically imported module: https://example.test/PRIVATE')
    const result = await loadChunk(async () => {
        if (++calls > 1) return 'loaded'
        window.dispatchEvent(Object.assign(new window.Event('vite:preloadError'), { payload: failure }))
        window.dispatchEvent(Object.assign(new window.Event('unhandledrejection'), { reason: failure }))
        throw failure
    })
    assert.equal(result, 'loaded')
    assert.equal(calls, 2)
    assert.deepEqual(events.map(e => [e.name, e.data.reason, e.data.failure]), [
        ['resource_failed', 'chunk', 'module'], ['resource_recovered', 'chunk', 'module'],
    ])
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/)
    let persistentCalls = 0
    await assert.rejects(loadChunk(async () => { persistentCalls++; throw failure }), failure)
    assert.equal(persistentCalls, 2)
    assert.equal(events.length, 2)
})

test('chunk retries never mask CSS errors or runtime exceptions, or cross an offline or navigation boundary', async t => {
    const { loadChunk, events, window } = setup(t)
    const offline = new Error('Importing a module script failed')
    const css = new Error('Unable to preload CSS for /PRIVATE')
    const runtime = new Error('unhandled PRIVATE')
    let calls = 0
    window.setTimeout = cb => { window.history.pushState({}, '', '/skin'); cb() }
    for (const payload of [css, runtime, offline]) {
        window.dispatchEvent(Object.assign(new window.Event('vite:preloadError'), { payload }))
        await assert.rejects(loadChunk(async () => { calls++; throw payload }), payload)
    }
    Object.defineProperty(window.navigator, 'onLine', { value: false })
    window.dispatchEvent(Object.assign(new window.Event('vite:preloadError'), { payload: offline }))
    await assert.rejects(loadChunk(async () => { calls++; throw offline }), offline)
    assert.equal(calls, 4)
    assert.deepEqual(events.map(e => e.data.failure), ['css', 'unknown', 'module', 'offline'])
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/)
})

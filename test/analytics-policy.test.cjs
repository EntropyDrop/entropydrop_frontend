const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const vm = require('node:vm')
const path = require('node:path')
const script = buildSync({
    stdin: { contents: "export * from './src/utils/analytics'; export * from './src/utils/analyticsPolicy'", resolveDir: path.resolve(__dirname, '..') },
    bundle: true, platform: 'node', write: false, format: 'cjs',
}).outputFiles[0].text

const origin = 'https://entropydrop.com'
function setup(t, address = origin + '/?utm_source=tiktok&utm_medium=video&utm_campaign=photo_to_pet&utm_content=husky_01&token=PRIVATE#PRIVATE', opt) {
    const { window } = new JSDOM('<html><head><title>PRIVATE</title></head><body></body></html>', {
        url: address, referrer: 'https://www.google.com/search?q=PRIVATE', pretendToBeVisual: true,
    })
    t.after(() => window.close())
    const { document, location, localStorage, sessionStorage, navigator } = window
    const module = { exports: {} }
    vm.runInNewContext(script, { module, window, document, location, localStorage, sessionStorage, navigator,
        URL, URLSearchParams, crypto, TextEncoder, ...Object.fromEntries(['HTMLScriptElement','HTMLLinkElement','HTMLImageElement','HTMLVideoElement'].map(k => [k, window[k]])) })
    const analytics = module.exports
    const events = []
    opt?.(window)
    analytics.installAnalytics('ed', 'https://analytics.entropydrop.com/script.js')
    window.umami = { track(fn) {
        const item = window.edBeforeSend('event', fn({ website: 'ed', title: document.title, id: 'PRIVATE', tag: 'PRIVATE' }))
        if (item) events.push(JSON.parse(JSON.stringify(item)))
    } }
    const tracker = document.querySelector('script')
    const load = () => tracker?.dispatchEvent(new window.Event('load'))
    return { ...analytics, window, tracker, events, load }
}

test('site privacy boundary covers canonical route, external referrer, UTM, attributes and Web Vitals', t => {
    const a = setup(t)
    assert.equal(a.tracker.dataset.autoPageview, 'false')
    assert.equal(a.tracker.dataset.performance, 'true')
    a.recordPage()
    a.trackOnce('skin_generate_accepted', 'PRIVATE', { model: 'v137', prompt: 'PRIVATE', mode: 'PRIVATE', visibility: 'private' })
    a.trackOnce('skin_generate_accepted', 'PRIVATE', {})
    a.track('PRIVATE', { name: 'PRIVATE' })
    a.load()
    assert.equal(a.events.length, 0)
    a.setAnalyticsAudience('free', 'zh-hans')
    assert.equal(a.events.length, 2)
    assert.equal(a.events[0].url, '/?utm_source=tiktok&utm_medium=video&utm_campaign=photo_to_pet&utm_content=husky_01')
    assert.equal(a.events[0].referrer, 'https://google.com/')
    assert.equal(a.events[1].data.channel, 'tiktok')
    assert.equal(a.events[1].data.model, 'v137')
    a.window.history.pushState({}, '', '/skin/collection/PRIVATE/PRIVATE?order_id=PRIVATE#PRIVATE')
    a.recordPage()
    a.recordPage()
    assert.equal(a.events.length, 3)
    assert.equal(a.events[2].url, '/skin/collection/:userId/:collectionId')
    const payload = { website: 'ed', url: '/pet/PRIVATE?view=PRIVATE&utm_campaign=PRIVATE', referrer: '/credits?session_id=PRIVATE',
        title: 'PRIVATE', id: 'PRIVATE', error: 'PRIVATE', lcp: 124, cls: 0, inp: 65, duration: 500, fcp: NaN, data: { prompt: 'PRIVATE' } }
    const metrics = a.window.edBeforeSend('performance', payload)
    assert.equal(metrics.url, '/pet/:userId')
    assert.equal(metrics.inp, 65)
    assert.equal(metrics.cls, 0)
    assert.equal(metrics.referrer, '/credits')
    assert.equal(a.window.edBeforeSend('error', payload), false)
    assert.equal(a.window.edBeforeSend('identify', payload), false)
    assert.doesNotMatch(JSON.stringify([a.events,metrics]), /PRIVATE/)
})

test('opt-outs, internal paths, admin sessions, other domains, and malformed input stay out', t => {
    for (const opt of [w => w.localStorage.setItem('umami.disabled','1'),
        w => Object.defineProperty(w.navigator,'doNotTrack',{value:'1'}),
        w => Object.defineProperty(w.navigator,'globalPrivacyControl',{value:true}),
        w => Object.defineProperty(w.navigator,'webdriver',{value:true})]) {
        assert.equal(setup(t, origin, opt).tracker, null)
    }
    assert.equal(setup(t,'https://example.org').tracker,null)
    assert.equal(setup(t,'http://localhost:5173').tracker,null)
    const a = setup(t)
    a.load()
    a.track('login_success')
    a.setAnalyticsAudience('excluded','en')
    a.recordPage()
    for (const url of ['/monitor','/skin/monitor','/figure/manage','/space/authorize#code=PRIVATE','/unrecognized/PRIVATE']) {
        a.window.history.replaceState({}, '', url)
        a.setAnalyticsAudience('free','en')
        a.recordPage()
        a.track('login_success')
        assert.equal(a.window.edBeforeSend('event', { website: 'ed', url: '/' }), false)
    }
    assert.equal(a.events.length,0)
    assert.equal(a.channelOf('','https://evilgoogle.com/'),'other')
    assert.equal(a.channelOf('?utm_source=__proto__',''),'other')
    assert.equal(a.analyticsUrl('https://example.org/skin/generate',origin),'')
})

test('confirmed digital returns are deduplicated per tab and disclose no order or session', async t => {
    const a = setup(t, origin+'/credits?session_id=PRIVATE&order_id=PRIVATE')
    a.setAnalyticsAudience('free','en')
    a.load()
    a.track('credits_insufficient', { product: 'skin' })
    a.track('pricing_view', { product: 'credits' })
    await a.trackCheckout('checkout_start', 'PRIVATE', { product: 'credits', pack: 10, secret: 'PRIVATE' })
    await a.trackCheckout('checkout_confirmed','PRIVATE', { product: 'credits' })
    await a.trackCheckout('checkout_confirmed','PRIVATE', { product: 'credits' })
    assert.equal(a.events[1].data.motive,'credits')
    assert.equal(a.events[2].data.pack,10)
    assert.equal(a.events.filter(x => x.name === 'checkout_confirmed').length,1)
    assert.doesNotMatch(JSON.stringify([a.events,a.window.sessionStorage]),/PRIVATE/)
})

test('blocked tracker and restricted browser storage cannot interrupt UI actions', t => {
    const a = setup(t)
    a.load()
    a.setAnalyticsAudience('guest','en')
    a.window.umami.track = () => { throw new Error('blocked') }
    assert.doesNotThrow(() => a.track('skin_download'))
    a.window.Storage.prototype.getItem = () => { throw new Error('denied') }
    assert.equal(a.canMeasure(), false)
})

test('all saved Umami funnels reference accepted page and event names present in the site', t => {
    const a = setup(t)
    const funnels = require('../docs/umami-funnels.json')
    assert.equal(new Set(funnels.map(f => f.name)).size, 8)
    a.load()
    a.setAnalyticsAudience('free','en')
    for (const { steps } of funnels) {
        assert.ok(steps.length >= 2 && new Set(steps).size === steps.length)
        for (const step of steps) {
            if (step.startsWith('/')) assert.equal(a.analyticsPath(step), step)
            else {
                a.track(step)
                assert.equal(a.events.at(-1)?.name, step)
            }
        }
    }
})

test('editor summaries, failure names and generation timings keep only bounded values', t => {
    const a = setup(t)
    a.load()
    a.setAnalyticsAudience('free','en')
    a.track('skin_editor_session', { changes:'gte51', undos:'6to20', duration: 1387 })
    a.track('skin_preview_recovered', { failure:'context', source:'generated', url:'PRIVATE' })
    a.track('skin_generate_ready', { queue_wait:'lt1', processing:'120to300', poll_delay:'15to30', result_load:123 })
    a.track('skin_result_view', { result_load:'3to5', processing:'PRIVATE', changes:100 })
    a.track('resource_recovered', { failure:'module', reason:'chunk' })
    assert.deepEqual(a.events.map(x => x.name), ['skin_editor_session','skin_preview_recovered','skin_generate_ready','skin_result_view','resource_recovered'])
    const data = a.events.map(x => x.data)
    assert.equal(data[0].changes, 'gte51')
    assert.equal(data[0].undos, '6to20')
    assert.equal(data[0].duration, undefined)
    assert.equal(data[1].failure, 'context')
    assert.equal(data[2].queue_wait, 'lt1')
    assert.equal(data[2].processing, '120to300')
    assert.equal(data[2].poll_delay, '15to30')
    assert.equal(data[2].result_load, undefined)
    assert.equal(data[3].result_load, '3to5')
    assert.equal(data[3].changes, undefined)
    assert.equal(data[4].reason, 'chunk')
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE/)
})

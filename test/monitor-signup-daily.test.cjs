const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const { build } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')

const app = build({
    entryPoints: [path.resolve(__dirname, '../src/components/MonitorGrowth.tsx')],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'recharts'],
    plugins: [{ name: 'monitor-api', setup(b) {
        b.onResolve({ filter: /\/utils\/api$/ }, () => ({ path: 'monitor-api', external: true }))
    } }],
})

const stamp = '2026-12-31T16:15:00Z'
const daily = { as_of: stamp, timezone: 'Asia/Shanghai', days: 30, rows: [
    { date: '2027-01-01', signups: 12, covered: 10, unique_ips: 6, unknown: 2, duplicates: 4,
        ips_3plus: 1, ips_5plus: 1, max_per_ip: 5, partial: true },
    { date: '2026-12-30', signups: 3, covered: 0, unique_ips: 0, unknown: 3, duplicates: 0,
        ips_3plus: 0, ips_5plus: 0, max_per_ip: 0, partial: true },
] }
const totals = { signups: 28, generated: 7, paid_signups: 3, payers: 2, orders: 4, gross_cents: 3400, refund_cents: 100 }

async function withGrowth(handler, callback, isZh = true) {
    const { window } = new JSDOM('<div id="root"></div>')
    const requests = []
    let series
    const api = {
        apiResponseJson: response => response.json(),
        async apiFetch(url, options) {
            if (url.startsWith('/api/monitor/signup-daily?')) {
                requests.push({ url, options })
                const result = await handler(url)
                return result instanceof Response ? result : Response.json(result)
            }
            const days = Number(url.split('=')[1])
            return Response.json({ days, as_of: stamp, totals, channels: [] })
        },
    }
    const charts = { ResponsiveContainer: ({ children }) => children, ComposedChart: ({ data }) => { series = data; return null } }
    const module = { exports: {} }
    vm.runInNewContext((await app).outputFiles[0].text, {
        module, exports: module.exports, window, document: window.document, AbortController,
        require: name => name === 'monitor-api' ? api : name === 'recharts' ? charts : require(name),
    })
    const backup = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT }
    global.window = window
    global.document = window.document
    global.IS_REACT_ACT_ENVIRONMENT = true
    const node = window.document.getElementById('root')
    const root = require('react-dom/client').createRoot(node)
    try {
        await React.act(async () => root.render(React.createElement(module.exports.MonitorGrowth, { isZh })))
        const refresh = () => React.act(async () => node.querySelector('#growth button').click())
        const setDays = days => React.act(async () => {
            const select = node.querySelector('select')
            select.value = String(days)
            select.dispatchEvent(new window.Event('change', { bubbles: true }))
        })
        await callback({ panel: () => node.querySelector('#signup-daily'), node, requests, setDays, refresh, series: () => series })
    } finally {
        await React.act(async () => root.unmount())
        Object.assign(global, { window: backup.window, document: backup.document, IS_REACT_ACT_ENVIRONMENT: backup.act })
        window.close()
    }
}

test('Beijing signup days stay separate from UTC cohorts, with unknown IPs and missing dates excluded', async () => {
    await withGrowth(() => daily, async ({ node, panel, requests, series }) => {
        assert.equal(requests.length, 1)
        assert.equal(requests[0].url, '/api/monitor/signup-daily?days=30')
        const { auth, cache, skipGlobalError } = requests[0].options
        assert.deepEqual([auth, cache, skipGlobalError], ['required', 'no-store', true])
        assert.match(node.textContent, /2026-12-31 16:15 UTC/)
        assert.match(panel().textContent, /2027-01-01 00:15 UTC\+8/)
        assert.match(panel().textContent, /7 天/)
        assert.match(panel().textContent, /免费积分发放规则不变/)
        const table = panel().querySelector('table')
        assert.equal(table.querySelectorAll('th[scope=col]').length, 10)
        assert.equal(table.querySelectorAll('th[scope=row]').length, 2)
        assert.ok(table.querySelector('caption'))
        assert.equal(table.closest('[role=region]').tabIndex, 0)
        const values = [...table.querySelectorAll('tbody tr')].map(row => [...row.cells].map(c => c.textContent))
        assert.deepEqual(values[0], ['2027-01-01部分时段', '12', '6', '4', '40.0%', '10', '2', '1', '1', '5'])
        assert.deepEqual(values[1], ['2026-12-30部分时段', '3', '—', '—', '—', '0', '3', '—', '—', '—'])
        assert.deepEqual(Array.from(series(), x => [x.signups, x.unique]), [[3, null], [12, 6]])
        assert.doesNotMatch(panel().textContent, /2026-12-31|NaN|Infinity/)
    })
})

test('A missing endpoint or inconsistent row never breaks original growth stats or leaks its payload', async () => {
    let stage = 0
    await withGrowth(() => {
        if (stage++ === 0) return new Response('PRIVATE', { status: 404 })
        if (stage === 2) return { ...daily, rows: [{ ...daily.rows[0], signups: 99, unknown: 'PRIVATE' }] }
        if (stage === 3) return { ...daily, rows: [] }
        return daily
    }, async ({ node, panel, refresh }) => {
        assert.match(node.textContent, /\$34.00/)
        assert.match(panel().textContent, /unavailable/)
        await refresh()
        assert.match(panel().textContent, /unavailable/)
        assert.doesNotMatch(panel().textContent, /PRIVATE/)
        await refresh()
        assert.match(panel().textContent, /No daily records/)
        assert.equal(panel().querySelector('table'), null)
        await refresh()
        assert.match(panel().textContent, /40.0%/)
    }, false)
})

test('Changing the shared range aborts the daily request and rejects stale responses', async () => {
    let resolve
    const initial = new Promise(done => { resolve = done })
    await withGrowth(url => url.endsWith('=30') ? initial : { ...daily, days: 7, rows: [] },
        async ({ requests, setDays, panel }) => {
            await setDays(7)
            assert.equal(requests[0].options.signal.aborted, true)
            assert.equal(requests[1].url, '/api/monitor/signup-daily?days=7')
            await React.act(async () => resolve(daily))
            assert.match(panel().textContent, /暂无每日注册记录/)
            assert.equal(panel().querySelector('table'), null)
        })
})

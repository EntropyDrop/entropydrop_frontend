const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const compiled = build({
    stdin: {
        contents: `export { LedgerPage } from './src/pages/LedgerPage';
            export { FinancialsPage } from './src/pages/FinancialsPage';
            export { default as en } from './src/constants/locales/en';
            export { default as zh } from './src/constants/locales/zh-hans';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-router-dom'],
    plugins: [{ name: 'ledger-boundaries', setup(build) {
        build.onResolve({ filter: /^(?:@iconify\/react|framer-motion|recharts)$|\/components\/(PageContainer|Footer)$|(?:\/utils|^\.)\/api$/ },
            args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

function stripeEntry(amount, currency = 'USD', overrides = {}) {
    return {
        id: `stripe:2026-10:${currency}:${amount}`,
        date: '2026-10-03 08:00',
        provider: 'stripe',
        category: amount < 0 ? 'refund' : 'payment',
        currency,
        type: amount < 0 ? 'expense' : 'revenue',
        desc: amount < 0 ? 'Stripe Refund' : 'Stripe Checkout Settlement',
        amount_value: amount,
        ...overrides,
    };
}

function aws(amount = -2) {
    return {
        id: 'aws:2026-09-23',
        date: '2026-09-23 00:00',
        provider: 'aws',
        currency: 'USD',
        type: 'expense',
        desc: 'AWS Cloud Services',
        amount_value: amount,
    };
}

async function renderPage(payload, check, component = 'LedgerPage', language = 'en') {
    const dom = new JSDOM('<div id="root"></div>');
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const requests = [];
    const module = { exports: {} };
    vm.runInNewContext(await compiled, { module, exports: module.exports, console, AbortController, URLSearchParams,
        require(name) {
            if (name === './api' || name.endsWith('/utils/api')) return { apiFetch: async (url, options) => {
                requests.push({ url, options });
                return { ok: true, json: async () => typeof payload === 'function' ? payload(url) : payload };
            } };
            if (name.endsWith('/components/PageContainer')) return { PageContainer: ({ children }) => React.createElement('div', null, children) };
            if (name.endsWith('/components/Footer')) return { Footer: () => null };
            if (name === 'react-router-dom') return { useNavigate: () => () => {} };
            if (name === '@iconify/react') return { Icon: () => null };
            if (name === 'framer-motion') return { motion: { div: ({ children, initial, animate, transition, ...props }) => React.createElement('div', props, children) } };
            if (name === 'recharts') return {
                ResponsiveContainer: ({ children }) => React.createElement('div', null, children),
                AreaChart: ({ data }) => React.createElement('div', { 'data-trend': JSON.stringify(data) }),
                PieChart: () => null, Area: () => null, XAxis: () => null, YAxis: () => null,
                CartesianGrid: () => null, Tooltip: () => null, Pie: () => null, Cell: () => null, Legend: () => null,
            };
            return require(name);
        },
    });
    const node = document.getElementById('root');
    const root = createRoot(node);
    try {
        await React.act(async () => { root.render(React.createElement(module.exports[component], { current: module.exports[language] })); });
        assert.equal(requests[0].url, '/api/public/ledger');
        assert.equal(requests[0].options.cache, 'no-store');
        assert.equal(requests[0].options.auth, 'none');
        await check(node, dom.window, requests);
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

const netCard = page => page.querySelector('.grid.grid-cols-1').firstElementChild;

function paginatedLedger(url) {
    const params = new URL(url, 'https://example.test').searchParams;
    const summaries = {
        all: { count: 3, by_currency: { USD: { total_value: 500 }, EUR: { total_value: 20 } } },
        aws: { count: 1, by_currency: { USD: { total_value: -500 } } },
        stripe: { count: 2, by_currency: { USD: { total_value: 1000 }, EUR: { total_value: 20 } } },
    };
    const entries = [aws(-500), stripeEntry(1000), stripeEntry(20, 'EUR')]
        .filter(row => !params.has('provider') || row.provider === params.get('provider'));
    const offset = Number(params.get('offset')) || 0;
    return { summaries, entries: entries.slice(offset, offset + 1) };
}

test('global ledger totals survive pagination and filtering to a provider absent from page one', async () => {
    await renderPage(paginatedLedger, async (page, window, requests) => {
        const click = text => React.act(async () => [...page.querySelectorAll('button')].find(b => b.textContent === text).click());
        assert.match(netCard(page).textContent, /\+USD 500\.00/);
        assert.match(netCard(page).textContent, /\+EUR 20\.00/);
        assert.doesNotMatch(page.textContent, /Stripe Checkout Settlement/);
        await click('Next page');
        assert.equal(requests.at(-1).url, '/api/public/ledger?offset=1');
        assert.match(page.textContent, /Stripe Checkout Settlement/);
        await click('Previous page');
        assert.match(page.textContent, /AWS Cloud Services/);
        await click('Stripe2');
        assert.equal(requests.at(-1).url, '/api/public/ledger?provider=stripe');
        await click('Next page');
        assert.equal(requests.at(-1).url, '/api/public/ledger?provider=stripe&offset=1');
        assert.match(page.textContent, /2–2 \/ 2/);
        assert.match(netCard(page).textContent, /\+USD 500\.00/);
        assert.doesNotMatch(page.textContent, /AWS Cloud Services/);
    });
});

test('financial breakdowns include pages after the initial ledger response', async () => {
    await renderPage(paginatedLedger, (page, window, requests) => {
        assert.equal(requests.length, 3);
        assert.match(page.querySelector('.grid.grid-cols-2').children[0].textContent, /USD 500\.00/);
        assert.deepEqual(JSON.parse(page.querySelector('[data-trend]').dataset.trend), [
            { name: '2026-09', revenue: 0, expenditure: 500 },
            { name: '2026-10', revenue: 1000, expenditure: 0 },
        ]);
    }, 'FinancialsPage');
});

test('public ledger renders AWS and Stripe entries and keeps totals separated by currency', async () => {
    await renderPage({ entries: [stripeEntry(24.03, 'USD'), stripeEntry(100, 'EUR'), aws(-4.03)] }, async (page, window) => {
        assert.match(netCard(page).textContent, /\+USD 20\.00/);
        assert.match(netCard(page).textContent, /\+EUR 100\.00/);
        assert.doesNotMatch(netCard(page).textContent, /120\.00/);
        assert.doesNotMatch(page.textContent, /PayPal/i);

        const awsBtn = [...page.querySelectorAll('button')].find(node => node.textContent === 'AWS1');
        assert.ok(awsBtn);
        await React.act(() => awsBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
        assert.match(page.textContent, /AWS Cloud Services/);
        assert.doesNotMatch(page.textContent, /Stripe Checkout Settlement/);

        const stripeBtn = [...page.querySelectorAll('button')].find(node => node.textContent === 'Stripe2');
        assert.ok(stripeBtn);
        await React.act(() => stripeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
        assert.match(page.textContent, /Stripe Checkout Settlement/);
        assert.doesNotMatch(page.textContent, /AWS Cloud Services/);
    });
});

for (const arrayPayload of [false, true]) test(`legacy PayPal rows are completely filtered out for ${arrayPayload ? 'array' : 'object'} responses`, async () => {
    const entries = [
        { provider: 'paypal', id: 'PRIVATE-TX', date: '2026-09-23 02:53', desc: 'PRIVATE-PAYPAL', amount_value: 123.45 },
        aws(-3.5),
    ];
    await renderPage(arrayPayload ? entries : { entries, summaries: { paypal: { total: 'PRIVATE-SUMMARY' } } }, page => {
        assert.doesNotMatch(page.innerHTML, /PRIVATE|123\.45|02:53|PayPal/i);
        assert.match(page.textContent, /AWS Cloud Services/);
        assert.match(netCard(page).textContent, /-USD 3\.50/);
    });
});

test('Chinese ledger displays localized AWS and net balance cards without PayPal', async () => {
    await renderPage({ entries: [aws(-8)] }, page => {
        assert.match(page.textContent, /AWS 账单/);
        assert.match(netCard(page).textContent, /公开行数: 1/);
        assert.doesNotMatch(page.textContent, /PayPal/i);
    }, 'LedgerPage', 'zh');
});

test('financial overview selects one currency and computes revenue, expenditure, and trend without PayPal', async () => {
    await renderPage({
        entries: [
            stripeEntry(7, 'USD', { date: '2026-09-15 10:00', revenue_value: 10, expense_value: -3 }),
            stripeEntry(100, 'EUR', { date: '2026-09-20 10:00' }),
            aws(-2),
        ],
    }, async (page, window) => {
        const cards = page.querySelector('.grid.grid-cols-2');
        assert.match(cards.children[0].textContent, /USD 5\.00/);
        assert.match(cards.children[1].textContent, /USD 10\.00/);
        assert.match(cards.children[2].textContent, /USD 5\.00/);
        assert.deepEqual(JSON.parse(page.querySelector('[data-trend]').dataset.trend), [
            { name: '2026-09', revenue: 10, expenditure: 5 },
        ]);
        const select = page.querySelector('select');
        assert.equal(select.value, 'USD');
        await React.act(() => { select.value = 'EUR'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
        assert.match(cards.children[0].textContent, /EUR 100\.00/);
        assert.match(cards.children[2].textContent, /EUR 0\.00/);
        assert.doesNotMatch(cards.textContent, /USD|105\.00/);
        assert.deepEqual(JSON.parse(page.querySelector('[data-trend]').dataset.trend), [
            { name: '2026-09', revenue: 100, expenditure: 0 },
        ]);
    }, 'FinancialsPage');
});

test('empty public ledger renders without fabricated currency totals', async () => {
    await renderPage({ entries: [] }, page => {
        assert.match(page.textContent, /No synced billing records/);
        assert.match(netCard(page).textContent, /—/);
        assert.match(page.textContent, /Back to About Us/);
        assert.doesNotMatch(page.textContent, /Back to Mission/);
    });
});

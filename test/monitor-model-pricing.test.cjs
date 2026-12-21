const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');

async function withMonitor(audits, check, reviews = []) {
    const compiled = await build({
        stdin: {
            contents: `export { MonitorPage } from './src/pages/MonitorPage';
                export { default as current } from './src/constants/locales/en';`,
            resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
        },
        bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
        external: ['react', 'react-dom', 'react/jsx-runtime', 'monitor-visuals', 'monitor-api'],
        plugins: [{ name: 'monitor-boundaries', setup(build) {
            build.onResolve({ filter: /^(?:@iconify\/react|recharts)$/ }, () => ({ path: 'monitor-visuals', external: true }));
            build.onResolve({ filter: /\/utils\/(?:api|httpClient)$/ }, () => ({ path: 'monitor-api', external: true }));
        } }],
    });
    const dom = new JSDOM('<div id="root"></div>');
    const { window } = dom;
    const prices = {
        SKING_DDJ_v101c: { credits: 4, free_credits: 12, pricing_tiers: ['pro', 'standard'], is_pro: false, under_maintenance: false, display_priority: 5 },
        sking_v73_flux_4b_000027000: { credits: 4, free_credits: 4, pricing_tiers: [], is_pro: false, under_maintenance: false },
        z_image: { credits: 0, free_credits: 0, pricing_tiers: [], is_pro: false, under_maintenance: false },
    };
    const writes = [];
    const api = { apiFetch: async (url, init = {}) => {
        let data;
        if (url === '/api/monitor/model_prices') {
            if (init.method === 'POST') {
                const { model_name, ...config } = JSON.parse(init.body);
                writes.push({ model_name, ...config });
                prices[model_name] = config;
                data = { model_name, ...config };
            } else data = prices;
        } else if (url === '/api/monitor/stats') {
            data = { queue_stats: {}, workers: [], summary: {}, history: [], history_24h: [] };
        } else if (url === '/api/monitor/backend-instances') {
            data = { total_instances: 0, healthy_count: 0, instances: [] };
        } else if (url === '/api/monitor/backend-instances/history') {
            data = { series: [] };
        } else if (url === '/api/monitor/mode_status') {
            data = { text_to_skin_enabled: true, image_to_skin_enabled: true, image_edit_to_skin_enabled: true };
        } else if (url.startsWith('/api/monitor/digital-checkouts?')) {
            data = { items: reviews, total_count: reviews.length, page: 1 };
        } else if (url === '/api/monitor/digital-checkouts/test-purchase/resolve' && init.method === 'POST') {
            writes.push(JSON.parse(init.body));
            reviews.splice(0, 1);
            data = { purchase_id: 'test-purchase', state: 'refunded' };
        } else if (url.startsWith('/api/monitor/subscription-credit-audits?')) {
            data = { items: audits, total_count: audits.length, total_pages: 1, summary: {
                total_orders: audits.length, success_count: 0, anomaly_count: 0, total_credits_granted: 0, total_revenue: 0,
            } };
        } else if (url.startsWith('/api/monitor/unfinished?')) {
            data = { items: [], total_count: 0, total_pages: 0, summary: {
                total_orders: 0, success_count: 0, anomaly_count: 0, total_credits_granted: 0, total_revenue: 0,
            } };
        } else if (url.startsWith('/api/monitor/model-feedback-stats')) {
            data = { items: [], days: null, summary: {
                model_count: 0, total_count: 0, good_count: 0, bad_count: 0, rated_logs_count: 0,
                overall_approval_rate: null, overall_flaw_rate: null,
            } };
        } else throw new Error(`Unexpected request: ${url}`);
        return new Response(JSON.stringify(data));
    } };
    const visuals = new Proxy({}, { get: () => () => null });
    const module = { exports: {} };
    const context = vm.createContext({
        window, document: window.document, AbortController, setInterval, clearInterval, setTimeout, clearTimeout, console,
        module, exports: module.exports,
        require: name => name === 'monitor-api' ? api : name === 'monitor-visuals' ? visuals : require(name),
    });
    vm.runInContext(compiled.outputFiles[0].text, context);
    const { MonitorPage, current } = module.exports;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const node = window.document.getElementById('root');
    const root = require('react-dom/client').createRoot(node);
    try {
        await React.act(() => root.render(React.createElement(MonitorPage, { current })));
        await check({ node, root, window, prices, writes, MonitorPage, current });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
}

test('Monitor saves prices, switches and display priorities for every model and restores them on reload', async () => {
    await withMonitor([], async ({ node, root, window, prices, writes, MonitorPage, current }) => {
        const pageText = node.textContent;
        assert.doesNotMatch(pageText, /SKING_DDJ History|SKING_DDJ 历史/);
        const auditPos = pageText.indexOf('Subscription Payment & Credit Recharge Audit');
        const switchPos = pageText.indexOf(current.monitor.textToSkinToggleTitle);
        const pricingPos = pageText.indexOf('Model Pricing & Order');
        const purgePos = pageText.indexOf('Emergency User Account Purge (Admin)');
        assert.ok(auditPos > -1 && auditPos < switchPos, 'Monitoring & audit panels appear above maintenance switches');
        assert.ok(switchPos < pricingPos && pricingPos < purgePos, 'Switches, pricing, and account purge appear in order at the bottom');
        for (const model of Object.keys(prices)) {
            const input = name => node.querySelector(`input[aria-label="${model} ${name} credits"]`);
            const priority = () => node.querySelector(`input[aria-label="${model} Display priority"]`);
            const toggle = name => node.querySelector(`button[role="switch"][aria-label="${model} ${name}"]`);
            assert.ok(input('Free'), `${model} has a Free price`);
            assert.ok(input('Pro'), `${model} has a Pro price`);
            assert.equal(priority().value, String(prices[model].display_priority ?? 0));
            const displayPriority = (Object.keys(prices).indexOf(model) + 1) * 10;
            await React.act(() => {
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(priority(), String(displayPriority));
                priority().dispatchEvent(new window.Event('input', { bubbles: true }));
            });
            for (const name of ['Pro only', 'Maintenance']) {
                assert.equal(toggle(name).getAttribute('aria-checked'), 'false');
                await React.act(() => toggle(name).click());
                assert.equal(toggle(name).getAttribute('aria-checked'), 'true');
            }
            const expected = { ...prices[model], is_pro: true, under_maintenance: true };
            const save = [...input('Free').closest('label').parentElement.querySelectorAll('button')]
                .find(button => button.textContent === 'SAVE');
            await React.act(() => save.click());
            assert.deepEqual(writes.at(-1), {
                model_name: model, credits: expected.credits, free_credits: expected.free_credits,
                is_pro: true, under_maintenance: true, display_priority: displayPriority,
            });
            assert.equal(toggle('Pro only').getAttribute('aria-checked'), 'true');
            assert.equal(toggle('Maintenance').getAttribute('aria-checked'), 'true');
            assert.equal(priority().value, String(displayPriority));
        }
        assert.equal(writes.length, 3);
        const firstModel = Object.keys(prices)[0];
        const priority = node.querySelector(`input[aria-label="${firstModel} Display priority"]`);
        await React.act(() => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(priority, '0');
            priority.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const save = [...priority.closest('label').parentElement.querySelectorAll('button')]
            .find(button => button.textContent === 'SAVE');
        await React.act(() => save.click());
        assert.equal(writes.at(-1).display_priority, 0, 'zero explicitly resets the priority');
        await React.act(() => root.render(null));
        await React.act(() => root.render(React.createElement(MonitorPage, { current })));
        for (const model of Object.keys(prices)) {
            assert.equal(node.querySelector(`input[aria-label="${model} Display priority"]`).value,
                String(prices[model].display_priority), 'saved priorities survive page reload');
        }
    });
});

test('Monitor only offers compensation for a confirmed shortfall', async () => {
    const base = { user_id: 'buyer', price: 8, granted_credits: 0, expected_credits: 0, can_compensate: false };
    const audits = [
        { ...base, order_id: 'renewal', grant_status: 'success', grant_snapshot: { kind: 'extension' } },
        { ...base, order_id: 'legacy', grant_status: 'manual_review', expected_credits: null },
        { ...base, order_id: 'excess', grant_status: 'mismatch', granted_credits: 90 },
        { ...base, order_id: 'short', grant_status: 'mismatch', expected_credits: 280, granted_credits: 90, can_compensate: true },
    ];
    await withMonitor(audits, async ({ node }) => {
        assert.match(node.textContent, /Scheduled/);
        assert.match(node.textContent, /Manual review/);
        const actions = [...node.querySelectorAll('button')].filter(button => button.textContent.includes('Compensate'));
        assert.equal(actions.length, 1);
        assert.match(actions[0].closest('tr').textContent, /short/);
    });
});

test('Digital review requires evidence and confirmation, closes once and refreshes the work list', async () => {
    await withMonitor([], async ({ node, window, writes }) => {
        const action = node.querySelector('[aria-label="Review action"]');
        const note = node.querySelector('[aria-label="Review note"]');
        const submit = action.closest('form').querySelector('button[type="submit"]');
        assert.ok(submit.disabled);
        assert.equal(action.querySelector('option[value="no_session"]'), null);
        await React.act(() => {
            action.value = 'close';
            action.dispatchEvent(new window.Event('change', { bubbles: true }));
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(note, ' Case 42 ');
            note.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        assert.equal(submit.disabled, false);
        window.confirm = () => false;
        await React.act(() => submit.click());
        assert.deepEqual(writes, []);
        window.confirm = () => true;
        await React.act(() => submit.click());
        assert.deepEqual(writes, [{ action: 'close', note: 'Case 42' }]);
        assert.equal(node.querySelector('[aria-label="Review action"]'), null);
        assert.match(node.textContent, /test-purchase · refunded/);
    }, [{
        purchase_id: 'test-purchase', user_id: 'test-user', kind: 'credits', amount_cents: 500,
        stripe_checkout_session_id: 'cs_test_1', reason: 'refund_or_dispute',
        created_at: '2026-12-20T00:00:00Z', review_history: [],
    }]);
});

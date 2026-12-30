const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');

async function withMonitor(audits, check, reviews = [], options = {}) {
    const compiled = await build({
        stdin: {
            contents: `export { MonitorPage } from './src/pages/MonitorPage';
                export { default as current } from './src/constants/locales/en';`,
            resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
        },
        bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
        external: ['react', 'react-dom', 'react/jsx-runtime', 'monitor-visuals', 'monitor-api', 'monitor-auth'],
        plugins: [{ name: 'monitor-boundaries', setup(build) {
            build.onResolve({ filter: /^(?:@iconify\/react|recharts)$/ }, () => ({ path: 'monitor-visuals', external: true }));
            build.onResolve({ filter: /\/utils\/(?:api|httpClient)$/ }, () => ({ path: 'monitor-api', external: true }));
            build.onResolve({ filter: /\/hooks\/(?:useCurrentUser|useAuthSession)$/ }, () => ({ path: 'monitor-auth', external: true }));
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
    const requests = [];
    const authState = {
        session: options.session !== undefined ? options.session : 'admin-session',
        user: options.user !== undefined ? options.user : { id: 'admin-1', is_admin: true },
    };
    const auth = {
        useAuthSession: () => authState.session,
        useCurrentUser: () => ({ user: authState.user, isLoading: false, profileUnavailable: false, refresh: async () => {} }),
    };
    const api = { apiFetch: async (url, init = {}) => {
        requests.push({ url, ...init });
        if (options.onRequest) {
            const custom = await options.onRequest(url, init);
            if (custom !== undefined) return custom;
        }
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
        require: name => name === 'monitor-api' ? api : name === 'monitor-visuals' ? visuals : name === 'monitor-auth' ? auth : require(name),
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
        await check({ node, root, window, prices, writes, requests, authState, MonitorPage, current });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
}

test('Monitor combines totals, filters before paging and preserves read-only receipts on older APIs', async () => {
    const queries = [];
    const skin = { kind: 'skin', id: 'same-id', mode: 'aigc_image_to_skin', status: 'pending' };
    const pet = {
        kind: 'pet', id: 'same-id', mode: 'image_to_pet', status: 'failed', error_msg: 'not_a_single_pet',
        created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:02Z',
        credits_charged: 5, credits_refunded: true,
    };
    await withMonitor([], async ({ node, current }) => {
        assert.match(node.textContent, /Pet queue unavailable/);
        assert.match(node.textContent, /Total 13.*Pets 7/);
        assert.match(node.textContent, /Total 6.*Pets 3/);
        const panel = node.querySelector('#tasks');
        const rows = panel.querySelectorAll('tbody tr');
        assert.equal(rows.length, 2);
        assert.ok(rows[0].querySelector('button[title="Force Delete Skin"]'));
        assert.equal(rows[1].querySelector('button[title="Force Delete Skin"]'), null);
        assert.ok(rows[1].textContent.includes(current.pet.fromPhoto.heading));
        assert.match(rows[1].textContent, /5 credits refunded.*not_a_single_pet.*1m 2s/);
        const click = label => React.act(() => [...panel.querySelectorAll('button')]
            .find(b => b.textContent.startsWith(label)).click());
        await click('Could not identify a single pet');
        const details = node.ownerDocument;
        assert.ok(details.body.textContent.includes(current.pet.fromPhoto.notPet));
        assert.equal(details.querySelector('pre').textContent, 'not_a_single_pet');
        await React.act(() => details.querySelector('button[title="Close"]').click());
        await click('Next');
        await click('Pets');
        assert.equal(panel.querySelector('button[aria-pressed="true"]').textContent, 'Pets1');
        assert.doesNotMatch(panel.textContent, /Clear failed skin tasks/);
        assert.match(panel.textContent, /Read only/);
        await click('Skins');
        assert.match(panel.textContent, /Clear failed skin tasks/);
        assert.doesNotMatch(panel.textContent, /Read only/);
        assert.deepEqual(queries, [['all', 1], ['all', 2], ['pet', 1], ['skin', 1]]);
    }, [], {
        onRequest(url) {
            if (url === '/api/monitor/stats') return Response.json({
                pet_queue_available: false, queue_stats: {}, workers: [], summary: {},
                history: [{ gen_regular: 4, gen_pro: 2, gen_pet: 7 }],
                history_24h: [{ gen_regular: 1, gen_pro: 2, gen_pet: 3 }],
            });
            if (!url.startsWith('/api/monitor/unfinished?')) return;
            const params = new URL(url, 'https://example.test').searchParams;
            const kind = params.get('kind');
            const page = Number(params.get('page'));
            queries.push([kind, page]);
            const counts = { skin: 10, pet: 1 };
            return Response.json({
                counts, page, total_count: kind === 'all' ? 11 : counts[kind], total_pages: kind === 'all' ? 2 : 1,
                items: [skin, pet].filter(task => kind === 'all' || task.kind === kind),
            });
        },
    });
});

test('Monitor explains pet failures and confirms single and snapshot-scoped clears independently of skin deletion', async () => {
    const snapshot_time = '2026-01-01T01:02:03.123456+00:00';
    const writes = [];
    const pet = {
        kind: 'pet', mode: 'image_to_pet', status: 'failed', error_msg: 'pet_model_unavailable',
        credits_charged: 5, credits_refunded: true, can_clear_pet_failure: true,
        created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:02Z',
    };
    const items = [
        { ...pet, id: 'first' }, { ...pet, id: 'second' },
        { ...pet, id: 'unpaid', credits_refunded: false, can_clear_pet_failure: false },
        { ...pet, id: 'busy', status: 'processing', credits_refunded: false, can_clear_pet_failure: false, error_msg: null },
    ];
    await withMonitor([], async ({ node, requests }) => {
        const panel = node.querySelector('#tasks');
        const click = label => React.act(() => [...node.querySelectorAll('button')]
            .find(b => b.textContent.startsWith(label)).click());
        const clearOne = () => React.act(() => panel.querySelector('[aria-label="Clear pet failure first"]').click());
        assert.match(panel.textContent, /Pet model unavailable.*pet_model_unavailable/);
        assert.match(panel.textContent, /Check refund.*Read only/);
        assert.equal(panel.querySelectorAll('[aria-label^="Clear pet failure "]').length, 2);
        await clearOne();
        assert.match(node.querySelector('dialog[open]').textContent, /Clear pet failure first/);
        await click('Cancel');
        assert.equal(writes.length, 0);
        await clearOne();
        await click('Clear from Monitor');
        assert.deepEqual(writes, [{ job_id: 'first' }]);
        assert.doesNotMatch(panel.textContent, /first/);
        await click('Pets');
        assert.doesNotMatch(panel.textContent, /Clear failed skin tasks/);
        await click('Clear pet failures (1)');
        await click('Clear from Monitor');
        assert.deepEqual(writes, [{ job_id: 'first' }, { through: snapshot_time }]);
        assert.doesNotMatch(panel.textContent, /Clear pet failures|second/);
        assert.match(panel.textContent, /Check refund.*Read only/);
        assert.ok(!requests.some(request => request.method === 'DELETE'));
    }, [], {
        onRequest(url, init) {
            if (url === '/api/monitor/pet-failures/clear') {
                assert.equal(init.auth, 'required');
                assert.equal(init.method, 'POST');
                writes.push(JSON.parse(init.body));
                items.shift();
                return Response.json({ cleared_count: 1 });
            }
            if (url.startsWith('/api/monitor/unfinished?')) return Response.json({
                snapshot_time, items, counts: { skin: 0, pet: items.length },
                page: 1, total_pages: 1, total_count: items.length,
                clearable_pet_failures: items.filter(item => item.can_clear_pet_failure).length,
            });
        },
    });
});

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
        { ...base, order_id: 'excess', grant_status: 'mismatch', granted_credits: 100 },
        { ...base, order_id: 'short', grant_status: 'mismatch', expected_credits: 300, granted_credits: 100, can_compensate: true },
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
        stripe_checkout_session_id: 'cs_test_1', state: 'manual_review', reason: 'refund_or_dispute',
        created_at: '2026-12-20T00:00:00Z', review_history: [],
    }]);
});

test('Monitor gates requests on admin auth, passes auth:required & skipGlobalError, halts on 403, encodes purge IDs, and renders 422 arrays safely', async () => {
    // 1. Guest fires zero monitor requests
    await withMonitor([], async ({ node, requests, current }) => {
        assert.equal(requests.length, 0);
        assert.ok(node.textContent.includes(current.common.authRequired));
    }, [], { session: null, user: null });

    // 2. Non-admin fires zero monitor requests
    await withMonitor([], async ({ node, requests, current }) => {
        assert.equal(requests.length, 0);
        assert.ok(node.textContent.includes(current.monitor.adminAccessRequired));
    }, [], { session: 'user-session', user: { id: 'u1', is_admin: false } });

    // 3. Admin gets 403 -> all calls used auth:'required' & skipGlobalError:true, polling stops,
    //    and logout -> same-admin re-login recovers cleanly without hanging on spinner
    let denyRequests = true;
    await withMonitor([], async ({ node, root, requests, authState, MonitorPage, current }) => {
        assert.ok(requests.length > 0);
        for (const req of requests) {
            assert.equal(req.auth, 'required');
            assert.equal(req.skipGlobalError, true);
        }
        assert.ok(node.textContent.includes(current.monitor.adminAccessRequired));

        // Logout clears state and auth block
        authState.session = null;
        authState.user = null;
        await React.act(() => root.render(React.createElement(MonitorPage, { current })));
        assert.ok(node.textContent.includes(current.common.authRequired));
        const countWhileLoggedOut = requests.length;

        // Same admin logs back in with valid session -> resumes fetching and renders dashboard
        denyRequests = false;
        authState.session = 'admin-session';
        authState.user = { id: 'admin-1', is_admin: true };
        await React.act(() => root.render(React.createElement(MonitorPage, { current })));
        assert.ok(requests.length > countWhileLoggedOut, 're-login resumes monitor requests');
        assert.match(node.textContent, /Monitoring Center/);
        assert.match(node.textContent, /Model Pricing & Order/);
    }, [], {
        onRequest: async () => denyRequests ? new Response(JSON.stringify({ detail: 'Forbidden' }), { status: 403 }) : undefined,
    });

    // 4. Structured 422 array error on model save does not crash React, and purge encodes slashes/query chars
    await withMonitor([], async ({ node, window, requests }) => {
        const save = [...node.querySelectorAll('button')].find(b => b.textContent === 'SAVE');
        await React.act(() => save.click());
        assert.match(node.textContent, /credits: Input should be greater than or equal to 0/);

        const purgeInput = node.querySelector('input[placeholder="Enter Log ID..."]');
        await React.act(() => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(purgeInput, '../bad/id?x=1');
            purgeInput.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const purgeBtn = [...node.querySelectorAll('button')].find(b => b.textContent.includes('PURGE'));
        await React.act(() => purgeBtn.click());
        const confirmPurge = [...window.document.body.querySelectorAll('button')].find(b => b.textContent.includes('CONFIRM PURGE'));
        await React.act(() => confirmPurge.click());
        const delReq = requests.find(r => r.method === 'DELETE');
        assert.equal(delReq.url, '/api/monitor/logs/..%2Fbad%2Fid%3Fx%3D1');
        assert.equal(delReq.auth, 'required');
        assert.equal(delReq.skipGlobalError, true);
    }, [], {
        onRequest: async (url, init) => {
            if (url === '/api/monitor/model_prices' && init.method === 'POST') {
                return new Response(JSON.stringify({
                    detail: [{ loc: ['body', 'credits'], msg: 'Input should be greater than or equal to 0' }],
                }), { status: 422 });
            }
            if (init.method === 'DELETE' && url.startsWith('/api/monitor/logs/')) {
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }
        },
    });
});

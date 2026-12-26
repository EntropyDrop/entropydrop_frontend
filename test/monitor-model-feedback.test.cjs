const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');

test('MonitorModelFeedbackChart renders approval rate chart, ratio breakdown table, time filters, chart mode toggle, and sorting', async () => {
    const compiled = await build({
        stdin: {
            contents: `
                export { MonitorModelFeedbackChart } from './src/components/MonitorModelFeedbackChart';
                export { default as zhCurrent } from './src/constants/locales/zh-hans';
            `,
            resolveDir: path.resolve(__dirname, '..'),
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react-dom', 'react/jsx-runtime', 'feedback-visuals', 'feedback-api', 'feedback-auth'],
        plugins: [{
            name: 'feedback-boundaries',
            setup(b) {
                b.onResolve({ filter: /^(?:@iconify\/react|recharts)$/ }, () => ({
                    path: 'feedback-visuals',
                    external: true,
                }));
                b.onResolve({ filter: /\/utils\/api$/ }, () => ({
                    path: 'feedback-api',
                    external: true,
                }));
                b.onResolve({ filter: /\/hooks\/(useCurrentUser|useAuthSession)$/ }, () => ({
                    path: 'feedback-auth',
                    external: true,
                }));
            },
        }],
    });

    const dom = new JSDOM('<div id="root"></div>');
    const { window } = dom;
    const requests = [];
    const chartSnapshots = [];

    const allPayload = {
        timestamp: '2026-12-21T08:00:00Z',
        days: null,
        summary: {
            model_count: 3,
            total_count: 100,
            good_count: 78,
            bad_count: 22,
            rated_logs_count: 92,
            overall_approval_rate: 78.0,
            overall_flaw_rate: 22.0,
        },
        items: [
            {
                model: 'SKING_DDJ_v131',
                model_version: 'SKING_DDJ_v131',
                aux_model_version: null,
                good_count: 54,
                bad_count: 6,
                total_count: 60,
                rated_logs_count: 58,
                approval_rate: 90.0,
                flaw_rate: 10.0,
            },
            {
                model: 'SKING_DDJ_v130',
                model_version: 'SKING_DDJ_v130',
                aux_model_version: null,
                good_count: 22,
                bad_count: 14,
                total_count: 36,
                rated_logs_count: 30,
                approval_rate: 61.11,
                flaw_rate: 38.89,
            },
            {
                model: 'z_image + sking_v73_flux_4b_000027000',
                model_version: 'sking_v73_flux_4b_000027000',
                aux_model_version: 'z_image',
                good_count: 2,
                bad_count: 2,
                total_count: 4,
                rated_logs_count: 4,
                approval_rate: 50.0,
                flaw_rate: 50.0,
            },
        ],
    };

    const weekPayload = {
        timestamp: '2026-12-21T08:00:00Z',
        days: 7,
        summary: {
            model_count: 1,
            total_count: 20,
            good_count: 19,
            bad_count: 1,
            rated_logs_count: 20,
            overall_approval_rate: 95.0,
            overall_flaw_rate: 5.0,
        },
        items: [
            {
                model: 'SKING_DDJ_v131',
                model_version: 'SKING_DDJ_v131',
                aux_model_version: null,
                good_count: 19,
                bad_count: 1,
                total_count: 20,
                rated_logs_count: 20,
                approval_rate: 95.0,
                flaw_rate: 5.0,
            },
        ],
    };

    let denyRequests = false;
    const api = {
        async apiFetch(url, init = {}) {
            requests.push(url);
            if (denyRequests) {
                assert.equal(init.auth, 'required');
                assert.equal(init.skipGlobalError, true);
                return new Response(JSON.stringify({ detail: 'Forbidden' }), { status: 403 });
            }
            if (url === '/api/monitor/model-feedback-stats') {
                return new Response(JSON.stringify(allPayload), { status: 200 });
            }
            if (url === '/api/monitor/model-feedback-stats?days=7') {
                return new Response(JSON.stringify(weekPayload), { status: 200 });
            }
            if (url === '/api/monitor/model-feedback-stats?days=30') {
                return new Response(JSON.stringify({
                    timestamp: '2026-12-21T08:00:00Z',
                    days: 30,
                    summary: {
                        model_count: 0,
                        total_count: 0,
                        good_count: 0,
                        bad_count: 0,
                        rated_logs_count: 0,
                        overall_approval_rate: null,
                        overall_flaw_rate: null,
                    },
                    items: [],
                }), { status: 200 });
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    };

    const visuals = new Proxy({
        Icon: () => null,
        ResponsiveContainer: ({ children }) => React.createElement('div', { 'data-chart-container': 'true' }, children),
        ComposedChart: ({ data, children }) => {
            chartSnapshots.push({ models: data.map(d => d.model) });
            return React.createElement('div', { 'data-composed-chart': data.map(d => d.model).join('|') }, children);
        },
        Bar: ({ dataKey, name }) => React.createElement('div', { 'data-bar-key': dataKey, 'data-bar-name': name }),
        Line: ({ dataKey, name }) => React.createElement('div', { 'data-line-key': dataKey, 'data-line-name': name }),
        ReferenceLine: ({ y }) => React.createElement('div', { 'data-ref-line': String(y) }),
    }, {
        get: (target, prop) => (prop in target ? target[prop] : () => null),
    });

    const authState = { session: 'admin-session', user: { id: 'admin-1', is_admin: true } };
    const auth = {
        useAuthSession: () => authState.session,
        useCurrentUser: () => ({ user: authState.user, isLoading: false, profileUnavailable: false, refresh: async () => {} }),
    };

    const module = { exports: {} };
    vm.runInNewContext(compiled.outputFiles[0].text, {
        module,
        exports: module.exports,
        window,
        document: window.document,
        AbortController,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
        console,
        require: name =>
            name === 'feedback-api'
                ? api
                : name === 'feedback-visuals'
                  ? visuals
                  : name === 'feedback-auth'
                    ? auth
                    : require(name),
    });

    const { MonitorModelFeedbackChart, zhCurrent } = module.exports;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const node = window.document.getElementById('root');
    const root = require('react-dom/client').createRoot(node);

    try {
        await React.act(async () => {
            root.render(React.createElement(MonitorModelFeedbackChart, { current: zhCurrent, isZh: true }));
        });

        assert.equal(requests[0], '/api/monitor/model-feedback-stats');
        assert.match(node.textContent, /各模型用户好评率与质量反馈/);
        assert.match(node.textContent, /78\.0%/);

        // Verify stacked percentage bars + approval rate line + overall reference line in default Ratio % mode
        const barKeys = [...node.querySelectorAll('[data-bar-key]')].map(el => el.getAttribute('data-bar-key'));
        assert.deepEqual(barKeys, ['approval_rate', 'flaw_rate']);
        assert.equal(node.querySelector('[data-line-key]').getAttribute('data-line-key'), 'approval_rate');
        assert.equal(node.querySelector('[data-ref-line]').getAttribute('data-ref-line'), '78');

        // Verify accessible responsive table markup (region + tabindex + caption + scope="col"/"row")
        const region = node.querySelector('[role="region"][tabindex="0"]');
        assert.ok(region, 'table wrapper exposes keyboard-scrollable region');
        const table = region.querySelector('table');
        assert.ok(table.querySelector('caption'));
        assert.equal(table.querySelectorAll('thead th[scope="col"]').length, 6);

        const rowModels = () => [...table.querySelectorAll('tbody th[scope="row"]')].map(th => th.textContent);
        assert.deepEqual(rowModels(), [
            'SKING_DDJ_v131',
            'SKING_DDJ_v130',
            'z_image + sking_v73_flux_4b_000027000样本少',
        ]);
        assert.match(table.textContent, /90\.0%/);
        assert.match(table.textContent, /54 : 6 \(9\.00 : 1\)/);

        // Switch chart display mode to Volume (反馈量)
        const volumeBtn = [...node.querySelectorAll('button')].find(b => b.textContent === '反馈量');
        await React.act(async () => {
            volumeBtn.click();
        });
        assert.equal(volumeBtn.getAttribute('aria-pressed'), 'true');
        assert.deepEqual(
            [...node.querySelectorAll('[data-bar-key]')].map(el => el.getAttribute('data-bar-key')),
            ['good_count', 'bad_count'],
        );

        // Sort ascending by approval rate (好评率↑) to surface lowest-rated models first
        const sortAscBtn = [...node.querySelectorAll('button')].find(b => b.textContent === '好评率↑');
        await React.act(async () => {
            sortAscBtn.click();
        });
        assert.equal(
            node.querySelector('[data-composed-chart]').getAttribute('data-composed-chart'),
            'z_image + sking_v73_flux_4b_000027000|SKING_DDJ_v130|SKING_DDJ_v131',
        );
        assert.match(rowModels()[0], /^z_image \+ sking_v73_flux_4b_000027000/);

        // Filter to last 7 days
        const weekBtn = [...node.querySelectorAll('button')].find(b => b.textContent === '近 7 天');
        await React.act(async () => {
            weekBtn.click();
        });
        assert.equal(requests.at(-1), '/api/monitor/model-feedback-stats?days=7');
        assert.match(node.textContent, /95\.0%/);
        assert.equal(table.querySelectorAll('tbody tr').length, 1);

        // Filter to empty 30-day window -> renders clean empty state
        const monthBtn = [...node.querySelectorAll('button')].find(b => b.textContent === '近 30 天');
        await React.act(async () => {
            monthBtn.click();
        });
        assert.equal(requests.at(-1), '/api/monitor/model-feedback-stats?days=30');
        assert.match(node.textContent, /所选时间范围内暂无用户质量反馈记录/);

        // 403 -> logout -> same-admin re-login clears authBlockedSession and recovers cleanly
        denyRequests = true;
        const allBtn = [...node.querySelectorAll('button')].find(b => b.textContent === '全部');
        await React.act(async () => {
            allBtn.click();
        });
        assert.match(node.textContent, /无法加载模型好评率数据/);

        authState.session = null;
        authState.user = null;
        await React.act(async () => {
            root.render(React.createElement(MonitorModelFeedbackChart, { current: zhCurrent, isZh: true }));
        });
        assert.equal(node.textContent, '');

        denyRequests = false;
        authState.session = 'admin-session';
        authState.user = { id: 'admin-1', is_admin: true };
        await React.act(async () => {
            root.render(React.createElement(MonitorModelFeedbackChart, { current: zhCurrent, isZh: true }));
        });
        assert.match(node.textContent, /78\.0%/);
    } finally {
        await React.act(async () => {
            root.unmount();
        });
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
});

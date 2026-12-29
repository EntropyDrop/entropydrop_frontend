const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Routes, Route, useLocation, useNavigate, useNavigationType } = require('react-router-dom');

const rootDir = path.resolve(__dirname, '..');

const compiled = build({
    stdin: {
        contents: `
            export { extractApiErrorMessage } from './src/utils/apiError';
            export { ArticleMarkdown } from './src/components/ArticleMarkdown';
            export { ArticlePage } from './src/pages/ArticlePage';
            export { Layout } from './src/components/Layout';
            export { SpaceLoginPage } from './src/pages/SpaceLoginPage';
            export { ProPage } from './src/pages/ProPage';
            export { default as PetAppsPage } from './src/pages/PetAppsPage';
            export { default as en } from './src/constants/locales/en';
        `,
        resolveDir: rootDir,
        loader: 'tsx',
    },
    bundle: true,
    loader: { '.css': 'empty' },
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react'],
    define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'https://api.example.test', DEV: false }) },
    plugins: [{
        name: 'commerce-fixes-boundaries',
        setup(b) {
            b.onResolve({ filter: /\/components\/(UserMenu|ProfileSetup|ErrorModal|Footer|SEO|GoogleSignInButton)$/ }, args => ({
                path: `stub:${args.path.split('/').at(-1)}`,
                external: true,
            }));
            b.onResolve({ filter: /\/utils\/(api|authClient)$/ }, args => ({
                path: `stub:${args.path.split('/').at(-1)}`,
                external: true,
            }));
            b.onResolve({ filter: /\/hooks\/(useCurrentUser|usePaymentStatus)$/ }, args => ({
                path: `stub:${args.path.split('/').at(-1)}`,
                external: true,
            }));
        },
    }],
}).then(r => r.outputFiles[0].text);

function jwt(sub, exp = Math.floor(Date.now() / 1000) + 3600) {
    return `header.${Buffer.from(JSON.stringify({ sub, exp })).toString('base64url')}.signature`;
}

async function runEnv(options = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url: options.url || 'https://entropydrop.com/' });
    const { window } = dom;
    const prev = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const redirects = [];
    const userMenuMounts = [];
    const apiCalls = [];
    const fetchCalls = [];
    if (options.token) window.localStorage.setItem('token', options.token);
    const locationStub = {
        href: window.location.href,
        origin: window.location.origin,
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
        replace: url => redirects.push(String(url)),
        assign: url => redirects.push(String(url)),
    };
    const winProxy = new Proxy({}, {
        get(_target, prop) {
            if (prop === 'location') return locationStub;
            const value = window[prop];
            return typeof value === 'function' ? value.bind(window) : value;
        },
    });

    const stubs = {
        UserMenu: { UserMenu: () => { userMenuMounts.push(true); return React.createElement('div', { 'data-user-menu': '1' }); } },
        ProfileSetup: { ProfileSetup: () => null },
        ErrorModal: { ErrorModal: () => null },
        Footer: { Footer: () => null },
        SEO: { SEO: () => null },
        GoogleSignInButton: { GoogleSignInButton: () => React.createElement('button', { 'data-google-signin': '1' }, 'Google Sign-In') },
        api: {
            apiResponseJson: res => res.json(),
            apiFetch: async (url, init = {}) => {
                apiCalls.push({ url, ...init });
                if (options.onApi) return options.onApi(url, init);
                return new Response(JSON.stringify({}), { status: 200 });
            },
        },
        authClient: {
            refreshAuthSession: async () => options.refreshResult ?? { token: null, terminal: true },
        },
        useCurrentUser: {
            useCurrentUser: () => options.currentUser ?? { user: null, isLoading: false, profileUnavailable: false, refresh: async () => {} },
        },
        usePaymentStatus: {
            usePaymentStatus: () => options.paymentStatus ?? { status: 'available', isPaymentEnabled: true, isFigurePaymentEnabled: true, isPaymentUnderMaintenance: false, figureOrdersEnabled: true, retry: () => {} },
        },
    };

    const module = { exports: {} };
    vm.runInNewContext(await compiled, {
        module,
        exports: module.exports,
        window: winProxy,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        URL,
        URLSearchParams,
        Response,
        Headers,
        Request,
        AbortController,
        DOMException,
        Event: window.Event,
        StorageEvent: window.StorageEvent,
        CustomEvent: window.CustomEvent,
        atob,
        console,
        confirm: () => true,
        setTimeout,
        clearTimeout,
        fetch: async (url, init) => {
            fetchCalls.push({ url: String(url), init });
            if (options.onFetch) return options.onFetch(String(url), init);
            return new Response('', { status: 404 });
        },
        require(name) {
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.startsWith('stub:')) return stubs[name.slice(5)];
            return require(name);
        },
    });

    const node = window.document.getElementById('root');
    const root = createRoot(node);
    return {
        ...module.exports,
        dom,
        window,
        node,
        redirects,
        userMenuMounts,
        apiCalls,
        fetchCalls,
        render: el => React.act(async () => root.render(el)),
        async close() {
            await React.act(async () => root.unmount());
            global.window = prev.window;
            global.document = prev.document;
            global.IS_REACT_ACT_ENVIRONMENT = prev.act;
            dom.window.close();
        },
    };
}

test('CONTRACT-3: extractApiErrorMessage handles strings, FastAPI 422 arrays, structured objects, and never returns objects', async () => {
    const env = await runEnv();
    try {
        const { extractApiErrorMessage } = env;
        assert.equal(extractApiErrorMessage('Simple error', 'fallback'), 'Simple error');
        assert.equal(extractApiErrorMessage('   ', 'fallback'), 'fallback');
        assert.equal(extractApiErrorMessage(null, 'fallback'), 'fallback');
        assert.equal(extractApiErrorMessage(undefined, 'fallback'), 'fallback');
        assert.equal(extractApiErrorMessage({ code: 'account_frozen', message: 'Account is frozen' }, 'fallback'), 'Account is frozen');
        assert.equal(extractApiErrorMessage({ code: 'rate_limited' }, 'fallback'), 'rate_limited');
        assert.equal(extractApiErrorMessage({ error: 'Upstream failed' }, 'fallback'), 'Upstream failed');
        assert.equal(extractApiErrorMessage({ detail: { message: 'Nested detail' } }, 'fallback'), 'Nested detail');
        assert.equal(
            extractApiErrorMessage([
                { loc: ['body', 'title'], msg: 'String should have at most 100 characters' },
                { loc: ['body', 'content'], msg: 'Field required' },
            ], 'fallback'),
            'title: String should have at most 100 characters; content: Field required',
        );
        assert.equal(extractApiErrorMessage([{ msg: 'Invalid input' }], 'fallback'), 'Invalid input');
        assert.equal(extractApiErrorMessage([{ loc: ['body'], msg: 'Root error' }], 'fallback'), 'Root error');
        assert.equal(extractApiErrorMessage({ unknown: 123 }, 'fallback'), 'fallback');
        assert.equal(typeof extractApiErrorMessage({ nested: { a: [1, 2] } }, 'fallback'), 'string');
    } finally {
        await env.close();
    }
});

test('FE-COM-5: ArticleMarkdown sanitizes dangerous HTML while preserving <br>, GFM tables, and fenced code blocks', async () => {
    const env = await runEnv();
    try {
        const md = [
            '| Col | Notes |',
            '| --- | --- |',
            '| A | line 1<br>line 2 |',
            '',
            '```python',
            'print(1)',
            '```',
            '',
            '![demo](/articles/images/demo.webp)',
            '<script>alert(1)</script>',
            '<iframe src="https://evil.example/"></iframe>',
            '<img src="x" onerror="alert(2)">',
            '<a href="javascript:alert(3)">bad link</a>',
            '<style>body { display: none; }</style>',
        ].join('\n');
        await env.render(React.createElement(env.ArticleMarkdown, { content: md, allowRawHtml: true }));
        assert.ok(env.node.querySelector('br'), '<br> is preserved');
        assert.ok(env.node.querySelector('table'), 'GFM table is preserved');
        assert.equal(env.node.querySelector('script'), null, '<script> stripped');
        assert.equal(env.node.querySelector('iframe'), null, '<iframe> stripped');
        assert.equal(env.node.querySelector('style'), null, '<style> stripped');
        for (const img of env.node.querySelectorAll('img')) {
            assert.equal(img.getAttribute('onerror'), null, 'onerror attribute stripped');
        }
        const link = env.node.querySelector('a');
        assert.ok(!link || !String(link.getAttribute('href') || '').startsWith('javascript:'), 'javascript: href stripped');
        assert.match(env.node.textContent, /python/);
    } finally {
        await env.close();
    }
});

test('FE-COM-5: ArticlePage rejects traversal slugs without fetching and rejects non-markdown content types', async () => {
    const env = await runEnv({
        onFetch: async () => new Response('{"secret":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    });
    try {
        await env.render(React.createElement(
            MemoryRouter,
            { key: 'traversal', initialEntries: ['/public/blog/..%2F..%2Fsecret'] },
            React.createElement(Routes, null,
                React.createElement(Route, { path: '/public/blog/:id', element: React.createElement(env.ArticlePage, { current: env.en }) })),
        ));
        assert.equal(env.fetchCalls.length, 0, 'traversal slug must not initiate any fetch');
        assert.match(env.node.textContent, /Article not found/);

        // Valid slug receiving application/json is rejected by MIME check
        await env.render(React.createElement(
            MemoryRouter,
            { key: 'valid-json', initialEntries: ['/public/blog/valid-slug'] },
            React.createElement(Routes, null,
                React.createElement(Route, { path: '/public/blog/:id', element: React.createElement(env.ArticlePage, { current: env.en }) })),
        ));
        assert.ok(env.fetchCalls.length > 0);
        assert.match(env.node.textContent, /Article not found/);
    } finally {
        await env.close();
    }
});

test('FE-COM-4: Layout normalizes trailing slashes for /space/login/ and /space/authorize/ so duplicate UserMenu is not mounted', async () => {
    for (const pathname of ['/space/login/', '/space/authorize/', '/space/login///']) {
        const env = await runEnv();
        try {
            await env.render(React.createElement(
                MemoryRouter,
                { initialEntries: [pathname] },
                React.createElement(env.Layout, {
                    current: env.en,
                    lang: 'en',
                    setLang: () => {},
                    isAuto: false,
                    setIsAuto: () => {},
                }, React.createElement('div', null, 'child')),
            ));
            assert.equal(env.node.querySelector('[data-user-menu]'), null, `UserMenu must not mount on ${pathname}`);
        } finally {
            await env.close();
        }
    }
});

test('FE-COM-7: SpaceLoginPage activates handoff on external cross-tab sign-in', async () => {
    const userObj = { id: 'user-x', profile_setup_completed: true };
    const currentUser = { user: null, isLoading: false, profileUnavailable: false, refresh: async () => {} };
    const env = await runEnv({
        url: 'https://entropydrop.com/space/login?destination=https%3A%2F%2Fspace.entropydrop.com%2F',
        currentUser,
        refreshResult: { token: null, terminal: true },
    });
    try {
        await env.render(React.createElement(env.SpaceLoginPage, { current: env.en }));
        assert.ok(env.node.querySelector('[data-google-signin]'), 'initially shows Google sign-in');
        assert.equal(env.redirects.length, 0);

        const freshToken = jwt('user-x');
        currentUser.user = userObj;
        await React.act(async () => {
            env.window.localStorage.setItem('token', freshToken);
            env.window.dispatchEvent(new env.window.StorageEvent('storage', { key: 'token' }));
        });
        assert.equal(env.redirects.length, 1);
        assert.match(env.redirects[0], /^https:\/\/space\.entropydrop\.com\/#token=/);
    } finally {
        await env.close();
    }
});

test('Apps and paused Pro checkout share one Discord invite without replacing payment retries', async () => {
    const options = {};
    const env = await runEnv(options);
    const invite = 'a[href="https://discord.gg/zxd8RjUyYt"]';
    try {
        await env.render(React.createElement(
            MemoryRouter, { initialEntries: ['/pet/apps'] }, React.createElement(env.PetAppsPage, { current: env.en }),
        ));
        assert.deepEqual(
            [...env.node.querySelectorAll('.pet-apps-grid h2')].map(node => node.textContent),
            ['macOS', 'Android', 'Windows', 'Export for Codex'],
        );
        const choosePet = env.node.querySelector('.pet-apps-grid a[href="/pet/discover"]');
        assert.ok(choosePet.textContent.includes(env.en.petApps.codexChoose));
        const link = env.node.querySelector('.pet-apps-heading ' + invite);
        assert.equal(link.textContent, env.en.common.joinDiscord);
        assert.equal(link.target, '_blank');
        assert.ok(link.relList.contains('noopener') && link.relList.contains('noreferrer'));
        assert.equal(env.node.querySelectorAll(invite).length, 1);

        let retries = 0;
        for (const status of ['checking', 'unavailable', 'maintenance', 'available']) {
            options.paymentStatus = {
                status,
                isPaymentEnabled: status === 'available',
                isPaymentUnderMaintenance: status !== 'available',
                retry: () => { retries++; },
            };
            await env.render(React.createElement(
                MemoryRouter, { initialEntries: ['/pro'] }, React.createElement(env.ProPage, { current: env.en }),
            ));
            assert.equal(env.node.querySelectorAll(invite).length, status === 'maintenance' ? 1 : 0, status);
            assert.equal(env.node.textContent.includes(env.en.pro.paymentUnderMaintenance), status === 'maintenance', status);
            if (status === 'unavailable') {
                await React.act(async () => env.node.querySelector('[role="status"] button').click());
                assert.equal(retries, 1);
            }
        }
    } finally {
        await env.close();
    }
});

test('mobile Pro comparison keeps terms per plan and only starts checkout on explicit purchase', async () => {
    const env = await runEnv({ token: jwt('u1'), currentUser: { user: { id: 'u1', is_pro: false } } });
    try {
        await env.render(React.createElement(
            MemoryRouter, { initialEntries: ['/pro'] }, React.createElement(env.ProPage, { current: env.en }),
        ));
        const plans = [...env.node.querySelectorAll('input[name="pro-plan"]')];
        assert.deepEqual(plans.map(input => input.value), ['free', 'pro_plus', 'pro_max']);
        for (const input of plans) {
            const perks = env.en.pro.perks[input.value];
            const summary = input.closest('label').textContent;
            for (const text of [perks.title, '$' + perks.price, perks.totalCreditsLabel, perks.totalCreditsValue, perks.private]) {
                assert.ok(summary.includes(text), text);
            }
            const details = env.node.querySelector('#' + input.getAttribute('aria-controls')).textContent;
            assert.ok(details.includes(perks.totalCreditsValue));
            assert.ok(details.includes(perks.totalCreditsLabel));
            if (input.value !== 'free') {
                assert.match(details, /Automatically granted every 31 days/);
                assert.doesNotMatch(details, /\b10 Credits\b|sign in every 31 days/i);
            }
        }
        const selected = () => env.node.querySelector('input[name="pro-plan"]:checked');
        const panel = () => env.node.querySelector('#' + selected().getAttribute('aria-controls'));
        const click = el => React.act(async () => el.click());
        const term = label => [...panel().querySelectorAll('button[aria-pressed]')].find(el => el.textContent.startsWith(label));
        assert.equal(selected().value, 'pro_plus');
        await click(term(env.en.pro.duration3m));
        await click(plans[2]);
        assert.equal(term(env.en.pro.duration1m).getAttribute('aria-pressed'), 'true');
        await click(term(env.en.pro.duration1y));
        await click(plans[0]);
        assert.equal(panel().querySelector('button'), null);
        await click(plans[1]);
        assert.equal(term(env.en.pro.duration3m).getAttribute('aria-pressed'), 'true');
        assert.ok(panel().textContent.includes(env.en.pro.billingFootnote));
        assert.ok(env.node.querySelector('a[href="/credits?tab=topup"]'));
        assert.equal(env.apiCalls.length, 0);
        await click([...panel().querySelectorAll('button')].find(button => button.textContent.includes('Buy 3 Months · $21.00 USD')));
        assert.equal(env.apiCalls.length, 1);
        const { tier, action, duration_days } = JSON.parse(env.apiCalls[0].body);
        assert.deepEqual([tier, action, duration_days], ['pro_plus', 'purchase', 93]);
        assert.equal(JSON.parse(env.apiCalls[0].body).expected_amount_cents, 2100);
        assert.equal(JSON.parse(env.apiCalls[0].body).expected_credits, 100);
    } finally {
        await env.close();
    }
});

test('Pro savings compare only the extra Credits over Free, even while checkout is paused', async () => {
    const env = await runEnv({
        paymentStatus: { status: 'maintenance', isPaymentEnabled: false, isPaymentUnderMaintenance: true },
    });
    try {
        await env.render(React.createElement(
            MemoryRouter, { initialEntries: ['/pro'] }, React.createElement(env.ProPage, { current: env.en }),
        ));
        const note = env.node.querySelector('#pro-savings-note').textContent;
        assert.ok(!env.node.textContent.includes(env.en.credits.commercialRightsNotice));
        assert.doesNotMatch(env.node.textContent, /Digital commercial use is limited to eligible works/);
        assert.ok(env.node.querySelector('a[href="/skin/tos"]'));
        assert.ok(env.node.querySelector('a[href="/skin/refund-policy"]'));
        assert.match(note, /exclude other Pro benefits/);
        assert.match(note, /10 Credits.*Free.*31 days/);
        assert.match(note, /fixed-size packs/);
        assert.equal(env.node.querySelector('#plan-details-free output'), null);
        for (const [tier, values] of [
            ['pro_plus', [['11.1%', '90', 9, 1], ['22.2%', '270', 27, 6], ['29.6%', '1,080', 108, 32]]],
            ['pro_max', [['31%', '290', 29, 9], ['37.9%', '870', 87, 33], ['44.8%', '3,480', 348, 156]]],
        ]) {
            await React.act(async () => env.node.querySelector(`input[value="${tier}"]`).click());
            const panel = env.node.querySelector('#plan-details-' + tier);
            const choices = [...panel.querySelectorAll('button[aria-pressed]')];
            assert.equal(choices.length, 3);
            const group = panel.querySelector('[role="group"]');
            const summary = panel.querySelector('output');
            assert.equal(group.getAttribute('aria-describedby'), summary.id + ' pro-savings-note');
            assert.equal(summary.getAttribute('aria-live'), 'polite');
            for (const [index, [percent, extra, packCost, saved]] of values.entries()) {
                assert.ok(choices[index].textContent.includes('Save ' + percent));
                await React.act(async () => choices[index].click());
                assert.equal(choices[index].getAttribute('aria-pressed'), 'true');
                assert.ok(summary.textContent.includes(extra + ' Credits'));
                assert.ok(summary.textContent.includes('$' + packCost + ' at pack rates'));
                assert.ok(summary.textContent.includes('Save $' + saved));
            }
        }
        assert.equal(env.apiCalls.length, 0);
    } finally {
        await env.close();
    }
});

test('Pro-Max opens its own renewal and switching plans preserves the downgrade restriction', async () => {
    const env = await runEnv({ token: jwt('u1'), currentUser: { user: { id: 'u1', is_pro: true, pro_level: 'pro-max' } } });
    try {
        await env.render(React.createElement(
            MemoryRouter, { initialEntries: ['/pro'] }, React.createElement(env.ProPage, { current: env.en }),
        ));
        assert.equal(env.node.querySelector('input[name="pro-plan"]:checked').value, 'pro_max');
        assert.match(env.node.querySelector('#plan-details-pro_max').textContent, /Extend \+1 Month/);
        await React.act(async () => env.node.querySelector('input[value="pro_plus"]').click());
        const plus = env.node.querySelector('#plan-details-pro_plus');
        assert.ok(plus.textContent.includes(env.en.pro.cannotDowngradeNote));
        assert.equal(plus.querySelector('output'), null);
        assert.ok(env.node.querySelector('#plan-details-pro_max output'));
        assert.ok([...plus.querySelectorAll('button')].find(button => button.textContent.includes('Buy 1 Month')).disabled);
        assert.equal(env.apiCalls.length, 0);
    } finally {
        await env.close();
    }
});

test('CONTRACT-2: ProPage sends expected_amount_cents & expected_credits on upgrade and refreshes quote on 409 quote_changed', async () => {
    let quoteReads = 0;
    const env = await runEnv({
        token: jwt('u1'),
        currentUser: {
            user: { id: 'u1', is_pro: true, pro_level: 'pro-plus', pro_expires_at: '2027-06-01T00:00:00Z' },
            isLoading: false,
            profileUnavailable: false,
            refresh: async () => {},
        },
        onApi: async (url, init) => {
            if (url === '/api/orders/pro/upgrade-quote') {
                quoteReads++;
                return new Response(JSON.stringify({
                    eligible: true,
                    remaining_days: 31,
                    amount_cents: quoteReads === 1 ? 1200 : 1250,
                    amount_usd: quoteReads === 1 ? 12 : 12.5,
                    immediate_bonus_credits: 200,
                }), { status: 200 });
            }
            if (url === '/api/orders/subscription/create' && init.method === 'POST') {
                return new Response(JSON.stringify({
                    detail: { code: 'quote_changed', message: 'Upgrade quote changed. Please refresh and try again.' },
                }), { status: 409 });
            }
            return new Response(JSON.stringify({}), { status: 200 });
        },
    });
    try {
        await env.render(React.createElement(
            MemoryRouter,
            { initialEntries: ['/pro'] },
            React.createElement(env.ProPage, { current: env.en }),
        ));
        assert.equal(quoteReads, 1);
        await React.act(async () => env.node.querySelector('input[value="pro_max"]').click());
        const upgrade = env.node.querySelector('#plan-details-pro_max').textContent;
        assert.ok(upgrade.includes(env.en.pro.upgradeSummaryNote.replace('{days}', '31').replace('{credits}', '200')));
        assert.doesNotMatch(upgrade, /Save |at pack rates/);
        assert.equal(env.node.querySelector('#plan-details-pro_max output'), null);
        assert.ok(!upgrade.includes(env.en.pro.perks.pro_max.totalCreditsLabel));
        const upgradeBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes('Upgrade Remaining 31 Days'));
        assert.ok(upgradeBtn);
        await React.act(async () => upgradeBtn.click());

        const createReq = env.apiCalls.find(c => c.url === '/api/orders/subscription/create');
        assert.ok(createReq);
        const sent = JSON.parse(createReq.body);
        assert.equal(sent.expected_amount_cents, 1200);
        assert.equal(sent.expected_credits, 200);
        assert.equal(env.redirects.length, 0, '409 quote_changed must not redirect');
        assert.equal(quoteReads, 2, '409 quote_changed refreshes upgrade quote');
        assert.match(env.node.textContent, /Upgrade quote changed/);
    } finally {
        await env.close();
    }
});

test('FE-COM-1 & FE-COM-4: App redirects legacy figure and monitor URLs and locks English on /space/intro/', async () => {
    const appCompiled = await build({
        stdin: {
            contents: `export { default as App } from './src/App';`,
            resolveDir: rootDir,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        supported: { 'dynamic-import': false },
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react'],
        define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'https://api.example.test', DEV: false }) },
        plugins: [{
            name: 'app-stub',
            setup(b) {
                b.onResolve({ filter: /\.\/components\/Layout$/ }, () => ({ path: 'stub:Layout', external: true }));
                b.onResolve({ filter: /\.\/pages\// }, args => ({ path: `page:${args.path.split('/').at(-1)}`, external: true }));
            },
        }],
    });

    // RouteReadySignal needs a frame. Without it the route error boundary can
    // swallow an exception after the URL changes but before the page is usable.
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://entropydrop.com/figure?postId=abc123', pretendToBeVisual: true });
    const prev = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.localStorage.setItem('lang', 'zh-hans');
    dom.window.localStorage.setItem('isAuto', 'false');

    const observed = { layoutLang: null, path: null, search: null };
    function LocationProbe() {
        const loc = useLocation();
        observed.path = loc.pathname;
        observed.search = loc.search;
        observed.hash = loc.hash;
        observed.navigate = useNavigate();
        observed.action = useNavigationType();
        return null;
    }

    const module = { exports: {} };
    vm.runInNewContext(appCompiled.outputFiles[0].text, {
        module,
        exports: module.exports,
        window: dom.window,
        document: dom.window.document,
        localStorage: dom.window.localStorage,
        navigator: dom.window.navigator,
        URL,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        console,
        require(name) {
            if (name === 'react-router-dom') {
                const real = require('react-router-dom');
                return {
                    ...real,
                    BrowserRouter: ({ children }) => React.createElement(MemoryRouter, { initialEntries: [dom.window.location.pathname + dom.window.location.search] }, React.createElement(LocationProbe), children),
                };
            }
            if (name === 'stub:Layout') {
                return { Layout: ({ lang, children }) => { observed.layoutLang = lang; return React.createElement('div', null, children); } };
            }
            if (name.startsWith('page:')) {
                const exportName = name.slice(5);
                return { [exportName]: ({ current }) => React.createElement('div', { 'data-page': exportName, 'data-lang': current?.lang }) };
            }
            return require(name);
        },
    });

    const root = createRoot(dom.window.document.getElementById('root'));
    try {
        await React.act(async () => root.render(React.createElement(module.exports.App)));
        await React.act(async () => new Promise(r => setTimeout(r, 20)));
        assert.equal(observed.path, '/figure/discussions');
        assert.equal(observed.search, '?postId=abc123');
        assert.ok(dom.window.document.querySelector('[data-page="FigurePage"]'));

        await React.act(async () => observed.navigate('/skin/monitor?source=pet#tasks'));
        assert.equal(observed.path, '/monitor');
        assert.equal(observed.search, '?source=pet');
        assert.equal(observed.hash, '#tasks');
        assert.equal(observed.action, 'REPLACE');
        assert.ok(dom.window.document.querySelector('[data-page="MonitorPage"]'));
    } finally {
        await React.act(async () => root.unmount());
        global.window = prev.window;
        global.document = prev.document;
        global.IS_REACT_ACT_ENVIRONMENT = prev.act;
        dom.window.close();
    }

    // Also verify trailing-slash /space/intro/ enforces English lock
    const dom2 = new JSDOM('<div id="root"></div>', { url: 'https://entropydrop.com/space/intro/', pretendToBeVisual: true });
    global.window = dom2.window;
    global.document = dom2.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom2.window.localStorage.setItem('lang', 'zh-hans');
    dom2.window.localStorage.setItem('isAuto', 'false');
    observed.layoutLang = null;
    const module2 = { exports: {} };
    vm.runInNewContext(appCompiled.outputFiles[0].text, {
        module: module2,
        exports: module2.exports,
        window: dom2.window,
        document: dom2.window.document,
        localStorage: dom2.window.localStorage,
        navigator: dom2.window.navigator,
        URL,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        console,
        require(name) {
            if (name === 'react-router-dom') {
                const real = require('react-router-dom');
                return {
                    ...real,
                    BrowserRouter: ({ children }) => React.createElement(MemoryRouter, { initialEntries: ['/space/intro/'] }, children),
                };
            }
            if (name === 'stub:Layout') {
                return { Layout: ({ lang, children }) => { observed.layoutLang = lang; return React.createElement('div', null, children); } };
            }
            if (name.startsWith('page:')) {
                const exportName = name.slice(5);
                return { [exportName]: ({ current }) => React.createElement('div', { 'data-page': exportName, 'data-lang': current?.lang }) };
            }
            return require(name);
        },
    });
    const root2 = createRoot(dom2.window.document.getElementById('root'));
    try {
        await React.act(async () => root2.render(React.createElement(module2.exports.App)));
        await React.act(async () => new Promise(r => setTimeout(r, 20)));
        assert.equal(observed.layoutLang, 'en');
        assert.equal(dom2.window.document.documentElement.lang, 'en');
        assert.ok(dom2.window.document.querySelector('[data-page="SpacePage"]'));
    } finally {
        await React.act(async () => root2.unmount());
        global.window = prev.window;
        global.document = prev.document;
        global.IS_REACT_ACT_ENVIRONMENT = prev.act;
        dom2.window.close();
    }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter, Routes, Route, useNavigate, useLocation } = require('react-router-dom');
const projectRoot = path.resolve(__dirname, '..');
const visualNames = new Set(['MCModal', 'DiscoveryBackground', 'Skin2DImg', 'SEO', 'UserMenu', 'ErrorModal', 'LoadingPlaceholder', 'CreatePostForm', 'PostDetailView', 'AddVideoForm']);
const compiled = build({
    stdin: { contents: `
        export { apiFetch, apiJson, apiResponseJson } from './src/utils/api';
        export { request } from './src/utils/httpClient';
        export { bootstrapAuthSession } from './src/utils/authClient';
        export { SharedRequestCache } from './src/utils/sharedRequestCache';
        export { useVisiblePolling } from './src/hooks/useVisiblePolling';
        export { useCurrentUser } from './src/hooks/useCurrentUser';
        export { useDiscoverySearch } from './src/pages/discovery/useDiscoverySearch';
        export { useSkinDetails } from './src/components/mcmodal/useSkinDetails';
        export { useForumActions } from './src/pages/figure/useForumActions';
        export { useForumData } from './src/pages/figure/useForumData';
        export { useSkinLicensePolicy } from './src/hooks/useSkinLicensePolicy';
        export { lazyPreview } from './src/components/lazyPreview';
        export { DiscoveryPage } from './src/pages/DiscoveryPage';
        export { FigurePage } from './src/pages/FigurePage';
        export { Layout } from './src/components/Layout';
        // Load the real menu directly while Layout keeps its visual stub.
        export { UserMenu } from './src/components/UserMenu.tsx';
        export { default as current } from './src/constants/locales/en';
    `, resolveDir: projectRoot, loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-router-dom', 'react-dom'],
    define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'https://api.example.test', DEV: false }) },
    plugins: [{ name: 'architecture-visual-boundaries', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            const name = args.path === '@iconify/react' ? 'Icon' : args.path.split('/').at(-1);
            if (name === 'Icon' || visualNames.has(name)) return { path: `architecture-visual:${name}`, external: true };
        });
    } }],
}).then(result => result.outputFiles[0].text);
function deferred() { let resolve; const promise = new Promise(done => { resolve = done }); return { resolve, promise }; }
function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }); }
function skin(id) { return { id, result: `${id}.png`, prompt: '', is_public: true, name: id, creator: { id: 'user', username: 'user' } }; }
function post(id) { return { id, title: id, category: 'discussions', comments: [] }; }
async function setup(fetch = async () => json({}), token = 'user') {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/', pretendToBeVisual: true });
    const { window } = dom;
    if (token) window.localStorage.setItem('token', token);
    const loads = [], events = [], errors = [];
    window.localStorage.setItem('isAuto', 'false');
    window.addEventListener('global-error', event => events.push(event.detail));
    window.fetch = fetch;
    const originalFetch = window.fetch;
    const module = { exports: {} };
    const requireModule = name => {
        if (!name.startsWith('architecture-visual:')) return require(name);
        const component = name.split(':')[1]; loads.push(component);
        if (component === 'Icon') return { Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }) };
        if (component === 'DiscoveryBackground') return { DiscoveryBackground: ({ onSelect }) => React.createElement('button', { 'data-pick': true, onClick: () => onSelect(skin('picked')) }, 'pick skin') };
        if (component === 'MCModal') return { MCModal: function MockModal({ item, closeModal, onItemSelect, onEdit }) {
            const [sidebarOpen, setSidebarOpen] = React.useState(false);
            return React.createElement('div', { 'data-modal': item.id, 'data-sidebar': String(sidebarOpen) },
                item.result,
                React.createElement('button', { onClick: () => setSidebarOpen(true) }, 'open sidebar'),
                React.createElement('button', { onClick: closeModal }, 'close skin'),
                React.createElement('button', { onClick: () => onEdit(item.result, item.id) }, 'edit skin'),
                React.createElement('button', { onClick: () => onItemSelect('next') }, 'next skin'));
        } };
        if (component === 'CreatePostForm') return { CreatePostForm: () => React.createElement('div', null, 'editor loaded') };
        return { [component]: () => null };
    };
    vm.runInNewContext(await compiled, { module, exports: module.exports, require: requireModule,
        window, document: window.document, localStorage: window.localStorage, navigator: window.navigator,
        fetch: (...args) => window.fetch(...args), URL, URLSearchParams, Request, Response, Headers, FormData, Blob, AbortController, DOMException,
        atob, Event: window.Event, CustomEvent: window.CustomEvent, alert() {}, setTimeout, clearTimeout,
        console: { ...console, error: (...args) => errors.push(args) },
    });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window; global.document = window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    // Let React detect native input events after the first DOM is available.
    const { createRoot } = require('react-dom/client');
    const root = createRoot(window.document.getElementById('root'));
    return { ...module.exports, window, root, node: window.document.getElementById('root'), events, errors, loads, originalFetch,
        render: element => React.act(() => root.render(element)),
        async close() { await React.act(() => root.unmount()); global.window = previous.window; global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act; window.close(); },
    };
}
async function click(env, text) {
    const button = [...env.node.querySelectorAll('button')].find(node => node.textContent === text);
    assert.ok(button, `button ${text}`);
    await React.act(() => button.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
}

test('request client leaves native fetch unchanged and adds credentials only to backend API calls', async () => {
    const calls = [];
    const env = await setup(async (url, options) => { calls.push({ url, options }); return json({}); });
    try {
        assert.strictEqual(env.window.fetch, env.originalFetch);
        await env.request('https://cdn.example.test/skin.png');
        await env.request('https://api.example.test/api/logs/a');
        assert.equal(calls[0].options.headers.has('Authorization'), false);
        assert.equal(calls[0].options.credentials, undefined);
        assert.equal(calls[1].options.headers.get('Authorization'), 'Bearer user');
        assert.equal(calls[1].options.credentials, 'include');
    } finally { await env.close(); }
});

test('anonymous shared-skin lookups omit both authorization and cookies even for a signed-in owner', async () => {
    const calls = [];
    const env = await setup(async (url, options) => { calls.push({ url, options }); return json({ detail: 'Permission denied' }, 403); });
    try {
        const response = await env.apiFetch('/api/logs/private-skin', {
            auth: 'none', credentials: 'omit', cache: 'no-store', skipGlobalError: true,
        });
        assert.equal(response.status, 403);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].options.headers.has('Authorization'), false);
        assert.equal(calls[0].options.credentials, 'omit');
        assert.equal(env.events.length, 0);
    } finally { await env.close(); }
});

test('profile consumers share a request; cancelling one lease leaves the other request alive', async () => {
    const work = deferred(); let calls = 0, signal;
    const env = await setup((url, options) => { calls++; signal = options.signal; return work.promise; });
    try {
        const controller = new AbortController();
        const first = env.apiFetch('/api/users/me', { signal: controller.signal });
        const second = env.apiFetch('/api/users/me');
        await new Promise(resolve => setImmediate(resolve));
        const cancelled = assert.rejects(first, { name: 'AbortError' });
        controller.abort(); await cancelled;
        assert.equal(calls, 1); assert.equal(signal.aborted, false);
        work.resolve(json({ id: 'user' }));
        assert.equal((await (await second).json()).id, 'user');
        assert.equal((await (await env.apiFetch('/api/users/me')).json()).id, 'user');
        assert.equal(calls, 1);
    } finally { await env.close(); }
});

test('all leases cancelled abort the network and the next request retries', async () => {
    const work = deferred(); let calls = 0, signal;
    const env = await setup((url, options) => { calls++; signal = options.signal; return calls === 1 ? work.promise : json({ id: 'retry' }); });
    try {
        const controller = new AbortController();
        const pending = env.apiFetch('/api/users/me', { signal: controller.signal });
        await new Promise(resolve => setImmediate(resolve));
        const cancelled = assert.rejects(pending, { name: 'AbortError' }); controller.abort(); await cancelled;
        await Promise.resolve(); assert.equal(signal.aborted, true);
        assert.equal((await (await env.apiFetch('/api/users/me')).json()).id, 'retry');
        work.resolve(json({ id: 'stale' })); await new Promise(resolve => setImmediate(resolve));
        assert.equal((await (await env.apiFetch('/api/users/me')).json()).id, 'retry'); assert.equal(calls, 2);
    } finally { await env.close(); }
});

test('mutations and profile update events invalidate cached reads', async () => {
    let reads = 0;
    const env = await setup(async (url, options) => json({ id: options.method === 'POST' ? 'write' : `read-${++reads}` }));
    try {
        await env.apiFetch('/api/users/me'); await env.apiFetch('/api/users/me'); assert.equal(reads, 1);
        await env.apiFetch('/api/users/me/minecraft_skin', { method: 'POST', body: '{}' });
        await env.apiFetch('/api/users/me'); assert.equal(reads, 2);
        env.window.dispatchEvent(new env.window.Event('user-updated'));
        await env.apiFetch('/api/users/me'); assert.equal(reads, 3);
        await env.apiFetch('/api/users/me', { cache: 'no-store' }); assert.equal(reads, 4);
    } finally { await env.close(); }
});

test('temporary or rejected query responses are not cached', async () => {
    let reads = 0;
    const env = await setup(async () => json({ id: 'recovered' }, ++reads === 1 ? 503 : 200));
    try {
        assert.equal((await env.apiFetch('/api/users/me', { skipGlobalError: true })).status, 503);
        assert.equal((await (await env.apiFetch('/api/users/me')).json()).id, 'recovered'); assert.equal(reads, 2);
    } finally { await env.close(); }
});

test('JSON parsing cannot commit an earlier account body', async () => {
    const body = deferred();
    const env = await setup(async () => ({ ok: true, status: 200, json: () => body.promise }));
    try {
        const pending = env.apiJson('/api/logs/a'); await new Promise(resolve => setImmediate(resolve));
        const rejected = assert.rejects(pending, { name: 'AbortError' });
        env.window.localStorage.setItem('token', 'new-user'); body.resolve({ private: true }); await rejected;
    } finally { await env.close(); }
});

test('shared query cache enforces entry limits, byte budget and expiry', async () => {
    const env = await setup();
    try {
        const cache = new env.SharedRequestCache(value => value);
        for (let i = 0; i < 33; i++) await cache.get(String(i), 10000, async () => 1);
        assert.equal(await cache.get('0', 10000, async () => 2), 2);
        await cache.get('huge', 10000, async () => 3 * 1024 * 1024);
        assert.equal(await cache.get('huge', 10000, async () => 4), 4);
        await cache.get('expired', -1, async () => 1);
        assert.equal(await cache.get('expired', 10000, async () => 2), 2);
    } finally { await env.close(); }
});

test('mounted current-user hooks reuse profile data and clear it on account change and logout', async () => {
    let reads = 0;
    const env = await setup(async (url, options) => { reads++; return json({ id: options.headers.get('Authorization').slice(7), username: 'loaded' }); });
    let first, second;
    function Consumer({ index }) { const state = env.useCurrentUser(); if (index === 1) first = state; else second = state;
        return React.createElement('span', null, state.user?.id || 'anonymous'); }
    try {
        await env.render(React.createElement(React.StrictMode, null, React.createElement(Consumer, { index: 1 }), React.createElement(Consumer, { index: 2 })));
        assert.equal(reads, 1); assert.equal(first.user.id, 'user'); assert.equal(second.user.id, 'user');
        await React.act(() => first.refresh(true));
        assert.equal(reads, 2); assert.equal(second.user.id, 'user');
        await React.act(() => { env.window.localStorage.setItem('token', 'other-user'); env.window.dispatchEvent(new env.window.Event('auth-token-updated')); });
        assert.equal(reads, 3); assert.equal(first.user.id, 'other-user');
        await React.act(() => { env.window.localStorage.removeItem('token'); env.window.dispatchEvent(new env.window.Event('logout')); });
        assert.equal(first.user, null); assert.equal(second.user, null); assert.equal(env.node.textContent, 'anonymousanonymous');
    } finally { await env.close(); }
});

test('new mail refreshes cached credits once for the closed menu and other profile consumers', async () => {
    let reads = 0, credits = 10;
    const notifications = [];
    const env = await setup(async url => {
        const { pathname } = new URL(url);
        if (pathname === '/api/auth/refresh') return json({ access_token: 'user' });
        if (pathname === '/api/users/me') {
            reads++;
            return json({ id: 'user', username: 'Maker', credits });
        }
        assert.equal(pathname, '/api/forum/notifications');
        return json({ page: 1, notifications, unread_count: notifications.filter(n => !n.isRead).length, total: notifications.length });
    });
    function Balance() {
        return React.createElement('output', null, env.useCurrentUser().user?.credits);
    }
    const poll = () => React.act(async () => env.window.document.dispatchEvent(new env.window.Event('visibilitychange')));
    const balance = () => env.node.querySelector('a[href="/credits"]').textContent;
    try {
        await env.bootstrapAuthSession();
        await env.render(React.createElement(MemoryRouter, null,
            React.createElement(env.UserMenu, { current: env.current }), React.createElement(Balance)));
        assert.equal(balance(), '10');
        assert.equal(reads, 1);

        credits = 17;
        notifications.unshift({ id: 'gift', type: 'system_gift', postTitle: '10|Gift', isRead: false });
        await poll();
        assert.equal(balance(), '17');
        assert.equal(env.node.querySelector('output').textContent, '17');
        assert.equal(reads, 2);
        await poll();
        const mail = env.node.querySelector('[data-icon="pixelarticons:mail"]').closest('button');
        await React.act(async () => mail.click());
        assert.equal(reads, 2, 'repeated polls and opening old mail do not reload the profile');

        notifications[0].isRead = true;
        notifications.unshift({ id: 'grant', type: 'subscription_grant', postTitle: '100', isRead: false });
        credits = 117;
        await poll();
        assert.equal(balance(), '117', 'a new message can arrive without increasing the unread count');
        assert.equal(reads, 3);
        notifications[0] = { id: 'reply', type: 'reply', senderName: 'Maker', isRead: false };
        await poll();
        assert.equal(reads, 4, 'new mail can replace an old notification with both counts unchanged');
        notifications[0].isRead = true;
        await poll();
        assert.equal(reads, 4, 'marking mail read is not a new delivery');
    } finally { await env.close(); }
});

for (const hidden of [false, true]) {
    test('Pro expiry refreshes the shared profile once ' + (hidden ? 'on returning to the tab' : 'while visible'), async () => {
        let reads = 0;
        const env = await setup(async () => json({
            id: 'user', profile_setup_completed: true, is_pro: ++reads === 1,
            pro_expires_at: new Date(Date.now() - 1000).toISOString(),
            next_monthly_login_days: reads === 1 ? 0 : 31,
        }));
        const props = { current: env.current, lang: 'en', setLang() {}, isAuto: true, setIsAuto() {} };
        function Countdown() {
            const { user } = env.useCurrentUser();
            return React.createElement('output', null, user?.is_pro ? 'Pro' : user?.next_monthly_login_days);
        }
        try {
            Object.defineProperty(env.window.document, 'hidden', { configurable: true, value: hidden });
            await env.render(React.createElement(MemoryRouter, null,
                React.createElement(env.Layout, props, React.createElement(Countdown))));
            assert.equal(reads, hidden ? 1 : 2);
            assert.equal(env.node.querySelector('output').textContent, hidden ? 'Pro' : '31');
            Object.defineProperty(env.window.document, 'hidden', { configurable: true, value: false });
            await React.act(() => env.window.document.dispatchEvent(new env.window.Event('visibilitychange')));
            assert.equal(reads, 2);
            assert.equal(env.node.querySelector('output').textContent, '31');
        } finally { await env.close(); }
    });
}

test('Discovery selection uses one modal, preserves URL parameters and follows back/forward', async () => {
    const env = await setup(async url => String(url).includes('/search') ? json({ items: [skin('one')], total: 1 }) : json(skin('seed')));
    let navigate, location;
    function Probe() { navigate = useNavigate(); location = useLocation(); return null; }
    const layoutProps = { current: env.current, lang: 'en', setLang() {}, isAuto: true, setIsAuto() {} };
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/skin/?id=seed&keep=yes'] }, React.createElement(Probe),
            React.createElement(env.Layout, layoutProps, React.createElement(Routes, null,
                React.createElement(Route, { path: '/skin/', element: React.createElement(env.DiscoveryPage, { current: env.current }) }),
                React.createElement(Route, { path: '/other', element: React.createElement('div', null, 'other page') })))));
        assert.equal(env.node.querySelectorAll('[data-modal]').length, 1);
        assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'seed');
        await click(env, env.current.discovery.modeList);
        assert.equal(location.search, '?id=seed&keep=yes&view=list'); assert.equal(env.node.querySelectorAll('[data-modal]').length, 1);
        await click(env, 'open sidebar');
        assert.equal(env.node.querySelector('[data-modal]').dataset.sidebar, 'true');
        await click(env, 'next skin');
        assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'next'); assert.equal(env.node.querySelector('[data-modal]').textContent.includes('seed.png'), false);
        assert.equal(env.node.querySelector('[data-modal]').dataset.sidebar, 'true');
        await React.act(() => navigate(-1)); assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'seed');
        assert.equal(env.node.querySelector('[data-modal]').dataset.sidebar, 'true');
        await React.act(() => navigate(1)); assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'next');
        assert.equal(env.node.querySelector('[data-modal]').dataset.sidebar, 'true');
        await click(env, 'close skin'); assert.equal(env.node.querySelector('[data-modal]'), null); assert.equal(location.search, '?keep=yes&view=list');
        await React.act(() => navigate('/other')); assert.equal(env.node.querySelector('[data-modal]'), null); assert.ok(env.node.textContent.includes('other page'));
    } finally { await env.close(); }
});

test('Discovery list keeps paging in reach and returns focus to the opened skin', async () => {
    const pages = [];
    const secondPage = deferred();
    const env = await setup(async url => {
        if (!String(url).includes('/search')) return json(skin('four'));
        const page = new URL(url).searchParams.get('page');
        pages.push(page);
        if (page === '2') return secondPage.promise;
        return json({ items: ['one', 'two', 'three', 'four'].map(skin), total: 25 });
    });
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/skin/?view=list'] },
            React.createElement(env.DiscoveryPage, { current: env.current })));
        const list = env.node.querySelector('ul[aria-label="Search Results"]');
        const cards = [...list.querySelectorAll('li > button')];
        // JSDOM has no layout. Simulate two rows of two cards.
        [...list.children].forEach((item, i) => Object.defineProperty(item, 'offsetTop', { value: Math.floor(i / 2) * 160 }));
        const press = key => env.window.document.activeElement.dispatchEvent(new env.window.KeyboardEvent('keydown', { key, bubbles: true }));
        cards[0].focus();
        press('ArrowRight');
        press('ArrowDown');
        assert.equal(env.window.document.activeElement, cards[3]);
        const scroller = list.closest('.custom-scrollbar');
        scroller.scrollTop = 160;
        await React.act(() => cards[3].click());
        assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'four');
        await click(env, 'close skin');
        assert.equal(env.window.document.activeElement, cards[3]);
        assert.equal(scroller.scrollTop, 160);

        const prev = env.node.querySelector('nav button[aria-label="Prev"]');
        const next = env.node.querySelector('nav button[aria-label="Next"]');
        assert.ok(next.compareDocumentPosition(list) & env.window.Node.DOCUMENT_POSITION_FOLLOWING);
        // Only the loaded grid needs realignment if the desktop header is offscreen.
        const workspace = list.parentElement;
        const alignments = [];
        workspace.getBoundingClientRect = () => ({ top: workspace.querySelector('ul') ? -200 : 0 });
        workspace.scrollIntoView = options => alignments.push(options.block);
        next.focus();
        await React.act(() => prev.click());
        await React.act(() => next.click());
        assert.deepEqual(alignments, []);
        assert.equal(next.getAttribute('aria-disabled'), 'true');
        await React.act(() => next.click());
        await React.act(() => secondPage.resolve(json({ items: [skin('last')], total: 25 })));
        assert.equal(scroller.scrollTop, 0);
        assert.deepEqual(alignments, ['start']);
        assert.equal(env.window.document.activeElement, next);
        assert.ok(env.node.querySelector('button[aria-label="Open skin last"]'));
        assert.equal(next.getAttribute('aria-disabled'), 'true');
        assert.equal(prev.getAttribute('aria-disabled'), 'false');
        assert.deepEqual(pages, ['1', '2']);
    } finally { await env.close(); }
});

async function submitDiscoverySearch(env, query) {
    const input = env.node.querySelector('input[type=search]');
    const setter = Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set;
    await React.act(() => {
        setter.call(input, query);
        input.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    });
    await React.act(() => input.form.querySelector('button[type=submit]').click());
}

test('guests can search the default 3D view and return to their search results', async () => {
    const queries = [];
    const env = await setup(async url => {
        if (!String(url).includes('/search')) return json(skin('one'));
        queries.push(new URL(url).searchParams.get('q'));
        return json({ items: [skin('one')], total: 1 });
    }, null);
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/skin/'] },
            React.createElement(env.DiscoveryPage, { current: env.current })));
        assert.deepEqual(queries, []);
        await submitDiscoverySearch(env, 'knight');
        assert.deepEqual(queries, ['knight']);
        const card = env.window.document.querySelector('[data-skin-id="one"]');
        await React.act(() => card.click());
        assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'one');
        await click(env, 'close skin');
        assert.equal(env.window.document.activeElement, card);
        await React.act(() => card.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        assert.equal(env.window.document.querySelector('[role=dialog]'), null);
        assert.equal(env.node.querySelector('input').value, 'knight');
    } finally { await env.close(); }
});

test('Discovery restores the searched page, scroll and focus after editing and closes the preview stack once', async () => {
    const env = await setup(async url => String(url).includes('/search')
        ? json({ items: [skin('two')], total: 25 }) : json(skin('next')));
    let navigate, location;
    function Probe() { navigate = useNavigate(); location = useLocation(); return null; }
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/previous', '/skin/?view=list&keep=yes'] },
            React.createElement(Probe), React.createElement(Routes, null,
                React.createElement(Route, { path: '/skin/', element: React.createElement(env.DiscoveryPage, { current: env.current }) }),
                React.createElement(Route, { path: '*', element: 'other page' }))));
        await submitDiscoverySearch(env, 'knight');
        const model = env.node.querySelector('select');
        await React.act(() => {
            model.value = 'SKING_DDJ';
            model.dispatchEvent(new env.window.Event('change', { bubbles: true }));
        });
        const sort = () => env.node.querySelector(`button[aria-label="${env.current.discovery.sortByLikes}"]`);
        await React.act(() => sort().click());
        await React.act(() => env.node.querySelector('nav button[aria-label="Next"]').click());
        const scroller = () => env.node.querySelector('.discovery-list');
        scroller().scrollTop = 160;
        await React.act(() => env.node.querySelector('[data-skin-id="two"]').click());
        await click(env, 'next skin');
        await click(env, 'edit skin');
        assert.equal(location.pathname, '/skin/edit');
        await React.act(() => navigate(-1));
        assert.equal(env.node.querySelector('[data-modal]').dataset.modal, 'next');
        await click(env, 'close skin');
        assert.equal(location.search, '?view=list&keep=yes');
        assert.equal(env.node.querySelector('input').value, 'knight');
        assert.equal(env.node.querySelector('select').value, 'SKING_DDJ');
        assert.equal(sort().getAttribute('aria-pressed'), 'true');
        assert.equal(env.node.querySelector('nav [aria-live]').textContent, '2/2');
        assert.equal(scroller().scrollTop, 160);
        assert.equal(env.window.document.activeElement.dataset.skinId, 'two');
        await React.act(() => navigate(-1));
        assert.equal(location.pathname, '/previous');
    } finally { await env.close(); }
});

test('closing a shared skin link keeps other parameters without adding a duplicate history entry', async () => {
    const env = await setup(async () => json(skin('seed')));
    let navigate, location;
    function Probe() { navigate = useNavigate(); location = useLocation(); return null; }
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/previous', '/skin/?id=seed&keep=yes'] },
            React.createElement(Probe), React.createElement(env.DiscoveryPage, { current: env.current })));
        await click(env, 'close skin');
        assert.equal(location.search, '?keep=yes');
        await React.act(() => navigate('/skin/?id=seed&keep=yes', { replace: true }));
        await click(env, 'next skin');
        await click(env, 'close skin');
        assert.equal(location.search, '?keep=yes');
        await React.act(() => navigate(-1));
        assert.equal(location.pathname, '/previous');
    } finally { await env.close(); }
});

test('Discover ignores out-of-order search results and reuses criteria across views', async () => {
    const calls = []; let state;
    const env = await setup((url, options) => { const work = deferred(); calls.push({ url: new URL(url), options, work }); return work.promise; });
    function Consumer({ view }) { state = env.useDiscoverySearch(view, env.current); return null; }
    try {
        await env.render(React.createElement(Consumer, { view: '3d' })); assert.equal(calls.length, 0);
        await React.act(() => state.setQuery('older')); await React.act(() => state.handleSearch(1));
        await React.act(() => state.setQuery('newer')); await React.act(() => state.handleSearch(1));
        assert.equal(calls[0].options.signal.aborted, true);
        await React.act(() => calls[1].work.resolve(json({ items: [skin('new')], total: 1 })));
        await React.act(() => calls[0].work.resolve(json({ items: [skin('old')], total: 1 })));
        assert.equal(state.items[0].id, 'new'); assert.equal(state.isLoading, false);
        await env.render(React.createElement(Consumer, { view: 'list' }));
        assert.equal(state.query, 'newer'); assert.equal(state.items[0].id, 'new'); assert.equal(calls.length, 2);
    } finally { await env.close(); }
});

test('skin selection cancels detail ancestry and count requests together', async () => {
    const calls = []; let state;
    const env = await setup((url, options) => { const work = deferred(); calls.push({ url: String(url), options, work }); return work.promise; });
    function Consumer({ id }) { state = env.useSkinDetails(skin(id), `${id}.png`); return null; }
    try {
        await env.render(React.createElement(Consumer, { id: 'old' }));
        await React.act(() => calls[0].work.resolve(json({ ...skin('old'), parent: 'parent-old' })));
        assert.equal(calls.length, 4);
        await env.render(React.createElement(Consumer, { id: 'new' }));
        for (const call of calls.slice(0, 4)) assert.equal(call.options.signal.aborted, true);
        await React.act(() => calls[4].work.resolve(json(skin('new'))));
        await React.act(() => { for (const call of calls.slice(1, 4)) call.work.resolve(json({ ...skin('parent-old'), items: ['old'], total: 999 })); });
        assert.equal(state.item.id, 'new'); assert.equal(state.parentItem, null); assert.equal(state.relatedCollectionsCount, null);
    } finally { await env.close(); }
});

test('forum details and comments cannot overwrite a newer URL selection', async () => {
    const calls = []; let state;
    const env = await setup((url, options) => { const work = deferred(); calls.push({ url: String(url), options, work }); return work.promise; });
    function Consumer({ id }) { state = env.useForumData('discussions', '', 'latest', id); return null; }
    try {
        await env.render(React.createElement(Consumer, { id: 'old' }));
        assert.equal(calls.filter(call => call.url.includes('/comments?')).length, 1);
        await env.render(React.createElement(Consumer, { id: 'new' }));
        await React.act(() => { for (const call of calls.filter(call => call.url.includes('/posts/new'))) call.work.resolve(json(call.url.includes('/comments?') ? { comments: [{ id: 'new-comment' }], total: 1 } : post('new'))); });
        await React.act(() => { for (const call of calls.filter(call => call.url.includes('/posts/old'))) call.work.resolve(json(call.url.includes('/comments?') ? { comments: [{ id: 'old-comment' }], total: 1 } : post('old'))); });
        assert.equal(state.selectedPost.id, 'new'); assert.equal(state.comments[0].id, 'new-comment');
        await env.render(React.createElement(Consumer, { id: null })); assert.equal(state.selectedPost, null); assert.equal(state.comments.length, 0);
    } finally { await env.close(); }
});

test('forum loads the editor only when the publish form opens', async () => {
    const env = await setup(async url => String(url).includes('/api/users/me') ? json({ id: 'user' }) : json({ posts: [], total: 0 }));
    try {
        await env.render(React.createElement(MemoryRouter, { initialEntries: ['/figure/discussions'] }, React.createElement(Routes, null,
            React.createElement(Route, { path: '/figure/:category', element: React.createElement(env.FigurePage, { current: env.current }) }))));
        assert.equal(env.loads.includes('CreatePostForm'), false);
        assert.equal(env.loads.includes('PostDetailView'), false);
        await click(env, env.current.figureForum.publishPost);
        assert.equal(env.loads.includes('CreatePostForm'), true); assert.ok(env.node.textContent.includes('editor loaded'));
    } finally { await env.close(); }
});

test('license previews discard late source permissions and never enable saving on failures', async () => {
    const late = deferred();
    const env = await setup(async input => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return json({ id: 'owner', is_pro: true });
        if (url.searchParams.get('parent') === 'old') return late.promise;
        if (url.searchParams.get('parent') === 'failed') return json({ detail: 'Denied' }, 403);
        return json({ code: 'cc-by-nc-4.0', is_pro: true, parent_is_private: false, public_license: 'cc-by-nc-4.0' });
    });
    function Preview({ parent }) {
        const policy = env.useSkinLicensePolicy({ operation: 'save', parentId: parent });
        return React.createElement('button', { disabled: !policy.ready }, policy.code);
    }
    try {
        await env.render(React.createElement(Preview, { parent: 'old' }));
        assert.equal(env.node.querySelector('button').disabled, true);
        await env.render(React.createElement(Preview, { parent: 'new' }));
        assert.equal(env.node.textContent, 'cc-by-nc-4.0');
        await React.act(() => late.resolve(json({ code: 'entropydrop-commercial-1.0', is_pro: true })));
        assert.equal(env.node.textContent, 'cc-by-nc-4.0');
        await env.render(React.createElement(Preview, { parent: 'failed' }));
        assert.equal(env.node.textContent, 'unavailable');
        assert.equal(env.node.querySelector('button').disabled, true);
    } finally { await env.close(); }
});


test('public data starts during session restoration while profile requests wait', async () => {
    const restoration = deferred(), gallery = deferred(); const calls = [];
    const env = await setup((url, options) => {
        calls.push({ url: String(url), options });
        if (String(url).includes('/auth/refresh')) return restoration.promise;
        if (String(url).includes('/api/discovery')) return gallery.promise;
        return Promise.resolve(json({ id: 'restored-user' }));
    }, null);
    try {
        const startup = env.bootstrapAuthSession();
        const publicData = env.apiFetch('/api/discovery', { auth: 'none' });
        const privateData = env.apiJson('/api/users/me', { auth: 'required' });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(calls.map(call => new URL(call.url).pathname), ['/api/auth/refresh', '/api/discovery']);
        restoration.resolve(json({ access_token: 'restored-user' })); await startup;
        gallery.resolve(json([skin('public')]));
        assert.equal((await (await publicData).json())[0].id, 'public');
        assert.equal((await privateData).id, 'restored-user');
        assert.equal(calls.find(call => call.url.includes('/users/me')).options.headers.get('Authorization'), 'Bearer restored-user');
    } finally { await env.close(); }
});

test('a pending refresh cannot replace a newly selected account', async () => {
    const restoration = deferred();
    const env = await setup(() => restoration.promise);
    try {
        const startup = env.bootstrapAuthSession();
        env.window.localStorage.setItem('token', 'new-account');
        env.window.dispatchEvent(new env.window.Event('auth-token-updated'));
        restoration.resolve(json({ access_token: 'previous-account' })); await startup;
        assert.equal(env.window.localStorage.getItem('token'), 'new-account');
    } finally { await env.close(); }
});


test('logout closes Discover search and cancels its pending request', async () => {
    const work = deferred(); let state, signal;
    const env = await setup((url, options) => { signal = options.signal; return work.promise; });
    function Consumer() { state = env.useDiscoverySearch('3d', env.current); return null; }
    try {
        await env.render(React.createElement(Consumer));
        await React.act(() => state.setQuery('search')); await React.act(() => state.handleSearch(1));
        assert.equal(state.isOpen, true);
        await React.act(() => { env.window.localStorage.removeItem('token'); env.window.dispatchEvent(new env.window.Event('logout')); });
        assert.equal(state.isOpen, false); assert.equal(signal.aborted, true);
        work.resolve(json({ items: [skin('old')], total: 1 }));
        await React.act(async () => { await new Promise(resolve => setImmediate(resolve)); });
        assert.equal(state.items.length, 0); assert.equal(env.events.length, 0);
    } finally { await env.close(); }
});

test('review | a temporary failure for B must not display A as the selected skin', async () => {
    let attempts = 0;
    const env = await setup(async url => {
        if (url.endsWith('/api/logs/B')) return attempts++ === 0 ? json({}, 503) : json(skin('B'));
        if (url.endsWith('/api/logs/A')) return json(skin('A'));
        return json({ items: [], total: 0 });
    });
    let state;
    function View({ id }) { state = env.useSkinDetails(skin(id), id + '.png'); return null; }
    try {
        await env.render(React.createElement(View, { id: 'A' }));
        await env.render(React.createElement(View, { id: 'B' }));
        assert.equal(state.isLoadingDetails, false);
        assert.notEqual(state.item?.id, 'A');
        assert.notEqual(state.textureUrl, 'A.png');
        assert.equal(state.failedId, 'B');
        await React.act(async () => state.loadDetails(state.failedId));
        assert.equal(state.failedId, null);
        assert.equal(state.item.id, 'B');
        assert.equal(state.textureUrl, 'B.png');
    } finally { await env.close(); }
});

test('review | marking notifications read keeps a pending Discover search usable', async () => {
    const search = deferred();
    const env = await setup(async url => url.includes('/api/discovery/search') ? search.promise : json({}));
    let state;
    function View() { state = env.useDiscoverySearch('list', env.current); return null; }
    try {
        await env.render(React.createElement(View));
        await React.act(async () => {
            await env.apiFetch('/api/forum/notifications/read-all', { method: 'POST' });
            search.resolve(json({ items: [skin('result')], total: 1 }));
        });
        assert.equal(state.isLoading, false);
        assert.equal(state.items[0]?.id, 'result');
    } finally { await env.close(); }
});

test('review | a late like response for A leaves the detail of B unchanged', async () => {
    const like = deferred();
    const env = await setup(async url => {
        if (url.endsWith('/like')) return like.promise;
        if (url.includes('comments')) return json({ comments: [], total: 0 });
        return json({ ...post(url.split('/').at(-1)), likes: 0, isLiked: false });
    });
    let data, actions;
    function View({ id }) {
        data = env.useForumData('discussions', '', 'latest', id);
        actions = env.useForumActions({ data, current: env.current, currentUser: { id: 'user' },
            activeCategory: 'discussions', navigate: () => {} });
        return null;
    }
    try {
        await env.render(React.createElement(View, { id: 'A' }));
        const pending = actions.handleLikePost('A', { stopPropagation() {} });
        await env.render(React.createElement(View, { id: 'B' }));
        await React.act(async () => { like.resolve(json({ likes: 777, isLiked: true })); await pending; });
        assert.equal(data.selectedPost.id, 'B');
        assert.equal(data.selectedPost.likes, 0);
        assert.equal(data.selectedPost.isLiked, false);
    } finally { await env.close(); }
});

test('closing a loading preview does not cache a later import failure for the next open', async () => {
    const env = await setup();
    const gate = deferred();
    let loads = 0;
    const Preview = env.lazyPreview(async () => {
        if (++loads === 1) {
            await gate.promise;
            throw new Error('Download interrupted');
        }
        return () => React.createElement('div', null, 'model ready');
    });
    function Page() {
        const [open, setOpen] = React.useState(false);
        return React.createElement('div', null,
            React.createElement('button', { onClick: () => setOpen(true) }, 'view model'),
            open && React.createElement(Preview, { current: env.current, closeModal: () => setOpen(false) }));
    }
    try {
        await env.render(React.createElement(Page));
        assert.equal(loads, 0);
        await click(env, 'view model');
        assert.ok(env.node.querySelector('dialog[open]').textContent.includes(env.current.mcmodal.loading));
        await click(env, env.current.modal.cancel);
        await React.act(async () => gate.resolve());
        assert.equal(env.node.querySelector('dialog'), null);
        await click(env, 'view model');
        assert.equal(loads, 2);
        assert.ok(env.node.textContent.includes('model ready'));
    } finally { await env.close(); }
});

test('review | persistent lazy failures reload at most once before interaction and never after it', async () => {
    const entry = await build({
        entryPoints: [path.join(projectRoot, 'src/main.tsx')],
        bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
        define: { 'import.meta.env': '{}' },
        plugins: [{ name: 'bootstrap-stubs', setup(builder) {
            builder.onResolve({ filter: /.*/ }, args => {
                if (args.kind !== 'entry-point') return { path: args.path, external: true };
            });
        } }],
    });
    const storage = new Map();
    const sessionStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key),
    };
    let reloads = 0;
    function boot(firstEvent) {
        const events = new EventTarget();
        const window = {
            addEventListener: events.addEventListener.bind(events), sessionStorage,
            location: { pathname: '/skin/generate', reload: () => reloads++ },
        };
        vm.runInNewContext(entry.outputFiles[0].text, {
            window, sessionStorage, document: { getElementById: () => null },
            require: name => {
                if (name === 'react-dom/client') return { createRoot: () => ({ render() {} }) };
                if (name === 'react/jsx-runtime') return { jsx: () => null };
                if (name === '@iconify/react') return { addCollection() {} };
                if (name.endsWith('authClient')) return { bootstrapAuthSession: async () => {} };
                return {};
            },
        });
        if (firstEvent) events.dispatchEvent(new Event(firstEvent));
        events.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    }
    boot('load');
    boot('input');
    assert.equal(reloads, 0);
    boot();
    boot();
    assert.equal(reloads, 1);
    sessionStorage.getItem = () => { throw new Error('Storage unavailable'); };
    boot();
    assert.equal(reloads, 1);
});

test('public requests work when the browser denies reads and writes to local storage', async () => {
    const env = await setup(async () => json({ items: [skin('public')] }), null);
    try {
        const denied = () => { throw new env.window.DOMException('Denied', 'SecurityError'); };
        for (const name of ['getItem', 'setItem', 'removeItem']) env.window.Storage.prototype[name] = denied;
        await env.bootstrapAuthSession();
        const data = await env.apiJson('/api/discovery/search', { auth: 'none' });
        assert.equal(data.items[0].id, 'public');
    } finally { await env.close(); }
});

test('account changes still abort a lease invalidated by an earlier mutation', async () => {
    const work = deferred();
    let signal;
    const env = await setup((url, options) => {
        if (url.endsWith('/api/users/me')) { signal = options.signal; return work.promise; }
        return Promise.resolve(json({}));
    });
    try {
        const pending = env.apiFetch('/api/users/me');
        await new Promise(resolve => setImmediate(resolve));
        await env.apiFetch('/api/forum/notifications/read-all', { method: 'POST' });
        assert.equal(signal.aborted, false);
        env.window.localStorage.setItem('token', 'new-account');
        env.window.dispatchEvent(new env.window.Event('auth-token-updated'));
        assert.equal(signal.aborted, true);
        work.resolve(json({ id: 'previous' }));
        await assert.rejects(pending, { name: 'AbortError' });
    } finally { await env.close(); }
});

test('polling waits for the previous read, pauses while hidden and cancels timers on unmount', async () => {
    const env = await setup();
    const work = deferred();
    let reads = 0;
    const timers = new Map();
    let seq = 0;
    env.window.setTimeout = task => { timers.set(++seq, task); return seq; };
    env.window.clearTimeout = id => timers.delete(id);
    const visibility = value => {
        Object.defineProperty(env.window.document, 'visibilityState', { value, configurable: true });
        env.window.document.dispatchEvent(new env.window.Event('visibilitychange'));
    };
    function Consumer() {
        env.useVisiblePolling(async () => { reads++; await work.promise; }, 3000, 'stats');
        return null;
    }
    try {
        await env.render(React.createElement(Consumer));
        assert.equal(reads, 1);
        assert.equal(timers.size, 0);
        visibility('hidden');
        visibility('visible');
        assert.equal(reads, 1);
        await React.act(async () => work.resolve());
        assert.equal(timers.size, 1);
        visibility('hidden');
        assert.equal(timers.size, 0);
        await React.act(async () => visibility('visible'));
        assert.equal(reads, 2);
        assert.equal(timers.size, 1);
        await env.render(null);
        assert.equal(timers.size, 0);
    } finally { await env.close(); }
});

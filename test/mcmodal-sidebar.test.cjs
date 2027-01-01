const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { BrowserRouter, Routes, Route } = require('react-router-dom');

const projectRoot = path.resolve(__dirname, '..');

const compiled = build({
    stdin: {
        contents: `
            export { MCModal } from './src/components/MCModal';
            export { useDiscoverySelection } from './src/pages/discovery/useDiscoverySelection';
            export { default as current } from './src/constants/locales/en';
        `,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'],
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    plugins: [{
        name: 'mcmodal-sidebar-leaf-stubs',
        setup(builder) {
            builder.onResolve(
                { filter: /^(?:@iconify\/react|framer-motion)$|(?:^\.\/|\/components\/)(?:MCModalPreview|MCModalDropdown|Skin2DImg|SkinAvatarImage|GoogleSignInButton|LoadingPlaceholder)$/ },
                args => ({ path: `stub:${args.path}`, external: true }),
            );
        },
    }],
}).then(result => result.outputFiles[0].text);

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { resolve, promise };
}

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function makeLog(id, creator = { id: 'u-alice', username: 'Alice' }, extra = {}) {
    return {
        id,
        name: `Skin ${id}`,
        prompt: `Prompt ${id}`,
        mode: 'aigc_image_to_skin',
        source: `https://cdn.example.test/${id}-src.png`,
        result: `https://cdn.example.test/${id}.png`,
        is_public: true,
        status: 'success',
        creator,
        timestamp: '2026-12-22T00:00:00Z',
        likes_count: 3,
        is_liked: false,
        model_version: 'SKING_DDJ_v131',
        is_pro: false,
        ...extra,
    };
}

async function setupEnv(fetchHandler, token = 'test-token') {
    const dom = new JSDOM('<div id="root"></div>', {
        url: 'https://app.example.test/skin/',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    window.innerWidth = 1280;
    if (token) window.localStorage.setItem('token', token);
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };
    window.createImageBitmap = async () => ({ width: 64, height: 64, close() {} });
    window.HTMLCanvasElement.prototype.getContext = () => ({
        drawImage() {}, putImageData() {}, fillRect() {},
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    });

    const requests = [];
    window.fetch = (input, init = {}) => {
        const url = new URL(String(input), 'https://api.example.test');
        requests.push({ url, init });
        return fetchHandler(url, init);
    };

    const Passthrough = React.forwardRef(({ children, initial, animate, exit, transition, ...rest }, ref) =>
        React.createElement('div', { ...rest, ref }, children),
    );
    const stubRequire = name => {
        if (!name.startsWith('stub:')) return require(name);
        const key = name.slice(5);
        if (key === '@iconify/react') {
            return { Icon: ({ icon }) => React.createElement('span', { 'data-icon': icon }) };
        }
        if (key === 'framer-motion') {
            return {
                motion: { div: Passthrough },
                AnimatePresence: ({ children }) => React.createElement(React.Fragment, null, children),
            };
        }
        if (key.endsWith('MCModalPreview')) {
            return {
                MCModalPreview: ({ textureUrl }) =>
                    React.createElement('div', { 'data-testid': 'preview', 'data-texture': textureUrl }),
            };
        }
        if (key.endsWith('MCModalDropdown')) return { MCModalDropdown: () => null };
        if (key.endsWith('Skin2DImg')) {
            return { Skin2DImg: ({ src }) => React.createElement('img', { src }) };
        }
        if (key.endsWith('SkinAvatarImage')) {
            return { SkinAvatarImage: ({ alt }) => React.createElement('span', { 'data-avatar': alt }) };
        }
        if (key.endsWith('GoogleSignInButton')) return { GoogleSignInButton: () => null };
        if (key.endsWith('LoadingPlaceholder')) {
            return { LoadingSpinner: () => React.createElement('div', { 'data-testid': 'spinner' }) };
        }
        throw new Error(`Unexpected stub: ${name}`);
    };

    const module = { exports: {} };
    vm.runInNewContext(await compiled, {
        module,
        exports: module.exports,
        require: stubRequire,
        window,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        fetch: (...args) => window.fetch(...args),
        URL,
        URLSearchParams,
        Request,
        Response,
        Headers,
        FormData,
        Blob,
        Image: class MockImage { set src(_v) {} },
        createImageBitmap: window.createImageBitmap,
        ResizeObserver: class { observe() {} disconnect() {} },
        AbortController,
        DOMException,
        Event: window.Event,
        CustomEvent: window.CustomEvent,
        setTimeout,
        clearTimeout,
        console,
    });

    const previous = {
        window: global.window,
        document: global.document,
        act: global.IS_REACT_ACT_ENVIRONMENT,
    };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const root = createRoot(window.document.getElementById('root'));
    const flush = () => React.act(async () => { await new Promise(r => setImmediate(r)); });

    return {
        ...module.exports,
        window,
        document: window.document,
        requests,
        flush,
        render: element => React.act(async () => { root.render(React.createElement(BrowserRouter, { window }, element)); }),
        async close() {
            await React.act(async () => { root.unmount(); });
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

test('MCModal keeps preview licenses viewer-specific and collapses details when the skin changes', async () => {
    const license = { code: 'entropydrop-commercial-1.0', public_license: 'cc-by-nc-4.0' };
    const skins = [
        makeLog('other', undefined, { license }),
        makeLog('own', { id: 'viewer-1', username: 'Viewer' }, { license }),
        makeLog('legacy', undefined, { license: { code: 'unknown', public_license: null } }),
        makeLog('private', undefined, { license, is_public: false }),
    ];
    const env = await setupEnv(async url => {
        if (url.pathname === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        return json(skins.find(skin => url.pathname === '/api/logs/' + skin.id) ?? { items: [], total: 0 });
    });
    const open = async item => {
        await env.render(React.createElement(env.MCModal, {
            embedded: true, item, current: env.current, textureUrl: item.result, closeModal() {},
        }));
        await env.flush();
    };
    const copy = env.current.mcmodal;
    const toggle = () => [...env.document.querySelectorAll('button')].find(b => b.textContent === copy.licenseViewDetails);
    const terms = () => env.document.querySelector('a[href="https://creativecommons.org/licenses/by-nc/4.0/"]');
    try {
        await open(skins[0]);
        assert.ok(env.document.body.textContent.includes(copy.publicNonCommercialDescription));
        assert.ok(!env.document.body.textContent.includes(copy.creatorCommercialDescription));
        await React.act(async () => toggle().click());
        assert.ok(env.document.body.textContent.includes(copy.otherUserNoCommercial));
        assert.equal(terms().target, '_blank');
        await open(skins[1]);
        assert.equal(toggle().getAttribute('aria-expanded'), 'false');
        assert.equal(terms(), null);
        assert.ok(env.document.body.textContent.includes(copy.creatorCommercialDescription));
        await open(skins[2]);
        assert.ok(env.document.body.textContent.includes(copy.licenseUnknownDescription));
        await React.act(async () => toggle().click());
        assert.equal(terms(), null);
        await open(skins[3]);
        assert.equal(toggle(), undefined);
    } finally { await env.close(); }
});

test('MCModal compares the saved parent and immediate children in place, retries failures and clears the dialog on logout', async () => {
    const target = makeLog('child', undefined, { parent: 'source' });
    let first = true;
    const env = await setupEnv(async url => {
        const p = url.pathname;
        if (p === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        if (p === '/api/logs/child') return json(target);
        if (p === '/api/logs/source') return json(makeLog('source'));
        if (p === '/api/logs/child/derived') return json({ items: [
            { id: 'new', name: 'New design', log_id: 'new', data: { id: 'new', result: 'https://cdn.example.test/new.png' } },
            { id: 'none', name: 'Missing texture', log_id: 'none', data: { id: 'none', result: '' } },
        ] });
        if (p === '/source.png' && first) {
            first = false;
            return new Response('', { status: 503 });
        }
        return json({ items: [], total: 0 });
    });
    const selections = [];
    try {
        await env.render(React.createElement(env.MCModal, {
            embedded: true, item: target, current: env.current, textureUrl: 'https://cdn.example.test/temporary.png',
            closeModal() {}, onItemSelect: id => selections.push(id),
        }));
        await env.flush();
        const { document, current } = env;
        const click = async el => {
            assert.ok(el);
            await React.act(async () => el.click());
            await env.flush();
        };
        const dialog = () => document.querySelector('dialog.skin-diff-dialog[open]');
        const buttons = () => [...document.querySelectorAll('button[aria-haspopup="dialog"]')];
        const images = () => env.requests.map(r => r.url.pathname).filter(p => p.endsWith('.png')).sort();
        assert.deepEqual(images(), [], 'opening details does not download either comparison texture');
        await click(buttons().find(b => b.textContent === current.skinDiff.button));
        assert.equal(dialog().querySelector('[role="alert"]').textContent, current.skinDiff.loadFailed);
        assert.deepEqual(images(), ['/child.png', '/source.png']);
        await click([...dialog().querySelectorAll('button')].find(b => b.textContent === current.figurePrint.retry));
        assert.equal(dialog().querySelectorAll('canvas').length, 3);
        assert.match(dialog().textContent, /Skin source.*Skin child/);
        await React.act(async () => dialog().close());
        await click([...document.querySelectorAll('button')].find(b => b.textContent.includes(current.mcmodal.allDerived)));
        const compact = buttons().filter(b => b.textContent === current.skinDiff.compare);
        assert.equal(compact.length, 2, 'one parent, one child, no action for missing images');
        await click(compact.find(b => b.getAttribute('aria-label').includes('New design')));
        assert.match(dialog().textContent, /Skin child.*New design/);
        assert.deepEqual(images(), ['/child.png', '/new.png', '/source.png', '/source.png']);
        assert.deepEqual(selections, []);
        await React.act(async () => {
            env.window.localStorage.removeItem('token');
            env.window.dispatchEvent(new env.window.Event('logout'));
        });
        await env.flush();
        assert.equal(dialog(), null);
        assert.equal(buttons().length, 0);
    } finally { await env.close(); }
});

test('MCModal hides parent comparison when source details are forbidden, missing or inconsistent', async () => {
    for (const code of [403, 404, 200]) {
        const child = makeLog('child', undefined, { parent: 'source' });
        const env = await setupEnv(async url => {
            if (url.pathname === '/api/logs/child') return json(child);
            if (url.pathname === '/api/logs/source') return json(makeLog('wrong'), code);
            return json({ items: [], total: 0 });
        });
        try {
            await env.render(React.createElement(env.MCModal, {
                embedded: true, item: child, current: env.current, textureUrl: child.result, closeModal() {},
            }));
            await env.flush();
            assert.ok(env.requests.some(r => r.url.pathname === '/api/logs/source'));
            assert.equal(env.document.querySelector('button[aria-haspopup="dialog"]'), null);
            assert.equal(env.document.body.textContent.includes(env.current.mcmodal.originalSkinDeleted), code === 404);
        } finally { await env.close(); }
    }
});

test('MCModal links the whole author card to CollectionPage and Back restores the discovery skin', async () => {
    const skin = makeLog('skin-a1', { id: 'alice #1', username: 'Alice' });
    const env = await setupEnv(async url => {
        if (url.pathname === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        if (url.pathname === '/api/logs/skin-a1') return json(skin);
        return json({ items: [], total: 0 });
    });

    function DiscoveryHarness() {
        const { selected, select } = env.useDiscoverySelection();
        return selected && React.createElement(env.MCModal, {
            item: selected, textureUrl: selected.result, current: env.current,
            closeModal: () => select(null),
        });
    }

    try {
        const { window, document } = env;
        window.history.replaceState(null, '', '/skin/?view=list&id=skin-a1');
        await env.render(React.createElement(Routes, null,
            React.createElement(Route, { path: '/skin/', element: React.createElement(DiscoveryHarness) }),
            React.createElement(Route, { path: '/skin/collection/:userId', element: 'Collection page' }),
        ));
        await env.flush();
        const card = document.querySelector('[data-avatar]').closest('a');
        assert.equal(card.getAttribute('href'), '/skin/collection/alice%20%231');
        assert.match(card.textContent, /Author.*Alice/);
        assert.ok(card.querySelector('[data-icon="pixelarticons:arrow-right"]'));
        await React.act(async () => card.querySelector('[data-avatar]').click());
        await env.flush();
        assert.equal(window.location.pathname, '/skin/collection/alice%20%231');
        assert.equal(document.body.textContent, 'Collection page');
        assert.ok(!env.requests.some(({ url }) => url.pathname.startsWith('/api/users/') && url.pathname.endsWith('/collections')));

        await React.act(async () => {
            const back = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
            window.history.back();
            await back;
        });
        await env.flush();
        assert.equal(window.location.search, '?view=list&id=skin-a1');
        assert.equal(document.querySelector('[data-testid="preview"]').dataset.texture, skin.result);
        assert.ok(document.querySelector('a[href="/skin/collection/alice%20%231"]'));
    } finally { await env.close(); }
});

test('Found In still opens in the sidebar and switching skins never links to the previous author', async () => {
    const bob = deferred();
    const env = await setupEnv(async url => {
        if (url.pathname === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        if (url.pathname === '/api/logs/skin-a1') return json(makeLog('skin-a1'));
        if (url.pathname === '/api/logs/skin-bob') return bob.promise;
        if (url.pathname === '/api/logs/skin-a1/public_collections') {
            return json({
                items: [{ id: 'col-fav', name: 'Favorites', user_id: 'curator', item_count: 2, is_public: true }],
                total_pages: 1, total: 1,
            });
        }
        if (url.pathname === '/api/collections/items' && url.searchParams.get('collection_id') === 'col-fav'
            && url.searchParams.get('user_id') === 'curator') {
            return json({
                items: [{ id: 'ci-3', name: 'Bob Masterpiece', log_id: 'skin-bob', data: { id: 'skin-bob', result: '/bob.png' } }],
                total_pages: 1,
            });
        }
        return json({ items: [], total: 0, total_pages: 1 });
    });

    function DiscoveryHarness() {
        const [id, setId] = React.useState('skin-a1');
        return React.createElement(env.MCModal, {
            embedded: true, item: { id, result: '', is_public: true, prompt: '' },
            textureUrl: '', current: env.current, closeModal() {}, onItemSelect: setId,
        });
    }

    const clickText = async text => {
        const match = [...env.document.querySelectorAll('div, span, button')].findLast(el => el.textContent.trim() === text);
        assert.ok(match, `Expected clickable element containing "${text}"`);
        await React.act(async () => match.click());
        await env.flush();
    };
    const authorLink = () => env.document.querySelector('a[href^="/skin/collection/"]');

    try {
        await env.render(React.createElement(DiscoveryHarness));
        await env.flush();
        assert.equal(authorLink().getAttribute('href'), '/skin/collection/u-alice');
        await clickText('Found In');
        await clickText('Favorites');
        await clickText('Bob Masterpiece');
        assert.equal(authorLink(), null, 'no stale author while details load');
        await React.act(async () => {
            bob.resolve(json(makeLog('skin-bob', { id: 'u-bob', username: 'Bob' })));
        });
        await env.flush();
        assert.equal(authorLink().getAttribute('href'), '/skin/collection/u-bob');
        assert.match(authorLink().textContent, /Bob/);
        assert.ok(!env.document.body.textContent.includes('Favorites'));
        assert.equal(env.window.location.pathname, '/skin/');
    } finally { await env.close(); }
});

test('MCModal shows a static author card without a creator ID', async () => {
    const orphan = makeLog('orphan');
    delete orphan.creator;
    const missingId = makeLog('no-id', { id: null, username: 'Former author' });
    const env = await setupEnv(async url => {
        if (url.pathname === '/api/logs/orphan') return json(orphan);
        if (url.pathname === '/api/logs/no-id') return json(missingId);
        return json({ items: [], total: 0, total_pages: 1 });
    });
    try {
        for (const skin of [orphan, missingId]) {
            await env.render(React.createElement(env.MCModal, {
                embedded: true, item: skin, textureUrl: skin.result, current: env.current, closeModal() {},
            }));
            await env.flush();
            const avatar = env.document.querySelector('[data-avatar]');
            assert.ok(avatar.parentElement.textContent.includes(skin.creator?.username || 'Unknown'));
            assert.equal(avatar.closest('a, button'), null);
            assert.equal(avatar.parentElement.querySelector('[data-icon="pixelarticons:arrow-right"]'), null);
        }
    } finally { await env.close(); }
});

for (const [viewer, enabled, editable] of [['u-alice', true, true], ['u-alice', undefined, false], ['viewer', true, false]]) {
    test(`AI edits require the account flag and ownership (viewer ${viewer}, enabled ${enabled})`, async () => {
        const item = makeLog('existing', undefined, {
            mode: 'aigc_image_edit_to_skin', is_public: false, edited_image_url: 'https://cdn.example.test/edited.jpg',
        });
        const env = await setupEnv(async url => {
            if (url.pathname === '/api/users/me') return json({ id: viewer, image_edit_to_skin_enabled: enabled });
            if (url.pathname === '/api/logs/existing') return json(item);
            return json({ items: [], total: 0 });
        });
        try {
            const calls = [];
            await env.render(React.createElement(env.MCModal, {
                embedded: true, item, current: env.current, textureUrl: item.result, closeModal() {},
                onAiEdit: (...args) => calls.push(args),
            }));
            await env.flush();
            const buttons = [...env.document.querySelectorAll('button[title="AI Edit"]')];
            assert.equal(buttons.length, editable ? 2 : 0);
            for (const button of buttons) await React.act(() => button.click());
            assert.deepEqual(calls, editable ? [[item.source, item.id, false], [item.edited_image_url, item.id, false]] : []);
        } finally { await env.close(); }
    });
}

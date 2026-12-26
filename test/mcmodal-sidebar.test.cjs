const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const projectRoot = path.resolve(__dirname, '..');

const compiled = build({
    stdin: {
        contents: `
            export { MCModal } from './src/components/MCModal';
            export { MCModalSidebar } from './src/components/MCModalSidebar';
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
    external: ['react', 'react/jsx-runtime', 'react-dom'],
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
        render: element => React.act(async () => { root.render(element); }),
        async close() {
            await React.act(async () => { root.unmount(); });
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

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

test('MCModalSidebar: clicking a skin in the Author sidebar while parent passes a brief stub without creator does not crash or flash Unknown, and isolates virtual collections across authors', async () => {
    const skinA2Detail = deferred();
    const skinBobDetail = deferred();

    const env = await setupEnv(async url => {
        if (url.pathname === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        if (url.pathname === '/api/logs/skin-a1') return json(makeLog('skin-a1', { id: 'u-alice', username: 'Alice' }));
        if (url.pathname === '/api/logs/skin-a2') return skinA2Detail.promise;
        if (url.pathname === '/api/logs/skin-bob') return skinBobDetail.promise;
        if (url.pathname.endsWith('/collections') && url.pathname.startsWith('/api/logs/')) return json([]);
        if (url.pathname.endsWith('/derived')) return json({ items: [] });
        if (url.pathname.endsWith('/public_collections')) return json({ items: [], total: 0, total_pages: 1 });

        if (url.pathname === '/api/users/u-alice/collections') {
            return json({
                original_items: [{ id: 'creations_public', name: 'My Creations (Public)', user_id: 'u-alice', item_count: 2, is_public: true }],
                items: [{ id: 'col-fav', name: 'Alice Favorites', user_id: 'u-alice', item_count: 1, is_public: true }],
                total_pages: 1,
            });
        }
        if (url.pathname === '/api/users/u-bob/collections') {
            return json({
                original_items: [{ id: 'creations_public', name: 'My Creations (Public)', user_id: 'u-bob', item_count: 1, is_public: true }],
                items: [],
                total_pages: 1,
            });
        }
        if (url.pathname === '/api/collections/items') {
            const colId = url.searchParams.get('collection_id');
            const uid = url.searchParams.get('user_id');
            if (colId === 'creations_public' && uid === 'u-alice') {
                return json({
                    items: [
                        { id: 'ci-1', name: 'Alice Skin 1', type: 'aigc_image_to_skin', log_id: 'skin-a1', data: { id: 'skin-a1', result: 'https://cdn.example.test/skin-a1.png' } },
                        { id: 'ci-2', name: 'Alice Skin 2', type: 'aigc_image_to_skin', log_id: 'skin-a2', data: { id: 'skin-a2', result: 'https://cdn.example.test/skin-a2.png' } },
                    ],
                    total_pages: 1,
                });
            }
            if (colId === 'col-fav' && uid === 'u-alice') {
                return json({
                    items: [
                        { id: 'ci-3', name: 'Bob Masterpiece', type: 'aigc_image_to_skin', log_id: 'skin-bob', data: { id: 'skin-bob', result: 'https://cdn.example.test/skin-bob.png' } },
                    ],
                    total_pages: 1,
                });
            }
            if (colId === 'creations_public' && uid === 'u-bob') {
                return json({
                    items: [
                        { id: 'ci-4', name: 'Bob Creation Only', type: 'aigc_image_to_skin', log_id: 'skin-bob', data: { id: 'skin-bob', result: 'https://cdn.example.test/skin-bob.png' } },
                    ],
                    total_pages: 1,
                });
            }
        }
        return json({});
    });

    function DiscoveryHarness() {
        // Mirrors DiscoveryPage.tsx: initial brief selection and onItemSelect stub with no `creator` field.
        const [selected, setSelected] = React.useState({
            id: 'skin-a1',
            result: '',
            is_public: true,
            prompt: '',
        });
        return React.createElement(env.MCModal, {
            embedded: true,
            item: selected,
            textureUrl: selected.result,
            current: env.current,
            closeModal() {},
            onItemSelect: id => setSelected({ id, result: '', is_public: true, prompt: '' }),
        });
    }

    const clickText = async text => {
        const match = Array.from(env.document.querySelectorAll('div, span, button'))
            .findLast(el => el.textContent.trim() === text);
        assert.ok(match, `Expected clickable element containing "${text}"`);
        await React.act(async () => {
            match.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });
        await env.flush();
    };

    try {
        await env.render(React.createElement(DiscoveryHarness));
        await env.flush();

        // Open Author sidebar by clicking Author card ("Alice").
        await clickText('Alice');
        assert.ok(env.document.body.textContent.includes('My Creations (Public)'));
        assert.ok(env.document.body.textContent.includes('Alice Favorites'));

        // Expand Alice's "My Creations (Public)" and click "Alice Skin 2".
        await clickText('My Creations (Public)');
        assert.ok(env.document.body.textContent.includes('Alice Skin 2'));

        const aliceCollectionCallsBefore = env.requests.filter(r => r.url.pathname === '/api/users/u-alice/collections').length;
        assert.equal(aliceCollectionCallsBefore, 1);

        // Clicking "Alice Skin 2" triggers onItemSelect -> sets selected without `creator` while /api/logs/skin-a2 is pending!
        await clickText('Alice Skin 2');

        // Sidebar must NOT crash, must NOT flash "Unknown", and must keep Alice's expanded folder visible.
        assert.ok(env.document.body.textContent.includes('Alice'), 'Sidebar keeps displaying Alice while skin-a2 details load');
        assert.equal(env.document.body.textContent.includes('Unknown'), false, 'Sidebar does not flash Unknown during same-author transition');
        assert.ok(env.document.body.textContent.includes('Alice Skin 2'), 'Expanded folder remains open');

        // Resolve skin-a2 (also authored by Alice): zero redundant refetch of Alice's collections.
        await React.act(async () => {
            skinA2Detail.resolve(json(makeLog('skin-a2', { id: 'u-alice', username: 'Alice' })));
        });
        await env.flush();
        assert.equal(
            env.requests.filter(r => r.url.pathname === '/api/users/u-alice/collections').length,
            1,
            'Same-author navigation does not refetch author collections',
        );

        // Now expand "Alice Favorites" and click "Bob Masterpiece" (authored by Bob).
        await clickText('Alice Favorites');
        assert.ok(env.document.body.textContent.includes('Bob Masterpiece'));
        await clickText('Bob Masterpiece');

        await React.act(async () => {
            skinBobDetail.resolve(json(makeLog('skin-bob', { id: 'u-bob', username: 'Bob' })));
        });
        await env.flush();

        // Sidebar header updates to Bob and resets virtual creations_public items cache so Alice's items never leak into Bob's folder.
        assert.ok(env.document.body.textContent.includes('Bob'));
        assert.equal(env.document.body.textContent.includes('Alice Skin 1'), false);
        await clickText('My Creations (Public)');
        assert.ok(env.document.body.textContent.includes('Bob Creation Only'));
        assert.equal(env.document.body.textContent.includes('Alice Skin 1'), false);
    } finally {
        await env.close();
    }
});

test('MCModalSidebar: handles missing or null creator safely without crashing', async () => {
    const env = await setupEnv(async url => {
        if (url.pathname === '/api/users/me') return json({ id: 'viewer-1', username: 'Viewer' });
        if (url.pathname === '/api/logs/orphan') {
            const orphan = makeLog('orphan', undefined);
            delete orphan.creator;
            return json(orphan);
        }
        return json({ items: [], total: 0, total_pages: 1 });
    });

    try {
        // 1. Direct MCModalSidebar render when item.creator is undefined
        await env.render(React.createElement(env.MCModalSidebar, {
            sidebarType: 'author',
            item: { id: 'brief-only', result: '', prompt: '', is_public: true },
            collections: [],
            expandedCols: [],
            itemsByCol: {},
            isLoadingNav: false,
            toggleCollection() {},
            handleItemSelect() {},
            setShowSidebar() {},
            colPage: 1,
            colTotalPages: 1,
            onLoadMore() {},
            itemsPageByCol: {},
            itemsTotalPagesByCol: {},
            onLoadMoreItems() {},
            current: env.current,
        }));
        assert.ok(env.document.body.textContent.includes('Unknown'));

        // 2. Full MCModal when API payload omits creator completely and user clicks Author card
        await env.render(React.createElement(env.MCModal, {
            embedded: true,
            item: { id: 'orphan', result: '', prompt: '', is_public: true },
            textureUrl: '',
            current: env.current,
            closeModal() {},
        }));
        await env.flush();

        const authorLabel = Array.from(env.document.querySelectorAll('div'))
            .find(el => el.textContent.trim() === 'Author');
        assert.ok(authorLabel, 'Author card renders with fallback Unknown');
        await React.act(async () => {
            authorLabel.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });
        await env.flush();
        assert.ok(env.document.body.textContent.includes('Unknown'));
    } finally {
        await env.close();
    }
});

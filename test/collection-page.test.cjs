const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter, Routes, Route, useNavigate } = require('react-router-dom');

const projectRoot = path.resolve(__dirname, '..');
const compiled = build({
    stdin: {
        contents: `export { CollectionPage } from './src/pages/CollectionPage';
            export { default as current } from './src/constants/locales/en';
            export { default as chinese } from './src/constants/locales/zh-hans';`,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'collection-visuals'],
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    // Keep the page, router, authentication and API code real. Only replace
    // visuals that do not participate in collection loading.
    plugins: [{ name: 'collection-visuals', setup(build) {
        build.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|\/components\/(?:SEO|Skin2DImg|MCModal|LoadingPlaceholder)$|\/GenerationSignIn$/ },
            () => ({ path: 'collection-visuals', external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

function json(data) {
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
}

function originals(userId = 42, own = true) {
    return (own ? ['liked', 'creations_public', 'creations_private'] : ['creations_public'])
        .map(id => ({ id, name: id, user_id: userId, is_public: id === 'creations_public',
            item_count: 1, original_creation: true, previews: [] }));
}

function collections(url, userId = 42) {
    const isPublic = url.searchParams.get('is_public') === 'true';
    const page = Number(url.searchParams.get('page'));
    return json({
        items: [{ id: `${userId}-${isPublic}-${page}`, name: `custom-${userId}-${isPublic}-${page}`,
            user_id: userId, is_public: isPublic, item_count: 0, original_creation: false }],
        page, total_pages: 2,
        original_items: page === 1 ? originals(userId, userId === 42) : [],
    });
}

async function mount(fetch, { userId = 42, width = 1920, collectionId, loggedIn = true, locale = 'en',
    imageSize = [64, 64], imageDecodeFails = false, clipboard, share } = {}) {
    const initialPath = `/skin/collection/${userId}${collectionId ? `/${collectionId}` : ''}`;
    const dom = new JSDOM('<div id="root"></div>', {
        url: `https://app.example.test${initialPath}`,
    });
    const { window } = dom;
    window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    const errors = [], revokedImageUrls = [];
    window.addEventListener('global-error', event => errors.push(event.detail.message));
    window.innerWidth = width;
    if (loggedIn) window.localStorage.setItem('token', 'existing-token');
    if (clipboard) {
        Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true, writable: true });
    }
    if (share) {
        Object.defineProperty(window.navigator, 'share', { value: share, configurable: true, writable: true });
    }
    const module = { exports: {} };
    const visuals = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        AnimatePresence: ({ children }) => children,
        motion: { div: ({ children, initial, animate, exit, transition, ...props }) => React.createElement('div', props, children) },
        SEO: ({ title }) => React.createElement('span', { 'data-page-title': title }), Skin2DImg: () => null,
        MCModal: ({ item }) => React.createElement('div', { 'data-modal-skin-public': String(item.is_public) }),
        LoadingPlaceholder: () => null,
        GenerationSignIn: () => React.createElement('button', { type: 'button', 'data-generation-sign-in': 'true' }, 'Sign in with Google'),
    };
    const context = vm.createContext({
        window, localStorage: window.localStorage, document: window.document,
        fetch, Headers, Response, Request,
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        URL: class extends URL {
            static createObjectURL() { return 'blob:mock-skin'; }
            static revokeObjectURL(url) { revokedImageUrls.push(url); }
        },
        Image: class {
            width = imageSize[0]; height = imageSize[1];
            set src(value) { if (imageDecodeFails) this.onerror?.(); else this.onload?.(); }
        },
        URLSearchParams, FormData, Blob, AbortController, DOMException, atob, console,
        Event: window.Event, CustomEvent: window.CustomEvent,
        navigator: window.navigator,
        require: name => name === 'collection-visuals' ? visuals : require(name),
        module, exports: module.exports,
    });
    vm.runInContext(await compiled, context);
    const { CollectionPage } = module.exports;
    const current = locale === 'zh-hans' ? module.exports.chinese : module.exports.current;
    const previous = { window: global.window, document: global.document,
        act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const node = window.document.getElementById('root');
    // React detects browser input events on first import.
    const { createRoot } = require('react-dom/client');
    const root = createRoot(node);
    let navigate;
    function Navigation() {
        navigate = useNavigate();
        return null;
    }
    await React.act(() => root.render(React.createElement(MemoryRouter,
        { initialEntries: [initialPath] },
        React.createElement(Navigation),
        React.createElement(Routes, null,
            React.createElement(Route, { path: '/skin/collection/:userId/:collectionId?',
                element: React.createElement(CollectionPage, { current }) })))));
    return {
        node, window, current, errors, revokedImageUrls,
        navigate: destination => React.act(() => navigate(destination)),
        async close() {
            await React.act(() => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

function assertOwnDefaults(env) {
    for (const name of [env.current.collection.myLikes, env.current.collection.creationsPublic,
        env.current.collection.creationsPrivate]) {
        assert.ok(env.node.textContent.includes(name), `Missing ${name}`);
    }
}

for (const width of [1920, 700]) {
    test(`refresh at ${width}px waits for identity before loading own collections`, async () => {
        const status = deferred();
        const latePublic = deferred();
        const requests = [];
        const env = await mount(input => {
            const url = new URL(input);
            requests.push(url);
            if (url.pathname === '/api/users/me') return status.promise;
            if (url.pathname === '/api/users/42/collections') return latePublic.promise;
            return Promise.resolve(collections(url));
        }, { width });
        try {
            assert.deepEqual(requests.map(url => url.pathname), ['/api/users/me']);
            await React.act(() => status.resolve(json({ id: 42, is_pro: true })));
            assertOwnDefaults(env);
            await React.act(() => latePublic.resolve(collections(
                new URL('https://api.example.test/api/users/42/collections?page=1&is_public=true'), 99)));
            assertOwnDefaults(env);
            assert.equal(requests.filter(url => url.pathname === '/api/users/42/collections').length, 0);
        } finally {
            await env.close();
        }
    });
}

test('a late response from another user cannot replace own defaults after navigation', async () => {
    const latePublic = deferred();
    let otherSignal;
    const env = await mount((input, options) => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
        if (url.pathname === '/api/users/99/collections') {
            otherSignal = options.signal;
            // Simulate a response already in flight, even after cancellation.
            return latePublic.promise;
        }
        return Promise.resolve(collections(url));
    }, { userId: 99 });
    try {
        await env.navigate('/skin/collection/42');
        assertOwnDefaults(env);
        await React.act(() => latePublic.resolve(collections(
            new URL('https://api.example.test/api/users/99/collections?page=1&is_public=true'), 99)));
        assertOwnDefaults(env);
        assert.equal(otherSignal?.aborted, true);
        assert.equal(env.node.textContent.includes('custom-99'), false);
    } finally {
        await env.close();
    }
});

test('an empty original_items on a later custom page preserves default collections', async () => {
    let holdFirstPage = false;
    const laterFirstPage = deferred();
    const env = await mount(input => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
        if (holdFirstPage && url.searchParams.get('page') === '1') return laterFirstPage.promise;
        return Promise.resolve(collections(url));
    });
    try {
        assertOwnDefaults(env);
        holdFirstPage = true;
        const privateLabel = [...env.node.querySelectorAll('span')]
            .find(span => span.textContent === env.current.collection.labelPrivate);
        const next = privateLabel.parentElement.querySelector('[data-icon="pixelarticons:chevron-right"]')
            .closest('button');
        await React.act(() => next.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
        assert.ok(env.node.textContent.includes('custom-42-false-2'));
        assertOwnDefaults(env);
    } finally {
        await env.close();
    }
});

async function click(env, text, scope = env.node) {
    const button = [...scope.querySelectorAll('button')].find(node => node.textContent === text);
    assert.ok(button, `Missing button: ${text}`);
    await React.act(async () => { button.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
}

async function openUpload(env, isPublic, custom = false, file) {
    await click(env, env.current.collection.upload);
    const picker = env.node.querySelector('[role="dialog"]');
    if (!isPublic) await click(env, env.current.collection.private, picker);
    assert.equal(picker.textContent.includes(env.current.collection.creationsPublic), isPublic);
    assert.equal(picker.textContent.includes(env.current.collection.creationsPrivate), !isPublic);
    const defaultTarget = picker.querySelector('button[aria-pressed="true"]');
    assert.ok(defaultTarget);
    assert.equal(defaultTarget.disabled, true);
    await React.act(() => defaultTarget.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
    assert.equal(defaultTarget.getAttribute('aria-pressed'), 'true');
    assert.equal(picker.querySelector('button[aria-pressed="true"]:not(:disabled)'), null);
    if (custom) {
        const targetName = `custom-42-${isPublic}-1`;
        const target = [...picker.querySelectorAll('button[aria-pressed]')]
            .find(button => button.textContent.includes(targetName));
        assert.ok(target, `Missing upload destination: ${targetName}`);
        await React.act(() => target.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
        assert.equal(defaultTarget.getAttribute('aria-pressed'), 'true');
        assert.equal(target.getAttribute('aria-pressed'), 'true');
    }
    return chooseUploadImage(env, file);
}

async function chooseUploadImage(env, file = new File(['skin'], 'skin.png', { type: 'image/png' })) {
    const picker = env.node.querySelector('[role="dialog"]');
    const choose = [...picker.querySelectorAll('button')].find(button => button.textContent === env.current.collection.chooseImage);
    assert.equal(choose.disabled, false);
    assert.equal(picker.querySelector('#private-upload-picker-notice'), null);
    await click(env, env.current.collection.chooseImage, picker);
    const input = env.node.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await React.act(async () => { input.dispatchEvent(new env.window.Event('change', { bubbles: true })); });
    return env.window.document.querySelector('dialog');
}

async function mountUploader(isPro, { previewResponse, collectionResponse, uploadTargets, lostLink, ...mountOptions } = {}) {
    const writes = [];
    const previews = [];
    const metadataRequests = [];
    const env = await mount((input, options) => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: isPro }));
        if (url.pathname === '/api/licenses/preview') {
            previews.push(url);
            return previewResponse ? previewResponse.promise : Promise.resolve(json({
                code: 'source-license', is_pro: isPro, parent_is_private: false,
                public_license: url.searchParams.get('is_public') === 'true' ? 'cc-by-nc-4.0' : null,
            }));
        }
        if (url.pathname === '/api/logs/uploaded/collections') return Promise.resolve(json(lostLink === 'committed' ? ['42-true-1'] : []));
        if (options.method === 'POST') {
            writes.push({ path: url.pathname, body: options.body });
            if (lostLink && writes.length === 2) return Promise.resolve(new Response('{}', { status: 503 }));
            return Promise.resolve(json({ id: 'uploaded', log_id: 'uploaded', name: 'skin', data: { result: 'skin.png' } }));
        }
        if (url.pathname === '/api/collections/items') {
            return Promise.resolve(json({ items: [], page: 1, total_pages: 1, total: 0 }));
        }
        if (url.pathname === '/api/collections' && !url.searchParams.has('is_public')) {
            metadataRequests.push({ url, signal: options.signal });
            return collectionResponse ? collectionResponse.promise : Promise.resolve(collections(url));
        }
        if (url.pathname === '/api/collections' && url.searchParams.get('page_size') === '6' && uploadTargets) {
            return Promise.resolve(json({ items: uploadTargets, page: 1, total_pages: 1 }));
        }
        return Promise.resolve(collections(url));
    }, mountOptions);
    return { env, writes, previews, metadataRequests };
}

for (const locale of ['en', 'zh-hans']) {
    test(`${locale} upload picker explains skin requirements before choosing a file`, async () => {
        const { env } = await mountUploader(true, { locale });
        try {
            await click(env, env.current.collection.upload);
            const picker = env.node.querySelector('[role="dialog"]');
            assert.ok(picker.textContent.includes(env.current.collection.uploadSkinHint));
            assert.equal(env.node.querySelector('input[type="file"]').accept, 'image/png,.png');
        } finally { await env.close(); }
    });

    for (const { name, fileType, imageSize, imageDecodeFails, large, expected } of [
        { name: 'large ordinary JPEG', fileType: 'image/jpeg', large: true, expected: 'invalidSkinFile' },
        { name: 'large PNG photo', fileType: 'image/png', imageSize: [1024, 768], large: true, expected: 'invalidSkinFile' },
        { name: 'small PNG photo', fileType: 'image/png', imageSize: [256, 256], expected: 'invalidSkinFile' },
        { name: 'unreadable PNG', fileType: 'image/png', imageDecodeFails: true, expected: 'invalidSkinFile' },
        { name: 'oversized skin file', fileType: 'image/png', large: true, expected: 'fileTooLarge' },
    ]) {
        test(`${locale} ${name} gets the relevant error before consent or upload`, async () => {
            const { env, writes, previews } = await mountUploader(true, { locale, imageSize, imageDecodeFails });
            try {
                const file = new File([large ? new Uint8Array(512 * 1024 + 1) : 'image'],
                    fileType === 'image/png' ? 'image.png' : 'photo.jpg', { type: fileType });
                const dialog = await openUpload(env, true, false, file);
                assert.equal(dialog, null);
                assert.deepEqual(env.errors, [env.current.collection[expected]]);
                assert.equal(writes.length, 0);
                assert.equal(previews.length, 0);
                if (fileType === 'image/png') assert.deepEqual(env.revokedImageUrls, ['blob:mock-skin']);
            } finally { await env.close(); }
        });
    }
}

test('upload inside a collection also explains and rejects ordinary images', async () => {
    const { env, writes } = await mountUploader(true, { collectionId: 'creations_public', imageSize: [800, 600] });
    try {
        assert.ok(env.node.textContent.includes(env.current.collection.uploadSkinHint));
        const input = env.node.querySelector('#upload-item-input');
        assert.equal(input.accept, 'image/png,.png');
        Object.defineProperty(input, 'files', { value: [new File(['photo'], 'photo.png', { type: 'image/png' })] });
        await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
        assert.deepEqual(env.errors, [env.current.collection.invalidSkinFile]);
        assert.equal(writes.length, 0);
    } finally { await env.close(); }
});

test('legacy 64x32 PNG skins still convert and upload as 64x64', async () => {
    const { env, writes } = await mountUploader(true, { imageSize: [64, 32] });
    const encodedSizes = [];
    env.window.HTMLCanvasElement.prototype.getContext = () => ({
        drawImage() {}, getImageData() { return {}; }, putImageData() {},
    });
    env.window.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
        encodedSizes.push([this.width, this.height, type]);
        callback(new Blob(['converted skin'], { type }));
    };
    try {
        await openUpload(env, false);
        assert.deepEqual(env.errors, []);
        assert.deepEqual(encodedSizes, [[64, 64, 'image/png']]);
        assert.equal(writes.length, 1);
        assert.equal(await writes[0].body.get('file').text(), 'converted skin');
        assert.equal(env.revokedImageUrls.length, 2);
    } finally { await env.close(); }
});

for (const isPro of [false, true]) {
    for (const custom of [false, true]) {
        test(`public ${isPro ? 'Pro' : 'Free'} ${custom ? 'custom folder' : 'creations'} upload confirms editor rights and CC sharing`, async () => {
            const { env, writes, previews } = await mountUploader(isPro);
            try {
                const dialog = await openUpload(env, true, custom);
                assert.ok(dialog.textContent.includes(env.current.edit.importRightsMessage));
                assert.ok(dialog.textContent.includes(env.current.collection.uploadLicenseMessage));
                assert.equal(dialog.textContent.includes(env.current.skinLicense.yourRights), false);
                assert.equal(dialog.querySelector('select'), null);
                assert.equal(dialog.querySelector('[role="radiogroup"]'), null);
                assert.equal(previews.length, 1);
                assert.equal(previews[0].searchParams.has('source_rights'), false);
                assert.equal(writes.length, 0);
                await click(env, env.current.modal.confirm, dialog);
                assert.equal(writes.length, custom ? 2 : 1);
                assert.equal(writes[0].path, '/api/collections/creations_public/upload');
                assert.equal(writes[0].body.has('source_rights'), false);
                assert.equal(writes[0].body.has('requested_license'), false);
                assert.equal(writes[0].body.get('public_license_consent'), 'true');
                assert.equal(writes[0].body.get('license_consent'), 'true');
                if (custom) assert.equal(writes[1].path, '/api/collections/items');
            } finally { await env.close(); }
        });
    }
}

for (const custom of [false, true]) {
    test(`private ${custom ? 'custom folder' : 'creations'} upload submits directly without a rights prompt`, async () => {
        const { env, writes, previews } = await mountUploader(true);
        try {
            const dialog = await openUpload(env, false, custom);
            assert.equal(dialog, null);
            assert.equal(previews.length, 0);
            assert.equal(writes[0].path, '/api/collections/creations_private/upload');
            assert.equal(writes[0].body.has('source_rights'), false);
            assert.equal(writes[0].body.get('license_consent'), 'true');
            assert.equal(writes[0].body.get('public_license_consent'), 'false');
            assert.equal(writes[0].body.has('requested_license'), false);
            assert.equal(writes.length, custom ? 2 : 1);
            if (custom) {
                assert.equal(writes[1].path, '/api/collections/items');
                assert.equal(JSON.parse(writes[1].body).collection_id, '42-false-1');
            }
        } finally { await env.close(); }
    });
}

for (const isPublic of [false, true]) {
    test(`${isPublic ? 'public' : 'private'} upload works with no custom folders`, async () => {
        const { env, writes } = await mountUploader(true, { uploadTargets: [] });
        try {
            const dialog = await openUpload(env, isPublic);
            if (isPublic) await click(env, env.current.modal.confirm, dialog);
            assert.equal(writes.length, 1);
            assert.equal(writes[0].path, `/api/collections/creations_${isPublic ? 'public' : 'private'}/upload`);
            assert.equal(writes[0].body.get('public_license_consent'), String(isPublic));
        } finally { await env.close(); }
    });

    test(`deselecting a ${isPublic ? 'public' : 'private'} folder uploads only to creations`, async () => {
        const { env, writes } = await mountUploader(true);
        try {
            await click(env, env.current.collection.upload);
            const picker = env.node.querySelector('[role="dialog"]');
            if (!isPublic) await click(env, env.current.collection.private, picker);
            const target = picker.querySelector('button[aria-pressed]:not(:disabled)');
            await React.act(() => target.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
            assert.equal(target.getAttribute('aria-pressed'), 'true');
            await React.act(() => target.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
            assert.equal(target.getAttribute('aria-pressed'), 'false');
            assert.equal(picker.querySelector('button[aria-pressed]:disabled').getAttribute('aria-pressed'), 'true');
            const dialog = await chooseUploadImage(env);
            if (isPublic) await click(env, env.current.modal.confirm, dialog);
            assert.equal(writes.length, 1);
            assert.equal(writes[0].path, `/api/collections/creations_${isPublic ? 'public' : 'private'}/upload`);
        } finally { await env.close(); }
    });

    test(`canceling public upload preserves the next ${isPublic ? 'public confirmation' : 'direct private upload'}`, async () => {
        const { env, writes } = await mountUploader(true);
        try {
            let dialog = await openUpload(env, true);
            await click(env, env.current.modal.cancel, dialog);
            assert.equal(writes.length, 0);
            dialog = await openUpload(env, isPublic);
            if (isPublic) {
                assert.ok(dialog.textContent.includes(env.current.collection.uploadLicenseMessage));
                assert.equal(writes.length, 0);
                await click(env, env.current.modal.confirm, dialog);
            } else {
                assert.equal(dialog, null);
            }
            assert.equal(writes.length, 1);
            assert.equal(writes[0].path, `/api/collections/creations_${isPublic ? 'public' : 'private'}/upload`);
            assert.equal(writes[0].body.get('public_license_consent'), String(isPublic));
        } finally { await env.close(); }
    });
}

test('public uploads show pending and failed permission checks and block confirmation', async () => {
    const previewResponse = deferred();
    const { env, writes } = await mountUploader(true, { previewResponse });
    try {
        const dialog = await openUpload(env, true);
        const confirm = [...dialog.querySelectorAll('button')].find(button => button.textContent === env.current.modal.confirm);
        assert.equal(confirm.disabled, true);
        assert.equal(dialog.querySelector('[role="status"]').textContent, env.current.skinLicense.loading);
        await click(env, env.current.modal.confirm, dialog);
        assert.equal(writes.length, 0);
        await React.act(() => previewResponse.resolve(new Response('{}', { status: 503 })));
        assert.equal(confirm.disabled, true);
        assert.equal(dialog.querySelector('[role="alert"]').textContent, env.current.skinLicense.unavailableDescription);
        await click(env, env.current.modal.confirm, dialog);
        assert.equal(writes.length, 0);
    } finally { await env.close(); }
});

for (const custom of [false, true]) {
    test(`upload inside private ${custom ? 'custom folder' : 'creations'} skips rights notices and confirmation`, async () => {
        const { env, writes, previews } = await mountUploader(true);
        try {
            const collectionId = custom ? '42-false-1' : 'creations_private';
            await env.navigate(`/skin/collection/42/${collectionId}`);
            const upload = [...env.node.querySelectorAll('button')].find(button => button.textContent === env.current.collection.upload);
            assert.ok(upload);
            assert.equal(upload.getAttribute('aria-describedby'), 'collection-skin-upload-hint');
            assert.equal(env.node.querySelector('#collection-skin-upload-hint').textContent.trim(), env.current.collection.uploadSkinHint);
            assert.equal(env.node.querySelector('#private-collection-upload-notice'), null);
            const input = env.node.querySelector('#upload-item-input');
            Object.defineProperty(input, 'files', { value: [new File(['skin'], 'skin.png', { type: 'image/png' })], configurable: true });
            await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
            assert.equal(env.node.querySelector('[role="dialog"]'), null);
            assert.equal(env.window.document.querySelector('dialog'), null);
            assert.equal(previews.length, 0);
            assert.equal(writes.length, custom ? 2 : 1);
            assert.equal(writes[0].path, '/api/collections/creations_private/upload');
            assert.equal(writes[0].body.get('license_consent'), 'true');
            assert.equal(writes[0].body.get('public_license_consent'), 'false');
            if (custom) assert.equal(JSON.parse(writes[1].body).collection_id, collectionId);
        } finally { await env.close(); }
    });
}

for (const collectionId of ['creations_private', '42-false-1', '42-false-2']) {
    test(`directly opening ${collectionId} restores the upload button and private destination`, async () => {
        const { env, writes, metadataRequests } = await mountUploader(true, { collectionId });
        try {
            const upload = [...env.node.querySelectorAll('button')].find(button => button.textContent === env.current.collection.upload);
            assert.ok(upload);
            assert.equal(upload.disabled, false);
            const input = env.node.querySelector('#upload-item-input');
            Object.defineProperty(input, 'files', { value: [new File(['skin'], 'skin.png', { type: 'image/png' })], configurable: true });
            await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
            assert.equal(env.node.querySelector('[role="dialog"]'), null);
            assert.equal(env.window.document.querySelector('dialog'), null);
            assert.equal(writes[0].path, '/api/collections/creations_private/upload');
            assert.equal(writes[0].body.get('public_license_consent'), 'false');
            const custom = collectionId !== 'creations_private';
            assert.equal(writes.length, custom ? 2 : 1);
            if (custom) assert.equal(JSON.parse(writes[1].body).collection_id, collectionId);
            assert.equal(metadataRequests.length, collectionId === '42-false-2' ? 2 : custom ? 1 : 0);
        } finally { await env.close(); }
    });
}

test('pending collection metadata cannot enable uploads or overwrite a new destination', async () => {
    const collectionResponse = deferred();
    const { env, writes, metadataRequests } = await mountUploader(true, { collectionId: '42-false-1', collectionResponse });
    try {
        assert.equal(env.node.querySelector('#upload-item-input'), null);
        await env.navigate('/skin/collection/42/creations_private');
        assert.equal(metadataRequests[0].signal.aborted, true);
        await React.act(() => collectionResponse.resolve(collections(new URL('https://api.example.test/api/collections?page=1'))));
        const input = env.node.querySelector('#upload-item-input');
        assert.ok(input);
        Object.defineProperty(input, 'files', { value: [new File(['skin'], 'skin.png', { type: 'image/png' })], configurable: true });
        await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
        assert.equal(writes.length, 1);
        assert.equal(writes[0].path, '/api/collections/creations_private/upload');
    } finally { await env.close(); }
});

test('failed metadata resolution keeps custom collection uploads unavailable', async () => {
    const collectionResponse = deferred();
    const { env, writes } = await mountUploader(true, { collectionId: '42-false-1', collectionResponse });
    try {
        await React.act(() => collectionResponse.resolve(new Response('{}', { status: 404 })));
        assert.equal(env.node.querySelector('#upload-item-input'), null);
        assert.equal(writes.length, 0);
    } finally { await env.close(); }
});

test('another user’s public creations never expose an upload button', async () => {
    const { env, writes } = await mountUploader(true, { collectionId: 'creations_public' });
    try {
        assert.ok(env.node.querySelector('#upload-item-input'));
        await env.navigate('/skin/collection/99/creations_public');
        assert.equal(env.node.querySelector('#upload-item-input'), null);
        assert.equal(writes.length, 0);
    } finally { await env.close(); }
});

async function mountMover({ isPublic = false, skinIsPublic = isPublic, skinVisibilities = [skinIsPublic], targetPage } = {}) {
    const source = { id: 7, name: 'Source collection', user_id: 42, is_public: isPublic, original_creation: false, item_count: 1 };
    const target = { ...source, id: 'later-target', name: 'Later collection' };
    const writes = [];
    const requests = [];
    let moved = false;
    let metadataLoaded = false;
    const env = await mount((input, options) => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
        if (url.pathname === '/api/collections/items/item-1/move') {
            writes.push({ path: url.pathname, body: JSON.parse(options.body) });
            moved = true;
            return Promise.resolve(json({ message: 'Item moved successfully' }));
        }
        if (url.pathname === '/api/collections/items') {
            return Promise.resolve(json({ items: moved ? [] : skinVisibilities.map((visibility, index) => ({
                id: `item-${index + 1}`, collection_id: '7', name: `Skin ${index + 1}`, type: 'human_upload', log_id: `skin-${index + 1}`,
                data: { result: 'skin.png', is_public: visibility },
            })), page: 1, total_pages: 1, total: moved ? 0 : skinVisibilities.length }));
        }
        if (url.pathname === '/api/collections' && !metadataLoaded) {
            metadataLoaded = true;
            return Promise.resolve(json({ items: [source], page: 1, total_pages: 1 }));
        }
        if (url.pathname === '/api/collections') {
            requests.push({ url, signal: options.signal });
            const page = Number(url.searchParams.get('page'));
            if (targetPage) return targetPage({ page, source, target, requests });
            return Promise.resolve(json({ items: page === 1 ? [source,
                { ...source, id: 'opposite', name: 'Other visibility', is_public: !isPublic },
                { ...source, id: 'creations', name: 'Virtual creations', original_creation: true },
            ] : [target], page, total_pages: 2 }));
        }
        throw new Error(`Unexpected request: ${url}`);
    }, { collectionId: '7' });
    return { env, writes, requests };
}

async function openMove(env) {
    const button = [...env.node.querySelectorAll('button')].find(button => button.title === env.current.collection.moveToCollection);
    assert.ok(button, 'Move action is available inside the collection');
    await React.act(() => button.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
    return env.node.querySelector('[role="dialog"]');
}

for (const { isPublic, skinIsPublic } of [
    { isPublic: false, skinIsPublic: false },
    { isPublic: false, skinIsPublic: true },
    { isPublic: true, skinIsPublic: true },
]) {
    test(`a ${skinIsPublic ? 'public' : 'private'} skin in a ${isPublic ? 'public' : 'private'} folder gets its own move permissions`, async () => {
        const { env, writes, requests } = await mountMover({ isPublic, skinIsPublic });
        try {
            assert.equal(requests.length, 0);
            const badge = env.node.querySelector('span.absolute.bottom-2.right-2');
            assert.equal(badge?.textContent, skinIsPublic ? env.current.collection.public : env.current.collection.private);
            const dialog = await openMove(env);
            assert.equal(dialog.textContent.includes(env.current.collection.noCollectionAvailable), false);
            assert.equal(dialog.textContent.includes('Source collection'), false);
            assert.equal(dialog.textContent.includes('Other visibility'), skinIsPublic);
            assert.equal(dialog.textContent.includes('Virtual creations'), false);
            assert.deepEqual(requests.map(request => request.url.searchParams.get('page')), ['1', '2']);
            assert.ok(requests.every(request => request.url.searchParams.get('is_public') === (skinIsPublic ? null : 'false')));
            assert.ok(requests.every(request => request.url.searchParams.get('show_original_creation') === 'false'));
            await click(env, 'Later collection', dialog);
            assert.deepEqual(writes, [{ path: '/api/collections/items/item-1/move', body: { target_collection_id: 'later-target' } }]);
            assert.equal(env.node.querySelector('[role="dialog"]'), null);
            assert.equal(env.window.document.querySelector('dialog'), null);
        } finally { await env.close(); }
    });
}

for (const isPublic of [false, true]) {
    test(`public skins can move from ${isPublic ? 'public to private' : 'private to public'} folders`, async () => {
        const { env, writes } = await mountMover({ isPublic, skinIsPublic: true });
        try {
            const dialog = await openMove(env);
            await click(env, 'Other visibility', dialog);
            assert.deepEqual(writes, [{ path: '/api/collections/items/item-1/move', body: { target_collection_id: 'opposite' } }]);
        } finally { await env.close(); }
    });
}

test('mixed skins in a private folder show individual badges and pass skin visibility to details', async () => {
    const { env } = await mountMover({ isPublic: false, skinVisibilities: [true, false] });
    try {
        const badges = [...env.node.querySelectorAll('span.absolute.bottom-2.right-2')];
        assert.deepEqual(badges.map(badge => badge.textContent), [env.current.collection.public, env.current.collection.private]);
        const preview = badges[0].parentElement.querySelector('div');
        await React.act(() => preview.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
        assert.equal(env.node.querySelector('[data-modal-skin-public]').getAttribute('data-modal-skin-public'), 'true');
    } finally { await env.close(); }
});

test('a missing skin visibility never inherits public move permissions from its folder', async () => {
    const { env, requests } = await mountMover({ isPublic: true, skinVisibilities: [null] });
    try {
        assert.equal([...env.node.querySelectorAll('button')].some(button => button.title === env.current.collection.moveToCollection), false);
        assert.equal(env.node.querySelector('span.absolute.bottom-2.right-2'), null);
        assert.equal(requests.length, 0);
    } finally { await env.close(); }
});

test('move destinations show loading until every page has completed', async () => {
    const pending = deferred();
    const { env } = await mountMover({ targetPage: ({ page, source }) => page === 1
        ? Promise.resolve(json({ items: [source], total_pages: 2 })) : pending.promise });
    try {
        const dialog = await openMove(env);
        assert.equal(dialog.querySelector('[role="status"]').textContent, env.current.mcmodal.loading);
        assert.equal(dialog.textContent.includes(env.current.collection.noCollectionAvailable), false);
        await React.act(() => pending.resolve(json({ items: [], total_pages: 2 })));
        assert.equal(dialog.querySelector('[role="status"]'), null);
        assert.ok(dialog.textContent.includes(env.current.collection.noCollectionAvailable));
    } finally { await env.close(); }
});

test('a failed move destination page shows retry instead of an empty list', async () => {
    let fail = true;
    const { env, requests } = await mountMover({ targetPage: ({ page, source, target }) => Promise.resolve(
        page === 2 && fail ? new Response('{}', { status: 503 })
            : json({ items: page === 1 ? [source] : [target], total_pages: 2 }),
    ) });
    try {
        const dialog = await openMove(env);
        assert.equal(dialog.querySelector('[role="alert"]').textContent, env.current.collection.moveCollectionsLoadFailed);
        assert.equal(dialog.textContent.includes(env.current.collection.noCollectionAvailable), false);
        fail = false;
        await click(env, env.current.collection.retry, dialog);
        assert.equal(dialog.querySelector('[role="alert"]'), null);
        assert.ok(dialog.textContent.includes('Later collection'));
        assert.deepEqual(requests.map(request => request.url.searchParams.get('page')), ['1', '2', '1', '2']);
    } finally { await env.close(); }
});

test('canceling and reopening move ignores late results from the previous load', async () => {
    const late = deferred();
    let attempts = 0;
    const { env, requests } = await mountMover({ targetPage: ({ target }) => {
        attempts += 1;
        return attempts === 1 ? late.promise : Promise.resolve(json({ items: [target], total_pages: 1 }));
    } });
    try {
        let dialog = await openMove(env);
        await click(env, env.current.modal.cancel, dialog);
        assert.equal(requests[0].signal.aborted, true);
        dialog = await openMove(env);
        assert.ok(dialog.textContent.includes('Later collection'));
        await React.act(() => late.resolve(json({ items: [{ id: 'stale', name: 'Stale collection', is_public: false }], total_pages: 1 })));
        assert.equal(dialog.textContent.includes('Stale collection'), false);
        assert.ok(dialog.textContent.includes('Later collection'));
    } finally { await env.close(); }
});

test('Free accounts cannot choose a file for private upload', async () => {
    const { env, writes } = await mountUploader(false);
    try {
        await click(env, env.current.collection.upload);
        const picker = env.node.querySelector('[role="dialog"]');
        await click(env, env.current.collection.private, picker);
        const choose = [...picker.querySelectorAll('button')].find(button => button.textContent === env.current.collection.chooseImage);
        assert.equal(choose.disabled, true);
        const target = picker.querySelector('button[aria-pressed]:not(:disabled)');
        await React.act(() => target.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })));
        assert.equal(choose.disabled, true);
        assert.equal(writes.length, 0);
    } finally { await env.close(); }
});

function visitorFetch(input) {
    const url = new URL(input);
    if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
    if (url.pathname === '/api/users/99/profile') return Promise.resolve(json({
        id: '99', username: 'Alex', picture: 'https://cdn.example.test/alex.png', skin_url: null,
    }));
    if (url.pathname === '/api/collections/items') return Promise.resolve(json({
        items: [{ id: 'item-99', collection_id: 'creations_public', name: 'Alex skin', type: 'human_upload',
            data: { result: 'skin.png', is_public: true } }], page: 1, total_pages: 1, total: 1,
    }));
    if (url.pathname === '/api/users/99/collections') return Promise.resolve(collections(url, 99));
    if (url.pathname === '/api/collections') return Promise.resolve(collections(url));
    throw new Error(`Unexpected visitor request: ${url}`);
}

function assertNoManagement(env) {
    const buttons = [...env.node.querySelectorAll('button')];
    assert.equal(buttons.some(button => [env.current.collection.upload, env.current.collection.btnNew]
        .includes(button.textContent)), false);
    assert.equal(buttons.some(button => [env.current.collection.btnRename, env.current.collection.btnDelete,
        env.current.collection.moveToCollection].includes(button.title)), false);
    assert.equal(env.node.querySelector('input[type="file"]'), null);
}

for (const locale of ['en', 'zh-hans']) {
    for (const collectionId of [undefined, 'creations_public', '99-true-1']) {
        test(`${locale} visitor ${collectionId || 'list'} shows the owner and hides management actions`, async () => {
            const env = await mount(visitorFetch, { userId: 99, collectionId, locale });
            try {
                const title = env.current.collection.ownerTitle.replace('{name}', 'Alex');
                assert.ok(env.node.querySelector('[data-page-title]').getAttribute('data-page-title').includes(title));
                if (!collectionId) assert.equal(env.node.querySelector('h2').textContent, title);
                assert.ok(env.node.textContent.includes('Alex'));
                assert.ok(env.node.textContent.includes(`${env.current.collection.userId}: 99`));
                assert.equal(env.node.querySelector('img[alt="Alex"]').getAttribute('src'), 'https://cdn.example.test/alex.png');
                assert.equal(env.node.textContent.includes(env.current.collection.title), false);
                assert.equal(env.node.textContent.includes(env.current.collection.subtitle), false);
                assert.equal(env.node.textContent.includes(env.current.collection.creationsPublic), false);
                assert.equal(env.node.textContent.includes(env.current.collection.creationsPrivate), false);
                assertNoManagement(env);
            } finally { await env.close(); }
        });
    }
}

test('own management remains available and navigating to another owner clears private content', async () => {
    const pending = deferred();
    const env = await mount(input => {
        if (new URL(input).pathname === '/api/users/99/collections') return pending.promise;
        return visitorFetch(input);
    });
    try {
        assertOwnDefaults(env);
        assert.equal(env.node.querySelector('h2').textContent, env.current.collection.title);
        assert.ok([...env.node.querySelectorAll('button')].some(button => button.textContent === env.current.collection.btnNew));
        assert.ok([...env.node.querySelectorAll('button')].some(button => button.textContent === env.current.collection.upload));
        assert.ok(env.node.querySelector(`button[title="${env.current.collection.btnRename}"]`));
        await env.navigate('/skin/collection/99');
        assertNoManagement(env);
        assert.equal(env.node.textContent.includes('custom-42'), false);
        assert.equal(env.node.textContent.includes(env.current.collection.creationsPrivate), false);
        assert.equal(env.node.textContent.includes(env.current.collection.myLikes), false);
        await React.act(() => pending.resolve(collections(new URL('https://api.example.test/api/users/99/collections?page=1&is_public=true'), 99)));
        assert.ok(env.node.textContent.includes('custom-99'));
        await env.navigate('/skin/collection/42');
        assertOwnDefaults(env);
        assert.equal(env.node.querySelector('h2').textContent, env.current.collection.title);
        assert.equal(env.node.textContent.includes('Alex'), false);
    } finally { await env.close(); }
});

test('switching owners cancels pending profiles and ignores late responses', async () => {
    const pending = deferred();
    let oldSignal;
    const env = await mount((input, options) => {
        const url = new URL(input);
        if (url.pathname === '/api/users/99/profile') {
            oldSignal = options.signal;
            return pending.promise;
        }
        if (url.pathname === '/api/users/100/profile') return Promise.resolve(json({ id: '100', username: 'Steve' }));
        if (url.pathname === '/api/users/100/collections') return Promise.resolve(collections(url, 100));
        return visitorFetch(input);
    }, { userId: 99 });
    try {
        assertNoManagement(env);
        await env.navigate('/skin/collection/100');
        assert.equal(oldSignal.aborted, true);
        assert.equal(env.node.querySelector('h2').textContent, "Steve's Collections");
        await React.act(() => pending.resolve(json({ id: '99', username: 'Late Alex' })));
        assert.equal(env.node.querySelector('h2').textContent, "Steve's Collections");
        assert.equal(env.node.textContent.includes('Late Alex'), false);
    } finally { await env.close(); }
});

for (const profileResponse of [
    () => new Response('{}', { status: 503 }),
    () => json({ id: '99', username: null, picture: null, skin_url: null }),
]) {
    test('missing owner details fall back to the user ID while public collections remain usable', async () => {
        const env = await mount(input => new URL(input).pathname === '/api/users/99/profile'
            ? Promise.resolve(profileResponse()) : visitorFetch(input), { userId: 99 });
        try {
            assert.equal(env.node.querySelector('h2').textContent, "99's Collections");
            assert.ok(env.node.querySelector('img[src="/images/default-avatar.png"]'));
            assert.ok(env.node.textContent.includes('custom-99'));
            assertNoManagement(env);
        } finally { await env.close(); }
    });
}

test('guests still see the login requirement and do not request another user’s data', async () => {
    const requests = [];
    const env = await mount(input => {
        requests.push(input);
        return visitorFetch(input);
    }, { userId: 99, loggedIn: false });
    try {
        assert.ok(env.node.textContent.includes(env.current.collection.loginPrompt));
        assert.ok(env.node.querySelector('[data-generation-sign-in="true"]'), 'inline Google sign-in button must be shown');
        const discoverLink = env.node.querySelector('a[href="/skin/"]');
        assert.ok(discoverLink, 'direct link back to /skin/ discovery page must be shown');
        assert.ok(discoverLink.textContent.includes(env.current.generate.discoverPublicSkins));
        assert.ok(env.node.querySelector('footer'), 'complete Footer must be rendered in guest state');
        assert.equal(requests.length, 0);
        assertNoManagement(env);
    } finally { await env.close(); }
});

for (const locale of ['en', 'zh-hans']) {
    test(`${locale}: collection homepage exposes a share button that copies the user collection URL`, async () => {
        let copiedText = null;
        const clipboard = {
            writeText: async (text) => { copiedText = text; },
        };
        const env = await mount(input => {
            const url = new URL(input);
            if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
            return Promise.resolve(collections(url));
        }, { userId: 42, locale, clipboard });
        try {
            const shareBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.collection.share));
            assert.ok(shareBtn, 'Share button must be present on collection homepage');
            await React.act(async () => {
                shareBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            });
            assert.equal(copiedText, 'https://app.example.test/skin/collection/42');
            assert.ok(env.node.textContent.includes(env.current.collection.linkCopied));
        } finally { await env.close(); }
    });

    test(`${locale}: navigator.share is invoked when supported on collection homepage`, async () => {
        let sharedPayload = null;
        const share = async (payload) => { sharedPayload = payload; };
        const env = await mount(input => {
            const url = new URL(input);
            if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
            return Promise.resolve(collections(url));
        }, { userId: 42, locale, share });
        try {
            const shareBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.collection.share));
            assert.ok(shareBtn);
            await React.act(async () => {
                shareBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            });
            assert.equal(sharedPayload?.url, 'https://app.example.test/skin/collection/42');
        } finally { await env.close(); }
    });

    test(`${locale}: visitor collection homepage exposes a share button for the target user`, async () => {
        let copiedText = null;
        const clipboard = {
            writeText: async (text) => { copiedText = text; },
        };
        const env = await mount(visitorFetch, { userId: 99, locale, clipboard });
        try {
            const shareBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.collection.share));
            assert.ok(shareBtn, 'Share button must be present on visitor collection homepage');
            await React.act(async () => {
                shareBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            });
            assert.equal(copiedText, 'https://app.example.test/skin/collection/99');
            assert.ok(env.node.textContent.includes(env.current.collection.linkCopied));
        } finally { await env.close(); }
    });

    test(`${locale}: public collection (creations_public) exposes share buttons that copy collection URL`, async () => {
        let copiedText = null;
        const clipboard = {
            writeText: async (text) => { copiedText = text; },
        };
        const env = await mount(visitorFetch, { userId: 99, collectionId: 'creations_public', locale, clipboard });
        try {
            const shareBtns = [...env.node.querySelectorAll('button')].filter(b => b.textContent.includes(env.current.collection.share));
            assert.ok(shareBtns.length >= 1, 'At least one share button must be present inside public collection');
            await React.act(async () => {
                shareBtns[0].dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            });
            assert.equal(copiedText, 'https://app.example.test/skin/collection/99/creations_public');
            assert.ok(env.node.textContent.includes(env.current.collection.linkCopied));
        } finally { await env.close(); }
    });

    test(`${locale}: custom public collection exposes share buttons`, async () => {
        let copiedText = null;
        const clipboard = {
            writeText: async (text) => { copiedText = text; },
        };
        const env = await mount(input => {
            const url = new URL(input);
            if (url.pathname === '/api/users/99/collections') {
                return Promise.resolve(json({
                    items: [{ id: '99-true-1', name: 'custom-99-true-1', user_id: '99', is_public: true, item_count: 0, original_creation: false }],
                    page: 1, total_pages: 1,
                }));
            }
            return visitorFetch(input);
        }, { userId: 99, collectionId: '99-true-1', locale, clipboard });
        try {
            await React.act(async () => {
                await new Promise(r => setTimeout(r, 20));
            });
            const shareBtns = [...env.node.querySelectorAll('button')].filter(b => b.textContent.includes(env.current.collection.share));
            assert.ok(shareBtns.length >= 1, 'Share button must be present inside custom public collection');
            await React.act(async () => {
                shareBtns[0].dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            });
            assert.equal(copiedText, 'https://app.example.test/skin/collection/99/99-true-1');
            assert.ok(env.node.textContent.includes(env.current.collection.linkCopied));
        } finally { await env.close(); }
    });

    test(`${locale}: private collection (creations_private) does not expose share buttons`, async () => {
        const env = await mount(input => {
            const url = new URL(input);
            if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
            if (url.pathname === '/api/collections/items') return Promise.resolve(json({ items: [], page: 1, total_pages: 1, total: 0 }));
            return Promise.resolve(collections(url));
        }, { userId: 42, collectionId: 'creations_private', locale });
        try {
            const shareBtns = [...env.node.querySelectorAll('button')].filter(b => b.textContent.includes(env.current.collection.share));
            assert.equal(shareBtns.length, 0, 'No share button should be present inside private creations');
        } finally { await env.close(); }
    });

    test(`${locale}: private collection (liked) does not expose share buttons`, async () => {
        const env = await mount(input => {
            const url = new URL(input);
            if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
            if (url.pathname === '/api/collections/items') return Promise.resolve(json({ items: [], page: 1, total_pages: 1, total: 0 }));
            return Promise.resolve(collections(url));
        }, { userId: 42, collectionId: 'liked', locale });
        try {
            const shareBtns = [...env.node.querySelectorAll('button')].filter(b => b.textContent.includes(env.current.collection.share));
            assert.equal(shareBtns.length, 0, 'No share button should be present inside liked collection');
        } finally { await env.close(); }
    });
}

test('Confirm Upload License dialog mounts in document.body top-layer and supports "don\'t show again"', async () => {
    const { env, writes } = await mountUploader(true);
    try {
        // First upload opens a native <dialog> portaled directly to document.body (outside #root / PageContainer).
        const dialog1 = await openUpload(env, true);
        assert.ok(dialog1, 'upload license confirm dialog opens');
        assert.equal(dialog1.tagName, 'DIALOG');
        assert.equal(dialog1.parentElement, env.window.document.body, 'confirm dialog must portal to document.body so viewport mask is never clipped');
        assert.equal(env.node.contains(dialog1), false, 'confirm dialog must not be nested inside CollectionPage container');
        assert.match(dialog1.className, /\bz-\[1000000\]/);
        const checkbox1 = dialog1.querySelector('input[type="checkbox"]');
        assert.ok(checkbox1, 'upload license confirm dialog offers "don\'t show again" checkbox');
        assert.equal(checkbox1.checked, false);

        // Checking "don't show again" then cancelling does not upload or persist dismissal.
        await React.act(async () => { checkbox1.click(); });
        assert.equal(checkbox1.checked, true);
        await click(env, env.current.modal.cancel, dialog1);
        assert.equal(env.window.document.querySelector('dialog'), null);
        assert.equal(writes.length, 0);
        assert.equal(env.window.localStorage.getItem('collection_upload_license_dismissed'), null);

        // Confirming without checking uploads once and prompts again next time.
        const dialog2 = await openUpload(env, true);
        assert.equal(dialog2.querySelector('input[type="checkbox"]').checked, false);
        await click(env, env.current.modal.confirm, dialog2);
        assert.equal(writes.length, 1);
        assert.equal(env.window.localStorage.getItem('collection_upload_license_dismissed'), null);

        // Checking "don't show again" and confirming persists dismissal and skips prompt on subsequent uploads.
        const dialog3 = await openUpload(env, true);
        assert.ok(dialog3);
        await React.act(async () => { dialog3.querySelector('input[type="checkbox"]').click(); });
        await click(env, env.current.modal.confirm, dialog3);
        assert.equal(writes.length, 2);
        assert.equal(env.window.localStorage.getItem('collection_upload_license_dismissed'), '1');

        const dialog4 = await openUpload(env, true);
        assert.equal(dialog4, null, 'subsequent public uploads skip the dismissed license prompt');
        assert.equal(writes.length, 3);
    } finally { await env.close(); }
});

test('delete skin confirm dialogs portal to document.body, support "don\'t show again", and isolate permanent delete from shortcut removal', async () => {
    const deletes = [];
    let currentItems = [
        { id: 'skin-1', collection_id: 'creations_public', name: 'Skin 1', type: 'human_upload', data: { result: 'a.png', is_public: true } },
        { id: 'skin-2', collection_id: 'creations_public', name: 'Skin 2', type: 'human_upload', data: { result: 'b.png', is_public: true } },
        { id: 'skin-3', collection_id: 'creations_public', name: 'Skin 3', type: 'human_upload', data: { result: 'c.png', is_public: true } },
    ];
    let folderItems = [
        { id: 'item-1', collection_id: '42-true-1', name: 'Folder Skin 1', type: 'human_upload', data: { result: 'a.png', is_public: true } },
        { id: 'item-2', collection_id: '42-true-1', name: 'Folder Skin 2', type: 'human_upload', data: { result: 'b.png', is_public: true } },
    ];
    const env = await mount((input, options = {}) => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return Promise.resolve(json({ id: 42, is_pro: true }));
        if (options.method === 'DELETE') {
            deletes.push(url.pathname);
            const targetId = url.pathname.split('/').pop();
            currentItems = currentItems.filter(item => item.id !== targetId);
            folderItems = folderItems.filter(item => item.id !== targetId);
            return Promise.resolve(json({ ok: true }));
        }
        if (url.pathname === '/api/collections/items') {
            const colId = url.searchParams.get('collection_id');
            const list = colId === '42-true-1' ? folderItems : currentItems;
            return Promise.resolve(json({ items: list, page: 1, total_pages: 1, total: list.length }));
        }
        if (url.pathname === '/api/collections' && !url.searchParams.has('is_public')) {
            return Promise.resolve(json({
                items: [{ id: '42-true-1', name: 'custom-42-true-1', user_id: 42, is_public: true, item_count: folderItems.length, original_creation: false }],
                page: 1, total_pages: 1,
            }));
        }
        return Promise.resolve(collections(url));
    }, { userId: 42, collectionId: 'creations_public' });
    try {
        const firstTrash = () => [...env.node.querySelectorAll('button')].find(button => button.title === env.current.collection.btnDelete);

        // Permanent skin delete opens portaled top-layer <dialog> with checkbox.
        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        const delDialog1 = env.window.document.querySelector('dialog');
        assert.ok(delDialog1, 'permanent delete confirm dialog opens');
        assert.equal(delDialog1.parentElement, env.window.document.body);
        assert.equal(env.node.contains(delDialog1), false);
        assert.match(delDialog1.className, /\bz-\[1000000\]/);
        const delCheckbox1 = delDialog1.querySelector('input[type="checkbox"]');
        assert.ok(delCheckbox1);
        assert.equal(delCheckbox1.checked, false);

        // Cancel does not delete or persist dismissal.
        await React.act(async () => { delCheckbox1.click(); });
        await click(env, env.current.modal.cancel, delDialog1);
        assert.equal(deletes.length, 0);
        assert.equal(env.window.localStorage.getItem('collection_delete_skin_permanent_dismissed'), null);

        // Confirm without checking deletes once and prompts again next time.
        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        const delDialog2 = env.window.document.querySelector('dialog');
        assert.equal(delDialog2.querySelector('input[type="checkbox"]').checked, false);
        await click(env, env.current.modal.confirm, delDialog2);
        assert.deepEqual(deletes, ['/api/logs/skin-1']);

        // Confirm WITH "don't show again" checked deletes skin-2 and skips confirmation for skin-3.
        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        const delDialog3 = env.window.document.querySelector('dialog');
        await React.act(async () => { delDialog3.querySelector('input[type="checkbox"]').click(); });
        await click(env, env.current.modal.confirm, delDialog3);
        assert.deepEqual(deletes, ['/api/logs/skin-1', '/api/logs/skin-2']);
        assert.equal(env.window.localStorage.getItem('collection_delete_skin_permanent_dismissed'), '1');

        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        assert.equal(env.window.document.querySelector('dialog'), null, 'subsequent permanent skin delete skips dismissed dialog');
        assert.deepEqual(deletes, ['/api/logs/skin-1', '/api/logs/skin-2', '/api/logs/skin-3']);

        // Custom folder shortcut removal has its own independent dismissal key and still prompts first time.
        await env.navigate('/skin/collection/42/42-true-1');
        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        const folderDialog = env.window.document.querySelector('dialog');
        assert.ok(folderDialog, 'custom folder shortcut removal still prompts independently');
        await React.act(async () => { folderDialog.querySelector('input[type="checkbox"]').click(); });
        await click(env, env.current.modal.confirm, folderDialog);
        assert.equal(env.window.localStorage.getItem('collection_remove_skin_shortcut_dismissed'), '1');
        assert.equal(deletes.at(-1), '/api/collections/items/item-1');

        await React.act(async () => { firstTrash().dispatchEvent(new env.window.MouseEvent('click', { bubbles: true })); });
        assert.equal(env.window.document.querySelector('dialog'), null, 'subsequent folder shortcut removal skips dismissed dialog');
        assert.equal(deletes.at(-1), '/api/collections/items/item-2');
    } finally { await env.close(); }
});

for (const lostLink of ['committed', 'not-committed']) {
    test(`a lost collection-link response (${lostLink}) never uploads the same skin twice`, async () => {
        const { env, writes } = await mountUploader(true, { lostLink });
        try {
            const dialog = await openUpload(env, true, true);
            await click(env, env.current.modal.confirm, dialog);
            const retry = env.window.document.querySelector('dialog');
            assert.ok(retry.textContent.includes('custom-42-true-1'));
            await click(env, env.current.modal.confirm, retry);
            assert.equal(writes.filter(w => w.path.endsWith('/upload')).length, 1);
            assert.equal(writes.filter(w => w.path === '/api/collections/items').length, lostLink === 'committed' ? 1 : 2);
            assert.equal(JSON.parse(writes.at(-1).body).log_id, 'uploaded');
            assert.equal(env.window.document.querySelector('dialog'), null);
        } finally { await env.close(); }
    });
}

function emptyCollectionResponse(userId = 42) {
    return json({
        items: [], page: 1, total: 0, total_pages: 1,
        original_items: originals(userId, userId === 42).map(folder => ({ ...folder, item_count: 0 })),
    });
}

test('mobile onboarding waits for both scopes and keeps all three default folders accessible', async () => {
    const privateScope = deferred();
    const env = await mount(async input => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return json({ id: 42 });
        return url.searchParams.get('is_public') === 'false' ? privateScope.promise : emptyCollectionResponse();
    }, { width: 320, locale: 'zh-hans' });
    try {
        assert.equal(env.node.textContent.includes(env.current.collection.startHint), false);
        await React.act(() => privateScope.resolve(emptyCollectionResponse()));
        assertOwnDefaults(env);
        assert.ok(env.node.textContent.includes(env.current.collection.startHint));
        assert.ok(env.node.querySelector('a[href="/skin/?view=list"]'));
        assert.ok(env.node.querySelector('a[href="/skin/generate"]'));
        assert.ok(env.node.querySelector('img[src="/images/skin_example_cosmic.webp"]'));
    } finally { await env.close(); }
});

test('a non-empty built-in collection suppresses onboarding even with no custom folders', async () => {
    const env = await mount(async input => new URL(input).pathname === '/api/users/me'
        ? json({ id: 42 }) : json({ page: 1, total_pages: 1, items: [], original_items: originals() }));
    try {
        assertOwnDefaults(env);
        assert.equal(env.node.textContent.includes(env.current.collection.startHint), false);
        assert.equal(env.node.querySelector('a[href="/skin/generate"]'), null);
    } finally { await env.close(); }
});

test('empty public libraries do not suggest managing another user’s collections', async () => {
    const env = await mount(async input => new URL(input).pathname === '/api/users/99/collections'
        ? emptyCollectionResponse(99) : visitorFetch(input), { width: 320, userId: 99 });
    try {
        assertNoManagement(env);
        assert.ok(env.node.textContent.includes(env.current.collection.empty));
        assert.ok(env.node.querySelector('a[href="/skin/?view=list"]'));
        assert.equal(env.node.querySelector('a[href="/skin/generate"]'), null);
    } finally { await env.close(); }
});

test('a failed private library request offers retry without presenting an empty account', async () => {
    let failed = false;
    const env = await mount(async input => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return json({ id: 42 });
        if (!failed && url.searchParams.get('is_public') === 'false') {
            failed = true;
            return new Response('{}', { status: 503 });
        }
        return emptyCollectionResponse();
    });
    try {
        assert.ok(env.node.textContent.includes(env.current.common.requestFailed));
        assert.equal(env.node.textContent.includes(env.current.collection.startHint), false);
        await click(env, env.current.collection.retry);
        assert.ok(env.node.textContent.includes(env.current.collection.startHint));
        assert.equal(env.node.textContent.includes(env.current.common.requestFailed), false);
    } finally { await env.close(); }
});

test('clearing an empty folder search resets the form and requests the unfiltered first page', async () => {
    const queries = [];
    const env = await mount(async input => {
        const url = new URL(input);
        if (url.pathname === '/api/users/me') return json({ id: 42 });
        queries.push(url.searchParams);
        return emptyCollectionResponse();
    }, { collectionId: 'liked', width: 320 });
    try {
        const select = env.node.querySelector('select');
        const input = env.node.querySelector('input[type=text]');
        await React.act(() => {
            Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(input, 'robot');
            input.dispatchEvent(new env.window.Event('input', { bubbles: true }));
            select.value = 'human_upload';
            select.dispatchEvent(new env.window.Event('change', { bubbles: true }));
        });
        await click(env, env.current.collection.search);
        assert.ok(env.node.textContent.includes(env.current.discovery.noResults));
        assert.equal(env.node.querySelector('a[href="/skin/?view=list"]'), null);
        assert.equal(queries.at(-1).get('mode'), 'human_upload');
        assert.equal(queries.at(-1).get('name'), 'robot');
        await click(env, env.current.collection.clearFilters);
        assert.equal(select.value, '');
        assert.equal(input.value, '');
        assert.equal(queries.at(-1).get('page'), '1');
        assert.equal(queries.at(-1).has('mode'), false);
        assert.equal(queries.at(-1).has('name'), false);
        assert.ok(env.node.querySelector('a[href="/skin/?view=list"]'));
    } finally { await env.close(); }
});

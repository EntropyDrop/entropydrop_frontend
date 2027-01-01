const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const compiled = build({
    stdin: { contents: `export { FigurePrintPage } from './src/pages/FigurePrintPage';
        export { FigurePrintOfferBadge } from './src/components/FigureDiscountBadge';
        export { FigureKitPrice } from './src/pages/figure/print/FigureKitPrice';
        export { default as en } from './src/constants/locales/en';
        export { default as zh } from './src/constants/locales/zh-hans';
        export { FIGURE_PRINT_TERMS, FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY } from './src/constants/figurePrintTerms';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'],
    plugins: [{ name: 'print-page-boundaries', setup(build) {
        build.onResolve({ filter: /^@iconify\/react$|\/components\/(PageContainer|SEO|GoogleSignInButton)$|\/utils\/(httpClient|api|authClient|authSession)$|\/hooks\/(useAuthSession|useCurrentUser)$|\/print\/(figureEngine|FigurePreview|FigureCommissionDialog|download)$/ },
            args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const downloadButtons = node => Array.from(node.querySelectorAll('button')).filter(button =>
    /STL$/.test(button.getAttribute('aria-label') || '') || /^(下载|Download).* (SVG|PNG)$/.test(button.textContent));

function makePngBytes(width = 64, height = 64, extraBytes = 0) {
    const out = new Uint8Array(37 + extraBytes);
    out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(out.buffer);
    view.setUint32(8, 13, false);
    out.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    out.set([8, 6, 0, 0, 0], 24);
    out.set([0x49, 0x45, 0x4e, 0x44], 33);
    return out;
}

function makePngFile(width = 64, height = 64, { name = 'my-hero.png', type = 'image/png', extraBytes = 0, rawBytes = null } = {}) {
    return new File([rawBytes || makePngBytes(width, height, extraBytes)], name, { type });
}

async function withPage(options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    const downloads = [], requests = [], stored = [], generatedInfo = [], generatedScales = [], imageRequests = [], navigations = [];
    const originalSetItem = dom.window.Storage.prototype.setItem;
    dom.window.Storage.prototype.setItem = function (...args) {
        stored.push(args);
        return originalSetItem.apply(this, args);
    };
    const generation = deferred();
    const ids = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'shortConnector', 'longConnector'];
    let session = options.guest ? null : 'account-a';
    let userLoading = options.userLoading === true;
    let termsAgreed = options.termsAgreed ?? true;
    const listeners = new Set();
    const userListeners = new Set();
    const getUserSnapshot = () => {
        if (!session || userLoading) return null;
        return { id: session, is_pro: options.isPro === true, terms_agreed: termsAgreed };
    };
    let cachedUserSnapshot = getUserSnapshot();
    let cachedStateSnapshot = { user: cachedUserSnapshot, isLoading: userLoading };
    const notifyUser = () => {
        cachedUserSnapshot = getUserSnapshot();
        cachedStateSnapshot = { user: cachedUserSnapshot, isLoading: userLoading };
        userListeners.forEach(listener => listener());
    };
    const server = { stockStatus: 200, stock: [{ model_type: 'Cute DIY Kit', price: 40 }], ...options.server };
    const defaultSource = { id: 'fixture-skin', name: 'Fixture skin', publisher: 'Maker', publisherId: 'maker-1', parentId: '', publicLicense: 'CC BY-NC 4.0', isPublic: true };
    const location = { search: options.search || '', state: options.empty ? null : { textureUrl: 'data:image/png;base64,test', source: options.source === undefined ? defaultSource : options.source } };
    const createdBlobs = new Map();
    let blobSeq = 0;
    let failNextDecode = false;
    const module = { exports: {} };
    vm.runInNewContext(await compiled, { module, exports: module.exports, console, AbortController, Blob, btoa, DOMException, document, URLSearchParams,
        window: dom.window, localStorage: dom.window.localStorage, Event: dom.window.Event,
        URL: {
            createObjectURL(blob) {
                const u = `blob:mock-${++blobSeq}`;
                createdBlobs.set(u, blob);
                return u;
            },
            revokeObjectURL(u) {
                createdBlobs.delete(u);
            },
        },
        Image: class {
            width = 64;
            height = 64;
            set src(url) {
                queueMicrotask(async () => {
                    if (failNextDecode) {
                        failNextDecode = false;
                        if (this.onerror) this.onerror(new Error('Decode failed'));
                        return;
                    }
                    const blob = createdBlobs.get(url);
                    if (blob && typeof blob.arrayBuffer === 'function') {
                        const buf = await blob.arrayBuffer();
                        if (buf.byteLength >= 24) {
                            const dv = new DataView(buf);
                            if (dv.getUint32(12, false) === 0x49484452) {
                                this.width = dv.getUint32(16, false);
                                this.height = dv.getUint32(20, false);
                            }
                        }
                    } else if (typeof url === 'string' && url.startsWith('data:image/png;base64,')) {
                        const raw = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64');
                        if (raw.byteLength >= 24 && raw.readUInt32BE(12) === 0x49484452) {
                            this.width = raw.readUInt32BE(16);
                            this.height = raw.readUInt32BE(20);
                        }
                    }
                    if (this.onload) this.onload();
                });
            }
        },
        setTimeout: callback => callback(),
        require(name) {
            if (name.endsWith('/utils/httpClient')) return { request: async url => { imageRequests.push(url); return { ok: true, blob: async () => ({}) }; } };
            if (name.endsWith('/utils/authClient')) return { waitForAuthReady: async () => {} };
            if (name.endsWith('/utils/authSession')) return { getAuthSessionKey: () => session };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => session) };
            if (name.endsWith('/hooks/useCurrentUser')) return { useCurrentUser: () => React.useSyncExternalStore(listener => { userListeners.add(listener); return () => userListeners.delete(listener); }, () => cachedStateSnapshot) };
            if (name.endsWith('/utils/api')) return {
                apiResponseJson: response => response.json(),
                apiFetch: async (url, init = {}) => {
                    if (url === '/api/orders/payment/status') return { ok: true, json: async () => server.payment ?? { payment_enabled: false, figure_orders_enabled: false } };
                    requests.push({ url, ...init });
                    if (url.includes('/model-stock')) return { ok: server.stockStatus === 200, json: async () => server.stock };
                    if (url.endsWith('/production-source')) return { ok: (server.productionStatus || 200) === 200, json: async () => server.production };
                    if (url.startsWith('/api/logs/')) {
                        const entry = server.skins?.[url.slice('/api/logs/'.length)] || { status: 404 };
                        const response = typeof entry === 'function' ? entry(init) : entry;
                        if (response.pending) await response.pending.promise;
                        if (response.networkError) throw new Error('Network unavailable');
                        return { ok: (response.status || 200) === 200, status: response.status || 200, json: async () => response.data };
                    }
                    return { ok: false, status: 404, json: async () => ({}) };
                },
            };
            if (name.endsWith('/components/PageContainer')) return { PageContainer: ({ children }) => React.createElement('main', null, children) };
            if (name.endsWith('/components/SEO')) return { SEO: () => null };
            if (name.endsWith('/components/GoogleSignInButton')) return { GoogleSignInButton: () => React.createElement('button', null, 'Google sign in') };
            if (name.endsWith('/print/FigurePreview')) return { FigurePreview: () => React.createElement('div', null, 'preview') };
            if (name.endsWith('/print/FigureCommissionDialog')) return { FigureCommissionDialog: ({ source, model }) => React.createElement('aside', { 'data-source-id': source.id, 'data-model-id': model.id }, 'commission') };
            if (name.endsWith('/print/figureEngine')) return {
                generateFigure: (_image, _signal, _progress, info, options) => { generatedScales.push(options?.headOuterScale); generatedInfo.push({ ...info, generatedModelType: options?.modelType }); return generation.promise.then(() => ({ parts: ids.map(id => ({ id })), stickerUrl: 'blob:sticker', cutterUrl: 'blob:cutter' })); },
                generateFullFigureAssets: async output => ({ stickerUrl: output.fullStickerUrl || output.stickerUrl, cutterUrl: output.fullCutterUrl || output.cutterUrl }),
                disposeFigure() {}, exportPartStl: part => part,
            };
            if (name.endsWith('/print/download')) return { downloadUrl: (...args) => downloads.push(args) };
            if (name === 'react-router-dom') return { useLocation: () => location, useNavigate: () => (...args) => navigations.push(args),
                Link: ({ to, children, state, ...props }) => React.createElement('a', { href: to, 'data-route-state': state ? JSON.stringify(state) : undefined, ...props }, children) };
            if (name === '@iconify/react') return { Icon: () => null };
            return require(name);
        },
    });
    const node = document.getElementById('root'); let root = createRoot(node);
    const { FigurePrintPage, FIGURE_PRINT_TERMS, FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY } = module.exports;
    const current = module.exports[options.lang || 'en'];
    const render = () => React.act(async () => {
        const element = options.badge
            ? React.createElement(module.exports.FigurePrintOfferBadge, { current })
            : options.kitPrice
                ? React.createElement(module.exports.FigureKitPrice, { modelType: options.kitPrice, current })
                : React.createElement(FigurePrintPage, { current });
        root.render(element);
    });
    const button = text => Array.from(document.querySelectorAll('button')).find(button => button.textContent === text || (text === current.figurePrint.commission && button.textContent.startsWith(text)));
    const click = element => { assert.ok(element, 'expected a clickable element'); return React.act(async () => element.click()); };
    try {
        await render();
        await check({ node, downloads, requests, imageRequests, stored, generatedInfo, generatedScales, navigations, server, current, createdBlobs,
            terms: FIGURE_PRINT_TERMS, noticeDismissedKey: FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY, button, click,
            modal: () => document.querySelector('dialog'),
            finish: () => React.act(async () => generation.resolve()), resolve: pending => React.act(async () => pending.resolve()),
            cancel: () => click(button(current.modal.cancel)),
            confirmDownload: () => click(button(current.figurePrint.continueDownload)),
            switchAccount: account => React.act(async () => { session = account; notifyUser(); listeners.forEach(listener => listener()); }),
            setUserState: ({ loading, terms }) => React.act(async () => {
                if (loading !== undefined) userLoading = loading;
                if (terms !== undefined) termsAgreed = terms;
                notifyUser();
            }),
            replaceSource: async () => { location.state = { textureUrl: 'data:image/png;base64,replacement', source: { ...defaultSource, id: 'replacement-skin' } }; await render(); },
            navigate: async (search, state = null) => { location.search = search; location.state = state; await render(); },
            remount: async () => { await React.act(() => root.unmount()); root = createRoot(node); await render(); },
            failNextImageDecode: () => { failNextDecode = true; },
            importFile: async (file) => {
                const input = node.querySelector('input[type="file"]');
                assert.ok(input, 'expected file input');
                Object.defineProperty(input, 'files', { value: [file], configurable: true });
                await React.act(async () => {
                    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
                    await new Promise(resolve => setImmediate(resolve));
                });
            },
            dropFile: async (target, file) => {
                assert.ok(target, 'expected drop target');
                const dropEvent = new dom.window.Event('drop', { bubbles: true, cancelable: true });
                Object.defineProperty(dropEvent, 'dataTransfer', {
                    value: { types: ['Files'], files: [file] },
                });
                await React.act(async () => {
                    target.dispatchEvent(dropEvent);
                    await new Promise(resolve => setImmediate(resolve));
                });
            },
        });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

async function assertComingSoonCommission(env) {
    assert.equal(env.node.textContent.includes(env.current.checkout.figuresPaused), false, 'header omits redundant preview-only figuresPaused text');
    const commissionBtn = env.button(env.current.figurePrint.commission);
    assert.ok(commissionBtn, 'header shows commission button');
    assert.equal(commissionBtn.textContent, env.current.figurePrint.commission, 'coming-soon button omits price');
    assert.equal(commissionBtn.getAttribute('aria-disabled'), 'true', 'coming-soon button is aria-disabled');
    assert.equal(commissionBtn.disabled, false, 'coming-soon button stays focusable so assistive tech can read the reason');
    const reasonId = commissionBtn.getAttribute('aria-describedby');
    assert.ok(reasonId, 'coming-soon button references a visible reason via aria-describedby');
    const reasonEl = document.getElementById(reasonId);
    assert.ok(reasonEl, 'aria-describedby target exists');
    assert.equal(reasonEl.textContent, env.current.common.paymentUnderMaintenanceBtn);
    const clickEvent = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    await React.act(async () => { commissionBtn.dispatchEvent(clickEvent); });
    assert.equal(clickEvent.defaultPrevented, true, 'clicking coming-soon button is prevented');
    for (const key of ['Enter', ' ']) {
        const keyEvent = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        await React.act(async () => { commissionBtn.dispatchEvent(keyEvent); });
        assert.equal(keyEvent.defaultPrevented, true, `pressing ${JSON.stringify(key)} on coming-soon button is prevented`);
    }
    assert.equal(env.node.querySelector('aside'), null, 'coming-soon button never opens FigureCommissionDialog');
}

for (const lang of ['zh', 'en']) {
    test(`${lang}: a selected skin keeps its source in the page and sticker while keeping commissioning non-clickable with coming-soon reason`, async () => {
        const source = { id: 'skin123', name: 'Test skin', publisher: 'Sample maker', publisherId: 'maker456', parentId: 'original789', publicLicense: 'CC BY-NC 4.0', isPublic: false };
        await withPage({ lang, source }, async env => {
            const headerFileInput = env.node.querySelector('header input[type="file"]');
            assert.ok(headerFileInput, 'workspace header exposes local skin PNG import');
            assert.equal(headerFileInput.accept, 'image/png,.png');
            assert.equal(env.node.querySelector(`header label[for="${headerFileInput.id}"]`).textContent, env.current.figurePrint.importSkinPng);
            assert.equal(env.node.querySelector('header a[href="/skin/collection"]').textContent, env.current.figurePrint.chooseCollection);
            assert.equal(Array.from(env.node.querySelectorAll('a')).some(link => link.textContent === env.current.figurePrint.discoverSkins), false);
            assert.equal(env.node.querySelector('header a[href="/figure/showcase"]').textContent, env.current.nav.showcase);
            assert.equal(env.node.querySelector('a[href="/skin/?id=skin123"]').textContent, source.name);
            assert.equal(env.node.querySelector('a[href="/skin/collection/maker456"]'), null);
            assert.equal(env.node.querySelector('a[href="/skin/?id=original789"]'), null);
            const editLink = env.node.querySelector('a[href="/skin/edit"]');
            assert.equal(editLink.textContent, env.current.nav.edit);
            assert.deepEqual(JSON.parse(editLink.dataset.routeState), {
                textureUrl: 'data:image/png;base64,test', name: source.name, passedLogId: source.id, isPublic: false,
            });
            await env.finish();
            assert.equal(env.generatedInfo[0].sourceUrl, 'https://entropydrop.com/skin/?id=skin123');
            assert.equal(env.generatedInfo[0].sourceIsPublic, false);
            assert.equal(env.generatedInfo[0].publisher, source.publisher);
            assert.equal(env.generatedInfo[0].publisherId, source.publisherId);
            assert.equal(env.generatedInfo[0].generatedModelType, 'cute10');
            await assertComingSoonCommission(env);
            const models = env.node.querySelector('select');
            assert.equal(models.getAttribute('aria-label'), env.current.figurePrint.modelType);
            assert.equal(models.value, 'cute10');
            assert.deepEqual(Array.from(models.options).map(option => option.textContent), ['CUTE-10cm', 'STD-10cm', 'STD-13cm']);
            assert.equal(env.requests.length, 0, 'coming-soon commissioning makes no catalog or terms requests');
        });
    });
}

test('an empty page offers browser PNG import alongside collections, Discover and Showcase without a commissioning action', async () => {
    await withPage({ empty: true }, async env => {
        const heroFileInput = env.node.querySelector('input[type="file"]');
        assert.ok(heroFileInput, 'empty hero dock exposes local skin PNG import');
        assert.equal(heroFileInput.accept, 'image/png,.png');
        const panel = heroFileInput.closest('[role="group"]');
        const title = panel.querySelector('h1');
        assert.equal(title.textContent, env.current.figurePrint.title);
        assert.equal(panel.getAttribute('aria-labelledby'), title.id);
        assert.equal(env.node.querySelector(`label[for="${heroFileInput.id}"]`).textContent, env.current.figurePrint.importSkinPng);
        assert.ok(env.node.textContent.includes(env.current.figurePrint.importSkinHint));
        assert.equal(env.node.querySelector('a[href="/skin/collection"]').textContent, env.current.figurePrint.chooseCollection);
        assert.equal(env.node.querySelector('a[href="/skin/"]').textContent, env.current.figurePrint.discoverSkins);
        assert.equal(env.node.querySelector('a[href="/figure/showcase"]').textContent, env.current.nav.showcase);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
        assert.equal(env.node.querySelector('select:not(#footer-language-select)'), null);
        assert.equal(downloadButtons(env.node).length, 0);
        assert.equal(env.node.querySelector('a[href="/figure/3dprint/pet"]').textContent, env.current.petPaper.pet);
        assert.equal(Array.from(env.node.querySelectorAll('a')).filter(link => !link.closest('footer')).length, 4);
        assert.ok(env.node.querySelector('a[href="/skin/refund-policy"]'));
        assert.ok(env.node.querySelector('footer'));
        assert.equal(env.node.querySelector('header'), null);
        assert.equal(env.node.querySelector('a[href="/skin/edit"]'), null);
        assert.ok(env.node.textContent.includes(env.current.figurePrint.empty));
        assert.equal(env.node.textContent.includes(env.current.checkout.figuresPaused), false, 'empty hero card omits physical orders paused banner');
        assert.equal(env.node.querySelector('[data-local-preview-notice="true"]'), null, 'empty landing page omits the workspace download-disabled license disclaimer');
        assert.equal(env.node.textContent.includes(env.current.figurePrint.localPreviewDownloadNotice), false);
        assert.equal(env.generatedInfo.length, 0);
    });
});

for (const lang of ['zh', 'en']) {
    test(`${lang}: a guest can directly import 64x64 and 64x32 skin PNGs in the browser and preview 3D print models without signing in`, async () => {
        await withPage({ lang, guest: true, empty: true, server: { payment: { payment_enabled: true, figure_orders_enabled: true } } }, async env => {
            // 1. Import 64x64 PNG directly from the empty landing page as a guest
            await env.importFile(makePngFile(64, 64, { name: 'guest-knight.png' }));
            assert.equal(env.requests.some(r => !r.url.includes('/model-stock')), false, 'local browser PNG preview makes zero skin upload or log lookup API requests');
            assert.equal(env.imageRequests.length, 0, 'data URL decodes locally without network fetch');
            assert.equal(env.createdBlobs.size, 0, 'temporary validation Blob URL is revoked cleanly');
            assert.equal(env.generatedInfo.length, 1);
            assert.equal(env.generatedInfo[0].name, 'guest-knight');
            assert.equal(env.generatedInfo[0].publisher, env.current.figurePrint.localPngSource);
            assert.equal(env.generatedInfo[0].sourceId, '');
            assert.equal(env.generatedInfo[0].sourceUrl, '');

            await env.finish();
            assert.ok(env.node.textContent.includes('preview'), '3D FigurePreview renders for guest');
            assert.ok(env.node.textContent.includes(env.current.figurePrint.localPngSource), 'source header labels local PNG');
            assert.ok(env.node.textContent.includes('guest-knight.png'), 'source header preserves full filename with .png');
            assert.equal(env.node.textContent.includes(env.current.figurePrint.sourceUnavailable), false);

            // Edit link carries inline data URL + imported name
            const editLink = env.node.querySelector('a[href="/skin/edit"]');
            assert.ok(editLink);
            const editState = JSON.parse(editLink.dataset.routeState);
            assert.match(editState.textureUrl, /^data:image\/png;base64,/);
            assert.equal(editState.name, 'guest-knight');

            // Commissioning stays disabled for un-uploaded local PNGs even when figure payments are enabled
            const commissionBtn = env.button(env.current.figurePrint.commission);
            assert.ok(commissionBtn);
            assert.equal(commissionBtn.disabled, true, 'local PNG without server source ID cannot place physical order directly');

            // Direct PNG imports are preview-only: downloads stay disabled for both guests and signed-in users because skin license cannot be verified
            const previewNotice = env.node.querySelector('[data-local-preview-notice="true"]');
            assert.ok(previewNotice, 'workspace displays preview-only license notice banner for local PNG import');
            assert.ok(previewNotice.textContent.includes(env.current.figurePrint.localPreviewDownloadNotice));
            assert.ok(previewNotice.querySelector('a[href="/skin/collection"]'), 'notice links to Collections');
            assert.ok(previewNotice.querySelector('a[href="/skin/"]'), 'notice links to Discover');

            const guestButtons = downloadButtons(env.node);
            assert.equal(guestButtons.length, 10);
            assert.ok(guestButtons.every(btn => btn.disabled), 'all STL, SVG and PNG download buttons are disabled for direct PNG import');
            assert.ok(guestButtons.every(btn => btn.getAttribute('aria-describedby') === previewNotice.id), 'disabled download buttons reference the license notice via aria-describedby');
            await env.click(guestButtons[0]);
            assert.equal(env.modal(), null, 'clicking disabled download button never opens download dialog');
            assert.equal(env.downloads.length, 0);

            // Even after signing in, directly imported PNG still cannot be downloaded without entering from Collections or Discover
            await env.switchAccount('account-a');
            assert.ok(downloadButtons(env.node).every(btn => btn.disabled), 'signing in alone does not unlock downloads for un-sourced local PNG');
            assert.ok(env.node.querySelector('[data-local-preview-notice="true"]'));

            // 2. Replace with a legacy 64x32 PNG from the workspace header
            await env.importFile(makePngFile(64, 32, { name: 'legacy_steve.PNG' }));
            await env.finish();
            assert.equal(env.generatedInfo.length, 2);
            assert.equal(env.generatedInfo[1].name, 'legacy_steve');
            assert.ok(env.node.textContent.includes('legacy_steve.png'));
            assert.ok(downloadButtons(env.node).every(btn => btn.disabled));
        });
    });
}

test('un-sourced navigation state without a verified platform skin source also disables 3D print downloads', async () => {
    await withPage({ source: null }, async env => {
        await env.finish();
        assert.ok(env.node.querySelector('[data-local-preview-notice="true"]'));
        assert.ok(env.node.textContent.includes(env.current.figurePrint.sourceUnavailable));
        assert.equal(downloadButtons(env.node).length, 10);
        assert.ok(downloadButtons(env.node).every(btn => btn.disabled));
    });
});

test('3D print local PNG import validates format, dimensions, 512KB limit, corrupt streams, drag-and-drop, and shared ?id= replacement', async () => {
    await withPage({ guest: true, empty: true }, async env => {
        // 1. Non-PNG MIME/header rejected on hero dock with aria-invalid
        await env.importFile(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'photo.jpg', { type: 'image/jpeg' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.node.querySelector('input[type="file"]').getAttribute('aria-invalid'), 'true');
        assert.equal(env.generatedInfo.length, 0);

        // 2. Renamed non-PNG with .png extension rejected via 8-byte PNG signature check
        await env.importFile(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], 'disguised.png', { type: 'image/png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.generatedInfo.length, 0);

        // 3. Invalid PNG dimensions (256x256) rejected via IHDR check
        await env.importFile(makePngFile(256, 256, { name: 'avatar.png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.generatedInfo.length, 0);

        // 4. Oversized (> 512KB) PNG rejected with fileTooLarge
        await env.importFile(makePngFile(64, 64, { name: 'huge.png', extraBytes: 512 * 1024 }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.collection.fileTooLarge);
        assert.equal(env.generatedInfo.length, 0);

        // 5. Corrupt PNG stream (valid 64x64 IHDR, Image decode fails) rejected cleanly
        env.failNextImageDecode();
        await env.importFile(makePngFile(64, 64, { name: 'corrupt.png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.createdBlobs.size, 0);
        assert.equal(env.generatedInfo.length, 0);

        // 6. Drag-and-drop valid 64x64 PNG onto hero dock clears error and opens preview
        const heroCard = env.node.querySelector('input[type="file"]').closest('[role="group"]');
        await env.dropFile(heroCard, makePngFile(64, 64, { name: 'dropped-hero.png' }));
        await env.finish();
        assert.equal(env.node.querySelector('[role="alert"]'), null);
        assert.equal(env.generatedInfo.length, 1);
        assert.equal(env.generatedInfo[0].name, 'dropped-hero');

        // 7. Invalid import while previewing keeps existing 3D preview intact and shows alert
        await env.importFile(makePngFile(128, 64, { name: 'bad-wide.png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.ok(env.node.textContent.includes('preview'), 'active 3D preview is preserved when replacement file is invalid');
        assert.ok(env.node.textContent.includes('dropped-hero.png'));
    });

    // 8. Importing local PNG while viewing a shared ?id= URL strips ?id= and previews local PNG
    await withPage({
        guest: true,
        empty: true,
        search: '?id=shared-skin&model=standard',
        server: { skins: { 'shared-skin': { data: publicSkin } } },
    }, async env => {
        await env.finish();
        assert.equal(env.generatedInfo[0].sourceId, 'shared-skin');
        await env.importFile(makePngFile(64, 64, { name: 'custom-override.png' }));
        assert.equal(env.generatedInfo.at(-1).name, 'custom-override');
        assert.equal(env.generatedInfo.at(-1).sourceId, '');
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'standard');
        assert.equal(env.navigations.at(-1)[0].search, '?model=standard');
        assert.equal(env.navigations.at(-1)[1].state.localImport, true);
    });
});

const publicSkin = {
    id: 'shared-skin', name: 'Shared figure', is_public: true, result: 'https://cdn.example.test/shared-skin.png',
    creator: { id: 'public-maker', username: 'Public maker' }, parent: '',
    license: { public_license: 'cc-by-nc-4.0' },
};

test('print URLs carry the ID of public and private skins alike and map MCModal modes to STD-10cm or CUTE-10cm', () => {
    const module = { exports: {} };
    const { buildSync } = require('esbuild');
    vm.runInNewContext(buildSync({
        stdin: {
            contents: `export { createFigureSource, figurePrintPath } from './src/pages/figure/print/figureSource';
                export { getPrintModelForPreviewMode, getFigureModelFromSearch } from './src/pages/figure/print/figureModels';`,
            resolveDir: path.resolve(__dirname, '..'),
            loader: 'ts',
        },
        bundle: true, write: false, platform: 'node', format: 'cjs',
    }).outputFiles[0].text, { module, exports: module.exports, URLSearchParams });
    const { createFigureSource, figurePrintPath, getPrintModelForPreviewMode, getFigureModelFromSearch } = module.exports;
    for (const is_public of [true, false, undefined, null]) {
        const source = createFigureSource({ ...publicSkin, is_public });
        assert.equal(figurePrintPath(source), '/figure/3dprint?id=shared-skin');
        assert.equal(figurePrintPath(source, 'standard'), '/figure/3dprint?id=shared-skin&model=standard');
        assert.equal(figurePrintPath(source, 'std13cm'), '/figure/3dprint?id=shared-skin&model=std13cm');
        assert.equal(figurePrintPath(source, 'cute10'), '/figure/3dprint?id=shared-skin&model=cute10');
    }
    assert.equal(getPrintModelForPreviewMode('plane'), 'standard');
    assert.equal(getPrintModelForPreviewMode('voxel'), 'standard');
    assert.equal(getPrintModelForPreviewMode('cute'), 'cute10');
    assert.equal(getFigureModelFromSearch('?id=shared-skin&model=standard').id, 'standard');
    assert.equal(getFigureModelFromSearch('?id=shared-skin&model=std13cm').id, 'std13cm');
    assert.equal(getFigureModelFromSearch('?model=std-13cm').id, 'std13cm');
    assert.equal(getFigureModelFromSearch('?id=shared-skin&model=cute10').id, 'cute10');
    assert.equal(getFigureModelFromSearch('?id=shared-skin').id, 'cute10');
    assert.equal(getFigureModelFromSearch('?id=shared-skin&model=unknown').id, 'cute10');
    const modal = require('node:fs').readFileSync(path.resolve(__dirname, '../src/components/MCModal.tsx'), 'utf8');
    const modalPreview = require('node:fs').readFileSync(path.resolve(__dirname, '../src/components/MCModalPreview.tsx'), 'utf8');
    assert.match(modal, /figurePrintPath\(figureSource,\s*getPrintModelForPreviewMode\(mode\)\)/, 'the skin dialog builds the ID + model print link');
    assert.match(modal, /printHref=\{printHref\}/, 'the skin dialog passes printHref to MCModalPreview without router state');
    assert.match(modalPreview, /<a[\s\S]*?href=\{printHref\}[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"/, '3D Print opens in a new tab with noopener noreferrer');
});

for (const lang of ['zh', 'en']) test(`${lang}: a guest can open and refresh a shared print URL without navigation state`, async () => {
    await withPage({ lang, guest: true, empty: true, search: '?id=shared-skin', server: { skins: { 'shared-skin': { data: publicSkin } } } }, async env => {
        assert.equal(env.node.querySelector('a[href="/skin/?id=shared-skin"]').textContent, publicSkin.name);
        assert.deepEqual(env.imageRequests, [publicSkin.result]);
        assert.equal(env.generatedInfo[0].sourceId, publicSkin.id);
        assert.equal(env.generatedInfo[0].sourceIsPublic, true);
        assert.equal(env.generatedInfo[0].publisher, publicSkin.creator.username);
        await env.finish();
        assert.ok(downloadButtons(env.node).every(button => !button.disabled));
        await env.click(downloadButtons(env.node)[0]);
        assert.ok(env.modal().textContent.includes(env.current.figurePrint.loginForDownload));
        await env.remount();
        assert.deepEqual(env.imageRequests, [publicSkin.result, publicSkin.result]);
        const lookups = env.requests.filter(request => request.url.startsWith('/api/logs/'));
        assert.equal(lookups.length, 2);
        assert.ok(lookups.every(request => request.auth === 'none' && request.credentials === 'omit' && request.cache === 'no-store'));
    });
});

for (const [reason, response] of [
    ['missing visibility', { data: { ...publicSkin, is_public: undefined } }],
    ['non-boolean visibility', { data: { ...publicSkin, is_public: 'true' } }],
    ['another skin', { data: { ...publicSkin, id: 'other-skin' } }],
    ['missing image', { data: { ...publicSkin, result: '' } }],
    ['missing response', { data: null }],
    ['forbidden skin', { status: 403 }],
    ['deleted skin', { status: 404 }],
]) test(`shared printing rejects ${reason} without falling back to private navigation state`, async () => {
    await withPage({ search: '?id=shared-skin', source: { id: 'private-skin', isPublic: false }, server: { skins: { 'shared-skin': response } } }, async env => {
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.sharedSourceUnavailable);
        assert.equal(env.imageRequests.length, 0);
        assert.equal(env.generatedInfo.length, 0);
        assert.equal(downloadButtons(env.node).length, 0);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
    });
});

const privateSkin = { ...publicSkin, id: 'my-private-skin', name: 'My private figure', is_public: false, result: 'https://cdn.example.test/private.png',
    creator: { id: 'account-a', username: 'Owner' } };
const ownerOnly = data => init => init.auth === 'none' ? { status: 403 } : { data };
const logLookups = env => env.requests.filter(request => request.url.startsWith('/api/logs/'));

for (const lang of ['zh', 'en']) test(`${lang}: the signed-in owner can open a private skin by its print link`, async () => {
    await withPage({ lang, empty: true, search: '?id=my-private-skin', server: { skins: { 'my-private-skin': ownerOnly(privateSkin) } } }, async env => {
        assert.equal(env.node.querySelector('a[href="/skin/?id=my-private-skin"]').textContent, privateSkin.name);
        assert.deepEqual(env.imageRequests, [privateSkin.result]);
        assert.equal(env.generatedInfo[0].sourceId, privateSkin.id);
        assert.equal(env.generatedInfo[0].sourceIsPublic, false);
        assert.equal(env.generatedInfo[0].publisher, 'Owner');
        const lookups = logLookups(env);
        assert.deepEqual(lookups.map(request => request.auth), ['none', 'required'], 'the anonymous lookup comes first, then the account lookup');
        assert.equal(lookups[0].credentials, 'omit');
        await env.finish();
        assert.ok(downloadButtons(env.node).every(button => !button.disabled));
        await assertComingSoonCommission(env);
    });
});

for (const [reason, response] of [
    ['a 403 for anonymous requests', ownerOnly(privateSkin)],
    ['private data returned to an anonymous request', { data: privateSkin }],
]) test(`a guest cannot open a private skin link: ${reason}`, async () => {
    await withPage({ guest: true, empty: true, search: '?id=my-private-skin', server: { skins: { 'my-private-skin': response } } }, async env => {
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.sharedSourceUnavailable);
        assert.equal(env.imageRequests.length, 0);
        assert.equal(env.generatedInfo.length, 0);
        assert.deepEqual(logLookups(env).map(request => request.auth), ['none'], 'a guest never makes an account lookup');
    });
});

test('another account cannot open a private skin link', async () => {
    await withPage({ empty: true, search: '?id=my-private-skin', server: { skins: { 'my-private-skin': { status: 403 } } } }, async env => {
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.sharedSourceUnavailable);
        assert.equal(env.imageRequests.length, 0);
        assert.deepEqual(logLookups(env).map(request => request.auth), ['none', 'required']);
        assert.equal(downloadButtons(env.node).length, 0);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
    });
});

test('signing in opens a private skin link and signing out drops it', async () => {
    await withPage({ guest: true, empty: true, search: '?id=my-private-skin', server: { skins: { 'my-private-skin': ownerOnly(privateSkin) } } }, async env => {
        assert.ok(env.node.querySelector('[role="alert"]'));
        await env.switchAccount('account-a');
        assert.equal(env.node.querySelector('[role="alert"]'), null);
        assert.deepEqual(env.imageRequests, [privateSkin.result]);
        assert.equal(env.generatedInfo[0].sourceId, privateSkin.id);
        await env.switchAccount(null);
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.sharedSourceUnavailable);
        assert.equal(downloadButtons(env.node).length, 0);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
    });
});

for (const search of ['?id=', '?id=..%2Fprivate', '?id=https%3A%2F%2Fexample.test%2Fskin.png', '?id=shared-skin&id=other', `?id=${'a'.repeat(81)}`]) {
    test(`invalid shared skin IDs never load a texture: ${search}`, async () => {
        await withPage({ search }, async env => {
            assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.sharedSourceUnavailable);
            assert.equal(env.requests.length, 0);
            assert.equal(env.imageRequests.length, 0);
        });
    });
}

for (const response of [{ status: 503 }, { networkError: true }]) test(`shared skin lookup errors allow retry: ${JSON.stringify(response)}`, async () => {
    await withPage({ empty: true, search: '?id=shared-skin', server: { skins: { 'shared-skin': response } } }, async env => {
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.loadFailed);
        assert.equal(env.imageRequests.length, 0);
        env.server.skins['shared-skin'] = { data: publicSkin };
        await env.click(env.button(env.current.figurePrint.retry));
        assert.deepEqual(env.imageRequests, [publicSkin.result]);
    });
});

test('changing shared IDs cancels old lookups and ignores their late responses', async () => {
    const pending = deferred();
    await withPage({ empty: true, search: '?id=shared-skin', server: { skins: {
        'shared-skin': { data: publicSkin, pending },
        'next-skin': { data: { ...publicSkin, id: 'next-skin', result: 'next.png' } },
    } } }, async env => {
        assert.equal(env.node.querySelector('[role="status"]').textContent, env.current.figurePrint.sharedSourceLoading);
        assert.equal(env.imageRequests.length, 0);
        const first = env.requests.find(request => request.url === '/api/logs/shared-skin');
        await env.navigate('?id=next-skin');
        assert.equal(first.signal.aborted, true);
        await env.resolve(pending);
        assert.deepEqual(env.imageRequests, ['next.png']);
        assert.equal(env.generatedInfo[0].sourceId, 'next-skin');
        await env.navigate('?id=private-skin');
        assert.ok(env.node.querySelector('[role="alert"]'));
        assert.equal(env.node.querySelector('a[href="/skin/?id=next-skin"]'), null);
        assert.equal(downloadButtons(env.node).length, 0);
    });
});

test('raw image URLs in the query cannot open a shared print preview', async () => {
    await withPage({ empty: true, search: '?url=https%3A%2F%2Fexample.test%2Fprivate.png&textureUrl=private.png' }, async env => {
        assert.ok(env.requests.every(r => r.url.includes('/model-stock')));
        assert.equal(env.imageRequests.length, 0);
        assert.equal(env.generatedInfo.length, 0);
    });
});

for (const lang of ['zh', 'en']) {
    test(`${lang}: signed-in users see a non-commercial TOS notice before downloading and can opt out with "don't show again"`, async () => {
        await withPage({ lang }, async env => {
            assert.equal(env.node.querySelector('a[href="/pro"]'), null);
            assert.ok(downloadButtons(env.node).every(button => button.disabled));
            await env.finish(); const buttons = downloadButtons(env.node); assert.equal(buttons.length, 10);

            // First click shows the non-commercial notice with TOS link and unchecked "don't show again".
            await env.click(buttons[0]);
            const dialog1 = env.modal();
            assert.ok(dialog1, 'non-commercial notice dialog should open before download');
            assert.ok(dialog1.textContent.includes(env.current.figurePrint.nonCommercialTitle));
            assert.equal(dialog1.textContent.includes(env.current.figurePrintTerms.summary), false);
            assert.equal(dialog1.textContent.includes(env.current.figurePrint.existingRights), false);
            assert.ok(dialog1.textContent.includes(env.current.figurePrint.nonCommercialTosPrompt));
            const tosLink = dialog1.querySelector(`a[href="${env.terms.path}"]`);
            assert.ok(tosLink, 'notice must link to Terms of Service section');
            assert.equal(tosLink.target, '_blank');
            assert.equal(tosLink.rel, 'noopener noreferrer');
            const checkbox1 = dialog1.querySelector('input[type="checkbox"]');
            assert.ok(checkbox1, 'notice must offer a "don\'t show again" checkbox');
            assert.equal(checkbox1.checked, false);
            assert.equal(env.downloads.length, 0);

            // Ticking "don't show again" and cancelling neither downloads nor persists the dismissal.
            await env.click(checkbox1);
            assert.equal(checkbox1.checked, true);
            await env.cancel();
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 0);
            assert.equal(env.stored.length, 0);

            // Confirming without ticking "don't show again" downloads once without persisting dismissal.
            await env.click(buttons[0]);
            assert.equal(env.modal().querySelector('input[type="checkbox"]').checked, false);
            await env.confirmDownload();
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 1);
            assert.equal(env.stored.length, 0);
            assert.ok(env.node.querySelector('a[href="/pro"]'));

            // Second download still prompts because "don't show again" was not checked; checking it persists dismissal.
            await env.click(buttons[1]);
            const dialog2 = env.modal();
            assert.ok(dialog2);
            await env.click(dialog2.querySelector('input[type="checkbox"]'));
            await env.confirmDownload();
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 2);
            assert.deepEqual(env.stored, [[`${env.noticeDismissedKey}:account-a`, env.terms.noticeVersion]]);

            // Remaining formats (STL, PNG, SVG) download immediately with no dialog.
            for (const button of buttons.slice(2)) {
                await env.click(button);
                assert.equal(env.modal(), null);
            }
            assert.equal(env.downloads.length, 10);
            assert.equal(env.downloads.filter(([, name]) => name.endsWith('.stl')).length, 8);
            assert.equal(env.downloads.filter(([, name]) => name.endsWith('.png')).length, 1);
            assert.equal(env.downloads.filter(([, name]) => name.endsWith('.svg')).length, 1);
            assert.equal(env.requests.some(request => request.url.includes('figure_print_terms')), false);

            // Reloading the page remembers "don't show again".
            await env.remount();
            await env.finish();
            await env.click(downloadButtons(env.node)[0]);
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 11);
        });
    });
}
test('FE-STU-1: download notice dismissal is scoped per account and downloads wait for confirmed terms_agreed === true', async () => {
    // 1) Account A dismissing the notice does not bypass the notice for Account B on the same browser.
    await withPage({}, async env => {
        await env.finish();
        const buttons = downloadButtons(env.node);
        await env.click(buttons[0]);
        const dialogA = env.modal();
        assert.ok(dialogA);
        await env.click(dialogA.querySelector('input[type="checkbox"]'));
        await env.confirmDownload();
        assert.equal(env.downloads.length, 1);
        assert.deepEqual(env.stored, [[`${env.noticeDismissedKey}:account-a`, env.terms.noticeVersion]]);

        await env.switchAccount('account-b');
        await env.click(buttons[1]);
        const dialogB = env.modal();
        assert.ok(dialogB, 'Account B must still see the non-commercial notice after Account A dismissed it');
        assert.equal(env.downloads.length, 1);
        await env.confirmDownload();
        assert.equal(env.downloads.length, 2);
    });

    // 2) While user profile is loading, download waits; if terms_agreed is false, download is blocked even if dismissed.
    await withPage({ userLoading: true, termsAgreed: false }, async env => {
        window.localStorage.setItem(`${env.noticeDismissedKey}:account-a`, env.terms.noticeVersion);
        await env.finish();
        const buttons = downloadButtons(env.node);
        await env.click(buttons[0]);
        assert.equal(env.downloads.length, 0, 'download waits while user profile is still loading');
        assert.equal(env.modal(), null);

        // User loads with terms_agreed: false -> download must remain blocked and dialog closes.
        await env.setUserState({ loading: false, terms: false });
        assert.equal(env.downloads.length, 0, 'download must not proceed when terms_agreed is false');
        assert.equal(env.modal(), null);

        // Once terms_agreed becomes true, clicking download proceeds cleanly.
        await env.setUserState({ loading: false, terms: true });
        await env.click(buttons[0]);
        assert.equal(env.downloads.length, 1, 'download proceeds once terms_agreed === true is confirmed');
    });
});

test('guests can preview but must sign in before downloading; the notice has no agreement checkbox', async () => {
    await withPage({ guest: true }, async env => {
        await env.finish(); await env.click(downloadButtons(env.node)[0]);
        assert.ok(env.modal().textContent.includes(env.current.figurePrint.loginForDownload));
        assert.ok(env.modal().textContent.includes(env.current.figurePrintTerms.summary));
        assert.equal(env.modal().querySelector('input[type="checkbox"]'), null);
        assert.equal(env.modal().querySelector(`a[href="${env.terms.path}"]`).target, '_blank');
        assert.ok(env.requests.every(request => request.url.includes('/model-stock'))); assert.equal(env.downloads.length, 0);
        await env.cancel(); assert.equal(env.modal(), null); assert.equal(env.downloads.length, 0);
        assert.equal(env.stored.length, 0);
    });
});
for (const action of ['switchAccount', 'replaceSource']) {
    test(`${action} while the sign-in notice is open cancels the pending download`, async () => {
        await withPage({ guest: true }, async env => {
            await env.finish(); await env.click(downloadButtons(env.node)[0]); assert.ok(env.modal());
            await env[action](action === 'switchAccount' ? 'account-b' : undefined);
            assert.equal(env.modal(), null); assert.equal(env.downloads.length, 0);
        });
    });
    test(`${action} while the signed-in non-commercial notice is open cancels the pending download`, async () => {
        await withPage({}, async env => {
            await env.finish(); await env.click(downloadButtons(env.node)[0]); assert.ok(env.modal());
            await env[action](action === 'switchAccount' ? 'account-b' : undefined);
            assert.equal(env.modal(), null); assert.equal(env.downloads.length, 0); assert.equal(env.stored.length, 0);
        });
    });
}

const savedSticker = require('./fixtures/order-sticker.json');
const productionSource = { id: 'kit-a', order_id: 'order-a', model_type: 'Cute DIY Kit', skin_url: 'https://private.example.test/orders/order-a/kit-a.png?signature=fresh', sticker_snapshot: savedSticker };

for (const visibility of [true, false, null]) test(`production stickers preserve saved source visibility: ${visibility}`, async () => {
    await withPage({ search: '?order=order-a&item=kit-a', server: { production: {
        ...productionSource, sticker_snapshot: { ...savedSticker, source_is_public: visibility },
    } } }, async env => {
        await env.finish();
        assert.equal(env.generatedInfo[0].sourceIsPublic, visibility);
        assert.equal(env.generatedInfo[0].sourceUrl, savedSticker.source_url);
    });
});

test('head width changes rebuild downloadable assets while the physical kit keeps its standard scale', async () => {
    const server = { payment: { payment_enabled: true, figure_orders_enabled: true }, skins: { 'shared-skin': { data: publicSkin } } };
    await withPage({ empty: true, search: '?id=shared-skin', server }, async env => {
        await env.finish();
        const select = env.node.querySelector('select[name=headOuterScale]');
        assert.equal(select.labels[0].textContent, env.current.figurePrint.headOuterScale);
        assert.equal(select.value, '8.5');
        assert.equal(env.generatedScales.at(-1), 8.5 / 8);
        await React.act(async () => {
            select.value = '9';
            select.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        assert.equal(env.generatedScales.at(-1), 9 / 8);
        assert.ok(downloadButtons(env.node).every(button => !button.disabled));
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
        await env.click(env.button(env.current.figurePrint.restoreKitScale.replace('{scale}', '8.5 / 8')));
        assert.equal(select.value, '8.5');
        assert.equal(env.generatedScales.at(-1), 8.5 / 8);
        assert.ok(env.button(env.current.figurePrint.commission));
    });
});

test('production reloads the saved order image and exact sticker text even with a different UI language', async () => {
    await withPage({ search: '?order=order-a&item=kit-a', lang: 'zh', server: { production: productionSource } }, async env => {
        await env.finish();
        assert.deepEqual(env.imageRequests, [productionSource.skin_url]);
        assert.deepEqual(JSON.parse(JSON.stringify(env.generatedInfo[0])), {
            generatedModelType: 'cute10', brand: savedSticker.brand, modelName: savedSticker.model_name,
            name: savedSticker.skin_name, publisher: savedSticker.publisher_name, publisherId: savedSticker.publisher_id,
            sourceId: savedSticker.skin_id, sourceUrl: savedSticker.source_url,
            labels: { publisher: 'Published by', userId: 'User ID', source: 'Skin' },
        });
        assert.equal(env.node.querySelector('select').disabled, true);
        assert.equal(env.node.querySelector('select[name=headOuterScale]'), null);
        assert.equal(env.generatedScales.at(-1), 8.5 / 8);
        assert.equal(env.node.querySelector('input[type="file"]'), null, 'production orders never expose local PNG import');
        assert.equal(env.node.querySelector('a[href="/skin/edit"]'), null);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
        assert.ok(env.node.textContent.includes(savedSticker.skin_name));
        assert.equal(env.node.textContent.includes(savedSticker.publisher_name), false);
        await env.remount();
        assert.equal(env.requests.length, 2);
        assert.ok(env.requests.every(request => request.url === '/api/figure/orders/order-a/items/kit-a/production-source' && request.auth === 'required'));
    });
});

test('production failures do not fall back to a skin passed through navigation state', async () => {
    await withPage({ search: '?order=order-a&item=kit-a', server: { productionStatus: 409, production: productionSource } }, async env => {
        assert.ok(env.node.querySelector('[role="alert"]'));
        assert.equal(env.imageRequests.length, 0);
        assert.equal(env.generatedInfo.length, 0);
        env.server.productionStatus = 200;
        await env.click(env.button(env.current.figurePrint.retry));
        await env.finish();
        assert.deepEqual(env.imageRequests, [productionSource.skin_url]);
        await env.switchAccount(null);
        assert.ok(env.node.querySelector('[role="alert"]'));
        assert.equal(downloadButtons(env.node).length, 0);
    });
});

test('a shared skin parameter cannot override a production order or bypass its authorization', async () => {
    await withPage({ search: '?order=order-a&item=kit-a&id=shared-skin', server: { productionStatus: 403, skins: { 'shared-skin': { data: publicSkin } } } }, async env => {
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.productionSourceFailed);
        assert.ok(env.requests.every(request => request.url.endsWith('/production-source') && request.auth === 'required'));
        assert.equal(env.imageRequests.length, 0);
        assert.equal(env.generatedInfo.length, 0);
    });
});

for (const [reason, production] of [
    ['a different item', { ...productionSource, id: 'other-kit' }],
    ['incomplete sticker metadata', { ...productionSource, sticker_snapshot: { ...savedSticker, missing_fields: ['publisher_name'] } }],
]) test(`production cannot generate from ${reason}`, async () => {
    await withPage({ search: '?order=order-a&item=kit-a', server: { production } }, async env => {
        assert.ok(env.node.querySelector('[role="alert"]'));
        assert.equal(env.generatedInfo.length, 0);
        assert.equal(env.imageRequests.length, 0);
    });
});


for (const [price, label] of [[40, '$40 USD'], [42.5, '$42.50 USD']]) test(`FigureKitPrice displays the selected kit's catalog price ${label} for guests`, async () => {
    await withPage({ kitPrice: 'Cute DIY Kit', guest: true, server: { stock: [{ model_type: 'Older model', price: 60 }, { model_type: 'Cute DIY Kit', price }] } }, async env => {
        assert.equal(env.node.textContent, `· ${label}`);
        assert.equal(env.requests.find(request => request.url.includes('/model-stock')).auth, 'none');
    });
});

for (const [reason, server] of [
    ['request failure', { stockStatus: 500 }],
    ['missing model', { stock: [{ model_type: 'Older model', price: 60 }] }],
    ['invalid price', { stock: [{ model_type: 'Cute DIY Kit', price: -10 }] }],
]) test(`FigureKitPrice never invents a price on ${reason}`, async () => {
    await withPage({ kitPrice: 'Cute DIY Kit', server }, async env => {
        assert.equal(env.node.textContent, '');
    });
});


test('production retains cute7 geometry and filenames for a historical kit', async () => {
    const historical = { ...productionSource, sticker_snapshot: { ...savedSticker, model_name: 'CUTE-7cm' } };
    await withPage({ search: '?order=order-a&item=kit-a', server: { production: historical } }, async env => {
        await env.finish();
        assert.equal(env.generatedInfo[0].generatedModelType, 'cute7');
        assert.equal(env.node.querySelector('select').value, 'cute7');
        assert.equal(env.node.querySelector('select').selectedOptions[0].textContent, 'CUTE-7cm');
    });
});

test('non-pro users see the Pro support prompt only after downloading and can dismiss it', async () => {
    await withPage({ isPro: false }, async env => {
        assert.equal(env.node.querySelector('a[href="/pro"]'), null);
        await env.finish();
        assert.equal(env.node.querySelector('a[href="/pro"]'), null);
        await env.click(downloadButtons(env.node)[0]);
        assert.equal(env.node.querySelector('a[href="/pro"]'), null, 'Pro support prompt waits until download is confirmed');
        await env.confirmDownload();
        assert.equal(env.downloads.length, 1);
        const proLink = env.node.querySelector('a[href="/pro"]');
        assert.ok(proLink, 'Pro support link should be present for non-pro user');
        assert.equal(proLink.textContent, env.current.figurePrint.proSupportAction);
        assert.ok(env.node.textContent.includes(env.current.figurePrint.proSupportPrompt));

        const dismissBtn = env.node.querySelector(`button[aria-label="${env.current.figurePrint.dismissProPrompt}"]`);
        assert.ok(dismissBtn, 'Dismiss button should be present');
        await env.click(dismissBtn);
        assert.equal(env.node.querySelector('a[href="/pro"]'), null, 'Prompt should be dismissed');
        await env.click(downloadButtons(env.node)[1]);
        await env.confirmDownload();
        assert.equal(env.node.querySelector('a[href="/pro"]'), null, 'Further downloads should keep the prompt dismissed');
    });
});

test('guests do not see the Pro support prompt before completing a download', async () => {
    await withPage({ guest: true }, async env => {
        await env.finish();
        await env.click(downloadButtons(env.node)[0]);
        assert.equal(env.downloads.length, 0);
        assert.equal(env.node.querySelector('a[href="/pro"]'), null);
        assert.ok(!env.node.textContent.includes(env.current.figurePrint.proSupportPrompt));
    });
});

test('Pro members do not see the Pro support prompt banner', async () => {
    await withPage({ isPro: true }, async env => {
        await env.finish();
        await env.click(downloadButtons(env.node)[0]);
        await env.confirmDownload();
        assert.equal(env.downloads.length, 1);
        assert.equal(env.node.querySelector('a[href="/pro"]'), null, 'Pro support link should NOT be present for Pro member');
        assert.ok(!env.node.textContent.includes(env.current.figurePrint.proSupportPrompt));
    });
});

test('production orders do not display the Pro support banner', async () => {
    await withPage({ search: '?order=order-a&item=kit-a', isPro: false, server: { production: productionSource } }, async env => {
        await env.finish();
        await env.click(downloadButtons(env.node)[0]);
        await env.confirmDownload();
        assert.equal(env.downloads.length, 1);
        assert.equal(env.node.querySelector('a[href="/pro"]'), null, 'Pro support link should NOT be present in production order view');
    });
});

test('production orders do not display choose from collection link', async () => {
    await withPage({ search: '?order=order-a&item=kit-a', server: { production: productionSource } }, async env => {
        await env.finish();
        assert.equal(env.node.querySelector('header a[href="/skin/collection"]'), null);
    });
});


test('FigureKitPrice shows the original price, discounted price and offer', async () => {
    await withPage({ kitPrice: 'Cute DIY Kit', guest: true, server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, discounted_price: 15, global_discount_bps: 5000 }] } }, async env => {
        assert.equal(env.node.querySelector('del').textContent, '$30');
        assert.ok(env.node.textContent.includes('$15'));
        assert.ok(env.node.textContent.includes(env.current.figureDiscount.badge.replace('{percent}', '50')));
    });
});

test('3D print page header keeps purchase button non-clickable with Coming Soon reason even when catalog stock has discounts', async () => {
    await withPage({ guest: true, server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, discounted_price: 15, global_discount_bps: 5000 }] } }, async env => {
        await env.finish();
        await assertComingSoonCommission(env);
        assert.equal(env.requests.some(request => request.url.includes('/model-stock')), false);
    });
});

for (const lang of ['en', 'zh']) test(`${lang}: the modal badge follows the saved global discount and hides when disabled`, async () => {
    await withPage({ lang, badge: true, guest: true, server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, discounted_price: 15, global_discount_bps: 5000 }] } }, async env => {
        assert.equal(env.node.textContent, env.current.figureDiscount.badge.replace('{percent}', '50'));
        env.server.stock = [{ ...env.server.stock[0], global_discount_bps: 2550 }];
        await React.act(async () => window.dispatchEvent(new window.Event('figure-pricing-updated')));
        assert.equal(env.node.textContent, env.current.figureDiscount.badge.replace('{percent}', '25.5'));
        env.server.stock = [{ ...env.server.stock[0], global_discount_bps: 0 }];
        await React.act(async () => window.dispatchEvent(new window.Event('focus')));
        assert.equal(env.node.textContent, '');
    });
});

test('switching between all three models updates metadata and keeps paused commissioning disabled', async () => {
    const source = { id: 'skin123', name: 'Test skin', publisher: 'Sample maker', publisherId: 'maker456', parentId: '', publicLicense: '' };
    await withPage({ source }, async env => {
        await env.finish();
        const select = env.node.querySelector('select');
        assert.ok(select);
        assert.deepEqual(Array.from(select.options, opt => [opt.value, opt.textContent]), [
            ['cute10', 'CUTE-10cm'],
            ['standard', 'STD-10cm'],
            ['std13cm', 'STD-13cm'],
        ]);
        assert.equal(select.value, 'cute10');
        await assertComingSoonCommission(env);
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'cute10');
        assert.equal(env.generatedInfo.at(-1).modelName, 'CUTE-10cm');

        const nativeValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
        for (const [id, name] of [['standard', 'STD-10cm'], ['std13cm', 'STD-13cm'], ['cute10', 'CUTE-10cm']]) {
            await React.act(async () => {
                nativeValueSetter.call(select, id);
                select.dispatchEvent(new window.Event('change', { bubbles: true }));
            });
            assert.equal(select.value, id);
            await assertComingSoonCommission(env);
            assert.equal(env.generatedInfo.at(-1).generatedModelType, id);
            assert.equal(env.generatedInfo.at(-1).modelName, name);
        }
    });
});

test('query model=standard selects STD-10cm on load and syncs model changes, while model=cute10 selects CUTE-10cm', async () => {
    await withPage({ guest: true, empty: true, search: '?id=shared-skin&model=standard', server: { skins: { 'shared-skin': { data: publicSkin } } } }, async env => {
        await env.finish();
        const select = env.node.querySelector('select');
        assert.equal(select.value, 'standard');
        await assertComingSoonCommission(env);
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'standard');
        assert.equal(env.generatedInfo.at(-1).modelName, 'STD-10cm');

        await env.remount();
        assert.equal(env.node.querySelector('select').value, 'standard');
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'standard');

        const nativeValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
        await React.act(async () => {
            const currentSelect = env.node.querySelector('select');
            nativeValueSetter.call(currentSelect, 'cute10');
            currentSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        assert.equal(env.node.querySelector('select').value, 'cute10');
        await assertComingSoonCommission(env);
        assert.deepEqual(JSON.parse(JSON.stringify(env.navigations.at(-1))), [{ search: '?id=shared-skin&model=cute10' }, { replace: true, state: null }]);

        await env.navigate('?id=shared-skin&model=cute10');
        assert.equal(env.node.querySelector('select').value, 'cute10');
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'cute10');
        assert.equal(env.generatedInfo.at(-1).modelName, 'CUTE-10cm');

        await env.navigate('?id=shared-skin&model=standard');
        assert.equal(env.node.querySelector('select').value, 'standard');
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'standard');
    });
});

test('STD-13cm shares the selected skin and names all downloads without enabling physical orders', async () => {
    const server = { payment: { payment_enabled: true, figure_orders_enabled: true }, skins: { 'shared-skin': { data: publicSkin } } };
    await withPage({ empty: true, search: '?id=shared-skin&model=standard', server }, async env => {
        await env.finish();
        await React.act(async () => {
            const select = env.node.querySelector('select');
            select.value = 'std13cm';
            select.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        const query = '?id=shared-skin&model=std13cm';
        assert.equal(env.navigations.at(-1)[0].search, query);
        await env.navigate(query);
        await env.remount();
        assert.equal(env.node.querySelector('select').value, 'std13cm');
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'std13cm');
        assert.equal(env.generatedInfo.at(-1).modelName, 'STD-13cm');
        assert.equal(env.generatedInfo.at(-1).sourceId, 'shared-skin');
        await assertComingSoonCommission(env);
        assert.equal(env.requests.some(r => r.url.includes('/model-stock')), false);

        const buttons = downloadButtons(env.node);
        for (const button of [buttons[0], ...buttons.slice(-2)]) {
            await env.click(button);
            if (env.modal()) await env.confirmDownload();
        }
        assert.deepEqual(env.downloads.map(([, name]) => name), [
            'std13cm_head.stl', 'std13cm_sticker_cut_A4.svg', 'std13cm_sticker_A4.png',
        ]);
        await env.importFile(makePngFile(64, 32));
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'std13cm');
        assert.equal(env.generatedInfo.at(-1).sourceId, '');
        assert.ok(downloadButtons(env.node).every(button => button.disabled));
    });
});

for (const model of ['standard', 'std13cm']) test(`query model=${model} cannot override a historical cute7 production order`, async () => {
    const legacy = { ...productionSource, sticker_snapshot: { ...productionSource.sticker_snapshot, model_name: 'CUTE-7cm' } };
    await withPage({ search: `?order=order-a&item=kit-a&model=${model}`, server: { production: legacy } }, async env => {
        await env.finish();
        assert.equal(env.node.querySelector('select').value, 'cute7');
        assert.equal(env.node.querySelector('select').disabled, true);
        assert.equal(env.generatedInfo.at(-1).generatedModelType, 'cute7');
    });
});

test('MCModal builds new-tab STD-10cm links in plane/voxel modes and CUTE-10cm links in cute mode without router state', async () => {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    let closedCount = 0;
    let latestPreviewProps = null;
    const modalBundle = await build({
        entryPoints: [path.resolve(__dirname, '../src/components/MCModal.tsx')],
        bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'],
        plugins: [{ name: 'mcmodal-boundaries', setup(build) {
            build.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|\/mcmodal\/useSkinDetails$|\/hooks\/(?:useCurrentUser|useAuthSession)$|(?:^\.\/|\/components\/)(?:MCModalSidebar|MCModalPreview|MCModalDropdown|Skin2DImg|SkinAvatarImage|GoogleSignInButton|LoadingPlaceholder|utils)$|\/utils\/(?:alert|api|date)$/ },
                args => ({ path: args.path, external: true }));
        } }],
    });
    const module = { exports: {} };
    const langBundle = await build({
        entryPoints: [path.resolve(__dirname, '../src/constants/locales/en.ts')],
        bundle: true, write: false, platform: 'node', format: 'cjs',
    });
    const langMod = { exports: {} };
    vm.runInNewContext(langBundle.outputFiles[0].text, { module: langMod, exports: langMod.exports });
    vm.runInNewContext(modalBundle.outputFiles[0].text, {
        module, exports: module.exports, console, document, URLSearchParams,
        window: dom.window, localStorage: dom.window.localStorage,
        Image: class { set src(_v) {} },
        require(name) {
            if (name === 'framer-motion') return {
                AnimatePresence: ({ children }) => children,
                motion: new Proxy({}, { get: () => ({ children, ...props }) => React.createElement('div', props, children) }),
            };
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.endsWith('/mcmodal/useSkinDetails')) return {
                useSkinDetails: (initialItem, initialTextureUrl) => ({
                    item: initialItem, setItem() {}, textureUrl: initialTextureUrl, setTextureUrl() {},
                    isLoadingDetails: false, parentItem: null, isParentDeleted: false, isNotFound: false,
                    derivedCount: 0, relatedCollectionsCount: 0, setRelatedCollectionsCount() {}, loadDetails: async () => {},
                }),
            };
            if (name.endsWith('/hooks/useCurrentUser')) return { useCurrentUser: () => ({ user: null }) };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => null };
            if (name.endsWith('/MCModalPreview')) return {
                MCModalPreview: props => {
                    latestPreviewProps = props;
                    return React.createElement('div', null,
                        React.createElement('a', { 'data-testid': 'print-link', href: props.printHref, target: '_blank', rel: 'noopener noreferrer' }, '3D PRINT'),
                        React.createElement('a', { 'data-testid': 'origami-link', href: props.origamiHref, target: '_blank', rel: 'noopener noreferrer' }, 'ORIGAMI'),
                    );
                },
            };
            if (name.endsWith('/MCModalSidebar')) return { MCModalSidebar: () => null };
            if (name.endsWith('/MCModalDropdown')) return { MCModalDropdown: () => null };
            if (name.endsWith('/Skin2DImg')) return { Skin2DImg: () => null };
            if (name.endsWith('/SkinAvatarImage')) return { SkinAvatarImage: () => null };
            if (name.endsWith('/GoogleSignInButton')) return { GoogleSignInButton: () => null };
            if (name.endsWith('/LoadingPlaceholder')) return { LoadingSpinner: () => null };
            if (name.endsWith('/utils')) return { Skin2D: () => null, isSlim: () => false, convertSkinLayout: async x => x };
            if (name.endsWith('/utils/alert')) return { showError() {} };
            if (name.endsWith('/utils/api')) return { apiFetch: async () => ({ ok: false, json: async () => ({}) }), apiResponseJson: r => r.json() };
            if (name.endsWith('/utils/date')) return { formatDate: () => '' };
            return require(name);
        },
    });
    const root = createRoot(document.getElementById('root'));
    try {
        await React.act(async () => {
            root.render(React.createElement(module.exports.MCModal, {
                item: publicSkin,
                textureUrl: publicSkin.result,
                closeModal: () => { closedCount += 1; },
                current: langMod.exports.default,
                embedded: true,
            }));
        });
        assert.equal(latestPreviewProps.mode, 'cute');
        assert.equal(latestPreviewProps.printHref, '/figure/3dprint?id=shared-skin&model=cute10');
        assert.equal(latestPreviewProps.origamiHref, '/figure/origami?id=shared-skin&model=paper-cute-10cm');

        await React.act(async () => { latestPreviewProps.setMode('plane'); });
        assert.equal(latestPreviewProps.mode, 'plane');
        assert.equal(latestPreviewProps.printHref, '/figure/3dprint?id=shared-skin&model=standard');
        assert.equal(latestPreviewProps.origamiHref, '/figure/origami?id=shared-skin&model=paper-std-10cm');

        await React.act(async () => { latestPreviewProps.setMode('voxel'); });
        assert.equal(latestPreviewProps.mode, 'voxel');
        assert.equal(latestPreviewProps.printHref, '/figure/3dprint?id=shared-skin&model=standard');
        assert.equal(latestPreviewProps.origamiHref, '/figure/origami?id=shared-skin&model=paper-std-10cm');

        await React.act(async () => { latestPreviewProps.setMode('cute'); });
        assert.equal(latestPreviewProps.printHref, '/figure/3dprint?id=shared-skin&model=cute10');
        assert.equal(latestPreviewProps.origamiHref, '/figure/origami?id=shared-skin&model=paper-cute-10cm');
        assert.equal(closedCount, 0);
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

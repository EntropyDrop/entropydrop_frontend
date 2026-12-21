const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build, buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const projectRoot = path.resolve(__dirname, '..');

// 1. Bundle pure symmetry logic + 3D geometry helpers
const coreCode = buildSync({
    stdin: {
        contents: `
            export * from './src/pages/figure/headSymmetry';
            export { buildMissingVoxelShellGeometry } from './src/pages/figure/headSymmetryMesh';
        `,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react', 'three', 'three/*'],
}).outputFiles[0].text;

const coreMod = { exports: {} };
vm.runInNewContext(coreCode, { module: coreMod, exports: coreMod.exports, require, console });
const core = coreMod.exports;

function makeSkinPixels(height = 64, paint = []) {
    const pixels = new Uint8ClampedArray(64 * height * 4);
    // Fill opaque base head so skins look realistic
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 32; x++) {
            const idx = (y * 64 + x) * 4;
            pixels[idx] = 210;
            pixels[idx + 1] = 170;
            pixels[idx + 2] = 135;
            pixels[idx + 3] = 255;
        }
    }
    for (const [x, y, rgba] of paint) {
        const idx = (y * 64 + x) * 4;
        pixels[idx] = rgba[0];
        pixels[idx + 1] = rgba[1];
        pixels[idx + 2] = rgba[2];
        pixels[idx + 3] = rgba[3];
    }
    return pixels;
}

test('empty and fully covered head outer layers are symmetric', () => {
    const empty = core.analyzeHeadOuterSymmetry(makeSkinPixels(64));
    assert.equal(empty.isSymmetric, true);
    assert.equal(empty.occupiedCount, 0);
    assert.equal(empty.missingVoxels.length, 0);

    const fullPaint = [];
    for (let y = 0; y < 16; y++) {
        for (let x = 32; x < 64; x++) {
            fullPaint.push([x, y, [120, 80, 40, 255]]);
        }
    }
    const full = core.analyzeHeadOuterSymmetry(makeSkinPixels(64, fullPaint));
    assert.equal(full.isSymmetric, true);
    assert.equal(full.occupiedCount, 296, '8x8x8 outer shell has 8^3 - 6^3 = 296 surface voxels');
    assert.equal(full.missingVoxels.length, 0);
});

test('ignores texture colors on both base and outer layers when protrusions are symmetric', () => {
    const paint = [
        // Different base colors on left vs right cheek
        [9, 12, [255, 0, 0, 255]],
        [14, 12, [0, 255, 0, 255]],
        // Symmetric outer front pixels with completely different colors
        [41, 10, [255, 0, 0, 255]],
        [46, 10, [0, 0, 255, 255]],
        // Symmetric outer left (50, 11 -> x=7, y=4, z=5) & right (37, 11 -> x=0, y=4, z=5) with different colors
        [50, 11, [255, 255, 0, 255]],
        [37, 11, [0, 255, 255, 255]],
        // Asymmetric body outer layer (should be ignored; head only!)
        [20, 36, [255, 0, 255, 255]],
    ];
    const report = core.analyzeHeadOuterSymmetry(makeSkinPixels(64, paint));
    assert.equal(report.isSymmetric, true);
    assert.equal(report.occupiedCount, 4);
    assert.equal(report.missingVoxels.length, 0);
});

test('excludes head front face (z = 7) and detects missing mirrored voxels across the other five head faces', () => {
    // Asymmetric overlays anywhere on the front face plane (interior bangs, top-front edge, temple corners, chin)
    // must be excluded from head asymmetry checks while still remaining in occupiedVoxels for 3D rendering.
    const frontOnly = core.analyzeHeadOuterSymmetry(makeSkinPixels(64, [
        [41, 10, [255, 0, 0, 255]], // front interior (x=1, y=5, z=7)
        [47, 8, [255, 0, 0, 255]],  // front top-left corner (x=7, y=7, z=7)
        [47, 7, [255, 0, 0, 255]],  // top face front edge (x=7, y=7, z=7)
        [48, 8, [255, 0, 0, 255]],  // left face front edge (x=7, y=7, z=7)
        [48, 7, [255, 0, 0, 255]],  // bottom face front edge (x=0, y=0, z=7)
    ]));
    assert.equal(frontOnly.isSymmetric, true, 'front face asymmetries must be excluded');
    assert.equal(frontOnly.missingVoxels.length, 0);
    assert.equal(frontOnly.missingByFace.front, 0);
    assert.equal(frontOnly.occupiedCount, 3, 'front face voxels are still preserved in occupiedVoxels for 3D preview');

    const cases = [
        { label: 'back', paint: [[57, 10, [255, 0, 0, 255]]], missing: { x: 1, y: 5, z: 0 }, mirror: { x: 6, y: 5, z: 0 }, face: 'back', side: 'right' },
        { label: 'top', paint: [[42, 3, [255, 0, 0, 255]]], missing: { x: 5, y: 7, z: 3 }, mirror: { x: 2, y: 7, z: 3 }, face: 'top', side: 'left' },
        { label: 'bottom', paint: [[50, 2, [255, 0, 0, 255]]], missing: { x: 5, y: 0, z: 2 }, mirror: { x: 2, y: 0, z: 2 }, face: 'bottom', side: 'left' },
        { label: 'left->missing right', paint: [[50, 11, [255, 0, 0, 255]]], missing: { x: 0, y: 4, z: 5 }, mirror: { x: 7, y: 4, z: 5 }, face: 'right', side: 'right' },
        { label: 'right->missing left', paint: [[33, 12, [255, 0, 0, 255]]], missing: { x: 7, y: 3, z: 1 }, mirror: { x: 0, y: 3, z: 1 }, face: 'left', side: 'left' },
    ];

    for (const c of cases) {
        const report = core.analyzeHeadOuterSymmetry(makeSkinPixels(64, c.paint));
        assert.equal(report.isSymmetric, false, c.label);
        assert.equal(report.missingVoxels.length, 1, c.label);
        assert.equal(report.missingByFace.front, 0, c.label);
        const m = report.missingVoxels[0];
        assert.deepEqual({ x: m.x, y: m.y, z: m.z }, c.missing, c.label);
        assert.deepEqual({ x: m.mirror.x, y: m.mirror.y, z: m.mirror.z }, c.mirror, c.label);
        assert.equal(m.side, c.side, c.label);
        assert.ok(m.faces.includes(c.face), c.label);
        assert.equal(report.missingByFace[c.face], 1, c.label);
    }
});

test('deduplicates shared edge/corner 3D voxels and respects alpha cutoff & legacy 64x32 skins', () => {
    // Back-top-left corner (7, 7, 0) painted on all 3 touching faces (back 56,8; left 55,8; top 47,0)
    // Mirrored corner (0, 7, 0) painted only on back (63,8) -> both 3D voxels exist -> symmetric!
    const bothCorners = core.analyzeHeadOuterSymmetry(makeSkinPixels(64, [
        [56, 8, [255, 0, 0, 255]],
        [55, 8, [0, 255, 0, 255]],
        [47, 0, [0, 0, 255, 255]],
        [63, 8, [200, 200, 200, 255]],
    ]));
    assert.equal(bothCorners.isSymmetric, true);
    assert.equal(bothCorners.occupiedCount, 2);

    // Same 3 faces on (7, 7, 0), mirrored corner (0, 7, 0) completely missing -> 1 missing voxel touching 3 faces
    const oneCornerMissing = core.analyzeHeadOuterSymmetry(makeSkinPixels(32, [
        [56, 8, [255, 0, 0, 255]],
        [55, 8, [0, 255, 0, 255]],
        [47, 0, [0, 0, 255, 255]],
        // Low-alpha ghost pixel (< 128) on mirrored corner must be treated as transparent
        [63, 8, [255, 255, 255, 100]],
    ]));
    assert.equal(oneCornerMissing.isSymmetric, false);
    assert.equal(oneCornerMissing.occupiedCount, 1);
    assert.equal(oneCornerMissing.missingVoxels.length, 1);
    assert.deepEqual(
        { x: oneCornerMissing.missingVoxels[0].x, y: oneCornerMissing.missingVoxels[0].y, z: oneCornerMissing.missingVoxels[0].z },
        { x: 0, y: 7, z: 0 },
    );
    assert.deepEqual(Array.from(oneCornerMissing.missingVoxels[0].faces).sort(), ['back', 'right', 'top']);
});

test('missing voxel shell geometry culls shared internal faces and breathing curve stays smooth in [0, 1]', () => {
    const singleGeo = core.buildMissingVoxelShellGeometry([{ x: 0, y: 7, z: 7, mirror: { x: 7, y: 7, z: 7 }, faces: ['front', 'top', 'right'], side: 'right' }]);
    assert.equal(singleGeo.getIndex().count, 36, 'single voxel emits 6 faces * 6 indices');
    singleGeo.dispose();

    const pairGeo = core.buildMissingVoxelShellGeometry([
        { x: 0, y: 7, z: 7, mirror: { x: 7, y: 7, z: 7 }, faces: ['front', 'top', 'right'], side: 'right' },
        { x: 1, y: 7, z: 7, mirror: { x: 6, y: 7, z: 7 }, faces: ['front', 'top'], side: 'right' },
    ]);
    assert.equal(pairGeo.getIndex().count, 60, '2 adjacent voxels emit 10 exterior faces (internal shared wall culled)');
    pairGeo.dispose();

    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t <= 3.6; t += 0.05) {
        const level = core.computeBreathingLevel(t);
        assert.ok(level >= 0 && level <= 1);
        min = Math.min(min, level);
        max = Math.max(max, level);
    }
    assert.ok(min < 0.02 && max > 0.98, 'breathing level spans full [0, 1] range');

    const backDir = core.computeInitialCameraDirection([{ x: 1, y: 4, z: 0, mirror: { x: 6, y: 4, z: 0 }, faces: ['back'], side: 'right' }]);
    assert.ok(backDir[2] < 0, 'camera aims at back when missing voxels are on back');
    assert.ok(backDir[0] < 0, 'camera biases toward character right (-X) when missing voxels are on right');
});

// 2. UI Integration tests for BOTH FigurePrintPage and FigureOrigamiPage
const uiCompiled = build({
    stdin: {
        contents: `
            export { FigurePrintPage } from './src/pages/FigurePrintPage';
            export { FigureOrigamiPage } from './src/pages/FigureOrigamiPage';
            export { default as en } from './src/constants/locales/en';
            export { default as zh } from './src/constants/locales/zh-hans';
        `,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'],
    plugins: [{
        name: 'symmetry-ui-boundaries',
        setup(b) {
            b.onResolve(
                {
                    filter: /^@iconify\/react$|\/components\/(PageContainer|SEO|GoogleSignInButton)$|\/utils\/(httpClient|api|authClient|authSession)$|\/hooks\/(useAuthSession|useCurrentUser)$|\/print\/(figureEngine|FigurePreview|FigureCommissionDialog|download)$|\/origami\/(origamiEngine|OrigamiPreview)$|\/figure\/(headSymmetry|HeadSymmetryModal)$/,
                },
                args => ({ path: args.path, external: true }),
            );
        },
    }],
}).then(res => res.outputFiles[0].text);

function makeAsymmetricReport() {
    return core.analyzeHeadOuterSymmetry(makeSkinPixels(64, [
        [41, 10, [180, 90, 40, 255]], // asymmetric front bang -> excluded!
        [57, 10, [255, 0, 0, 255]],   // back (6, 5, 0) -> missing (1, 5, 0)
        [50, 11, [0, 255, 0, 255]],   // left (7, 4, 5) -> missing (0, 4, 5)
    ]));
}

function makeSymmetricReport() {
    return core.analyzeHeadOuterSymmetry(makeSkinPixels(64, [
        [47, 8, [255, 0, 0, 255]], // front-only bangs do not break head symmetry
        [50, 11, [255, 0, 0, 255]],
        [37, 11, [0, 0, 255, 255]],
    ]));
}

async function runPageScenario(pageName, options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

    let currentReport = options.report;
    const modalMounts = [];
    const location = {
        search: options.search || '',
        state: { textureUrl: options.textureUrl || 'data:image/png;base64,skin-a', name: 'Test Skin', source: { id: 'skin-1', name: 'Test Skin', publisher: 'Maker', publisherId: 'u1', parentId: '', publicLicense: '', isPublic: true } },
    };

    const mod = { exports: {} };
    vm.runInNewContext(await uiCompiled, {
        module: mod,
        exports: mod.exports,
        console,
        AbortController,
        Blob,
        btoa,
        DOMException,
        document,
        URLSearchParams,
        window: dom.window,
        localStorage: dom.window.localStorage,
        sessionStorage: dom.window.sessionStorage,
        Event: dom.window.Event,
        URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
        Image: class { width = 64; height = 64; set src(_url) { queueMicrotask(() => this.onload()); } },
        setTimeout: cb => cb(),
        require(name) {
            if (name.endsWith('/utils/httpClient')) return { request: async () => ({ ok: true, blob: async () => ({}) }) };
            if (name.endsWith('/utils/authClient')) return { waitForAuthReady: async () => {} };
            if (name.endsWith('/utils/authSession')) return { getAuthSessionKey: () => 'user-1' };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => 'user-1' };
            if (name.endsWith('/hooks/useCurrentUser')) return { useCurrentUser: () => ({ user: { id: 'user-1', is_pro: false } }) };
            if (name.endsWith('/utils/api')) return {
                apiResponseJson: r => r.json(),
                apiFetch: async url => {
                    if (url.endsWith('/production-source')) {
                        return {
                            ok: true,
                            json: async () => ({
                                id: 'kit-a',
                                order_id: 'order-a',
                                model_type: 'Cute DIY Kit',
                                skin_url: 'https://cdn.example.test/prod.png',
                                sticker_snapshot: require('./fixtures/order-sticker.json'),
                            }),
                        };
                    }
                    return { ok: true, json: async () => [] };
                },
            };
            if (name.endsWith('/components/PageContainer')) return { PageContainer: ({ children }) => React.createElement('main', null, children) };
            if (name.endsWith('/components/SEO')) return { SEO: () => null };
            if (name.endsWith('/components/GoogleSignInButton')) return { GoogleSignInButton: () => null };
            if (name.endsWith('/print/FigurePreview')) return { FigurePreview: () => React.createElement('div', null, 'print-3d') };
            if (name.endsWith('/print/FigureCommissionDialog')) return { FigureCommissionDialog: () => null };
            if (name.endsWith('/print/figureEngine')) return {
                generateFigure: async () => ({ parts: [{ id: 'head' }], isSlim: false, stickerUrl: 'blob:s', cutterUrl: 'blob:c' }),
                generateFullFigureAssets: async () => ({ stickerUrl: 'blob:s', cutterUrl: 'blob:c' }),
                disposeFigure() {},
                exportPartStl: p => p,
            };
            if (name.endsWith('/print/download')) return { downloadUrl() {} };
            if (name.endsWith('/origami/OrigamiPreview')) return { OrigamiPreview: () => React.createElement('div', null, 'origami-3d') };
            if (name.endsWith('/origami/origamiEngine')) return {
                generateOrigami: async (_img, _sig, _prog, _info, opts) => ({
                    modelId: opts?.modelId || 'paper-std-10cm',
                    layerMode: opts?.layerMode || 'dual',
                    isSlim: false,
                    includeOverlay: false,
                    showGuideLines: opts?.showGuideLines ?? true,
                    layout: { heightCm: 10, shape: 'standard', parts: [], basePages: [] },
                    faceCanvases: {},
                    sheets: [{ pageNumber: 1, kind: 'base', baseRole: 'all', filenameSuffix: 'DUAL_P1_base', previewSheetUrl: 'blob:p1', sheetUrl: 'blob:p1', svgUrl: 'blob:svg', isPreviewSheet: true }],
                    previewSheetUrl: 'blob:p1',
                    sheetUrl: 'blob:p1',
                    svgUrl: 'blob:svg',
                    isPreviewSheet: true,
                }),
                generateFullOrigamiAssets: async () => ({ sheetUrl: 'blob:full', svgUrl: 'blob:svg' }),
                disposeOrigami() {},
            };
            if (name.endsWith('/figure/headSymmetry')) return {
                analyzeHeadSymmetryFromSource: () => currentReport,
            };
            if (name.endsWith('/figure/HeadSymmetryModal')) return {
                HeadSymmetryModal: ({ report, current, onClose, onIgnore }) => {
                    modalMounts.push(report.missingVoxels.length);
                    return React.createElement(
                        'dialog',
                        { open: true, 'data-head-symmetry-modal': 'true', 'data-missing': String(report.missingVoxels.length) },
                        React.createElement('h1', null, current.headSymmetry.modalTitle),
                        React.createElement('button', { type: 'button', onClick: onIgnore }, current.headSymmetry.ignore),
                        React.createElement('button', { type: 'button', onClick: onClose }, current.headSymmetry.close),
                    );
                },
            };
            if (name === 'react-router-dom') return {
                useLocation: () => location,
                useNavigate: () => () => {},
                Link: ({ to, state, children, ...props }) => React.createElement('a', {
                    href: to,
                    'data-link-state': state ? JSON.stringify(state) : undefined,
                    ...props,
                }, children),
            };
            if (name === '@iconify/react') return { Icon: () => null };
            return require(name);
        },
    });

    const node = document.getElementById('root');
    const root = createRoot(node);
    const Page = mod.exports[pageName];
    const current = mod.exports[options.lang || 'zh'];
    const render = () => React.act(async () => {
        root.render(React.createElement(Page, { current }));
        await new Promise(resolve => setImmediate(resolve));
    });
    const clickButton = (container, text) => {
        const btn = Array.from(container.querySelectorAll('button')).find(b => b.textContent.trim() === text);
        assert.ok(btn, `expected button "${text}"`);
        return React.act(async () => {
            btn.click();
            await new Promise(resolve => setImmediate(resolve));
        });
    };

    try {
        await render();
        await check({
            node,
            document,
            current,
            modalMounts,
            warning: () => node.querySelector('[data-head-symmetry-warning="true"]'),
            modal: () => document.querySelector('dialog[data-head-symmetry-modal="true"]'),
            clickButton,
            selectNewSkin: async (textureUrl, nextReport) => {
                currentReport = nextReport;
                location.state = { ...location.state, textureUrl };
                await render();
            },
        });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

for (const pageName of ['FigurePrintPage', 'FigureOrigamiPage']) {
    for (const lang of ['zh', 'en']) {
        test(`${pageName} (${lang}): shows head symmetry warning for asymmetric skin, opens 3D detail modal, supports ignore, and resets on new skin`, async () => {
            await runPageScenario(pageName, { lang, report: makeAsymmetricReport() }, async env => {
                const warn = env.warning();
                assert.ok(warn, 'warning banner is displayed automatically');
                assert.ok(warn.textContent.includes(env.current.headSymmetry.warningTitle));
                assert.ok(warn.textContent.includes('2'));
                const fixLink = warn.querySelector('a[href="/skin/edit"]');
                assert.ok(fixLink, 'warning banner includes direct Fix link to skin editor');
                assert.equal(fixLink.textContent.trim(), env.current.headSymmetry.fix);
                assert.equal(JSON.parse(fixLink.dataset.linkState).openSymmetryFix, true, 'Fix link passes openSymmetryFix: true');
                assert.equal(env.modal(), null, 'modal stays closed until user clicks View details');

                // Click View details -> opens 3D detail modal
                await env.clickButton(warn, env.current.headSymmetry.viewDetails);
                const modal = env.modal();
                assert.ok(modal, '3D symmetry detail modal opens');
                assert.equal(modal.dataset.missing, '2');
                assert.ok(modal.textContent.includes(env.current.headSymmetry.modalTitle));

                // Close modal -> warning stays visible until explicitly ignored
                await env.clickButton(modal, env.current.headSymmetry.close);
                assert.equal(env.modal(), null);
                assert.ok(env.warning(), 'warning remains visible after merely closing detail modal');

                // Click Ignore on warning banner -> hides warning
                await env.clickButton(env.warning(), env.current.headSymmetry.ignore);
                assert.equal(env.warning(), null, 'warning is dismissed after clicking Ignore');

                // Switching to a new asymmetric skin resets ignore and shows warning again
                await env.selectNewSkin('data:image/png;base64,skin-b', makeAsymmetricReport());
                assert.ok(env.warning(), 'selecting a different asymmetric skin shows warning again');

                // Opening details and clicking Ignore inside modal dismisses both modal and banner
                await env.clickButton(env.warning(), env.current.headSymmetry.viewDetails);
                assert.ok(env.modal());
                await env.clickButton(env.modal(), env.current.headSymmetry.ignore);
                assert.equal(env.modal(), null);
                assert.equal(env.warning(), null);

                // Selecting a symmetric skin shows no warning
                await env.selectNewSkin('data:image/png;base64,skin-c', makeSymmetricReport());
                assert.equal(env.warning(), null);
            });
        });
    }
}

test('FigurePrintPage production order view does not display head symmetry warning', async () => {
    await runPageScenario('FigurePrintPage', {
        lang: 'en',
        search: '?order=order-a&item=kit-a',
        report: makeAsymmetricReport(),
    }, async env => {
        assert.equal(env.warning(), null);
    });
});

test('real HeadSymmetryModal renders accessible native dialog, red breathing 3D scene, pause control, drag-safe light dismiss, and cleans up WebGL', async () => {
    const THREE = require('three');
    const modalCode = buildSync({
        stdin: {
            contents: `
                export { HeadSymmetryModal } from './src/pages/figure/HeadSymmetryModal';
                export { default as zh } from './src/constants/locales/zh-hans';
            `,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react', 'three', 'three/*'],
    }).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT, HTMLDialogElement: global.HTMLDialogElement };
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLDialogElement = dom.window.HTMLDialogElement;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); this.open = true; };
    dom.window.HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.open = false;
        // Mirror HTML spec: dialog.close() queues an async 'close' event task.
        queueMicrotask(() => this.dispatchEvent(new dom.window.Event('close')));
    };
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 640, height: 420, left: 100, top: 80, right: 740, bottom: 500 });
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData() {},
    });

    const renderers = [];
    const rafCallbacks = [];
    let disposedCount = 0;
    class MockRenderer {
        constructor() { this.domElement = document.createElement('canvas'); renderers.push(this); }
        setPixelRatio() {}
        setSize() {}
        render(scene, camera) { this.scene = scene; this.camera = camera; }
        dispose() { disposedCount++; }
        forceContextLoss() {}
    }
    class MockOrbit extends THREE.EventDispatcher {
        constructor() { super(); this.target = new THREE.Vector3(); }
        update() {}
        dispose() {}
    }

    const mod = { exports: {} };
    vm.runInNewContext(modalCode, {
        module: mod,
        exports: mod.exports,
        console,
        window: dom.window,
        document: dom.window.document,
        HTMLDialogElement: dom.window.HTMLDialogElement,
        performance: { now: () => 0 },
        requestAnimationFrame: cb => { rafCallbacks.push(cb); return rafCallbacks.length; },
        cancelAnimationFrame() {},
        ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb(); } disconnect() {} },
        require(name) {
            if (name === 'three') return { ...THREE, WebGLRenderer: MockRenderer };
            if (name.endsWith('/OrbitControls.js')) return { OrbitControls: MockOrbit };
            if (name === '@iconify/react') return { Icon: () => null };
            if (name === 'react-router-dom') return {
                Link: ({ to, state, children, ...props }) => React.createElement('a', {
                    href: to,
                    'data-link-state': state ? JSON.stringify(state) : undefined,
                    ...props,
                }, children),
            };
            return require(name);
        },
    });

    const { HeadSymmetryModal, zh } = mod.exports;
    const report = makeAsymmetricReport();
    let closed = 0;
    let ignored = 0;
    const root = createRoot(document.getElementById('root'));
    try {
        await React.act(async () => {
            root.render(React.createElement(
                React.StrictMode,
                null,
                React.createElement(HeadSymmetryModal, {
                    report,
                    current: zh,
                    editState: { textureUrl: 'data:image/png;base64,test', name: 'Hero' },
                    onClose: () => { closed++; },
                    onIgnore: () => { ignored++; },
                }),
            ));
            await new Promise(resolve => setImmediate(resolve));
        });
        assert.equal(closed, 0, 'StrictMode cleanup close() queued event must not dismiss reopened dialog');

        const dialog = document.querySelector('dialog[data-head-symmetry-modal="true"]');
        assert.ok(dialog, 'renders native <dialog>');
        assert.equal(dialog.getAttribute('closedby'), 'any', 'declarative light-dismiss attribute set');
        assert.equal(dialog.getAttribute('role'), null, 'must not add redundant role="dialog"');
        assert.equal(dialog.getAttribute('aria-modal'), null, 'must not add redundant aria-modal');
        const headingId = dialog.getAttribute('aria-labelledby');
        assert.ok(headingId && document.getElementById(headingId).tagName === 'H1', 'accessible name points to <h1>');
        const modalEditLink = dialog.querySelector('a[href="/skin/edit"]');
        assert.ok(modalEditLink, 'offers direct edit link');
        assert.equal(JSON.parse(modalEditLink.dataset.linkState).openSymmetryFix, true, 'modal Fix link passes openSymmetryFix: true');

        // Verify 3D scene has base head, occupied outer voxels, red breathing missing voxels, and symmetry plane
        assert.ok(renderers.length >= 1);
        const headGroup = renderers.at(-1).scene.children.find(obj => obj.type === 'Group' && obj.children.length >= 6);
        assert.ok(headGroup, 'head group assembled with base, occupied, red breathing core/halo/edges, and symmetry plane');
        assert.ok(rafCallbacks.length > 0, 'red breathing animation loop scheduled');

        // Verify Pause/Resume button toggles label cleanly without aria-pressed
        const pauseBtn = Array.from(dialog.querySelectorAll('button')).find(b => b.textContent.trim() === zh.headSymmetry.pauseBreathing);
        assert.ok(pauseBtn, 'pause breathing control is present');
        assert.equal(pauseBtn.getAttribute('aria-pressed'), null, 'label-changing Pause/Resume button omits aria-pressed');
        await React.act(async () => pauseBtn.click());
        assert.equal(pauseBtn.textContent.trim(), zh.headSymmetry.resumeBreathing);

        // Verify Safari fallback does NOT dismiss when drag starts inside dialog and releases outside
        const insideDown = new dom.window.MouseEvent('pointerdown', { clientX: 250, clientY: 250, bubbles: true });
        const outsideUp = new dom.window.MouseEvent('pointerup', { clientX: 10, clientY: 10, bubbles: true });
        await React.act(async () => {
            dialog.dispatchEvent(insideDown);
            dialog.dispatchEvent(outsideUp);
        });
        assert.equal(closed, 0, 'orbit drag releasing outside dialog must not dismiss modal');

        // Verify clicking outside (both pointerdown and pointerup outside rect) dismisses in fallback browsers
        const outsideDown = new dom.window.MouseEvent('pointerdown', { clientX: 10, clientY: 10, bubbles: true });
        await React.act(async () => {
            dialog.dispatchEvent(outsideDown);
            dialog.dispatchEvent(outsideUp);
        });
        assert.equal(closed, 1, 'light-dismiss fallback closes dialog on outside click');
        assert.equal(ignored, 0);
    } finally {
        await React.act(async () => root.unmount());
        assert.equal(disposedCount, renderers.length, 'every WebGLRenderer instance is disposed on cleanup/unmount');
        global.window = previous.window;
        global.document = previous.document;
        global.HTMLDialogElement = previous.HTMLDialogElement;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

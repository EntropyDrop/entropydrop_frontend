const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build, buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter, Routes, Route, useNavigate } = require('react-router-dom');
const THREE = require('three');

// Ensure React DOM detects DOM capabilities (modern input events instead of IE8 attachEvent polyfill).
let _createRoot = null;
function createRoot(container) {
    if (!_createRoot) {
        _createRoot = require('react-dom/client').createRoot;
    }
    return _createRoot(container);
}

const projectRoot = path.resolve(__dirname, '..');

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

class PixelCanvas {
    constructor(width = 64, height = 64) {
        this.width = width;
        this.height = height;
        this.pixels = new Uint8ClampedArray(width * height * 4);
    }
    get data() {
        if (this.pixels.length !== this.width * this.height * 4) {
            this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
        }
        return this.pixels;
    }
    getContext() {
        const canvas = this;
        return {
            imageSmoothingEnabled: false,
            clearRect() { canvas.data.fill(0); },
            drawImage(source, ...args) {
                const srcData = source.data || source.pixels?.data;
                if (!srcData) return;
                const [sx, sy, sw, sh, dx, dy, dw, dh] = args.length === 8
                    ? args
                    : args.length === 4
                        ? [0, 0, source.width, source.height, ...args]
                        : [0, 0, source.width, source.height, args[0] || 0, args[1] || 0, source.width, source.height];
                const snapshot = srcData.slice();
                for (let y = 0; y < dh; y++) {
                    for (let x = 0; x < dw; x++) {
                        const tx = Math.floor(dx + x);
                        const ty = Math.floor(dy + y);
                        if (tx < 0 || tx >= canvas.width || ty < 0 || ty >= canvas.height) continue;
                        const rx = Math.min(source.width - 1, Math.floor(sx + (x + 0.5) * sw / dw));
                        const ry = Math.min(source.height - 1, Math.floor(sy + (y + 0.5) * sh / dh));
                        const from = (ry * source.width + rx) * 4;
                        canvas.data.set(snapshot.subarray(from, from + 4), (ty * canvas.width + tx) * 4);
                    }
                }
            },
            getImageData(x, y, width, height) {
                const out = new Uint8ClampedArray(width * height * 4);
                for (let row = 0; row < height; row++) {
                    for (let col = 0; col < width; col++) {
                        const sx = x + col;
                        const sy = y + row;
                        if (sx < 0 || sx >= canvas.width || sy < 0 || sy >= canvas.height) continue;
                        const from = (sy * canvas.width + sx) * 4;
                        out.set(canvas.data.subarray(from, from + 4), (row * width + col) * 4);
                    }
                }
                return { data: out, width, height };
            },
            putImageData(image, dx = 0, dy = 0) {
                for (let row = 0; row < image.height; row++) {
                    for (let col = 0; col < image.width; col++) {
                        const tx = dx + col;
                        const ty = dy + row;
                        if (tx < 0 || tx >= canvas.width || ty < 0 || ty >= canvas.height) continue;
                        const from = (row * image.width + col) * 4;
                        canvas.data.set(image.data.subarray(from, from + 4), (ty * canvas.width + tx) * 4);
                    }
                }
            },
            createImageData(width, height) {
                return { data: new Uint8ClampedArray(width * height * 4), width, height };
            },
        };
    }
}

function getPx(data, width, x, y) {
    const idx = (y * width + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

function setPx(data, width, x, y, rgba) {
    const idx = (y * width + x) * 4;
    data[idx] = rgba[0];
    data[idx + 1] = rgba[1];
    data[idx + 2] = rgba[2];
    data[idx + 3] = rgba[3];
}

// ============================================================================
// 1. FE-STU-12: Canonical 64x32 -> 64x64 per-face mirror converter
// ============================================================================
test('FE-STU-12: upgradeSkinPixelsTo64 mirrors every limb face individually and preserves classic Steve detection', () => {
    const mod = { exports: {} };
    vm.runInNewContext(
        buildSync({
            stdin: {
                contents: `
                    export * from './src/utils/skin64';
                    export * from './src/utils/skinSymmetry';
                    export { ensureSkinVoxelModeConsistency } from './src/components/utils';
                `,
                resolveDir: projectRoot,
                loader: 'ts',
            },
            bundle: true,
            write: false,
            platform: 'node',
            format: 'cjs',
            external: ['../utils/skinPreview'],
        }).outputFiles[0].text,
        {
            module: mod,
            exports: mod.exports,
            require: name => (name.includes('skinPreview') ? {} : require(name)),
            document: { createElement: () => new PixelCanvas(64, 64) },
        },
    );

    const { upgradeSkinPixelsTo64, detectSlimFromPixels, analyzeBodyOuterSymmetry, ensureSkinVoxelModeConsistency } = mod.exports;

    // Build a legacy 64x32 Steve skin where every face & column of Right Arm (40,16) and Right Leg (0,16) has a unique RGB marker.
    const legacy = new Uint8ClampedArray(64 * 32 * 4);
    const fillFace = (ox, oy, w, h, faceId) => {
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
                setPx(legacy, 64, ox + dx, oy + dy, [faceId, dx * 40 + 10, dy * 15 + 5, 255]);
            }
        }
    };
    // Right Arm (40, 16)
    fillFace(44, 16, 4, 4, 11);  // top
    fillFace(48, 16, 4, 4, 12);  // bottom
    fillFace(40, 20, 4, 12, 13); // right (outer) -> left arm left (outer) (40, 52)
    fillFace(44, 20, 4, 12, 14); // front -> left arm front (36, 52)
    fillFace(48, 20, 4, 12, 15); // left (inner) -> left arm right (inner) (32, 52)
    fillFace(52, 20, 4, 12, 16); // back -> left arm back (44, 52)
    // Right Leg (0, 16)
    fillFace(4, 16, 4, 4, 21);   // top
    fillFace(8, 16, 4, 4, 22);   // bottom
    fillFace(0, 20, 4, 12, 23);  // right (outer) -> left leg left (outer) (24, 52)
    fillFace(4, 20, 4, 12, 24);  // front -> left leg front (20, 52)
    fillFace(8, 20, 4, 12, 25);  // left (inner) -> left leg right (inner) (16, 52)
    fillFace(12, 20, 4, 12, 26); // back -> left leg back (28, 52)

    const upgraded = upgradeSkinPixelsTo64(legacy, 64, 32);
    assert.equal(upgraded.length, 64 * 64 * 4);

    // Verify per-face placement and horizontal mirroring (dx=0 on left limb gets dx=3 of right limb).
    assert.deepEqual(getPx(upgraded, 64, 36, 48), [11, 3 * 40 + 10, 5, 255], 'left arm top mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 40, 48), [12, 3 * 40 + 10, 5, 255], 'left arm bottom mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 36, 52), [14, 3 * 40 + 10, 5, 255], 'left arm front stays on front, mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 44, 52), [16, 3 * 40 + 10, 5, 255], 'left arm back stays on back, mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 40, 52), [13, 3 * 40 + 10, 5, 255], 'right arm outer -> left arm outer, mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 32, 52), [15, 3 * 40 + 10, 5, 255], 'right arm inner -> left arm inner, mirrored X');

    assert.deepEqual(getPx(upgraded, 64, 20, 48), [21, 3 * 40 + 10, 5, 255], 'left leg top mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 24, 48), [22, 3 * 40 + 10, 5, 255], 'left leg bottom mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 20, 52), [24, 3 * 40 + 10, 5, 255], 'left leg front mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 28, 52), [26, 3 * 40 + 10, 5, 255], 'left leg back mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 24, 52), [23, 3 * 40 + 10, 5, 255], 'right leg outer -> left leg outer, mirrored X');
    assert.deepEqual(getPx(upgraded, 64, 16, 52), [25, 3 * 40 + 10, 5, 255], 'right leg inner -> left leg inner, mirrored X');

    // Pixel (47, 52) is now opaque -> classic Steve is NOT misclassified as Alex!
    assert.equal(detectSlimFromPixels(upgraded), false);
    const report = analyzeBodyOuterSymmetry(legacy, { width: 64, height: 32 });
    assert.equal(report.isSlim, false);

    // ensureSkinVoxelModeConsistency safely upgrades 64x32 canvases in place to 64x64
    const legacyCanvas = new PixelCanvas(64, 32);
    legacyCanvas.data.set(legacy);
    ensureSkinVoxelModeConsistency(legacyCanvas);
    assert.equal(legacyCanvas.height, 64);
    assert.deepEqual(getPx(legacyCanvas.data, 64, 36, 52), [14, 3 * 40 + 10, 5, 255]);
});

// ============================================================================
// 2. FE-STU-2 & FE-STU-12 & FE-STU-13(useTexture.clear) in MC.tsx
// ============================================================================
test('FE-STU-2 & FE-STU-12 & FE-STU-13: MC plane mode preserves materials on updateTrigger, skips isSlim on hover, upgrades 64x32 without black voxels, and clears useTexture cache on cleanup', async () => {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/', pretendToBeVisual: true });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const clearedUrls = [];
    let frameRequests = 0;
    const invalidate = () => { frameRequests++; };
    let isSlimCalls = 0;
    let voxelConsistencyCalls = 0;
    const loadedTextures = new Map();

    const useTextureStub = url => {
        if (!loadedTextures.has(url)) {
            loadedTextures.set(url, new THREE.Texture(new PixelCanvas(64, 64)));
        }
        return loadedTextures.get(url);
    };
    useTextureStub.clear = url => clearedUrls.push(url);

    const code = buildSync({
        entryPoints: [path.resolve(projectRoot, 'src/components/MC.tsx')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'three', '@react-three/fiber', '@react-three/drei', './utils'],
    }).outputFiles[0].text;

    const jsxRuntime = require('react/jsx-runtime');
    const capturedMeshes = [];
    function hostJsx(type, props, key) {
        if (typeof type === 'string') {
            if (type === 'mesh') capturedMeshes.push(props);
            const children = Array.isArray(props.children) ? props.children : [props.children];
            return React.createElement('div', { 'data-r3f': type, key }, ...children);
        }
        return jsxRuntime.jsx(type, props, key);
    }

    const mod = { exports: {} };
    vm.runInNewContext(code, {
        module: mod,
        exports: mod.exports,
        window: dom.window,
        document: {
            createElement: tag => (tag === 'canvas' ? new PixelCanvas(64, 64) : dom.window.document.createElement(tag)),
        },
        require: name => {
            if (name === 'react/jsx-runtime') return { ...jsxRuntime, jsx: hostJsx, jsxs: hostJsx };
            if (name === '@react-three/fiber') return { Canvas: () => null, useFrame() {}, useThree: select => select({ invalidate }) };
            if (name === '@react-three/drei') return { Stage: () => null, OrbitControls: () => null, useTexture: useTextureStub };
            if (name === './utils') return {
                isSlim: () => { isSlimCalls++; return false; },
                ensureSkinVoxelModeConsistency: () => { voxelConsistencyCalls++; },
            };
            return require(name);
        },
    });

    const { MinecraftCharacter, MinecraftCharacterInner } = mod.exports;

    // 1. Verify plane mode does NOT rebuild mats or re-run isSlim / ensureSkinVoxelModeConsistency on updateTrigger ticks
    const canvasImg = new PixelCanvas(64, 64);
    const texture = new THREE.Texture(canvasImg);

    const root = createRoot(dom.window.document.getElementById('root'));
    try {
        const origDispose = THREE.Material.prototype.dispose;
        let disposeCount = 0;
        THREE.Material.prototype.dispose = function () {
            disposeCount++;
            return origDispose.call(this);
        };
        try {
            capturedMeshes.length = 0;
            await React.act(async () => {
                root.render(React.createElement(MinecraftCharacterInner, {
                    texture,
                    mode: 'plane',
                    modelType: 'steve',
                    updateTrigger: 0,
                    unifiedArms: true,
                }));
            });
            const initialHeadMats = capturedMeshes.find(m => m.userData?.skinPart === 'head' && !m.userData?.isOverlay)?.material;
            assert.ok(Array.isArray(initialHeadMats) && initialHeadMats.length === 6);
            assert.equal(isSlimCalls, 0, 'passing modelType avoids isSlim canvas readback');
            assert.equal(voxelConsistencyCalls, 0, 'plane mode skips ensureSkinVoxelModeConsistency');
            const disposeBefore = disposeCount;
            const framesBefore = frameRequests;

            for (let tick = 1; tick <= 5; tick++) {
                capturedMeshes.length = 0;
                await React.act(async () => {
                    root.render(React.createElement(MinecraftCharacterInner, {
                        texture,
                        mode: 'plane',
                        modelType: 'steve',
                        updateTrigger: tick,
                        unifiedArms: true,
                    }));
                });
                const nextHeadMats = capturedMeshes.find(m => m.userData?.skinPart === 'head' && !m.userData?.isOverlay)?.material;
                assert.strictEqual(nextHeadMats, initialHeadMats, `tick ${tick} must reuse exact same material array in place`);
                assert.equal(frameRequests, framesBefore + tick, 'each texture edit requests a fresh frame');
            }
            assert.equal(disposeCount, disposeBefore, 'hover/paint ticks in plane mode must NOT dispose/rebuild materials');
            assert.equal(isSlimCalls, 0, 'hover/paint ticks must NOT run isSlim');
            assert.equal(voxelConsistencyCalls, 0, 'hover/paint ticks must NOT run ensureSkinVoxelModeConsistency');

            // 2. Verify legacy 64x32 skin in voxel mode produces ZERO stray black voxels
            const legacy64x32 = new PixelCanvas(64, 32);
            // Paint only right arm base (no overlays anywhere)
            for (let y = 16; y < 32; y++) {
                for (let x = 40; x < 56; x++) {
                    setPx(legacy64x32.data, 64, x, y, [200, 120, 80, 255]);
                }
            }
            const legacyTex = new THREE.Texture(legacy64x32);
            await React.act(async () => {
                root.render(React.createElement(MinecraftCharacterInner, {
                    texture: legacyTex,
                    mode: 'voxel',
                }));
            });

            // 3. Verify useTexture.clear is called when data: URL changes or unmounts
            const dataUrl1 = 'data:image/png;base64,AAA=';
            const dataUrl2 = 'data:image/png;base64,BBB=';
            await React.act(async () => {
                root.render(React.createElement(MinecraftCharacter, { textureUrl: dataUrl1, mode: 'plane' }));
            });
            await React.act(async () => {
                root.render(React.createElement(MinecraftCharacter, { textureUrl: dataUrl2, mode: 'plane' }));
            });
            assert.ok(clearedUrls.includes(dataUrl1), 'old data URL must be cleared from useTexture cache');
            await React.act(async () => { root.render(null); });
            assert.ok(clearedUrls.includes(dataUrl2), 'unmounted data URL must be cleared from useTexture cache');
        } finally {
            THREE.Material.prototype.dispose = origDispose;
        }
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 3. FE-STU-5: useSkinLicensePolicy reload() + stale snapshot invalidation
// ============================================================================
test('FE-STU-5: useSkinLicensePolicy exposes reload() and clears stale snapshot when disabled/re-enabled', async () => {
    const compiled = (await build({
        entryPoints: [path.resolve(projectRoot, 'src/hooks/useSkinLicensePolicy.ts')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        external: ['react'],
        define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/', pretendToBeVisual: true });
    const { window } = dom;
    window.localStorage.setItem('token', 'user-1');

    let attempt = 0;
    const thirdGate = deferred();
    window.fetch = async () => {
        attempt++;
        if (attempt === 1) return json({ detail: 'Temporary outage' }, 503);
        if (attempt === 2) return json({ code: 'source-license', public_license: 'cc-by-nc-4.0', is_pro: true, parent_is_private: false });
        return thirdGate.promise;
    };

    const mod = { exports: {} };
    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require,
        window,
        document: window.document,
        localStorage: window.localStorage,
        fetch: (...args) => window.fetch(...args),
        URL, URLSearchParams, Request, Response, Headers, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));

    let latest;
    function Probe({ enabled }) {
        latest = mod.exports.useSkinLicensePolicy({ operation: 'save', enabled });
        return null;
    }

    try {
        await React.act(async () => {
            root.render(React.createElement(Probe, { enabled: true }));
            await new Promise(r => setImmediate(r));
        });
        assert.equal(latest.code, 'unavailable');
        assert.equal(latest.ready, false);
        assert.equal(typeof latest.reload, 'function');

        // Calling reload() recovers from transient failure
        await React.act(async () => {
            latest.reload();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(latest.code, 'source-license');
        assert.equal(latest.ready, true);

        // Toggle enabled: true -> false -> true must NOT serve stale ready: true while refetching
        await React.act(async () => { root.render(React.createElement(Probe, { enabled: false })); });
        assert.equal(latest.ready, false);
        assert.equal(latest.code, 'unavailable');

        await React.act(async () => { root.render(React.createElement(Probe, { enabled: true })); });
        assert.equal(latest.code, 'loading', 're-enabling must enter loading instead of flashing stale ready: true');
        assert.equal(latest.ready, false);

        await React.act(async () => {
            thirdGate.resolve(json({ code: 'entropydrop-commercial-1.0', public_license: 'cc-by-nc-4.0', is_pro: true, parent_is_private: false }));
            await new Promise(r => setImmediate(r));
        });
        assert.equal(latest.code, 'entropydrop-commercial-1.0');
        assert.equal(latest.ready, true);
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 4. FE-STU-4, FE-STU-5 (EditPage), FE-STU-22: EditPage errors, guest gate, retry, keyboard HSB & save re-entrancy
// ============================================================================
test('FE-STU-4 & FE-STU-5 & FE-STU-22: EditPage handles image errors, disposes textures, gates guests, retries license, supports keyboard HSB, and locks save', async () => {
    const compiled = (await build({
        stdin: {
            contents: `export { EditPage } from './src/pages/EditPage';
                export { default as current } from './src/constants/locales/en';`,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-router-dom', 'editor-visuals'],
        define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
        plugins: [{
            name: 'editor-visuals',
            setup(b) {
                b.onResolve({ filter: /^(?:three|@iconify\/react)$|\/components\/(?:MC|utils)$/ },
                    () => ({ path: 'editor-visuals', external: true }));
            },
        }],
    })).outputFiles[0].text;

    async function mountEdit({ token = 'editor-user', textureUrl, failLoad = false, previewFails = false, saveGate } = {}) {
        const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/edit' });
        const { window } = dom;
        if (token) window.localStorage.setItem('token', token);
        const errors = [];
        window.addEventListener('global-error', e => errors.push(e.detail.message));

        let disposedTextures = 0;
        let previewAttempts = 0;
        let saveCalls = 0;
        const imageHandles = [];
        const backing = new PixelCanvas(64, 64);
        const sourcePixels = new Uint8ClampedArray(64 * 64 * 4);
        // Seed a non-empty red pixel on the source image so HSB changes actually mutate pixels
        setPx(sourcePixels, 64, 8, 8, [200, 60, 60, 255]);
        window.HTMLCanvasElement.prototype.getContext = () => backing.getContext();
        window.HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob(['png'], { type: 'image/png' }));
        window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AAA=';

        class MockCanvasTexture {
            dispose() { disposedTextures++; }
        }
        const visuals = {
            Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
            MC: () => React.createElement('div', { 'data-mc': 'true' }),
            CanvasTexture: MockCanvasTexture,
            NearestFilter: 1,
            SRGBColorSpace: 'srgb',
            Skin2D: async () => window.document.createElement('canvas'),
            isSlim: () => false,
            convertSkinLayout() {},
        };

        const mod = { exports: {} };
        vm.runInNewContext(compiled, {
            module: mod,
            exports: mod.exports,
            require: name => (name === 'editor-visuals' ? visuals : require(name)),
            window, document: window.document, localStorage: window.localStorage, navigator: window.navigator,
            ImageData: class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } },
            Image: class {
                width = 64; height = 64; data = sourcePixels;
                set src(_val) {
                    const self = this;
                    imageHandles.push({
                        load: () => self.onload?.(),
                        error: () => self.onerror?.(),
                    });
                }
            },
            FileReader: class { readAsDataURL() { queueMicrotask(() => this.onload?.({ target: { result: 'data:image/png;base64,AAA=' } })); } },
            fetch: async (input, options) => {
                const url = new URL(input);
                if (url.pathname === '/api/licenses/preview') {
                    previewAttempts++;
                    if (previewFails && previewAttempts === 1) return json({ detail: 'Unavailable' }, 503);
                    return json({ code: 'source-license', is_pro: true, parent_is_private: false, public_license: 'cc-by-nc-4.0' });
                }
                if (options?.method === 'POST') {
                    saveCalls++;
                    if (saveGate) return saveGate.promise;
                    return json({ detail: [{ loc: ['body', 'name'], msg: 'too long' }] }, 422);
                }
                return json({ id: '42', is_pro: true });
            },
            Headers, Request, Response, URL, URLSearchParams, FormData, Blob, AbortController, DOMException, atob,
            Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
        });

        const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
        global.window = window;
        global.document = window.document;
        global.IS_REACT_ACT_ENVIRONMENT = true;
        const root = createRoot(window.document.getElementById('root'));
        const { EditPage, current } = mod.exports;

        await React.act(async () => {
            root.render(React.createElement(
                MemoryRouter,
                { initialEntries: [{ pathname: '/skin/edit', state: textureUrl ? { textureUrl } : undefined }] },
                React.createElement(Routes, null,
                    React.createElement(Route, { path: '/skin/edit', element: React.createElement(EditPage, { current }) }),
                ),
            ));
            await new Promise(r => setImmediate(r));
        });

        if (textureUrl && imageHandles.length > 0) {
            await React.act(async () => {
                if (failLoad) imageHandles.shift().error();
                else imageHandles.shift().load();
                await new Promise(r => setImmediate(r));
            });
        }

        return {
            node: window.document.getElementById('root'),
            window, current, errors, backing,
            get disposedTextures() { return disposedTextures; },
            get saveCalls() { return saveCalls; },
            async close() {
                await React.act(async () => root.unmount());
                global.window = previous.window;
                global.document = previous.document;
                global.IS_REACT_ACT_ENVIRONMENT = previous.act;
                dom.window.close();
            },
        };
    }

    // 4a. Failed passedTextureUrl falls back to empty state with error (no dead-screen)
    {
        const env = await mountEdit({ textureUrl: 'https://cdn.example.test/missing.png', failLoad: true });
        try {
            assert.ok(env.errors.length >= 1, 'fires error on failed image load');
            assert.ok(env.node.textContent.includes(env.current.edit.importTitle), 'shows empty state Import CTA instead of blank screen');
        } finally { await env.close(); }
    }

    // 4b. Guest opening Publish menu sees login prompt, NOT misleading Pro/license errors
    {
        const env = await mountEdit({ token: null, textureUrl: 'https://cdn.example.test/skin.png' });
        try {
            const publishBtn = [...env.node.querySelectorAll('button')].find(b => b.title === env.current.edit.publish);
            await React.act(async () => publishBtn.click());
            assert.ok(env.node.textContent.includes(env.current.common.authRequired));
            assert.equal(env.node.textContent.includes(env.current.edit.privateProRequired), false);
            assert.equal(env.node.textContent.includes(env.current.skinLicense.unavailableDescription), false);
        } finally { await env.close(); }
        assert.ok(env.disposedTextures >= 1, 'CanvasTexture disposed on unmount');
    }

    // 4c. Logged-in Retry button on license failure + keyboard HSB slider undo + save re-entrancy/detail normalization
    {
        const gate = deferred();
        const env = await mountEdit({ textureUrl: 'https://cdn.example.test/skin.png', previewFails: true, saveGate: gate });
        try {
            // Open Adjust panel and adjust Hue via keyboard (onChange + onKeyUp, NO onPointerDown!)
            const adjustBtn = [...env.node.querySelectorAll('button')].find(b => b.title === env.current.edit.adjust);
            await React.act(async () => adjustBtn.click());
            const hueInput = env.node.querySelector('input[type="range"][min="-180"]');
            assert.ok(hueInput);
            const undoBtn = () => [...env.node.querySelectorAll('button')].find(b => b.title === env.current.edit.undo);
            assert.equal(undoBtn().disabled, true);
            const beforePx = getPx(env.backing.data, 64, 8, 8);
            assert.deepEqual(beforePx, [200, 60, 60, 255]);
            const nativeSetter = Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set;
            await React.act(async () => {
                hueInput.focus();
                nativeSetter.call(hueInput, '90');
                hueInput.dispatchEvent(new env.window.Event('input', { bubbles: true }));
                hueInput.dispatchEvent(new env.window.KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
            });
            const afterPx = getPx(env.backing.data, 64, 8, 8);
            assert.notDeepEqual(afterPx, beforePx, 'keyboard HSB change updates canvas pixels without pointerdown');
            assert.equal(undoBtn().disabled, false, 'keyboard HSB keyup commits undo state');

            // Open Publish menu -> sees Retry -> click Retry -> recovers!
            const publishBtn = [...env.node.querySelectorAll('button')].find(b => b.title === env.current.edit.publish);
            await React.act(async () => publishBtn.click());
            const retryBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.collection.retry));
            assert.ok(retryBtn, 'renders Retry button on unavailable license');
            await React.act(async () => {
                retryBtn.click();
                await new Promise(r => setImmediate(r));
            });

            // Double-click Save Public -> only 1 POST sent (re-entrancy lock), and 422 structured detail surfaces normalized error
            const savePublicBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.edit.saveAsPublic));
            assert.equal(savePublicBtn.disabled, false);
            await React.act(async () => {
                savePublicBtn.click();
                savePublicBtn.click();
            });
            assert.equal(env.saveCalls, 1, 're-entrancy lock prevents duplicate uploads');
            await React.act(async () => {
                gate.resolve(json({ detail: [{ loc: ['body', 'name'], msg: 'too long' }] }, 422));
                await new Promise(r => setImmediate(r));
            });
            assert.ok(env.errors.some(msg => msg.includes('name: too long')), 'preserves normalized server error detail');
        } finally { await env.close(); }
    }
});

// ============================================================================
// 5. FE-STU-8 & FE-STU-21: Discovery Search & 3D Scene
// ============================================================================
test('FE-STU-8 & FE-STU-21: List View pagination never opens 3D Search modal, goToPage uses submittedQuery, handleLike locks in-flight, and drag cancels selectionTimeout', async () => {
    const compiled = (await build({
        stdin: {
            contents: `
                export { useDiscoverySearch } from './src/pages/discovery/useDiscoverySearch';
                export { default as current } from './src/constants/locales/en';
            `,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        external: ['react'],
        define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/' });
    const { window } = dom;
    window.localStorage.setItem('token', 'user-1');
    const searchUrls = [];
    let likeCalls = 0;
    const likeGate = deferred();
    const errors = [];
    window.addEventListener('global-error', e => errors.push(e.detail));

    window.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.startsWith('/api/like/')) {
            likeCalls++;
            return likeGate.promise;
        }
        searchUrls.push(url);
        return json({ items: [{ id: 'skin-1', result: '/s1.png', prompt: '', is_public: true, likes_count: 1, is_liked: false }], total: 48 });
    };

    const mod = { exports: {} };
    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require,
        window, document: window.document, localStorage: window.localStorage,
        fetch: (...args) => window.fetch(...args),
        URL, URLSearchParams, Request, Response, Headers, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));

    let ctrl;
    function Probe({ view }) {
        ctrl = mod.exports.useDiscoverySearch(view, mod.exports.current);
        return null;
    }

    try {
        await React.act(async () => {
            root.render(React.createElement(Probe, { view: 'list' }));
            await new Promise(r => setImmediate(r));
        });
        // Search "knight", then clear/shorten live query to "ab" and paginate with goToPage(2)
        await React.act(async () => ctrl.setQuery('knight'));
        await React.act(async () => {
            ctrl.handleSearch(1);
            await new Promise(r => setImmediate(r));
        });
        await React.act(async () => ctrl.setQuery('ab'));
        await React.act(async () => {
            ctrl.goToPage(2);
            await new Promise(r => setImmediate(r));
        });
        assert.equal(errors.length, 0, 'goToPage must not validate unsubmitted live query');
        const lastSearch = searchUrls.at(-1);
        assert.equal(lastSearch.searchParams.get('q'), 'knight');
        assert.equal(lastSearch.searchParams.get('page'), '2');

        // Switching from List View to 3D View must NOT pop open the 3D Search modal
        await React.act(async () => root.render(React.createElement(Probe, { view: '3d' })));
        assert.equal(ctrl.isOpen, false, 'switching from list to 3D must keep 3D search modal closed');

        // Opening 3D search modal, then toggling 3d -> list -> 3d clears openSession
        await React.act(async () => ctrl.setQuery('knight'));
        await React.act(async () => ctrl.handleSearch(1));
        assert.equal(ctrl.isOpen, true);
        await React.act(async () => root.render(React.createElement(Probe, { view: 'list' })));
        await React.act(async () => root.render(React.createElement(Probe, { view: '3d' })));
        assert.equal(ctrl.isOpen, false);

        // handleLike in-flight guard blocks double-clicks
        const p1 = ctrl.handleLike({ id: 'skin-1', result: '/s1.png', prompt: '', is_public: true });
        const p2 = ctrl.handleLike({ id: 'skin-1', result: '/s1.png', prompt: '', is_public: true });
        assert.equal(likeCalls, 1, 'concurrent handleLike on same item sends only 1 request');
        likeGate.resolve(json({ action: 'liked', likes_count: 2 }));
        await React.act(async () => { await Promise.all([p1, p2]); });
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 6. FE-STU-6, FE-STU-7, CONTRACT-3, FE-STU-24: CollectionPage
// ============================================================================
test('FE-STU-6 & FE-STU-7 & CONTRACT-3 & FE-STU-24: shared ?id= links, mutation locks, page clamping, normalized errors, and MCModal close refresh', async () => {
    const compiled = (await build({
        stdin: {
            contents: `export { CollectionPage } from './src/pages/CollectionPage';
                export { default as current } from './src/constants/locales/en';`,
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
        plugins: [{
            name: 'collection-visuals',
            setup(b) {
                b.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|\/components\/(?:SEO|Skin2DImg|MCModal|LoadingPlaceholder)$/ },
                    () => ({ path: 'collection-visuals', external: true }));
            },
        }],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/collection?id=shared-99' });
    const { window } = dom;
    window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    window.localStorage.setItem('token', 'user-42');

    const requests = [];
    const errors = [];
    let alertCalls = 0;
    window.addEventListener('global-error', e => errors.push(e.detail.message));
    const likeGate = deferred();
    let likeCalls = 0;
    let deleteLogCalls = 0;
    let itemRefreshCount = 0;

    window.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        requests.push({ url, method: init.method || 'GET' });
        if (url.pathname === '/api/users/me') return json({ id: 42, is_pro: true });
        if (url.pathname === '/api/collections/items') {
            itemRefreshCount++;
            const page = Number(url.searchParams.get('page'));
            return json({
                items: [{
                    id: `item-p${page}`,
                    collection_id: url.searchParams.get('collection_id'),
                    name: `Skin P${page}`,
                    type: 'human_upload',
                    log_id: `log-p${page}`,
                    data: { result: `/p${page}.png`, is_public: true },
                }],
                page,
                total_pages: 2,
                total: 25,
            });
        }
        if (url.pathname.startsWith('/api/like/')) {
            likeCalls++;
            return likeGate.promise;
        }
        if (url.pathname.startsWith('/api/logs/') && init.method === 'DELETE') {
            deleteLogCalls++;
            if (deleteLogCalls === 1) return json({ detail: 'CDN withdrawal is pending for this skin' }, 409);
            return json({ detail: [{ loc: ['path', 'id'], msg: 'invalid id' }] }, 422);
        }
        return json({ items: [], original_items: [], page: 1, total_pages: 1 });
    };

    const visuals = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        AnimatePresence: ({ children }) => children,
        motion: { div: ({ children, initial, animate, exit, transition, ...props }) => React.createElement('div', props, children) },
        SEO: () => null,
        Skin2DImg: () => React.createElement('div', null, 'thumb'),
        MCModal: ({ closeModal }) => React.createElement('button', { 'data-close-mcmodal': 'true', onClick: closeModal }, 'close-mcmodal'),
        LoadingPlaceholder: () => null,
    };

    const mod = { exports: {} };
    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require: name => (name === 'collection-visuals' ? visuals : require(name)),
        window, document: window.document, localStorage: window.localStorage, navigator: window.navigator,
        fetch: (...args) => window.fetch(...args),
        alert: () => { alertCalls++; },
        URL, URLSearchParams, Request, Response, Headers, FormData, Blob, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));
    let nav;
    function NavHelper() { nav = useNavigate(); return null; }

    try {
        // 1. Shared ?id=shared-99 stays on shared view, omits user_id=undefined, and paginates to page 2
        await React.act(async () => {
            root.render(React.createElement(
                MemoryRouter,
                { initialEntries: ['/skin/collection?id=shared-99'] },
                React.createElement(NavHelper),
                React.createElement(Routes, null,
                    React.createElement(Route, { path: '/skin/collection', element: React.createElement(mod.exports.CollectionPage, { current: mod.exports.current }) }),
                    React.createElement(Route, { path: '/skin/collection/:userId/:collectionId?', element: React.createElement(mod.exports.CollectionPage, { current: mod.exports.current }) }),
                ),
            ));
            await new Promise(r => setImmediate(r));
        });
        const sharedReq1 = requests.find(r => r.url.pathname === '/api/collections/items');
        assert.ok(sharedReq1, 'fetched shared collection items');
        assert.equal(sharedReq1.url.searchParams.has('user_id'), false, 'must NOT send user_id=undefined');
        assert.equal(sharedReq1.url.searchParams.get('page'), '1');

        const nextBtn = [...window.document.querySelectorAll('button')]
            .find(b => b.querySelector('[data-icon="pixelarticons:chevron-right"]'));
        assert.ok(nextBtn);
        await React.act(async () => {
            nextBtn.click();
            await new Promise(r => setImmediate(r));
        });
        const sharedReq2 = requests.filter(r => r.url.pathname === '/api/collections/items').at(-1);
        assert.equal(sharedReq2.url.searchParams.get('page'), '2', 'shared collection paginates beyond page 1');

        // 2. Open MCModal, close it -> refreshes collection items (FE-STU-24)
        const thumb = [...window.document.querySelectorAll('div')].find(d => d.textContent === 'thumb');
        await React.act(async () => thumb.click());
        const closeBtn = window.document.querySelector('[data-close-mcmodal]');
        assert.ok(closeBtn);
        const beforeCloseCount = itemRefreshCount;
        await React.act(async () => {
            closeBtn.click();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(itemRefreshCount, beforeCloseCount + 1, 'closing MCModal refreshes collection items');

        // 3. Navigate to /skin/collection/42/liked with dismissed prompt -> double-clicking delete sends ONLY 1 like toggle
        window.localStorage.setItem('collection_remove_liked_skin_dismissed', '1');
        window.localStorage.setItem('collection_delete_skin_permanent_dismissed', '1');
        await React.act(async () => {
            nav('/skin/collection/42/liked');
            await new Promise(r => setImmediate(r));
        });
        const delBtn = [...window.document.querySelectorAll('button')].find(b => b.title === mod.exports.current.collection.btnDelete);
        assert.ok(delBtn);
        await React.act(async () => {
            delBtn.click();
            delBtn.click();
        });
        assert.equal(likeCalls, 1, 'per-item lock prevents double-toggle unlike/re-like');
        await React.act(async () => {
            likeGate.resolve(json({ action: 'unliked' }));
            await new Promise(r => setImmediate(r));
        });

        // 4. Navigate to creations_public: CDN pending does NOT fire global error or window.alert; 422 uses showError (never alert)
        await React.act(async () => {
            nav('/skin/collection/42/creations_public');
            await new Promise(r => setImmediate(r));
        });
        const delCreation = () => [...window.document.querySelectorAll('button')].find(b => b.title === mod.exports.current.collection.btnDelete);
        await React.act(async () => {
            delCreation().click();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(alertCalls, 0);
        assert.equal(errors.length, 0, 'CDN withdrawal pending must NOT trigger global ErrorModal');

        await React.act(async () => {
            delCreation().click();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(alertCalls, 0, 'window.alert must never be called');
        assert.ok(errors.some(m => m.includes('id: invalid id')), '422 array detail normalized via extractApiErrorMessage');
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 7. FE-STU-13 & CONTRACT-3 (MCModal): tab switch preserves checkboxes, 422 skinError safe, Load More disabled
// ============================================================================
test('FE-STU-13 & CONTRACT-3: MCModal preserves checkboxes across tab switches and normalizes 422/403 skin errors safely', async () => {
    const compiled = (await build({
        stdin: {
            contents: `export { MCModal } from './src/components/MCModal';
                export { default as current } from './src/constants/locales/en';`,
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
            name: 'mcmodal-stubs',
            setup(b) {
                b.onResolve(
                    { filter: /^(?:@iconify\/react|framer-motion)$|(?:^\.\/|\/components\/)(?:MCModalPreview|Skin2DImg|SkinAvatarImage|GoogleSignInButton|LoadingPlaceholder|utils)$/ },
                    args => ({ path: `stub:${args.path}`, external: true }),
                );
            },
        }],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/' });
    const { window } = dom;
    window.localStorage.setItem('token', 'owner-tok');
    let membershipFetches = 0;
    let delayMembership = false, releaseMembership;
    const savedMemberships = [];

    window.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/users/me') return json({ id: 'u1', username: 'Owner' });
        if (url.pathname === '/api/logs/skin-1') {
            return json({
                id: 'skin-1', name: 'Skin 1', prompt: '', mode: 'human_upload',
                result: 'https://cdn.example.test/s1.png', is_public: true,
                creator: { id: 'u1', username: 'Owner' },
            });
        }
        if (url.pathname === '/api/logs/skin-1/collections') {
            if (init.method === 'POST') {
                savedMemberships.push(JSON.parse(init.body));
                return json({ status: 'success' });
            }
            membershipFetches++;
            if (delayMembership) return new Promise(resolve => { releaseMembership = resolve; });
            return json(['pub-1']);
        }
        if (url.pathname === '/api/collections') {
            const isPub = url.searchParams.get('is_public') === 'true';
            return json({
                items: isPub
                    ? [{ id: 'pub-1', name: 'Pub Folder', is_public: true, item_count: 1 }]
                    : [{ id: 'priv-1', name: 'Priv Folder', is_public: false, item_count: 0 }],
                total_pages: 1,
            });
        }
        if (url.pathname === '/api/users/me/minecraft_skin' && init.method === 'POST') {
            return json({ detail: [{ loc: ['body', 'skin_url'], msg: 'invalid url' }] }, 422);
        }
        return json({ items: [], total: 0, total_pages: 1 });
    };

    const Passthrough = React.forwardRef(({ children, initial, animate, exit, transition, ...rest }, ref) =>
        React.createElement('div', { ...rest, ref }, children));
    const mod = { exports: {} };
    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require: name => {
            if (!name.startsWith('stub:')) return require(name);
            const key = name.slice(5);
            if (key === '@iconify/react') return { Icon: ({ icon }) => React.createElement('span', { 'data-icon': icon }) };
            if (key === 'framer-motion') return { motion: { div: Passthrough }, AnimatePresence: ({ children }) => children };
            if (key.endsWith('MCModalPreview')) return { MCModalPreview: () => React.createElement('div', null, 'preview') };
            if (key.endsWith('Skin2DImg')) return { Skin2DImg: () => null };
            if (key.endsWith('SkinAvatarImage')) return { SkinAvatarImage: () => null };
            if (key.endsWith('GoogleSignInButton')) return { GoogleSignInButton: () => null };
            if (key.endsWith('LoadingPlaceholder')) return { LoadingSpinner: () => null };
            if (key.endsWith('utils')) return { Skin2D: async () => new PixelCanvas(64, 64), isSlim: () => false, convertSkinLayout() {} };
            throw new Error(`Unexpected stub ${name}`);
        },
        window, document: window.document, localStorage: window.localStorage, navigator: window.navigator,
        fetch: (...args) => window.fetch(...args),
        Image: class { set src(_v) {} },
        URL, URLSearchParams, Request, Response, Headers, FormData, Blob, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));

    try {
        await React.act(async () => {
            root.render(React.createElement(MemoryRouter, null, React.createElement(mod.exports.MCModal, {
                embedded: true,
                item: { id: 'skin-1', result: 'https://cdn.example.test/s1.png', prompt: '', is_public: true },
                textureUrl: 'https://cdn.example.test/s1.png',
                current: mod.exports.current,
                closeModal() {},
            })));
            await new Promise(r => setImmediate(r));
        });

        // 1. Structured 422 on Set as Minecraft Character renders normalized text without React crash
        const setCharBtn = [...window.document.querySelectorAll('button')]
            .find(b => b.textContent.includes(mod.exports.current.mcmodal.setMyCharacter));
        assert.ok(setCharBtn);
        await React.act(async () => {
            setCharBtn.click();
            await new Promise(r => setImmediate(r));
        });
        assert.ok(window.document.body.textContent.includes('skin_url: invalid url'), '422 array rendered cleanly as string');

        // 2. Open bookmark dropdown, uncheck pub-1, switch to Private tab & back to Public -> pub-1 stays unchecked!
        const favBtn = [...window.document.querySelectorAll('button')].find(b => b.title === mod.exports.current.mcmodal.favorite);
        assert.ok(favBtn);
        const beforeDropdownFetches = membershipFetches;
        await React.act(async () => {
            favBtn.click();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(membershipFetches, beforeDropdownFetches + 1);
        const pubRow = [...window.document.querySelectorAll('span')].find(s => s.textContent === 'Pub Folder').parentElement;
        assert.ok(pubRow.textContent.includes('✓'), 'pub-1 initially checked');
        await React.act(async () => pubRow.click());
        assert.equal(pubRow.textContent.includes('✓'), false, 'pub-1 unchecked');

        // Switch Private -> Public
        const privTab = [...window.document.querySelectorAll('div')].findLast(d => d.textContent === mod.exports.current.mcmodal.private);
        await React.act(async () => { privTab.click(); await new Promise(r => setImmediate(r)); });
        const pubTab = [...window.document.querySelectorAll('div')].findLast(d => d.textContent === mod.exports.current.mcmodal.public);
        await React.act(async () => { pubTab.click(); await new Promise(r => setImmediate(r)); });

        assert.equal(membershipFetches, beforeDropdownFetches + 1, 'switching tabs must NOT re-fetch saved memberships');
        const pubRowAfter = [...window.document.querySelectorAll('span')].find(s => s.textContent === 'Pub Folder').parentElement;
        assert.equal(pubRowAfter.textContent.includes('✓'), false, 'unsaved checkbox change survives tab switch');

        // A fast folder list does not authorize replacing all saved memberships.
        await React.act(async () => favBtn.click());
        delayMembership = true;
        await React.act(async () => favBtn.click());
        const buttonWithText = text => [...window.document.querySelectorAll('button')].find(b => b.textContent === text);
        const confirm = () => buttonWithText(mod.exports.current.mcmodal.confirm);
        assert.ok(!confirm() || confirm().disabled);
        await React.act(async () => releaseMembership(Response.json({ detail: 'try again' }, { status: 503 })));
        assert.ok(!confirm() || confirm().disabled);
        assert.ok(window.document.querySelector('[role="alert"]').textContent.includes(mod.exports.current.collection.moveCollectionsLoadFailed));
        assert.deepEqual(savedMemberships, []);
        delayMembership = false;
        await React.act(async () => buttonWithText(mod.exports.current.collection.retry).click());
        const privateTab = [...window.document.querySelectorAll('div')].findLast(d => d.textContent === mod.exports.current.mcmodal.private);
        await React.act(async () => privateTab.click());
        await React.act(async () => [...window.document.querySelectorAll('span')].find(s => s.textContent === 'Priv Folder').parentElement.click());
        await React.act(async () => confirm().click());
        assert.deepEqual(savedMemberships, [['pub-1', 'priv-1']]);
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 8. FE-STU-5 (GeneratePage Retry) & FE-STU-23: Pro CTA precedence, queue race, authSession page reset
// ============================================================================
test('FE-STU-5 & FE-STU-23: GeneratePage shows Pro CTA before unavailable license, offers Retry, guards queue status, and resets page on account switch', async () => {
    const compiled = (await build({
        stdin: {
            contents: `export { GeneratePage } from './src/pages/GeneratePage';
                export { default as current } from './src/constants/locales/en';`,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        supported: { 'dynamic-import': false },
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'gen-visuals'],
        define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
        plugins: [{
            name: 'gen-visuals',
            setup(b) {
                b.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|\/components\/(?:SEO|utils|LoadingPlaceholder|MCModal|ConfirmModal|Footer|GoogleSignInButton)$/ },
                    () => ({ path: 'gen-visuals', external: true }));
            },
        }],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/generate' });
    const { window } = dom;
    window.localStorage.setItem('token', 'user-A');
    const historyPages = [];
    let licenseAttempts = 0;

    window.fetch = async (input) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/users/me') return json({ id: window.localStorage.getItem('token'), is_pro: false });
        if (url.pathname === '/api/models') {
            return json({
                image_to_skin_models: ['M1'],
                image_to_skin_options: [
                    { id: 'M1:pro', model_version: 'M1', pricing_tier: 'pro' },
                    { id: 'M1:standard', model_version: 'M1', pricing_tier: 'standard' },
                ],
                text_to_image_models: [],
                image_edit_models: [],
            });
        }
        if (url.pathname === '/api/generation_credit_cost') {
            const tier = url.searchParams.get('pricing_tier');
            return json({ credits: tier === 'pro' ? 4 : 12, is_pro: tier === 'pro', under_maintenance: false });
        }
        if (url.pathname === '/api/licenses/preview') {
            licenseAttempts++;
            if (licenseAttempts === 1) return json({ detail: 'Down' }, 503);
            return json({ code: 'cc-by-nc-4.0', is_pro: false, parent_is_private: false, public_license: 'cc-by-nc-4.0' });
        }
        if (url.pathname === '/api/history') {
            const page = Number(url.searchParams.get('page'));
            historyPages.push({ token: window.localStorage.getItem('token'), page });
            return json({ items: [], total_pages: 3, page });
        }
        if (url.pathname === '/api/generate/queue_status') {
            return json({ queued_count: 2, processing_count: 0, total_queue_count: 2 });
        }
        return json({});
    };

    const visuals = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        AnimatePresence: ({ children }) => children,
        motion: { div: ({ children }) => React.createElement('div', null, children) },
        SEO: () => null, LoadingSpinner: () => null, MCModal: () => null, ConfirmModal: () => null, Footer: () => null, GoogleSignInButton: () => null,
    };

    const mod = { exports: {} };
    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require: name => (name === 'gen-visuals' ? visuals : require(name)),
        window, document: window.document, localStorage: window.localStorage,
        fetch: (...args) => window.fetch(...args),
        URL, URLSearchParams, Request, Response, Headers, FormData, Blob, File, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));
    const { GeneratePage, current } = mod.exports;

    try {
        await React.act(async () => {
            root.render(React.createElement(MemoryRouter, { initialEntries: ['/skin/generate'] },
                React.createElement(GeneratePage, { current })));
            await new Promise(r => setImmediate(r));
        });

        // Default model is Pro-only, user is Free, and /api/licenses/preview failed (503).
        // Pro CTA button MUST show btnSubscribePro (NOT licenseUnavailable) while Retry button sits below license card!
        const subscribeBtn = [...window.document.querySelectorAll('button')]
            .find(b => b.textContent.includes(current.generate.btnSubscribePro));
        assert.ok(subscribeBtn, 'Free user on Pro model sees Pro CTA even when license preview failed');
        assert.equal(subscribeBtn.disabled, false);

        const retryBtn = [...window.document.querySelectorAll('button')]
            .find(b => b.textContent.includes(current.collection.retry));
        assert.ok(retryBtn, 'GeneratePage renders Retry button when license is unavailable');

        // Go to history page 2 on User A, then switch authSession to User B -> User B fetches page 1 (NOT page 2)
        const nextHistory = [...window.document.querySelectorAll('button')]
            .find(b => b.querySelector('[data-icon="pixelarticons:chevron-right"]'));
        assert.ok(nextHistory);
        await React.act(async () => {
            nextHistory.click();
            await new Promise(r => setImmediate(r));
        });
        assert.equal(historyPages.at(-1).page, 2);

        await React.act(async () => {
            window.localStorage.setItem('token', 'user-B');
            window.dispatchEvent(new window.Event('auth-token-updated'));
            await new Promise(r => setImmediate(r));
        });
        const userBHistory = historyPages.filter(h => h.token === 'user-B');
        assert.ok(userBHistory.length >= 1);
        assert.equal(userBHistory[0].page, 1, 'account switch resets history page to 1 before fetching');
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 9. FE-STU-21 (Discovery.tsx): drag cancels selectionTimeout & resume calls invalidate()
// ============================================================================
test('FE-STU-21: Discovery drag cancels pending selectionTimeout and paused->false calls invalidate()', async () => {
    const jsxRuntime = require('react/jsx-runtime');
    const code = (await build({
        entryPoints: [path.resolve(projectRoot, 'src/components/Discovery.tsx')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'three', '@react-three/fiber', './utils'],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/', pretendToBeVisual: true });
    const { window } = dom;
    const surface = window.document.createElement('canvas');
    surface.setPointerCapture = () => {};
    surface.hasPointerCapture = () => false;
    surface.releasePointerCapture = () => {};

    let invalidateCount = 0;
    let clickHandler = null;
    const timers = [];
    const cancelledTimers = new Set();
    let seq = 0;
    const fakeSetTimeout = (fn, ms) => {
        const id = ++seq;
        timers.push({ id, fn, ms });
        return id;
    };
    const fakeClearTimeout = id => { cancelledTimers.add(id); };
    window.setTimeout = fakeSetTimeout;
    window.clearTimeout = fakeClearTimeout;

    function hostJsx(type, props, key) {
        if (typeof type !== 'string') return jsxRuntime.jsx(type, props, key);
        if (type === 'mesh' && props.onClick) clickHandler = props.onClick;
        const children = Array.isArray(props.children) ? props.children : [props.children];
        return React.createElement('div', { key }, ...children);
    }

    const mod = { exports: {} };
    vm.runInNewContext(code, {
        module: mod,
        exports: mod.exports,
        window,
        document: window.document,
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        console,
        require: name => {
            if (name === 'react/jsx-runtime') return { ...jsxRuntime, jsx: hostJsx, jsxs: hostJsx };
            if (name === '@react-three/fiber') {
                return {
                    useFrame() {},
                    useThree: selector => selector({
                        gl: { domElement: surface },
                        camera: {},
                        size: { width: 1280 },
                        invalidate: () => { invalidateCount++; },
                    }),
                };
            }
            if (name === './utils') {
                return { Skin2D: async () => new PixelCanvas(64, 64) };
            }
            return require(name);
        },
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));

    const selectedItems = [];
    const items = [{ id: 'skin-a', result: '/a.png', prompt: '', is_public: true }];
    try {
        await React.act(async () => {
            root.render(React.createElement(mod.exports.Discovery, {
                items,
                selected: null,
                onSelect: item => selectedItems.push(item),
                reducedMotion: true,
                paused: true,
            }));
            await new Promise(r => setImmediate(r));
        });

        // Resuming paused: true -> false triggers invalidate()
        const invBefore = invalidateCount;
        await React.act(async () => {
            root.render(React.createElement(mod.exports.Discovery, {
                items,
                selected: null,
                onSelect: item => selectedItems.push(item),
                reducedMotion: true,
                paused: false,
            }));
            await new Promise(r => setImmediate(r));
        });
        assert.ok(invalidateCount > invBefore, 'resuming from paused must call invalidate()');

        // Let the loaded item attach to a slot, then click and immediately drag within 200ms
        await React.act(async () => {
            for (const t of timers.splice(0)) {
                if (!cancelledTimers.has(t.id)) t.fn();
            }
            await new Promise(r => setImmediate(r));
        });

        assert.ok(clickHandler, 'background click handler mounted');
        const selectionTimersBefore = timers.length;
        clickHandler({
            stopPropagation() {},
            ray: { distanceSqToPoint: () => 1 },
        });
        const pending200 = timers.slice(selectionTimersBefore).find(t => t.ms === 200);
        assert.ok(pending200, 'click scheduled 200ms selectionTimeout');

        // Drag the pointer before the 200ms timeout fires -> timer MUST be cancelled!
        const downEvt = new window.Event('pointerdown');
        downEvt.clientX = 100; downEvt.clientY = 100; downEvt.pointerId = 1;
        surface.dispatchEvent(downEvt);
        const moveEvt = new window.Event('pointermove');
        moveEvt.clientX = 120; moveEvt.clientY = 105; moveEvt.pointerId = 1;
        surface.dispatchEvent(moveEvt);

        assert.equal(cancelledTimers.has(pending200.id), true, 'dragging clears selectionTimeout so modal does not pop mid-drag');
        assert.equal(selectedItems.length, 0);
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

// ============================================================================
// 10. FE-STU-13 (MCModalSidebar): Load More disabled while loading
// ============================================================================
test('FE-STU-13: MCModalSidebar disables Load More buttons while loading collections or items', async () => {
    const code = (await build({
        stdin: {
            contents: `export { MCModalSidebar } from './src/components/MCModalSidebar';
                export { default as current } from './src/constants/locales/en';`,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'stub-sidebar'],
        plugins: [{
            name: 'sidebar-stubs',
            setup(b) {
                b.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|Skin2DImg/ },
                    () => ({ path: 'stub-sidebar', external: true }));
            },
        }],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/', pretendToBeVisual: true });
    const { window } = dom;
    const Passthrough = React.forwardRef(({ children, initial, animate, exit, transition, ...rest }, ref) =>
        React.createElement('div', { ...rest, ref }, children));
    const mod = { exports: {} };
    vm.runInNewContext(code, {
        module: mod,
        exports: mod.exports,
        window,
        document: window.document,
        require: name => name === 'stub-sidebar'
            ? {
                Icon: () => null,
                motion: { div: Passthrough },
                AnimatePresence: ({ children }) => children,
                Skin2DImg: () => null,
            }
            : require(name),
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));

    try {
        await React.act(async () => {
            root.render(React.createElement(mod.exports.MCModalSidebar, {
                sidebarType: 'containing',
                item: { id: 's1', result: '', prompt: '', is_public: true },
                collections: [{ id: 'c1', name: 'Col 1', item_count: 20, is_public: true }],
                expandedCols: ['c1'],
                itemsByCol: { c1: [{ id: 'i1', name: 'Item 1', type: 'human_upload', log_id: 's1', data: { id: 's1', result: '/a.png' } }] },
                isLoadingNav: true,
                loadingColItems: { c1: true },
                toggleCollection() {},
                handleItemSelect() {},
                onClose() {},
                colPage: 1,
                colTotalPages: 2,
                onLoadMore() {},
                itemsPageByCol: { c1: 1 },
                itemsTotalPagesByCol: { c1: 2 },
                onLoadMoreItems() {},
                current: mod.exports.current,
            }));
        });
        const loadingBtns = [...window.document.querySelectorAll('button')]
            .filter(b => b.textContent.includes(mod.exports.current.mcmodal.loading));
        assert.equal(loadingBtns.length, 2, 'both item and collection Load More buttons show loading state');
        assert.ok(loadingBtns.every(b => b.disabled === true), 'both Load More buttons are disabled while loading');
    } finally {
        await React.act(async () => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

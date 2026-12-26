const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build, buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const projectRoot = path.resolve(__dirname, '..');

// 1. Pure full-body symmetry analyzer & repairer unit tests
const symCode = buildSync({
    entryPoints: [path.join(projectRoot, 'src/utils/skinSymmetry.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
}).outputFiles[0].text;

const symMod = { exports: {} };
vm.runInNewContext(symCode, { module: symMod, exports: symMod.exports, require, console });
const sym = symMod.exports;

function setPx(pixels, x, y, rgba) {
    const idx = (y * 64 + x) * 4;
    pixels[idx] = rgba[0];
    pixels[idx + 1] = rgba[1];
    pixels[idx + 2] = rgba[2];
    pixels[idx + 3] = rgba[3];
}

function getPx(pixels, x, y) {
    const idx = (y * 64 + x) * 4;
    return [pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3]];
}

function fillRect(pixels, x0, y0, w, h, colorFn) {
    for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
            setPx(pixels, x0 + dx, y0 + dy, colorFn(dx, dy));
        }
    }
}

/**
 * Builds a realistic 64x64 skin with distinct deterministic base-layer colors
 * across every part so tests verify the exact same-position inner-layer texture is copied.
 */
function makeBaseSkin({ isSlim = false } = {}) {
    const pixels = new Uint8ClampedArray(64 * 64 * 4);
    const armW = isSlim ? 3 : 4;
    const baseParts = [
        // Head base
        [0, 8, 8, 8, (dx, dy) => [10 + dx * 5, 20 + dy * 5, 30, 255]],
        [8, 8, 8, 8, (dx, dy) => [40 + dx * 5, 50 + dy * 5, 60, 255]],
        [16, 8, 8, 8, (dx, dy) => [70 + dx * 5, 80 + dy * 5, 90, 255]],
        [24, 8, 8, 8, (dx, dy) => [100 + dx * 5, 110 + dy * 5, 120, 255]],
        [8, 0, 8, 8, (dx, dy) => [130 + dx * 5, 140 + dy * 5, 150, 255]],
        [16, 0, 8, 8, (dx, dy) => [160 + dx * 5, 170 + dy * 5, 180, 255]],
        // Body base
        [16, 20, 4, 12, (dx, dy) => [20 + dx * 8, 90 + dy * 4, 11, 255]],
        [20, 20, 8, 12, (dx, dy) => [30 + dx * 8, 100 + dy * 4, 22, 255]],
        [28, 20, 4, 12, (dx, dy) => [40 + dx * 8, 110 + dy * 4, 33, 255]],
        [32, 20, 8, 12, (dx, dy) => [50 + dx * 8, 120 + dy * 4, 44, 255]],
        [20, 16, 8, 4, (dx, dy) => [60 + dx * 8, 130 + dy * 4, 55, 255]],
        [28, 16, 8, 4, (dx, dy) => [70 + dx * 8, 140 + dy * 4, 66, 255]],
        // Right arm base
        [40, 20, 4, 12, (dx, dy) => [180 + dx * 5, 10 + dy * 5, 10, 255]],
        [44, 20, armW, 12, (dx, dy) => [190 + dx * 5, 20 + dy * 5, 20, 255]],
        [44 + armW, 20, 4, 12, (dx, dy) => [200 + dx * 5, 30 + dy * 5, 30, 255]],
        [48 + armW, 20, armW, 12, (dx, dy) => [210 + dx * 5, 40 + dy * 5, 40, 255]],
        [44, 16, armW, 4, (dx, dy) => [220 + dx * 5, 50 + dy * 5, 50, 255]],
        [44 + armW, 16, armW, 4, (dx, dy) => [230 + dx * 5, 60 + dy * 5, 60, 255]],
        // Left arm base
        [32, 52, 4, 12, (dx, dy) => [10 + dx * 5, 180 + dy * 5, 10, 255]],
        [36, 52, armW, 12, (dx, dy) => [20 + dx * 5, 190 + dy * 5, 20, 255]],
        [36 + armW, 52, 4, 12, (dx, dy) => [30 + dx * 5, 200 + dy * 5, 30, 255]],
        [40 + armW, 52, armW, 12, (dx, dy) => [40 + dx * 5, 210 + dy * 5, 40, 255]],
        [36, 48, armW, 4, (dx, dy) => [50 + dx * 5, 220 + dy * 5, 50, 255]],
        [36 + armW, 48, armW, 4, (dx, dy) => [60 + dx * 5, 230 + dy * 5, 60, 255]],
        // Right leg base
        [0, 20, 4, 12, (dx, dy) => [10 + dx * 5, 10 + dy * 5, 180, 255]],
        [4, 20, 4, 12, (dx, dy) => [20 + dx * 5, 20 + dy * 5, 190, 255]],
        [8, 20, 4, 12, (dx, dy) => [30 + dx * 5, 30 + dy * 5, 200, 255]],
        [12, 20, 4, 12, (dx, dy) => [40 + dx * 5, 40 + dy * 5, 210, 255]],
        [4, 16, 4, 4, (dx, dy) => [50 + dx * 5, 50 + dy * 5, 220, 255]],
        [8, 16, 4, 4, (dx, dy) => [60 + dx * 5, 60 + dy * 5, 230, 255]],
        // Left leg base
        [16, 52, 4, 12, (dx, dy) => [110 + dx * 5, 20 + dy * 5, 180, 255]],
        [20, 52, 4, 12, (dx, dy) => [120 + dx * 5, 30 + dy * 5, 190, 255]],
        [24, 52, 4, 12, (dx, dy) => [130 + dx * 5, 40 + dy * 5, 200, 255]],
        [28, 52, 4, 12, (dx, dy) => [140 + dx * 5, 50 + dy * 5, 210, 255]],
        [20, 48, 4, 4, (dx, dy) => [150 + dx * 5, 60 + dy * 5, 220, 255]],
        [24, 48, 4, 4, (dx, dy) => [160 + dx * 5, 70 + dy * 5, 230, 255]],
    ];
    for (const [x0, y0, w, h, fn] of baseParts) {
        fillRect(pixels, x0, y0, w, h, fn);
    }
    return pixels;
}

test('head symmetry repair excludes front face (z = 7) and extrudes missing voxels on the other 5 faces using inner-layer texture', () => {
    const pixels = makeBaseSkin();
    const outerColor = [250, 12, 99, 255];

    // Asymmetric front face bangs (interior & top corner) must be excluded from both detection and repair
    setPx(pixels, 41, 10, outerColor);
    setPx(pixels, 47, 8, outerColor);

    // Paint one asymmetric outer pixel on each of the 5 non-face head surfaces (non-overlapping voxels):
    // 1. back (dx=1, dy=3) -> outer (57, 11) -> mirror back (dx=6, dy=3) -> outer (62, 11), base (30, 11)
    setPx(pixels, 57, 11, outerColor);
    // 2. top (dx=2, dy=3) -> outer (42, 3) -> mirror top (dx=5, dy=3) -> outer (45, 3), base (13, 3)
    setPx(pixels, 42, 3, outerColor);
    // 3. bottom (dx=2, dy=2) -> outer (50, 2) -> mirror bottom (dx=5, dy=2) -> outer (53, 2), base (21, 2)
    setPx(pixels, 50, 2, outerColor);
    // 4. left (dx=2, dy=4 -> x=7, y=3, z=5) -> outer (50, 12) -> mirror right (x=0, y=3, z=5 -> dx=5, dy=4) -> outer (37, 12), base (5, 12)
    setPx(pixels, 50, 12, outerColor);
    // 5. right (dx=1, dy=5 -> x=0, y=2, z=1) -> outer (33, 13) -> mirror left (x=7, y=2, z=1 -> dx=6, dy=5) -> outer (54, 13), base (22, 13)
    setPx(pixels, 33, 13, outerColor);

    const res = sym.repairBodyOuterSymmetry(pixels, 'head', { isSlim: false });
    assert.equal(res.before.isHeadSymmetric, false);
    assert.equal(res.repairedVoxelCount, 5);
    assert.equal(res.repairedPixelCount, 5);
    assert.deepEqual({ ...res.repairedByGroup }, { head: 5, body: 0, arms: 0, legs: 0 });
    assert.equal(res.after.isHeadSymmetric, true);
    assert.equal(res.after.headMissingCount, 0);

    // Front face mirrors must remain untouched (transparent)
    assert.deepEqual(getPx(res.repairedPixels, 46, 10), [0, 0, 0, 0], 'excluded head front face interior must not be extruded');
    assert.deepEqual(getPx(res.repairedPixels, 40, 8), [0, 0, 0, 0], 'excluded head front face corner must not be extruded');

    // Each newly extruded outer pixel MUST match its OWN inner-layer base texture (NOT outerColor!)
    const expectedPairs = [
        [[62, 11], [30, 11]],
        [[45, 3], [13, 3]],
        [[53, 2], [21, 2]],
        [[37, 12], [5, 12]],
        [[54, 13], [22, 13]],
    ];
    for (const [[ox, oy], [bx, by]] of expectedPairs) {
        assert.deepEqual(getPx(res.repairedPixels, ox, oy), getPx(pixels, bx, by), `outer (${ox},${oy}) uses base (${bx},${by})`);
        assert.notDeepEqual(getPx(res.repairedPixels, ox, oy), outerColor, 'must not copy mirrored outer color when inner exists');
    }

    // Original outer pixels remain untouched
    assert.deepEqual(getPx(res.repairedPixels, 41, 10), outerColor);
    assert.deepEqual(getPx(res.repairedPixels, 50, 12), outerColor);

    // Idempotent: running repair a second time changes 0 voxels
    const second = sym.repairBodyOuterSymmetry(res.repairedPixels, 'head', { isSlim: false });
    assert.equal(second.repairedVoxelCount, 0);
    assert.equal(second.repairedPixelCount, 0);
    assert.equal(second.after.isHeadSymmetric, true);
});

test('scope isolation: head repair preserves asymmetric limbs while full-body repair fixes head (excluding face), torso, arms (Classic & Slim), and legs', () => {
    for (const isSlim of [false, true]) {
        const pixels = makeBaseSkin({ isSlim });
        const armW = isSlim ? 3 : 4;
        const paint = [245, 25, 25, 255];

        // 0. Head front bang (excluded!) -> must stay untouched in both head & full-body repair
        setPx(pixels, 41, 10, paint);
        // 1. Head back (dx=1, dy=3) -> outer (57, 11) => missing outer (62, 11) from base (30, 11)
        setPx(pixels, 57, 11, paint);
        // 2. Body front (dx=1, dy=4) -> outer (21, 40) => missing outer (26, 40) from base (26, 24)
        setPx(pixels, 21, 40, paint);
        // 3. RightArm outer side (right face, dx=1, dy=5 -> x=0,y=6,z=1) -> outer (41, 41)
        //    mirrors to LeftArm outer side (left face, x=armW-1, y=6, z=1 -> dx=2, dy=5)
        //    LeftArm left base is (36 + armW + 2, 57), overlay is (+16, 0) -> (52 + armW + 2, 57)
        setPx(pixels, 41, 41, paint);
        // 4. LeftArm front (dx=0, dy=6 -> x=0, y=5, z=3) -> base (36, 58), overlay (52, 58)
        //    mirrors to RightArm front (x=armW-1, y=5, z=3 -> dx=armW-1, dy=6)
        //    RightArm front base is (44 + armW - 1, 26), overlay is (44 + armW - 1, 42)
        setPx(pixels, 52, 58, paint);
        // 5. RightLeg front (dx=1, dy=5 -> x=1, y=6, z=3) -> outer (5, 41)
        //    mirrors to LeftLeg front (x=2, y=6, z=3 -> dx=2, dy=5) -> base (22, 57), overlay (6, 57)
        setPx(pixels, 5, 41, paint);

        // Head-only repair must ONLY touch non-face head
        const headOnly = sym.repairBodyOuterSymmetry(pixels, 'head', { isSlim });
        assert.equal(headOnly.repairedVoxelCount, 1);
        assert.deepEqual({ ...headOnly.repairedByGroup }, { head: 1, body: 0, arms: 0, legs: 0 });
        assert.equal(headOnly.after.isHeadSymmetric, true);
        assert.equal(headOnly.after.isSymmetric, false);
        assert.equal(headOnly.after.totalMissingCount, 4);
        assert.deepEqual(getPx(headOnly.repairedPixels, 46, 10), [0, 0, 0, 0], 'head repair leaves head front face untouched');
        assert.deepEqual(getPx(headOnly.repairedPixels, 26, 40), [0, 0, 0, 0], 'head repair leaves torso untouched');
        assert.deepEqual(getPx(headOnly.repairedPixels, 6, 57), [0, 0, 0, 0], 'head repair leaves legs untouched');

        // Full-body repair must fix all 5 missing voxels using exact inner-layer textures (while still excluding head face!)
        const full = sym.repairBodyOuterSymmetry(pixels, 'full', { isSlim });
        assert.equal(full.repairedVoxelCount, 5);
        assert.deepEqual({ ...full.repairedByGroup }, { head: 1, body: 1, arms: 2, legs: 1 });
        assert.equal(full.after.isSymmetric, true);
        assert.equal(full.after.totalMissingCount, 0);

        assert.deepEqual(getPx(full.repairedPixels, 46, 10), [0, 0, 0, 0], 'full repair also leaves head front face untouched');
        assert.deepEqual(getPx(full.repairedPixels, 62, 11), getPx(pixels, 30, 11), 'head back repaired from inner');
        assert.deepEqual(getPx(full.repairedPixels, 26, 40), getPx(pixels, 26, 24), 'torso front repaired from inner');
        assert.deepEqual(
            getPx(full.repairedPixels, 52 + armW + 2, 57),
            getPx(pixels, 36 + armW + 2, 57),
            `leftArm outer side repaired from inner (isSlim=${isSlim})`,
        );
        assert.deepEqual(
            getPx(full.repairedPixels, 44 + armW - 1, 42),
            getPx(pixels, 44 + armW - 1, 26),
            `rightArm front repaired from inner (isSlim=${isSlim})`,
        );
        assert.deepEqual(getPx(full.repairedPixels, 6, 57), getPx(pixels, 22, 57), 'leftLeg front repaired from inner');

        // Slim discriminator pixel (47, 52) must stay transparent for Slim skins
        if (isSlim) {
            assert.equal(getPx(full.repairedPixels, 47, 52)[3], 0, 'slim discriminator pixel remains transparent');
        }
    }
});

test('transparent inner-layer fallback resolves cleanly to another base face, nearest base pixel, or mirrored outer color', () => {
    const pixels = new Uint8ClampedArray(64 * 64 * 4);
    // Back-top-left corner voxel (7, 7, 0) has outer back (56, 8) painted blue
    setPx(pixels, 56, 8, [10, 20, 240, 255]);
    // Target mirrored corner (0, 7, 0): direct base back (31, 8) is transparent,
    // but same voxel's base top (8, 0) is opaque emerald -> should use base top!
    setPx(pixels, 8, 0, [44, 188, 66, 255]);

    const res1 = sym.repairBodyOuterSymmetry(pixels, 'head', { isSlim: false });
    assert.deepEqual(getPx(res1.repairedPixels, 63, 8), [44, 188, 66, 255]);

    // When entire base head is blank, fall back to mirrored outer color with full opacity
    const blank = new Uint8ClampedArray(64 * 64 * 4);
    setPx(blank, 57, 10, [11, 22, 33, 255]);
    const res2 = sym.repairBodyOuterSymmetry(blank, 'head', { isSlim: false });
    assert.deepEqual(getPx(res2.repairedPixels, 62, 10), [11, 22, 33, 255]);
});

// 2. EditPage + real SymmetryFixModal integration tests (including StrictMode, live preview switching, apply & undo)
const editCompiled = build({
    stdin: {
        contents: `
            export { EditPage } from './src/pages/EditPage';
            export { default as zh } from './src/constants/locales/zh-hans';
            export { default as en } from './src/constants/locales/en';
        `,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    define: { 'import.meta.env.VITE_API_BASE_URL': '"https://api.example.test"' },
    external: ['react', 'react/jsx-runtime', 'react-router-dom'],
    plugins: [{
        name: 'editor-symmetry-boundaries',
        setup(b) {
            b.onResolve(
                { filter: /^(?:three|@iconify\/react)$|\/components\/(?:MC|utils)$/ },
                () => ({ path: 'editor-visuals', external: true }),
            );
        },
    }],
}).then(result => result.outputFiles[0].text);

async function mountEditPage({ initialPixels, openSymmetryFix = false, lang = 'zh', setupStorage }) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/edit', pretendToBeVisual: true });
    const { window } = dom;
    setupStorage?.(window);
    window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); this.open = true; };
    window.HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.open = false;
        queueMicrotask(() => this.dispatchEvent(new window.Event('close')));
    };
    window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 640, height: 480, left: 100, top: 80, right: 740, bottom: 560 });

    // Back every <canvas> with real 64x64 RGBA pixel storage so getImageData/putImageData/drawImage work end-to-end!
    const canvasBuffers = new WeakMap();
    const getBuf = canvas => {
        if (!canvasBuffers.has(canvas)) canvasBuffers.set(canvas, new Uint8ClampedArray(64 * 64 * 4));
        return canvasBuffers.get(canvas);
    };
    window.HTMLCanvasElement.prototype.getContext = function () {
        const buf = getBuf(this);
        return {
            fillStyle: '#000000',
            clearRect(x = 0, y = 0, w = 64, h = 64) {
                for (let py = y; py < y + h; py++) {
                    for (let px = x; px < x + w; px++) {
                        const d = (py * 64 + px) * 4;
                        buf[d] = buf[d + 1] = buf[d + 2] = buf[d + 3] = 0;
                    }
                }
            },
            fillRect(x, y, w, h) {
                const hex = String(this.fillStyle || '#000000').replace('#', '');
                const r = parseInt(hex.slice(0, 2), 16) || 0;
                const g = parseInt(hex.slice(2, 4), 16) || 0;
                const b = parseInt(hex.slice(4, 6), 16) || 0;
                for (let py = y; py < y + h; py++) {
                    for (let px = x; px < x + w; px++) {
                        const d = (py * 64 + px) * 4;
                        buf[d] = r; buf[d + 1] = g; buf[d + 2] = b; buf[d + 3] = 255;
                    }
                }
            },
            drawImage(src) {
                if (src && src._pixels) buf.set(src._pixels);
            },
            createImageData(w, h) {
                return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
            },
            putImageData(imgData, dx = 0, dy = 0) {
                for (let y = 0; y < imgData.height; y++) {
                    for (let x = 0; x < imgData.width; x++) {
                        const s = (y * imgData.width + x) * 4;
                        const d = ((dy + y) * 64 + (dx + x)) * 4;
                        buf[d] = imgData.data[s];
                        buf[d + 1] = imgData.data[s + 1];
                        buf[d + 2] = imgData.data[s + 2];
                        buf[d + 3] = imgData.data[s + 3];
                    }
                }
            },
            getImageData(sx, sy, sw, sh) {
                const out = new Uint8ClampedArray(sw * sh * 4);
                for (let y = 0; y < sh; y++) {
                    for (let x = 0; x < sw; x++) {
                        const s = ((sy + y) * 64 + (sx + x)) * 4;
                        const d = (y * sw + x) * 4;
                        out[d] = buf[s];
                        out[d + 1] = buf[s + 1];
                        out[d + 2] = buf[s + 2];
                        out[d + 3] = buf[s + 3];
                    }
                }
                return { data: out, width: sw, height: sh };
            },
        };
    };
    window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,c2tpbg==';

    const mcSnapshots = [];
    const imageLoads = [];
    const mcPropsHistory = [];
    const visuals = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        MC: props => {
            mcPropsHistory.push(props);
            const pixels = props.texture?.image ? new Uint8ClampedArray(getBuf(props.texture.image)) : null;
            mcSnapshots.push({ mode: props.mode, pixels });
            return React.createElement('div', { 'data-mc-preview': props.mode });
        },
        CanvasTexture: class {
            constructor(image) { this.image = image; this.needsUpdate = false; }
            dispose() { this.disposed = true; }
        },
        NearestFilter: 1,
        SRGBColorSpace: 'srgb',
        Skin2D: () => Promise.resolve(window.document.createElement('canvas')),
        isSlim: () => false,
        convertSkinLayout() {},
    };

    const location = {
        key: 'edit-loc-1',
        state: {
            textureUrl: 'data:image/png;base64,asym-skin',
            name: 'Asym Hero',
            openSymmetryFix,
        },
    };

    const mod = { exports: {} };
    vm.runInNewContext(await editCompiled, {
        module: mod,
        exports: mod.exports,
        console,
        window,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        HTMLDialogElement: window.HTMLDialogElement,
        ResizeObserver: class { observe() {} disconnect() {} },
        Image: class {
            constructor() {
                this.width = 64;
                this.height = 64;
                this._pixels = initialPixels;
            }
            set src(_value) {
                imageLoads.push(() => this.onload?.());
            }
        },
        fetch: async () => new Response('{}', { status: 200 }),
        require(name) {
            if (name === 'editor-visuals') return visuals;
            if (name === 'react-router-dom') return {
                useLocation: () => location,
                useNavigate: () => () => {},
            };
            return require(name);
        },
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const rootEl = window.document.getElementById('root');
    const root = createRoot(rootEl);
    const current = mod.exports[lang];

    await React.act(async () => {
        root.render(React.createElement(
            React.StrictMode,
            null,
            React.createElement(mod.exports.EditPage, { current }),
        ));
    });
    // Trigger initial skin image load
    await React.act(async () => {
        while (imageLoads.length) imageLoads.shift()();
        await new Promise(resolve => setImmediate(resolve));
    });

    const getEditorCanvasPixels = () => {
        const canvases = Array.from(window.document.querySelectorAll('canvas'));
        assert.ok(canvases.length >= 1, 'editor canvas exists');
        return new Uint8ClampedArray(getBuf(canvases[0]));
    };

    return {
        window,
        document: window.document,
        current,
        mcSnapshots,
        mcPropsHistory,
        getEditorCanvasPixels,
        cleanup: async () => {
            await React.act(async () => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

test('EditPage right-side Fix Asymmetry button previews head vs full-body repair, applies head repair, and supports Undo/Redo', async () => {
    const initialPixels = makeBaseSkin();
    const paint = [250, 40, 40, 255];
    // Asymmetric head front bang (excluded -> must stay untouched!)
    setPx(initialPixels, 41, 10, paint);
    // Asymmetric head back (57, 11) -> missing (62, 11) [base (30, 11)]
    setPx(initialPixels, 57, 11, paint);
    // Asymmetric body front (21, 40) -> missing (26, 40) [base (26, 24)]
    setPx(initialPixels, 21, 40, paint);

    const env = await mountEditPage({ initialPixels, openSymmetryFix: false, lang: 'zh' });
    try {
        // Right-side button exists and shows total missing count (2: head back + body front; head face excluded!)
        const btn = env.document.querySelector('[data-symmetry-fix-button="true"]');
        assert.ok(btn, 'right-side Fix Asymmetry button is rendered');
        assert.ok(btn.textContent.includes(env.current.edit.symmetryFix.button));
        assert.ok(btn.textContent.includes('2'));
        assert.equal(env.document.querySelector('dialog[data-symmetry-fix-modal="true"]'), null);

        // Open modal
        await React.act(async () => {
            btn.click();
            await new Promise(resolve => setImmediate(resolve));
        });
        const dialog = env.document.querySelector('dialog[data-symmetry-fix-modal="true"]');
        assert.ok(dialog, 'SymmetryFixModal opens as native <dialog> and stays open in StrictMode');
        assert.equal(dialog.getAttribute('closedby'), 'any');
        assert.equal(dialog.getAttribute('role'), null);
        assert.equal(dialog.getAttribute('aria-modal'), null);
        const headingId = dialog.getAttribute('aria-labelledby');
        assert.equal(env.document.getElementById(headingId).tagName, 'H1');

        // Mobile scrollability & reachable footer guarantees
        assert.ok(dialog.className.includes('overflow-y-auto'), 'dialog allows vertical scrolling instead of clipping');
        assert.ok(!dialog.className.split(/\s+/).includes('overflow-hidden'), 'dialog must not clip overflowing footer with overflow-hidden');
        const scrollBody = dialog.querySelector('[data-symmetry-fix-body="true"]');
        const previewStage = dialog.querySelector('[data-symmetry-fix-preview="true"]');
        const footer = dialog.querySelector('footer');
        assert.ok(scrollBody && scrollBody.className.includes('overflow-y-auto'), 'scrollable body container wraps upper sections');
        assert.ok(scrollBody.contains(env.document.getElementById(headingId)), 'header sits inside scrollable body');
        assert.ok(scrollBody.contains(previewStage), '3D preview sits inside scrollable body');
        assert.ok(!previewStage.className.split(/\s+/).includes('flex-1'), '3D preview uses explicit clamped height instead of conflicting flex-1');
        assert.ok(footer && !scrollBody.contains(footer), 'footer with confirm action remains pinned outside inner scroll region');
        assert.ok(footer.className.includes('shrink-0'), 'footer never shrinks out of view');
        assert.ok(footer.contains(dialog.querySelector('[data-symmetry-fix-apply="true"]')), 'confirm button lives in pinned footer');

        const css = fs.readFileSync(path.join(projectRoot, 'src/index.css'), 'utf8');
        assert.match(css, /\.symmetry-fix-dialog\s*\{[^}]*max-block-size:[^}]*safe-area-inset-bottom/s);
        assert.match(css, /@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.symmetry-fix-dialog\s*:where\(button\)[\s\S]*min-block-size:\s*44px/s);

        // Default tab is head repair: voxel preview has repaired head back (62, 11) but NOT head face (46, 10) or body (26, 40)
        const headTab = dialog.querySelector('[data-symmetry-scope="head"]');
        const fullTab = dialog.querySelector('[data-symmetry-scope="full"]');
        assert.equal(headTab.getAttribute('aria-selected'), 'true');
        assert.equal(fullTab.getAttribute('aria-selected'), 'false');

        const latestVoxel = () => env.mcSnapshots.filter(s => s.mode === 'voxel').at(-1).pixels;
        assert.deepEqual(getPx(latestVoxel(), 62, 11), getPx(initialPixels, 30, 11), 'head preview fills missing head back pixel from inner layer');
        assert.deepEqual(getPx(latestVoxel(), 46, 10), [0, 0, 0, 0], 'head preview excludes head front face');
        assert.deepEqual(getPx(latestVoxel(), 26, 40), [0, 0, 0, 0], 'head preview does not touch body pixel');

        // Switch to full-body preview -> voxel preview fills head back and body front (still excluding head face!)
        await React.act(async () => fullTab.click());
        assert.equal(fullTab.getAttribute('aria-selected'), 'true');
        assert.deepEqual(getPx(latestVoxel(), 62, 11), getPx(initialPixels, 30, 11));
        assert.deepEqual(getPx(latestVoxel(), 46, 10), [0, 0, 0, 0]);
        assert.deepEqual(getPx(latestVoxel(), 26, 40), getPx(initialPixels, 26, 24), 'full-body preview fills missing body pixel from inner layer');

        // Toggle Before preview -> shows original unmodified skin
        const beforeBtn = dialog.querySelector('[data-symmetry-preview-mode="before"]');
        await React.act(async () => beforeBtn.click());
        assert.deepEqual(getPx(latestVoxel(), 62, 11), [0, 0, 0, 0], 'Before preview restores original transparent pixel');
        assert.deepEqual(getPx(latestVoxel(), 26, 40), [0, 0, 0, 0]);

        // Switch back to head tab and click Apply -> updates EditPage canvas for head back ONLY
        await React.act(async () => headTab.click());
        const applyBtn = dialog.querySelector('[data-symmetry-fix-apply="true"]');
        await React.act(async () => {
            applyBtn.click();
            await new Promise(resolve => setImmediate(resolve));
        });
        assert.equal(env.document.querySelector('dialog[data-symmetry-fix-modal="true"]'), null, 'modal closes after apply');

        const afterHeadApply = env.getEditorCanvasPixels();
        assert.deepEqual(getPx(afterHeadApply, 62, 11), getPx(initialPixels, 30, 11), 'editor canvas head back pixel repaired from inner layer');
        assert.deepEqual(getPx(afterHeadApply, 46, 10), [0, 0, 0, 0], 'editor canvas head front face remains untouched');
        assert.deepEqual(getPx(afterHeadApply, 26, 40), [0, 0, 0, 0], 'editor canvas torso pixel still untouched');
        assert.ok(btn.textContent.includes('1'), 'right-side badge updates to remaining 1 body voxel');

        // Click Undo -> reverts head repair cleanly!
        const undoBtn = env.document.querySelector(`button[title="${env.current.edit.undo}"]`);
        assert.ok(undoBtn && !undoBtn.disabled, 'Undo button is enabled after symmetry fix');
        await React.act(async () => undoBtn.click());
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 62, 11), [0, 0, 0, 0], 'Undo reverts symmetry repair');
        assert.ok(btn.textContent.includes('2'), 'Undo restores badge count back to 2');

        // Click Redo -> reapplies head repair!
        const redoBtn = env.document.querySelector(`button[title="${env.current.edit.redo}"]`);
        assert.ok(redoBtn && !redoBtn.disabled, 'Redo button is enabled after undo');
        await React.act(async () => redoBtn.click());
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 62, 11), getPx(initialPixels, 30, 11), 'Redo reapplies symmetry repair');
    } finally {
        await env.cleanup();
    }
});

test('EditPage auto-opens SymmetryFixModal when navigated with openSymmetryFix: true and full-body apply clears all asymmetry', async () => {
    const initialPixels = makeBaseSkin();
    const paint = [250, 40, 40, 255];
    setPx(initialPixels, 41, 10, paint); // head front bang (excluded!)
    setPx(initialPixels, 57, 11, paint); // head back -> missing (62, 11)
    setPx(initialPixels, 5, 41, paint);  // rightLeg -> missing leftLeg (6, 57)

    const env = await mountEditPage({ initialPixels, openSymmetryFix: true, lang: 'en' });
    try {
        const dialog = env.document.querySelector('dialog[data-symmetry-fix-modal="true"]');
        assert.ok(dialog, 'SymmetryFixModal opens automatically when arriving from 3D Print / Origami Fix link');
        assert.equal(dialog.querySelector('[data-symmetry-scope="head"]').getAttribute('aria-selected'), 'true');

        // Switch to full-body scope and apply
        await React.act(async () => dialog.querySelector('[data-symmetry-scope="full"]').click());
        await React.act(async () => {
            dialog.querySelector('[data-symmetry-fix-apply="true"]').click();
            await new Promise(resolve => setImmediate(resolve));
        });

        const repaired = env.getEditorCanvasPixels();
        assert.deepEqual(getPx(repaired, 46, 10), [0, 0, 0, 0]);
        assert.deepEqual(getPx(repaired, 62, 11), getPx(initialPixels, 30, 11));
        assert.deepEqual(getPx(repaired, 6, 57), getPx(initialPixels, 22, 57));

        // Re-opening modal now shows symmetric state and disables Apply
        const btn = env.document.querySelector('[data-symmetry-fix-button="true"]');
        await React.act(async () => {
            btn.click();
            await new Promise(resolve => setImmediate(resolve));
        });
        const reopened = env.document.querySelector('dialog[data-symmetry-fix-modal="true"]');
        assert.ok(reopened);
        assert.equal(reopened.querySelector('[data-symmetry-fix-apply="true"]').disabled, true);
        assert.equal(
            reopened.textContent.split(env.current.edit.symmetryFix.headSymmetric).length - 1,
            1,
            'symmetric head message is rendered once, not duplicated in footer',
        );
        await React.act(async () => reopened.querySelector('[data-symmetry-scope="full"]').click());
        assert.equal(
            reopened.textContent.split(env.current.edit.symmetryFix.fullSymmetric).length - 1,
            1,
            'symmetric full-body message is rendered once, not duplicated in footer',
        );
    } finally {
        await env.cleanup();
    }
});

test('EditPage compares against the loaded skin after undo history rolls over, excluding the hover pixel', async () => {
    const env = await mountEditPage({ initialPixels: makeBaseSkin(), lang: 'en' });
    try {
        const { document, current } = env;
        const editor = () => env.mcPropsHistory.filter(p => p.mode === 'plane').at(-1);
        const trigger = () => document.querySelector(`button[title="${current.skinDiff.unsaved}"]`);
        const click = button => React.act(async () => button.click());
        const dialog = () => document.querySelector('dialog.skin-diff-dialog[open]');
        const dismiss = () => React.act(async () => dialog().close());
        const button = text => [...dialog().querySelectorAll('button')].find(b => b.textContent.startsWith(text));

        await React.act(async () => editor().onHover(42, 9));
        await click(trigger());
        assert.ok(dialog().textContent.includes(current.skinDiff.unchanged));
        assert.equal(dialog().querySelectorAll('canvas').length, 3);
        await dismiss();
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 42, 9), [0, 0, 0, 0]);

        await React.act(async () => {
            for (let i = 0; i < 56; i++) {
                editor().onPaint(40 + i % 8, 8 + Math.floor(i / 8));
                editor().onPaintEnd();
            }
        });
        assert.equal(trigger().textContent, current.skinDiff.button + '56');
        await React.act(async () => editor().onHover(40, 15));
        await click(trigger());
        assert.equal(button(current.skinDiff.allLayers).textContent, current.skinDiff.allLayers + ' 56');
        await click(button(current.edit.pickerInnerLayer));
        assert.ok(dialog().textContent.includes(current.skinDiff.unchanged));
        await click(button(current.edit.pickerOuterLayer));
        await click(button(current.skinDiff.inspect));
        assert.match(dialog().textContent, /UV \(40, 8\)/);
        assert.match(dialog().textContent, /Original#00000000→Current#FF0000FF/);
        await click(dialog().querySelector(`button[aria-label="${current.skinDiff.next}"]`));
        assert.match(dialog().textContent, /UV \(41, 8\)/);
        await dismiss();
        assert.equal(dialog(), null);
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 40, 15), [0, 0, 0, 0]);
        await click(document.querySelector(`button[title="${current.edit.undo}"]`));
        assert.equal(trigger().textContent, current.skinDiff.button + '55');
        await click(document.querySelector(`button[title="${current.edit.redo}"]`));
        assert.equal(trigger().textContent, current.skinDiff.button + '56');
    } finally { await env.cleanup(); }
});

const paletteKey = 'skinEditor.palette.v1';
const swatches = env => [...env.document.querySelectorAll('button[style*="background-color"]')];

test('EditPage restores the selected color separately from the last ten distinct painted colors', async () => {
    const env = await mountEditPage({ initialPixels: makeBaseSkin() });
    let saved;
    try {
        const presets = swatches(env);
        const input = env.document.querySelector('input[type="color"]');
        const used = [];
        for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 3]) {
            await React.act(async () => presets[index].click());
            used.push(input.value);
            await React.act(async () => env.mcPropsHistory.at(-1).onPaint(42, 9));
        }
        await React.act(async () => presets[11].click());
        saved = env.window.localStorage.getItem(paletteKey);
        assert.deepEqual(JSON.parse(saved), {
            currentColor: input.value,
            recentColors: [...new Set(used.reverse())].slice(0, 10),
        });
    } finally { await env.cleanup(); }

    const reopened = await mountEditPage({
        initialPixels: makeBaseSkin(),
        setupStorage: window => window.localStorage.setItem(paletteKey, saved),
    });
    try {
        const input = reopened.document.querySelector('input[type="color"]');
        const { currentColor, recentColors } = JSON.parse(saved);
        assert.equal(input.value, currentColor);
        await React.act(async () => reopened.mcPropsHistory.at(-1).onPaint(42, 9));
        assert.deepEqual(getPx(reopened.getEditorCanvasPixels(), 42, 9), [0x34, 0x25, 0x1f, 255]);
        await React.act(async () => swatches(reopened)[1].click());
        assert.equal(input.value, recentColors[0]);
    } finally { await reopened.cleanup(); }
});

test('EditPage keeps painting with corrupt or inaccessible local storage', async () => {
    for (const setupStorage of [
        window => window.localStorage.setItem(paletteKey, '{broken'),
        window => window.localStorage.setItem(paletteKey, JSON.stringify({
            currentColor: 'red', recentColors: [null, '#abc', 123, 'invalid'],
        })),
        window => {
            const denied = () => { throw new window.DOMException('Blocked', 'SecurityError'); };
            window.Storage.prototype.getItem = denied;
            window.Storage.prototype.setItem = denied;
        },
    ]) {
        const env = await mountEditPage({ initialPixels: makeBaseSkin(), setupStorage });
        try {
            assert.equal(env.document.querySelector('input[type="color"]').value, '#ff0000');
            await React.act(async () => swatches(env)[0].click());
            await React.act(async () => env.mcPropsHistory.at(-1).onPaint(42, 9));
            assert.deepEqual(getPx(env.getEditorCanvasPixels(), 42, 9), [0xff, 0x59, 0x5e, 255]);
        } finally { await env.cleanup(); }
    }
});

test('EditPage color picker shows live original-color preview, picks exact unlit sRGB hex, and never paints during pick', async () => {
    const initialPixels = makeBaseSkin();
    // Exact known unlit original sRGB colors on outer head (45, 10) and inner head (9, 11)
    setPx(initialPixels, 45, 10, [0x8c, 0x48, 0x28, 255]);
    setPx(initialPixels, 9, 11, [0x2d, 0x6e, 0xd2, 255]);

    const env = await mountEditPage({ initialPixels, openSymmetryFix: false, lang: 'zh' });
    try {
        const latestEditorMC = () => env.mcPropsHistory.filter(p => p.mode === 'plane').at(-1);

        // Before switching to picker, simulate a pencil hover preview on (45, 10)
        await React.act(async () => latestEditorMC().onHover(45, 10));
        // Switching to picker must immediately restore the hover preview pixel on canvas!
        const pickerBtn = env.document.querySelector(`button[title="${env.current.edit.colorPicker}"]`);
        assert.ok(pickerBtn);
        await React.act(async () => pickerBtn.click());
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 45, 10), [0x8c, 0x48, 0x28, 255], 'switching to picker restores hover pixel');

        // In picker mode, onPaint/onHover are disabled and onPick/onPickHover are enabled
        assert.equal(latestEditorMC().onPaint, undefined);
        assert.equal(latestEditorMC().onHover, undefined);
        assert.equal(typeof latestEditorMC().onPick, 'function');
        assert.equal(typeof latestEditorMC().onPickHover, 'function');

        // Live picker hover shows original hex & layer badge without modifying canvas
        await React.act(async () => latestEditorMC().onPickHover(45, 10, true));
        const preview = env.document.querySelector('[data-picker-preview="true"]');
        assert.ok(preview, 'picker hover readout renders');
        assert.ok(preview.textContent.includes('#8C4828'));
        assert.ok(preview.textContent.includes(env.current.edit.pickerOuterLayer));

        // Picking outer pixel sets exact original hex #8c4828, clears preview, and returns to pencil
        await React.act(async () => latestEditorMC().onPick(45, 10, true));
        const colorInput = env.document.querySelector('input[type="color"]');
        assert.equal(colorInput.value, '#8c4828', 'picks exact unlit original sRGB color');
        assert.equal(env.document.querySelector('[data-picker-preview="true"]'), null);
        assert.equal(typeof latestEditorMC().onPaint, 'function', 'returns to pencil tool after picking');
        assert.deepEqual(getPx(env.getEditorCanvasPixels(), 45, 10), [0x8c, 0x48, 0x28, 255], 'picking never mutates skin pixels');

        // Pick inner pixel (9, 11) -> exact original #2d6ed2
        await React.act(async () => pickerBtn.click());
        await React.act(async () => latestEditorMC().onPickHover(9, 11, false));
        assert.ok(env.document.querySelector('[data-picker-preview="true"]').textContent.includes(env.current.edit.pickerInnerLayer));
        await React.act(async () => latestEditorMC().onPick(9, 11, false));
        assert.equal(colorInput.value, '#2d6ed2');
    } finally {
        await env.cleanup();
    }
});

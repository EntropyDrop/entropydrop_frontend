const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const THREE = require('three');

const code = buildSync({
    entryPoints: [path.resolve(__dirname, '../src/pages/figure/print/FigurePreview.tsx')],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'three', 'three/*'],
}).outputFiles[0].text;

test('assembly animation checkbox defaults on, applies stickers before assembling, omits voxel switch with light gray step edges', async () => {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true });
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 900, height: 650, left: 0, top: 0 });

    let nextRafId = 1;
    const rafCallbacks = new Map();
    dom.window.requestAnimationFrame = (cb) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
    };
    dom.window.cancelAnimationFrame = (id) => {
        rafCallbacks.delete(id);
    };

    const renderers = [];
    class Renderer {
        constructor() { this.domElement = document.createElement('canvas'); this.shadowMap = {}; renderers.push(this); }
        setPixelRatio() {} setSize() {} dispose() {} forceContextLoss() {}
        render(scene, camera) { this.scene = scene; this.camera = camera; }
    }
    class Orbit extends THREE.EventDispatcher {
        constructor() { super(); this.target = new THREE.Vector3(); }
        update() {} dispose() {}
    }
    class Transform extends THREE.EventDispatcher {
        constructor() { super(); this.helper = new THREE.Group(); }
        setMode() {} setSpace() {} setSize() {} dispose() {} detach() {}
        getHelper() { return this.helper; }
    }
    const module = { exports: {} };
    vm.runInNewContext(code, { module, exports: module.exports, console, window: dom.window, document,
        ResizeObserver: class { constructor(callback) { this.callback = callback; } observe() { this.callback(); } disconnect() {} },
        require(name) {
            if (name === 'three') return { ...THREE, WebGLRenderer: Renderer };
            if (name.endsWith('/OrbitControls.js')) return { OrbitControls: Orbit };
            if (name.endsWith('/TransformControls.js')) return { TransformControls: Transform };
            return require(name);
        },
    });
    const geometry = new THREE.BoxGeometry(8, 8, 8).toNonIndexed();
    const count = geometry.getAttribute('position').count;
    // First 6 vertices (+X face): colored sticker face (matching voxelColor).
    // Remaining vertices: bare white step wall (white printed color, red voxelColor).
    const blank = Math.fround(new THREE.Color(0xe8e8e8).r);
    geometry.setAttribute('stickerCoverage', new THREE.BufferAttribute(new Float32Array(count).fill(1, 0, 6), 1));
    const printedColors = new Float32Array(count * 3);
    const voxelColors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        if (i < 6) {
            printedColors[i * 3] = 0.2; printedColors[i * 3 + 1] = 0.8; printedColors[i * 3 + 2] = 0.4;
            voxelColors[i * 3] = 0.2; voxelColors[i * 3 + 1] = 0.8; voxelColors[i * 3 + 2] = 0.4;
        } else {
            printedColors[i * 3] = 1; printedColors[i * 3 + 1] = 1; printedColors[i * 3 + 2] = 1;
            voxelColors[i * 3] = 1; voxelColors[i * 3 + 1] = 0; voxelColors[i * 3 + 2] = 0;
        }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(printedColors, 3));
    geometry.setAttribute('voxelColor', new THREE.BufferAttribute(voxelColors, 3));
    let sourceDisposed = false, previewDisposed = false;
    geometry.addEventListener('dispose', () => { sourceDisposed = true; });
    const parts = [{ id: 'head', meshes: [{ geometry }], position: [0, 0, 0], cutters: [] }];
    const root = createRoot(document.getElementById('root'));
    try {
        const preview = React.createElement(module.exports.FigurePreview, {
            parts, isSlim: false, modelType: 'cute10',
            partLabels: { head: 'Head' }, assemblyLabels: { toggle: 'Assembly animation', hint: 'Animate stickers & assembly', legend: 'Connections', neck: 'Neck', hips: 'Hips', shoulders: 'Shoulders', tubes: 'Tubes', parts: {} },
            onError: () => assert.fail('preview failed'),
        });
        await React.act(async () => root.render(preview));
        assert.equal(document.querySelector('[role=switch]'), null, 'voxel mode switch is removed');
        assert.deepEqual(Array.from(document.querySelectorAll('button'), b => b.textContent), []);
        const checkbox = document.querySelector('input[type="checkbox"][name="assemblyDemo"]');
        assert.ok(checkbox, 'assembly animation checkbox is rendered');
        assert.equal(checkbox.checked, true, 'assembly animation defaults to checked');
        const label = document.querySelector(`label[for="${checkbox.id}"]`);
        assert.ok(label && label.textContent.includes('Assembly animation'), 'checkbox has accessible label');
        assert.ok(rafCallbacks.size > 0, 'assembly animation RAF loop starts automatically');

        await React.act(async () => root.render(React.cloneElement(preview, { covered: true })));
        assert.equal(rafCallbacks.size, 0, 'full-page checkout pauses the hidden animation');
        await React.act(async () => root.render(preview));
        assert.equal(renderers.length, 1, 'closing checkout reuses the same renderer');
        assert.ok(rafCallbacks.size > 0, 'closing checkout resumes animation');
        const renderer = renderers[0];
        assert.equal(renderer.shadowMap.type, THREE.PCFShadowMap);
        const world = renderer.scene.children[0];
        const pivot = world.children[0];
        const content = pivot.children[0];
        const mesh = content.children[0];
        const stickerSheet = world.children[world.children.length - 1];
        mesh.geometry.addEventListener('dispose', () => { previewDisposed = true; });

        // At p = 0: body starts light gray blank, flat sticker sheet rests visibly in front with die-cut sticker
        assert.equal(mesh.geometry.getAttribute('color').getX(0), blank, 'stickered face starts light gray blank at p=0');
        assert.equal(mesh.geometry.getAttribute('color').getY(6), blank, 'step wall stays light gray (voxel mode off)');
        assert.equal(stickerSheet.visible, true, 'flat sticker sheet is visible at p=0');
        const stickerPatchHolder = stickerSheet.children[1];
        assert.ok(stickerPatchHolder && stickerPatchHolder.visible, 'die-cut sticker sits visibly on flat sheet at p=0');
        assert.ok(stickerPatchHolder.position.x > 4, 'flat sticker sheet rests in front of light gray blank part');
        // Source geometry must never be mutated
        assert.ok(Math.abs(geometry.getAttribute('color').getX(0) - 0.2) < 1e-6);

        // Step through sticker phase + assembly phase (7.2 seconds)
        const initialZ = pivot.position.z;
        let now = 0;
        for (let step = 0; step < 72; step++) {
            now += 100;
            const entries = Array.from(rafCallbacks.entries());
            rafCallbacks.clear();
            for (const [, cb] of entries) cb(now);
        }
        assert.ok(pivot.position.z < initialZ - 1, 'head lowers toward assembled pose after stickers land');
        assert.equal(stickerSheet.visible, false, 'flat sticker sheet fades out after all stickers apply');
        assert.ok(Math.abs(mesh.geometry.getAttribute('color').getX(0) - 0.2) < 1e-6, 'stickered face displays printed color after landing');

        // Uncheck assembly animation -> cancels RAF loop, hides sticker sheet, restores native printed colors
        await React.act(async () => checkbox.click());
        assert.equal(checkbox.checked, false);
        assert.equal(rafCallbacks.size, 0, 'unchecking cancels active RAF loop');
        assert.equal(stickerSheet.visible, false, 'flat sticker sheet hidden when unchecked');
        assert.ok(Math.abs(mesh.geometry.getAttribute('color').getX(0) - 0.2) < 1e-6);
        assert.equal(mesh.geometry.getAttribute('color').getY(6), blank, 'light gray step edge preserved when unchecked');
        const assembledPos = pivot.position.clone();

        // Re-check assembly animation -> restarts RAF loop from light gray blank + flat sticker sheet pose
        await React.act(async () => checkbox.click());
        assert.equal(checkbox.checked, true);
        assert.ok(rafCallbacks.size > 0, 're-checking resumes RAF loop');
        assert.ok(pivot.position.z > assembledPos.z + 1, 're-checking starts from separated pose');
        assert.equal(stickerSheet.visible, true, 're-checking shows flat sticker sheet again');
        assert.equal(mesh.geometry.getAttribute('color').getX(0), blank, 're-checking returns body to light gray blank before stickers apply');
        assert.equal(renderers.length, 1);

        // FE-STU-14: webglcontextlost stops the rAF loop and ignores restarts until webglcontextrestored
        let lostErrors = 0;
        const origRender = renderer.render.bind(renderer);
        let renderCalls = 0;
        renderer.render = (...args) => { renderCalls++; return origRender(...args); };
        await React.act(async () => root.render(React.createElement(module.exports.FigurePreview, {
            parts, isSlim: false, modelType: 'cute10',
            partLabels: { head: 'Head' }, assemblyLabels: { toggle: 'Assembly animation', hint: 'Animate stickers & assembly', legend: 'Connections', neck: 'Neck', hips: 'Hips', shoulders: 'Shoulders', tubes: 'Tubes', parts: {} },
            onError: () => { lostErrors++; },
        })));
        const activeRenderer = renderers[renderers.length - 1];
        let activeRenderCalls = 0;
        const activeOrigRender = activeRenderer.render.bind(activeRenderer);
        activeRenderer.render = (...args) => { activeRenderCalls++; return activeOrigRender(...args); };
        const lostEvent = new dom.window.Event('webglcontextlost', { cancelable: true });
        activeRenderer.domElement.dispatchEvent(lostEvent);
        assert.equal(lostEvent.defaultPrevented, true);
        assert.equal(lostErrors, 1);
        assert.equal(rafCallbacks.size, 0, 'webglcontextlost cancels active rAF loop');
        const callsAfterLoss = activeRenderCalls;
        dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
        assert.equal(rafCallbacks.size, 0, 'visibilitychange does not restart rAF while context is lost');
        assert.equal(activeRenderCalls, callsAfterLoss);
        activeRenderer.domElement.dispatchEvent(new dom.window.Event('webglcontextrestored'));
        assert.ok(rafCallbacks.size > 0, 'webglcontextrestored resumes active rAF loop');
        assert.ok(activeRenderCalls > callsAfterLoss);
        assert.equal(renderCalls >= 0, true);
    } finally {
        await React.act(async () => root.unmount());
        assert.equal(previewDisposed, true);
        assert.equal(sourceDisposed, false);
        geometry.dispose();
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

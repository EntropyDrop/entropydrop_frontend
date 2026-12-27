const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Route, Routes } = require('react-router-dom');

const compiled = build({
    stdin: {
        contents: `export { EditPage } from './src/pages/EditPage';
            export { default as current } from './src/constants/locales/en';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-router-dom', 'editor-visuals'],
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    // Keep saving, license resolution and authentication real; replace graphics.
    plugins: [{ name: 'editor-visuals', setup(build) {
        build.onResolve({ filter: /^(?:three|@iconify\/react)$|\/components\/(?:MC|utils)$/ },
            () => ({ path: 'editor-visuals', external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

async function mount({ isPro = true, parent = null, previewFails = false, startEmpty = false, confirmImport = true, onUpload } = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/edit' });
    const { window } = dom;
    window.localStorage.setItem('token', 'editor-user');
    const writes = [];
    const imageLoads = [];
    const pixels = new Uint8ClampedArray(64 * 64 * 4);
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };
    window.HTMLCanvasElement.prototype.getContext = () => ({
        clearRect() { pixels.fill(0); }, drawImage() {}, putImageData() {}, fillRect() {},
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
        getImageData: (x, y, width, height) => ({ data: pixels.slice(0, width * height * 4), width, height }),
    });
    window.HTMLCanvasElement.prototype.toBlob = callback => callback(new Blob(['skin'], { type: 'image/png' }));
    window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,c2tpbg==';
    const visuals = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        MC: ({ flatLighting, litMaterials, unifiedArms }) => React.createElement('div', {
            'data-model-preview': true, 'data-flat-lighting': flatLighting, 'data-lit-materials': litMaterials,
            'data-unified-arms': unifiedArms,
        }),
        CanvasTexture: class { dispose() {} }, NearestFilter: 1, SRGBColorSpace: 'srgb',
        Skin2D: () => new Promise(resolve => imageLoads.push(() => resolve(window.document.createElement('canvas')))),
        isSlim: () => false, convertSkinLayout() {},
    };
    const module = { exports: {} };
    vm.runInNewContext(await compiled, {
        module, exports: module.exports,
        require: name => name === 'editor-visuals' ? visuals : require(name),
        window, localStorage: window.localStorage, document: window.document, navigator: window.navigator,
        ResizeObserver: class { observe() {} disconnect() {} },
        Image: class { width = 64; height = 64; set src(value) { imageLoads.push(() => this.onload?.()); } },
        FileReader: class { readAsDataURL() { queueMicrotask(() => this.onload?.({ target: { result: 'data:image/png;base64,c2tpbg==' } })); } },
        fetch: async (input, options) => {
            const url = new URL(input);
            let data;
            if (options.method === 'POST') {
                writes.push({ path: url.pathname, body: options.body });
                if (onUpload) return onUpload();
                data = { id: 'saved' };
            } else if (url.pathname === '/api/licenses/preview') {
                if (previewFails) return new Response('{}', { status: 403 });
                const activeParent = url.searchParams.get('parent') ? parent : null;
                data = { code: activeParent ? (String(activeParent.creator.id) === '42' ? activeParent.license.code : 'cc-by-nc-4.0')
                    : url.searchParams.get('source_rights') === 'original' ? 'original-work' : 'source-license',
                    is_pro: isPro, parent_is_private: activeParent?.is_public === false, public_license: 'cc-by-nc-4.0' };
            } else data = url.pathname === '/api/users/me' ? { id: '42', is_pro: isPro } : parent;
            return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
        },
        Headers, Request, Response, URL, URLSearchParams, FormData, Blob, AbortController, DOMException, atob,
        Event: window.Event, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, console,
    });
    const { EditPage, current } = module.exports;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window; global.document = window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(window.document.getElementById('root'));
    const state = parent ? { textureUrl: 'https://cdn.example.test/skin.png', passedLogId: parent.id, isPublic: parent.is_public, name: parent.name } : undefined;
    await React.act(() => root.render(React.createElement(MemoryRouter,
        { initialEntries: [{ pathname: '/skin/edit', state }] },
        React.createElement(Routes, null,
            React.createElement(Route, { path: '/skin/edit', element: React.createElement(EditPage, { current }) }),
            React.createElement(Route, { path: '/skin/collection', element: React.createElement('div', { 'data-collections-page': 'true' }, 'Collections') }),
        ))));
    await React.act(async () => { await new Promise(resolve => setImmediate(resolve)); });
    const env = {
        node: window.document.getElementById('root'), window, current, writes, pixels,
        async close() {
            await React.act(() => root.unmount());
            global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
    await React.act(async () => {
        for (const load of imageLoads.splice(0)) load();
        await new Promise(resolve => setImmediate(resolve));
    });
    env.pickImport = async () => {
        const input = env.node.querySelector('#import-input');
        Object.defineProperty(input, 'files', { value: [new File(['skin'], 'skin.png', { type: 'image/png' })], configurable: true });
        await React.act(async () => {
            input.dispatchEvent(new window.Event('change', { bubbles: true }));
            await new Promise(resolve => setImmediate(resolve));
            for (const load of imageLoads.splice(0)) load();
        });
    };
    if (!parent && !startEmpty) {
        await env.pickImport();
        if (confirmImport) await click(env, env.current.edit.confirmImport);
    }
    return env;
}

async function click(env, text) {
    const button = [...env.node.querySelectorAll('button')].find(node =>
        node.title === text || node.textContent === text || [...node.children].some(child => child.textContent === text));
    assert.ok(button, `Missing button: ${text}`);
    assert.equal(button.disabled, false);
    await React.act(async () => {
        button.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        await new Promise(resolve => setImmediate(resolve));
    });
}

test('empty editor offers Collections alongside Discover and local import', async () => {
    const env = await mount({ startEmpty: true });
    try {
        assert.equal(env.node.querySelector('a[href="/skin/"]').textContent, env.current.edit.discoverSkins);
        assert.ok(env.node.textContent.includes(env.current.edit.importTitle));
        const link = env.node.querySelector('a[href="/skin/collection"]');
        assert.equal(link.textContent, env.current.figurePrint.chooseCollection);
        await React.act(async () => link.click());
        assert.ok(env.node.querySelector('[data-collections-page]'));
    } finally { await env.close(); }
});

for (const isPro of [false, true]) {
    test(`editor public imports preserve source rights for ${isPro ? 'Pro' : 'Free'} accounts`, async () => {
        const env = await mount({ isPro });
        try {
            const trigger = [...env.node.querySelectorAll('button')].find(button => button.title === env.current.edit.publish);
            assert.ok(trigger, 'Shows Publish button for non-private sources');
            assert.ok(trigger.querySelector('[data-icon="pixelarticons:cloud-upload"]'));
            await click(env, env.current.edit.publish);
            assert.ok(env.node.textContent.includes(env.current.edit.publishOrSave));
            assert.ok(env.node.textContent.includes(env.current.edit.publicSaveLicenseNotice));
            assert.equal(env.node.textContent.includes(env.current.skinLicense.yourRights), false);
            assert.equal(env.node.querySelector('[role="radiogroup"]'), null);
            assert.equal(env.node.textContent.includes(env.current.skinLicense.sourceTitle), false);
            await click(env, env.current.edit.saveAsPublic);
            assert.equal(env.node.querySelector('[role="dialog"]'), null, 'Public publish submits directly without a redundant confirmation modal');
            assert.equal(env.writes.length, 1);
            assert.equal(env.writes[0].path, '/api/collections/creations_public/upload');
            assert.equal(env.writes[0].body.get('mode'), 'human_upload');
            assert.equal(env.writes[0].body.has('source_rights'), false);
            assert.equal(env.writes[0].body.get('license_consent'), 'true');
            assert.equal(env.writes[0].body.has('requested_license'), false);
            assert.equal(env.writes[0].body.get('public_license_consent'), 'true');
        } finally { await env.close(); }
    });
}

test('editor private imports keep source rights without public confirmation or license choice', async () => {
    const env = await mount();
    try {
        await click(env, env.current.edit.publish);
        assert.equal(env.node.querySelector('[role="radiogroup"]'), null);
        assert.ok(env.node.textContent.includes(env.current.edit.privateSaveLicenseNotice));
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[0].path, '/api/collections/creations_private/upload');
        assert.equal(env.writes[0].body.has('source_rights'), false);
        assert.equal(env.writes[0].body.get('license_consent'), 'true');
        assert.equal(env.writes[0].body.get('public_license_consent'), 'false');
    } finally { await env.close(); }
});

test('existing private edits inherit without a license panel or public prompt and fall back to Save trigger', async () => {
    const env = await mount({ parent: { id: 'private-parent', is_public: false,
        creator: { id: '42' }, license: { code: 'entropydrop-commercial-1.0' } } });
    try {
        assert.equal([...env.node.querySelectorAll('button')].some(button => button.title === env.current.edit.publish), false);
        const trigger = [...env.node.querySelectorAll('button')].find(button => button.title === env.current.edit.collect);
        assert.ok(trigger, 'Falls back to Save button for private parent skins');
        assert.ok(trigger.querySelector('[data-icon="pixelarticons:lock"]'));
        await click(env, env.current.edit.collect);
        assert.ok(env.node.textContent.includes(env.current.edit.saveToPrivateCreations));
        assert.equal(env.node.textContent.includes(env.current.skinLicense.yourRights), false);
        assert.ok(env.node.textContent.includes(env.current.skinLicense.privateInherited));
        const publicSave = [...env.node.querySelectorAll('button')].find(node => node.textContent === env.current.edit.saveAsPublic);
        assert.equal(publicSave.disabled, true);
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[0].body.get('parent'), 'private-parent');
        assert.equal(env.writes[0].body.has('source_rights'), false);
        assert.equal(env.writes[0].body.has('requested_license'), false);
    } finally { await env.close(); }
});

test('import requires upload/edit confirmation and allows canceling then choosing the same file', async () => {
    const env = await mount({ confirmImport: false });
    try {
        assert.ok(env.node.textContent.includes(env.current.edit.importRightsMessage));
        assert.equal([...env.node.querySelectorAll('button')].some(button => button.title === env.current.edit.publish || button.title === env.current.edit.collect), false);
        assert.equal(env.writes.length, 0);
        await click(env, env.current.modal.cancel);
        assert.equal(env.node.querySelector('[role="dialog"]'), null);
        await env.pickImport();
        await click(env, env.current.edit.confirmImport);
        assert.equal(env.node.querySelector('a[href="/skin/collection"]'), null);
        await click(env, env.current.edit.publish);
        assert.equal(env.node.textContent.includes(env.current.skinLicense.sourceTitle), false);
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes.length, 1);
        assert.equal(env.writes[0].body.get('license_consent'), 'true');
        assert.equal(env.writes[0].body.has('source_rights'), false);
        assert.equal(env.writes[0].body.get('public_license_consent'), 'false');
    } finally { await env.close(); }
});

test('canceling replacement import preserves the current skin and its inherited permissions', async () => {
    const env = await mount({ parent: { id: 'private-parent', is_public: false,
        creator: { id: '42' }, license: { code: 'entropydrop-commercial-1.0' } } });
    try {
        const badge = env.node.querySelector('[title="private-parent"]').parentElement.parentElement;
        assert.equal(badge.querySelector('button'), null, 'Source attribution cannot be dismissed');
        await env.pickImport();
        assert.ok(env.node.textContent.includes(env.current.edit.importRightsMessage));
        await click(env, env.current.modal.cancel);
        assert.ok(env.node.querySelector('[title="private-parent"]'));
        await click(env, env.current.edit.collect);
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[0].body.get('parent'), 'private-parent');
        assert.equal(env.writes[0].body.get('mode'), 'human_edit');
        assert.equal(env.writes[0].body.has('license_consent'), false);
    } finally { await env.close(); }
});

test('a failed permission preview disables both saves', async () => {
    const env = await mount({ previewFails: true });
    try {
        await click(env, env.current.edit.publish);
        for (const label of [env.current.edit.saveAsPublic, env.current.edit.saveAsPrivate]) {
            assert.equal([...env.node.querySelectorAll('button')].find(node => node.textContent.includes(label)).disabled, true);
        }
        assert.equal(env.writes.length, 0);
    } finally { await env.close(); }
});

for (const isPublic of [false, true]) {
    test(`named edits submit the trimmed name with source permissions when saving ${isPublic ? 'publicly' : 'privately'}`, async () => {
        const env = await mount({ parent: { id: 'named-parent', name: '  森林冒险家 v2  ', is_public: true,
            creator: { id: '42' }, license: { code: 'entropydrop-commercial-1.0' } } });
        try {
            await click(env, env.current.edit.publish);
            const input = env.node.querySelector('input[type="text"]');
            assert.equal(input.value, '  森林冒险家 v2  ');
            assert.equal(input.maxLength, 100);
            assert.ok(input.closest('label').textContent.includes(env.current.edit.nameLabel));
            await click(env, isPublic ? env.current.edit.saveAsPublic : env.current.edit.saveAsPrivate);
            assert.equal(env.node.querySelector('[role="dialog"]'), null);
            assert.equal(env.writes.length, 1);
            assert.equal(env.writes[0].body.get('name'), '森林冒险家 v2');
            assert.equal(env.writes[0].body.get('parent'), 'named-parent');
            assert.equal(env.writes[0].body.get('public_license_consent'), String(isPublic));
        } finally { await env.close(); }
    });
}

test('replacement imports use the file name only after confirmation, and blank names retain server fallback', async () => {
    const env = await mount({ parent: { id: 'named-parent', name: '   ', is_public: false,
        creator: { id: '42' }, license: { code: 'entropydrop-commercial-1.0' } } });
    try {
        await click(env, env.current.edit.collect);
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[0].body.has('name'), false);
        await env.pickImport();
        await click(env, env.current.modal.cancel);
        await click(env, env.current.edit.collect);
        assert.equal(env.node.querySelector('input[type="text"]').value, '   ');
        await env.pickImport();
        await click(env, env.current.edit.confirmImport);
        assert.equal(env.node.querySelector('[title="named-parent"]'), null);
        await click(env, env.current.edit.publish);
        assert.equal(env.node.querySelector('input[type="text"]').value, 'skin');
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[1].body.get('name'), 'skin');
        assert.equal(env.writes[1].body.has('parent'), false);
    } finally { await env.close(); }
});

test('editor lighting starts enabled and toggles without clearing source attribution', async () => {
    const env = await mount({ parent: { id: 'lighting-parent', is_public: false,
        creator: { id: '42' }, license: { code: 'entropydrop-commercial-1.0' } } });
    try {
        await click(env, env.current.edit.adjust);
        const toggle = env.node.querySelector('[role="switch"]');
        const preview = env.node.querySelector('[data-model-preview]');
        assert.equal(toggle.getAttribute('aria-checked'), 'true');
        assert.equal(preview.dataset.flatLighting, 'false');
        assert.equal(preview.dataset.litMaterials, 'true');
        assert.equal(preview.dataset.unifiedArms, 'true');
        await click(env, env.current.edit.lighting);
        assert.equal(toggle.getAttribute('aria-checked'), 'false');
        assert.equal(preview.dataset.flatLighting, 'true');
        assert.equal(preview.dataset.litMaterials, 'false');
        await click(env, env.current.edit.adjust);
        await click(env, env.current.edit.adjust);
        assert.equal(env.node.querySelector('[role="switch"]').getAttribute('aria-checked'), 'false');
        await click(env, env.current.edit.lighting);
        assert.equal(preview.dataset.litMaterials, 'true');
        await click(env, env.current.edit.collect);
        await click(env, env.current.edit.saveAsPrivate);
        assert.equal(env.writes[0].body.get('parent'), 'lighting-parent');
    } finally { await env.close(); }
});

test('publishing and saving privately show distinct success messages with Continue and Go to Collections actions', async () => {
    const env = await mount({ isPro: true });
    try {
        await click(env, env.current.edit.publish);
        await click(env, env.current.edit.saveAsPublic);

        const dialog = env.node.querySelector('dialog[data-save-success-modal="true"]');
        assert.ok(dialog, 'publish success modal opens as native <dialog>');
        assert.equal(dialog.getAttribute('role'), null);
        assert.equal(dialog.getAttribute('aria-modal'), null);
        assert.ok(dialog.textContent.includes(env.current.edit.publishSuccess));
        assert.equal(dialog.textContent.includes(env.current.edit.privateSaveSuccess), false);
        assert.ok(dialog.textContent.includes(env.current.edit.continueEditing));
        assert.ok(dialog.textContent.includes(env.current.edit.goToCollections));

        // Clicking Continue dismisses modal and stays in editor
        await click(env, env.current.edit.continueEditing);
        assert.equal(env.node.querySelector('dialog[data-save-success-modal="true"]'), null);
        assert.equal(env.node.querySelector('[data-collections-page="true"]'), null);

        // Saving privately shows private success copy, and Go to Collections navigates to /skin/collection
        await click(env, env.current.edit.publish);
        await click(env, env.current.edit.saveAsPrivate);
        const privateDialog = env.node.querySelector('dialog[data-save-success-modal="true"]');
        assert.ok(privateDialog);
        assert.ok(privateDialog.textContent.includes(env.current.edit.privateSaveSuccess));
        assert.equal(privateDialog.textContent.includes(env.current.edit.publishSuccess), false);
        await click(env, env.current.edit.goToCollections);
        assert.ok(env.node.querySelector('[data-collections-page="true"]'), 'navigates to /skin/collection');
    } finally { await env.close(); }
});

test('only a successful upload resets the comparison to the submitted canvas, preserving later edits', async () => {
    let completeUpload;
    const pending = new Promise(resolve => { completeUpload = resolve; });
    let failed = true;
    const env = await mount({
        parent: { id: 'parent', is_public: true, creator: { id: 123 } },
        onUpload: () => failed ? new Response('{}', { status: 500 }) : pending,
    });
    try {
        const t = env.current.skinDiff;
        const open = async () => {
            await click(env, t.unsaved);
            return env.node.querySelector('dialog.skin-diff-dialog[open]');
        };
        const paint = x => env.pixels.set([200, 40, 10, 255], (8 * 64 + x) * 4);
        paint(8);
        await click(env, env.current.edit.publish);
        await click(env, env.current.edit.saveAsPublic);
        const failedDiff = await open();
        assert.ok(failedDiff.textContent.includes(t.original));
        assert.match(failedDiff.textContent, /All layers 1/);
        await React.act(async () => failedDiff.close());

        failed = false;
        await click(env, env.current.edit.publish);
        await click(env, env.current.edit.saveAsPrivate);
        paint(9);
        await React.act(async () => {
            completeUpload(new Response('{"id":"saved"}'));
            await new Promise(resolve => setImmediate(resolve));
        });
        await click(env, env.current.edit.continueEditing);
        const savedDiff = await open();
        assert.ok(savedDiff.textContent.includes(t.saved));
        assert.match(savedDiff.textContent, /All layers 1/);
        await click(env, t.inspect);
        assert.match(savedDiff.textContent, /UV \(9, 8\)/);
        await React.act(async () => savedDiff.close());
        await env.pickImport();
        await click(env, env.current.edit.confirmImport);
        const fresh = await open();
        assert.ok(fresh.textContent.includes(t.original));
        assert.ok(fresh.textContent.includes(t.unchanged));
    } finally { await env.close(); }
});

test('review | undo restores the arm layout selection along with the pixels', async () => {
    const env = await mount();
    try {
        const button = label => [...env.node.querySelectorAll('button')].find(b => b.textContent === label);
        const strongBefore = button(env.current.edit.strongMode).className;
        await click(env, env.current.edit.slimMode);
        assert.notEqual(button(env.current.edit.strongMode).className, strongBefore);
        await click(env, env.current.edit.undo);
        assert.equal(button(env.current.edit.strongMode).className, strongBefore);
        await click(env, env.current.edit.redo);
        assert.notEqual(button(env.current.edit.strongMode).className, strongBefore);
    } finally { await env.close(); }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter } = require('react-router-dom');

const projectRoot = path.resolve(__dirname, '..');

const compiledPromise = build({
    stdin: {
        contents: `
            export { MCModal } from './src/components/MCModal';
            export { MCModalPreview } from './src/components/MCModalPreview';
            export { ContentReportModal } from './src/components/ContentReportModal';
            export { buildContentReportPayload, REPORT_EMAIL } from './src/components/contentReport';
            export { PetDetail } from './src/pages/petLibrary/PetDetail';
            export { LivePet } from './src/pages/petLibrary/Preview';
            export { default as en } from './src/constants/locales/en';
            export { default as zhHans } from './src/constants/locales/zh-hans';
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
        name: 'content-report-test-stubs',
        setup(builder) {
            builder.onResolve({ filter: /\.css$/ }, args => ({
                path: `stub-css:${args.path}`,
                external: true,
            }));
            builder.onResolve(
                {
                    filter: /^(?:@iconify\/react|framer-motion|@react-three\/fiber|@react-three\/drei|@entropydrop\/voxel-pet\/(?:dog|cat|workshop))$|(?:^\.\/|\/components\/)(?:MC|MCModalSidebar|MCModalDropdown|Skin2DImg|SkinAvatarImage|GoogleSignInButton|LoadingPlaceholder|FigureDiscountBadge)$|\/petLibrary\/CodexExport$/,
                },
                args => ({ path: `stub:${args.path}`, external: true }),
            );
        },
    }],
}).then(result => result.outputFiles[0].text);

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function setupEnv({ url = 'https://app.example.test/skin/', token = null, fetchHandler, createViewport } = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url, pretendToBeVisual: true });
    const { window } = dom;
    window.innerWidth = 1280;
    if (token) window.localStorage.setItem('token', token);

    window.HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function close() {
        if (!this.open) return;
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };

    const requests = [];
    window.fetch = (input, init = {}) => {
        const parsed = new URL(String(input), 'https://api.example.test');
        requests.push({ url: parsed, method: init.method || 'GET', headers: init.headers });
        if (fetchHandler) return fetchHandler(parsed, init);
        return Promise.resolve(json({ items: [], total: 0 }));
    };

    const copiedTexts = [];
    let clipboardMode = 'ok';
    Object.defineProperty(window.navigator, 'clipboard', {
        configurable: true,
        value: {
            writeText: async text => {
                if (clipboardMode === 'reject') throw new Error('denied');
                copiedTexts.push(text);
            },
        },
    });

    const Passthrough = React.forwardRef(({ children, initial, animate, exit, transition, ...rest }, ref) =>
        React.createElement('div', { ...rest, ref }, children),
    );
    const viewportResets = [];
    const defaultCreateViewport = () => ({
        toggleGrid() {},
        setBackdrop() {},
        setExpression() {},
        setAnimation() {},
        update() {},
        restorePose: () => true,
        getCustomView: () => null,
        setCamera() {},
        freezePose: () => null,
        resumePose() {},
        reset() { viewportResets.push('reset'); },
        dispose() {},
    });

    const stubRequire = name => {
        if (name.startsWith('stub-css:')) return {};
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
        if (key === '@react-three/fiber') return { Canvas: () => React.createElement('div', { 'data-testid': 'canvas' }) };
        if (key === '@react-three/drei') return { Stage: () => null, OrbitControls: () => null };
        if (key === './MC' || key.endsWith('/MC')) return { MinecraftCharacter: () => null };
        if (key === './FigureDiscountBadge' || key.endsWith('/FigureDiscountBadge')) return { FigurePrintOfferBadge: () => null };
        if (key.endsWith('MCModalSidebar')) return { MCModalSidebar: () => null };
        if (key.endsWith('MCModalDropdown')) return { MCModalDropdown: () => null };
        if (key.endsWith('Skin2DImg')) return { Skin2DImg: () => null };
        if (key.endsWith('SkinAvatarImage')) return { SkinAvatarImage: () => null };
        if (key.endsWith('GoogleSignInButton')) return { GoogleSignInButton: () => React.createElement('div', { 'data-testid': 'google-signin' }) };
        if (key.endsWith('LoadingPlaceholder')) return { LoadingSpinner: () => React.createElement('div', { 'data-testid': 'spinner' }) };
        if (key.endsWith('CodexExport')) return { CodexExport: () => null };
        if (key === '@entropydrop/voxel-pet/dog' || key === '@entropydrop/voxel-pet/cat') {
            return {
                ANIMATION_OPTIONS: [['idle', 'Idle', 'anim-idle'], ['walk', 'Walk', 'anim-walk']],
                icon: () => '<svg></svg>',
                createViewport: createViewport ?? defaultCreateViewport,
            };
        }
        if (key === '@entropydrop/voxel-pet/workshop') {
            return { EXPRESSION_OPTIONS: [['auto', 'Auto', 'expr-auto']] };
        }
        throw new Error(`Unexpected stub: ${name}`);
    };

    const module = { exports: {} };
    vm.runInNewContext(await compiledPromise, {
        module,
        exports: module.exports,
        require: stubRequire,
        window,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        HTMLElement: window.HTMLElement,
        HTMLDialogElement: window.HTMLDialogElement,
        fetch: (...args) => window.fetch(...args),
        URL,
        URLSearchParams,
        Request,
        Response,
        Headers,
        FormData,
        Blob,
        Image: class MockImage { set src(_v) {} },
        AbortController,
        DOMException,
        Event: window.Event,
        CustomEvent: window.CustomEvent,
        MouseEvent: window.MouseEvent,
        queueMicrotask,
        requestAnimationFrame: fn => window.setTimeout(() => fn(16), 0),
        cancelAnimationFrame: id => window.clearTimeout(id),
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        console,
    });

    const previous = {
        window: global.window,
        document: global.document,
        navigator: global.navigator,
        HTMLElement: global.HTMLElement,
        HTMLDialogElement: global.HTMLDialogElement,
        act: global.IS_REACT_ACT_ENVIRONMENT,
    };
    global.window = window;
    global.document = window.document;
    global.HTMLElement = window.HTMLElement;
    global.HTMLDialogElement = window.HTMLDialogElement;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const { createRoot } = require('react-dom/client');
    const root = createRoot(window.document.getElementById('root'));
    const flush = () => React.act(async () => { await new Promise(resolve => setImmediate(resolve)); });

    return {
        ...module.exports,
        window,
        document: window.document,
        requests,
        copiedTexts,
        viewportResets,
        setClipboardMode(mode) { clipboardMode = mode; },
        flush,
        render: element => React.act(async () => {
            root.render(React.createElement(MemoryRouter, null, element));
        }),
        async close() {
            await React.act(async () => { root.unmount(); });
            global.window = previous.window;
            global.document = previous.document;
            global.HTMLElement = previous.HTMLElement;
            global.HTMLDialogElement = previous.HTMLDialogElement;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

test('Skin MCModal renders localized report button above idle for guests, opens real report dialog without fake submission, and removes sidebar report button', async () => {
    const skinItem = {
        id: 'skin-xyz-42',
        name: 'Emerald Knight',
        prompt: 'emerald knight',
        mode: 'aigc_text_to_skin',
        result: 'https://cdn.example.test/skin-xyz-42.png',
        is_public: true,
        status: 'success',
        creator: { id: 'u-creator', username: 'CreatorOne' },
    };
    let modalClosed = 0;
    const env = await setupEnv({
        url: 'https://entropydrop.com/skin/?id=skin-xyz-42',
        token: null, // Unauthenticated guest!
        fetchHandler: async url => {
            if (url.pathname === '/api/logs/skin-xyz-42') return json(skinItem);
            return json({ items: [], total: 0 });
        },
    });
    try {
        await env.render(React.createElement(env.MCModal, {
            embedded: true,
            item: skinItem,
            textureUrl: skinItem.result,
            current: env.zhHans,
            closeModal: () => { modalClosed += 1; },
        }));
        await env.flush();

        // Localized report button is inside the preview, directly above the idle/walk/dance control bar.
        const preview = env.document.querySelector('.skin-preview-background');
        assert.ok(preview, '3D preview container must exist');
        const allButtons = [...env.document.querySelectorAll('button')];
        const reportButtons = allButtons.filter(b => b.textContent.trim() === env.zhHans.mcmodal.report);
        assert.equal(reportButtons.length, 1, 'Exactly one localized report button must render');
        assert.ok(!allButtons.some(b => b.textContent.trim() === 'Report'), 'Must not hardcode English "Report" in zh-hans');

        const reportBtn = reportButtons[0];
        assert.ok(preview.contains(reportBtn), 'Report button must live in the 3D preview');
        const idleBtn = [...preview.querySelectorAll('button')].find(b => b.textContent.trim().toLowerCase() === 'idle');
        assert.ok(idleBtn, 'idle action button must exist in preview');
        // Verify DOM order: report button container sits directly above the idle/walk/dance bar in the same stack.
        const stack = reportBtn.parentElement.parentElement;
        assert.ok(stack.contains(idleBtn), 'Report button and idle button share the bottom-left vertical stack');
        assert.equal(stack.children[0].contains(reportBtn), true, 'Report button is above the action bar');
        assert.equal(stack.children[1].contains(idleBtn), true, 'Action bar with idle sits immediately below Report');

        // Clicking Report opens the native <dialog> ContentReportModal even for an unauthenticated guest.
        await React.act(async () => { reportBtn.click(); });
        const dialog = env.document.querySelector('dialog.content-report-dialog[open]');
        assert.ok(dialog, 'Native modal <dialog> opens for guest');
        assert.equal(modalClosed, 0, 'Opening report modal must not close MCModal');

        // Prefilled details contain Skin ID and Skin URL, and never show fake "report submitted" feedback.
        assert.ok(dialog.textContent.includes(env.zhHans.mcmodal.reportGuide), 'Localized zh-hans reportGuide is rendered');
        assert.ok(dialog.textContent.includes(env.zhHans.mcmodal.reportOpenEmail), 'Localized zh-hans reportOpenEmail is rendered');
        assert.ok(dialog.textContent.includes(env.zhHans.mcmodal.reportCopyDetails), 'Localized zh-hans reportCopyDetails is rendered');
        assert.ok(dialog.textContent.includes(env.zhHans.mcmodal.reportEmailHint), 'Localized zh-hans reportEmailHint is rendered');
        const pre = dialog.querySelector('pre');
        assert.ok(pre.textContent.includes('To: support@entropydrop.com'));
        assert.ok(pre.textContent.includes('ID: skin-xyz-42'));
        assert.ok(pre.textContent.includes('URL: https://entropydrop.com/skin/?id=skin-xyz-42'));
        assert.ok(pre.textContent.includes('Reporter: Guest'));
        assert.ok(!dialog.textContent.includes(env.zhHans.mcmodal.reportSuccess), 'Must never claim report was already submitted');

        // Selecting a different reason and entering optional details updates mailto href and prefilled summary.
        const secondReason = env.zhHans.mcmodal.reasons[1];
        const radios = [...dialog.querySelectorAll('input[type="radio"]')];
        assert.equal(radios.length, env.zhHans.mcmodal.reasons.length);
        await React.act(async () => { radios[1].click(); });
        const textarea = dialog.querySelector('textarea');
        assert.ok(textarea, 'Optional details textarea exists');
        const setNativeValue = Object.getOwnPropertyDescriptor(env.window.HTMLTextAreaElement.prototype, 'value').set;
        await React.act(async () => {
            setNativeValue.call(textarea, 'Copied from original author');
            textarea.dispatchEvent(new env.window.Event('input', { bubbles: true }));
        });
        const mailtoLink = dialog.querySelector('a[href^="mailto:support@entropydrop.com"]');
        assert.ok(mailtoLink, 'Mailto action link to support@entropydrop.com must exist');
        const decodedHref = decodeURIComponent(mailtoLink.getAttribute('href'));
        assert.ok(decodedHref.includes(secondReason));
        assert.ok(decodedHref.includes('skin-xyz-42'));
        assert.ok(decodedHref.includes('https://entropydrop.com/skin/?id=skin-xyz-42'));
        assert.ok(decodedHref.includes('Copied from original author'));
        assert.ok(pre.textContent.includes('Copied from original author'));

        // Clicking inside the dialog does not close the underlying MCModal.
        await React.act(async () => { mailtoLink.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
        assert.equal(modalClosed, 0);
        assert.ok(!dialog.textContent.includes(env.zhHans.mcmodal.reportSuccess), 'Clicking mailto must never show fake submit success');

        // Copy button copies prefilled report text, announces in an external role="status", and stays enabled.
        const copyBtn = dialog.querySelector('button[command="--copy"]');
        assert.ok(copyBtn, 'Copy button uses command="--copy"');
        assert.equal(copyBtn.getAttribute('commandfor'), pre.id);
        assert.equal(copyBtn.querySelector('[role="status"]'), null, 'Live status region must stay outside the button');
        await React.act(async () => { copyBtn.click(); });
        assert.equal(env.copiedTexts.length, 1);
        assert.ok(env.copiedTexts[0].includes('support@entropydrop.com'));
        assert.ok(env.copiedTexts[0].includes('skin-xyz-42'));
        assert.equal(copyBtn.disabled, false, 'Copy button must remain enabled during feedback');
        const statusEl = copyBtn.parentElement.querySelector('[role="status"]');
        assert.ok(statusEl && statusEl.textContent.trim().length > 0, 'Copy feedback is announced in role="status"');

        // Clipboard failure surfaces visible error feedback instead of failing silently.
        env.setClipboardMode('reject');
        await React.act(async () => { copyBtn.click(); });
        assert.equal(copyBtn.hasAttribute('data-failed'), true);
        assert.ok(statusEl.textContent.trim().length > 0);

        // Closing the report dialog leaves MCModal open.
        const closeBtn = dialog.querySelector(`button[aria-label="${env.zhHans.petLibrary.close}"]`);
        await React.act(async () => { closeBtn.click(); });
        assert.equal(env.document.querySelector('dialog.content-report-dialog[open]'), null);
        assert.equal(modalClosed, 0, 'Closing report dialog must not close MCModal');
    } finally {
        await env.close();
    }
});

test('PetDetail replaces top-left reset view button with guest-accessible report button, opens pet report dialog with reference-image scope note, and keeps LivePet reset intact elsewhere', async () => {
    const pet = {
        id: 'PetReport0123456',
        name: 'Mochi',
        species: 'cat',
        schema_version: 1,
        config: { preset: 'calico' },
        is_public: true,
        is_mine: false,
        is_primary: false,
        likes: 5,
        liked: false,
        revision: 2,
        creator: 'alice',
        creator_id: 'user-alice',
        source_type: 'image-to-pet',
        has_reference: true,
        updated_at: '2026-12-28T00:00:00Z',
        license: { code: 'cc-by-nc-4.0', public_license: 'cc-by-nc-4.0' },
    };
    let detailClosed = 0;
    const env = await setupEnv({
        url: 'https://entropydrop.com/pet/discover?view=PetReport0123456',
        token: null, // Unauthenticated guest!
        fetchHandler: async url => {
            if (url.pathname === '/api/pets/PetReport0123456') return json(pet);
            if (url.pathname === '/api/pets/PetReport0123456/reference') {
                return new Response(new Uint8Array([1, 2, 3]), {
                    status: 200,
                    headers: { 'content-type': 'image/jpeg' },
                });
            }
            return json({});
        },
    });
    try {
        await env.render(React.createElement(env.PetDetail, {
            current: env.en,
            id: pet.id,
            session: null,
            close: () => { detailClosed += 1; },
        }));
        await env.flush();

        const petDialog = env.document.querySelector('dialog.vp-detail[open]');
        assert.ok(petDialog, 'PetDetail dialog must be open');

        // Top-left .vp-view-tools has the Report button and NO Reset view button.
        const viewTools = petDialog.querySelector('.vp-view-tools');
        assert.ok(viewTools, 'Top-left .vp-view-tools container exists');
        assert.equal(viewTools.querySelector(`button[aria-label="${env.en.headSymmetry.resetView}"]`), null, 'Reset view button must be removed from PetDetail');
        assert.equal(viewTools.querySelector('[data-icon="pixelarticons:reload"]'), null, 'Reload reset icon must not appear in PetDetail top-left');

        const reportBtn = viewTools.querySelector('button.vp-report-trigger');
        assert.ok(reportBtn, 'Report trigger button replaces top-left reset button in PetDetail');
        assert.equal(reportBtn.textContent.trim(), env.en.mcmodal.report);

        // Clicking Report opens ContentReportModal above PetDetail.
        await React.act(async () => { reportBtn.click(); });
        const reportDialog = env.document.querySelector('dialog.content-report-dialog[open]');
        assert.ok(reportDialog, 'Unified ContentReportModal opens for PetDetail');
        assert.ok(reportDialog.textContent.includes('reference image') || reportDialog.textContent.includes('参考图'), 'Pet report modal notes appearance or public reference image');
        const pre = reportDialog.querySelector('pre');
        assert.ok(pre.textContent.includes('ID: PetReport0123456'));
        assert.ok(pre.textContent.includes('URL: https://entropydrop.com/pet/discover?view=PetReport0123456'));
        assert.ok(pre.textContent.includes('Type: Pet (cat)'));
        assert.ok(pre.textContent.includes('Scope: Pet appearance or public reference image'));
        assert.ok(!reportDialog.textContent.includes(env.en.mcmodal.reportSuccess));

        // Closing ContentReportModal via Esc (cancel) or Close keeps PetDetail open.
        await React.act(async () => {
            reportDialog.dispatchEvent(new env.window.Event('cancel', { bubbles: true, cancelable: true }));
            reportDialog.close();
        });
        assert.equal(env.document.querySelector('dialog.content-report-dialog[open]'), null);
        assert.equal(detailClosed, 0, 'Dismissing report modal must not close PetDetail');

        // LivePet rendered without topLeftTool (e.g. Photo-to-Pet / Origami pose editor) preserves the Reset view button!
        await env.render(React.createElement(env.LivePet, {
            current: env.en,
            design: { name: 'Draft', species: 'dog', config: { preset: 'corgi' } },
        }));
        await env.flush();
        const resetBtn = env.document.querySelector(`.vp-view-tools button[aria-label="${env.en.headSymmetry.resetView}"]`);
        assert.ok(resetBtn, 'LivePet keeps Reset view button when topLeftTool is not supplied');
        await React.act(async () => { resetBtn.click(); });
        assert.deepEqual(env.viewportResets, ['reset']);
    } finally {
        await env.close();
    }
});

test('PetDetail keeps top-left report button reachable even if WebGL preview fails to initialize', async () => {
    const pet = {
        id: 'PetNoWebGL123456',
        name: 'Pebble',
        species: 'dog',
        schema_version: 1,
        config: { preset: 'corgi' },
        is_public: true,
        is_mine: false,
        is_primary: false,
        likes: 0,
        liked: false,
        revision: 1,
        creator: 'bob',
        creator_id: 'user-bob',
        source_type: 'manual',
        has_reference: false,
        updated_at: '2026-12-28T00:00:00Z',
        license: { code: 'cc-by-nc-4.0', public_license: 'cc-by-nc-4.0' },
    };
    const env = await setupEnv({
        url: 'https://entropydrop.com/pet/discover?view=PetNoWebGL123456',
        token: null,
        createViewport: () => null, // Simulate WebGL failure
        fetchHandler: async url => {
            if (url.pathname === '/api/pets/PetNoWebGL123456') return json(pet);
            return json({});
        },
    });
    try {
        await env.render(React.createElement(env.PetDetail, {
            current: env.en,
            id: pet.id,
            session: null,
            close: () => {},
        }));
        await env.flush();
        const reportBtn = env.document.querySelector('dialog.vp-detail .vp-view-tools button.vp-report-trigger');
        assert.ok(reportBtn, 'Report button remains available even when WebGL preview fails');
    } finally {
        await env.close();
    }
});

test('buildContentReportPayload builds accurate mailto and copy text for both skins and pets', async () => {
    const env = await setupEnv();
    try {
        const skinPayload = env.buildContentReportPayload({
            target: { kind: 'skin', id: 's-1', name: 'Knight', url: 'https://entropydrop.com/skin/?id=s-1' },
            reason: 'Spam',
            details: 'Duplicate spam upload',
            reporter: { id: 'u-9', username: 'Tester' },
            emailSubjectPrefix: 'Content Report',
        });
        assert.equal(skinPayload.subject, 'Content Report - Spam (Skin #s-1)');
        assert.ok(skinPayload.mailtoHref.startsWith(`mailto:${env.REPORT_EMAIL}?subject=`));
        assert.ok(skinPayload.copyText.includes('Reporter: Tester (u-9)'));
        assert.ok(skinPayload.copyText.includes('Duplicate spam upload'));
        assert.ok(!skinPayload.copyText.includes('Scope:'));

        const petPayload = env.buildContentReportPayload({
            target: {
                kind: 'pet',
                id: 'Pet1234567890123',
                name: 'Cinnamon',
                species: 'dog',
                hasPublicReferenceImage: true,
                url: 'https://entropydrop.com/pet/discover?view=Pet1234567890123',
            },
            reason: 'Plagiarism/Infringement',
            emailSubjectPrefix: 'Content Report',
        });
        assert.equal(petPayload.subject, 'Content Report - Plagiarism/Infringement (Pet #Pet1234567890123)');
        assert.ok(petPayload.copyText.includes('Type: Pet (dog)'));
        assert.ok(petPayload.copyText.includes('Scope: Pet appearance or public reference image'));
        assert.ok(petPayload.copyText.includes('Reporter: Guest'));
    } finally {
        await env.close();
    }
});

test('Signed-in Skin MCModal shows report button only above idle (never in sidebar) and prefills user info', async () => {
    const skinItem = {
        id: 'skin-auth-99',
        name: 'Solar Fox',
        prompt: 'solar fox',
        mode: 'human_upload',
        result: 'https://cdn.example.test/skin-auth-99.png',
        is_public: true,
        status: 'success',
        creator: { id: 'u-other', username: 'OtherCreator' },
    };
    const env = await setupEnv({
        url: 'https://entropydrop.com/skin/?id=skin-auth-99',
        token: 'signed-in-token',
        fetchHandler: async url => {
            if (url.pathname === '/api/users/me') return json({ id: 'u-viewer', username: 'SignedViewer' });
            if (url.pathname === '/api/logs/skin-auth-99') return json(skinItem);
            return json({ items: [], total: 0 });
        },
    });
    try {
        await env.render(React.createElement(env.MCModal, {
            embedded: true,
            item: skinItem,
            textureUrl: skinItem.result,
            current: env.en,
            closeModal: () => {},
        }));
        await env.flush();

        const preview = env.document.querySelector('.skin-preview-background');
        const reportButtons = [...env.document.querySelectorAll('button')].filter(b => b.textContent.trim() === env.en.mcmodal.report);
        assert.equal(reportButtons.length, 1, 'Only one report button should exist (no duplicate in sidebar)');
        assert.ok(preview.contains(reportButtons[0]), 'Signed-in report button must also reside in preview above idle');

        await React.act(async () => { reportButtons[0].click(); });
        const dialog = env.document.querySelector('dialog.content-report-dialog[open]');
        assert.ok(dialog);
        assert.ok(dialog.querySelector('pre').textContent.includes('Reporter: SignedViewer (u-viewer)'));
    } finally {
        await env.close();
    }
});

test('ContentReportModal fallback light-dismiss closes only when pointer press and release are both outside the dialog box', async () => {
    let closed = 0;
    const env = await setupEnv();
    try {
        await env.render(React.createElement(env.ContentReportModal, {
            current: env.en,
            target: { kind: 'skin', id: 'skin-ld', url: 'https://entropydrop.com/skin/?id=skin-ld' },
            onClose: () => { closed += 1; },
        }));
        const dialog = env.document.querySelector('dialog.content-report-dialog[open]');
        assert.ok(dialog);
        dialog.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 500, width: 400, height: 400 });

        const firePointer = (type, clientX, clientY) => {
            const evt = new env.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
            dialog.dispatchEvent(evt);
        };

        // Dragging from inside the dialog box to the backdrop must NOT dismiss.
        await React.act(async () => {
            firePointer('pointerdown', 250, 250);
            firePointer('pointerup', 20, 20);
        });
        assert.equal(closed, 0, 'Selection drag ending on backdrop must not close the dialog');

        // Press and release inside padding/gaps must NOT dismiss.
        await React.act(async () => {
            firePointer('pointerdown', 120, 120);
            firePointer('pointerup', 120, 120);
        });
        assert.equal(closed, 0, 'Click inside dialog bounds must not close the dialog');

        // Press and release outside dialog bounds dismisses when closedBy is unsupported.
        await React.act(async () => {
            firePointer('pointerdown', 10, 10);
            firePointer('pointerup', 15, 15);
        });
        assert.equal(closed, 1, 'Backdrop press+release outside dialog rect dismisses on browsers without closedBy');
    } finally {
        await env.close();
    }
});

for (const kind of ['skin', 'pet']) {
    test(`${kind} details keep one dismissible preview through pending, failure, retry and resolution`, async () => {
        const id = 'Detail0123456789';
        const requests = [];
        const endpoint = (kind === 'skin' ? '/api/logs/' : '/api/pets/') + id;
        const env = await setupEnv({
            fetchHandler: async (url, init) => {
                if (url.pathname !== endpoint) return json({});
                const task = Promise.withResolvers();
                requests.push({ ...task, signal: init.signal });
                return task.promise;
            },
        });
        let closed = 0;
        const close = () => { closed++; };
        const selector = kind === 'skin' ? '[role="dialog"]' : 'dialog.vp-detail[open]';
        const render = () => env.render(kind === 'skin'
            ? React.createElement(env.MCModal, { current: env.en, item: { id, result: '' }, textureUrl: '', closeModal: close })
            : React.createElement(env.PetDetail, { current: env.en, id, session: null, close }));
        try {
            await render();
            const dialog = env.document.querySelector(selector);
            assert.ok(dialog);
            const dismiss = dialog.querySelector('button');
            assert.ok(!dismiss.disabled);
            assert.ok(dialog.querySelector('.skin-preview-background .skeleton-shimmer'));
            assert.ok(dialog.querySelector('[aria-busy=true] progress'));
            assert.equal(env.document.querySelector('[data-testid=spinner]'), null);
            assert.equal(env.document.querySelector('canvas'), null);
            await React.act(async () => { requests[0].resolve(json({}, 503)); });
            assert.ok(dialog.querySelector('[role=alert]'));
            const retry = [...dialog.querySelectorAll('button')].find(b => b.textContent.includes(env.en.collection.retry));
            assert.ok(retry);
            await React.act(async () => { retry.click(); });
            assert.ok(dialog.querySelector('.skin-preview-background .skeleton-shimmer'));
            const item = {
                id, name: 'Mochi', species: 'dog', is_public: true, is_mine: false,
                creator_id: 'a', creator: kind === 'pet' ? 'Alice' : { id: 'a', username: 'Alice' },
                updated_at: '2026-12-28T00:00:00Z', config: {}, source_type: 'human-edited',
                license: { code: 'cc-by-nc-4.0', public_license: 'cc-by-nc-4.0' },
                result: 'https://cdn.example.test/skin.png',
            };
            await React.act(async () => { requests[1].resolve(json(item)); });
            assert.equal(env.document.querySelector(selector), dialog);
            assert.equal(dialog.querySelector('[aria-busy=true] progress'), null);
            assert.ok(dialog.querySelector(kind === 'skin' ? '[data-testid=canvas]' : 'canvas'));
            await React.act(async () => { dismiss.click(); });
            assert.equal(closed, 1);
            await env.render(null);
            await render();
            await React.act(async () => { env.document.querySelector(selector).querySelector('button').click(); });
            assert.equal(closed, 2);
            await env.render(null);
            assert.equal(requests[2].signal.aborted, true);
            await React.act(async () => { requests[2].resolve(json(item)); });
            assert.equal(env.document.querySelector(selector), null);
        } finally { await env.close(); }
    });
}

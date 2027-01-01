const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter } = require('react-router-dom');

const model = 'SKING_DDJ_v101c';
const options = ['pro', 'standard'].map(pricing_tier => ({
    id: `${model}:${pricing_tier}`, model_version: model, pricing_tier,
}));
const textPair = { id: 'z_image + SKING_DDJ_v137', model_version: 'SKING_DDJ_v137', aux_model_version: 'z_image' };
const editPair = { id: 'flux_4b + SKING_DDJ_v137', model_version: 'SKING_DDJ_v137', aux_model_version: 'flux_4b' };
const compiled = build({
    stdin: {
        contents: `export { GeneratePage } from './src/pages/GeneratePage';
            export { default as current } from './src/constants/locales/en';
            export { generationModelParams } from './src/utils/generationModels';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'generation-visuals'],
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    plugins: [{ name: 'generation-visuals', setup(build) {
        build.onResolve({ filter: /^(?:@iconify\/react|framer-motion)$|\/components\/(?:SEO|utils|LoadingPlaceholder|MCModal|ConfirmModal|Footer|GoogleSignInButton)$/ },
            () => ({ path: 'generation-visuals', external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

async function mount(isPro, { imageOptions = options, imageSize = [256, 256], maintenance = [], userStatusReady, enableText = false, queued = 0,
    textOptions = enableText ? [textPair] : undefined, editOptions, userFlags, modelPolicies = {}, delayedSource, parentPrivate = true, parentForbidden, failFirstPrice, fixedRandom, trackPages } = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://site.example.test/skin/generate' });
    const { window } = dom;
    // Carry the drawn view through both encodings so the test can check the preview and the upload.
    window.HTMLCanvasElement.prototype.getContext = function () {
        return { fillRect() {}, drawImage: source => { this.view = source.view ?? 'original'; } };
    };
    window.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(new Blob([this.view], { type: 'image/jpeg' })); };
    window.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/jpeg;base64,' + btoa(this.view); };
    window.localStorage.setItem('token', 'test-session');
    const requests = [];
    const writes = [];
    const timers = new Set();
    const visuals = {
        Skin2D: async (_, { view = 'isometric' } = {}) => ({ width: 320, height: 320, view }),
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        AnimatePresence: ({ children }) => children,
        motion: { div: ({ children }) => React.createElement('div', null, children) },
        SEO: () => null, LoadingSpinner: () => null, MCModal: ({ item }) => React.createElement('div', { 'data-result': item.id }), ConfirmModal: () => null, Footer: () => null, GoogleSignInButton: () => null,
    };
    const module = { exports: {} };
    const context = vm.createContext({
        window, document: window.document, localStorage: window.localStorage,
        URL, URLSearchParams, Headers, FormData, Response, Request, AbortController, DOMException, atob,
        File, Blob,
        ...(fixedRandom == null ? {} : { Math: Object.assign(Object.create(Math), { random: () => fixedRandom }) }),
        FileReader: class { readAsDataURL() { this.onload({ target: { result: 'data:image/jpeg;base64,cmVmZXJlbmNl' } }); } },
        Image: class { width = imageSize[0]; height = imageSize[1]; set src(value) { this.onload(); } },
        CustomEvent: window.CustomEvent,
        Event: window.Event, setTimeout, clearTimeout, console,
        setInterval(fn, ms) { if (ms === 30000) timers.add(fn); return fn; },
        clearInterval(fn) { timers.delete(fn); },
        require: name => name === 'generation-visuals' ? visuals : require(name),
        module, exports: module.exports,
        fetch: async (input, init) => {
            const url = new URL(input);
            requests.push(url);
            let data;
            switch (url.pathname) {
                case '/old.png':
                    await delayedSource;
                    return new Response(new Blob(['old'], { type: 'image/png' }));
                case '/api/models': data = {
                    image_to_skin_models: [...new Set(imageOptions.map(option => option.model_version)), ...(enableText ? ['sking_v73_flux_4b_000027000'] : [])],
                    image_to_skin_options: imageOptions,
                    text_to_skin_options: textOptions, image_edit_to_skin_options: editOptions,
                    text_to_image_models: enableText ? ['z_image'] : [], image_edit_models: ['flux_4b'],
                }; break;
                case '/api/licenses/preview':
                    if (parentForbidden && url.searchParams.has('parent')) return Response.json({ detail: 'Forbidden' }, { status: 403 });
                    data = { code: url.searchParams.get('source_rights') === 'external' ? 'source-license'
                        : isPro ? 'entropydrop-commercial-1.0' : 'cc-by-nc-4.0',
                        is_pro: isPro, parent_is_private: parentPrivate && url.searchParams.has('parent'), public_license: 'cc-by-nc-4.0' }; break;
                case '/api/users/me':
                    await userStatusReady;
                    data = { id: 'test-user', is_pro: isPro, ...(userFlags ?? {
                        text_to_skin_enabled: !!textOptions, image_edit_to_skin_enabled: !!editOptions,
                    }) }; break;
                case '/api/generate': writes.push(init.body); data = { id: 'generated' }; break;
                case '/api/history': {
                    const page = Number(url.searchParams.get('page'));
                    const items = trackPages && page === 1 && writes.length ? [{ id: 'generated', status: 'pending', prompt: 'robot' }] : [];
                    data = { items, total_pages: trackPages ? 2 : 0, page };
                    break;
                }
                case '/api/logs/generated': data = { id: 'generated', result: 'robot.png', status: 'success' }; break;
                case '/api/generate/queue_status': data = { queued_count: queued, processing_count: 0, total_queue_count: queued }; break;
                case '/api/generation_credit_cost': {
                    const tier = url.searchParams.get('pricing_tier');
                    const option = [...imageOptions, ...(textOptions || []), ...(editOptions || [])].find(option => option.model_version === url.searchParams.get('model_version')
                        && (option.aux_model_version ?? null) === url.searchParams.get('aux_model_version')
                        && (option.pricing_tier ?? null) === tier);
                    assert.ok(option, 'Cost requests identify an available model and pricing tier');
                    if (failFirstPrice === option.id) {
                        failFirstPrice = undefined;
                        return Response.json({ detail: 'Price unavailable' }, { status: 503 });
                    }
                    const policy = modelPolicies[option.model_version] || {};
                    const proPrice = tier === 'pro' || (!tier && isPro);
                    data = { credits: proPrice ? (policy.proCredits ?? 4) : (policy.freeCredits ?? 12),
                        is_pro: !!policy.proOnly || tier === 'pro', under_maintenance: maintenance.includes(option.id) };
                    break;
                }
                default: throw new Error(`Unexpected request: ${url}`);
            }
            return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
        },
    });
    vm.runInContext(await compiled, context);
    const { GeneratePage, current, generationModelParams } = module.exports;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const node = window.document.getElementById('root');
    const { createRoot } = require('react-dom/client');
    const root = createRoot(node);
    await React.act(() => root.render(React.createElement(MemoryRouter,
        { initialEntries: [delayedSource ? {
            pathname: '/skin/generate',
            state: { mode: 'aigc_image_edit_to_skin', sourceImage: 'https://cdn.example.test/old.png', sourceId: 'old', isPublic: false },
        } : '/skin/generate'] }, React.createElement(GeneratePage, { current }))));
    return {
        node, window, requests, writes, current, generationModelParams, timers,
        trigger: () => node.querySelector(`button[aria-label="${current.generate.modelVersion}"]`),
        click: button => React.act(() => button.click()),
        async close() {
            await React.act(() => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

for (const isPro of [false, true]) {
    test(`skin queue retains its own estimate and ${isPro ? 'priority status' : 'upgrade prompt'}`, async () => {
        const env = await mount(isPro, { queued: 1 });
        try {
            const t = env.current.generate;
            assert.ok(env.node.textContent.includes(t.queueStatusWaitingSingle));
            assert.ok(env.node.textContent.includes(t.queueEstimatedTime.replace('{minutes}', '4')));
            assert.ok(env.node.textContent.includes(isPro ? t.queueProActiveHint : t.queueProUpgradeHint));
            assert.ok(!env.requests.some(url => url.pathname.startsWith('/api/pets/')));
        } finally { await env.close(); }
    });

    test(`${isPro ? 'Pro' : 'Free'} users default to the first Pro option and ${isPro ? 'automatically use Pro pricing' : 'can choose all-users pricing'}`, async () => {
        const env = await mount(isPro);
        try {
            const trigger = env.trigger();
            assert.match(trigger.textContent, /PRO ONLY\s*4/);
            if (!isPro) {
                const subscribe = [...env.node.querySelectorAll('button')].find(button =>
                    button.textContent.includes(env.current.generate.btnSubscribePro));
                assert.ok(subscribe, 'Free user sees the Pro subscription action');
                assert.equal(subscribe.disabled, false);
                assert.ok(subscribe.className.includes('from-yellow-600'));
            }
            await env.click(trigger);
            const entries = [...env.node.querySelectorAll('button')].filter(button =>
                button !== trigger && button.textContent.startsWith(model));
            assert.equal(entries.length, 2);
            const pro = entries.find(button => button.textContent.includes('PRO ONLY'));
            const standard = entries.find(button => button.textContent.includes('ALL USERS'));
            assert.match(pro.textContent, /PRO ONLY\s*4/);
            assert.match(standard.textContent, /ALL USERS\s*12/);
            assert.equal(standard.disabled, false);
            await env.click(standard);
            assert.match(env.trigger().textContent, isPro ? /PRO ONLY\s*4/ : /ALL USERS\s*12/);
            assert.equal(env.trigger().getAttribute('aria-expanded'), 'false');
            if (!isPro) {
                const generate = [...env.node.querySelectorAll('button')].find(button =>
                    button.textContent.includes(env.current.generate.btnGeneratePublic));
                assert.ok(generate, 'Free user can select the unrestricted option');
                assert.equal(generate.disabled, true, 'A reference image is required');
            }
            assert.ok(env.requests.filter(url => url.pathname.endsWith('/queue_status'))
                .every(url => url.searchParams.get('model_version') === model && !url.searchParams.has('pricing_tier')));

            const lookup = Object.fromEntries(options.map(option => [option.id, option]));
            for (const tier of ['pro', 'standard']) {
                const payload = new FormData();
                env.generationModelParams(`${model}:${tier}`, lookup).forEach((value, key) => payload.append(key, value));
                assert.equal(payload.get('model_version'), model);
                assert.equal(payload.get('pricing_tier'), tier);
            }
            const combined = env.generationModelParams('z_image + legacy', lookup);
            assert.equal(combined.get('model_version'), 'legacy');
            assert.equal(combined.get('aux_model_version'), 'z_image');
            assert.equal(combined.has('pricing_tier'), false);
        } finally { await env.close(); }
    });
}

const secondModel = 'SKING_DDJ_v102';
const secondOptions = ['pro', 'standard'].map(pricing_tier => ({
    id: `${secondModel}:${pricing_tier}`, model_version: secondModel, pricing_tier,
}));

for (const secondUnavailable of [false, true]) {
    test(`Generation preserves server priority order and defaults to the first available option (higher priority under maintenance: ${secondUnavailable})`, async () => {
        const imageOptions = [...secondOptions, ...options];
        const env = await mount(false, {
            imageOptions,
            maintenance: secondUnavailable ? secondOptions.map(option => option.id) : [],
        });
        try {
            assert.ok(env.trigger().textContent.startsWith(secondUnavailable ? model : secondModel));
            await env.click(env.trigger());
            const entries = [...env.node.querySelectorAll('button')].filter(button => button !== env.trigger()
                && [model, secondModel].some(name => button.textContent.startsWith(name)));
            assert.deepEqual(entries.map(button => [
                button.textContent.startsWith(secondModel) ? secondModel : model,
                button.textContent.includes('PRO ONLY') ? 'pro' : 'standard',
            ]), imageOptions.map(option => [option.model_version, option.pricing_tier]));
            assert.deepEqual(entries.map(button => button.disabled), [secondUnavailable, secondUnavailable, false, false]);
        } finally { await env.close(); }
    });
}

for (const isPro of [false, true]) {
    for (const proOnly of [false, true]) {
        test(`Equal-price models have one entry for ${isPro ? 'Pro' : 'Free'} users, Pro only ${proOnly}`, async () => {
            const imageOptions = [model, secondModel].map(model_version => proOnly
                ? { id: `${model_version}:pro`, model_version, pricing_tier: 'pro' }
                : { id: model_version, model_version });
            const modelPolicies = Object.fromEntries([model, secondModel].map(name => [name, { freeCredits: 4, proCredits: 4, proOnly }]));
            const env = await mount(isPro, { imageOptions, modelPolicies });
            try {
                const trigger = env.trigger();
                assert.equal(trigger.textContent.includes('PRO ONLY'), proOnly);
                assert.equal(trigger.textContent.includes('ALL USERS'), false);
                await env.click(trigger);
                const entries = [...env.node.querySelectorAll('button')].filter(button => button !== trigger
                    && [model, secondModel].some(name => button.textContent.startsWith(name)));
                assert.equal(entries.length, 2);
                for (const name of [model, secondModel]) {
                    assert.equal(entries.filter(button => button.textContent.startsWith(name)).length, 1);
                }
                const subscribe = [...env.node.querySelectorAll('button')].some(button => button.textContent.includes(env.current.generate.btnSubscribePro));
                assert.equal(subscribe, proOnly && !isPro);
            } finally { await env.close(); }
        });
    }
}

for (const isPro of [false, true]) {
    for (const staleCatalog of [false, true]) {
        test(`Pro-only models show only Pro pricing for ${isPro ? 'Pro' : 'Free'} users, stale catalog ${staleCatalog}`, async () => {
            const imageOptions = staleCatalog ? options : options.filter(option => option.pricing_tier === 'pro');
            const env = await mount(isPro, { imageOptions, modelPolicies: { [model]: { proOnly: true } } });
            try {
                const trigger = env.trigger();
                assert.match(trigger.textContent, /PRO ONLY\s*4/);
                await env.click(trigger);
                const entries = [...env.node.querySelectorAll('button')].filter(button => button !== trigger
                    && button.textContent.startsWith(model));
                assert.equal(entries.length, 1);
                assert.match(entries[0].textContent, /PRO ONLY\s*4/);
                assert.equal(entries[0].textContent.includes('ALL USERS'), false);
                assert.equal(entries[0].textContent.includes('FREE'), false);
                await env.click(entries[0]);
                const subscribe = [...env.node.querySelectorAll('button')].some(button => button.textContent.includes(env.current.generate.btnSubscribePro));
                assert.equal(subscribe, !isPro);
            } finally { await env.close(); }
        });
    }
}

for (const [aux, modeLabel, optionKey] of [['z_image', 'Text to Skin', 'textOptions'], ['flux_4b', 'Image Edit to Skin', 'editOptions']]) {
    test(`${aux} combined model keeps its own Pro option, label and request parameters`, async () => {
        const combinedOptions = options.map(option => ({ ...option, id: `${aux} + ${option.id}`, aux_model_version: aux }));
        const env = await mount(true, { [optionKey]: combinedOptions });
        try {
            const mode = [...env.node.querySelectorAll('button')].find(button => button.textContent.includes(modeLabel));
            assert.ok(mode);
            await env.click(mode);
            assert.ok(env.trigger().textContent.startsWith(`${aux} + ${model}`));
            await env.click(env.trigger());
            const entries = [...env.node.querySelectorAll('button')].filter(button => button !== env.trigger()
                && button.textContent.startsWith(`${aux} + ${model}`));
            assert.equal(entries.length, 2);
            await env.click(entries.find(button => button.textContent.includes('ALL USERS')));
            assert.ok(env.trigger().textContent.startsWith(`${aux} + ${model}`));
            assert.match(env.trigger().textContent, /PRO ONLY\s*4/);
            const lookup = Object.fromEntries(combinedOptions.map(option => [option.id, option]));
            const params = env.generationModelParams(`${aux} + ${model}:pro`, lookup);
            assert.equal(params.get('model_version'), model);
            assert.equal(params.get('aux_model_version'), aux);
            assert.equal(params.get('pricing_tier'), 'pro');
        } finally { await env.close(); }
    });
}

async function selectSecondStandard(env) {
    await env.click(env.trigger());
    const standard = [...env.node.querySelectorAll('button')].find(button =>
        button.textContent.startsWith(secondModel) && button.textContent.includes('ALL USERS'));
    assert.ok(standard);
    await env.click(standard);
}

test('Pro users selecting another all-users model switch to that same model at Pro pricing', async () => {
    const env = await mount(true, { imageOptions: [...options, ...secondOptions] });
    try {
        await selectSecondStandard(env);
        assert.ok(env.trigger().textContent.startsWith(secondModel));
        assert.match(env.trigger().textContent, /PRO ONLY\s*4/);
    } finally { await env.close(); }
});

for (const unavailable of ['missing', 'maintenance']) {
    test(`Pro users keep all-users pricing when the matching Pro option is ${unavailable}`, async () => {
        const env = await mount(true, {
            imageOptions: [...options, ...secondOptions.filter(option => unavailable !== 'missing' || option.pricing_tier !== 'pro')],
            maintenance: unavailable === 'maintenance' ? [`${secondModel}:pro`] : [],
        });
        try {
            await selectSecondStandard(env);
            assert.ok(env.trigger().textContent.startsWith(secondModel));
            assert.match(env.trigger().textContent, /ALL USERS\s*12/);
        } finally { await env.close(); }
    });
}

test('A pending Pro status switches the selected model to its matching Pro option when loaded', async () => {
    let resolveUserStatus;
    const userStatusReady = new Promise(resolve => { resolveUserStatus = resolve; });
    const env = await mount(true, { imageOptions: [...options, ...secondOptions], userStatusReady });
    try {
        await selectSecondStandard(env);
        assert.match(env.trigger().textContent, /ALL USERS\s*12/);
        await React.act(async () => { resolveUserStatus(); });
        assert.ok(env.trigger().textContent.startsWith(secondModel));
        assert.match(env.trigger().textContent, /PRO ONLY\s*4/);
    } finally { await env.close(); }
});

for (const isPro of [false, true]) {
    test(`generation restores the compact ${isPro ? 'Pro' : 'Free'} license card with collapsed details`, async () => {
        const env = await mount(isPro);
        try {
            assert.ok(env.node.textContent.includes(env.current.generate.licenseTitle));
            assert.ok(env.node.textContent.includes(isPro ? env.current.generate.licenseCommercialSummary : env.current.generate.licenseNonCommercialSummary));
            assert.equal(env.node.textContent.includes(env.current.skinLicense.sourceTitle), false);
            assert.equal(env.node.textContent.includes(env.current.skinLicense.referenceConsent), false);
            assert.equal(env.node.textContent.includes(env.current.skinLicense.yourRights), false);
            assert.equal(env.node.querySelector('input[type="checkbox"]'), null);
            assert.equal(env.node.querySelector('a[href="https://creativecommons.org/licenses/by-nc/4.0/"]'), null);
            const details = [...env.node.querySelectorAll('button')].find(button => button.textContent.includes(env.current.generate.licenseViewDetails));
            assert.equal(details.getAttribute('aria-expanded'), 'false');
            await env.click(details);
            assert.equal(details.getAttribute('aria-expanded'), 'true');
            assert.equal(!!env.node.querySelector('a[href="https://creativecommons.org/licenses/by-nc/4.0/"]'), !isPro);
        } finally { await env.close(); }
    });
}

for (const isPublic of [true, false]) {
    test(`Pro image generation keeps source permissions without a source declaration (${isPublic ? 'public' : 'private'})`, async () => {
        const env = await mount(true);
        try {
            const fileInput = env.node.querySelector('input[type="file"]');
            Object.defineProperty(fileInput, 'files', { value: [new File(['reference'], 'reference.png', { type: 'image/png' })] });
            await React.act(() => fileInput.dispatchEvent(new env.window.Event('change', { bubbles: true })));
            assert.equal(env.node.querySelector('input[value="private"]').checked, true);
            if (isPublic) await env.click(env.node.querySelector('input[value="public"]'));
            assert.equal(env.node.textContent.includes(env.current.skinLicense.referenceConsent), !isPublic);
            assert.match(env.current.skinLicense.referenceConsent, /Private reference images are excluded from model training/);
            const preview = env.requests.filter(url => url.pathname === '/api/licenses/preview').at(-1);
            assert.equal(preview.searchParams.get('source_rights'), 'external');
            assert.equal(env.node.textContent.includes(env.current.generate.licenseCommercialSummary), false);
            assert.equal(env.node.textContent.includes(env.current.generate.licenseProUpgradeHint), false);
            assert.ok(env.node.textContent.includes(isPublic ? env.current.mcmodal.publicNonCommercialSummary : env.current.generate.licenseSourceSummary));
            assert.equal(env.node.querySelector('select'), null);
            const generate = checkGenerationAction(env, isPublic);
            await env.click(generate);
            assert.equal(env.writes.length, 1);
            assert.ok(env.writes[0].get('file'));
            assert.equal(env.writes[0].get('n_step'), '100');
            assert.equal(env.writes[0].get('guidance'), '4');
            assert.equal(env.writes[0].has('prompt'), false);
            assert.equal(env.writes[0].get('is_public'), String(isPublic));
            assert.equal(env.writes[0].get('public_license_consent'), String(isPublic));
            assert.equal(env.writes[0].has('source_rights'), false);
            assert.equal(env.writes[0].has('requested_license'), false);
        } finally { await env.close(); }
    });
}

for (const [isPro, isPublic] of [[false, true], [true, true], [true, false]]) {
    test(`text generation submits ${isPro ? 'Pro' : 'Free'} ${isPublic ? 'public' : 'private'} visibility and consent`, async () => {
        const env = await mount(isPro, { enableText: true });
        try {
            await env.click([...env.node.querySelectorAll('button')].find(button => button.textContent.includes(env.current.generate.modeTextToSkin)));
            const textarea = env.node.querySelector('textarea');
            await React.act(() => {
                Object.getOwnPropertyDescriptor(env.window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, '   robot  ');
                textarea.dispatchEvent(new env.window.Event('input', { bubbles: true }));
            });
            assert.equal(env.node.querySelector('input[value="private"]').checked, isPro);
            if (isPro && isPublic) await env.click(env.node.querySelector('input[value="public"]'));
            const generate = checkGenerationAction(env, isPublic);
            await env.click(generate);
            assert.equal(env.writes.length, 1);
            assert.equal(env.writes[0].get('mode'), 'aigc_text_to_skin');
            assert.equal(env.writes[0].get('prompt'), 'robot');
            assert.equal(env.writes[0].get('aux_model_version'), textPair.aux_model_version);
            assert.equal(env.writes[0].get('model_version'), textPair.model_version);
            assert.equal(env.writes[0].has('parent'), false);
            assert.equal(env.writes[0].has('file'), false);
            assertSeedOnly(env, env.writes[0]);
            assert.equal(env.writes[0].get('is_public'), String(isPublic));
            assert.equal(env.writes[0].get('public_license_consent'), String(isPublic));
            assert.equal(env.writes[0].has('source_rights'), false);
            assert.equal(env.writes[0].has('requested_license'), false);
        } finally { await env.close(); }
    });
}

function checkGenerationAction(env, isPublic) {
    const help = env.node.querySelector('[role="radiogroup"] button[popovertarget]');
    assert.equal(help.type, 'button');
    assert.equal(help.disabled, false);
    const scope = env.node.querySelector('#' + help.getAttribute('popovertarget'));
    assert.equal(scope.getAttribute('popover'), 'auto');
    assert.equal(help.getAttribute('aria-describedby'), scope.id);
    assert.equal(scope.textContent, env.current.generate.visibilityHelp);
    assert.equal(env.node.querySelector('#skin-public-scope'), null);
    for (const field of env.node.querySelectorAll('input[type="file"], textarea')) {
        assert.equal(field.getAttribute('aria-describedby'), isPublic ? scope.id : null);
    }
    assert.match(scope.textContent, /public reference images for model training/);
    assert.equal(env.node.querySelector('input[type="checkbox"]'), null);
    const label = isPublic ? env.current.generate.btnGeneratePublic : env.current.generate.btnStart;
    const generate = [...env.node.querySelectorAll('button')].find(button => button.textContent.includes(label));
    assert.ok(generate, label);
    assert.equal(generate.getAttribute('aria-describedby'), isPublic ? scope.id : null);
    assert.equal(generate.disabled, false);
    return generate;
}

test('changing the prompt, visibility or mode updates the action without a checkbox', async () => {
    const env = await mount(true, { enableText: true });
    try {
        const button = text => [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(text));
        await env.click(button(env.current.generate.modeTextToSkin));
        const field = env.node.querySelector('textarea');
        await fillGenerationField(env, field, 'first');
        await env.click(env.node.querySelector('input[value="public"]'));
        checkGenerationAction(env, true);
        await fillGenerationField(env, field, '   ');
        assert.equal(button(env.current.generate.btnGeneratePublic).disabled, true);
        await fillGenerationField(env, field, 'second');
        checkGenerationAction(env, true);
        await env.click(env.node.querySelector('input[value="private"]'));
        checkGenerationAction(env, false);
        await env.click(env.node.querySelector('input[value="public"]'));
        checkGenerationAction(env, true);
        await env.click(button(env.current.generate.modeImageToSkin));
        assert.equal(env.node.querySelector('input[value="private"]').checked, true);
        assert.ok(button(env.current.generate.btnStart));
        await env.click(env.node.querySelector('input[value="public"]'));
        assert.equal(button(env.current.generate.btnGeneratePublic).disabled, true);
        assert.equal(env.writes.length, 0);
    } finally { await env.close(); }
});

test('a free user can replace a reference and publish in one click', async () => {
    const env = await mount(false);
    try {
        await env.click(env.trigger());
        await env.click([...env.node.querySelectorAll('button')].find(b => b.textContent.includes('ALL USERS')));
        const file = env.node.querySelector('input[type="file"]');
        let generate;
        for (const content of ['first', 'second']) {
            Object.defineProperty(file, 'files', { configurable: true, value: [new File([content], 'same.png', { type: 'image/png' })] });
            await React.act(() => file.dispatchEvent(new env.window.Event('change', { bubbles: true })));
            generate = checkGenerationAction(env, true);
            assert.equal(env.writes.length, 0);
        }
        await env.click(generate);
        assert.equal(env.writes.length, 1);
        assert.equal(env.writes[0].get('is_public'), 'true');
        assert.equal(env.writes[0].get('public_license_consent'), 'true');
    } finally { await env.close(); }
});

for (const [width, height, view] of [[64, 64, 'front-back'], [64, 32, 'isometric'], [256, 256, 'original']]) {
    test(`image editing previews and submits the ${view} view for ${width}×${height} uploads`, async () => {
        const env = await mount(true, { imageSize: [width, height], editOptions: [editPair] });
        try {
            await env.click(modeButtons(env)[1]);
            const input = env.node.querySelector('input[type="file"]');
            Object.defineProperty(input, 'files', { value: [new File(['skin'], 'skin.png', { type: 'image/png' })] });
            await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
            assert.equal(env.node.querySelector('img[alt="preview"]').src, 'data:image/jpeg;base64,' + btoa(view));
            const body = await submitGeneration(env);
            assert.equal(body.get('mode'), 'aigc_image_edit_to_skin');
            assert.equal(await body.get('file').text(), view);
        } finally { await env.close(); }
    });
}

for (const parentPrivate of [true, false]) {
    test(`image edits inherit the server's ${parentPrivate ? 'private' : 'public'} visibility, even with a private route hint`, async () => {
        const env = await mount(true, {
            delayedSource: Promise.resolve(), parentPrivate, editOptions: [editPair],
        });
        try {
            const radios = [...env.node.querySelectorAll('input[name="privacy"]')];
            assert.equal(radios.length, 2);
            assert.ok(radios.every(input => input.disabled));
            assert.equal(radios.find(input => input.checked).value, parentPrivate ? 'private' : 'public');
            await fillGenerationField(env, env.node.querySelector('textarea'), '  blue hat  ');
            const generate = checkGenerationAction(env, !parentPrivate);
            await env.click(generate);
            assert.equal(env.writes.length, 1);
            assert.equal(env.writes[0].get('parent'), 'old');
            assert.equal(env.writes[0].get('file').type, 'image/jpeg');
            assert.equal(env.writes[0].get('mode'), 'aigc_image_edit_to_skin');
            assert.equal(env.writes[0].get('prompt'), 'blue hat');
            assert.equal(env.writes[0].get('aux_model_version'), editPair.aux_model_version);
            assert.equal(env.writes[0].get('model_version'), editPair.model_version);
            assertSeedOnly(env, env.writes[0]);
            assert.equal(env.writes[0].get('is_public'), String(!parentPrivate));
            assert.equal(env.writes[0].get('public_license_consent'), String(!parentPrivate));
        } finally { await env.close(); }
    });
}

async function fillGenerationField(env, element, value) {
    await React.act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
        element.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    });
}

async function submitGeneration(env) {
    await fillGenerationField(env, env.node.querySelector('textarea'), 'robot');
    const start = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.generate.btnStart));
    assert.equal(start.disabled, false);
    await env.click(start);
    assert.equal(env.writes.length, 1);
    return env.writes[0];
}

test('review | preserve an explicit seed of zero in the generation request', async () => {
    const env = await mount(true, { enableText: true, fixedRandom: 0.25 });
    try {
        await env.click([...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.generate.modeTextToSkin)));
        const seed = env.node.querySelector('input[max="100000000"]');
        await fillGenerationField(env, seed, '0');
        assert.equal(seed.value, '0');
        const body = await submitGeneration(env);
        assert.equal(body.get('seed'), '0');
    } finally { await env.close(); }
});

test('review | clearing a delayed source and selecting a local file submits only the new image', async () => {
    let release;
    const delayedSource = new Promise(done => { release = done; });
    const env = await mount(true, { delayedSource, editOptions: [editPair] });
    try {
        const clear = [...env.node.querySelectorAll('button')].find(b => b.title === env.current.generate.unlockAndClear);
        await env.click(clear);
        const input = env.node.querySelector('input[type="file"]');
        Object.defineProperty(input, 'files', { value: [new File(['new'], 'new.png', { type: 'image/png' })] });
        await React.act(() => input.dispatchEvent(new env.window.Event('change', { bubbles: true })));
        await React.act(async () => {
            release();
            await new Promise(resolve => setImmediate(resolve));
        });
        const body = await submitGeneration(env);
        assert.equal(body.get('parent'), null);
        assert.equal(body.get('file').name, 'new.jpg');
    } finally { release(); await env.close(); }
});

test('review | a successful price retry keeps the chosen model selected', async () => {
    const env = await mount(false, {
        imageOptions: [...options, ...secondOptions], failFirstPrice: secondModel + ':standard',
    });
    try {
        await selectSecondStandard(env);
        assert.ok(env.trigger().textContent.startsWith(secondModel), env.trigger().textContent);
    } finally { await env.close(); }
});

test('generation keeps following a submitted task after leaving the first history page', async () => {
    const env = await mount(true, { enableText: true, trackPages: true });
    try {
        await env.click([...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.generate.modeTextToSkin)));
        await submitGeneration(env);
        await env.click(env.node.querySelector('button:not(:disabled) > [data-icon="pixelarticons:chevron-right"]').closest('button'));
        assert.ok(env.requests.some(u => u.pathname === '/api/history' && u.searchParams.get('page') === '2'));
        await React.act(async () => { for (const tick of [...env.timers]) await tick(); });
        assert.ok(env.node.querySelector('[data-result="generated"]'));
        await React.act(async () => { for (const tick of [...env.timers]) await tick(); });
        assert.equal(env.requests.filter(u => u.pathname === '/api/logs/generated').length, 1);
    } finally { await env.close(); }
});

function assertSeedOnly(env, body) {
    assert.equal(env.node.querySelector('textarea').maxLength, 500);
    assert.equal(env.node.querySelectorAll('input[type="number"]').length, 1);
    assert.ok(body.has('seed'));
    assert.equal(body.has('n_step'), false);
    assert.equal(body.has('guidance'), false);
}

function modeButtons(env) {
    return [env.current.generate.modeTextToSkin, env.current.generate.modeImageEditToSkin].map(label =>
        [...env.node.querySelectorAll('button')].find(button => button.textContent.includes(label)));
}

for (const [reason, flags, catalog] of [
    ['missing account flags', {}, { textOptions: [textPair], editOptions: [editPair] }],
    ['disabled account flags', { text_to_skin_enabled: false, image_edit_to_skin_enabled: false }, { textOptions: [textPair], editOptions: [editPair] }],
    ['non-boolean account flags', { text_to_skin_enabled: 'true', image_edit_to_skin_enabled: 1 }, { textOptions: [textPair], editOptions: [editPair] }],
    ['legacy lists only', { text_to_skin_enabled: true, image_edit_to_skin_enabled: true }, { textOptions: null, editOptions: null }],
    ['empty paired options', { text_to_skin_enabled: true, image_edit_to_skin_enabled: true }, { textOptions: [], editOptions: [] }],
    ['malformed pairs', { text_to_skin_enabled: true, image_edit_to_skin_enabled: true }, { textOptions: [options[0]], editOptions: [null] }],
]) {
    test(`both two-stage modes stay disabled with ${reason}, even on a private edit link`, async () => {
        const env = await mount(true, { enableText: true, userFlags: flags, delayedSource: Promise.resolve(), ...catalog });
        try {
            for (const button of modeButtons(env)) assert.equal(button.disabled, true);
            assert.equal(env.trigger().disabled, true);
            assert.equal(env.node.querySelector('textarea').disabled, true);
            assert.equal(env.node.querySelector('input[type="file"]').disabled, true);
            assert.ok(!env.requests.some(url => url.pathname === '/old.png'));
            assert.ok(!env.requests.some(url => url.searchParams.get('mode') === 'aigc_image_edit_to_skin'));
            assert.equal(env.writes.length, 0);
            const image = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.generate.modeImageToSkin));
            await env.click(image);
            assert.equal(env.trigger().disabled, false);
            assert.equal(env.node.querySelector('textarea'), null);
        } finally { await env.close(); }
    });
}

test('an edit link waits for both profile and catalog and never uses the image-to-skin model queue', async () => {
    let resolve;
    const userStatusReady = new Promise(done => { resolve = done; });
    const env = await mount(true, { userStatusReady, delayedSource: Promise.resolve(), editOptions: [editPair] });
    try {
        assert.equal(modeButtons(env)[1].disabled, true);
        assert.ok(!env.requests.some(url => url.pathname === '/old.png'));
        await React.act(async () => { resolve(); });
        assert.equal(modeButtons(env)[1].disabled, false);
        assert.equal(env.requests.filter(url => url.pathname === '/old.png').length, 1);
        assert.ok(env.requests.filter(url => url.pathname.endsWith('/queue_status'))
            .every(url => url.searchParams.get('aux_model_version') === editPair.aux_model_version));
        const generate = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.generate.btnStart));
        assert.equal(generate.disabled, true);
        await fillGenerationField(env, env.node.querySelector('textarea'), '    ');
        assert.equal(generate.disabled, true);
    } finally { resolve(); await env.close(); }
});

test('free accounts can switch from a Pro-only pair to an explicitly priced standard pair', async () => {
    const textOptions = ['pro', 'standard'].map(pricing_tier => ({ ...textPair, pricing_tier, id: textPair.id + ':' + pricing_tier }));
    const env = await mount(false, { textOptions });
    try {
        await env.click(modeButtons(env)[0]);
        assert.ok(env.node.textContent.includes(env.current.generate.btnSubscribePro));
        await env.click(env.trigger());
        await env.click([...env.node.querySelectorAll('button')].find(b => b.textContent.includes('ALL USERS')));
        await fillGenerationField(env, env.node.querySelector('textarea'), 'green shirt');
        const generate = checkGenerationAction(env, true);
        assert.ok(generate.textContent.includes('12'));
        await env.click(generate);
        assert.equal(env.writes[0].get('pricing_tier'), 'standard');
        assert.equal(env.writes[0].get('aux_model_version'), textPair.aux_model_version);
        assert.equal(env.writes[0].get('model_version'), textPair.model_version);
    } finally { await env.close(); }
});

test('a paired model under maintenance cannot generate or send users to checkout', async () => {
    const env = await mount(false, { textOptions: [textPair], maintenance: [textPair.id],
        modelPolicies: { [textPair.model_version]: { proOnly: true } } });
    try {
        await env.click(modeButtons(env)[0]);
        await fillGenerationField(env, env.node.querySelector('textarea'), 'robot');
        assert.ok(!env.node.textContent.includes(env.current.generate.btnSubscribePro));
        const unavailable = [...env.node.querySelectorAll('button')].find(b => b.textContent.includes(env.current.monitor.temporarilyUnavailable));
        assert.equal(unavailable.disabled, true);
        await env.click(unavailable);
        assert.equal(env.writes.length, 0);
    } finally { await env.close(); }
});


test('a forbidden parent never loads a private image from a saved navigation entry', async () => {
    const env = await mount(true, { delayedSource: Promise.resolve(), parentForbidden: true, editOptions: [editPair] });
    try {
        assert.ok(env.requests.some(url => url.pathname.endsWith('/licenses/preview') && url.searchParams.get('parent') === 'old'));
        assert.ok(!env.requests.some(url => url.pathname === '/old.png'));
        assert.equal(env.node.querySelector('img[src*="old.png"]'), null);
        assert.ok(env.node.textContent.includes(env.current.generate.licenseUnavailable));
        assert.equal(env.writes.length, 0);
    } finally { await env.close(); }
});

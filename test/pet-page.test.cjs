const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { readFileSync, readdirSync } = require('node:fs');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Routes, Route } = require('react-router-dom');

const projectRoot = path.resolve(__dirname, '..');

function compileBundle(mockViewport = false) {
    const plugins = [];
    if (mockViewport) {
        plugins.push({
            name: 'pet-test-stubs',
            setup(builder) {
                builder.onResolve({ filter: /\.css$/ }, args => ({
                    path: `pet-css:${args.path}`,
                    external: true,
                }));
                builder.onResolve({ filter: /^@iconify\/react$/ }, () => ({
                    path: 'pet-stub:Icon',
                    external: true,
                }));
                builder.onResolve({ filter: /\/components\/(SEO|Footer)$/ }, args => ({
                    path: `pet-stub:${args.path.split('/').at(-1)}`,
                    external: true,
                }));
            },
        });
    }

    return build({
        stdin: {
            contents: mockViewport
                ? `
                    export { PetPage } from './src/pages/PetPage';
                    export { PetWorkshop } from './src/pages/PetWorkshop';
                    export { default as en } from './src/constants/locales/en';
                `
                : `
                    export * from './src/utils/petRoute';
                    export * from './src/pages/pet/petHistory';
                    export * from './src/pages/pet/petStorage';
                    export * from './src/pages/pet/petProject';
                    export { canRemix, viewerRights, publicCompanion, offlineAppearance } from './src/pages/petLibrary/api';
                    export { codexEndpoint, codexLinks } from './src/pages/petLibrary/codexInstall';
                    export { codexStates, codexMotions, motionFrames } from './src/pages/petLibrary/codexMotions';
                    export * from './src/pages/pet/dogCoat';
                    export { default as en } from './src/constants/locales/en';
                    export { presetDog } from '@entropydrop/voxel-pet/dog';
                    export { presetCat } from '@entropydrop/voxel-pet/cat';
                `,
            resolveDir: projectRoot,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        define: { 'import.meta.env': '{}' },
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-router-dom', 'react-dom', '@entropydrop/voxel-pet/*'],
        plugins,
    }).then(result => result.outputFiles[0].text);
}

let helpersBundlePromise;
let pageBundlePromise;

// Resolve the shared package's ESM entry points once, including Three.js.
async function petModules() {
    const entries = await Promise.all(['dog', 'cat', 'workshop', 'photo'].map(async name => {
        const id = `@entropydrop/voxel-pet/${name}`;
        return [id, await import(id)];
    }));
    return Object.fromEntries(entries);
}

async function loadHelpers() {
    helpersBundlePromise ??= compileBundle(false);
    const code = await helpersBundlePromise;
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://app.example.test/pet/dog' });
    const module = { exports: {} };
    const shared = await petModules();
    vm.runInNewContext(code, {
        module,
        exports: module.exports,
        require: id => shared[id] ?? require(id),
        window: dom.window,
        document: dom.window.document,
        localStorage: dom.window.localStorage,
        URL,
        URLSearchParams,
        TextEncoder,
        btoa,
        console,
    });
    return { ...module.exports, dom };
}

test('Codex covers the workshop motions and previews all 60 V3 animation cells without gaze poses', async t => {
    const { codexStates, codexMotions, motionFrames, en, dom } = await loadHelpers();
    t.after(() => dom.window.close());
    for (const species of ['cat', 'dog']) {
        const choices = codexMotions[species];
        assert.deepEqual(Object.keys(choices), Object.keys(en.petApps.codexStates));
        assert.deepEqual(new Set(Object.values(choices).flat()),
            new Set(Object.keys(en.pet[species].animations).filter(id => id !== 'grab')));
        assert.equal(new Set(Object.values(choices).map(ids => ids[0])).size, codexStates.length);
    }
    const frames = codexStates.flatMap(state => motionFrames(state));
    assert.equal(frames.length, 60);
    assert.equal(new Set(frames.map(({ row, col }) => row * 8 + col)).size, frames.length);
    assert.ok(frames.every(({ row, col, duration }) =>
        row >= 0 && row < 17 && row !== 9 && row !== 10 && col >= 0 && col < 4 && duration > 0));
    assert.deepEqual(new Set(motionFrames('travel').map(({ row }) => row)),
        new Set([1, 2, 11, 12, 13, 14, 15, 16]));
    assert.deepEqual(Array.from(motionFrames('idle'), frame => frame.duration), [2010, 990, 1260, 2340]);
});

test('Codex V3 chat links use the configured HTTPS endpoint, limit the image key and keep private attribution local', async () => {
    const { codexEndpoint, codexLinks, en, dom } = await loadHelpers();
    try {
        const id = 'PetDemo012345678';
        for (const base of ['http://api.example.test', 'https://localhost:8000', 'https://127.0.0.1', 'https://user:pass@api.example.test']) {
            assert.equal(codexEndpoint(id, base), null);
        }
        assert.equal(codexEndpoint('../invalid', 'https://api.example.test'), null);
        const endpoint = codexEndpoint(id, 'https://api.example.test/prefix');
        assert.equal(endpoint, 'https://api.example.test/prefix/api/pets/' + id + '/codex');
        const pet = { id, is_public: false, name: '糖 + ?&spriteVersionNumber=3', creator: 'PrivateCreator', license: { public_license: 'cc-by-nc-4.0' } };
        const instructions = en.petApps.codexChatPrompt;
        assert.throws(() => codexLinks(pet, endpoint, '../other', instructions), /invalid_codex_link/);
        const key = '5a'.repeat(16);
        const link = codexLinks(pet, endpoint, key, instructions);
        assert.deepEqual(Object.keys(link).sort(), ['chatHref', 'prompt']);
        const chat = new URL(link.chatHref);
        assert.equal(chat.protocol + '//' + chat.host + chat.pathname, 'codex://new');
        assert.deepEqual([...chat.searchParams.keys()], ['prompt']);
        const prompt = chat.searchParams.get('prompt');
        assert.equal(prompt, link.prompt);
        assert.ok(!prompt.includes(pet.name) && !prompt.includes(pet.creator));
        const [request, image, json, ...extra] = prompt.split('\n\n');
        assert.equal(request, instructions.replace('{size}', '1536×3536'));
        assert.match(request, /1536×3536/);
        assert.doesNotMatch(request, /\bV[23]\b|\{version\}/i);
        assert.equal(image, endpoint + '/' + key + '.webp');
        assert.equal(extra.length, 0);
        assert.deepEqual(JSON.parse(Buffer.from(json, 'base64').toString('utf8')), {
            id: 'pets-petdemo012345678', displayName: pet.name, description: 'EntropyDrop Pets', spriteVersionNumber: 3, spritesheetPath: 'spritesheet.webp',
        });
        const published = codexLinks({ ...pet, is_public: true, creator: 'Author' }, endpoint, key, instructions);
        const record = JSON.parse(Buffer.from(published.prompt.split('\n\n')[2], 'base64').toString('utf8'));
        assert.equal(record.description, 'EntropyDrop Pets · @Author · CC BY-NC 4.0 · https://app.example.test/pet/discover?view=' + id);
        assert.throws(() => codexLinks({ ...pet, id: '../escape' }, endpoint, key, instructions), /invalid_codex_id/);
    } finally { dom.window.close(); }
});

test('Pets Edit retains an active cat, dog or remix without copying unrelated route state', async () => {
    const { petNavTarget, isPetNavCurrent, dom } = await loadHelpers();
    try {
        for (const pathname of ['/pet/dog', '/pet/cat/']) {
            const location = { pathname, search: '?remix=example', hash: '#preview' };
            const link = petNavTarget('/pet/edit', { ...location, state: { transient: true } });
            assert.deepEqual({ ...link }, location);
            assert.ok(isPetNavCurrent(link, pathname));
            assert.equal(petNavTarget('/pet/generate', location), '/pet/generate');
        }
        assert.equal(petNavTarget('/pet/edit', { pathname: '/pet/generate' }), '/pet/edit');
    } finally { dom.window.close(); }
});

test('My pets links to the signed-in account without inheriting another profile or its filters', async () => {
    const { petNavTarget, isPetNavCurrent, petLibraryPath, dom } = await loadHelpers();
    try {
        const id = 'AaBcD123456789XY';
        const location = { pathname: '/pet/' + id.toLowerCase(), search: '?scope=liked&q=secret', hash: '#preview' };
        const alias = petLibraryPath();
        assert.equal(alias, '/pet/mine');
        assert.equal(petNavTarget(alias, location), alias);
        const target = petNavTarget(alias, location, id);
        assert.deepEqual({ ...target }, { pathname: '/pet/' + id });
        assert.equal(isPetNavCurrent(target, location.pathname), false);
        assert.equal(isPetNavCurrent(target, '/pet/' + id + '/'), true);
        assert.equal(petNavTarget('/pet/discover', location, id), '/pet/discover');
    } finally { dom.window.close(); }
});

async function petNavigation(env) {
    const result = await build({
        entryPoints: [path.join(projectRoot, 'src/constants/nav.ts')],
        bundle: true, write: false, format: 'cjs',
        define: { 'import.meta.env': JSON.stringify(env) },
    });
    const module = { exports: {} };
    vm.runInNewContext(result.outputFiles[0].text, { module });
    return module.exports.PET_NAV_ITEMS;
}

test('Photo to Pet is opt-in for production, with an explicit dev off switch', async () => {
    for (const [DEV, VITE_PET_PHOTO_ENABLED, enabled] of [
        [false, undefined, false], [false, 'false', false], [false, 'true', true],
        [false, '1', false], [false, 'TRUE', false], [false, '', false],
        [true, undefined, true], [true, 'true', true], [true, 'false', false],
    ]) {
        const env = { DEV, VITE_PET_PHOTO_ENABLED };
        const items = await petNavigation(env);
        assert.deepEqual(Array.from(items, item => item.path), [
            '/pet/discover',
            ...(enabled ? ['/pet/generate', '/pet/edit'] : ['/pet/dog', '/pet/cat']),
            '/pet/mine', '/pet/apps',
        ], JSON.stringify(env));
    }
});

test('Pets Apps follows My pets in both builds and never inherits workshop or library state', async () => {
    const { petNavTarget, isPetNavCurrent, dom } = await loadHelpers();
    try {
        for (const DEV of [false, true]) {
            const items = await petNavigation({ DEV });
            assert.deepEqual(Array.from(items.slice(-2), item => item.key), ['myPets', 'petApps']);
            const apps = items.at(-1).path;
            assert.equal(apps, '/pet/apps');
            assert.equal(petNavTarget(apps, { pathname: '/pet/cat', search: '?edit=abc', hash: '#preview' }), apps);
            assert.equal(petNavTarget(apps, { pathname: '/pet/mine', search: '?view=abc' }), apps);
            for (const pathname of [apps, '/PET/APPS/']) {
                const active = items.filter(item => isPetNavCurrent(petNavTarget(item.path, { pathname }), pathname));
                assert.deepEqual(Array.from(active, item => item.key), ['petApps']);
            }
            assert.equal(isPetNavCurrent(apps, '/pet/mine'), false);
        }
    } finally { dom.window.close(); }
});

test('resolveSpeciesFromLocation maps /pet/dog, /pet/cat, and ?species query fallback accurately', async () => {
    const { resolveSpeciesFromLocation, speciesPath, petRouteKey, dom } = await loadHelpers();
    try {
        assert.equal(resolveSpeciesFromLocation('/pet/dog', ''), 'dog');
        assert.equal(resolveSpeciesFromLocation('/pet/dog/', ''), 'dog');
        assert.equal(resolveSpeciesFromLocation('/pet/cat', ''), 'cat');
        assert.equal(resolveSpeciesFromLocation('/pet/cat/', ''), 'cat');
        assert.equal(resolveSpeciesFromLocation('/pet', '?species=cat'), 'cat');
        assert.equal(resolveSpeciesFromLocation('/pet/', '?species=cat'), 'cat');
        assert.equal(resolveSpeciesFromLocation('/pet', '?species=dog'), 'dog');
        assert.equal(resolveSpeciesFromLocation('/pet', '?species=unknown'), 'dog');
        assert.equal(resolveSpeciesFromLocation('/pet', ''), 'dog');
        assert.equal(speciesPath('dog'), '/pet/dog');
        assert.equal(speciesPath('cat'), '/pet/cat');
        assert.equal(resolveSpeciesFromLocation('/PET/DOG/', '?species=cat'), 'dog');
        assert.equal(resolveSpeciesFromLocation('/pet', '?species=CAT'), 'cat');
        assert.equal(petRouteKey('/pet/dog'), petRouteKey('/PET/CAT/'));
        assert.equal(petRouteKey('/pet/cat/extra'), '/pet/cat/extra');
        assert.equal(petRouteKey('/space/intro'), '/space/intro');
    } finally {
        dom.window.close();
    }
});

test('petHistory coalesces slider drafts into a single undo entry and preserves nested marks equality', async () => {
    const {
        createHistoryState,
        applyHistoryEdit,
        previewHistoryDraft,
        commitHistoryDraft,
        undoHistory,
        redoHistory,
        canUndo,
        canRedo,
        dom,
    } = await loadHelpers();
    try {
        let state = createHistoryState({
            preset: 'corgi',
            bodyScale: 100,
            legScale: 100,
            marks: { earL: '#111111' },
        });
        assert.equal(canUndo(state), false);
        assert.equal(canRedo(state), false);

        // No-op apply with deep-equal nested object pushes nothing.
        state = applyHistoryEdit(state, {
            preset: 'corgi',
            bodyScale: 100,
            legScale: 100,
            marks: { earL: '#111111' },
        });
        assert.equal(state.past.length, 0);

        // Simulate 5 continuous slider ticks -> still only 1 draft, 0 committed past entries.
        for (const value of [105, 110, 115, 120, 125]) {
            state = previewHistoryDraft(state, 'bodyScale', value);
        }
        assert.equal(state.current.bodyScale, 125);
        assert.equal(state.past.length, 0);
        assert.equal(canUndo(state), true);
        assert.equal(canRedo(state), false);

        // Committing the draft pushes exactly one undo step (back to 100).
        state = commitHistoryDraft(state);
        assert.equal(state.draft, null);
        assert.equal(state.past.length, 1);
        assert.equal(state.past[0].bodyScale, 100);

        // Dragging and returning to starting value commits zero entries.
        state = previewHistoryDraft(state, 'legScale', 140);
        state = previewHistoryDraft(state, 'legScale', 100);
        state = commitHistoryDraft(state);
        assert.equal(state.past.length, 1);

        // Undo and redo round-trip cleanly.
        state = undoHistory(state);
        assert.equal(state.current.bodyScale, 100);
        assert.equal(canRedo(state), true);
        state = redoHistory(state);
        assert.equal(state.current.bodyScale, 125);
        assert.equal(canRedo(state), false);

        // History respects cap (60 entries).
        for (let i = 0; i < 75; i += 1) {
            state = applyHistoryEdit(state, { ...state.current, bodyScale: 70 + (i % 15) * 5 });
        }
        assert.ok(state.past.length <= 60);
    } finally {
        dom.window.close();
    }
});

test('petStorage isolates dog and cat keys, sanitizes invalid values, and preserves dog marks', async () => {
    const {
        PET_STORAGE_KEYS,
        loadSavedDog,
        saveSavedDog,
        loadSavedCat,
        saveSavedCat,
        presetDog,
        presetCat,
        dom,
    } = await loadHelpers();
    try {
        assert.equal(PET_STORAGE_KEYS.dog, 'voxelPet.dog.v1');
        assert.equal(PET_STORAGE_KEYS.cat, 'voxelPet.cat.v1');

        const store = new Map();
        const read = k => store.get(k) ?? null;
        const save = (k, v) => store.set(k, v);

        // Empty storage falls back to default presets.
        assert.deepEqual(loadSavedDog(read), presetDog('corgi'));
        assert.deepEqual(loadSavedCat(read), presetCat('orange-tabby'));

        // Save custom dog (with marks) & cat independently.
        const customDog = {
            ...presetDog('shiba'), bodyScale: 120, accessory: 'bandana',
            faceStyle: 'bulldog', ears: 'bat', earStyle: 'butterfly',
            headHeight: 'tall', bodyLength: 'long',
            marks: { muzzleFur: '#1b1c20' },
            markingMap: { face: ['......', '..MM..', '......', '......', '......'] },
        };
        const customCat = { ...presetCat('siamese'), legScale: 115, eyes: 'odd', head: 'wide', cheeks: 'round',
            nose: '#eb7582', bellyColor: '#a58166', pawColor: '#372e2b', backColor: '#fcfbf4',
            muzzleColor: '#c0a57d', cheekColor: '#5d5248', calicoFace: 'flipped' };
        saveSavedDog(customDog, save);
        saveSavedCat(customCat, save);

        const loadedDog = loadSavedDog(read);
        const loadedCat = loadSavedCat(read);
        assert.equal(loadedDog.preset, 'shiba');
        assert.equal(loadedDog.bodyScale, 120);
        assert.equal(loadedDog.accessory, 'bandana');
        assert.equal(loadedDog.marks.muzzleFur, '#1b1c20');
        assert.deepEqual(loadedDog.markingMap, customDog.markingMap);
        assert.deepEqual(loadedDog, customDog);
        assert.deepEqual(loadedCat, customCat);

        // Malformed JSON and out-of-range values sanitize safely.
        store.set(PET_STORAGE_KEYS.dog, '{not-valid-json');
        assert.equal(loadSavedDog(read).preset, 'corgi');

        store.set(PET_STORAGE_KEYS.dog, JSON.stringify({
            preset: 'husky',
            bodyScale: 999,
            legScale: 103,
            ears: 'not-real-ears',
            coat: '#ABCDEF',
        }));
        const sanitizedDog = loadSavedDog(read);
        assert.equal(sanitizedDog.preset, 'husky');
        assert.equal(sanitizedDog.bodyScale, presetDog('husky').bodyScale);
        assert.equal(sanitizedDog.legScale, presetDog('husky').legScale);
        assert.equal(sanitizedDog.ears, presetDog('husky').ears);
        assert.equal(sanitizedDog.coat, '#abcdef');

        store.set(PET_STORAGE_KEYS.cat, JSON.stringify({
            preset: 'nonexistent-cat',
            bodyScale: 100,
        }));
        assert.equal(loadSavedCat(read).preset, 'orange-tabby');
    } finally {
        dom.window.close();
    }
});

test('visitors can remix only licensed public designs and never inherit creator-only rights', async () => {
    const { canRemix, viewerRights, dom } = await loadHelpers();
    try {
        const original = { is_mine: true, is_public: false, license: { code: 'entropydrop-commercial-1.0', public_license: null } };
        assert.equal(canRemix(original), true);
        assert.equal(viewerRights(original), original.license.code);
        const legacy = { ...original, is_mine: false, is_public: true };
        assert.equal(canRemix(legacy), false);
        assert.equal(viewerRights(legacy), 'unknown');
        const published = { ...legacy, license: { ...legacy.license, public_license: 'cc-by-nc-4.0' } };
        assert.equal(canRemix(published), true);
        assert.equal(viewerRights(published), 'cc-by-nc-4.0');
        assert.equal(canRemix({ ...published, is_public: false }), false);
    } finally { dom.window.close(); }
});

test('profile and Space require a public companion and the offline transfer excludes identity', async () => {
    const { publicCompanion, offlineAppearance, dom } = await loadHelpers();
    try {
        const pet = { id: 'pet-id', name: 'Snow', schema_version: 1, species: 'cat', config: { preset: 'calico' }, is_public: true };
        const choice = { owner_id: 'owner', pet };
        assert.equal(publicCompanion(choice, 'owner'), pet);
        for (const is_public of [false, undefined, 'true', 1]) {
            const invalid = { ...choice, pet: { ...pet, is_public } };
            assert.equal(publicCompanion(invalid, 'owner'), null);
            assert.throws(() => offlineAppearance(invalid, 'owner', pet.id, 'nonce'), /pet_changed/);
        }
        assert.throws(() => offlineAppearance(choice, 'other', pet.id, 'nonce'), /pet_changed/);
        assert.throws(() => offlineAppearance(choice, 'owner', 'changed', 'nonce'), /pet_changed/);
        const { expires, ...appearance } = offlineAppearance(choice, 'owner', pet.id, 'nonce');
        assert.ok(expires > Date.now() && expires <= Date.now() + 120000);
        assert.deepEqual(appearance, { nonce: 'nonce', is_public: true, species: 'cat', schema_version: 1, config: pet.config });
    } finally { dom.window.close(); }
});

test('photo provenance tracks each draft, edits and undo without entering model JSON', async () => {
    const {
        createHistoryState, applyHistoryEdit, previewHistoryDraft, undoHistory, redoHistory,
        presetDog, presetCat, loadSavedDog, loadSavedCat, saveSavedDog, saveSavedCat, photoJob, withPhotoJob, dom,
    } = await loadHelpers();
    try {
        const files = new Map();
        const save = (k, text) => files.set(k, text);
        const read = key => files.get(key);
        const dog = presetDog('corgi');
        let state = createHistoryState(dog);
        state = applyHistoryEdit(state, withPhotoJob(dog, 'job-a', 'cc-by-nc-4.0', true));
        assert.equal(state.past.length, 1, 'identical model with a new source is still a new edit');
        state = previewHistoryDraft(state, 'legScale', 135);
        state = applyHistoryEdit(state, { ...state.current, ears: 'folded' });
        assert.equal(photoJob(state.current).id, 'job-a');
        saveSavedDog(state.current, save);
        saveSavedCat(withPhotoJob(presetCat('calico'), 'job-b', 'entropydrop-commercial-1.0', false), save);
        const restored = loadSavedDog(read);
        assert.equal(photoJob(restored).code, 'cc-by-nc-4.0');
        assert.equal(photoJob(restored).id, 'job-a');
        assert.equal(photoJob(restored).isPublic, true);
        assert.equal(photoJob(loadSavedCat(read)).isPublic, false);
        assert.equal(photoJob(withPhotoJob(dog, 'legacy', 'unknown')).isPublic, undefined);
        assert.equal(photoJob(withPhotoJob(dog, 'invalid', 'unknown', 'false')).isPublic, undefined);
        assert.equal(photoJob(loadSavedCat(read)).id, 'job-b');
        assert.deepEqual(JSON.parse(JSON.stringify(restored)), { ...dog, legScale: 135, ears: 'folded' });
        state = applyHistoryEdit(state, presetDog('shiba'));
        assert.equal(photoJob(state.current), undefined);
        state = undoHistory(state);
        assert.equal(photoJob(state.current).id, 'job-a');
        assert.equal(photoJob(state.current).isPublic, true);
        state = redoHistory(state);
        saveSavedDog(state.current, save);
        assert.equal(photoJob(loadSavedDog(read)), undefined);
        assert.equal(photoJob(loadSavedCat(read)).id, 'job-b');
    } finally { dom.window.close(); }
});

test('same-origin standalone saves are read-only fallbacks and malformed storage is safe', async () => {
    const { loadSavedDog, loadSavedCat, saveSavedDog, presetDog, presetCat, dom } = await loadHelpers();
    try {
        const dog = presetDog('pug');
        const cat = presetCat('siamese');
        const data = new Map([
            ['voxelpup.dog.v2', JSON.stringify(dog)],
            ['voxelcat.cat.v1', JSON.stringify(cat)],
        ]);
        const read = key => data.get(key) ?? null;
        assert.deepEqual(loadSavedDog(read), dog);
        assert.deepEqual(loadSavedCat(read), cat);
        saveSavedDog(presetDog('aussie'), (k, v) => data.set(k, v));
        assert.equal(loadSavedDog(read).preset, 'aussie');
        assert.equal(data.get('voxelpup.dog.v2'), JSON.stringify(dog));
        assert.equal(loadSavedDog(() => '{"preset":["pug"]}').preset, 'corgi');
        assert.equal(loadSavedCat(() => { throw Error('storage denied'); }).preset, 'orange-tabby');
        assert.equal(saveSavedDog(dog, () => { throw Error('quota'); }), false);
        assert.equal(saveSavedDog(dog, () => false), false);
        assert.equal(saveSavedDog(dog, () => true), true);
    } finally {
        dom.window.close();
    }
});

test('local migration upgrades each valid draft once and preserves private provenance and previous keys', async () => {
    const { migrateSavedPet, loadSavedDog, loadSavedCat, photoJob, dom } = await loadHelpers();
    try {
        const job = { id: 'job-a', code: 'original-work', isPublic: false };
        const dog = JSON.stringify({
            preset: 'shiba', marks: { paint1: '#ffcc00' }, markingMap: { face: Array(10).fill('111111111111') },
            _photoJob: job,
        });
        const files = new Map([
            ['voxelpup.dog.v2', dog],
            ['voxelPet.cat.v1', '{"preset":"ragdoll","coat":"#ABCDEF"}'],
        ]);
        const read = key => files.get(key) ?? null;
        const writes = [];
        const save = (key, value) => { files.set(key, value); writes.push(key); };
        assert.equal(photoJob(loadSavedDog(read)).isPublic, false);
        assert.equal(read('voxelPet.dog.v1'), null, 'rendering must be read-only');
        assert.ok(migrateSavedPet('dog', read, save));
        assert.equal(read('voxelpup.dog.v2'), dog);
        const upgraded = JSON.parse(read('voxelPet.dog.v1'));
        assert.deepEqual(upgraded.markingMap.face, ['111111', '111111', '..11..', '11..11', '11..11']);
        assert.deepEqual(upgraded._photoJob, job);
        assert.equal(photoJob(loadSavedDog(read)).isPublic, false);
        assert.equal(migrateSavedPet('dog', read, save), false);
        assert.ok(migrateSavedPet('cat', read, save));
        const cat = JSON.parse(read('voxelPet.cat.v1'));
        assert.equal(cat.face, 'classic');
        assert.equal(cat.coat, '#abcdef');
        assert.deepEqual(cat, loadSavedCat(read));
        assert.equal(migrateSavedPet('cat', read, save), false);
        assert.deepEqual(writes, ['voxelPet.dog.v1', 'voxelPet.cat.v1']);
    } finally { dom.window.close(); }
});

test('in-place face grid migration requires a verified local copy of the original painting', async () => {
    const { migrateSavedPet, dom } = await loadHelpers();
    try {
        const key = 'voxelPet.dog.v1', backup = key + '.original-grid';
        const old = JSON.stringify({ preset: 'shiba', marks: { paint1: '#ffcc00' },
            markingMap: { face: Array(10).fill('111111111111') } });
        const files = new Map([[key, old]]);
        const read = k => files.get(k) ?? null;
        const save = (k, v) => { files.set(k, v); };
        assert.equal(migrateSavedPet('dog', read, () => false), false);
        assert.equal(migrateSavedPet('dog', read, () => true), false);
        assert.equal(read(key), old);
        files.set(backup, 'another painting');
        assert.equal(migrateSavedPet('dog', read, save), false);
        assert.equal(read(backup), 'another painting');
        assert.equal(read(key), old);
        files.delete(backup);
        assert.ok(migrateSavedPet('dog', read, save));
        assert.equal(read(backup), old);
        assert.equal(JSON.parse(read(key)).markingMap.face.length, 5);
        assert.equal(migrateSavedPet('dog', read, save), false);
    } finally { dom.window.close(); }
});

test('migration skips invalid, unknown, inaccessible and concurrently changed drafts', async () => {
    const { migrateSavedPet, dom } = await loadHelpers();
    try {
        const old = '{"preset":"corgi"}';
        let writes = 0;
        const save = () => { writes++; };
        for (const raw of [null, '', '{', '{"preset":"siamese"}', '{"preset":"pug","legScale":73}',
            '{"preset":"pug","future":true}', '{"preset":"pug","marks":{"future":"#cccccc"}}',
            '{"preset":"pug","_photoJob":{"id":"a","code":"unknown","isPublic":"false"}}',
            '{"preset":"pug","_photoJob":{"id":"a","code":"unknown","future":1}}']) {
            const read = key => key === 'voxelPet.dog.v1' || raw === null ? raw : old;
            assert.equal(migrateSavedPet('dog', read, save), false);
        }
        for (const first of [old, null]) {
            let reads = 0;
            const read = key => key !== 'voxelPet.dog.v1' ? old : ++reads === 1 ? first : '{"preset":"pug"}';
            assert.equal(migrateSavedPet('dog', read, save), false);
        }
        assert.equal(migrateSavedPet('dog', () => { throw Error('denied'); }, save), false);
        assert.equal(migrateSavedPet('dog', () => old, () => { throw Error('quota'); }), false);
        assert.equal(writes, 0);
    } finally { dom.window.close(); }
});

test('editable projects round-trip all breeds, normalize legacy grids and reject corrupt edits', async () => {
    const { parsePetProject, dom } = await loadHelpers();
    try {
        for (const species of ['cat', 'dog']) {
            const api = await import(`@entropydrop/voxel-pet/${species}`);
            for (const id of Object.keys(api.PRESETS)) {
                const pet = (api.presetDog ?? api.presetCat)(id);
                const project = parsePetProject(JSON.stringify(pet));
                assert.equal(project?.species, species, id);
                assert.deepEqual(project.pet, pet, id);
            }
        }
        const oldCat = parsePetProject('\uFEFF{"preset":"siamese","eyes":"odd","coat":"#ABCDEF"}').pet;
        assert.equal(oldCat.coat, '#abcdef');
        assert.equal(oldCat.head, 'standard');
        assert.equal(oldCat.cheeks, 'auto');
        assert.equal(oldCat.nose, 'auto');
        const editedCat = { ...oldCat, head: 'narrow', cheeks: 'full', nose: '#ef7c65',
            bellyColor: '#9b856b', pawColor: '#3a2821', backColor: '#f3f3f2',
            muzzleColor: '#b28164', cheekColor: '#c2997a', pattern: 'calico', calicoFace: 'flipped' };
        assert.deepEqual(parsePetProject(JSON.stringify(editedCat)).pet, editedCat);
        const legacy = {
            preset: 'shiba', marks: { paint1: '#ffcc00' },
            markingMap: { face: Array(10).fill('111111111111') },
            unknown: 'discard me',
        };
        const { pet } = parsePetProject(JSON.stringify(legacy));
        assert.equal(pet.markingMap.face.length, 5);
        assert.equal(pet.markingMap.face[0], '111111');
        assert.ok(!Object.hasOwn(pet, 'unknown'));
        assert.deepEqual(parsePetProject(JSON.stringify(pet)).pet, pet);
        for (const styles of [
            { faceStyle: 'hound' }, { faceStyle: 'bulldog' }, { earStyle: 'butterfly', ears: 'bat' },
            { faceStyle: 'chihuahua', muzzle: 'short', head: 'standard', headHeight: 'tall', bodyLength: 'long' },
            { earStyle: 'drop', ears: 'floppy' }, { earStyle: 'pointed', ears: 'upright' },
            { earStyle: 'button', ears: 'folded' },
        ]) {
            const next = { ...pet, ...styles };
            assert.deepEqual(parsePetProject(JSON.stringify(next)).pet, next);
        }
        for (const input of [null, {}, [], { preset: '__proto__' }, { preset: ['corgi'] },
            { preset: 'pug', legScale: 73 }, { preset: 'shiba', coat: 'red' },
            { preset: 'husky', marks: { bogus: '#111111' } }, { preset: 'husky', markingMap: { face: ['??'] } },
            { preset: 'siamese', ears: 'enormous' }, { preset: 'siamese', eyes: 'unknown' },
            { preset: 'siamese', head: 'tall' }, { preset: 'siamese', cheeks: 3 }, { preset: 'siamese', nose: 'odd' },
            { preset: 'siamese', bodyScale: 150 },
            { preset: 'american', bellyColor: 'auto' }, { preset: 'maine', pawColor: ['#323132'] },
            { preset: 'tuxedo', backColor: '#fff' },
            { preset: 'tuxedo', cheekColor: 'auto' }, { preset: 'american', muzzleColor: null },
            { preset: 'bulldog', faceStyle: 'auto' }, { preset: 'shiba', faceStyle: ['hound'] },
            { preset: 'bloodhound', earStyle: 'bat' }, { preset: 'chihuahua', earStyle: null },
            { preset: 'samoyed', headHeight: 'auto' }, { preset: 'pug', bodyLength: ['long'] },
            { preset: 'calico', calicoFace: 'auto' }, { preset: 'calico', calicoFace: ['flipped'] },
        ]) assert.equal(parsePetProject(JSON.stringify(input)), null, JSON.stringify(input));
        assert.equal(parsePetProject('{oops'), null);
    } finally {
        dom.window.close();
    }
});

test('native paint grids protect eyes and noses and survive changes of muzzle size', async () => {
    const { paintDogCell, clearDogCoatDetails, parsePetProject, presetDog, dom } = await loadHelpers();
    const { gridSize, protectedCell, selectOption } = await import('@entropydrop/voxel-pet/dog');
    try {
        const original = { ...presetDog('shiba'), accessory: 'collar', marks: { tag: '#998811' } };
        const one = paintDogCell(original, 'bib', 0, 0, '1', '#998877');
        const erased = paintDogCell(one, 'bib', 0, 0, '.', original.coat);
        assert.deepEqual(JSON.parse(JSON.stringify(erased)), original);
        assert.equal(one.marks.paint1, '#998877');
        let painted = original;
        for (const area of ['shoeL', 'shoeR', 'bib', 'lips', 'snout', 'face']) {
            const [w, h] = gridSize(painted, area);
            const before = JSON.stringify(painted);
            const next = paintDogCell(painted, area, 0, 0, '1', '#998877');
            assert.equal(JSON.stringify(painted), before, 'old history snapshots must remain untouched');
            assert.equal(next.markingMap[area][0][0], '1');
            const saved = JSON.stringify(next);
            assert.deepEqual(parsePetProject(saved).pet, JSON.parse(saved));
            assert.equal(paintDogCell(next, area, w, h, '2', '#abcdef'), next);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                if (protectedCell(next, area, x, y)) {
                    assert.equal(paintDogCell(next, area, x, y, '2', '#abcdef'), next);
                }
            }
            painted = next;
        }
        const long = selectOption(painted, 'muzzle', 'long');
        assert.equal(long.markingMap.snout.length, 4);
        assert.equal(long.markingMap.snout[0][0], '1');
        assert.deepEqual(long.markingMap.face, [...painted.markingMap.face]);
        assert.equal(selectOption(long, 'muzzle', 'flat').markingMap.snout.length, 1);
        // A profile change must never downsample the original long muzzle's hand-painted rows.
        const detailed = paintDogCell({ ...long, head: 'narrow' }, 'snout', 2, 3, '2', '#623014');
        const before = JSON.parse(JSON.stringify(detailed));
        assert.equal(before.markingMap.snout[3][2], '2');
        const small = selectOption(detailed, 'faceStyle', 'chihuahua');
        assert.deepEqual(small, { ...before, faceStyle: 'chihuahua' });
        const reopened = parsePetProject(JSON.stringify(small)).pet;
        assert.deepEqual(selectOption(reopened, 'faceStyle', 'auto'), before);
        assert.equal(JSON.stringify(detailed), JSON.stringify(before));
        assert.deepEqual(JSON.parse(JSON.stringify(clearDogCoatDetails(painted))), original);
    } finally {
        dom.window.close();
    }
});

test('photo color transfer needs valid points and preserves the rig, eyes, collar and painted pixels', async () => {
    const { sampleDogCoat, paintDogCell, parsePetProject, presetDog, dom } = await loadHelpers();
    try {
        const dog = paintDogCell({
            ...presetDog('husky'), legScale: 130, accessory: 'collar', eyeMode: 'split', leftEye: '#abcdef',
            marks: { tag: '#eeeeee' },
        }, 'face', 0, 0, '2', '#770077');
        const image = { width: 240, height: 180, data: new Uint8ClampedArray(240 * 180 * 4) };
        for (let i = 0; i < image.data.length; i += 4) image.data.set([170, 97, 57, 255], i);
        const a = [0.35, 0.4], b = [0.65, 0.4], n = [0.5, 0.66];
        for (const pts of [[], [a, b], [b, b, n], [a, b, [0.5, 0.1]], [a, b, [NaN, 0.5]]]) {
            assert.equal(sampleDogCoat(image, pts, dog), null);
        }
        const next = sampleDogCoat(image, [b, a, n], dog);
        assert.ok(next);
        assert.deepEqual(sampleDogCoat(image, [a, b, n], dog), next);
        assert.notEqual(next.coat, dog.coat);
        for (const key of ['preset', 'legScale', 'head', 'tail', 'muzzle', 'eyes', 'leftEye', 'eyeMode', 'nose', 'accessory', 'accessoryColor']) {
            assert.equal(next[key], dog[key], key);
        }
        assert.equal(next.marks.tag, '#eeeeee');
        assert.equal(next.marks.paint2, '#770077');
        assert.equal(next.markingMap.face[0][0], '2');
        assert.deepEqual(parsePetProject(JSON.stringify(next)).pet, next);
    } finally {
        dom.window.close();
    }
});

test('the locale schema contains only selectable motions, parts, swatches and expressions', async () => {
    const { en, dom } = await loadHelpers();
    try {
        for (const name of ['cat', 'dog']) {
            const api = await import(`@entropydrop/voxel-pet/${name}`);
            const copy = en.pet[name];
            assert.ok(!('presets' in copy));
            assert.deepEqual(Object.keys(copy.animations).sort(),
                api.ANIMATION_OPTIONS.map(([id]) => id).filter(id => id !== 'none').sort());
            for (const { key, items } of [...api.SHAPE_OPTIONS, ...api.COAT_OPTIONS]) {
                assert.ok(copy.groups[key], key);
                for (const [id] of items) assert.ok(copy.options[key]?.[id], `${name}.${key}.${id}`);
            }
            const optional = name === 'dog' ? api.OPTIONAL_SHAPES : api.OPTIONAL_PATTERNS;
            for (const [style, values] of Object.entries(optional)) {
                const key = style === 'earStyle' ? 'ears' : style;
                assert.ok(copy.groups[key], key);
                if (style !== 'earStyle') assert.ok(copy.options[key].auto);
                for (const value of values) assert.ok(copy.options[key][value], `${name}.${key}.${value}`);
            }
            if (name === 'cat') for (const key of api.OPTIONAL_COLORS) assert.ok(copy.groups[key]);
        }
        const { EXPRESSION_OPTIONS } = await import('@entropydrop/voxel-pet/workshop');
        for (const [id] of EXPRESSION_OPTIONS) assert.ok(en.pet.expressions.items[id], id);
    } finally {
        dom.window.close();
    }
});

test('the shared cat player holds the wash framing through a shape edit and releases it on walk', async t => {
    const cat = await import('@entropydrop/voxel-pet/cat');
    // Only the atlas fill needs a canvas. Use the real rig, player and clip mixer.
    const previous = global.document;
    global.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
    t.after(() => { global.document = previous; });

    const design = cat.presetCat('orange-tabby');
    const model = cat.buildCat(design);
    t.after(() => cat.disposeCat(model));
    const player = cat.createPlayer(model, 'idle');
    t.after(() => player.dispose());
    player.play('groom');
    player.update(0.2);
    assert.ok(player.framing.weight > 0 && player.framing.weight < 1);
    assert.equal(player.snapshot().time, 0, 'the head waits while the paw lifts');
    player.update(0.8);
    assert.equal(player.framing.weight, 1);
    assert.ok(player.snapshot().time > 0);

    const edited = cat.buildCat({ ...design, legScale: 75 });
    t.after(() => cat.disposeCat(edited));
    const resumed = cat.createPlayer(edited, 'groom', player.snapshot());
    t.after(() => resumed.dispose());
    assert.equal(resumed.snapshot().time, player.snapshot().time);
    assert.equal(resumed.framing.weight, 1);
    assert.ok(resumed.framing.boxes.length > 0);
    assert.notEqual(resumed.framing.boxes, player.framing.boxes);
    resumed.play('walk');
    resumed.update(1);
    assert.equal(resumed.framing, null);
});

test('PetPage switches species cleanly, disposes WebGL viewport, preserves per-species undo, and handles WebGL fallback', async () => {
    pageBundlePromise ??= compileBundle(true);
    const code = await pageBundlePromise;

    const shared = await petModules();

    let viewportMode = 'ok';
    const lifecycleEvents = [];

    function makeMockViewport(kind) {
        return (_canvas, callbacks) => {
            if (viewportMode === 'unavailable') return null;
            lifecycleEvents.push(`mount:${kind}`);
            return {
                prepareRandomize: () => lifecycleEvents.push(`randomize:${kind}`),
                update: () => {},
                reset: () => lifecycleEvents.push(`reset:${kind}`),
                setBackdrop: () => {},
                setAnimation: id => lifecycleEvents.push(`motion:${kind}:${id}`),
                setExpression: id => lifecycleEvents.push(`expression:${kind}:${id}`),
                toggleGrid: () => {},
                toggleScale: () => {},
                toggleNeck: () => callbacks.onNeckView?.(true),
                dispose: () => lifecycleEvents.push(`dispose:${kind}`),
            };
        };
    }

    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/pet/dog', pretendToBeVisual: true });
    const { window } = dom;
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

    const module = { exports: {} };
    const stubRequire = name => {
        if (name.startsWith('pet-css:')) return {};
        if (name === 'pet-stub:Icon') return { Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }) };
        if (name === 'pet-stub:SEO') return { SEO: () => null };
        if (name === 'pet-stub:Footer') return { Footer: () => React.createElement('footer', null, 'Footer') };
        if (name === '@entropydrop/voxel-pet/dog') {
            return {
                ...shared[name],
                createViewport: makeMockViewport('dog'),
            };
        }
        if (name === '@entropydrop/voxel-pet/cat') {
            return {
                ...shared[name],
                createViewport: makeMockViewport('cat'),
            };
        }
        return shared[name] ?? require(name);
    };

    vm.runInNewContext(code, {
        module,
        exports: module.exports,
        require: stubRequire,
        window,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        HTMLElement: window.HTMLElement,
        Event: window.Event,
        MouseEvent: window.MouseEvent,
        KeyboardEvent: window.KeyboardEvent,
        URL,
        URLSearchParams,
        requestAnimationFrame: fn => window.setTimeout(() => fn(16), 0),
        cancelAnimationFrame: id => window.clearTimeout(id),
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        queueMicrotask,
        console,
    });

    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const rootEl = window.document.getElementById('root');
    const root = createRoot(rootEl);
    const { PetPage, PetWorkshop, en } = module.exports;

    try {
        window.localStorage.setItem('voxelpup.dog.v2', '{"preset":"corgi"}');
        await React.act(async () => {
            root.render(
                React.createElement(
                    MemoryRouter,
                    { initialEntries: ['/pet/dog'] },
                    React.createElement(
                        Routes,
                        null,
                        React.createElement(Route, { path: '/pet/dog', element: React.createElement(PetPage, { current: en }) }),
                        React.createElement(Route, { path: '/pet/cat', element: React.createElement(PetPage, { current: en }) }),
                    ),
                ),
            );
        });

        assert.deepEqual(JSON.parse(window.localStorage.getItem('voxelPet.dog.v1')),
            shared['@entropydrop/voxel-pet/dog'].presetDog('corgi'));
        const checkControls = count => {
            const rows = rootEl.querySelectorAll('.pet-motion-row [role="toolbar"]');
            assert.equal(rows.length, 2);
            assert.equal(rootEl.querySelector('.pet-motion-row select'), null);
            for (const [index, total] of [count + 1, 14].entries()) {
                const buttons = rows[index].querySelectorAll('button');
                const ids = Array.from(buttons, button => button.value);
                assert.equal(ids.length, total);
                assert.equal(new Set(ids).size, total);
                assert.ok(!ids.includes('none') && !ids.includes('grab'));
                assert.equal(ids[0], 'auto');
                for (const button of buttons) {
                    assert.ok(button.querySelector('svg') && button.textContent.trim());
                }
            }
            assert.equal(rootEl.querySelector('.pet-inspector a[href="/space/intro"], [data-preset], .pet-presets-section, .pet-face-btn, .pet-preview-controls output'), null);
            assert.equal(rootEl.querySelector('input[id$="-legacy-scale"], .pet-files, .pet-photo-open, .pet-photo'), null);
            assert.doesNotMatch(rootEl.textContent, /GLB|Ready for EntropyDrop Space|Face Close-Up|Drag to orbit|Breed Presets|Still/);
            assert.ok(rootEl.querySelector('.pet-header .pet-cloud'));
            const canvas = rootEl.querySelector('canvas');
            assert.equal(window.document.getElementById(canvas.getAttribute('aria-describedby')).textContent, en.pet.viewport.helpKeyboard);
        };
        assert.deepEqual(lifecycleEvents.slice(0, 1), ['mount:dog']);
        assert.equal(rootEl.querySelectorAll('[role="tab"]').length, 3);
        assert.equal(rootEl.querySelectorAll('[role="tabpanel"][hidden="until-found"]').length, 2);
        for (const tab of rootEl.querySelectorAll('[role="tab"]')) {
            const panel = window.document.getElementById(tab.getAttribute('aria-controls'));
            assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
        }
        checkControls(25);
        const automatic = rootEl.querySelector('.pet-motion-strip button[value="auto"]');
        const idle = rootEl.querySelector('.pet-motion-strip button[value="idle"]');
        assert.equal(automatic.getAttribute('aria-pressed'), 'true');
        await React.act(async () => automatic.click());
        assert.equal(lifecycleEvents.at(-1), 'motion:dog:none');
        assert.equal(automatic.getAttribute('aria-pressed'), 'false');
        await React.act(async () => idle.click());
        assert.equal(lifecycleEvents.at(-1), 'motion:dog:idle');
        assert.equal(idle.getAttribute('aria-pressed'), 'true');

        await React.act(async () => rootEl.querySelector('.pet-motion-strip button[value="hug"]').click());
        assert.equal(lifecycleEvents.at(-1), 'motion:dog:hug');
        await React.act(async () => rootEl.querySelector('.pet-motion-strip button[value="angry"]').click());
        assert.equal(lifecycleEvents.at(-1), 'expression:dog:angry');

        // Edit a part directly, without a breed picker.
        const ears = () => rootEl.querySelector('input[name$="-ears"]:checked').value;
        const initialEars = ears();
        const ear = rootEl.querySelector('input[name$="-ears"]:not(:checked)');
        await React.act(async () => ear.click());
        assert.equal(ears(), ear.value);
        const undoBtn = rootEl.querySelector(`button[aria-label="${en.pet.toolbar.undo}"]`);
        assert.equal(undoBtn.getAttribute('aria-disabled'), null);

        // Switch to Cat via in-page species switcher link -> disposes dog, mounts cat with two tabs.
        const catLink = rootEl.querySelector('a[href="/pet/cat"]');
        assert.ok(catLink, 'in-page cat switcher link should be present');
        await React.act(async () => {
            catLink.click();
        });
        assert.ok(lifecycleEvents.includes('dispose:dog'), 'dog viewport should be disposed on switch');
        assert.ok(lifecycleEvents.includes('mount:cat'), 'cat viewport should mount on switch');
        assert.equal(rootEl.querySelectorAll('[role="tab"]').length, 2);

        checkControls(16);
        assert.equal(rootEl.querySelector('.pet-motion-strip button[value="auto"]').getAttribute('aria-pressed'), 'true');
        await React.act(async () => rootEl.querySelector('.pet-motion-strip button[value="shake"]').click());
        assert.equal(lifecycleEvents.at(-1), 'motion:cat:shake');
        await React.act(async () => rootEl.querySelector('.pet-motion-strip button[value="wink"]').click());
        assert.equal(lifecycleEvents.at(-1), 'expression:cat:wink');

        // Switching back to dog preserves the edits and undo history.
        const dogLink = rootEl.querySelector('a[href="/pet/dog"]');
        await React.act(async () => {
            dogLink.click();
        });
        assert.ok(lifecycleEvents.includes('dispose:cat'), 'cat viewport should be disposed on switch back');
        const undoAfterReturn = rootEl.querySelector(`button[aria-label="${en.pet.toolbar.undo}"]`);
        assert.equal(undoAfterReturn.getAttribute('aria-disabled'), null, 'dog undo history should persist across species switch');

        assert.equal(ears(), ear.value);
        // Ctrl+Z restores the original ears.
        await React.act(async () => {
            window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
        });
        assert.equal(ears(), initialEars);

        // Search can reveal a panel without a tab click. A draft must survive
        // pagehide even when the browser freezes before the next React render.
        const coatPanel = rootEl.querySelector('[id$="-panel-coat"]');
        await React.act(async () => {
            coatPanel.dispatchEvent(new window.Event('beforematch'));
        });
        assert.equal(coatPanel.hidden, false);
        const color = coatPanel.querySelector('input[id$="-coat-custom"]');
        await React.act(async () => {
            color.value = '#55aa88';
            color.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const savedDog = () => JSON.parse(window.localStorage.getItem('voxelPet.dog.v1'));
        assert.notEqual(savedDog().coat, '#55aa88');
        await React.act(async () => {
            window.dispatchEvent(new window.Event('pagehide'));
            assert.equal(savedDog().coat, '#55aa88');
        });
        assert.equal(window.localStorage.getItem('voxelPet.cat.v1'), null);

        const dogField = (key, value) => rootEl.querySelector('input[name$="-' + key + '"][value="' + value + '"]');
        await React.act(async () => rootEl.querySelectorAll('[role="tab"]')[0].click());
        for (const [key, value] of [['headHeight', 'tall'], ['bodyLength', 'long']]) {
            assert.ok(dogField(key, 'auto').checked);
            await React.act(async () => dogField(key, value).click());
            assert.equal(savedDog()[key], value);
            await React.act(async () => dogField(key, 'auto').click());
            assert.ok(!Object.hasOwn(savedDog(), key));
        }
        for (const [style, basic] of [['drop', 'floppy'], ['pointed', 'upright'], ['button', 'folded']]) {
            await React.act(async () => dogField('ears', style).click());
            assert.equal(ears(), style);
            assert.equal(savedDog().earStyle, style);
            assert.equal(savedDog().ears, basic);
            await React.act(async () => dogField('ears', basic).click());
            assert.ok(!Object.hasOwn(savedDog(), 'earStyle'));
        }
        await React.act(async () => dogField('ears', 'butterfly').click());
        assert.equal(ears(), 'butterfly');
        assert.equal(savedDog().earStyle, 'butterfly');
        assert.equal(savedDog().ears, 'bat');
        await React.act(async () => dogField('ears', 'bat').click());
        assert.equal(ears(), 'bat');
        assert.ok(!Object.hasOwn(savedDog(), 'earStyle'));
        await React.act(async () => undoAfterReturn.click());
        assert.equal(ears(), 'butterfly');
        await React.act(async () => rootEl.querySelectorAll('[role="tab"]')[2].click());
        assert.ok(dogField('faceStyle', 'auto').checked);
        const beforeStyle = savedDog();
        for (const id of ['hound', 'bulldog', 'chihuahua']) {
            await React.act(async () => dogField('faceStyle', id).click());
            assert.deepEqual(savedDog(), { ...beforeStyle, faceStyle: id });
        }
        await React.act(async () => dogField('faceStyle', 'auto').click());
        assert.deepEqual(savedDog(), beforeStyle);
        assert.equal(savedDog().earStyle, 'butterfly');
        await React.act(async () => rootEl.querySelector('.pet-reset').click());
        assert.ok(!Object.hasOwn(savedDog(), 'earStyle'));

        // The default tabby stores only explicit overrides. Auto restores the original texture.
        await React.act(async () => rootEl.querySelector('a[href="/pet/cat"]').click());
        await React.act(async () => rootEl.querySelectorAll('[role="tab"]')[1].click());
        const catField = (key, value) => rootEl.querySelector('input[name$="-' + key + '"][value="' + value + '"]');
        const savedCat = () => JSON.parse(window.localStorage.getItem('voxelPet.cat.v1'));
        await React.act(async () => catField('muzzleColor', '#7d563c').click());
        await React.act(async () => catField('cheekColor', '#22242a').click());
        assert.equal(savedCat().muzzleColor, '#7d563c');
        assert.equal(savedCat().cheekColor, '#22242a');
        assert.ok(catField('bellyColor', 'auto').checked && catField('pawColor', 'auto').checked);
        await React.act(async () => catField('bellyColor', '#7d563c').click());
        await React.act(async () => catField('pawColor', '#22242a').click());
        assert.equal(savedCat().bellyColor, '#7d563c');
        assert.equal(savedCat().pawColor, '#22242a');
        await React.act(async () => catField('pattern', 'spotted').click());
        assert.ok(catField('muzzleColor', '#7d563c').checked && catField('cheekColor', '#22242a').checked);
        assert.equal(catField('pawColor', 'auto'), null);
        assert.ok(catField('bellyColor', '#7d563c').checked);
        await React.act(async () => catField('bellyColor', 'auto').click());
        assert.ok(!Object.hasOwn(savedCat(), 'bellyColor'));
        await React.act(async () => catField('pattern', 'tabby').click());
        assert.ok(catField('pawColor', '#22242a').checked);
        await React.act(async () => catField('pawColor', 'auto').click());
        assert.ok(!Object.hasOwn(savedCat(), 'pawColor'));
        assert.equal(catField('backColor', 'auto'), null);
        await React.act(async () => catField('pattern', 'tuxedo').click());
        assert.ok(catField('muzzleColor', '#7d563c').checked && catField('cheekColor', '#22242a').checked);
        assert.equal(catField('cheekColor', 'auto').closest('fieldset').querySelector('legend').textContent,
            en.pet.cat.groups.faceBaseColor);
        for (const key of ['muzzleColor', 'cheekColor']) {
            await React.act(async () => catField(key, 'auto').click());
            assert.ok(!Object.hasOwn(savedCat(), key));
        }
        assert.equal(catField('bellyColor', 'auto'), null);
        await React.act(async () => catField('backColor', '#eef0f2').click());
        assert.equal(savedCat().backColor, '#eef0f2');
        await React.act(async () => catField('backColor', 'auto').click());
        assert.ok(!Object.hasOwn(savedCat(), 'backColor'));
        await React.act(async () => catField('pattern', 'point').click());
        assert.equal(catField('cheekColor', 'auto'), null);
        assert.equal(catField('muzzleColor', 'auto'), null);
        assert.equal(catField('calicoFace', 'auto'), null);
        await React.act(async () => catField('pattern', 'calico').click());
        assert.ok(catField('calicoFace', 'auto').checked);
        await React.act(async () => catField('calicoFace', 'flipped').click());
        assert.equal(savedCat().calicoFace, 'flipped');
        await React.act(async () => catField('pattern', 'tabby').click());
        assert.equal(catField('calicoFace', 'flipped'), null);
        await React.act(async () => catField('pattern', 'calico').click());
        assert.ok(catField('calicoFace', 'flipped').checked);
        await React.act(async () => catField('calicoFace', 'auto').click());
        assert.ok(!Object.hasOwn(savedCat(), 'calicoFace'));

        // Verify WebGL unavailable fallback renders alert cleanly.
        await React.act(async () => {
            root.unmount();
        });
        viewportMode = 'unavailable';
        const fallbackRoot = createRoot(rootEl);
        await React.act(async () => {
            fallbackRoot.render(
                React.createElement(
                    MemoryRouter,
                    { initialEntries: ['/pet/dog'] },
                    React.createElement(PetPage, { current: en }),
                ),
            );
            await Promise.resolve();
        });
        const alertBox = rootEl.querySelector('[role="alert"]');
        assert.ok(alertBox, 'WebGL fallback alert should render');
        assert.ok(alertBox.textContent.includes(en.pet.viewport.webglUnavailable));
        await React.act(async () => {
            fallbackRoot.unmount();
        });

        const oldDraft = '{"preset":"shiba"}';
        window.localStorage.setItem('voxelPet.dog.v1', oldDraft);
        const cloudRoot = createRoot(rootEl);
        await React.act(async () => {
            cloudRoot.render(React.createElement(MemoryRouter, { initialEntries: ['/pet/dog'] },
                React.createElement(PetWorkshop, {
                    current: en, onInteraction: () => {},
                    initialProject: { species: 'dog', pet: shared['@entropydrop/voxel-pet/dog'].presetDog('pug') },
                })));
        });
        await React.act(async () => { cloudRoot.unmount(); });
        assert.equal(window.localStorage.getItem('voxelPet.dog.v1'), oldDraft);
    } finally {
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
});

test('Pet workshop keeps CSS strictly scoped and never imports standalone voxel_pet stylesheets', () => {
    const petFiles = [
        path.join(projectRoot, 'src/pages/PetPage.tsx'),
        ...readdirSync(path.join(projectRoot, 'src/pages/pet')).map(file => path.join(projectRoot, 'src/pages/pet', file)),
    ];
    for (const file of petFiles) {
        const source = readFileSync(file, 'utf8');
        assert.doesNotMatch(source, /voxel_pet\/.*style\.css/, `${path.basename(file)} must not import standalone voxel_pet CSS`);
        assert.doesNotMatch(source, /@entropydrop\/voxel-pet.*\.css/, `${path.basename(file)} must not import voxel-pet CSS`);
    }

    const css = readFileSync(path.join(projectRoot, 'src/pages/pet/petWorkshop.css'), 'utf8');
    assert.doesNotMatch(css, /(^|\n)\s*:root\b/, 'petWorkshop.css must not declare global :root rules');
    assert.doesNotMatch(css, /(^|\n)\s*(html|body|button|svg)\s*[,{]/, 'petWorkshop.css must not declare unscoped global element rules');

    // Verify PetPage is lazy-loaded in App.tsx and not statically imported by HomePage/DiscoveryPage/FigurePage.
    const appSource = readFileSync(path.join(projectRoot, 'src/App.tsx'), 'utf8');
    assert.match(appSource, /lazy\(\(\)\s*=>\s*import\(['"]\.\/pages\/PetPage['"]\)/);
    for (const page of ['HomePage.tsx', 'DiscoveryPage.tsx', 'FigurePage.tsx']) {
        const pageSource = readFileSync(path.join(projectRoot, 'src/pages', page), 'utf8');
        assert.doesNotMatch(pageSource, /voxel-pet|PetPage/, `${page} must not import PetPage or voxel-pet`);
    }
});

test('Photo to Pet opens on the waving Shiba, seats the neutral Ragdoll and has static front views without WebGL', async () => {
    const { en, dom } = await loadHelpers();
    const { outputFiles } = await build({
        entryPoints: [path.join(projectRoot, 'src/pages/petLibrary/PhotoExamples.tsx')],
        bundle: true, write: false, format: 'cjs', jsx: 'automatic', packages: 'external',
    });
    const mod = { exports: {} };
    const shared = await petModules();
    let webgl = false;
    const previews = [];
    for (const species of ['cat', 'dog']) {
        const id = '@entropydrop/voxel-pet/' + species;
        shared[id] = { ...shared[id], createViewport(canvas, { initialAnimation }) {
            if (!webgl) return null;
            canvas.getContext = () => null;
            const preview = { species, initialAnimation, expression: 'auto' };
            previews.push(preview);
            return {
                toggleGrid() {}, setBackdrop() {}, update() {}, setCamera() {}, dispose() {},
                setExpression(id) { preview.expression = id; },
                setAnimation(mode, { rest, greeting }) {
                    Object.assign(preview, { mode, rest, zone: greeting?.zone, face: greeting?.expression });
                },
            };
        } };
    }
    vm.runInNewContext(outputFiles[0].text, {
        module: mod, exports: mod.exports,
        window: dom.window,
        require: id => id === '@iconify/react' ? { Icon: () => null } : shared[id] ?? require(id),
    });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
        await React.act(() => root.render(React.createElement(mod.exports.PhotoExamples, { current: en })));
        assert.equal(host.querySelector('.pg-pair').dataset.breed, 'shiba');
        assert.equal(host.querySelector('.pg-pair img').getAttribute('src'), '/articles/images/dog_original.webp');
        assert.equal(host.querySelector('.pg-breeds button[aria-pressed=true]').textContent, 'Black Shiba');
        assert.deepEqual(Array.from(host.querySelectorAll('.pg-breeds button'), el => el.textContent),
            ['Black Shiba', 'Ragdoll']);
        assert.equal(host.querySelectorAll('button').length, 2);
        assert.equal(host.querySelector('.pg-row button'), null);
        for (const button of host.querySelectorAll('.pg-breeds button')) {
            await React.act(() => button.click());
            assert.equal(button.getAttribute('aria-pressed'), 'true');
            const photo = host.querySelector('.pg-pair img').getAttribute('src');
            assert.equal(photo, button.querySelector('img').getAttribute('src'));
            assert.ok(readFileSync(path.join(projectRoot, 'public', photo)).length > 0);
            const breed = host.querySelector('.pg-pair').dataset.breed;
            const url = host.querySelector('.pg-model img').getAttribute('src');
            assert.equal(url, `/images/pet-examples/${breed}-front.webp`);
            assert.equal(readFileSync(path.join(projectRoot, 'public', url)).toString('ascii', 8, 12), 'WEBP');
        }

        webgl = true;
        await React.act(() => root.render(React.createElement(mod.exports.PhotoExamples, { key: 'live', current: en })));
        await React.act(() => host.querySelector('.pg-breeds button:last-child').click());
        await React.act(() => host.querySelector('.pg-breeds button').click());
        const dog = { species: 'dog', initialAnimation: 'auto', expression: 'auto', mode: 'auto', rest: 'sit', zone: 'paw', face: undefined };
        const cat = { species: 'cat', initialAnimation: 'sit', expression: 'normal', mode: 'auto', rest: 'sit', zone: undefined, face: undefined };
        assert.deepEqual(previews, [dog, cat, dog]);
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

test('Space loads the workshop players and watches both species without bundling a second renderer', async () => {
    const { workshopPetPlugin } = await import('../scripts/space-pet.mjs');
    const plugin = workshopPetPlugin();
    const inputs = new Set();
    const context = { addWatchFile(file) { inputs.add(path.relative(projectRoot, file).replaceAll('\\', '/')); } };
    assert.equal(await plugin.transform.call(context, '', '/src/editor.js'), undefined);
    const code = await plugin.transform.call(context, 'stale fallback', '/client/vendor/voxel-pet.js');
    for (const module of ['src/expressions.js', 'src/reactions.js', 'src/player.js', 'cat_editor/src/player.js']) {
        assert.ok(inputs.has('packages/voxel-pet/' + module), module);
    }
    assert.match(code, /three\/webgpu/);
    assert.match(code, /createCompanion/);
    assert.doesNotMatch(code, /stale fallback|WebGLRenderer|OrbitControls/);
});

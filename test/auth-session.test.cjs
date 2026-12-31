const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const root = path.resolve(__dirname, '..');

function compile(entry, base = 'https://api.example.test/skin') {
    return buildSync({ entryPoints: [path.join(root, entry)], bundle: true, write: false,
        platform: 'node', format: 'cjs', external: ['react'],
        define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(base) },
    }).outputFiles[0].text;
}

function environment(fetch, token = 'existing-token') {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example.test/skin/generate' });
    const { window } = dom;
    if (token) window.localStorage.setItem('token', token);
    window.localStorage.setItem('isAuto', 'false');
    window.fetch = fetch;
    const events = [], alerts = [];
    for (const name of ['logout', 'auth-token-updated', 'global-error']) window.addEventListener(name, () => events.push(name));
    const module = { exports: {} };
    const context = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator,
        alert: message => alerts.push(message), fetch: (...args) => window.fetch(...args), URL, URLSearchParams, Request, Response, Headers, FormData, Blob, AbortController, DOMException,
        Event: window.Event, CustomEvent: window.CustomEvent, atob, console, require, module, exports: module.exports });
    return { dom, window, events, alerts, context, load(entry, base) {
        vm.runInContext(compile(entry, base), context);
        return context.module.exports;
    } };
}

function json(body, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('pet write capability covers saves, generation and exports without changing reads or other services', async () => {
    const seen = []
    const env = environment(async (input, init) => {
        const headers = input instanceof Request ? input.headers : new Headers(init.headers)
        seen.push([headers.get('X-Pet-Client'), headers.get('Content-Type')])
        return json({})
    }, null)
    const { apiFetch } = env.load('src/utils/api.ts')
    for (const [path, method, body] of [
        ['/api/pets', 'POST', '{}'], ['/api/pets/abc', 'PATCH', '{}'],
        ['/api/pets/photo-jobs', 'POST', new FormData()],
        ['https://api.example.test/api/pets/abc/codex?revision=1', 'POST', new Blob()],
        ['/skin/api/pets/abc/primary', 'PUT', '{}'], ['/api/pets/abc?revision=2', 'DELETE'],
        ['/api/pets?scope=discover', 'GET'], ['/api/pets/abc/reference', 'GET'],
        ['/api/other', 'POST'], ['https://another.example/api/pets', 'POST'],
    ]) await apiFetch(path, { method, body, auth: 'none' })
    assert.deepEqual(seen.map(([v]) => v), ['2','2','2','2','2','2',null,null,null,null])
    assert.equal(seen[0][1], 'application/json')
    assert.equal(seen[2][1], null)
    env.dom.window.close()
})

for (const failure of [503, 'network', 'malformed']) {
    test(`temporary refresh failure ${failure} preserves the session`, async () => {
        const env = environment(async input => {
            if (String(input).includes('/auth/refresh')) {
                if (failure === 'network') throw new TypeError('offline');
                return json({}, failure === 'malformed' ? 200 : failure);
            }
            return json({}, 401);
        });
        env.request = env.load('src/utils/httpClient.ts').request;
        const result = await env.request('https://api.example.test/skin/api/users/me');
        assert.equal(result.status, 503);
        assert.equal(env.window.localStorage.getItem('token'), 'existing-token');
        assert.equal(env.events.includes('logout'), false);
        assert.equal(env.alerts.length, 0);
        assert.equal(env.events.includes('global-error'), true);
        env.dom.window.close();
    });
}

test('explicit refresh rejection expires the session once', async () => {
    const env = environment(async () => json({}, 401));
    env.request = env.load('src/utils/httpClient.ts').request;
    await env.request('https://api.example.test/skin/api/users/me');
    assert.equal(env.window.localStorage.getItem('token'), null);
    assert.equal(env.events.filter(e => e === 'logout').length, 1);
    assert.equal(env.alerts.length, 1);
    env.dom.window.close();
});

function jwt(sub, exp = 9999999999) {
    return `header.${Buffer.from(JSON.stringify({ sub, exp })).toString('base64url')}.signature`;
}

test('concurrent 401 requests share refresh and retain POST bodies', async () => {
    let refreshes = 0;
    const retriedBodies = [];
    const oldToken = jwt('user-a', 1);
    const newToken = jwt('user-a', 2);
    const env = environment(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes('/auth/refresh')) {
            refreshes++;
            await new Promise(resolve => setTimeout(resolve, 10));
            return json({ access_token: newToken });
        }
        const headers = input instanceof Request ? input.headers : new Headers(init.headers);
        if (headers.get('Authorization') !== `Bearer ${newToken}`) return json({}, 401);
        retriedBodies.push(input instanceof Request ? await input.text() : init.body);
        return json({ ok: true });
    }, oldToken);
    env.request = env.load('src/utils/httpClient.ts').request;
    const url = 'https://api.example.test/skin/api/submit';
    const results = await Promise.all([
        env.request(new Request(url, { method: 'POST', body: 'first' })),
        env.request(url, { method: 'POST', body: 'second' }),
    ]);
    assert.deepEqual(results.map(r => r.status), [200, 200]);
    assert.equal(refreshes, 1);
    assert.deepEqual(retriedBodies.sort(), ['first', 'second']);
    env.dom.window.close();
});

test('401 refresh returning a different JWT sub aborts before replaying mutations or reads', async () => {
    const retried = [];
    const env = environment(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes('/auth/refresh')) {
            return json({ access_token: jwt('user-b', 2) });
        }
        const headers = input instanceof Request ? input.headers : new Headers(init?.headers);
        if (headers.get('Authorization') === `Bearer ${jwt('user-b', 2)}`) {
            retried.push({ url, method: init?.method || 'GET' });
            return json({ committed: true });
        }
        return json({}, 401);
    }, jwt('user-a', 1));
    const { request } = env.load('src/utils/httpClient.ts');
    await assert.rejects(
        request('https://api.example.test/skin/api/orders', { method: 'POST', body: '{"item":1}' }),
        { name: 'AbortError' },
    );
    assert.deepEqual(retried, [], 'mutation must never replay under another account');
    assert.equal(env.events.includes('global-error'), false);
    env.dom.window.close();
});

test('401 refresh from anonymous session aborts before replaying mutating methods', async () => {
    const retried = [];
    const env = environment(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes('/auth/refresh')) {
            return json({ access_token: jwt('user-a', 2) });
        }
        const headers = input instanceof Request ? input.headers : new Headers(init?.headers);
        if (headers.get('Authorization') === `Bearer ${jwt('user-a', 2)}`) {
            retried.push(init?.method || 'GET');
            return json({ ok: true });
        }
        return json({}, 401);
    }, null);
    const { request } = env.load('src/utils/httpClient.ts');
    await assert.rejects(
        request('https://api.example.test/skin/api/orders', { method: 'POST', body: '{}' }),
        { name: 'AbortError' },
    );
    assert.deepEqual(retried, []);
    env.window.localStorage.removeItem('token');
    const getRes = await request('https://api.example.test/skin/api/users/me', { method: 'GET' });
    assert.equal(getRes.status, 200);
    assert.deepEqual(retried, ['GET']);
    env.dom.window.close();
});

test('revokeAuthSession times out hung logout requests and clears local token', async () => {
    let aborted = false;
    const env = environment(async (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
        });
    }), jwt('user-a', 1));
    const { revokeAuthSession } = env.load('src/utils/authClient.ts');
    await revokeAuthSession(30);
    assert.equal(aborted, true);
    assert.equal(env.window.localStorage.getItem('token'), null);
    assert.equal(env.events.includes('auth-token-updated'), true);
    env.dom.window.close();
});

test('API defaults and normalization strip legacy site mount', () => {
    const env = environment(async () => json({}));
    const { API_BASE_URL, normalizeApiBase } = env.load('src/utils/apiConfig.ts', '');
    assert.equal(API_BASE_URL, 'http://localhost:8000');
    assert.equal(normalizeApiBase('https://api.example.test/'), 'https://api.example.test');
    assert.equal(normalizeApiBase('https://api.example.test/skin'), 'https://api.example.test');
    assert.equal(normalizeApiBase('https://api.example.test/skin/'), 'https://api.example.test');
    env.dom.window.close();
});

test('an earlier account response cannot populate the next account page', async () => {
    let resolveResponse;
    const env = environment(() => new Promise(resolve => { resolveResponse = resolve; }));
    const { apiFetch } = env.load('src/utils/api.ts');
    const pending = apiFetch('/api/users/me');
    await new Promise(resolve => setTimeout(resolve, 0));
    env.window.localStorage.setItem('token', 'another-account');
    resolveResponse(json({ id: 'previous-account', credits: 100 }));
    await assert.rejects(pending, { name: 'AbortError' });
    env.dom.window.close();
});

test('mounted React consumers observe login, account changes and logout without reloading', async () => {
    const env = environment(async () => json({}), null);
    const oldWindow = global.window, oldDocument = global.document;
    global.window = env.window;
    global.document = env.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const { useAuthSession } = env.load('src/hooks/useAuthSession.ts');
    let effects = 0;
    function Consumer() {
        const session = useAuthSession();
        React.useEffect(() => { effects++; }, [session]);
        return React.createElement('span', null, session || 'anonymous');
    }
    const node = env.window.document.getElementById('root');
    const reactRoot = createRoot(node);
    const token = (sub, exp) => `header.${Buffer.from(JSON.stringify({ sub, exp })).toString('base64url')}.signature`;
    try {
        await React.act(() => reactRoot.render(React.createElement(Consumer)));
        assert.equal(node.textContent, 'anonymous');
        await React.act(() => {
            env.window.localStorage.setItem('token', token('user-a', 1));
            env.window.dispatchEvent(new env.window.Event('auth-token-updated'));
        });
        assert.equal(node.textContent, 'user-a');
        const effectsBeforeRefresh = effects;
        await React.act(() => {
            env.window.localStorage.setItem('token', token('user-a', 2));
            env.window.dispatchEvent(new env.window.Event('auth-token-updated'));
        });
        assert.equal(effects, effectsBeforeRefresh);
        await React.act(() => {
            env.window.localStorage.setItem('token', token('user-b', 2));
            env.window.dispatchEvent(new env.window.StorageEvent('storage', { key: 'token' }));
        });
        assert.equal(node.textContent, 'user-b');
        await React.act(() => {
            env.window.localStorage.removeItem('token');
            env.window.dispatchEvent(new env.window.Event('logout'));
        });
        assert.equal(node.textContent, 'anonymous');
    } finally {
        await React.act(() => reactRoot.unmount());
        global.window = oldWindow;
        global.document = oldDocument;
        delete global.IS_REACT_ACT_ENVIRONMENT;
        env.dom.window.close();
    }
});


test('main-site refresh restores a legacy path-scoped session', async () => {
    const calls = [];
    const env = environment(async (url, init) => {
        calls.push({ url: String(url), credentials: init.credentials });
        return String(url).includes('/skin/api/auth/refresh') ? json({ access_token: 'restored' }) : json({}, 401);
    });
    const { refreshAuthSession } = env.load('src/utils/authClient.ts');
    assert.equal((await refreshAuthSession()).token, 'restored');
    assert.deepEqual(calls, [
        { url: 'https://api.example.test/api/auth/refresh', credentials: 'include' },
        { url: 'https://api.example.test/skin/api/auth/refresh', credentials: 'include' },
    ]);
    assert.equal(env.window.localStorage.getItem('token'), 'restored');
    env.window.close();
});

for (const failure of [503, 'offline']) {
    test(`legacy refresh ${failure} must not expire a session after primary 401`, async () => {
        const env = environment(async url => {
            if (String(url).includes('/skin/api/auth/refresh')) {
                if (failure === 'offline') throw new Error('offline');
                return json({}, failure);
            }
            return json({}, 401);
        });
        const { refreshAuthSession } = env.load('src/utils/authClient.ts');
        assert.equal((await refreshAuthSession()).terminal, false);
        assert.equal(env.window.localStorage.getItem('token'), 'existing-token');
        env.window.close();
    });
}

test('Space handoff rejects external destinations and keeps tokens in the fragment', () => {
    const env = environment(async () => json({}));
    const { resolveSpaceDestination, spaceDestinationWithToken, isSpaceTokenValid } = env.load('src/utils/spaceLogin.ts');
    const fallback = 'https://space.entropydrop.com/';
    const page = 'https://entropydrop.com/space/login';
    for (const candidate of ['https://evil.example/', '//evil.example', 'javascript:alert(1)',
        'https://space.entropydrop.com.evil.example/', 'https://user:password@space.entropydrop.com/',
        '/space/login', 'https://entropydrop.com/skin/generate']) {
        assert.equal(resolveSpaceDestination(candidate, fallback, page).href, fallback);
    }
    const target = resolveSpaceDestination('https://space.entropydrop.com/?force_pc=1#view=world', fallback, page);
    const handoff = new URL(spaceDestinationWithToken(target, 'access-token', new URL(page).origin));
    assert.equal(handoff.searchParams.get('force_pc'), '1');
    assert.equal(handoff.searchParams.has('token'), false);
    assert.equal(new URLSearchParams(handoff.hash.slice(1)).get('token'), 'access-token');
    assert.equal(new URLSearchParams(handoff.hash.slice(1)).get('view'), 'world');
    const local = resolveSpaceDestination('/space/app/?force_pc=1', '/space/app/', 'http://localhost:5173/space/login');
    assert.equal(spaceDestinationWithToken(local, 'secret', 'http://localhost:5173'), 'http://localhost:5173/space/app/?force_pc=1');
    assert.equal(isSpaceTokenValid('broken'), false);
    assert.equal(isSpaceTokenValid('a.' + Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 60 })).toString('base64url') + '.b'), true);
    env.window.close();
});

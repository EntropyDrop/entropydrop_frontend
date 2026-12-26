const test = require('node:test');
const kitSpecifications = require('./fixtures/kit-specifications.json');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const checkoutWindow = require('./fixtures/checkout-window.cjs');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const initialDOM = new JSDOM('<div></div>');
global.window = initialDOM.window; global.document = initialDOM.window.document;
const React = require('react');
const { createRoot } = require('react-dom/client');

const compiled = build({
    stdin: { contents: `export * from './src/pages/figure/print/FigureCommissionDialog'; export { FIGURE_MODELS } from './src/pages/figure/print/figureModels'; export { default as en } from './src/constants/locales/en';`, resolveDir: path.resolve(__dirname, '..'), loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react'],
    plugins: [{ name: 'commission-boundaries', setup(build) {
        build.onResolve({ filter: /\/components\/GoogleSignInButton$|(?:\/utils|\.)\/(api|authClient|authSession)$|\/hooks\/useAuthSession$/ }, args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const addressA = { id: 'address-a', recipient_name: 'Alex Example', country: 'US', state: 'CA', city: 'San Jose', detail_address: 'First example address', zip_code: '95131', phone: '+1 2025550100', is_default: true };
const addressB = { ...addressA, id: 'address-b', detail_address: 'Second example address', is_default: false };

async function withDialog(options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    dom.window.HTMLElement.prototype.scrollIntoView = function () {};
    const requests = [], navigated = [], events = [], redirects = [];
    let closed = 0, session = options.guest ? null : 'account-a';
    const listeners = new Set();
    const server = { stock: [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: 10, stock: 300, available: true, kit_specifications: kitSpecifications }], addresses: [addressA], status: 200, addressStatus: 200, postStatus: 200, deleteStatus: 200, pendingPost: null, pendingLoad: null, ...options.server };
    const module = { exports: {} };
    vm.runInNewContext(await compiled, { module, exports: module.exports, console, AbortController, URL, URLSearchParams, document, window: checkoutWindow(dom.window, redirects), localStorage: dom.window.localStorage, Event: dom.window.Event, confirm: () => options.confirmDelete !== false,
        require(name) {
            if (name.endsWith('/utils/authClient')) return { waitForAuthReady: async () => {} };
            if (name.endsWith('/utils/authSession')) return { getAuthSessionKey: () => session };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => session) };
            if (name.endsWith('/utils/api') || name === './api') return { apiResponseJson: response => response.json(), apiFetch: async (url, init = {}) => {
                requests.push({ url, ...init });
                events.push(url);
                if (url === '/api/auth/google') {
                    const authStatus = server.authStatus ?? 200;
                    return { ok: authStatus === 200, status: authStatus, json: async () => server.authBody ?? { access_token: 'jwt-session-1' } };
                }
                if (url === '/api/orders/payment/status') return { ok: !options.statusFail, status: options.statusFail ? 503 : 200,
                    json: async () => options.payment ?? { payment_enabled: true, figure_orders_enabled: true } };
                if (url.endsWith('/create-checkout-session')) return { ok: !server.checkoutError, status: server.checkoutError ? 500 : 200, json: async () => server.checkoutError ? { detail: server.checkoutError } : { id: 'cs_test_direct_1', status: server.stripeStatus || 'open', checkout_url: 'https://checkout.stripe.com/c/pay/cs_test_direct_1' } };
                if (url.endsWith('/pay')) return { ok: !server.captureError, status: server.captureError ? 400 : 200, json: async () => server.captureError ? { detail: server.captureError } : { id: 'order-a', status: 'paid' } };
                const post = init.method === 'POST';
                if (post && url === '/api/orders' && server.pendingPost) await server.pendingPost.promise;
                if (!post && server.pendingLoad) await server.pendingLoad.promise;
                if (init.method === 'PUT') server.addresses = server.addresses.map(address => address.id === url.split('/').at(-1) ? { ...address, ...JSON.parse(init.body) } : address);
                if (init.method === 'DELETE') {
                    if (server.pendingDelete) await server.pendingDelete.promise;
                    if (server.deleteStatus === 200) server.addresses = server.addresses.filter(address => address.id !== url.split('/').at(-1));
                    return { ok: server.deleteStatus === 200, status: server.deleteStatus };
                }
                if (url === '/api/addresses') {
                    if (server.failAddressRefresh && requests.some(request => request.method === 'DELETE')) return { ok: false, status: 500, json: async () => ({}) };
                    if (server.addressStatus !== 200) return { ok: false, status: server.addressStatus, json: async () => ({}) };
                    return { ok: true, status: 200, json: async () => server.addresses };
                }
                const status = post ? server.postStatus : server.status;
                return { ok: status === 200, status, json: async () => {
                    if (post && server.nonJsonPostError) throw new SyntaxError('Unexpected token < in JSON');
                    return url.includes('model-stock') ? server.stock : server.postError ? { detail: server.postError } : { id: 'order-a' };
                } };
            } };
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.endsWith('/components/GoogleSignInButton')) return { GoogleSignInButton: ({ onSuccess, onError }) => React.createElement('button', { type: 'button', onClick: () => options.googleError ? onError?.() : onSuccess?.({ credential: options.googleCredential ?? 'google-jwt-1' }) }, 'Google sign in') };
            if (name === 'react-router-dom') return { useNavigate: () => url => navigated.push(url), Link: ({ to, children, ...props }) => React.createElement('a', { href: to, ...props }, children) };
            return require(name);
        },
    });
    const root = createRoot(document.getElementById('root'));
    const { FigureCommissionDialog, FIGURE_MODELS, en } = module.exports;
    const source = { id: 'skin-a', name: 'Fixture', publisher: 'Maker', publisherId: 'maker-a', parentId: '', publicLicense: '' };
    const button = text => Array.from(document.querySelectorAll('button')).find(element => element.textContent === text || element.getAttribute('aria-label') === text);
    const click = element => React.act(async () => { assert.ok(element); element.click(); });
    try {
        await React.act(async () => root.render(React.createElement(FigureCommissionDialog, { current: en, source, model: FIGURE_MODELS[0], onClose: () => { closed++; } })));
        await check({ server, requests, navigated, button, click, en, redirects, events, closed: () => closed,
            submit: () => button(en.figurePrint.commissionOrder.checkout),
            buyNow: () => Array.from(document.querySelectorAll('button')).find(el => el.textContent === en.figurePrint.commissionOrder.buying || el.textContent.startsWith(en.figurePrint.commissionOrder.buyNow)),
            resolve: pending => React.act(async () => pending.resolve()),
            restore: () => React.act(async () => dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pageshow', { persisted: true }))),
            unmount: () => React.act(async () => root.unmount()),
            switchAccount: account => React.act(async () => { session = account; listeners.forEach(listener => listener()); }),
        });
        assert.equal(requests.some(request => request.url.includes('figure_print_terms')), false, 'commissioning is separate from download consent');
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

test('commissioning loads US address book, shows USD DDP & 14+ badges without creator or PayPal controls, then opens Orders', async () => {
    await withDialog({}, async env => {
        const t = env.en.figurePrint.commissionOrder;
        assert.ok(document.body.textContent.includes('$30.00 USD'));
        assert.ok(document.body.textContent.includes(t.usDdpBadge));
        assert.ok(document.body.textContent.includes(t.collectibleBadge));
        assert.equal(document.body.textContent.includes('PayPal'), false);
        assert.equal(document.body.textContent.includes('Creator'), false);
        for (const label of ['$10.00 USD per order (DDP)', '2 days', '10 business days', 'CUTE-10cm DIY kit', kitSpecifications.assembly_note]) {
            assert.ok(document.body.textContent.includes(label), `missing label: ${label}`);
        }
        const details = Object.fromEntries(Array.from(document.querySelectorAll('dt')).map(term => [term.textContent, term.nextElementSibling.textContent]));
        assert.equal(details[t.shipping], '$10.00 USD per order (DDP)');
        assert.equal(details[t.production], '2 days');
        assert.equal(details[t.productName], 'CUTE-10cm DIY kit');
        assert.equal(details[t.customSkinId], 'skin-a');
        assert.equal(details[t.dimensions], kitSpecifications.dimensions);
        assert.deepEqual(Array.from(document.querySelectorAll('li')).map(item => item.textContent), kitSpecifications.materials.map(material => `${material.name} ×${material.quantity}${material.description ? ` — ${material.description}` : ''}`));
        const pending = deferred(); env.server.pendingPost = pending;
        const submit = env.submit(); assert.equal(submit.disabled, false);
        await React.act(async () => { submit.click(); submit.click(); });
        assert.equal(env.requests.filter(request => request.url === '/api/orders' && request.method === 'POST').length, 1);
        assert.equal(env.navigated.length, 0);
        assert.equal(env.button(env.en.modal.cancel).disabled, true);
        await env.resolve(pending);
        const post = env.requests.find(request => request.url === '/api/orders' && request.method === 'POST');
        assert.deepEqual(JSON.parse(post.body), { order_type: 'print', log_id: 'skin-a', model_type: 'Cute DIY Kit', shipping_source: 'address_book', address_id: addressA.id, quantity: 1, sticker_language: 'en', expected_shipping_fee: 10 });
        assert.deepEqual(env.navigated, ['/skin/orders']);
    });
});

for (const [label, stock] of [
    ['an older model is the only product', [{ model_type: 'PLA+sticker', price: 60, available: true }]],
    ['the Cute kit is sold out', [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: 10, stock: 0, available: false }]],
    ['the shipping fee is missing', [{ model_type: 'Cute DIY Kit', price: 30, available: true, kit_specifications: kitSpecifications }]],
    ['the shipping fee is negative', [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: -10, available: true, kit_specifications: kitSpecifications }]],
    ['the price is invalid', [{ model_type: 'Cute DIY Kit', price: 0, available: true }]],
]) test(`commissioning cannot order when ${label}`, async () => {
    await withDialog({ server: { stock } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.ok(document.body.textContent.includes(env.en.figurePrint.commissionOrder.unavailable));
        await env.click(env.submit());
        assert.equal(env.requests.some(request => request.url === '/api/orders' && request.method === 'POST'), false);
    });
});

test('guests see sign-in and cannot retrieve addresses or create orders', async () => {
    await withDialog({ guest: true }, async env => {
        assert.ok(env.button('Google sign in'));
        assert.equal(env.submit(), undefined);
        assert.equal(env.requests.some(request => request.url === '/api/addresses'), false);
        assert.equal(env.requests.some(request => request.url === '/api/orders' && request.method === 'POST'), false);
    });
});

test('guest Google sign-in posts { token } to /api/auth/google, stores access_token, dispatches auth-token-updated, and closes the drawer', async () => {
    await withDialog({ guest: true, googleCredential: 'google-id-token-xyz' }, async env => {
        let authEvents = 0;
        window.addEventListener('auth-token-updated', () => { authEvents++; });
        await env.click(env.button('Google sign in'));
        const authReq = env.requests.find(request => request.url === '/api/auth/google' && request.method === 'POST');
        assert.ok(authReq, 'expected POST /api/auth/google');
        assert.deepEqual(JSON.parse(authReq.body), { token: 'google-id-token-xyz' });
        assert.equal(window.localStorage.getItem('token'), 'jwt-session-1');
        assert.equal(authEvents, 1);
        assert.equal(env.closed(), 1);
    });
});

for (const [label, opts] of [
    ['backend rejects token', { guest: true, server: { authStatus: 400 } }],
    ['response omits access_token', { guest: true, server: { authBody: {} } }],
    ['Google widget reports error', { guest: true, googleError: true }],
]) test(`failed guest Google sign-in (${label}) keeps the drawer open and shows loginFailed`, async () => {
    await withDialog(opts, async env => {
        await env.click(env.button('Google sign in'));
        assert.equal(window.localStorage.getItem('token'), null);
        assert.equal(env.closed(), 0);
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(env.en.figurePrint.commissionOrder.loginFailed));
    });
});

test('failed order creation keeps the drawer open without navigating or claiming success', async () => {
    await withDialog({ server: { postStatus: 500 } }, async env => {
        await env.click(env.submit());
        assert.equal(env.navigated.length, 0);
        assert.equal(env.closed(), 0);
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(env.en.figurePrint.commissionOrder.createFailed));
    });
});

test('account changes discard a late order response', async () => {
    await withDialog({}, async env => {
        const pending = deferred(); env.server.pendingPost = pending;
        await env.click(env.submit());
        await env.switchAccount('account-b');
        await env.resolve(pending);
        assert.equal(document.querySelector('dialog'), null);
        assert.equal(env.navigated.length, 0);
        assert.equal(env.requests.find(request => request.url === '/api/orders' && request.method === 'POST').signal.aborted, true);
    });
});

test('unavailable order data is retryable and never enables ordering', async () => {
    await withDialog({ server: { status: 500 } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.ok(document.querySelector('[role="alert"]'));
        env.server.status = 200;
        await env.click(env.button(env.en.figurePrint.retry));
        assert.equal(env.submit().disabled, false);
    });
});

test('kit quantity updates the total and Buy button amount and is sent in one atomic order request', async () => {
    await withDialog({}, async env => {
        assert.ok(document.body.textContent.includes('$40.00 USD'));
        assert.ok(env.buyNow().textContent.includes('$40.00 USD'));
        const select = document.querySelector('select');
        await React.act(async () => { select.value = '3'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
        assert.ok(document.body.textContent.includes('$100.00 USD'));
        assert.ok(env.buyNow().textContent.includes('$100.00 USD'));
        assert.ok(document.body.textContent.includes('$10.00 USD per order (DDP)'));
        const pending = deferred(); env.server.pendingPost = pending;
        await env.click(env.submit());
        assert.equal(select.disabled, true);
        const posts = env.requests.filter(request => request.url === '/api/orders' && request.method === 'POST');
        assert.equal(posts.length, 1);
        assert.equal(JSON.parse(posts[0].body).quantity, 3);
        await env.resolve(pending);
    });
});

test('quantity selection respects available stock and the 10-kit order limit', async () => {
    await withDialog({ server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: 10, stock: 2, available: true, kit_specifications: kitSpecifications }] } }, async () => {
        assert.deepEqual(Array.from(document.querySelectorAll('select option')).map(option => option.value), ['1', '2']);
    });
    await withDialog({}, async () => {
        assert.equal(document.querySelectorAll('select option').length, 10);
    });
});

test('kit details come from the catalog response, including future model specifications', async () => {
    const specifications = { product_name: 'Catalog-only product', dimensions: 'Approx. 8 × 5 × 3 cm', materials: [{ name: 'New part', quantity: 2 }], assembly_note: 'Catalog assembly instructions.' };
    await withDialog({ server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: 10, stock: 2, available: true, kit_specifications: specifications }] } }, async env => {
        assert.ok(document.body.textContent.includes(specifications.product_name));
        assert.ok(document.body.textContent.includes(specifications.dimensions));
        assert.ok(document.body.textContent.includes('New part ×2'));
        assert.ok(document.body.textContent.includes(specifications.assembly_note));
        assert.equal(document.body.textContent.includes('10 × 6.7 × 4.1 cm'), false);
        assert.equal(env.submit().disabled, false);
    });
});

test('missing catalog specifications block ordering instead of substituting frontend text', async () => {
    await withDialog({ server: { stock: [{ model_type: 'Cute DIY Kit', price: 30, shipping_fee: 10, stock: 2, available: true }] } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.ok(document.body.textContent.includes(env.en.figurePrint.commissionOrder.specificationsUnavailable));
        assert.equal(document.body.textContent.includes(kitSpecifications.dimensions), false);
    });
});

function addressCard(street) {
    return [...document.querySelectorAll('div')].find(element => element.textContent === street)?.parentElement;
}

test('an incomplete selected address blocks adding a kit until its recipient is saved', async () => {
    await withDialog({ server: { addresses: [{ ...addressA, recipient_name: '' }] } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.ok(document.querySelector('footer').textContent.includes(env.en.address.completeAddress));
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(env.button(env.en.address.editAddress));
        await React.act(async () => {
            const input = document.querySelector('[name="recipient_name"]');
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Saved Recipient');
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        await env.click(env.button(env.en.address.save));
        assert.ok(document.querySelector('footer').textContent.includes('Saved Recipient'));
        assert.equal(env.submit().disabled, false);
    });
});

test('a non-US legacy address shows US-only DDP guidance and blocks checkout until corrected', async () => {
    await withDialog({ server: { addresses: [{ ...addressA, country: 'GB', state: '', city: 'London', zip_code: 'SW1A 1AA', phone: '+44 7700900123' }] } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.equal(env.buyNow().disabled, true);
        assert.ok(document.querySelector('footer').textContent.includes(env.en.address.validation.country_unsupported));
    });
});

test('deleting an explicitly selected address clears checkout until another address is selected', async () => {
    await withDialog({ server: { addresses: [addressA, addressB] } }, async env => {
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(addressCard(addressB.detail_address));
        assert.ok(document.querySelector('footer').textContent.includes(addressB.detail_address));
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        const pending = deferred(); env.server.pendingDelete = pending;
        await env.click(addressCard(addressB.detail_address).querySelector(`[aria-label="${env.en.address.deleteAddress}"]`));
        assert.ok(document.querySelector('footer').textContent.includes(addressB.detail_address), 'keep the address until deletion succeeds');
        await env.resolve(pending);
        assert.equal(document.querySelector('footer').textContent.includes(addressB.detail_address), false);
        assert.ok(document.querySelector('footer').textContent.includes(env.en.figurePrint.commissionOrder.noAddress));
        assert.equal(env.submit().disabled, true);
        await env.click(env.submit());
        assert.equal(env.requests.some(request => request.url === '/api/orders' && request.method === 'POST'), false);
        await env.click(addressCard(addressA.detail_address));
        assert.equal(env.submit().disabled, false);
        await env.click(env.submit());
        assert.equal(JSON.parse(env.requests.find(request => request.url === '/api/orders' && request.method === 'POST').body).address_id, addressA.id);
    });
});

for (const failAddressRefresh of [false, true]) test(`deleting the last address clears checkout even when refreshing fails: ${failAddressRefresh}`, async () => {
    await withDialog({ server: { failAddressRefresh } }, async env => {
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(env.button(env.en.address.deleteAddress));
        assert.equal(document.body.textContent.includes(addressA.detail_address), false);
        assert.ok(document.body.textContent.includes(env.en.address.noAddresses));
        assert.ok(document.querySelector('footer').textContent.includes(env.en.figurePrint.commissionOrder.noAddress));
        assert.equal(env.submit().disabled, true);
    });
});

test('deleting a different address keeps the selected shipping address', async () => {
    await withDialog({ server: { addresses: [addressA, addressB] } }, async env => {
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(addressCard(addressB.detail_address).querySelector(`[aria-label="${env.en.address.deleteAddress}"]`));
        assert.ok(document.querySelector('footer').textContent.includes(addressA.detail_address));
        assert.equal(env.submit().disabled, false);
    });
});

for (const [label, options] of [['cancelled', { confirmDelete: false }], ['failed', { server: { deleteStatus: 500 } }]]) test(`${label} deletion keeps the address in checkout and in the picker`, async () => {
    await withDialog(options, async env => {
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(env.button(env.en.address.deleteAddress));
        assert.ok(addressCard(addressA.detail_address));
        assert.ok(document.querySelector('footer').textContent.includes(addressA.detail_address));
        assert.equal(env.submit().disabled, false);
        if (label === 'cancelled') assert.equal(env.requests.some(request => request.method === 'DELETE'), false);
    });
});

test('address-book loading failure disables checkout and offers retry', async () => {
    await withDialog({ server: { addressStatus: 500 } }, async env => {
        assert.equal(env.submit().disabled, true);
        assert.ok(document.body.textContent.includes(env.en.figurePrint.commissionOrder.addressLoadFailed));
        env.server.addressStatus = 200;
        await env.click(env.button(env.en.figurePrint.retry));
        assert.equal(env.submit().disabled, false);
    });
});

test('Buy Now creates one direct order and redirects in the same tab for that order', async () => {
    await withDialog({}, async env => {
        assert.equal(env.submit().nextElementSibling, env.buyNow());
        const select = document.querySelector('select');
        await React.act(async () => { select.value = '3'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
        env.events.length = 0;
        await env.click(env.buyNow());
        assert.deepEqual(env.events, ['/api/orders', '/api/orders/order-a/create-checkout-session']);
        const create = env.requests.find(request => request.url === '/api/orders' && request.method === 'POST');
        assert.deepEqual(JSON.parse(create.body), { order_type: 'print', log_id: 'skin-a', model_type: 'Cute DIY Kit', shipping_source: 'address_book', address_id: addressA.id, quantity: 3, sticker_language: 'en', expected_shipping_fee: 10, checkout_mode: 'buy_now' });
        assert.deepEqual(env.redirects, ['https://checkout.stripe.com/c/pay/cs_test_direct_1']);
        assert.equal(JSON.parse(env.requests.at(-1).body).return_url, 'http://localhost/skin/orders');
        assert.deepEqual(env.navigated, []);
        assert.equal(env.closed(), 0);
        assert.equal(env.submit().disabled, true);
        assert.equal(select.disabled, true);
        assert.equal(env.requests.filter(r => r.url.endsWith('/pay')).length, 0, 'only the return page confirms');
    });
});

for (const options of [{ statusFail: true }, { payment: { payment_enabled: true } },
    { payment: { payment_enabled: true, figure_orders_enabled: false } }, { payment: { payment_enabled: false, figure_orders_enabled: true } }]) {
    test(`direct orders and cart additions stay disabled ${JSON.stringify(options)}`, async () => {
        await withDialog(options, async env => {
            const checkout = env.button(env.en.common.paymentUnderMaintenanceBtn);
            assert.equal(checkout.disabled, true);
            assert.equal(env.submit().disabled, true);
            await env.click(checkout);
            await env.click(env.submit());
            assert.equal(env.requests.some(r => r.method === 'POST'), false);
            assert.equal(document.body.textContent.includes('Stripe Checkout'), false);
            assert.deepEqual(env.redirects, []);
        });
    });
}

test('double clicks and a simultaneous Add to cart cannot create duplicate direct purchases', async () => {
    await withDialog({}, async env => {
        const pending = deferred(); env.server.pendingPost = pending;
        const buy = env.buyNow(), cart = env.submit();
        await React.act(async () => { buy.click(); buy.click(); cart.click(); });
        assert.equal(env.redirects.length, 0);
        assert.equal(env.requests.filter(request => request.url === '/api/orders').length, 1);
        await env.resolve(pending);
        assert.equal(env.requests.filter(request => request.url.endsWith('/create-checkout-session')).length, 1);
    });
});

for (const stripeStatus of ['PAID', 'CAPTURE_PENDING']) {
    test(`Buy Now resumes ${stripeStatus} on the order confirmation page without a second order`, async () => {
        await withDialog({}, async env => {
            await env.click(env.buyNow());
            await env.restore();
            assert.equal(env.buyNow().disabled, false);
            env.server.stripeStatus = stripeStatus;
            await env.click(env.buyNow());
            assert.equal(env.requests.filter(r => r.url === '/api/orders').length, 1);
            assert.equal(env.redirects.length, 1);
            assert.deepEqual(env.navigated, ['/skin/orders?order_id=order-a&session_id=cs_test_direct_1']);
        });
    });
}

test('direct-order creation errors leave both actions available and do not redirect', async () => {
    await withDialog({ server: { postStatus: 500 } }, async env => {
        await env.click(env.buyNow());
        assert.deepEqual(env.redirects, []);
        assert.equal(env.requests.some(request => request.url.endsWith('/create-checkout-session')), false);
        assert.equal(env.buyNow().disabled, false);
        assert.equal(env.submit().disabled, false);
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(env.en.figurePrint.commissionOrder.createFailed));
    });
});

test('changing account during direct-order creation aborts checkout and ignores its late result', async () => {
    await withDialog({}, async env => {
        const pending = deferred(); env.server.pendingPost = pending;
        await env.click(env.buyNow());
        await env.switchAccount('account-b');
        await env.resolve(pending);
        assert.deepEqual(env.redirects, []);
        assert.equal(env.requests.find(request => request.url === '/api/orders').signal.aborted, true);
        assert.equal(env.requests.some(request => request.url.endsWith('/create-checkout-session')), false);
        assert.deepEqual(env.navigated, []);
    });
});

for (const options of [{ guest: true }, { server: { addresses: [] } }, { server: { stock: [] } }]) test(`Buy Now keeps existing sign-in, address and stock requirements: ${JSON.stringify(options)}`, async () => {
    await withDialog(options, async env => {
        if (options.guest) assert.equal(env.buyNow(), undefined);
        else {
            assert.equal(env.buyNow().disabled, true);
            await env.click(env.buyNow());
        }
        assert.equal(env.redirects.length, 0);
        assert.equal(env.requests.some(request => request.url === '/api/orders' && request.method === 'POST'), false);
    });
});

test('selecting a different saved address after cancelling Buy Now creates a new order with the updated address', async () => {
    await withDialog({ server: { addresses: [addressA, addressB], captureError: 'Stripe payment is not completed' } }, async env => {
        await env.click(env.buyNow());
        await env.restore();
        await env.click(env.button(env.en.figurePrint.commissionOrder.change));
        await env.click(addressCard(addressB.detail_address));
        assert.ok(document.querySelector('footer').textContent.includes(addressB.detail_address));
        await env.click(env.buyNow());
        assert.equal(env.requests.filter(request => request.url === '/api/orders' && request.method === 'POST').length, 2);
    });
});

test('Stripe initialization failure can retry without creating another direct order', async () => {
    await withDialog({ server: { checkoutError: 'Checkout unavailable' } }, async env => {
        await env.click(env.buyNow());
        assert.deepEqual(env.redirects, []);
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(env.en.checkout.startFailed));
        env.server.checkoutError = null;
        await env.click(env.buyNow());
        assert.equal(env.requests.filter(request => request.url === '/api/orders' && request.method === 'POST').length, 1);
        assert.ok(env.redirects[0].includes('cs_test_direct_1'));
    });
});

test('leaving during direct-order creation aborts it and ignores a late response', async () => {
    await withDialog({}, async env => {
        const pending = deferred(); env.server.pendingPost = pending;
        await env.click(env.buyNow());
        await env.unmount();
        await env.resolve(pending);
        assert.equal(env.requests.find(r => r.url === '/api/orders').signal.aborted, true);
        assert.equal(env.requests.some(r => r.url.endsWith('/create-checkout-session')), false);
        assert.deepEqual(env.redirects, []);
    });
});

const discountedStock = [{ model_type: 'Cute DIY Kit', price: 30, discounted_price: 15, global_discount_bps: 5000, global_discount_version: 3, shipping_fee: 10, stock: 300, available: true, kit_specifications: kitSpecifications }];
test('checkout shows global discount savings and submits the global_discount_version', async () => withDialog({ server: { stock: discountedStock } }, async e => {
    assert.equal(document.querySelector('del').textContent, '$30.00');
    assert.ok(document.body.textContent.includes('50% off'));
    const rows = Array.from(document.querySelectorAll('dt'));
    assert.equal(rows.find(row => row.textContent === e.en.figureDiscount.discount).nextElementSibling.textContent, '−$15.00 USD');
    assert.equal(rows.find(row => row.textContent === e.en.figurePrint.commissionOrder.total).nextElementSibling.textContent, '$25.00 USD');
    await e.click(e.submit());
    const body = JSON.parse(e.requests.find(r => r.url === '/api/orders' && r.method === 'POST').body);
    assert.equal(body.global_discount_version, 3);
    assert.equal(body.creator_code, undefined);
    assert.equal(body.total_price, undefined);
}));

test('guests see the global discount and US DDP shipping', async () => withDialog({ guest: true, server: { stock: discountedStock } }, async e => {
    const rows = Array.from(document.querySelectorAll('dt'));
    assert.equal(rows.find(row => row.textContent === e.en.figurePrint.commissionOrder.total).nextElementSibling.textContent, '$25.00 USD');
    assert.equal(e.requests.some(r => r.url === '/api/creators/quote'), false);
}));

test('a changed promotion refreshes the checkout quote before retrying the order', async () => withDialog({ server: { stock: structuredClone(discountedStock) } }, async e => {
    e.server.stock[0].global_discount_bps = 2500;
    e.server.stock[0].global_discount_version = 4;
    e.server.postStatus = 409; e.server.postError = 'figure_discount_changed';
    await e.click(e.submit());
    assert.ok(document.body.textContent.includes(e.en.figureDiscount.changed));
    assert.ok(document.body.textContent.includes('25% off'));
    assert.ok(document.body.textContent.includes('$32.50 USD'));
    assert.equal(e.closed(), 0);
    e.server.postStatus = 200; e.server.postError = null;
    await e.click(e.submit());
    const submitted = e.requests.filter(r => r.url === '/api/orders' && r.method === 'POST').map(r => JSON.parse(r.body));
    assert.equal(submitted[0].global_discount_version, 3);
    assert.equal(submitted[1].global_discount_version, 4);
}));

test('checkout shows the configured $12.90 shipping fee once per order', async () => withDialog({ server: { stock: [{ ...discountedStock[0], shipping_fee: 12.9 }] } }, async e => {
    assert.ok(document.body.textContent.includes('$12.90 USD per order (DDP)'));
    assert.ok(document.body.textContent.includes('$27.90 USD'));
    await e.click(e.submit());
    const request = e.requests.find(r => r.url === '/api/orders' && r.method === 'POST');
    assert.equal(JSON.parse(request.body).expected_shipping_fee, 12.9);
}));

test('a changed shipping fee refreshes both the shipping line and total before retry', async () => withDialog({ server: { stock: structuredClone(discountedStock) } }, async e => {
    e.server.stock[0].shipping_fee = 12.9;
    e.server.postStatus = 409; e.server.postError = 'figure_shipping_changed';
    await e.click(e.submit());
    assert.ok(document.body.textContent.includes(e.en.figureShipping.changed));
    assert.ok(document.body.textContent.includes('$12.90 USD per order (DDP)'));
    assert.ok(document.body.textContent.includes('$27.90 USD'));
    assert.equal(e.closed(), 0);
    e.server.postStatus = 200; e.server.postError = null;
    await e.click(e.submit());
    const requests = e.requests.filter(r => r.url === '/api/orders' && r.method === 'POST').map(r => JSON.parse(r.body));
    assert.deepEqual(requests.map(r => r.expected_shipping_fee), [10, 12.9]);
}));

test('FE-STU-16 & CONTRACT-4: handles non-JSON 502 responses and structured invalid_shipping_address 409 details', async () => {
    await withDialog({ server: { postStatus: 502, nonJsonPostError: true } }, async e => {
        await e.click(e.submit());
        const alert = document.querySelector('[role="alert"]').textContent;
        assert.ok(alert.includes(e.en.figurePrint.commissionOrder.createFailed));
        assert.equal(alert.includes('SyntaxError'), false);
    });

    await withDialog({ server: { postStatus: 409, postError: { code: 'invalid_shipping_address', fields: { country: 'country_unsupported' } } } }, async e => {
        await e.click(e.submit());
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(e.en.address.validation.country_unsupported));
    });

    await withDialog({ server: { postStatus: 409, postError: { code: 'invalid_shipping_address', fields: { recipient_name: 'required' } } } }, async e => {
        await e.click(e.submit());
        assert.ok(document.querySelector('[role="alert"]').textContent.includes(e.en.address.completeAddress));
    });

    await withDialog({ server: { postStatus: 422, postError: [{ loc: ['body', 'quantity'], msg: 'must be <= 10' }] } }, async e => {
        await e.click(e.submit());
        assert.ok(document.querySelector('[role="alert"]').textContent.includes('quantity: must be <= 10'));
    });
});

const test = require('node:test');
const kitSpecifications = require('./fixtures/kit-specifications.json');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { MemoryRouter, useLocation } = require('react-router-dom');
const checkoutWindow = require('./fixtures/checkout-window.cjs');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const initialDOM = new JSDOM('<div></div>');
global.window = initialDOM.window; global.document = initialDOM.window.document;
const React = require('react');
const { createRoot } = require('react-dom/client');

const compiled = build({
    stdin: { contents: `export * from './src/pages/OrdersPage'; export { OrderKitDetails } from './src/pages/figure/print/KitSpecificationsDetails'; export * from './src/pages/figure/print/orderItems'; export { default as en } from './src/constants/locales/en';`, resolveDir: path.resolve(__dirname, '..'), loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react'],
    plugins: [{ name: 'order-boundaries', setup(build) {
        build.onResolve({ filter: /\/components\/(Skin2DImg|Skin3DModal|Footer)$|(?:\/utils|\.)\/api$|\/utils\/orderReceipt$|\/hooks\/useAuthSession$|\/print\/FigureOrderPreviewModal$/ }, args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

async function fixture(check, options = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    const requests = [], previewLoads = [];
    const redirects = [], receipts = [];
    let session = 'account-a';
    let location;
    const items = Array.from({ length: 3 }, (_, i) => ({ id: `kit-${i}`, refer_log_id: 'skin-a', skin_url: `/snapshot-${i}.png`, model_type: 'Cute DIY Kit', price: 40, kit_specifications_snapshot: kitSpecifications }));
    const legacy = { id: 'legacy', refer_log_id: 'skin-b', skin_url: '/legacy.png', model_type: 'Figure10cm', price: 60 };
    const order = { id: 'order-quantity', order_type: 'print', status: 'pending_payment', price: 180, total_price: 180, shipping_fee: 10, created_at: '2026-10-09T00:00:00Z', items: [...items, legacy], address: options.address, ...options.order };
    const module = { exports: {} };
    vm.runInNewContext(await compiled, { module, exports: module.exports, console, AbortController, URL, URLSearchParams, setTimeout, clearTimeout, Event: dom.window.Event,
        document, window: checkoutWindow(dom.window, redirects),
        require(name) {
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.endsWith('/utils/orderReceipt')) return {
                createOrderReceipt: async data => ({ save: filename => receipts.push({ data, filename }) }),
            };
            if (name.endsWith('/components/Footer')) return { Footer: () => null };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => session };
            if (name.endsWith('/utils/api') || name === './api') return { apiResponseJson: response => response.json(), apiFetch: async (url, init = {}) => {
                requests.push({ url, ...init });
                if (url === '/api/orders/payment/status') {
                    return { ok: !options.statusFail, status: options.statusFail ? 503 : 200,
                        json: async () => options.payment ?? { payment_enabled: true, figure_orders_enabled: true } };
                }
                if (url.endsWith('/payment-status')) return { ok: !options.verifyError, json: async () => options.verified };
                if (url.endsWith('/create-checkout-session')) {
                    if (options.createDeferred) return options.createDeferred;
                    if (options.createResponse) return options.createResponse;
                    return { ok: !options.createError, status: options.createError ? 500 : 200, json: async () => options.createError ? { detail: 'Checkout unavailable' } : { id: 'cs_test_order_1', status: options.stripeStatus || 'open', checkout_url: options.url ?? 'https://checkout.stripe.com/c/pay/cs_test_order_1' } };
                }
                if (url.endsWith('/pay')) {
                    if (options.captureError && !init.skipGlobalError) {
                        dom.window.dispatchEvent(new dom.window.CustomEvent('global-error', { detail: options.captureError }));
                    }
                    if (!options.captureError) order.status = 'paid';
                    return { ok: !options.captureError, status: options.captureError ? 400 : 200, json: async () => options.captureError ? { detail: options.captureError } : order };
                }
                if (url.endsWith('/cancel') && options.cancelConflict) {
                    order.status = 'paid';
                    return { ok: false, status: 409, json: async () => ({}) };
                }
                if (init.method === 'DELETE') {
                    if (options.deleteResponse) return options.deleteResponse;
                    order.items = order.items.filter(item => item.id !== url.split('/').at(-1)); order.price -= 40; order.total_price -= 40;
                }
                return { ok: true, json: async () => ({ items: [order], total_pages: 1 }) };
            } };
            if (name.endsWith('/components/Skin2DImg')) return { Skin2DImg: ({ src, cuteMode = false }) => React.createElement('img', { src, 'data-cute': String(cuteMode) }) };
            if (name.endsWith('/components/Skin3DModal') || name.endsWith('/print/FigureOrderPreviewModal')) {
                previewLoads.push(name.split('/').at(-1));
                if (options.failFirstPreview && previewLoads.length === 1) throw new Error('Preview script unavailable');
            }
            if (name.endsWith('/components/Skin3DModal')) return { Skin3DModal: ({ isOpen, textureUrl }) => isOpen ? React.createElement('div', { 'data-preview': 'legacy' }, textureUrl) : null };
            if (name.endsWith('/print/FigureOrderPreviewModal')) return { FigureOrderPreviewModal: ({ textureUrl, modelType, onClose }) => React.createElement('div', { 'data-preview': 'figure', 'data-model': modelType }, textureUrl, React.createElement('button', { onClick: onClose }, 'Close preview')) };
            return require(name);
        },
    });
    const root = createRoot(document.getElementById('root'), { onCaughtError: options.onCaughtError });
    const { OrdersPage, groupOrderItems, en } = module.exports;
    function Screen() {
        location = useLocation();
        return React.createElement(OrdersPage, { current: en });
    }
    const render = () => root.render(React.createElement(MemoryRouter,
        { initialEntries: ['/skin/orders' + (options.query || '')] }, React.createElement(Screen)));
    const button = label => Array.from(document.querySelectorAll('button')).find(el => el.textContent === label || el.textContent.startsWith(`${label} · `) || el.getAttribute('aria-label') === label);
    const click = el => React.act(async () => { assert.ok(el); el.click(); });
    try {
        await React.act(async () => render());
        await check({ requests, previewLoads, items, en, button, click, groupOrderItems, redirects, receipts, search: () => location.search,
            changeSession: next => React.act(async () => { session = next; render(); }),
            unmount: () => React.act(async () => root.unmount()),
            renderDetails: item => React.act(async () => root.render(React.createElement(module.exports.OrderKitDetails, { item, current: en }))) });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

test('orders show combined quantity, unit price, USD labels, DDP shipping note, and no creator controls', async () => fixture(async e => {
    assert.ok(document.body.textContent.includes('Items (4)'));
    assert.ok(document.body.textContent.includes('Quantity: 3 × $40.00 USD'));
    assert.ok(document.body.textContent.includes('Subtotal: $120.00 USD'));
    assert.ok(document.body.textContent.includes('Quantity: 1 × $60.00 USD'));
    assert.ok(document.body.textContent.includes('$10.00 USD · DDP'));
    assert.equal(document.body.textContent.includes('Creator Code'), false);
    assert.equal(document.body.textContent.includes('PayPal'), false);
    assert.equal(document.querySelectorAll('img').length, 2);
    assert.ok(e.button(e.en.figurePrint.commissionOrder.title));
}));

test('paid orders show the complete shipping snapshot including country and postal code', async () => fixture(async e => {
    assert.equal(document.body.textContent.includes(e.en.figurePrint.commissionOrder.shippingAtCheckout), false);
    for (const text of ['Alex Example', 'United States', 'CA', 'San Jose', 'Example street', '95131', '+1 4085550123']) {
        assert.ok(document.body.textContent.includes(text), `missing address field: ${text}`);
    }
}, { order: { status: 'paid' }, address: { recipient_name: 'Alex Example', country: 'US', state: 'CA', city: 'San Jose', detail_address: 'Example street', zip_code: '95131', phone: '+1 4085550123' } }));

test('international snapshots omit empty regions and postal codes and preserve delivery lines', async () => fixture(async () => {
    const node = document.querySelector('[dir="ltr"]');
    assert.ok(node);
    assert.deepEqual([...node.parentElement.children].map(el => el.textContent), [
        'Sample Recipient', 'United Arab Emirates', 'Dubai', 'Example Street\nUnit 12', '+971 50 000 0000',
    ]);
}, { order: { status: 'paid' }, address: {
    recipient_name: 'Sample Recipient', country: 'AE', state: '', city: 'Dubai', zip_code: '',
    detail_address: 'Example Street\nUnit 12', phone: '+971 50 000 0000',
} }));

test('paid orders awaiting address verification show support instructions and cannot pay again', async () => fixture(async e => {
    assert.ok(document.body.textContent.includes(e.en.figureManagement.statuses.awaiting_address));
    assert.ok(document.body.textContent.includes(e.en.orders.awaitingAddress));
    assert.equal(document.body.textContent.includes(e.en.figureManagement.awaitingAddress), false);
    assert.equal(document.body.textContent.includes(e.en.figureManagement.reviewPending), false);
    assert.equal(e.button(e.en.orders.payNow), undefined);
}, { order: { status: 'paid', goods_status: 'awaiting_address', figure_review_status: 'pending' } }));

test('unpaid orders ignore old address data and collect shipping details during checkout', async () => fixture(async e => {
    assert.equal(document.body.textContent.includes('Old recipient'), false);
    assert.ok(document.body.textContent.includes(e.en.figurePrint.commissionOrder.shippingAtCheckout));
    assert.equal(e.button(e.en.orders.payNow).disabled, false);
}, { address: { recipient_name: 'Old recipient', country: 'US' } }));

test('Pay Now for an order without an address redirects once and waits for the return before confirming', async () => fixture(async e => {
    assert.ok(document.body.textContent.includes(e.en.figurePrint.commissionOrder.shippingAtCheckout));
    assert.equal(e.requests.some(r => r.url.startsWith('/api/addresses')), false);
    const button = e.button(e.en.orders.payNow);
    await React.act(async () => { button.click(); button.click(); });
    const requests = e.requests.filter(r => r.method === 'POST');
    assert.deepEqual(requests.map(r => r.url), ['/api/orders/order-quantity/create-checkout-session']);
    assert.equal(JSON.parse(requests[0].body).return_url, 'http://localhost/skin/orders');
    assert.deepEqual(e.redirects, ['https://checkout.stripe.com/c/pay/cs_test_order_1']);
    for (const label of [e.en.credits.waitingPayment, e.en.orders.removeOne, e.en.orders.cancelOrder, e.en.figurePrint.commissionOrder.title]) {
        assert.equal(e.button(label).disabled, true, label);
    }
}));

for (const options of [{ statusFail: true }, { payment: {} }, { payment: { payment_enabled: true } },
    { payment: { payment_enabled: false, figure_orders_enabled: true } },
    { payment: { payment_enabled: true, figure_orders_enabled: false } }]) {
    test(`closed or incomplete status protects historical carts ${JSON.stringify(options)}`, async () => fixture(async e => {
        assert.equal(e.button(e.en.orders.payNow), undefined);
        const disabled = e.button(e.en.common.paymentUnderMaintenanceBtn);
        assert.equal(disabled.disabled, true);
        await e.click(disabled);
        assert.equal(e.button(e.en.figurePrint.commissionOrder.title).disabled, true);
        assert.equal(e.button(e.en.orders.cancelOrder).disabled, false);
        assert.equal(e.requests.some(r => r.method === 'POST'), false);
        assert.deepEqual(e.redirects, []);
    }, options));
}

const query = '?keep=1&order_id=order-quantity&session_id=cs_test_order_1';
test('a paid return can finish when new sales are paused, then removes only checkout fields', async () => fixture(async e => {
    const confirm = e.requests.filter(r => r.method === 'POST');
    assert.deepEqual(confirm.map(r => r.url), ['/api/orders/order-quantity/pay']);
    assert.equal(JSON.parse(confirm[0].body).session_id, 'cs_test_order_1');
    assert.equal(e.search(), '?keep=1');
    assert.ok(document.body.textContent.includes(e.en.modal.paySuccess));
    assert.equal(e.requests.filter(r => r.url.startsWith('/api/orders?')).length, 2);
    assert.equal(e.button(e.en.orders.payNow), undefined);
    assert.equal(e.button(e.en.figurePrint.commissionOrder.title), undefined);
}, { query, payment: { payment_enabled: false } }));

test('cancelled Checkout returns to an unpaid order without capturing or showing an error', async () => fixture(async e => {
    assert.equal(e.search(), '');
    assert.equal(e.button(e.en.orders.payNow).disabled, false);
    assert.ok(document.body.textContent.includes(e.en.checkout.cancelled));
    assert.equal(document.body.textContent.includes(e.en.modal.paySuccess), false);
    assert.equal(e.requests.some(r => r.method === 'POST'), false);
    assert.equal(document.querySelector('[role=alert]'), null);
}, { query: '?checkout_cancelled=1&order_id=order-quantity' }));

for (const options of [{ createError: true }, { url: 'https://shop.test/example' }]) {
    test(`checkout creation fails without a redirect and permits retry ${JSON.stringify(options)}`, async () => fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.deepEqual(e.redirects, []);
        assert.ok(document.body.textContent.includes(e.en.checkout.startFailed));
        assert.equal(e.button(e.en.orders.payNow).disabled, false);
        assert.equal(e.requests.filter(r => r.method === 'POST').length, 1);
    }, options));
}

test('unconfirmed payment preserves the session, prevents duplicate checkout and retries the same payment', async () => {
    const options = { query, captureError: 'Stripe amount mismatch' };
    await fixture(async e => {
        assert.ok(document.body.textContent.includes(e.en.checkout.unconfirmed));
        assert.equal(document.body.textContent.includes(e.en.modal.paySuccess), false);
        assert.equal(e.search(), query);
        assert.equal(e.button(e.en.checkout.hold).disabled, true);
        options.captureError = null;
        await e.click(e.button(e.en.checkout.recheck));
        const captures = e.requests.filter(r => r.method === 'POST');
        assert.equal(captures.length, 2);
        assert.ok(captures.every(r => r.url.endsWith('/pay') && r.skipGlobalError && JSON.parse(r.body).session_id === 'cs_test_order_1'));
        assert.ok(document.body.textContent.includes(e.en.modal.paySuccess));
        assert.deepEqual(e.redirects, []);
    }, options);
});

for (const stripeStatus of ['PAID', 'CAPTURE_PENDING']) {
    test(`${stripeStatus} reuses the existing session without opening another checkout`, async () => fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.deepEqual(e.redirects, []);
        assert.equal(e.requests.filter(r => r.url.endsWith('/pay')).length, 1);
        assert.ok(document.body.textContent.includes(e.en.modal.paySuccess));
    }, { stripeStatus }));
}

for (const leave of ['account change', 'unmount', 'payment pause']) {
    test(`${leave} aborts order initialization and ignores its late response`, async () => {
        let resolve;
        const createDeferred = new Promise(done => { resolve = done; });
        await fixture(async e => {
            await e.click(e.button(e.en.orders.payNow));
            if (leave === 'unmount') await e.unmount();
            else if (leave === 'payment pause') {
                await React.act(async () => window.dispatchEvent(new window.CustomEvent('payment-status-updated', { detail: false })));
                assert.equal(e.button(e.en.common.paymentUnderMaintenanceBtn).disabled, true);
            } else await e.changeSession('account-b');
            assert.equal(e.requests.find(r => r.url.endsWith('/create-checkout-session')).signal.aborted, true);
            await React.act(async () => resolve({ ok: true, json: async () => ({ id: 'cs_late', checkout_url: 'https://checkout.stripe.com/c/pay/cs_late' }) }));
            assert.deepEqual(e.redirects, []);
            assert.equal(e.requests.some(r => r.url.endsWith('/pay')), false);
        }, { createDeferred });
    });
}

test('different source skins, models and historical prices never share a quantity', async () => fixture(async e => {
    const groups = e.groupOrderItems([...e.items, { ...e.items[0], id: 'old-price', price: 30 }, { ...e.items[0], id: 'other-skin', refer_log_id: 'skin-b' }, { ...e.items[0], id: 'other-model', model_type: 'Figure10cm' }, { ...e.items[0], id: 'unknown-a', refer_log_id: null }, { ...e.items[0], id: 'unknown-b', refer_log_id: null }]);
    assert.equal(groups.length, 6);
    assert.equal(groups[0].quantity, 3);
    assert.ok(groups.slice(1).every(group => group.quantity === 1));
}));

test('removing one kit updates quantity and subtotal without removing the whole group', async () => fixture(async e => {
    await e.click(e.button(e.en.orders.removeOne));
    assert.ok(document.body.textContent.includes(e.en.orders.confirmRemoveOne));
    await e.click(e.button(e.en.modal.confirm));
    assert.equal(e.requests.find(request => request.method === 'DELETE').url, '/api/orders/items/kit-2');
    assert.ok(document.body.textContent.includes('Quantity: 2 × $40.00 USD'));
    assert.ok(document.body.textContent.includes('Subtotal: $80.00 USD'));
}));

test('Cute orders open the print preview from the saved snapshot; older models retain their preview', async () => fixture(async e => {
    assert.deepEqual(e.previewLoads, []);
    await e.click(document.querySelectorAll('[aria-label="Preview model"]')[0]);
    assert.deepEqual(e.previewLoads, ['FigureOrderPreviewModal']);
    assert.ok(document.querySelector('[data-preview="figure"]').textContent.includes('/snapshot-0.png'));
    assert.equal(document.querySelector('[data-preview="legacy"]'), null);
    assert.equal(document.querySelector('[data-preview="figure"]').dataset.model, 'cute10');
    await e.click(e.button('Close preview'));
    await e.click(document.querySelectorAll('[aria-label="Preview model"]')[1]);
    assert.deepEqual(e.previewLoads, ['FigureOrderPreviewModal', 'Skin3DModal']);
    assert.ok(document.querySelector('[data-preview="legacy"]').textContent.includes('/legacy.png'));
    assert.equal(document.querySelector('[data-preview="figure"]'), null);
}));

test('a failed preview import leaves the order list mounted and can be retried in place', async () => {
    const caught = [];
    await fixture(async e => {
        const trigger = document.querySelectorAll('[aria-label="Preview model"]')[1];
        await e.click(trigger);
        assert.deepEqual(caught, ['Preview script unavailable']);
        assert.ok(trigger.isConnected);
        assert.ok(document.querySelector('dialog[open]').textContent.includes(e.en.mcmodal.previewUnavailable));
        await e.click(e.button(e.en.figurePrint.retry));
        assert.deepEqual(e.previewLoads, ['Skin3DModal', 'Skin3DModal']);
        assert.ok(trigger.isConnected);
        assert.equal(document.querySelector('dialog[open]'), null);
        assert.equal(document.querySelector('[data-preview="legacy"]').textContent, '/legacy.png');
    }, { failFirstPreview: true, onCaughtError: error => caught.push(error.message) });
});

test('order kit details display purchased dimensions and materials per kit', async () => fixture(async e => {
    const detail = document.querySelector('details');
    await e.click(detail.querySelector('summary'));
    assert.equal(detail.open, true);
    assert.ok(detail.textContent.includes(kitSpecifications.product_name));
    assert.ok(detail.textContent.includes(kitSpecifications.dimensions));
    assert.ok(detail.textContent.includes('skin-a'));
    assert.equal(detail.querySelectorAll('li').length, 4);
    assert.ok(detail.textContent.includes('Pre-cut translucent sticker sheet (light splash-resistant) ×2'));
    assert.ok(detail.textContent.includes('Includes 1 spare sheet.'));
    assert.ok(detail.textContent.includes('White 3D printed body parts ×6'));
    assert.ok(detail.textContent.includes('Long joint ×1'));
    assert.ok(detail.textContent.includes('Short joint ×4'));
    assert.equal(detail.textContent.includes('PTFE'), false);
    assert.equal(detail.textContent.includes(e.en.orders.currentKitSpecifications), false);
}));

test('orders do not combine different specification snapshots or current-only legacy records', async () => fixture(async e => {
    const revised = { ...kitSpecifications, dimensions: 'Approx. 8 × 5 × 3 cm' };
    const groups = e.groupOrderItems([...e.items,
        { ...e.items[0], id: 'changed', kit_specifications_snapshot: revised },
        { ...e.items[0], id: 'historical', kit_specifications_snapshot: null, kit_specifications_current: kitSpecifications },
    ]);
    assert.equal(groups.length, 3);
    assert.equal(groups[0].quantity, 3);
}));

test('historical kit details clearly distinguish current catalog data from purchase snapshots', async () => fixture(async e => {
    await e.renderDetails({ refer_log_id: 'old-skin', kit_specifications_current: kitSpecifications });
    assert.ok(document.body.textContent.includes(e.en.orders.currentKitSpecifications));
    assert.ok(document.body.textContent.includes(kitSpecifications.dimensions));
    await e.renderDetails({ refer_log_id: 'old-skin' });
    assert.ok(document.body.textContent.includes(e.en.orders.kitSpecificationsUnavailable));
    assert.equal(document.body.textContent.includes(kitSpecifications.dimensions), false);
}));

const savedSticker = require('./fixtures/order-sticker.json');
test('order details retain the saved skin and publisher identity, and different sticker snapshots stay separate', async () => fixture(async e => {
    await e.renderDetails({ ...e.items[0], sticker_snapshot: savedSticker });
    for (const value of [savedSticker.skin_id, savedSticker.skin_name, savedSticker.publisher_name, savedSticker.publisher_id]) {
        assert.ok(document.body.textContent.includes(value));
    }
    assert.equal(document.body.textContent.includes(e.en.orders.legacyStickerSnapshot), false);
    const groups = e.groupOrderItems([
        ...e.items.map(item => ({ ...item, sticker_snapshot: savedSticker })),
        { ...e.items[0], id: 'renamed-maker', sticker_snapshot: { ...savedSticker, publisher_name: 'Later name' } },
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].quantity, 3);
    assert.equal(groups[1].quantity, 1);
    await e.renderDetails({ ...e.items[0], sticker_snapshot: { ...savedSticker, origin: 'legacy_backfill' } });
    assert.ok(document.body.textContent.includes(e.en.orders.legacyStickerSnapshot));
}));

test('a global discount locks items after a Stripe Checkout session is issued', async () => fixture(async e => {
    const buttons = Array.from(document.querySelectorAll('button')).filter(button => button.title === e.en.orders.deleteItem || button.getAttribute('aria-label') === e.en.orders.deleteItem);
    assert.ok(document.body.textContent.includes('Global discount (50%): −$90.00 USD'));
    assert.ok(buttons.length > 0 && buttons.every(button => button.disabled));
}, { order: { global_discount_bps: 5000, global_discount_amount: 90, discount_amount: 90, total_price: 90, stripe_checkout_session_id: 'cs_global_1' } }));

for (const [name, item, model] of [
    ['CUTE-10cm purchase specifications', { kit_specifications_snapshot: kitSpecifications }, 'cute10'],
    ['CUTE-10cm sticker snapshot', { sticker_snapshot: { model_name: 'CUTE-10cm' } }, 'cute10'],
    ['historical CUTE-7cm sticker overrides current specifications', { sticker_snapshot: { model_name: 'CUTE-7cm' }, kit_specifications_snapshot: kitSpecifications }, 'cute7'],
    ['historical CUTE-7cm kit', { kit_specifications_snapshot: { ...kitSpecifications, product_name: 'CUTE-7cm' } }, 'cute7'],
    ['unknown old kit with only current catalog metadata', { kit_specifications_current: kitSpecifications }, 'cute7'],
    ['non-Cute 10cm model', { model_type: 'Figure10cm', kit_specifications_snapshot: kitSpecifications }, null],
]) test(`${name} uses a standard thumbnail and opens its saved model`, async () => fixture(async e => {
    const image = document.querySelector('img');
    assert.equal(image.dataset.cute, 'false');
    assert.equal(image.getAttribute('src'), '/saved-order-skin.png');
    await e.click(image.closest('button'));
    const preview = document.querySelector(`[data-preview="${model ? 'figure' : 'legacy'}"]`);
    assert.ok(preview.textContent.includes('/saved-order-skin.png'));
    if (model) assert.equal(preview.dataset.model, model);
}, { order: { items: [{ id: 'preview-kit', model_type: 'Cute DIY Kit', price: 30, skin_url: '/saved-order-skin.png', ...item }] } }));

const creditOrder = {
    id: 'credit:charge1', order_type: 'credits', credits: 50, status: 'paid', total_price: 5,
    stripe_checkout_session_id: 'cs_1', stripe_payment_intent_id: 'pi_1', items: [],
};
const checked = {
    order_id: creditOrder.id, status: 'partially_refunded', dispute: null, checked_at: '2026-12-18T10:00:00Z',
    total_cents: 500, refunded_cents: 150, pending_cents: 0, stripe_payment_intent_id: 'pi_1',
};
function receiptButton(label) {
    return [...document.querySelectorAll('button')].find(b => b.textContent.startsWith(label));
}

for (const [behavior, tax, total] of [['exclusive', 50, 550], ['inclusive', 45, 500]]) {
    test(`credit receipt shows ${behavior} tax once and preserves the verified Stripe invoice`, async () => fixture(async e => {
        await e.click(receiptButton(e.en.orders.receipt.download));
        assert.equal(e.receipts.length, 1);
        const receipt = e.receipts[0].data;
        assert.equal(receipt.total, total / 100);
        assert.equal(receipt.items[0].unitPrice, 5);
        assert.equal(receipt.items[0].subtotal, 5);
        assert.equal(receipt.tax, tax / 100);
        assert.equal(receipt.taxIncluded, behavior === 'inclusive');
        assert.equal(receipt.stripeInvoiceId, 'in_sale');
        assert.ok(document.body.textContent.includes('in_sale'));
        const link = document.querySelector('a[href="https://invoice.stripe.com/i/test"]');
        assert.equal(link.rel, 'noopener noreferrer');
        assert.ok(!JSON.stringify(receipt).includes('invoice.stripe.com'));
        assert.ok(document.body.textContent.includes(behavior === 'inclusive' ? e.en.checkout.includedTax : e.en.checkout.taxAmount));
    }, { order: { ...creditOrder, total_price: total / 100 },
        verified: { ...checked, tax_cents: tax, tax_behavior: behavior, total_cents: total,
            stripe_invoice_id: 'in_sale', stripe_invoice_url: 'https://invoice.stripe.com/i/test' } }));
}

test('credit receipt and order history show the same verified partial refund and original amount', async () => fixture(async e => {
    await e.click(receiptButton(e.en.checkout.verify));
    assert.ok(document.body.textContent.includes(e.en.orders.partiallyRefunded));
    assert.ok(document.body.textContent.includes('$1.50 USD'));
    await e.click(receiptButton(e.en.orders.receipt.download));
    assert.equal(e.receipts.length, 1);
    assert.equal(e.receipts[0].data.refunded, 1.5);
    assert.equal(e.receipts[0].data.total, 5);
    assert.equal(e.receipts[0].data.checkedAt, checked.checked_at);
    assert.equal(e.receipts[0].data.status, e.en.orders.partiallyRefunded);
    assert.ok(e.requests.filter(r => r.url.endsWith('/payment-status')).every(r =>
        r.url === '/api/orders/credit%3Acharge1/payment-status' && r.auth === 'required' && r.cache === 'no-store'));
    assert.equal(e.requests.some(r => r.method === 'POST'), false);
}, { order: creditOrder, verified: checked, payment: { payment_enabled: false } }));

for (const dispute of ['open', 'lost']) {
    test(`a ${dispute} dispute replaces the paid badge and labels the original receipt amount`, async () => fixture(async e => {
        await e.click(receiptButton(e.en.checkout.verify));
        const message = dispute === 'open' ? e.en.orders.statuses.disputed : e.en.checkout.disputeLost;
        assert.ok(document.body.textContent.includes(message));
        assert.equal([...document.querySelectorAll('span')].some(el => el.textContent === e.en.orders.statuses.paid), false);
        assert.equal(document.querySelector('a[href^="mailto:support@entropydrop.com?"]'), null);
        await e.click(receiptButton(e.en.orders.receipt.download));
        assert.equal(e.receipts[0].data.status, message);
        assert.equal(e.receipts[0].data.showOriginalAmount, true);
        assert.equal(e.receipts[0].data.refunded, 0);
    }, { order: creditOrder, verified: { ...checked, status: 'paid', refunded_cents: 0, dispute } }));
}

for (const [label, fields] of [
    ['full', { status: 'refunded', refunded_cents: 500 }],
    ['pending', { status: 'refund_pending', pending_cents: 350 }],
    ['disputed', { dispute: 'open' }],
    ['reversed', { dispute: 'lost' }],
]) {
    test(`${label} payment is accurately labeled on the Pro receipt and has no duplicate refund link`, async () => fixture(async e => {
        await e.click(receiptButton(e.en.orders.receipt.download));
        assert.equal(e.receipts.length, 1);
        const receipt = e.receipts[0].data;
        assert.equal(receipt.total, 5);
        assert.equal(receipt.refunded, (fields.refunded_cents ?? 150) / 100);
        assert.equal(receipt.pending, (fields.pending_cents ?? 0) / 100);
        if (fields.dispute) assert.equal(receipt.status, fields.dispute === 'open' ? e.en.orders.statuses.disputed : e.en.checkout.disputeLost);
        assert.equal(document.querySelector('a[href^="mailto:support@entropydrop.com?"]'), null);
    }, { order: { ...creditOrder, id: 'membership', order_type: 'subscription', items: [{ id: 'pro', price: 5, model_type: 'pro-plus' }] },
        verified: { ...checked, ...fields, order_id: 'membership' } }));
}

for (const [label, fields] of [
    ['wrong order', { order_id: 'another' }], ['different total', { total_cents: 1000 }],
    ['wrong payment', { stripe_payment_intent_id: 'pi_other' }], ['inconsistent refund', { refunded_cents: 501 }],
    ['incomplete status', { status: 'paid' }],
    ['negative tax', { tax_cents: -1, tax_behavior: 'exclusive' }],
    ['unexplained tax', { tax_cents: 50, tax_behavior: 'disabled' }],
    ['partial tax data', { tax_cents: 50 }],
    ['untrusted invoice', { stripe_invoice_id: 'https://invalid.test' }],
    ['overlong invoice', { stripe_invoice_id: 'v'.repeat(256) }],
    ['untrusted invoice link', { stripe_invoice_id: 'in_sale', stripe_invoice_url: 'https://invoice.stripe.com.invalid/i/test' }],
]) {
    test(`${label} cannot replace an existing order or produce a receipt`, async () => fixture(async e => {
        await e.click(receiptButton(e.en.orders.receipt.download));
        assert.equal(e.receipts.length, 0);
        assert.ok(document.body.textContent.includes(e.en.checkout.verifyFailed));
        assert.equal(document.body.textContent.includes(e.en.orders.partiallyRefunded), false);
    }, { order: creditOrder, verified: { ...checked, ...fields } }));
}

test('review | a double click on remove confirmation sends one deletion', async () => fixture(async e => {
    await e.click(e.button(e.en.orders.removeOne));
    const confirm = e.button(e.en.modal.confirm);
    await React.act(async () => { confirm.click(); confirm.click(); });
    assert.equal(e.requests.filter(r => r.method === 'DELETE').length, 1);
}));

test('cancel conflict refreshes server state without retrying the mutation', async () => fixture(async e => {
    const reads = () => e.requests.filter(r => r.url.startsWith('/api/orders?')).length;
    const before = reads();
    await e.click(e.button(e.en.orders.cancelOrder));
    await e.click(e.button(e.en.modal.confirm));
    assert.equal(e.requests.filter(r => r.url.endsWith('/cancel')).length, 1);
    assert.equal(reads(), before + 1);
    assert.ok(document.body.textContent.includes(e.en.checkout.unconfirmed));
    assert.equal(e.button(e.en.orders.cancelOrder), undefined);
}, { cancelConflict: true }));

test('useOrderPayment distinguishes 409 payment_pending from insufficient_stock and non-JSON 409', async () => {
    await fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.ok(document.body.textContent.includes(e.en.checkout.pending));
    }, { createResponse: { ok: false, status: 409, json: async () => ({ detail: { code: 'payment_pending', message: 'Pending confirmation' } }) } });

    await fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.ok(document.body.textContent.includes('Cute DIY Kit is currently out of stock'));
        assert.equal(document.body.textContent.includes(e.en.checkout.pending), false);
    }, { createResponse: { ok: false, status: 409, json: async () => ({ detail: { code: 'insufficient_stock', message: 'Cute DIY Kit is currently out of stock' } }) } });

    await fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.ok(document.body.textContent.includes('Shipping address required'));
        assert.equal(document.body.textContent.includes(e.en.checkout.pending), false);
    }, { createResponse: { ok: false, status: 409, json: async () => ({ detail: { code: 'invalid_shipping_address', message: 'Shipping address required' } }) } });

    await fixture(async e => {
        await e.click(e.button(e.en.orders.payNow));
        assert.ok(document.body.textContent.includes(e.en.checkout.startFailed));
        assert.equal(document.body.textContent.includes(e.en.checkout.pending), false);
    }, { createResponse: { ok: false, status: 409, json: async () => { throw new SyntaxError('Unexpected token <'); } } });
});

test('OrdersPage gates figure-paused copy on available status and handles structured delete errors safely', async () => {
    // When status endpoint fails ('unavailable'), do not show "Physical orders are paused"
    await fixture(async e => {
        assert.equal(document.body.textContent.includes(e.en.checkout.figuresPaused), false);
    }, { statusFail: true });

    // When payment is available but figure orders are paused, show figuresPaused copy
    await fixture(async e => {
        assert.equal(document.body.textContent.includes(e.en.checkout.figuresPaused), true);
    }, { payment: { payment_enabled: true, figure_orders_enabled: false } });

    // Delete order encodes orderId, passes skipGlobalError:true, and renders 422 array detail without crashing
    await fixture(async e => {
        await e.click(e.button(e.en.orders.deleteOrder));
        await e.click(e.button(e.en.modal.confirm));
        const delReq = e.requests.find(r => r.method === 'DELETE');
        assert.equal(delReq.url, '/api/orders/order%2Fspecial%3F1');
        assert.equal(delReq.skipGlobalError, true);
        assert.equal(delReq.auth, 'required');
        assert.ok(document.body.textContent.includes('order_id: Cannot delete'));
    }, {
        order: { id: 'order/special?1', status: 'cancelled' },
        deleteResponse: { ok: false, status: 422, json: async () => ({ detail: [{ loc: ['path', 'order_id'], msg: 'Cannot delete' }] }) },
    });
});

test('full-length opaque Stripe IDs survive order verification and receipt generation', async () => {
    const invoice = 'receipt-'.padEnd(255, 'X');
    const intent = 'payment-'.padEnd(255, 'Y');
    const session = 'checkout-'.padEnd(255, 'Z');
    await fixture(async e => {
        await e.click(receiptButton(e.en.orders.receipt.download));
        const receipt = e.receipts[0].data;
        assert.equal(receipt.stripeInvoiceId, invoice);
        assert.equal(receipt.stripePaymentIntentId, intent);
        assert.equal(receipt.stripeSessionId, session);
    }, {
        order: { ...creditOrder, stripe_payment_intent_id: intent, stripe_checkout_session_id: session },
        verified: { ...checked, stripe_payment_intent_id: intent, stripe_invoice_id: invoice },
    });
});

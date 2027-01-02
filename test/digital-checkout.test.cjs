const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter, useLocation, useNavigate } = require('react-router-dom');
const checkoutWindow = require('./fixtures/checkout-window.cjs');

const compiled = build({
    stdin: {
        contents: `export * from './src/hooks/useCheckout';
                   export * from './src/hooks/usePaymentStatus';
                   export * from './src/components/CheckoutNotice';
                   export { CreditsPage } from './src/pages/CreditsPage';
                   export { DISCORD_INVITE_URL } from './src/constants/community';
                   export { default as en } from './src/constants/locales/en';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-router-dom', '@iconify/react'],
    plugins: [{ name: 'fake-payment-transport', setup(builder) {
        builder.onResolve({ filter: /\/api$/ }, () => ({ path: 'fixture-api', external: true }));
        builder.onResolve({ filter: /\/(useCurrentUser|useAuthSession|GenerationSignIn)$/ }, args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}
const ok = data => Response.json(data);
const pro = { status: 'success', session_id: 'cs_1', credits_awarded: 0,
    pro_expires_at: '2027-04-01T12:00:00Z', pro_credit_next_grant_at: '2027-01-12T12:00:00Z',
    pro_credit_grants_remaining: 3 };

async function fixture(options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://shop.test/' });
    // A browser may return a promise here. React effects must not return it as cleanup.
    dom.window.HTMLElement.prototype.scrollIntoView = async () => {};
    const before = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    const root = require('react-dom/client').createRoot(document.querySelector('#root'));
    const redirects = [], calls = [], successes = [];
    let auth = options.guest ? null : 'buyer', latest, updates = 0;
    if (options.token) dom.window.localStorage.setItem('token', options.token);
    for (const [key, value] of Object.entries(options.saved ?? {})) dom.window.sessionStorage.setItem(key, value);
    window.addEventListener('user-updated', () => { updates++; });
    const api = {
        apiResponseJson: r => r.json(),
        async apiFetch(path, init) {
            calls.push({ path, ...init });
            if (path === '/api/orders/payment/status') {
                return options.status ? options.status() : ok({ payment_enabled: true });
            }
            return options.reply(path, init);
        },
    };
    const module = { exports: {} };
    vm.runInNewContext(await compiled, {
        module, exports: module.exports, console, AbortController, URL, URLSearchParams, Event: window.Event,
        setTimeout, clearTimeout, window: checkoutWindow(window, redirects), localStorage: window.localStorage, atob,
        require(name) {
            if (name === 'fixture-api') return api;
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.endsWith('/useAuthSession')) return { useAuthSession: () => auth };
            if (name.endsWith('/useCurrentUser')) return { useCurrentUser: () => {
                const [user, setUser] = React.useState({ credits: 10, is_pro: false, ...options.profile });
                return { user: auth ? user : null, setUser };
            } };
            if (name.endsWith('/GenerationSignIn')) return { GenerationSignIn: () => React.createElement('button', { id: 'sign-in' }) };
            return require(name);
        },
    });
    const { useCheckoutReturn, useCheckoutStart, usePaymentStatus, PaymentNotice, CheckoutNotice, en } = module.exports;
    const product = options.product ?? 'credits';
    function CreditsScreen() {
        latest = { location: useLocation(), navigate: useNavigate() };
        return React.createElement(module.exports.CreditsPage, { current: en });
    }
    function Screen() {
        const payment = usePaymentStatus();
        const checkout = useCheckoutReturn(product, auth, data => successes.push(data), options.onReview);
        const start = useCheckoutStart(product, auth, payment.isPaymentEnabled && !checkout.blocked,
            options.onQuoteChanged ? { onQuoteChanged: options.onQuoteChanged } : undefined);
        latest = { payment, checkout, start, location: useLocation(), navigate: useNavigate() };
        return React.createElement(React.Fragment, null,
            React.createElement(PaymentNotice, { payment, message: en.checkout.paused, current: en }),
            React.createElement(CheckoutNotice, { current: en, checkout, error: start.error, product }));
    }
    const render = () => root.render(React.createElement(React.StrictMode, null,
        React.createElement(MemoryRouter, { initialEntries: ['/' + product + (options.query ?? '?session_id=cs_1')] },
            React.createElement(options.creditsPage ? CreditsScreen : Screen))));
    const posts = () => calls.filter(r => r.method === 'POST');
    try {
        await React.act(async () => render());
        await check({
            en, discordInvite: module.exports.DISCORD_INVITE_URL, redirects, posts, calls, successes, current: () => latest, updates: () => updates,
            text: () => document.body.textContent,
            session: next => React.act(async () => { auth = next; render(); }),
        });
        for (const r of posts()) {
            assert.equal(r.auth, 'required');
            assert.equal(r.skipGlobalError, true, 'one local error only');
        }
    } finally {
        await React.act(async () => root.unmount());
        dom.window.close();
        global.window = before.window; global.document = before.document;
        global.IS_REACT_ACT_ENVIRONMENT = before.act;
    }
}

const currentSection = () => document.querySelector('nav a[aria-current="page"]').textContent;
const openSection = tab => React.act(async () => document.querySelector(`nav a[href*="tab=${tab}"]`).click());
const payButton = () => document.querySelector('form button[type="submit"]');

const buyerToken = 'test.' + Buffer.from(JSON.stringify({ sub: 'buyer' })).toString('base64url') + '.private';
const attemptKey = call => call.headers['Idempotency-Key'];

for (const product of ['credits', 'pro']) {
    const values = product === 'credits' ? { amount: 5 } : { tier: 'pro_plus', duration_days: 31 };
    test(`${product} can start Checkout after digital sales reopen while physical orders stay closed`, async () => {
        let enabled = false;
        const url = 'https://checkout.stripe.com/c/pay/cs_digital';
        await fixture({
            product, query: '',
            status: () => ok({ payment_enabled: enabled, figure_orders_enabled: false }),
            reply: () => ok({ session_id: 'cs_digital', checkout_url: url }),
        }, async e => {
            await React.act(async () => e.current().start.begin(values));
            assert.equal(e.posts().length, 0);

            enabled = true;
            await React.act(async () => window.dispatchEvent(new window.CustomEvent('payment-status-updated', { detail: true })));
            assert.equal(e.current().payment.isPaymentEnabled, true);
            assert.equal(e.current().payment.isFigurePaymentEnabled, false);
            await React.act(async () => e.current().start.begin(values));
            assert.deepEqual(e.posts().map(r => r.path), [
                product === 'credits' ? '/api/credits/purchase' : '/api/orders/subscription/create',
            ]);
            assert.deepEqual(e.redirects, [url]);
        });
    });

    test(`${product} keeps one attempt through a lost response, reload and paid replay`, async () => {
        let saved, original;
        await fixture({ product, token: buyerToken, query: '', reply: () => { throw new Error('connection lost'); } }, async e => {
            await React.act(async () => e.current().start.begin(values));
            original = attemptKey(e.posts()[0]);
            assert.match(original, /^[a-f0-9-]{36}$/);
            assert.equal(e.current().start.error, 'failed');
            saved = { ...window.sessionStorage };
            assert.ok(JSON.stringify(saved).includes(original));
            assert.ok(!JSON.stringify(saved).includes(buyerToken));
        });
        await fixture({ product, token: buyerToken, query: '', saved, reply: () =>
            ok({ checkout_status: 'fulfilled', session_id: 'cs_1' }) }, async e => {
            await React.act(async () => e.current().start.begin(values));
            assert.equal(attemptKey(e.posts()[0]), original);
            assert.deepEqual(e.redirects, [`https://shop.test/${product}?session_id=cs_1`]);
            saved = { ...window.sessionStorage };
        });
        await fixture({ product, token: buyerToken, saved, reply: () =>
            ok(product === 'credits' ? { credits_awarded: 50, new_balance: 55, duplicate: true } : pro) }, async e => {
            assert.equal(e.current().checkout.state.phase, 'success');
            assert.equal(window.sessionStorage.length, 0);
            await React.act(async () => e.current().start.begin(values));
            assert.notEqual(attemptKey(e.posts()[1]), original);
        });
    });

    test(`${product} retains in-progress attempts and replaces closed ones on the next click`, async () => {
        const replies = ['checkout_pending', 'checkout_closed', 'checkout_pending'];
        await fixture({ product, token: buyerToken, query: '', reply: () =>
            Response.json({ detail: { code: replies.shift() } }, { status: 409 }) }, async e => {
            await React.act(async () => e.current().start.begin(values));
            assert.ok(e.text().includes(e.en.checkout.pending));
            await React.act(async () => e.current().start.begin(values));
            assert.equal(e.posts().length, 2);
            assert.equal(attemptKey(e.posts()[0]), attemptKey(e.posts()[1]));
            await React.act(async () => e.current().start.begin(values));
            assert.notEqual(attemptKey(e.posts()[2]), attemptKey(e.posts()[0]));
            assert.deepEqual(e.redirects, []);
        });
    });
}

test('changing quote or account cannot consume a prior attempt and opaque tokens stay out of storage', async () => {
    await fixture({ query: '', reply: () => new Response('', { status: 503 }) }, async e => {
        for (const amount of [5, 10, 5]) await React.act(async () => e.current().start.begin({ amount }));
        await e.session('other-opaque-token');
        await React.act(async () => e.current().start.begin({ amount: 5 }));
        const [five, ten, retried, other] = e.posts().map(attemptKey);
        assert.equal(five, retried);
        assert.equal(new Set([five, ten, other]).size, 3);
        assert.equal(window.sessionStorage.length, 0);
    });
});

test('storage quota failure still reuses the same in-memory attempt', async () => {
    await fixture({ token: buyerToken, query: '', reply: () => new Response('', { status: 503 }) }, async e => {
        window.Storage.prototype.setItem = () => { throw new Error('quota exceeded'); };
        for (let i = 0; i < 2; i++) await React.act(async () => e.current().start.begin({ amount: 5 }));
        assert.equal(attemptKey(e.posts()[0]), attemptKey(e.posts()[1]));
    });
});

test('leaving Stripe keeps the open checkout available on the next explicit click', async () => {
    const reply = () => ok({ session_id: 'cs_open', checkout_url: 'https://checkout.stripe.com/c/pay/cs_open' });
    let saved, key;
    await fixture({ token: buyerToken, query: '', reply }, async e => {
        await React.act(async () => e.current().start.begin({ amount: 5 }));
        saved = { ...window.sessionStorage };
        key = attemptKey(e.posts()[0]);
        assert.ok(!JSON.stringify(saved).includes('checkout.stripe.com'));
    });
    await fixture({ token: buyerToken, query: '?checkout_cancelled=1', saved, reply }, async e => {
        assert.equal(e.posts().length, 0);
        await React.act(async () => e.current().start.begin({ amount: 5 }));
        assert.equal(attemptKey(e.posts()[0]), key);
    });
});

for (const [behavior, label] of [['inclusive', 'priceIncludesTax'], ['exclusive', 'taxAtCheckout']]) {
    test(`Credit Packs disclose ${behavior} tax only for an enabled checkout`, async () => {
        await fixture({ creditsPage: true, query: '?tab=topup', status: () =>
            ok({ payment_enabled: true, digital_tax_behavior: behavior }) }, async e => {
            assert.ok(e.text().includes(e.en.checkout[label]));
            assert.equal(e.posts().length, 0);
        });
    });
}

test('the top-up form omits generation and purchase notices and policy links', async () => {
    await fixture({ creditsPage: true, query: '?tab=topup' }, async e => {
        const form = document.querySelector('form[aria-labelledby="buy-credits-heading"]');
        const { privateGenerationNotice, commercialRightsNotice, purchasePolicyNotice } = e.en.credits;
        for (const notice of [privateGenerationNotice, e.en.checkout.packDelivery, purchasePolicyNotice, commercialRightsNotice]) {
            assert.ok(!form.textContent.includes(notice));
        }
        assert.equal(form.querySelector('a[href="/skin/tos"], a[href="/skin/refund-policy"]'), null);
        assert.equal(e.posts().length, 0);
    });
});

test('the top-up form shows the same Pro savings with a membership-specific action', async () => {
    for (const [isPro, action] of [[false, 'ctaFree'], [true, 'ctaActive']]) {
        await fixture({ creditsPage: true, query: '?tab=topup', profile: { is_pro: isPro } }, async e => {
            const link = document.querySelector('form a[href="/pro"]');
            assert.equal(link.previousElementSibling.textContent, 'Save up to 44.8% on Credits with Pro.');
            assert.equal(link.textContent, e.en.credits.proUpsell[action]);
        });
    }
});

test('changing Credit Packs updates the price without fetching a generation estimate', async () => {
    await fixture({ creditsPage: true, query: '?tab=topup' }, async e => {
        assert.match(payButton().textContent, /\$5\.00 USD/);
        await React.act(async () => document.querySelector('#credit-pack-50').click());
        assert.match(payButton().textContent, /\$50\.00 USD/);
        assert.ok(!e.calls.some(call => call.path === '/api/credits/usage-example'));
        assert.equal(e.posts().length, 0);
    });
});

test('How to Earn offers the Android beta via Discord and email to guests, Free and Pro users', async () => {
    for (const options of [{ guest: true }, {}, { profile: { is_pro: true, pro_level: 'pro-plus' } }]) {
        await fixture({ creditsPage: true, query: '?tab=earn', ...options }, async e => {
            const c = e.en.credits;
            assert.equal(currentSection(), c.tabEarn);
            assert.equal(e.text().split(c.tabEarn).length - 1, 1);
            const link = [...document.links].find(a => a.textContent === c.earnAndroidBetaBtn);
            assert.equal(link.href, e.discordInvite);
            assert.equal(link.target, '_blank');
            assert.ok(link.relList.contains('noopener') && link.relList.contains('noreferrer'));
            const card = link.closest('article');
            const email = card.querySelector('a[href^="mailto:"]');
            assert.equal(email.textContent, c.earnAndroidBetaEmailBtn);
            assert.equal(email.getAttribute('href'), 'mailto:support@entropydrop.com?subject=' + encodeURIComponent(c.earnAndroidBetaEmailSubject));
            assert.equal(card.querySelector('h2').textContent, c.earnAndroidBetaTitle);
            assert.ok(card.textContent.includes('+100 Credits'));
            assert.equal(card.querySelector('p').textContent, c.earnAndroidBetaDesc);
            await openSection('topup');
            assert.ok(!e.text().includes(c.earnAndroidBetaTitle));
            assert.equal(e.posts().length, 0);
        });
    }
});

test('Free accounts keep the rolling sign-in reward after Pro expires', async () => {
    await fixture({
        creditsPage: true, query: '?tab=earn',
        profile: { is_pro: false, pro_level: 'pro-plus', next_monthly_login_days: 15 },
    }, async e => {
        const c = e.en.credits;
        assert.ok(e.text().includes(c.nextMonthlyRewardLabel));
        assert.ok(e.text().includes(c.nextMonthlyRewardDays.replace('{days}', '15')));
        assert.ok(e.text().includes(c.earnMonthlyDesc));
        assert.ok(!e.text().includes(e.en.pro.perks.pro_plus.totalCreditsLabel));
    });
});

for (const level of ['pro-plus', 'pro-max']) {
    test(level + ' shows only plan grants, including when the last grant has been issued', async () => {
        for (const remaining of [0, 2]) {
            await fixture({
                creditsPage: true, query: '?tab=earn',
                profile: {
                    is_pro: true, pro_level: level, next_monthly_login_at: null, next_monthly_login_days: 0,
                    pro_credit_grants_remaining: remaining,
                    pro_credit_next_grant_at: remaining ? '2027-01-31T12:00:00Z' : null,
                },
            }, async e => {
                const c = e.en.credits;
                const plan = e.en.pro.perks[level.replace('-', '_')];
                assert.ok(e.text().includes(plan.totalCreditsValue));
                assert.ok(e.text().includes(plan.totalCreditsLabel));
                assert.equal(e.text().includes('Next Pro credits on'), remaining > 0);
                for (const label of [c.nextMonthlyRewardLabel, c.nextMonthlyRewardReady, c.earnMonthlyTitle, c.earnMonthlyDesc]) {
                    assert.ok(!e.text().includes(label), label);
                }
            });
        }
    });
}

test('credits opens the ledger first and restores independent sections on Back and Forward', async () => {
    await fixture({
        creditsPage: true, query: '?source=gift',
        reply: () => ok({ total: 0, items: [] }),
    }, async e => {
        const c = e.en.credits;
        assert.equal(currentSection(), c.tabHistory);
        assert.ok(e.text().includes(c.empty));
        assert.equal(payButton(), null);
        assert.ok(!e.calls.some(call => call.path === '/api/credits/usage-example'));
        await openSection('topup');
        assert.equal(e.current().location.search, '?source=gift&tab=topup');
        assert.equal(currentSection(), c.tabTopUp);
        assert.equal(payButton().disabled, false);
        assert.equal(document.querySelector(`section[aria-label="${c.logsTitle}"]`), null);
        const pack = document.querySelector('input[type=radio]:not(:checked)');
        await React.act(async () => pack.click());
        await openSection('earn');
        assert.equal(currentSection(), c.tabEarn);
        assert.ok(e.text().includes(c.earnMonthlyTitle));
        assert.equal(payButton(), null);
        await React.act(async () => e.current().navigate(-1));
        assert.equal(currentSection(), c.tabTopUp);
        assert.equal(document.querySelector('input:checked').value, pack.value);
        await React.act(async () => e.current().navigate(1));
        assert.equal(currentSection(), c.tabEarn);
        await openSection('history');
        assert.equal(e.current().location.search, '?source=gift&tab=history');
        assert.equal(currentSection(), c.tabHistory);
        assert.equal(e.posts().length, 0);
    });
});

test('a guest can preview a linked pack and sign in without loading private history', async () => {
    await fixture({
        creditsPage: true, query: '?tab=topup', guest: true,
    }, async e => {
        assert.equal(currentSection(), e.en.credits.tabTopUp);
        assert.ok(document.querySelector('#sign-in'));
        assert.equal(payButton().disabled, true);
        assert.ok(!e.text().includes(e.en.credits.privateGenerationNotice));
        await openSection('history');
        assert.ok(document.querySelector('#sign-in'));
        assert.ok(!e.calls.some(call => call.path.startsWith('/api/users/me/credits/history')));
        await openSection('earn');
        assert.ok(e.text().includes(e.en.credits.earnMonthlyTitle));
        assert.equal(e.posts().length, 0);
    });
});

test('switching sections mid-confirmation keeps checkout locked and never replays the return', async () => {
    const receipt = deferred();
    await fixture({
        creditsPage: true, query: '?session_id=cs_1&source=gift',
        reply: path => path === '/api/credits/capture' ? receipt.promise : ok({ total: 0, items: [] }),
    }, async e => {
        await openSection('earn');
        const footerLink = document.querySelector('footer a[href*="tab=topup"]');
        assert.equal(new URL(footerLink.href).searchParams.get('session_id'), 'cs_1');
        await React.act(async () => footerLink.click());
        assert.equal(currentSection(), e.en.credits.tabTopUp);
        assert.equal(payButton().disabled, true);
        assert.equal(e.posts().length, 1);
        await React.act(async () => receipt.resolve(ok({ credits_awarded: 50, new_balance: 60 })));
        assert.equal(e.current().location.search, '?source=gift&tab=topup');
        assert.ok(e.text().includes(e.en.credits.purchaseSuccessMsg.replace('{credits}', '50')));
        assert.equal(payButton().disabled, false);
        await React.act(async () => e.current().navigate(-1));
        assert.equal(e.posts().length, 1);
        assert.equal(e.updates(), 1);
    });
});

test('leaving the pack form cancels a pending handoff to Stripe', async () => {
    const checkout = deferred();
    await fixture({
        creditsPage: true, query: '?tab=topup',
        reply: () => checkout.promise,
    }, async e => {
        await React.act(async () => payButton().click());
        assert.equal(payButton().disabled, true);
        assert.equal(e.posts().length, 1);
        await openSection('earn');
        assert.equal(e.posts()[0].signal.aborted, true);
        await React.act(async () => checkout.resolve(ok({ session_id: 'cs_1', checkout_url: 'https://checkout.stripe.com/pay' })));
        assert.deepEqual(e.redirects, []);
    });
});

test('verified order reversals refresh orders and clear only checkout params without reporting success', async () => {
    for (const status of ['partially_refunded', 'refunded', 'refund_pending', 'disputed']) {
        let reviews = 0;
        await fixture({
            product: 'order', query: '?order_id=o&session_id=cs_1&payment_redirect=1&sort=recent',
            onReview: () => reviews++, reply: () => ok({ id: 'o', status }),
        }, async e => {
            const { checkout, location } = e.current();
            assert.equal(checkout.state.phase, 'review');
            assert.equal(checkout.state.status, status);
            assert.equal(checkout.blocked, false);
            assert.equal(location.search, '?sort=recent');
            assert.equal(reviews, 1);
            assert.equal(e.updates(), 0);
            assert.equal(e.successes.length, 0);
            assert.equal(e.posts().length, 1);
            assert.ok(e.text().includes(status === 'partially_refunded' ? e.en.orders.partiallyRefunded
                : status === 'disputed' ? e.en.orders.statuses.disputed : e.en.figureManagement.statuses[status]));
            assert.ok(!e.text().includes(e.en.modal.paySuccess));
        });
    }
    for (const order of [{ id: 'other', status: 'refunded' }, { id: 'o', status: 'unknown' }]) {
        await fixture({ product: 'order', query: '?order_id=o&session_id=cs_1', reply: () => ok(order) }, async e => {
            assert.equal(e.current().checkout.state.phase, 'pending');
            assert.equal(e.current().checkout.blocked, true);
            assert.ok(e.current().location.search.includes('session_id=cs_1'));
        });
    }
});

for (const product of ['credits', 'pro']) {
    test(`${product} waits for the original account and confirms once after a delayed login`, async () => {
        await fixture({ product, guest: true, reply: () => ok(product === 'pro' ? pro : { credits_awarded: 50, new_balance: 72 }) }, async e => {
            assert.equal(e.posts().length, 0);
            assert.equal(e.current().checkout.state.phase, 'login');
            assert.equal(e.current().checkout.blocked, true);
            await e.session('buyer');
            assert.equal(e.current().location.search, '');
            assert.equal(e.current().checkout.state.phase, 'success');
            assert.equal(e.successes.length, 1);
            assert.equal(e.updates(), 1);
            assert.equal(e.posts().length, 1);
            assert.equal(e.posts()[0].path, product === 'pro' ? '/api/orders/subscription/activate' : '/api/credits/capture');
            assert.deepEqual(JSON.parse(e.posts()[0].body), { session_id: 'cs_1' });
            if (product === 'pro') {
                assert.ok(e.text().includes('4/1/2027') && e.text().includes('1/12/2027'));
                assert.ok(!e.text().includes('added to your account'), 'extending a membership is not an immediate grant');
            }
        });
    });
    test(`${product} cancellation keeps unrelated parameters and never initiates a payment`, async () => {
        await fixture({ product, query: '?checkout_cancelled=1&tab=earn' }, async e => {
            assert.equal(e.current().checkout.state.phase, 'cancelled');
            assert.equal(e.current().location.search, '?tab=earn');
            assert.equal(e.posts().length, 0);
        });
    });
    test(`${product} keeps the original return after a network error and rechecks without a new charge`, async () => {
        const opts = { product, reply: () => { throw new Error('offline'); } };
        await fixture(opts, async e => {
            assert.equal(e.current().checkout.state.phase, 'pending');
            assert.equal(e.current().location.search, '?session_id=cs_1');
            assert.equal(document.querySelectorAll('[role=alert]').length, 1);
            assert.ok(document.querySelector('a[href="/skin/orders"]'));
            assert.ok(document.querySelector('a[href^="mailto:"]'));
            await React.act(async () => e.current().start.begin({ amount: 5 }));
            assert.equal(e.posts().length, 1);
            opts.reply = () => ok(product === 'pro' ? { ...pro, duplicate: true } : { duplicate: true, credits_awarded: 50, new_balance: 82 });
            await React.act(async () => e.current().checkout.recheck());
            assert.equal(e.posts().length, 2);
            assert.ok(e.posts().every(p => JSON.parse(p.body).session_id === 'cs_1'));
            assert.equal(e.current().checkout.state.phase, 'success');
            assert.ok(!e.text().includes('have been added'));
            assert.equal(document.querySelectorAll('[role=alert]').length, 0);
            assert.equal(e.current().location.search, '');
        });
    });
    test(`${product} begins at most one Checkout and supplies its own same-tab return URL`, async () => {
        const pending = deferred();
        const url = 'https://checkout.stripe.com/c/pay/cs_new';
        await fixture({ product, query: '', reply: () => pending.promise }, async e => {
            const values = product === 'pro' ? { tier: 'pro_plus', duration_days: 93, action: 'purchase' } : { amount: 20 };
            await React.act(async () => {
                void e.current().start.begin(values);
                void e.current().start.begin(values);
            });
            assert.equal(e.posts().length, 1);
            assert.equal(e.current().start.busy, true);
            assert.deepEqual(JSON.parse(e.posts()[0].body), { ...values, return_url: 'https://shop.test/' + product });
            await React.act(async () => pending.resolve(ok({ session_id: 'cs_new', checkout_url: url })));
            assert.deepEqual(e.redirects, [url]);
        });
    });
}

test('Pro retry after 409 produces one success and no global or inline failure', async () => {
    let count = 0;
    await fixture({ product: 'pro', reply: () => ++count === 1
        ? Response.json({ detail: 'processing' }, { status: 409 })
        : ok({ ...pro, credits_awarded: 100 }) }, async e => {
        assert.equal(e.current().checkout.state.phase, 'confirming');
        await React.act(async () => new Promise(resolve => setTimeout(resolve, 600)));
        assert.equal(e.current().checkout.state.phase, 'success');
        assert.ok(e.text().includes('100 Credits'));
        assert.equal(document.querySelectorAll('[role=alert]').length, 0);
        assert.equal(e.posts().length, 2);
        assert.equal(e.updates(), 1);
    });
});

test('tab changes preserve an in-flight credit confirmation and balance update', async () => {
    const pending = deferred();
    await fixture({ reply: () => pending.promise }, async e => {
        for (const tab of ['earn', 'history']) {
            await React.act(async () => e.current().navigate('/credits?session_id=cs_1&tab=' + tab));
        }
        assert.equal(e.posts().length, 1);
        assert.equal(e.posts()[0].signal.aborted, false);
        await React.act(async () => pending.resolve(ok({ credits_awarded: 50, new_balance: 182 })));
        assert.equal(e.successes[0].new_balance, 182);
        assert.equal(e.current().location.search, '?tab=history');
    });
});

test('a stale account response cannot display the previous buyer’s data', async () => {
    const pending = deferred();
    await fixture({ reply: () => pending.promise }, async e => {
        await e.session(null);
        assert.equal(e.posts()[0].signal.aborted, true);
        await React.act(async () => pending.resolve(ok({ credits_awarded: 50, new_balance: 226 })));
        assert.equal(e.successes.length, 0);
        assert.equal(e.current().checkout.state.phase, 'login');
    });
});

test('an incomplete receipt or wrong session cannot show a successful Pro confirmation', async () => {
    await fixture({ product: 'pro', reply: () => ok({ ...pro, session_id: 'cs_other' }) }, async e => {
        assert.equal(e.successes.length, 0);
        assert.equal(e.current().checkout.state.phase, 'pending');
        assert.equal(e.current().checkout.blocked, true);
    });
});

test('checking, malformed, unavailable, paused and separate physical payment states fail closed', async () => {
    const deferredStatus = deferred();
    const opt = { query: '', status: () => deferredStatus.promise };
    await fixture(opt, async e => {
        assert.equal(e.current().payment.status, 'checking');
        await React.act(async () => e.current().start.begin({ amount: 5 }));
        await React.act(async () => deferredStatus.resolve(Response.json({}, { status: 503 })));
        assert.equal(e.current().payment.status, 'unavailable');
        for (const [body, state] of [[{ payment_enabled: '1' }, 'unavailable'],
            [{ payment_enabled: false, figure_orders_enabled: true }, 'maintenance'], [{ payment_enabled: true }, 'available']]) {
            opt.status = () => ok(body);
            await React.act(async () => e.current().payment.retry());
            assert.equal(e.current().payment.status, state);
            assert.equal(e.current().payment.isFigurePaymentEnabled, false);
            if (state !== 'available') await React.act(async () => e.current().start.begin({ amount: 5 }));
        }
        assert.equal(e.posts().length, 0);
        assert.ok(e.calls.every(r => r.auth === 'none' && r.cache === 'no-store' && r.skipGlobalError === true));
    });
});

test('a failed session creation is not automatically retried and has a single local error', async () => {
    await fixture({ query: '', reply: () => Response.json({ detail: 'offline' }, { status: 503 }) }, async e => {
        await React.act(async () => e.current().start.begin({ amount: 5 }));
        assert.equal(e.posts().length, 1);
        assert.equal(e.current().start.busy, false);
        assert.equal(document.querySelectorAll('[role=alert]').length, 1);
        assert.ok(e.text().includes(e.en.checkout.startFailed));
        assert.equal(e.redirects.length, 0);
    });
});

for (const product of ['credits', 'pro']) {
    test(`${product} ignores checkout URLs arriving after a payment pause`, async () => {
        const pending = deferred();
        await fixture({ product, query: '', reply: () => pending.promise }, async e => {
            await React.act(async () => { void e.current().start.begin({ amount: 5 }); });
            assert.equal(e.current().start.busy, true);
            await React.act(async () => window.dispatchEvent(new window.CustomEvent('payment-status-updated', { detail: false })));
            assert.ok(e.posts()[0].signal.aborted);
            assert.equal(e.current().start.busy, false);
            assert.equal(e.current().payment.isPaymentEnabled, false);
            await React.act(async () => pending.resolve(ok({ session_id: 'cs_paused', checkout_url: 'https://checkout.stripe.com/c/pay/cs_paused' })));
            assert.deepEqual(e.redirects, []);
            assert.equal(e.posts().length, 1);
        });
    });
}

test('Pro upgrade binds expected_amount_cents and expected_credits, blocks redirect on 409 quote_changed or response drift', async () => {
    const quoteChanges = [];
    await fixture({
        product: 'pro',
        query: '',
        onQuoteChanged: msg => quoteChanges.push(msg),
        reply: () => Response.json(
            { detail: { code: 'quote_changed', message: 'Upgrade quote changed. Please refresh and try again.' } },
            { status: 409 },
        ),
    }, async e => {
        await React.act(async () => e.current().start.begin({
            tier: 'pro_max', duration_days: 31, action: 'upgrade', expected_amount_cents: 1200, expected_credits: 200,
        }));
        assert.deepEqual(JSON.parse(e.posts()[0].body), {
            tier: 'pro_max', duration_days: 31, action: 'upgrade', expected_amount_cents: 1200, expected_credits: 200,
            return_url: 'https://shop.test/pro',
        });
        assert.deepEqual(e.redirects, []);
        assert.equal(e.current().start.busy, false);
        assert.deepEqual(quoteChanges, ['Upgrade quote changed. Please refresh and try again.']);
    });

    const driftChanges = [];
    await fixture({
        product: 'pro',
        query: '',
        onQuoteChanged: msg => driftChanges.push(msg),
        reply: () => ok({
            session_id: 'cs_drift',
            checkout_url: 'https://checkout.stripe.com/c/pay/cs_drift',
            amount_cents: 1300,
            credits: 200,
        }),
    }, async e => {
        await React.act(async () => e.current().start.begin({
            tier: 'pro_max', duration_days: 31, action: 'upgrade', expected_amount_cents: 1200, expected_credits: 200,
        }));
        assert.deepEqual(e.redirects, [], 'mismatched amount_cents must block redirect');
        assert.equal(driftChanges.length, 1);
    });

    await fixture({
        product: 'pro',
        query: '',
        reply: () => ok({
            session_id: 'cs_match',
            checkout_url: 'https://checkout.stripe.com/c/pay/cs_match',
            amount_cents: 1200,
            credits: 200,
        }),
    }, async e => {
        await React.act(async () => e.current().start.begin({
            tier: 'pro_max', duration_days: 31, action: 'upgrade', expected_amount_cents: 1200, expected_credits: 200,
        }));
        assert.deepEqual(e.redirects, ['https://checkout.stripe.com/c/pay/cs_match']);
    });
});

for (const product of ['pro', 'credits']) {
    test(`${product} accepts an opaque 255-character checkout reference and confirms it verbatim`, async () => {
        const id = 'future-1_'.padEnd(255, 'a');
        const url = 'https://checkout.stripe.com/c/pay/' + id;
        await fixture({ product, query: '', reply: () => ok({ session_id: id, checkout_url: url }) }, async e => {
            await React.act(async () => e.current().start.begin(product === 'credits' ? { amount: 5 } : { tier: 'pro_plus' }));
            assert.deepEqual(e.redirects, [url]);
        });
        const result = product === 'pro' ? { ...pro, session_id: id } : { credits_awarded: 50, new_balance: 50 };
        await fixture({ product, query: '?session_id=' + id, reply: () => ok(result) }, async e => {
            assert.equal(e.successes.length, 1);
            assert.equal(e.posts().length, 1);
            assert.equal(JSON.parse(e.posts()[0].body).session_id, id);
            assert.equal(e.current().location.search, '');
        });
    });
    test(`${product} does not send malformed references or hand off to untrusted URLs`, async () => {
        for (const id of ['x'.repeat(256), 'bad/path', 'key\n', 'bad?query', ' whiteSpace']) {
            await fixture({ product, query: '?session_id=' + encodeURIComponent(id) }, async e => {
                assert.equal(e.posts().length, 0);
                assert.equal(e.successes.length, 0);
            });
        }
        for (const [id, url] of [
            ['x'.repeat(256), 'https://checkout.stripe.com/c/pay'],
            ['valid', 'https://bad@checkout.stripe.com/c/pay'],
            ['valid', 'https://checkout.stripe.com:8080/c/pay'],
        ]) {
            await fixture({ product, query: '', reply: () => ok({ session_id: id, checkout_url: url }) }, async e => {
                await React.act(async () => e.current().start.begin(product === 'credits' ? { amount: 5 } : { tier: 'pro_plus' }));
                assert.equal(e.redirects.length, 0);
                assert.equal(e.posts().length, 1);
            });
        }
    });
}

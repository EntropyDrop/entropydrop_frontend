const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createPath } = require('react-router-dom');

const compiled = build({
    stdin: {
        contents: `export { MonitorPage } from './src/pages/MonitorPage';
            export { UserMenu } from './src/components/UserMenu';
            export { MobileNavigation } from './src/components/MobileNavigation';
            export { CreditsPage } from './src/pages/CreditsPage';
            export { default as current } from './src/constants/locales/en';`,
        resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_PET_PHOTO_ENABLED: 'true' }) },
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-router-dom', '@react-oauth/google', '@iconify/react', 'recharts', 'framer-motion'],
    plugins: [{ name: 'campaign-boundaries', setup(build) {
        build.onResolve({ filter: /^\.\/api$|\/utils\/(api|httpClient|authClient|creatorReferral|skinPreview)$|\/hooks\/(useCurrentUser|useAuthSession|usePaymentStatus)$|\/(GoogleSignInButton|ProfileSkinPreview)$/ }, args => ({ path: args.path, external: true }));
    } }],
}).then(result => result.outputFiles[0].text);

async function fixture(check, notifications = [], history = [], options = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'https://entropydrop.test/' });
    const { window } = dom;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const requests = [], navigations = [];
    let revokes = 0;
    const user = { id: 'user-1', username: 'CampaignUser', credits: 10, is_admin: options.isAdmin !== false };
    const navigate = url => navigations.push(url);
    const setUser = () => {};
    const api = {
        apiResponseJson: response => response.json(),
        apiFetch: async (url, init = {}) => {
            requests.push({ url, ...init });
            let data;
            if (url === '/api/monitor/gift_active_users') data = { gifted_users: 1 };
            else if (url.startsWith('/api/forum/notifications?')) data = { notifications, unread_count: notifications.filter(n => !n.isRead).length, total: notifications.length };
            else if (url.startsWith('/api/users/me/credits/history?')) {
                const params = new URL(url, window.location.href).searchParams;
                const direction = params.get('direction');
                const items = history.filter(log => direction === 'income' ? log.amount > 0 : direction === 'expense' ? log.amount < 0 : true);
                const offset = (Number(params.get('page')) - 1) * 15;
                data = { items: items.slice(offset, offset + 15), total: items.length };
            }
            else if (url.endsWith('/read')) data = { status: 'success' };
            else if (url === '/api/monitor/stats') data = { queue_stats: {}, workers: [], summary: {}, history: [], history_24h: [] };
            else if (url === '/api/monitor/model_prices') data = {};
            else if (url === '/api/monitor/backend-instances') data = { total_instances: 0, healthy_count: 0, instances: [] };
            else if (url === '/api/monitor/backend-instances/history') data = { series: [] };
            else if (url === '/api/monitor/mode_status') data = { text_to_skin_enabled: true, image_to_skin_enabled: true, image_edit_to_skin_enabled: true };
            else if (url.startsWith('/api/monitor/unfinished?') || url.startsWith('/api/monitor/subscription-credit-audits?')) {
                data = { items: [], total_count: 0, total_pages: 0, summary: { total_orders: 0, success_count: 0, anomaly_count: 0, total_credits_granted: 0, total_revenue: 0 } };
            } else if (url.startsWith('/api/monitor/digital-checkouts?') && options.overdue) {
                const overdue = new URL(url, window.location.href).searchParams.get('state') === 'overdue';
                data = { items: overdue ? options.overdue : [], total_count: overdue ? options.overdue.length : 0,
                    overdue_count: options.overdue.length, page: 1 };
            } else if (url.startsWith('/api/monitor/model-feedback-stats') || url.startsWith('/api/monitor/digital-checkouts?')) {
                data = { items: [], total_count: 0, page: 1 };
            } else throw new Error(`Unexpected request: ${url}`);
            return new Response(JSON.stringify(data));
        },
    };
    const module = { exports: {} };
    vm.runInNewContext(await compiled, {
        module, exports: module.exports, window, document: window.document, URL, URLSearchParams, AbortController, Event: window.Event, console,
        setInterval: () => 1, clearInterval: () => {}, setTimeout, clearTimeout,
        require(name) {
            if (name === 'recharts') return new Proxy({}, { get: () => () => null });
            if (name === '@iconify/react') return { Icon: ({ icon }) => React.createElement('span', { 'data-icon': icon }) };
            if (name === 'react-router-dom') return {
                useLocation: () => window.location,
                useNavigate: () => navigate,
                useSearchParams: () => [new URLSearchParams(), () => {}],
                Link: ({ to, children, ...props }) => React.createElement('a', {
                    href: typeof to === 'string' ? to : createPath(to), ...props,
                }, children),
            };
            if (name === 'framer-motion') return {
                AnimatePresence: ({ children }) => children,
                motion: { div: ({ children, initial, animate, exit, transition, ...props }) => React.createElement('div', props, children) },
            };
            if (name === './api' || /\/utils\/(api|httpClient)$/.test(name)) return api;
            if (/\/utils\/authClient$/.test(name)) return {
                revokeAuthSession: async () => {
                    revokes++;
                    if (options.onRevoke) await options.onRevoke();
                },
            };
            if (/\/utils\/(creatorReferral|skinPreview)$/.test(name)) return {};
            if (name.endsWith('/hooks/useCurrentUser')) return { useCurrentUser: () => ({ user, setUser }) };
            if (name.endsWith('/hooks/useAuthSession')) return { useAuthSession: () => 'test-session' };
            if (name.endsWith('/hooks/usePaymentStatus')) return { usePaymentStatus: () => ({ status: 'disabled', isPaymentEnabled: false, isFigurePaymentEnabled: false }) };
            if (/\/(GoogleSignInButton|ProfileSkinPreview)$/.test(name)) return new Proxy({}, { get: () => () => null });
            return require(name);
        },
    });
    const root = require('react-dom/client').createRoot(document.getElementById('root'));
    const { current } = module.exports;
    const click = element => React.act(() => { assert.ok(element); element.click(); });
    const button = label => [...document.querySelectorAll('button')].find(node => node.textContent === label);
    const change = (input, value) => React.act(() => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const render = (component, props) => React.act(() => root.render(React.createElement(module.exports[component], {
        current, lang: 'en', setLang: () => {}, isAuto: false, setIsAuto: () => {}, ...props,
    })));
    try { await check({ render, click, button, change, requests, navigations, revokes: () => revokes }); }
    finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
}

test('campaign URL is optional, validated, confirmed and submitted with the gift', async () => {
    await fixture(async ({ render, click, button, change, requests }) => {
        await render('MonitorPage');
        const message = document.querySelector('input[aria-label="Gift reason/message"]');
        const url = document.getElementById('active-user-gift-url');
        const giftRequests = () => requests.filter(request => request.url === '/api/monitor/gift_active_users');
        await change(message, ' Campaign reward ');
        for (const invalid of ['javascript:alert(1)', 'ftp://example.com', 'https://', 'not a URL']) {
            await change(url, invalid);
            assert.equal(url.getAttribute('aria-invalid'), 'true');
            assert.equal(button('GIFT ACTIVE').disabled, true);
        }
        await change(url, ' https://example.com/campaign?source=gift#details ');
        assert.equal(url.getAttribute('aria-invalid'), 'false');
        await click(button('GIFT ACTIVE'));
        const preview = document.querySelector('a[href="https://example.com/campaign?source=gift#details"]');
        assert.ok(preview);
        assert.equal(preview.target, '_blank');
        await click(button('Cancel'));
        assert.equal(giftRequests().length, 0);
        assert.equal(url.value, 'https://example.com/campaign?source=gift#details');
        await click(button('GIFT ACTIVE'));
        await click(button('CONFIRM GIFT'));
        assert.deepEqual(JSON.parse(giftRequests()[0].body), {
            amount: 10, message: 'Campaign reward', action_url: 'https://example.com/campaign?source=gift#details',
        });
        assert.equal(message.value, '');
        assert.equal(url.value, '');

        await change(message, 'No link reward');
        await click(button('GIFT ACTIVE'));
        await click(button('CONFIRM GIFT'));
        assert.deepEqual(JSON.parse(giftRequests()[1].body), { amount: 10, message: 'No link reward', action_url: null });
    });
});

test('notification action opens a new tab and marks read without triggering the row navigation', async () => {
    const notifications = [
        { id: 'campaign', actionUrl: 'https://example.com/campaign', postTitle: '10|Campaign' },
        { id: 'legacy', postTitle: '10|Legacy' },
        { id: 'unsafe', actionUrl: 'javascript:alert(1)', postTitle: '10|Unsafe' },
        { id: 'invalid', actionUrl: 'https://', postTitle: '10|Invalid' },
    ].map(n => ({ type: 'system_gift', senderName: 'System', createdAt: 'Just now', isRead: false, ...n }));
    await fixture(async ({ render, click, requests, navigations }) => {
        await render('UserMenu');
        await click(document.querySelector('[data-icon="pixelarticons:mail"]').closest('button'));
        const trigger = document.querySelector('[data-icon="pixelarticons:mail"]').closest('button');
        const mailbox = document.getElementById(trigger.getAttribute('aria-controls'));
        assert.ok(mailbox);
        const links = mailbox.querySelectorAll('a');
        assert.equal(links.length, 1, 'old notifications and unsafe links have no action button');
        const link = links[0];
        assert.equal(link.href, notifications[0].actionUrl);
        assert.equal(link.target, '_blank');
        assert.equal(link.rel, 'noopener noreferrer');
        assert.match(link.getAttribute('aria-label'), /new tab/);
        await click(link);
        assert.deepEqual(navigations, [], 'the action must not navigate the current tab to credits');
        assert.ok(mailbox.isConnected && mailbox.querySelector('a'), 'the notification list remains open');
        const readRequests = () => requests.filter(request => request.url.endsWith('/campaign/read'));
        assert.equal(readRequests().length, 1);
        assert.equal(readRequests()[0].method, 'POST');
        await click(link);
        assert.equal(readRequests().length, 1, 'an already-read notification is not marked twice');
        await click([...document.querySelectorAll('p')].find(node => node.textContent.includes('Legacy')));
        assert.deepEqual(navigations, ['/credits'], 'clicking a legacy gift still opens credits');
        assert.equal(requests.filter(request => request.url.endsWith('/legacy/read')).length, 1);
    }, notifications);
});

test('mailbox uses a system icon for rewards and orders and the sender avatar for forum activity', async () => {
    const senderAvatar = 'https://example.com/sender.png';
    const notifications = [
        { type: 'daily_login' },
        { type: 'monthly_login' },
        { type: 'subscription_grant' },
        { type: 'system_gift' },
        { type: 'figure_shipped', orderId: 'order-1' },
        { type: 'comment', senderAvatar, senderName: 'OtherMaker' },
    ].map((notification, id) => ({
        id, senderName: 'System', senderAvatar: null, createdAt: 'Just now', isRead: true, ...notification,
    }));

    await fixture(async ({ render, click }) => {
        await render('UserMenu');
        await click(document.querySelector('[data-icon="pixelarticons:mail"]').closest('button'));

        const systemIcons = document.querySelectorAll('[role="img"][aria-label="System notification"] [data-icon="pixelarticons:bell"]');
        assert.equal(systemIcons.length, 5);
        assert.ok(document.querySelector(`img[src="${senderAvatar}"]`).parentElement.parentElement.textContent.includes('@OtherMaker'));
        assert.equal(document.querySelectorAll('img[src="/images/default-avatar.png"]').length, 1);
        assert.ok(document.querySelector('button[aria-label="CampaignUser"] img[src="/images/default-avatar.png"]'));
    }, notifications);
});

test('transaction history shows the campaign link beside its description and preserves filters', async () => {
    const history = [
        { id: 'campaign', action: 'system_gift', amount: 10, source: 'Campaign reward', actionUrl: 'https://example.com/campaign' },
        { id: 'legacy', action: 'system_gift', amount: 5, source: 'Legacy reward' },
        { id: 'unsafe', action: 'system_gift', amount: 5, source: 'Unsafe URL', actionUrl: 'javascript:alert(1)' },
        { id: 'expense', action: 'generation', amount: -1, source: 'Skin generation' },
    ].map(log => ({ timestamp: '2026-11-02T00:00:00Z', ...log }));
    await fixture(async ({ render, click, button, requests, navigations }) => {
        await render('CreditsPage');
        const actionLinks = () => [...document.querySelectorAll('a')].filter(link => link.textContent === 'View details');
        assert.equal(actionLinks().length, 1);
        const link = actionLinks()[0];
        assert.equal(link.href, history[0].actionUrl);
        assert.equal(link.target, '_blank');
        assert.equal(link.rel, 'noopener noreferrer');
        assert.match(link.parentElement.textContent, /Campaign reward/);
        await click(link);
        assert.deepEqual(navigations, []);
        assert.equal(requests.filter(request => request.method === 'POST').length, 0, 'opening transaction details is read-only');

        await click(button('Used (-)'));
        assert.equal(actionLinks().length, 0);
        assert.match(document.body.textContent, /Skin generation/);
        await click(button('Added (+)'));
        assert.equal(actionLinks().length, 1);
        assert.match(document.body.textContent, /Legacy reward/);
        assert.equal(document.body.textContent.includes('Skin generation'), false);
    }, [], history);
});

test('credit direction filters before pagination and resets the page', async () => {
    const history = Array.from({ length: 16 }, (_, i) => ({
        id: String(i), action: 'generation', amount: -1, timestamp: '2026-11-02T00:00:00Z', source: 'Debit',
    }));
    history.push({ id: 'gift', action: 'system_gift', amount: 5, timestamp: '2026-11-01T00:00:00Z', source: 'Older credit' });
    await fixture(async ({ render, click, button, requests }) => {
        await render('CreditsPage');
        assert.ok(!document.body.textContent.includes('Older credit'));
        await click(button('Added (+)'));
        assert.ok(document.body.textContent.includes('Older credit'));
        const latest = requests.filter(r => r.url.startsWith('/api/users/me/credits/history?')).at(-1);
        assert.match(latest.url, /page=1&.*direction=income/);
    }, [], history);
});

function linkTargets(selector) {
    return [...document.querySelectorAll(selector)].map(link => link.getAttribute('href'));
}

test('mobile navigation is separate from the account menu and gives visitors direct access to each section', async () => {
    await fixture(async ({ render, click }) => {
        await render('UserMenu');
        await click(document.querySelector('button[aria-label="CampaignUser"]'));
        assert.ok(document.querySelector('a[href="/profile"]'));
        assert.equal(document.querySelector('nav'), null);

        await render('MobileNavigation');
        assert.deepEqual(linkTargets('.mobile-primary a'), ['/', '/skin/', '/pet/discover', '/space/intro', '/figure/3dprint']);
        assert.deepEqual(linkTargets('.mobile-primary a[aria-current="location"]'), ['/']);
        assert.equal(document.querySelector('.mobile-secondary'), null);
        const more = document.querySelector('.mobile-primary button');
        const panel = document.getElementById(more.getAttribute('aria-controls'));
        assert.equal(more.getAttribute('aria-expanded'), 'false');
        assert.ok(panel.hidden);
        await click(more);
        assert.equal(more.getAttribute('aria-expanded'), 'true');
        assert.ok(!panel.hidden);
        assert.deepEqual(linkTargets('.mobile-more a'), ['/pro', '/public/about', '/public/blog']);
        await click(more);
        assert.equal(more.getAttribute('aria-expanded'), 'false');

        window.history.replaceState(null, '', '/pet/discover');
        await render('MobileNavigation', { key: '/pet/discover' });
        assert.ok(document.querySelector('.mobile-secondary a[href="/pet/mine"]'));
        const petMore = document.querySelector('.mobile-primary button');
        await click(petMore);
        assert.ok(document.querySelector('.mobile-secondary[inert]'));
        const pro = document.querySelector('.mobile-more a[href="/pro"]');
        await React.act(() => {
            pro.focus();
            pro.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        assert.equal(petMore.getAttribute('aria-expanded'), 'false');
        assert.ok(document.activeElement === petMore);
        assert.ok(document.querySelector('.mobile-secondary:not([inert])'));

        window.history.replaceState(null, '', '/public/blog/article');
        await render('MobileNavigation', { key: '/public/blog/article' });
        const toggle = document.querySelector('.mobile-primary button');
        assert.equal(toggle.getAttribute('aria-current'), 'location');
        await click(toggle);
        const blog = document.querySelector('.mobile-more a[aria-current="page"]');
        assert.equal(blog.getAttribute('href'), '/public/blog');
        blog.addEventListener('click', event => event.preventDefault());
        await click(blog);
        assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    });
});

test('mobile navigation marks the active section and subpage, preserving nested, personal and pet editor routes', async () => {
    await fixture(async ({ render }) => {
        for (const [url, section, target] of [
            ['/skin', '/skin/', '/skin/'],
            ['/skin/generate/', '/skin/', '/skin/generate'],
            ['/skin/collection/owner/42?view=grid', '/skin/', '/skin/collection'],
            ['/skin/orders', '/skin/', null],
            ['/pet/user-1', '/pet/discover', '/pet/user-1'],
            ['/pet/User-1', '/pet/discover', null],
            ['/pet/apps', '/pet/discover', '/pet/apps'],
            ['/pet/generate', '/pet/discover', '/pet/generate'],
            ['/pet/cat?edit=abc#coat', '/pet/discover', '/pet/cat?edit=abc#coat'],
            ['/space/intro', '/space/intro', null],
            ['/figure/discussions?postId=2', '/figure/3dprint', '/figure/discussions'],
            ['/figure/manage', '/figure/3dprint', null],
        ]) {
            window.history.replaceState(null, '', url);
            await render('MobileNavigation', { key: url, userId: 'user-1' });
            assert.deepEqual(linkTargets('.mobile-primary a[aria-current="location"]'), [section], url);
            assert.deepEqual(linkTargets('.mobile-secondary a[aria-current="page"]'), target ? [target] : [], url);
            assert.equal(!!document.querySelector('.mobile-secondary'), section !== '/space/intro', url);
        }
    });
});

test('admin menu opens the shared monitor and logout leaves the protected route', async () => {
    await fixture(async ({ render, click, navigations }) => {
        await render('UserMenu');
        await click(document.querySelector('button[aria-label="CampaignUser"]'));
        await click(document.querySelector('[data-icon="pixelarticons:device-tv"]').closest('button'));
        assert.deepEqual(navigations, ['/monitor']);
        window.history.replaceState(null, '', navigations[0]);
        await React.act(() => { window.dispatchEvent(new window.Event('logout')); });
        assert.deepEqual(navigations, ['/monitor', '/skin/']);
    });
});

test('forum notification click navigates to /figure/discussions?postId=... and logout guards double clicks', async () => {
    let finishRevoke;
    const notifications = [
        { id: 'n1', type: 'comment', senderName: 'Builder', postId: 'post/42', postTitle: 'Check this', createdAt: 'Just now', isRead: false },
    ];
    await fixture(async ({ render, click, button, navigations, revokes }) => {
        await render('UserMenu');
        await click(document.querySelector('[data-icon="pixelarticons:mail"]').closest('button'));
        await click([...document.querySelectorAll('p')].find(node => node.textContent.includes('@Builder')));
        assert.deepEqual(navigations, ['/figure/discussions?postId=post%2F42']);

        await click(document.querySelector('button[aria-label="CampaignUser"]'));
        const logoutBtn = [...document.querySelectorAll('button')].find(node => node.textContent.includes('Logout'));
        assert.ok(logoutBtn);
        await React.act(async () => {
            logoutBtn.click();
            logoutBtn.click();
        });
        assert.equal(revokes(), 1);
        assert.equal(logoutBtn.disabled, true);
        await React.act(async () => { finishRevoke(); });
    }, notifications, [], {
        onRevoke: () => new Promise(resolve => { finishRevoke = resolve; }),
    });
});

test('overdue payment message links to the admin queue without exposing payment data', async () => {
    const notification = { id: 'alert', type: 'digital_payment_overdue', senderName: 'System', createdAt: 'Now', isRead: false };
    const row = { user_id: 'buyer', kind: 'credits', amount_cents: 500, paid_observed_at: '2026-10-17T10:00:00Z',
        stripe_checkout_session_id: 'opaque_'.padEnd(255, 's'), created_at: '2026-10-17T09:58:00Z', review_history: [] };
    const overdue = [{ ...row, purchase_id: 'pending-id', state: 'pending' },
        { ...row, purchase_id: 'review-id', state: 'manual_review', reason: 'fulfillment_conflict' }];
    await fixture(async ({ render, click, requests, navigations }) => {
        await render('UserMenu');
        await click(document.querySelector('[data-icon="pixelarticons:mail"]').closest('button'));
        const alert = Array.from(document.querySelectorAll('strong')).find(e => e.textContent.includes('unfulfilled'));
        assert.ok(alert);
        assert.ok(!document.body.textContent.includes('opaque_'));
        await click(alert);
        assert.deepEqual(navigations, ['/monitor#digital-checkouts']);
        window.history.replaceState(null, '', navigations[0]);
        await render('MonitorPage');
        assert.ok(requests.some(r => r.url.includes('/digital-checkouts?') && r.url.includes('state=overdue')));
        const section = document.getElementById('digital-checkouts');
        assert.ok(section.textContent.includes('Automatic retry scheduled'));
        assert.ok(section.textContent.includes(row.stripe_checkout_session_id));
        assert.equal(section.querySelectorAll('button[type="submit"]').length, 1);
        assert.ok(section.querySelector('button[type="submit"]').closest('form').textContent.includes('review-id'));
    }, [notification], [], { overdue });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');

test('MonitorAccountPurgeTools places Freeze before Delete, shows blockers, and enforces 2-step purge', async () => {
    const compiled = await build({
        stdin: {
            contents: `export { MonitorAccountPurgeTools } from './src/components/MonitorAccountPurgeTools';
                export { default as current } from './src/constants/locales/zh-hans';`,
            resolveDir: path.resolve(__dirname, '..'),
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', '@iconify/react', 'monitor-api'],
        plugins: [{
            name: 'mock-api',
            setup(build) {
                build.onResolve({ filter: /\/utils\/api$/ }, () => ({ path: 'monitor-api', external: true }));
            },
        }],
    });

    const { window } = new JSDOM('<div id="root"></div>');
    // JSDOM lacks native showModal/close on HTMLDialogElement; shim minimal modal open/close semantics.
    window.HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function close() {
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };

    const requests = [];
    let phase = 'blocked';
    const api = {
        async apiFetch(url, options = {}) {
            const method = options.method || 'GET';
            const body = options.body ? JSON.parse(options.body) : null;
            requests.push({ url, method, body });

            if (url === '/api/monitor/users/freeze' && method === 'POST') {
                if (phase === 'blocked') {
                    return Response.json(
                        {
                            detail: {
                                code: 'deletion_blocked',
                                message: 'Blocked',
                                blockers: [
                                    { code: 'running_tasks', count: 1 },
                                    { code: 'queued_tasks', count: 2 },
                                    { code: 'space_worlds', count: 1 },
                                ],
                            },
                        },
                        { status: 409 },
                    );
                }
                return Response.json({
                    email: body.email,
                    frozen: true,
                    already_frozen: false,
                    deletion_frozen_at: '2026-12-08T09:00:00+00:00',
                });
            }

            if (url === '/api/monitor/users/unfreeze' && method === 'POST') {
                return Response.json({ email: body.email, frozen: false, deletion_frozen_at: null });
            }

            if (url.startsWith('/api/monitor/users/by-email?') && method === 'DELETE') {
                if (phase === 'unfrozen') {
                    return Response.json(
                        { detail: { code: 'freeze_required', message: 'Freeze first' } },
                        { status: 409 },
                    );
                }
                return Response.json({ message: 'deleted' });
            }

            return Response.json({ detail: 'not found' }, { status: 404 });
        },
    };

    const module = { exports: {} };
    vm.runInNewContext(compiled.outputFiles[0].text, {
        module,
        exports: module.exports,
        require: (name) =>
            name === 'monitor-api'
                ? api
                : name === '@iconify/react'
                  ? { Icon: () => null }
                  : require(name),
    });

    const { MonitorAccountPurgeTools, current } = module.exports;
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const node = window.document.getElementById('root');
    const root = require('react-dom/client').createRoot(node);
    let mutatedCount = 0;

    try {
        await React.act(async () => {
            root.render(
                React.createElement(MonitorAccountPurgeTools, {
                    current,
                    isZh: true,
                    onMutated: () => {
                        mutatedCount += 1;
                    },
                }),
            );
        });

        const buttons = [...node.querySelectorAll('section > div:first-child button')];
        assert.equal(buttons.length, 2);
        assert.match(buttons[0].textContent, /冻结/);
        assert.match(buttons[1].textContent, /删除/);

        // Native <dialog> exists and does not set redundant role/aria-modal
        const dialog = node.querySelector('dialog');
        assert.ok(dialog);
        assert.equal(dialog.getAttribute('role'), null);
        assert.equal(dialog.getAttribute('aria-modal'), null);

        // Type target email
        const emailInput = node.querySelector('input[type="email"]');
        assert.ok(emailInput);
        await React.act(async () => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(emailInput, 'victim@example.com');
            emailInput.dispatchEvent(new window.Event('input', { bubbles: true }));
        });

        // 1. Attempt freeze while blocked -> opens dialog -> confirm -> shows blockers list
        await React.act(async () => {
            buttons[0].click();
        });
        assert.equal(dialog.open, true);
        const dialogConfirmBtn = [...dialog.querySelectorAll('button')].find((b) => /确认冻结/.test(b.textContent));
        assert.ok(dialogConfirmBtn);
        await React.act(async () => {
            dialogConfirmBtn.click();
        });
        assert.match(node.textContent, /正在运行的生成任务：1 个/);
        assert.match(node.textContent, /排队中的生成任务：2 个/);
        assert.match(node.textContent, /名下 Space 世界/);

        // 2. Attempt delete before freeze -> returns 409 freeze_required
        phase = 'unfrozen';
        await React.act(async () => {
            buttons[1].click();
        });
        const deleteConfirmBtn1 = [...dialog.querySelectorAll('button')].find((b) => /确认删除/.test(b.textContent));
        await React.act(async () => {
            deleteConfirmBtn1.click();
        });
        assert.match(node.textContent, /请先点击「冻结」/);

        // 3. Freeze succeeds -> shows frozen badge + unfreeze button
        phase = 'clean';
        await React.act(async () => {
            buttons[0].click();
        });
        const freezeConfirmBtn2 = [...dialog.querySelectorAll('button')].find((b) => /确认冻结/.test(b.textContent));
        await React.act(async () => {
            freezeConfirmBtn2.click();
        });
        assert.match(node.textContent, /已冻结（禁止写入）：victim@example\.com/);
        assert.equal(mutatedCount, 1);

        // 4. Delete succeeds after freeze -> clears email and triggers onMutated
        await React.act(async () => {
            buttons[1].click();
        });
        const deleteConfirmBtn2 = [...dialog.querySelectorAll('button')].find((b) => /确认删除/.test(b.textContent));
        await React.act(async () => {
            deleteConfirmBtn2.click();
        });
        assert.equal(emailInput.value, '');
        assert.equal(mutatedCount, 2);
        assert.equal(requests.at(-1).method, 'DELETE');
        assert.equal(requests.at(-1).url, '/api/monitor/users/by-email?email=victim%40example.com');
    } finally {
        await React.act(async () => {
            root.unmount();
        });
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        window.close();
    }
});

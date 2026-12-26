const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
// React's input support detection needs a document before react-dom loads.
const initialDOM = new JSDOM('<div></div>');
global.window = initialDOM.window; global.document = initialDOM.window.document;
const React = require('react');
const { createRoot } = require('react-dom/client');
const compiled = build({
    stdin: { contents: `export { AddressManager } from './src/components/AddressManager'; export * from './src/constants/countries'; export * from './src/constants/shippingAddress'; export { default as en } from './src/constants/locales/en'; export { default as zh } from './src/constants/locales/zh-hans';`, resolveDir: path.resolve(__dirname, '..'), loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', '@iconify/react'],
    plugins: [{ name: 'address-api', setup(build) { build.onResolve({ filter: /\/utils\/api$/ }, args => ({ path: args.path, external: true })); } }],
}).then(result => result.outputFiles[0].text);

async function fixture(options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window; global.document = dom.window.document; global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLElement.prototype.scrollIntoView = function () {};
    const requests = [], alerts = [], selected = [];
    let addresses = options.addresses || [];
    const module = { exports: {} };
    vm.runInNewContext(await compiled, { module, exports: module.exports, console, document, window: dom.window, AbortController, alert: text => alerts.push(text), confirm: () => false,
        require(name) {
            if (name === '@iconify/react') return { Icon: () => null };
            if (name.endsWith('/utils/api')) return { apiFetch: async (url, init = {}) => {
                requests.push({ url, ...init });
                if (options.onRequest) {
                    const custom = await options.onRequest(url, init);
                    if (custom !== undefined) return custom;
                }
                if (options.saveError && ['POST', 'PUT'].includes(init.method)) return { ok: false, json: async () => ({ detail: options.saveError }) };
                if (init.method === 'POST') addresses = [...addresses, { id: 'saved', ...JSON.parse(init.body) }];
                if (init.method === 'PUT') addresses = addresses.map(address => address.id === url.split('/').at(-1) ? { ...address, ...JSON.parse(init.body) } : address);
                return { ok: true, json: async () => addresses };
            } };
            return require(name);
        },
    });
    const root = createRoot(document.getElementById('root'));
    const current = module.exports[options.lang || 'en'];
    const button = text => Array.from(document.querySelectorAll('button')).find(button => button.textContent === text || button.getAttribute('aria-label') === text);
    const click = element => React.act(async () => { assert.ok(element); element.click(); });
    const field = name => document.querySelector(`[name="${name}"]`);
    const input = (element, value) => React.act(async () => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
        element.dispatchEvent(new dom.window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    const countryInput = () => document.getElementById('shipping-country');
    const filterCountry = async query => {
        await click(countryInput());
        await input(countryInput(), query);
    };
    const fill = async (name, value) => {
        if (name === 'country') {
            await filterCountry(value);
            await click(document.querySelector(`[role="option"][data-country-code="${value}"]`));
        } else await input(field(name), value);
    };
    const key = key => React.act(async () => {
        countryInput().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    try {
        await React.act(async () => root.render(React.createElement(module.exports.AddressManager, { isOpen: true, current, onClose() {}, onSelect: options.selectable ? address => selected.push(address) : undefined })));
        await check({ ...module.exports, current, requests, alerts, selected, field, fill, filterCountry, countryInput, key, button, click, add: async () => { await click(button(current.address.addNew)); await fill('recipient_name', 'Alex Example'); }, save: () => click(button(current.address.save)) });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window; global.document = previous.document; global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

for (const lang of ['en', 'zh']) test(`${lang}: US-only DDP country selector lists only US, shows DDP hint, and sets +1 phone prefix`, async () => fixture({ lang }, async e => {
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.equal(dialog.getAttribute('aria-labelledby'), 'address-manager-title');
    await e.add();
    assert.equal(document.querySelector('label[for="shipping-country"]').textContent, lang === 'en' ? 'Country or region *' : '国家或地区 *');
    assert.ok(document.body.textContent.includes(e.current.address.usOnlyHint));
    await e.click(e.countryInput());
    assert.deepEqual([...document.querySelectorAll('[role="option"]')].map(o => o.dataset.countryCode), ['US']);
    for (const code of ['CU', 'IR', 'KP', 'SY', 'CN', 'GB']) {
        assert.equal(document.querySelector(`[data-country-code="${code}"]`), null, code);
    }
    await e.key('Escape');
    assert.equal(e.field('country').value, 'US');
    assert.equal(e.countryInput().value, lang === 'en' ? 'United States' : '美国');
    assert.equal(e.field('phone_prefix').value, '+1');
    await e.fill('phone', '5550100');
    await e.fill('country', 'US');
    assert.equal(e.field('phone').value, '5550100');
    const prefixes = Array.from(e.field('phone_prefix').options).map(option => option.value);
    assert.equal(new Set(prefixes).size, prefixes.length, 'shared calling codes have one option');
}));

test('address fields flow from region to street and postal code before phone, and preserve US ZIP+4 codes', async () => fixture({}, async e => {
    await e.add();
    assert.deepEqual(Array.from(document.querySelector('form').elements).map(element => element.name).filter(Boolean), ['recipient_name', 'country', 'state', 'city', 'detail_address', 'zip_code', 'phone_prefix', 'phone']);
    await e.fill('country', 'US'); await e.fill('state', 'CA'); await e.fill('city', 'San Jose'); await e.fill('detail_address', 'Example test address');
    await e.fill('zip_code', '95131-1234'); await e.fill('phone', '4085550123');
    await e.save();
    assert.equal(e.alerts.length, 0);
    const post = e.requests.find(request => request.method === 'POST');
    assert.ok(post);
    assert.deepEqual(JSON.parse(post.body), { recipient_name: 'Alex Example', country: 'US', state: 'CA', city: 'San Jose', detail_address: 'Example test address', zip_code: '95131-1234', phone: '+1 4085550123', is_default: false });
}));

const baseAddress = { id: 'saved-address', recipient_name: 'Alex Example', country: 'US', state: 'CA', city: 'San Jose', detail_address: 'Example address', zip_code: '95131', is_default: false };
for (const [phone, prefix, number] of [['+12425550100', '+1', '2425550100'], ['+1242 5550100', '+1242', '5550100'], ['+1 2425550100', '+1', '2425550100'], ['+44 7700900123', '+44', '7700900123']]) {
    test(`editing ${phone} preserves the original contact rather than truncating overlapping prefixes`, async () => fixture({ addresses: [{ ...baseAddress, phone }] }, async e => {
        await e.click(e.button(e.current.address.editAddress));
        assert.equal(e.field('phone_prefix').value, prefix);
        assert.equal(e.field('phone').value, number);
        await e.save();
        assert.equal(JSON.parse(e.requests.find(request => request.method === 'PUT').body).phone, `${prefix} ${number}`);
    }));
}

test('a pasted international phone is not saved with a duplicate automatic prefix', async () => fixture({}, async e => {
    await e.add(); await e.fill('country', 'US'); await e.fill('state', 'CA'); await e.fill('city', 'San Jose'); await e.fill('detail_address', 'Example test address');
    await e.fill('zip_code', '95131'); await e.fill('phone', '+44 7700900123'); await e.save();
    assert.equal(JSON.parse(e.requests.find(request => request.method === 'POST').body).phone, '+44 7700900123');
}));

test('manually selecting a different contact prefix is saved, while Cancel creates no address', async () => fixture({}, async e => {
    await e.add(); await e.fill('country', 'US'); await e.fill('phone_prefix', '+86');
    await e.fill('state', 'CA'); await e.fill('city', 'San Jose'); await e.fill('detail_address', 'Example test address');
    await e.fill('zip_code', '95131'); await e.fill('phone', '13800000000');
    await e.save();
    assert.equal(JSON.parse(e.requests.find(request => request.method === 'POST').body).phone, '+86 13800000000');
    await e.add(); await e.click(e.button(e.current.modal.cancel));
    assert.equal(e.requests.filter(request => request.method === 'POST').length, 1);
}));

test('the complete country and region catalog retains unique codes and nonempty localized labels', async () => fixture({}, async e => {
    assert.equal(e.countries.length, 252);
    assert.equal(new Set(e.countries.map(item => item.code)).size, e.countries.length);
    assert.ok(e.countries.every(item => item.name && item.zhName && /^\+\d+$/.test(item.prefix)));
    assert.equal(e.countries.find(item => item.code === 'DO').prefix, '+1');
    assert.equal(e.countries.find(item => item.code === 'PR').prefix, '+1');
    assert.match(e.countries.find(item => item.code === 'BQ').name, /Caribbean|Saba/);
}));

for (const lang of ['en', 'zh']) test(`${lang}: US destination requires state select and ZIP code without optional labels`, async () => fixture({ lang }, async e => {
    await e.add();
    assert.equal(e.field('state').required, true);
    assert.equal(e.field('zip_code').required, true);
    assert.doesNotMatch(document.querySelector('form').textContent, /optional|选填/);
    assert.equal(e.field('state').tagName, 'SELECT');
    assert.ok([...e.field('state').options].some(option => option.value === 'CA'));
}));

test('missing state or malformed postal code is shown inline and blocks saving', async () => fixture({}, async e => {
    await e.add(); await e.fill('country', 'US'); await e.fill('city', 'San Jose');
    await e.fill('detail_address', '2211 N First Street'); await e.fill('phone', '5550100');
    await e.fill('zip_code', 'abc'); await e.save();
    assert.equal(e.requests.filter(request => request.method === 'POST').length, 0);
    assert.equal(e.field('state').getAttribute('aria-invalid'), 'true');
    assert.equal(e.field('zip_code').getAttribute('aria-invalid'), 'true');
    assert.match(document.getElementById('shipping-error-zip_code').textContent, /95014/);
    await e.fill('state', 'CA'); await e.fill('zip_code', '95131'); await e.save();
    const post = e.requests.find(request => request.method === 'POST');
    assert.equal(JSON.parse(post.body).state, 'CA');
    assert.equal(post.skipGlobalError, true);
}));

test('editing an existing full state name uses the postal abbreviation', async () => fixture({ addresses: [{ ...baseAddress, country: 'US', state: 'California', city: 'San Jose', zip_code: '95131', phone: '+1 5550100' }] }, async e => {
    await e.click(e.button(e.current.address.editAddress));
    assert.equal(e.field('state').value, 'CA');
    await e.save();
    assert.equal(JSON.parse(e.requests.find(request => request.method === 'PUT').body).state, 'CA');
}));

test('validateAddress enforces US-only DDP destinations while distinguishing unsupported vs invalid countries', async () => fixture({}, async e => {
    const unsupportedSanctioned = ['CU', 'IR', 'KP', 'SY'];
    for (const code of unsupportedSanctioned) {
        assert.equal(e.addressRule(code), undefined, code);
        assert.equal(e.validateAddress({ recipient_name: '测试收件人', country: code, state: '', city: 'City', zip_code: '', detail_address: 'Street 1', phone: '+1 5550100' }).country, 'country_invalid', code);
    }
    for (const code of ['CN', 'GB', 'CA', 'HK', 'AE']) {
        assert.equal(e.validateAddress({ recipient_name: '测试收件人', country: code, state: 'State', city: 'City', zip_code: '100000', detail_address: 'Street 1', phone: '+1 5550100' }).country, 'country_unsupported', code);
    }
    const validUs = { recipient_name: '测试收件人', country: 'US', state: 'CA', city: 'San Jose', zip_code: '95131', detail_address: '100 Market St', phone: '+1 4085550100' };
    assert.equal(Object.keys(e.validateAddress(validUs)).length, 0);
    assert.equal(e.validateAddress({ ...validUs, country: 'ZZ' }).country, 'country_invalid');
    assert.equal(e.validateAddress({ ...validUs, detail_address: 'a'.repeat(601) }).detail_address, 'street_length');
}));

test('selecting an incomplete or non-US legacy address opens correction instead of passing it to checkout', async () => fixture({ selectable: true, addresses: [{ ...baseAddress, country: 'GB', state: '', city: 'London', zip_code: 'SW1A 1AA', phone: '+44 7700900123' }] }, async e => {
    const street = [...document.querySelectorAll('div')].find(element => element.textContent === baseAddress.detail_address);
    await e.click(street);
    assert.equal(e.selected.length, 0);
    await e.fill('country', 'US');
    await e.fill('state', 'CA');
    await e.fill('city', 'San Jose');
    await e.fill('zip_code', '95131');
    await e.save();
    const savedStreet = [...document.querySelectorAll('div')].find(element => element.textContent === baseAddress.detail_address);
    await e.click(savedStreet);
    assert.equal(e.selected.length, 1);
    assert.equal(e.selected[0].country, 'US');
    assert.equal(e.selected[0].state, 'CA');
}));

test('server field errors remain in the form without a global error popup', async () => fixture({ saveError: { code: 'invalid_shipping_address', fields: { zip_code: 'postal_format' } } }, async e => {
    await e.add(); await e.fill('country', 'US'); await e.fill('state', 'CA'); await e.fill('city', 'San Jose');
    await e.fill('detail_address', 'Example address'); await e.fill('zip_code', '95131'); await e.fill('phone', '4085550123'); await e.save();
    assert.equal(e.field('zip_code').getAttribute('aria-invalid'), 'true');
    assert.equal(e.alerts.length, 0);
}));

for (const lang of ['en', 'zh']) test(`${lang}: countries filter by English, Chinese and country code for US`, async () => fixture({ lang }, async e => {
    await e.add();
    for (const [query, codes] of [['united states', ['US']], ['美国', ['US']], [' us ', ['US']], ['uk', []]]) {
        await e.filterCountry(query);
        assert.deepEqual([...document.querySelectorAll('[role="option"]')].map(option => option.dataset.countryCode), codes);
        assert.equal(e.field('country').value, 'US', 'filtering alone must not change the saved country');
    }
    await e.fill('country', 'US');
    assert.equal(e.countryInput().value, lang === 'en' ? 'United States' : '美国');
    assert.equal(e.field('phone_prefix').value, '+1');
    assert.equal(document.querySelector('[role="listbox"]'), null);
}));

test('country keyboard navigation selects US without submitting the address form', async () => fixture({}, async e => {
    await e.add();
    await e.filterCountry('united');
    const active = document.getElementById(e.countryInput().getAttribute('aria-activedescendant'));
    assert.equal(active.dataset.countryCode, 'US');
    await e.key('Enter');
    assert.equal(e.field('country').value, 'US');
    assert.equal(e.field('phone_prefix').value, '+1');
    assert.equal(e.countryInput().getAttribute('aria-expanded'), 'false');
    assert.equal(e.requests.some(request => request.method === 'POST'), false);
}));

test('unmatched searches, Escape, Tab and outside clicks preserve the selected country', async () => fixture({}, async e => {
    await e.add();
    await e.filterCountry('no-such-country');
    assert.ok(document.body.textContent.includes(e.current.address.noMatchingCountries));
    assert.equal(document.querySelectorAll('[role="option"]').length, 0);
    await e.key('Enter');
    assert.equal(e.field('country').value, 'US');
    await e.key('Escape');
    assert.equal(e.countryInput().value, 'United States');
    await e.filterCountry('Japan'); await e.key('Tab');
    assert.equal(e.countryInput().value, 'United States');
    await e.filterCountry('Japan');
    await React.act(async () => document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true })));
    assert.equal(document.querySelector('[role="listbox"]'), null);
    assert.equal(e.field('country').value, 'US');
    assert.equal(e.field('phone_prefix').value, '+1');
}));

test('reselecting US preserves the rest of the address', async () => fixture({}, async e => {
    await e.add();
    await e.fill('state', 'CA'); await e.fill('zip_code', '95131');
    await e.fill('country', 'US');
    assert.equal(e.field('state').value, 'CA');
    assert.equal(e.field('zip_code').value, '95131');
}));

test('recipient is required, preserves Unicode and enforces the 300-character limit', async () => fixture({}, async e => {
    await e.add();
    assert.equal(e.field('recipient_name').required, true);
    assert.equal(e.field('recipient_name').maxLength, 300);
    assert.equal(e.field('recipient_name').autocomplete, 'shipping name');
    await e.fill('country', 'US'); await e.fill('state', 'CA'); await e.fill('city', 'San Jose'); await e.fill('detail_address', 'Example address');
    await e.fill('zip_code', '95131'); await e.fill('phone', '4085550123');
    for (const value of ['  ', '名'.repeat(301)]) {
        await e.fill('recipient_name', value); await e.save();
        assert.equal(e.requests.some(request => request.method === 'POST'), false);
        assert.equal(e.field('recipient_name').getAttribute('aria-invalid'), 'true');
    }
    await e.fill('recipient_name', '  王小明 José O’Neil  '); await e.save();
    assert.equal(JSON.parse(e.requests.find(request => request.method === 'POST').body).recipient_name, '王小明 José O’Neil');
}));

test('an old address without a recipient requires correction before selection', async () => fixture({ selectable: true, addresses: [{ ...baseAddress, recipient_name: '', phone: '+1 2425550100' }] }, async e => {
    await e.click([...document.querySelectorAll('div')].find(element => element.textContent === baseAddress.detail_address));
    assert.equal(e.selected.length, 0);
    assert.equal(e.field('recipient_name').getAttribute('aria-invalid'), 'true');
    await e.fill('recipient_name', 'Recipient Example'); await e.save();
    await e.click([...document.querySelectorAll('div')].find(element => element.textContent === baseAddress.detail_address));
    assert.equal(e.selected[0].recipient_name, 'Recipient Example');
}));

test('AddressManager locks Save while in flight, surfaces non-JSON failures, scopes fetch with auth:required, and keeps Edit/Delete touch and keyboard visible', async () => {
    let resolveSave;
    await fixture({
        addresses: [baseAddress],
        onRequest: (url, init) => {
            if (init.method === 'POST') {
                return new Promise(resolve => { resolveSave = resolve; });
            }
        },
    }, async e => {
        const listReq = e.requests.find(r => r.url === '/api/addresses' && !r.method);
        assert.equal(listReq.auth, 'required');
        assert.ok(listReq.signal);

        const editBtn = e.button(e.current.address.editAddress);
        const actionWrapper = editBtn.parentElement;
        assert.match(actionWrapper.className, /opacity-100/);
        assert.match(actionWrapper.className, /sm:group-focus-within:opacity-100/);

        await e.add();
        await e.fill('country', 'US'); await e.fill('state', 'CA'); await e.fill('city', 'San Jose');
        await e.fill('detail_address', '500 Market St'); await e.fill('zip_code', '95131'); await e.fill('phone', '4085550123');

        const saveBtn = e.button(e.current.address.save);
        await React.act(async () => {
            saveBtn.click();
            saveBtn.click();
        });
        assert.equal(e.requests.filter(r => r.method === 'POST').length, 1);
        assert.equal(saveBtn.disabled, true);

        await React.act(async () => {
            resolveSave({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } });
        });
        assert.equal(saveBtn.disabled, false);
        const alertEl = document.querySelector('form [role="alert"]');
        assert.ok(alertEl);
        assert.equal(alertEl.textContent, e.current.address.saveFailed);
    });
});

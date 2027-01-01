const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const compiled = build({
    stdin: { contents: `export { createElement } from 'react';
        export { renderToStaticMarkup } from 'react-dom/server';
        export { MemoryRouter } from 'react-router-dom';
        export { TermsOfServicePage } from './src/pages/TermsOfServicePage';
        export { PrivacyPolicyPage } from './src/pages/PrivacyPolicyPage';
        export { PetPolicyNotice } from './src/pages/petLibrary/PetPolicyNotice';
        export { ShippingRefundPolicyPage } from './src/pages/ShippingRefundPolicyPage';
        export { PublicPage } from './src/pages/PublicPage';
        export { Footer } from './src/components/Footer';
        export { default as en } from './src/constants/locales/en';
        export { default as zh } from './src/constants/locales/zh-hans';
        export { FIGURE_PRINT_TERMS } from './src/constants/figurePrintTerms';`,
        resolveDir: root, loader: 'tsx' },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
}).then(result => {
    const module = { exports: {} };
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
    return module.exports;
});

for (const [lang, pick] of [['en', m => m.en], ['zh', m => m.zh]]) {
    test(`${lang}: pet notices lead to the photo privacy and publication terms`, async () => {
        const m = await compiled;
        const current = pick(m);
        const notice = m.renderToStaticMarkup(m.createElement(m.PetPolicyNotice, { current, message: current.petLibrary.publishNotice }));
        assert.ok(notice.includes(current.petLibrary.publishNotice));
        for (const [path, page, policy] of [['tos', m.TermsOfServicePage, current.termsOfService],
            ['privacy', m.PrivacyPolicyPage, current.privacyPolicy]]) {
            const url = '/skin/' + path + '#pets';
            assert.ok(notice.includes(`href="${url}"`));
            const html = m.renderToStaticMarkup(m.createElement(m.MemoryRouter, { initialEntries: [url] },
                m.createElement(page, { current })));
            assert.equal(html.split('id="pets"').length, 2);
            const section = policy.sections.find(item => item.anchor === 'pets');
            assert.ok(html.includes(section.title));
            const general = policy.sections.find(item => item.title.startsWith(path === 'tos' ? '7. ' : '5. '));
            assert.match(general.content, lang === 'en' ? /public skin reference images?.*model training|public reference image for model training/ : /参考图.*用于模型训练/);
            assert.doesNotMatch(section.content, /authorize only public display|do not use pet photos for model training|授权仅限于公开展示。|不会将宠物照片用于模型训练/i);
            if (path === 'tos') {
                assert.match(section.content, lang === 'en' ? /authorize EntropyDrop.*public pet design.*public reference image.*model training/ : /授权 EntropyDrop.*宠物造型.*公开参考图.*模型训练/);
                assert.match(section.content, lang === 'en' ? /limited to public display and model training/ : /授权仅限于公开展示和模型训练/);
                assert.match(general.content, lang === 'en' ? /skin’s CC BY-NC 4\.0 license does not cover the reference image/ : /皮肤的 CC BY-NC 4\.0 许可不适用于参考图/);
                assert.match(section.content, lang === 'en' ? /automatically saved to My pets/ : /自动保存到「我的宠物」/);
                assert.match(section.content, lang === 'en' ? /Generate & publish/ : /生成并公开/);
                assert.match(section.content, lang === 'en' ? /do not apply to the photo/ : /不适用于照片/);
                assert.match(section.content, lang === 'en' ? /commercial license does not transfer/ : /商用许可不会转移/);
            } else {
                const scope = section.content.split('\n\n')[0];
                assert.match(general.content, lang === 'en' ? /private reference images, private pets and personal generation histories from model training/ : /私密参考图、私密宠物和个人生成记录不会用于模型训练/);
                assert.match(section.content, lang === 'en' ? /With your permission.*public pet designs.*reference images.*model training/ : /确认授权后.*宠物造型.*参考图训练模型/);
                assert.match(section.content, lang === 'en' ? /delete a pet.*new training runs/ : /删除宠物后.*新的训练任务/);
                assert.match(scope, lang === 'en' ? /Anyone can view a public pet’s saved reference image.*without signing in/ : /任何人无需登录即可.*公开宠物.*参考图/);
                assert.match(scope, lang === 'en' ? /Only you can view a private pet’s reference image/ : /私密宠物的参考图仅您可见/);
                assert.match(scope, lang === 'en' ? /Only you can view your generation history/ : /生成历史仅您可见/);
                assert.match(section.content, lang === 'en' ? /Exports exclude reference photos/ : /导出内容不含参考照片/);
                assert.match(section.content, lang === 'en' ? /Unclaimed copies expire after 15 minutes/ : /未领取的副本会在 15 分钟后过期/);
                assert.match(section.content, lang === 'en' ? /remove the result from your generation history.*prevent duplicate charges/ : /从生成历史中移除对应结果.*避免重复扣费/);
            }
            assert.doesNotMatch(section.content, /earlier preview-only|regardless of when the pet was created|旧版预览|无论宠物何时生成/);
        }
    });

    test(`${lang}: the Terms of Service contain the 3D printing section without a separate agreement step`, async () => {
        const m = await compiled; const current = pick(m);
        const html = m.renderToStaticMarkup(m.createElement(m.MemoryRouter, { initialEntries: ['/skin/tos'] },
            m.createElement(m.TermsOfServicePage, { current })));
        assert.ok(html.includes(`id="${m.FIGURE_PRINT_TERMS.anchor}"`));
        assert.ok(html.includes(current.figurePrintTerms.sectionTitle));
        for (const section of current.figurePrintTerms.sections) assert.ok(html.includes(section.title));
        assert.equal(html.includes('type="checkbox"'), false);
        const license = current.termsOfService.sections.find(section => /^6\./.test(section.title));
        assert.match(license.content, lang === 'en' ? /digital commercial license/ : /数字商用许可/);
        assert.match(current.figurePrintTerms.sections[1].content, lang === 'en' ? /digital commercial license/ : /数字商用许可/);
    });
}

test('the old standalone terms URL stays routed and redirects to the Terms of Service section', () => {
    const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    assert.match(app, /<Route path=\{FIGURE_PRINT_TERMS\.legacyPath\} element=\{<FigurePrintTermsPage \/>\} \/>/);
    const redirect = fs.readFileSync(path.join(root, 'src/pages/FigurePrintTermsPage.tsx'), 'utf8');
    assert.match(redirect, /<Navigate to=\{FIGURE_PRINT_TERMS\.path\} replace \/>/);
});

for (const [lang, pick] of [['en', m => m.en], ['zh', m => m.zh]]) {
    test(`${lang}: the shipping, returns and refunds policy covers Stripe and DDP delivery without PayPal`, async () => {
        const m = await compiled; const current = pick(m);
        const html = m.renderToStaticMarkup(m.createElement(m.MemoryRouter, { initialEntries: ['/skin/refund-policy'] },
            m.createElement(m.ShippingRefundPolicyPage, { current })));
        const policy = current.shippingRefundPolicy;
        assert.equal(policy.sections.length, 11);
        for (const section of policy.sections) assert.ok(html.includes(section.title));
        const text = policy.sections.map(section => section.content).join('\n');
        for (const required of ['support@entropydrop.com', 'USD', '14', 'Stripe', 'DDP']) {
            assert.ok(text.includes(required), required);
        }
        assert.equal(text.includes('PayPal'), false);
        assert.match(text, lang === 'en' ? /Shanghai, China/ : /中国上海/);
        assert.doesNotMatch(text, /only to the United States|US shipping address|仅配送至美国|美国收货地址|DAP|DDU/);
        assert.match(policy.sections.at(-1).content, /Wyoming|怀俄明/);
    });

    test(`${lang}: the Terms of Service point to the policy and no longer assume a checkout confirmation`, async () => {
        const m = await compiled; const current = pick(m);
        const tos = current.termsOfService.sections.map(section => section.content).join('\n');
        assert.ok(tos.includes('entropydrop.com/skin/refund-policy'));
        assert.doesNotMatch(tos, /separately confirmed by you|由您单独确认|七日无理由|PayPal/);
        assert.match(current.termsOfService.sections.find(section => /^12\./.test(section.title)).content, /Stripe/);
        const privacy = current.privacyPolicy.sections.map(section => section.content).join('\n');
        assert.match(privacy, /Stripe/);
        assert.doesNotMatch(privacy, /PayPal/);
        assert.match(privacy, lang === 'en' ? /do not receive or store full card numbers/ : /不接收也不保存完整银行卡号/);
        assert.doesNotMatch(privacy, lang === 'en' ? /download agreement records/ : /下载协议历史记录/);
        assert.ok(current.figurePrint.commissionOrder.policyNote && current.figurePrint.commissionOrder.policyLink);
    });
}

test('the policy page is routed, linked from the footer and the checkout dialog, and shown as a policy page', () => {
    const read = file => fs.readFileSync(path.join(root, file), 'utf8');
    const app = read('src/App.tsx');
    assert.match(app, /<Route path="\/skin\/refund-policy" element=\{<ShippingRefundPolicyPage /);
    assert.match(app, /\['\/skin\/privacy', '\/skin\/tos', '\/skin\/refund-policy'/);
    assert.match(read('src/components/Footer.tsx'), /to="\/skin\/refund-policy"[\s\S]*data\.links\.refundPolicy/);
    assert.match(read('src/pages/figure/print/FigureCommissionDialog.tsx'), /href="\/skin\/refund-policy"/);
    for (const file of ['src/components/Footer.tsx', 'src/pages/PrivacyPolicyPage.tsx', 'src/pages/TermsOfServicePage.tsx', 'src/pages/ShippingRefundPolicyPage.tsx']) {
        assert.match(read(file), /EntropyDrop LLC/, file);
    }
});

test('supported delivery destinations and shipping details are handled by Stripe Checkout', async () => {
    const m = await compiled;
    assert.match(m.en.figurePrint.commissionOrder.shippingAtCheckout, /supported destination.*Stripe.*shipping address.*phone number/);
    assert.match(m.zh.figurePrint.commissionOrder.shippingAtCheckout, /Stripe.*目的地.*收货地址.*联系电话/);
    assert.ok(m.en.shippingRefundPolicy.sections.some(section => /Stripe Checkout/i.test(section.content)));
    assert.ok(m.en.privacyPolicy.sections.some(section => /shipping address.*Stripe Checkout.*with the order/.test(section.content)));
});

for (const [lang, pick] of [['en', m => m.en], ['zh', m => m.zh]]) {
    test(`${lang}: the Minecraft disclaimer appears in the footer and policies but is omitted from physical checkout`, async () => {
        const m = await compiled; const current = pick(m);
        const disclaimer = lang === 'en' ? /NOT AN OFFICIAL MINECRAFT PRODUCT\. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT\./ : /非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。/;
        const section = (title) => current.termsOfService.sections.find(item => title.test(item.title)).content;
        for (const text of [current.home.footer.disclaimer, current.figurePrint.commissionOrder.disclaimer,
            section(/^1\./), section(/^11\./), current.shippingRefundPolicy.sections.at(-1).content]) assert.match(text, disclaimer);
        assert.match(section(/^11\./), lang === 'en' ? /seller and manufacturer/ : /销售方和制造方/);
        assert.match(section(/^11\./), lang === 'en' ? /original works or works you are authorized to use\. EntropyDrop does not provide official Minecraft characters/ : /原创作品或您有权使用的作品制作。EntropyDrop 不提供官方 Minecraft 角色/);
        assert.doesNotMatch(current.figurePrint.commissionOrder.disclaimer + current.figurePrint.commissionOrder.policyNote, /official Minecraft characters|官方 Minecraft 角色/);
        const read = file => fs.readFileSync(path.join(root, file), 'utf8');
        assert.match(read('src/components/Footer.tsx'), /data\.disclaimer/);
        assert.doesNotMatch(read('src/pages/PublicPage.tsx') + JSON.stringify(current.public_page.introduction), /disclaimer|MINECRAFT|Minecraft|Mojang/);
        assert.doesNotMatch(read('src/pages/figure/print/FigureCommissionDialog.tsx'), /t\.disclaimer/);
    });

    test(`${lang}: creator referrals are retired and ToS specifies Wyoming governing law, Sheridan venue, and USD liability cap`, async () => {
        const m = await compiled; const current = pick(m);
        const section = (title) => current.termsOfService.sections.find(item => title.test(item.title));
        const sec5 = section(/^5\./);
        assert.doesNotMatch(sec5.title + sec5.content, /Creator Earnings|创作者佣金|promo code|优惠码/i);
        assert.match(sec5.content, lang === 'en' ? /Unused Credits do not expire[\s\S]*Section 16[\s\S]*Section 5/ : /未使用的积分永久有效（不设到期日），随账号存续保留[\s\S]*第 16 条[\s\S]*第 5 条/);
        const refund3 = current.shippingRefundPolicy.sections.find(item => /^3\./.test(item.title));
        assert.match(refund3.content, lang === 'en' ? /Unused Credits do not expire[\s\S]*Section 16[\s\S]*Section 5[\s\S]*Section 8/ : /未使用的积分永久有效（不设到期日），随账号存续保留[\s\S]*第 16 条[\s\S]*第 5 条[\s\S]*第 8 条/);
        assert.match(section(/^15\./).content, /100\.00 USD/);
        assert.match(section(/^17\./).content, /Wyoming|怀俄明/);
        assert.match(section(/^17\./).content, /Sheridan|谢里登/);
        const privacy = current.privacyPolicy.sections.map(item => item.content).join('\n');
        assert.doesNotMatch(privacy, /Creator program|创作者计划|PayPal/);
    });

    test(`${lang}: the public about page and legal contact blocks list the registered address and city-level operations`, async () => {
        const m = await compiled; const current = pick(m);
        const registeredAddress = '30 N Gould St Ste N, Sheridan, WY 82801, USA';
        const operations = lang === 'en' ? 'Shanghai, China' : '中国上海';
        const html = m.renderToStaticMarkup(m.createElement(m.MemoryRouter, { initialEntries: ['/public'] },
            m.createElement(m.PublicPage, { current })));
        assert.ok(html.includes(registeredAddress));
        assert.ok(html.includes(operations));
        assert.ok(html.includes('support@entropydrop.com'));
        for (const contactText of [
            current.termsOfService.sections.at(-1).content,
            current.privacyPolicy.sections.at(-1).content,
            current.shippingRefundPolicy.sections.at(-1).content,
        ]) {
            assert.ok(contactText.includes(registeredAddress), contactText);
            assert.ok(contactText.includes(operations), contactText);
        }
        const footerHtml = m.renderToStaticMarkup(m.createElement(m.MemoryRouter, { initialEntries: ['/'] },
            m.createElement(m.Footer, { current })));
        assert.ok(footerHtml.includes('(Wyoming, USA)'));
        assert.ok(footerHtml.includes(registeredAddress));
        assert.equal(footerHtml.includes(operations), false);
    });
}

test('CreditsPage exposes only fixed Credit Packs with explicit label/id pairs and FigureCommissionDialog is USD-only', () => {
    const creditsSrc = fs.readFileSync(path.join(root, 'src/pages/CreditsPage.tsx'), 'utf8');
    const products = fs.readFileSync(path.join(root, 'src/constants/products.ts'), 'utf8');
    assert.match(creditsSrc, /import \{[^}]*CREDIT_PACKS[^}]*\} from '..\/constants\/products'/);
    assert.match(creditsSrc, /CREDIT_PACKS\.map/);
    assert.match(products, /CREDIT_PACKS\s*=\s*\[5,\s*10,\s*20,\s*50\]/);
    assert.equal(creditsSrc.includes('custom_amount'), false);
    assert.equal(creditsSrc.includes('MAX_PURCHASE_AMOUNT'), false);
    assert.match(creditsSrc, /htmlFor=\{inputId\}/);
    assert.match(creditsSrc, /id=\{inputId\}/);

    const commissionSrc = fs.readFileSync(path.join(root, 'src/pages/figure/print/FigureCommissionDialog.tsx'), 'utf8');
    assert.equal(commissionSrc.includes('payWithCredits'), false);
    assert.equal(commissionSrc.includes('redeemBuyNow'), false);
    assert.equal(commissionSrc.includes("paymentMethod"), false);
});

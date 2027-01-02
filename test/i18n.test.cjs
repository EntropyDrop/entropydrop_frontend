const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const EXPECTED_LANGS = ['zh-hans', 'zh-hant', 'en', 'ja', 'ko', 'es', 'ru', 'fr', 'de'];

const compiled = build({
    stdin: {
        contents: `
            export { createElement } from 'react';
            export { renderToStaticMarkup } from 'react-dom/server';
            export { MemoryRouter } from 'react-router-dom';
            export * from './src/constants/lang';
            export { formatCreditAmount } from './src/utils/creditAmount';
            export { getProPackSavings, getProSavingsNote, getProUpsellText } from './src/utils/proSavings';
            export { FREE_LOGIN_CREDITS, PRO_CYCLE_CREDITS, PRO_CYCLE_DAYS } from './src/constants/products';
            export { PRIVACY_POLICY_VERSION, TERMS_OF_SERVICE_VERSION } from './src/constants/figurePrintTerms';
            export { publicInfo } from './scripts/public-info';
            export { getCountryName } from './src/constants/countries';
            export { Footer } from './src/components/Footer';
            export { default as en } from './src/constants/locales/en';
            export { default as zhHans } from './src/constants/locales/zh-hans';
            export { default as zhHant } from './src/constants/locales/zh-hant';
            export { default as ja } from './src/constants/locales/ja';
            export { default as ko } from './src/constants/locales/ko';
            export { default as es } from './src/constants/locales/es';
            export { default as ru } from './src/constants/locales/ru';
            export { default as fr } from './src/constants/locales/fr';
            export { default as de } from './src/constants/locales/de';
        `,
        resolveDir: root,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
}).then(result => {
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
    return mod.exports;
});

function placeholders(str) {
    return [...str.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m => m[0]).sort();
}

function compareLocale(enNode, targetNode, lang, trail = '', errors = []) {
    if (typeof enNode !== typeof targetNode) {
        errors.push(`${lang}:${trail} type mismatch (${typeof enNode} vs ${typeof targetNode})`);
        return errors;
    }
    if (typeof enNode === 'string') {
        if (enNode.length > 0 && targetNode.trim().length === 0 && !((lang === 'zh-hans' || lang === 'zh-hant') && trail === 'subtitle')) {
            errors.push(`${lang}:${trail} is empty`);
        }
        const enPh = placeholders(enNode);
        const targetPh = placeholders(targetNode);
        if (JSON.stringify(enPh) !== JSON.stringify(targetPh)) {
            errors.push(`${lang}:${trail} placeholder mismatch (expected ${enPh.join(',')}, got ${targetPh.join(',')})`);
        }
        return errors;
    }
    if (Array.isArray(enNode)) {
        if (!Array.isArray(targetNode)) {
            errors.push(`${lang}:${trail} expected array`);
            return errors;
        }
        if (enNode.length !== targetNode.length) {
            errors.push(`${lang}:${trail} array length mismatch (${enNode.length} vs ${targetNode.length})`);
        }
        const len = Math.min(enNode.length, targetNode.length);
        for (let i = 0; i < len; i++) {
            compareLocale(enNode[i], targetNode[i], lang, `${trail}[${i}]`, errors);
        }
        return errors;
    }
    if (enNode && typeof enNode === 'object') {
        const enKeys = Object.keys(enNode);
        const targetKeys = Object.keys(targetNode);
        for (const key of enKeys) {
            if (!(key in targetNode)) errors.push(`${lang}:${trail ? `${trail}.` : ''}${key} missing`);
        }
        for (const key of targetKeys) {
            if (!(key in enNode)) errors.push(`${lang}:${trail ? `${trail}.` : ''}${key} extra`);
        }
        for (const key of enKeys) {
            if (key in targetNode) {
                compareLocale(enNode[key], targetNode[key], lang, trail ? `${trail}.${key}` : key, errors);
            }
        }
    }
    return errors;
}

test('SUPPORTED_LANGUAGES exposes all 9 languages with labels and locale mappers', async () => {
    const m = await compiled;
    assert.deepEqual([...m.SUPPORTED_LANGUAGES], EXPECTED_LANGS);
    assert.deepEqual(m.LANGUAGE_LABELS, {
        'zh-hans': '简体中文',
        'zh-hant': '繁體中文',
        en: 'English',
        ja: '日本語',
        ko: '한국어',
        es: 'Español',
        ru: 'Русский',
        fr: 'Français',
        de: 'Deutsch',
    });
    assert.equal(m.getHtmlLang('zh-hans'), 'zh-Hans');
    assert.equal(m.getHtmlLang('zh-hant'), 'zh-Hant');
    assert.equal(m.getHtmlLang('ja'), 'ja');
    assert.equal(m.getHtmlLang('ko'), 'ko');
    assert.equal(m.getHtmlLang('es'), 'es');
    assert.equal(m.getHtmlLang('ru'), 'ru');
    assert.equal(m.getHtmlLang('fr'), 'fr');
    assert.equal(m.getHtmlLang('de'), 'de');
    assert.equal(m.getGoogleSignInLocale('zh-hans'), 'zh-CN');
    assert.equal(m.getGoogleSignInLocale('zh-hant'), 'zh-TW');
    assert.equal(m.getGoogleSignInLocale('ja'), 'ja');
    assert.equal(m.getGoogleSignInLocale('ru'), 'ru');
    assert.equal(m.getPdfLang('zh-hans'), 'zh-CN');
    assert.equal(m.getPdfLang('zh-hant'), 'zh-TW');
    assert.equal(m.getPdfLang('en'), 'en-US');
    for (const lang of ['ja', 'ko', 'es', 'ru', 'fr', 'de']) {
        assert.equal(m.getPdfLang(lang), lang);
    }
});

test('matchLangTag resolves regional tags accurately without matching unrelated ISO-639-3 codes', async () => {
    const m = await compiled;
    const cases = [
        ['zh', 'zh-hans'],
        ['zh-CN', 'zh-hans'],
        ['zh-SG', 'zh-hans'],
        ['zh-Hans-SG', 'zh-hans'],
        ['zh-TW', 'zh-hant'],
        ['zh-HK', 'zh-hant'],
        ['zh-MO', 'zh-hant'],
        ['zh-Hant', 'zh-hant'],
        ['zh-Hant-TW', 'zh-hant'],
        ['zh-Hant-HK', 'zh-hant'],
        ['ja', 'ja'],
        ['ja-JP', 'ja'],
        ['ko', 'ko'],
        ['ko-KR', 'ko'],
        ['es', 'es'],
        ['es-MX', 'es'],
        ['es-419', 'es'],
        ['ru', 'ru'],
        ['ru-RU', 'ru'],
        ['fr', 'fr'],
        ['fr-CA', 'fr'],
        ['de', 'de'],
        ['de-AT', 'de'],
        ['en-GB', 'en'],
        ['pt-BR', null],
        ['jam', null],
        ['run', null],
        ['kon', null],
        ['esu', null],
        ['', null],
    ];
    for (const [input, expected] of cases) {
        assert.equal(m.matchLangTag(input), expected, `matchLangTag(${JSON.stringify(input)})`);
    }
});

test('loadLangData dynamically resolves all 9 locales with full schema, placeholder, and compliance parity', async () => {
    const m = await compiled;
    const locales = {
        'zh-hans': m.zhHans,
        'zh-hant': m.zhHant,
        en: m.en,
        ja: m.ja,
        ko: m.ko,
        es: m.es,
        ru: m.ru,
        fr: m.fr,
        de: m.de,
    };

    for (const lang of EXPECTED_LANGS) {
        const loaded = await m.loadLangData(lang);
        assert.equal(loaded.lang, lang);
        assert.equal(loaded.title, 'EntropyDrop');
        assert.equal(loaded.fontClass, 'font-pixel-hans');

        const errors = compareLocale(m.en, locales[lang], lang);
        assert.deepEqual(errors, [], `Schema/placeholder errors in ${lang}:\n${errors.slice(0, 20).join('\n')}`);

        assert.equal(loaded.address, undefined, lang);
        assert.doesNotMatch(loaded.figurePrint.emptyPricingSpecs,
            /工具|ツール|조립 도구|assembly tools|Montagewerkzeug|herramientas de ensamblaje|outils de montage|инструменты для сборки/i, lang);
        const commission = loaded.figurePrint.commissionOrder;
        assert.match(commission.shippingAtCheckout, /Stripe/, lang);
        assert.match(commission.ddpBadge, /DDP/, lang);
        assert.match(loaded.orders.receipt.ddpNote, /DDP|Delivered Duty Paid/, lang);
        for (const line of [commission.ddpBadge, commission.shipping, commission.shippingAtCheckout,
            commission.deliveryTime, loaded.figureShipping.hint, loaded.figureShipping.fee, loaded.orders.receipt.ddpNote]) {
            assert.doesNotMatch(line, /\bUS\b|美国|美國|米国|アメリカ|미국|Estados Unidos|США|États-Unis|USA/, lang);
        }
        assert.match(loaded.orders.awaitingAddress, /support@entropydrop\.com/, lang);
        assert.match(loaded.figureManagement.awaitingAddress, /Stripe/, lang);

        // Legal & contact invariants
        const regAddr = '30 N Gould St Ste N, Sheridan, WY 82801, USA';
        assert.equal(loaded.public_page.introduction.registeredAddress, regAddr);
        assert.equal(loaded.home.footer.contact.registeredAddress, regAddr);
        assert.equal(loaded.home.footer.contact.jurisdiction, 'Wyoming, USA');
        assert.equal(loaded.home.footer.contact.emailAddress, 'support@entropydrop.com');
        assert.equal(loaded.public_page.introduction.supportEmail, 'support@entropydrop.com');
        assert.equal(loaded.space_page.title, 'EntropyDrop Space');
        assert.equal(loaded.pet.title, 'EntropyDrop Pets', lang);
        assert.equal(loaded.petApps.title, loaded.pet.title, lang);
        assert.doesNotMatch(
            loaded.petApps.codexName,
            /Codex Pets|Codex 宠物|Codex 寵物|Codex-Haustiere|Codex ペット|Codex 펫|Mascotas de Codex|Animaux Codex|Питомцы Codex/i,
            `${lang}: petApps.codexName must use the Export for Codex label`,
        );
        assert.match(loaded.petApps.codexName, /Codex/, lang);
        assert.doesNotMatch(JSON.stringify(loaded.petApps), /V[23]|\{version\}/i, lang);
        assert.match(loaded.petApps.codexChatPrompt, /\{size\}/, lang);
        if (lang === 'en') assert.equal(loaded.petApps.codexName, 'Export for Codex');
        assert.equal(loaded.nav.pet, 'Pets', lang);
        assert.equal(loaded.home.carousels.hero.pet.badge, 'Pets', lang);
        assert.ok(loaded.pet.files.invalidFile.includes(loaded.pet.title), lang);
        assert.notEqual(loaded.pet.seo.dogTitle, loaded.pet.seo.catTitle, lang);
        assert.equal(loaded.pro.perks.free.price, '0');
        assert.equal(loaded.pro.perks.pro_plus.price, '8');
        assert.equal(loaded.pro.perks.pro_max.price, '20');
        assert.equal(loaded.pro.perks.free.figureRedeem, '');
        assert.equal(loaded.pro.perks.pro_plus.figureRedeem, '');
        assert.equal(loaded.pro.perks.pro_max.figureRedeem, '');
        assert.doesNotMatch(loaded.pro.billingFootnote, /\$1\.00\s*=\s*10/, `${lang}: billingFootnote must not show exchange rate`);
        assert.doesNotMatch(loaded.credits.exchangeRateHint, /\$1\.00\s*=\s*10/, `${lang}: exchangeRateHint must not show exchange rate`);
        const legalText = [
            ...loaded.termsOfService.sections,
            ...loaded.privacyPolicy.sections,
            ...loaded.shippingRefundPolicy.sections,
        ].map(s => `${s.title}\n${s.content}`).join('\n');
        assert.doesNotMatch(
            legalText,
            /Space marketplace|virtual item|资源市场|虚拟物品|資源市場|虛擬物品|マーケットプレイス|バーチャルアイテム|마켓플레이스|가상 아이템|mercado de Space|artículos virtuales|маркетплейс|виртуальн\w+ предмет|place de marché|objets virtuels|Marktplatz|virtuelle Gegenstände/i,
            `${lang}: legal policies must not reference unreleased Space marketplace or virtual items`,
        );
        assert.doesNotMatch(
            JSON.stringify(loaded.space_page),
            /\bmarket(?:place)?\b|市场|市場|マーケット|마켓|\bmarkt(?:platz)?\b|маркет|marché|\bmercado\b/i,
            `${lang}: space_page must use non-commercial library sharing terms instead of market/marketplace`,
        );

        // Roadmap statuses match activeStatuses / developmentStatuses
        const activeStatuses = loaded.public_page.roadmap.activeStatuses;
        const devStatuses = loaded.public_page.roadmap.developmentStatuses;
        assert.equal(activeStatuses.length, 2, `${lang}: activeStatuses length`);
        assert.equal(devStatuses.length, 2, `${lang}: developmentStatuses length`);
        assert.ok(activeStatuses.includes(loaded.public_page.roadmap.modules[0].items[0].status), `${lang}: active status match`);
        assert.ok(devStatuses.includes(loaded.public_page.roadmap.modules[0].items[2].status), `${lang}: dev status match`);

        // Locate numbered sections by heading so a subsection cannot shift unrelated checks.
        const terms = number => loaded.termsOfService.sections.find(s => s.title.startsWith(number + '. ')).content;
        const privacy = number => loaded.privacyPolicy.sections.find(s => s.title.startsWith(number + '. ')).content;
        // Mojang / compliance invariants
        const serialized = JSON.stringify(loaded);
        assert.doesNotMatch(serialized, /minefigure/i, `${lang}: must not mention MineFigure`);
        assert.doesNotMatch(serialized, /PayPal/, `${lang}: must not mention PayPal`);
        assert.doesNotMatch(serialized, /€/, `${lang}: must not use Euro sign`);
        assert.doesNotMatch(
            JSON.stringify(loaded.public_page.introduction),
            /disclaimer|MINECRAFT|Minecraft|Mojang/,
            `${lang}: introduction must not contain Minecraft/Mojang/disclaimer`,
        );
        for (const text of [
            loaded.home.footer.disclaimer,
            loaded.figurePrint.commissionOrder.disclaimer,
            terms(1),
            terms(11),
            loaded.shippingRefundPolicy.sections[10].content,
        ]) {
            assert.match(text, /Minecraft/i, `${lang}: disclaimer must mention Minecraft`);
            assert.match(text, /Mojang/i, `${lang}: disclaimer must mention Mojang`);
            assert.match(text, /Microsoft/i, `${lang}: disclaimer must mention Microsoft`);
        }

        // Legal section details
        assert.match(terms(15), /100\.00 USD/);
        assert.match(terms(17), /Wyoming|怀俄明|懷俄明|ワイオミング|와이오밍|Вайоминг/);
        assert.match(terms(17), /Sheridan|谢里登|謝里登|シェリダン|셰리던|Шеридан/);
        assert.ok(terms(5).includes('entropydrop.com/skin/refund-policy'));
        assert.ok(loaded.shippingRefundPolicy.sections[10].content.includes(regAddr));
        assert.ok(terms(17).includes(regAddr));
        assert.ok(privacy(13).includes(regAddr));
        assert.match(terms(7), /7\.1/, lang);
        assert.match(privacy(5), /5\.1/, lang);
        const petTerms = loaded.termsOfService.sections.find(s => s.anchor === 'pets');
        const petPrivacy = loaded.privacyPolicy.sections.find(s => s.anchor === 'pets');
        assert.match(petTerms.title, /^7\.1 /, lang);
        assert.match(petPrivacy.title, /^5\.1 /, lang);
        assert.equal(loaded.termsOfService.lastUpdated, m.TERMS_OF_SERVICE_VERSION, lang);
        assert.equal(loaded.privacyPolicy.lastUpdated, m.PRIVACY_POLICY_VERSION, lang);
        const analysis = privacy(6);
        for (const token of ['Umami', 'sessionStorage', 'UTC', 'D1', 'D7', 'GPC', 'DNT', 'umami.disabled', 'localStorage']) {
            assert.ok(analysis.includes(token), `${lang} privacy section 6 should explain ${token}`);
        }
        // A privacy header excludes the IP, while the browser-only setting controls browser reports.
        const signupNotice = analysis.slice(analysis.indexOf('umami.disabled') + 'umami.disabled'.length);
        for (const token of ['DNT', 'Sec-GPC', 'umami.disabled', 'UTC+8', 'HMAC', 'Umami']) {
            assert.ok(signupNotice.includes(token), `${lang} privacy section 6 must cover ${token} in the signup notice`);
        }
        assert.match(signupNotice, /IP unknown|IP 未知|IP 不明|IP 미상|IP desconocida|IP неизвестен|IP inconnue|IP unbekannt/, lang);
        assert.match(analysis, /order numbers|订单号|訂單編號|注文番号|주문 번호|números de pedido|номера заказов|numéros de commande|Bestellnummern/, lang);
        assert.match(analysis, /Deleting your account|删除账号|刪除帳號|アカウントを削除|계정을 삭제|eliminar la cuenta|удалении аккаунта|suppression du compte|Löschung Ihres Kontos/, lang);
        const publishAction = loaded.pet.fromPhoto.generatePublic.split(' · ')[0];
        assert.ok(petTerms.content.includes(publishAction), lang + ' ' + publishAction);
        assert.match(petPrivacy.content.split('\n\n')[0], /CC BY-NC 4\.0/, lang);
        assert.match(petPrivacy.content, /Codex.*ZIP.*PNG.*10/, lang);
        for (const token of ['Pro', 'CC BY-NC 4.0']) assert.ok(petTerms.content.includes(token), lang);
        for (const token of ['15', 'localStorage', 'sessionStorage', 'Space']) assert.ok(petPrivacy.content.includes(token), lang);
        assert.match(loaded.petLibrary.publishNotice, /CC BY-NC 4\.0/, lang);
    }
});

test('public training disclosures reach both generation flows, workshop, credits and policies in all locales', async () => {
    const m = await compiled;
    const training = {
        'zh-hans': /模型训练|训练模型/, 'zh-hant': /模型訓練|訓練模型/,
        en: /model training|train models/, ja: /モデルの学習/, ko: /모델 학습/,
        es: /entrenar modelos/, ru: /обучения моделей/, fr: /entraîner (ses|des) modèles/, de: /Modelltraining/,
    };
    for (const lang of EXPECTED_LANGS) {
        const { generate, petLibrary, skinLicense, credits, termsOfService, privacyPolicy } = await m.loadLangData(lang);
        const petTerms = termsOfService.sections.find(s => s.anchor === 'pets').content;
        const petPrivacy = privacyPolicy.sections.find(s => s.anchor === 'pets').content;
        const skinTerms = termsOfService.sections.find(s => s.title.startsWith('7. ')).content;
        const privacy = privacyPolicy.sections.find(s => s.title.startsWith('5. ')).content;
        for (const message of [generate.visibilityHelp,
            petLibrary.publishNotice, petLibrary.photoVisibility,
            skinLicense.referenceConsent, credits.privateGenerationNotice, petPrivacy, petTerms, skinTerms, privacy]) {
            assert.match(message, training[lang], lang + ' ' + message);
        }
        assert.match(generate.visibilityHelp, /EntropyDrop/, lang);
        assert.match(generate.licensePublicNotice, /CC BY-NC 4\.0/, lang);
        assert.ok(generate.btnGeneratePublic && generate.btnGeneratePublic !== generate.btnStart, lang);
        assert.match(petLibrary.publishNotice, /EntropyDrop/, lang);
        assert.match(petLibrary.publishNotice, /CC BY-NC 4\.0/, lang);
    }
});

test('all locales use one credit name and the same scope on the store, terms and refund page', async () => {
    const m = await compiled;
    const labels = {
        en: ['Credits', 'Credit Packs'], 'zh-hans': ['积分', '积分包'], 'zh-hant': ['積分', '積分包'],
        ja: ['クレジット', 'クレジットパック'], ko: ['크레딧', '크레딧 팩'], de: ['Credits', 'Credit-Pakete'],
        es: ['Créditos', 'Paquetes de créditos'], fr: ['Crédits', 'Packs de crédits'], ru: ['Кредиты', 'Пакеты кредитов'],
    };
    for (const lang of EXPECTED_LANGS) {
        const data = await m.loadLangData(lang);
        const { credits, user, orders, termsOfService, shippingRefundPolicy } = data;
        const [unit, packs] = labels[lang];
        assert.equal(user.credits, unit, lang);
        assert.equal(credits.topUpTitle, packs, lang);
        assert.equal(credits.tabTopUp, packs, lang);
        assert.equal(credits.creditsFor, orders.purchasedCredits, lang);
        assert.match(credits.actionSpaceHosting, /Space/, lang);
        const scope = credits.purchasePolicyNotice.split(/[。.]/)[0];
        assert.match(scope, /EntropyDrop/, lang);
        assert.ok(termsOfService.sections.some(section => section.content.includes(scope)), lang);
        assert.ok(shippingRefundPolicy.sections.some(section => section.content.includes(scope)), lang);
        assert.doesNotMatch(JSON.stringify(data), /AI[ -]?(?:Credits?|Generation Packs?|クレジット|크레딧)|算力包|KI-Generierungspaket|パック生成|AI 생성 팩/i, lang);
    }
    for (const [lang, amount, expected] of [
        ['en', 1, '1 Credit'], ['en', 10, '10 Credits'], ['en', 0, '0 Credits'],
        ['ru', 21, '21 кредит'], ['ru', 22, '22 кредита'], ['ru', 11, '11 кредитов'],
        ['fr', 1, '1 crédit'], ['es', 1, '1 crédito'], ['zh-hans', 1, '1 积分'],
    ]) {
        assert.equal(m.formatCreditAmount(await m.loadLangData(lang), amount), expected);
    }
});

test('all locales state in checkout, ToS §5, and Refund Policy §3 that unused Credits do not expire', async () => {
    const m = await compiled;
    const noExpiry = {
        en: /do not expire/i,
        'zh-hans': /永久有效.*不设到期日/,
        'zh-hant': /永久有效.*不設到期日/,
        ja: /有効期限はなく/,
        ko: /만료일이 없으며|만료되지 않으며/,
        es: /no caducan/i,
        ru: /не имеют срока действия|не сгорают/i,
        fr: /n’expirent pas/i,
        de: /verfallen nicht/i,
    };
    const hedging = /no scheduled expiry|目前不设到期日|目前沒有到期日|現在は有効期限がありません|현재 만료일이 없습니다|actualmente no caducan|без установленного срока действия|sans date d’expiration prévue|derzeit ohne Ablaufdatum/i;
    for (const lang of EXPECTED_LANGS) {
        const data = await m.loadLangData(lang);
        const tos5 = data.termsOfService.sections.find(s => /^5\.\s/.test(s.title)).content;
        const refund3 = data.shippingRefundPolicy.sections.find(s => /^3\.\s/.test(s.title)).content;
        for (const [field, text] of [['packDelivery', data.checkout.packDelivery], ['tos5', tos5], ['refund3', refund3]]) {
            assert.match(text, noExpiry[lang], `${lang}:${field} must state unused Credits do not expire`);
            assert.doesNotMatch(text, hedging, `${lang}:${field} must not hedge permanent Credit validity`);
        }
        assert.match(tos5, /16/, `${lang}: ToS §5 must reference Section 16 for account deletion`);
        assert.match(refund3, /16/, `${lang}: Refund §3 must reference Section 16 for account deletion`);
        assert.match(refund3, /8/, `${lang}: Refund §3 must reference Section 8 for payment disputes/revocation`);
    }
});

test('all locales advertise the Android pet beta with 100 Credits and Discord or email signup', async () => {
    const m = await compiled;
    for (const lang of EXPECTED_LANGS) {
        const { credits } = await m.loadLangData(lang);
        assert.match(credits.earnAndroidBetaTitle, /Android/, lang);
        assert.match(credits.earnAndroidBetaDesc, /EntropyDrop Pets/, lang);
        assert.match(credits.earnAndroidBetaBtn, /Discord/, lang);
        assert.match(credits.earnAndroidBetaEmailSubject, /EntropyDrop Pets.*Android/, lang);
        assert.doesNotMatch(credits.earnAndroidBetaEmailSubject, /[\r\n]/, lang);
        assert.notEqual(credits.earnAndroidBetaEmailBtn, credits.earnAndroidBetaBtn, lang);
        for (const field of ['earnAndroidBetaReward', 'earnAndroidBetaDesc']) {
            assert.deepEqual(credits[field].match(/\d+/g), ['100'], `${lang} ${field}`);
        }
    }
});

test('all locales show 50–200 Credits for verified bugs and adopted suggestions', async () => {
    const m = await compiled;
    assert.equal(m.en.credits.earnFeedbackTitle, 'Suggestions');
    const adoption = {
        'zh-hans': /采纳/, 'zh-hant': /採納/, ja: /採用/, ko: /채택/,
        en: /adopt/i, es: /acepta/i, ru: /принят|примет/i, fr: /retenue|retient/i, de: /Annahme|annimmt/i,
    };
    for (const lang of EXPECTED_LANGS) {
        const { credits } = await m.loadLangData(lang);
        assert.match(credits.earnFeedbackReward, adoption[lang], lang);
        assert.match(credits.earnFeedbackDesc, adoption[lang], lang);
        for (const field of ['earnBugReward', 'earnBugDesc', 'earnFeedbackReward', 'earnFeedbackDesc']) {
            assert.deepEqual(credits[field].match(/\d+/g), ['50', '200'], `${lang} ${field}`);
        }
    }
});

test('all locales show Free sign-in credits and automatic Pro grants with fixed terms', async () => {
    const m = await compiled;
    for (const lang of EXPECTED_LANGS) {
        const { pro, credits, checkout } = await m.loadLangData(lang);
        assert.match(pro.billingFootnote, /31.*93.*372/s, lang);
        for (const [tier, grant] of [['free', '10'], ['pro_plus', '100'], ['pro_max', '300']]) {
            const perk = pro.perks[tier];
            assert.deepEqual(perk.totalCreditsValue.match(/\d+/g), [grant], lang + ' ' + tier);
            assert.deepEqual(perk.totalCreditsLabel.match(/\d+/g), ['31'], lang + ' ' + tier);
        }
        assert.equal(pro.perks.pro_plus.totalCreditsLabel, pro.perks.pro_max.totalCreditsLabel, lang);
        assert.notEqual(pro.perks.free.totalCreditsLabel, pro.perks.pro_plus.totalCreditsLabel, lang);
        assert.match(credits.earnMonthlyDesc, /10.*31.*31/s, lang);
        assert.match(credits.earnMonthlyDesc, /Pro/, lang);
        assert.match(pro.billingFootnote, /372.*31.*31/s, lang);
        assert.match(pro.upgradeSummaryNote, /\{days\}.*\{credits\}.*300/s, lang);
        for (const label of [credits.earnProReward, credits.earnProDesc]) assert.match(label, /100.*300/s, lang);
        for (const label of [pro.upgradeConfirm, pro.upgradeSummaryNote]) assert.match(label, /300/, lang);
        assert.doesNotMatch(JSON.stringify({ pro, credits, checkout }), /42\s*[%％]|336\s*(?:USD|\$)/, lang);
        assert.match(pro.upgradeFreeFallbackNote, /2/, lang);
        assert.ok(checkout.packDelivery && checkout.proDelivery && checkout.figuresPaused, lang);
        assert.match(credits.commercialRightsNotice, /^[^。.!?！？]+[。.]$/, lang);
        assert.equal(checkout.licenseLimits, undefined, lang);
    }
});

test('all languages use the pack unit price for Pro grants above the Free sign-in reward', async () => {
    const m = await compiled;
    assert.equal(m.PRO_CYCLE_DAYS, 31);
    assert.equal(m.FREE_LOGIN_CREDITS, 10);
    assert.deepEqual(m.PRO_CYCLE_CREDITS, { pro_plus: 100, pro_max: 300 });
    for (const lang of EXPECTED_LANGS) {
        const current = await m.loadLangData(lang);
        const locale = m.getIntlLocale(lang);
        const note = m.getProSavingsNote(current);
        const upsell = m.getProUpsellText(current);
        const maxPercent = (0.448).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 });
        assert.ok(upsell.includes(maxPercent), lang + ' ' + upsell);
        assert.doesNotMatch(upsell, /\{\w+\}/, lang);
        if (lang === 'zh-hans') assert.equal(upsell, '开通 Pro，积分费用最高可省 44.8%。');
        assert.ok(note.includes(current.pro.perks.free.totalCreditsValue), lang);
        assert.match(note, /31/, lang);
        if (lang === 'zh-hans') assert.match(note, /仅比较积分价值，未计入其他会员权益/);
        for (const [tier, days, extra, cost, saved, fraction] of [
            ['pro_plus', 31, 90, 9, 1, 0.111], ['pro_plus', 93, 270, 27, 6, 0.222],
            ['pro_plus', 372, 1080, 108, 32, 0.296], ['pro_max', 31, 290, 29, 9, 0.31],
            ['pro_max', 93, 870, 87, 33, 0.379], ['pro_max', 372, 3480, 348, 156, 0.448],
        ]) {
            const { badge, summary } = m.getProPackSavings(current, tier, days);
            const pct = fraction.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 });
            assert.ok(badge.includes(pct), lang + ' ' + badge);
            const credits = current.credits.creditsFor.replace('{credits}', extra.toLocaleString(locale));
            for (const part of [credits, '$' + cost, '$' + saved]) {
                assert.ok(summary.includes(part), lang + ' ' + summary + ' / ' + part);
            }
            assert.doesNotMatch(note + badge + summary, /\{\w+\}/, lang);
        }
    }
});

test('no-script catalog and all nine static pages share the live prices, policy sections and contact links', async () => {
    const m = await compiled;
    const plugin = m.publicInfo();
    const html = await plugin.transformIndexHtml(fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
    const rootDoc = new JSDOM(html).window.document;
    assert.equal(rootDoc.querySelectorAll('noscript main a[hreflang]').length, 9);
    assert.equal(rootDoc.querySelector('noscript a[href*="#refund"]').getAttribute('href'), '/info/en.html#refund');
    const files = new Map();
    await plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) });
    assert.equal(files.size, 9);
    for (const lang of EXPECTED_LANGS) {
        const data = await m.loadLangData(lang);
        const doc = new JSDOM(files.get(`info/${lang}.html`)).window.document;
        const main = doc.querySelector('main');
        assert.equal(doc.documentElement.lang, m.getHtmlLang(lang));
        assert.equal(doc.querySelectorAll('script,iframe,button,form').length, 0);
        assert.equal(doc.querySelectorAll('main h1').length, 1);
        const names = [...doc.querySelectorAll('nav')].map(el => el.getAttribute('aria-label'));
        assert.ok(names.every(Boolean) && new Set(names).size === 2);
        assert.equal(doc.querySelectorAll('a[hreflang]').length, 9);
        assert.ok(main.textContent.includes(data.credits.privateGenerationNotice), lang);
        for (const catalog of lang === 'en' ? [main, rootDoc.querySelector('noscript main')] : [main]) {
            const notice = data.credits.commercialRightsNotice;
            const pro = catalog.querySelector('#pro');
            const policy = pro.previousElementSibling.textContent;
            assert.ok(policy.includes(data.credits.purchasePolicyNotice), lang);
            assert.ok(policy.includes(notice), lang);
            assert.equal(catalog.textContent.split(notice).length, 2, lang);
        }
        assert.ok(main.textContent.includes(m.getProSavingsNote(data)), lang);
        if (lang === 'en') assert.ok(rootDoc.querySelector('noscript main').textContent.includes(m.getProSavingsNote(data)));
        for (const tier of ['pro_plus', 'pro_max']) {
            const perk = data.pro.perks[tier];
            const heading = [...main.querySelectorAll('h3')].find(h => h.textContent === perk.title);
            const grant = heading.nextElementSibling.nextElementSibling.textContent;
            assert.equal(grant, perk.totalCreditsValue + ' · ' + perk.totalCreditsLabel, lang);
            const prices = heading.nextElementSibling.querySelectorAll('li');
            for (const [index, days] of [31, 93, 372].entries()) {
                const expected = m.getProPackSavings(data, tier, days);
                assert.equal(prices[index].querySelector('strong').textContent, expected.badge, lang);
                assert.equal(prices[index].querySelector('small').textContent, expected.summary, lang);
            }
        }
        assert.ok(doc.querySelector('a[href="mailto:support@entropydrop.com"]'));
        for (const a of doc.querySelectorAll('a[hreflang]')) {
            assert.ok(files.has(a.getAttribute('href').slice(1)));
        }
        const rows = [...main.querySelectorAll('li')].map(node => node.textContent);
        assert.equal(rows.length, 10);
        for (const [index, usd] of [5, 10, 20, 50, 8, 21, 76, 20, 54, 192].entries()) {
            assert.ok(rows[index].includes(`$${usd} USD`), lang + ' ' + rows[index]);
            const label = index < 4 ? data.credits.creditsFor.replace('{credits}', String(usd * 10))
                : data.checkout.termDays.replace('{days}', String([31, 93, 372][(index - 4) % 3]));
            assert.ok(rows[index].includes(label), lang + ' ' + label);
        }
        for (const [id, policy] of [['refund', data.shippingRefundPolicy], ['terms', data.termsOfService], ['privacy', data.privacyPolicy]]) {
            assert.ok(doc.querySelector(`a[href="#${id}"]`));
            const section = doc.getElementById(id);
            assert.equal(section.querySelector('h2').textContent, policy.title);
            assert.ok(section.textContent.includes(policy.lastUpdated));
            for (const part of policy.sections) assert.ok(section.textContent.includes(part.content), lang + ' ' + part.title);
        }
        assert.ok(doc.getElementById('custom-product-files'));
        assert.ok(main.textContent.includes(data.checkout.readOnly));
        assert.doesNotMatch(main.textContent, /\{(?:days|price|credits)\}/);
    }
});

test('order snapshot country names support all 9 languages and legacy free text', async () => {
    const m = await compiled;
    const us = 'US';
    for (const lang of EXPECTED_LANGS) {
        const name = m.getCountryName(us, lang);
        assert.ok(typeof name === 'string' && name.length > 0, `US name missing for ${lang}`);
    }
    assert.equal(m.getCountryName(us, 'zh-hant'), '美國');
    assert.notEqual(m.getCountryName(us, 'ja'), m.getCountryName(us, 'en'));
    assert.notEqual(m.getCountryName(us, 'ko'), m.getCountryName(us, 'en'));
    assert.notEqual(m.getCountryName(us, 'ru'), m.getCountryName(us, 'en'));
    assert.notEqual(m.getCountryName(us, 'es'), m.getCountryName(us, 'en'));
    assert.notEqual(m.getCountryName(us, 'fr'), m.getCountryName(us, 'en'));
    assert.notEqual(m.getCountryName(us, 'de'), m.getCountryName(us, 'en'));
    assert.equal(m.getCountryName('Canada', 'zh-hans'), 'Canada');
    assert.equal(m.getCountryName('GB', 'en'), 'United Kingdom');
});

test('Footer renders all 9 languages with native labels and matching option lang attributes', async () => {
    const m = await compiled;
    const html = m.renderToStaticMarkup(
        m.createElement(m.MemoryRouter, { initialEntries: ['/'] },
            m.createElement(m.Footer, { current: m.ja, lang: 'ja', isAuto: false })),
    );
    const dom = new JSDOM(html);
    const select = dom.window.document.getElementById('footer-language-select');
    assert.ok(select);
    const options = [...select.querySelectorAll('option')];
    assert.deepEqual(options.map(o => o.value), ['auto', ...EXPECTED_LANGS]);
    for (const lang of EXPECTED_LANGS) {
        const opt = options.find(o => o.value === lang);
        assert.equal(opt.textContent, m.LANGUAGE_LABELS[lang]);
        assert.equal(opt.getAttribute('lang'), m.getHtmlLang(lang));
    }
    dom.window.close();
});

test('FigureCommissionDialog clamps sticker_language to backend-supported en/zh-hans', () => {
    const source = fs.readFileSync(path.join(root, 'src/pages/figure/print/FigureCommissionDialog.tsx'), 'utf8');
    assert.match(source, /sticker_language:\s*current\.lang === 'zh-hans' \? 'zh-hans' : 'en'/);
});

test('ArticlePage falls back to English markdown and marks fallback language when localized article is absent', async () => {
    const initialDOM = new JSDOM('<div></div>');
    const prevWin = global.window;
    const prevDoc = global.document;
    global.window = initialDOM.window;
    global.document = initialDOM.window.document;
    const React = require('react');
    const { createRoot } = require('react-dom/client');

    const bundle = (await build({
        stdin: {
            contents: `
                export { ArticlePage } from './src/pages/ArticlePage';
                export { MemoryRouter, Routes, Route } from 'react-router-dom';
                export { default as ja } from './src/constants/locales/ja';
            `,
            resolveDir: root,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@iconify/react'],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/public/blog/skingen' });
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const fetchedUrls = [];
    const mockFetch = async (url) => {
        fetchedUrls.push(url);
        if (url === '/articles/skingen.ja.md') {
            // Simulate Vite/SPA fallback returning HTML instead of markdown
            return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
        }
        if (url === '/articles/skingen.en.md') {
            return new Response('# English Fallback Article\n\nBody text.', { status: 200, headers: { 'content-type': 'text/markdown' } });
        }
        return new Response('Not found', { status: 404 });
    };

    const mod = { exports: {} };
    vm.runInNewContext(bundle, {
        module: mod,
        exports: mod.exports,
        console,
        document: dom.window.document,
        window: dom.window,
        fetch: mockFetch,
        Response,
        Headers,
        URL,
        URLSearchParams,
        TextEncoder,
        TextDecoder,
        setTimeout,
        clearTimeout,
        require(name) {
            if (name === '@iconify/react') return { Icon: () => null };
            return require(name);
        },
    });

    const rootEl = createRoot(dom.window.document.getElementById('root'));
    try {
        await React.act(async () => {
            rootEl.render(
                React.createElement(mod.exports.MemoryRouter, { initialEntries: ['/public/blog/skingen'] },
                    React.createElement(mod.exports.Routes, null,
                        React.createElement(mod.exports.Route, {
                            path: '/public/blog/:id',
                            element: React.createElement(mod.exports.ArticlePage, { current: mod.exports.ja }),
                        }),
                    ),
                ),
            );
        });
        // Wait for lazy ArticleMarkdown and fetch microtasks
        await React.act(async () => {
            await new Promise(resolve => setTimeout(resolve, 50));
        });
        assert.deepEqual(fetchedUrls, ['/articles/skingen.ja.md', '/articles/skingen.en.md']);
        const article = dom.window.document.querySelector('article');
        assert.ok(article, 'Article element should render');
        assert.equal(article.getAttribute('lang'), 'en');
    } finally {
        await React.act(async () => rootEl.unmount());
        global.window = prevWin;
        global.document = prevDoc;
        delete global.IS_REACT_ACT_ENVIRONMENT;
        dom.window.close();
        initialDOM.window.close();
    }
});

test('ArticlePage falls back from zh-hant to zh-hans markdown with lang="zh-Hans"', async () => {
    const initialDOM = new JSDOM('<div></div>');
    const prevWin = global.window;
    const prevDoc = global.document;
    global.window = initialDOM.window;
    global.document = initialDOM.window.document;
    const React = require('react');
    const { createRoot } = require('react-dom/client');

    const bundle = (await build({
        stdin: {
            contents: `
                export { ArticlePage } from './src/pages/ArticlePage';
                export { MemoryRouter, Routes, Route } from 'react-router-dom';
                export { default as zhHant } from './src/constants/locales/zh-hant';
            `,
            resolveDir: root,
            loader: 'tsx',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@iconify/react'],
    })).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/public/blog/skingen' });
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const fetchedUrls = [];
    const mockFetch = async (url) => {
        fetchedUrls.push(url);
        if (url === '/articles/skingen.zh-hant.md') {
            return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
        }
        if (url === '/articles/skingen.zh-hans.md') {
            return new Response('# 简体中文文章\n\n正文。', { status: 200, headers: { 'content-type': 'text/markdown' } });
        }
        return new Response('Not found', { status: 404 });
    };

    const mod = { exports: {} };
    vm.runInNewContext(bundle, {
        module: mod,
        exports: mod.exports,
        console,
        document: dom.window.document,
        window: dom.window,
        fetch: mockFetch,
        Response,
        Headers,
        URL,
        URLSearchParams,
        TextEncoder,
        TextDecoder,
        setTimeout,
        clearTimeout,
        require(name) {
            if (name === '@iconify/react') return { Icon: () => null };
            return require(name);
        },
    });

    const rootEl = createRoot(dom.window.document.getElementById('root'));
    try {
        await React.act(async () => {
            rootEl.render(
                React.createElement(mod.exports.MemoryRouter, { initialEntries: ['/public/blog/skingen'] },
                    React.createElement(mod.exports.Routes, null,
                        React.createElement(mod.exports.Route, {
                            path: '/public/blog/:id',
                            element: React.createElement(mod.exports.ArticlePage, { current: mod.exports.zhHant }),
                        }),
                    ),
                ),
            );
        });
        await React.act(async () => {
            await new Promise(resolve => setTimeout(resolve, 50));
        });
        assert.deepEqual(fetchedUrls, ['/articles/skingen.zh-hant.md', '/articles/skingen.zh-hans.md']);
        const article = dom.window.document.querySelector('article');
        assert.ok(article, 'Article element should render');
        assert.equal(article.getAttribute('lang'), 'zh-Hans');
    } finally {
        await React.act(async () => rootEl.unmount());
        global.window = prevWin;
        global.document = prevDoc;
        delete global.IS_REACT_ACT_ENVIRONMENT;
        dom.window.close();
        initialDOM.window.close();
    }
});

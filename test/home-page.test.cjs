const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('Home page localization contains all 4 business lines and creative loop in en and zh-hans', () => {
    for (const locale of ['en', 'zh-hans']) {
        const source = readFileSync(join(__dirname, `../src/constants/locales/${locale}.ts`), 'utf8');
        assert.match(source, /nav:\s*\{[\s\S]*home:\s*['"][^'"]+['"]/);
        assert.match(source, /home:\s*\{/);
        assert.match(source, /loop:\s*\{/);
        assert.match(source, /services:\s*\{/);
        assert.match(source, /carousels:[\s\S]*hero:[\s\S]*pet:[\s\S]*intro:/);
        assert.match(source, /skin:\s*\{/);
        assert.match(source, /space:\s*\{/);
        assert.match(source, /figure:\s*\{/);
        assert.match(source, /openSource:\s*\{/);
    }
});

test('Home page zh-hans localization avoids mixed English labels and tags', () => {
    const zhSource = readFileSync(join(__dirname, '../src/constants/locales/zh-hans.ts'), 'utf8');
    const homeSection = zhSource.slice(zhSource.indexOf('home: {'));
    assert.doesNotMatch(homeSection, /OPEN-SOURCE CREATOR ECOSYSTEM/);
    assert.doesNotMatch(homeSection, /THE CREATIVE LOOP/);
    assert.doesNotMatch(homeSection, /AI AVATAR FORGE/);
    assert.doesNotMatch(homeSection, /VOXEL MULTIVERSE/);
    assert.doesNotMatch(homeSection, /PHYSICAL REALITY/);
    assert.doesNotMatch(homeSection, /OPEN SOURCE & TRANSPARENT/);
    assert.doesNotMatch(homeSection, /Agent Ready/);
    assert.doesNotMatch(homeSection, /程序化 Realm/);
});

test('TOP_NAV_ITEMS contains home navigation item pointing to / and pro pointing to /pro', () => {
    const navSource = readFileSync(join(__dirname, '../src/constants/nav.ts'), 'utf8');
    assert.match(navSource, /\{ key: 'home', icon: 'pixelarticons:home', path: '\/' \}/);
    assert.match(navSource, /\{ key: 'pro', icon: 'pixelarticons:crown', path: '\/pro' \}/);
});

test('App.tsx defines HomePage route on / and redirects /home to /', () => {
    const appSource = readFileSync(join(__dirname, '../src/App.tsx'), 'utf8');
    assert.match(appSource, /const HomePage = lazy\(/);
    assert.match(appSource, /<Route path="\/" element=\{<HomePage current=\{currentLangData\} \/>\} \/>/);
    assert.match(appSource, /<Route path="\/home" element=\{<Navigate to="\/" replace \/>\} \/>/);
});

test('Layout.tsx wraps the brand logo in a link pointing to / and handles isHomeSection', () => {
    const layoutSource = readFileSync(join(__dirname, '../src/components/Layout.tsx'), 'utf8');
    assert.match(layoutSource, /const isHomeSection = location\.pathname === '\/'/);
    assert.match(layoutSource, /<Link\s+to="\/"[^>]*>\s*<span[^>]*>\{current.title\}/);
    assert.match(layoutSource, /aria-current=\{isHomeSection \? 'page' : undefined\}/);
});

test('Standalone policy and lab pages also expose a top-left brand link back to /', () => {
    const headerSource = readFileSync(join(__dirname, '../src/components/PolicyBrandHeader.tsx'), 'utf8');
    assert.match(headerSource, /<Link[\s\S]*to="\/"/);
    for (const file of ['PrivacyPolicyPage.tsx', 'TermsOfServicePage.tsx', 'ShippingRefundPolicyPage.tsx']) {
        const pageSource = readFileSync(join(__dirname, `../src/pages/${file}`), 'utf8');
        assert.match(pageSource, /<PolicyBrandHeader\s+current=\{current\}\s*\/>/, file);
    }
    const terrainLabSource = readFileSync(join(__dirname, '../src/pages/TerrainLabPage.tsx'), 'utf8');
    assert.match(terrainLabSource, /<Link[\s\S]*to="\/"[\s\S]*EntropyDrop/);
});

test('HomePage.tsx introduces the 4 business lines with direct CTA links', () => {
    const homeSource = readFileSync(join(__dirname, '../src/pages/HomePage.tsx'), 'utf8');
    // Skin Studio
    assert.match(homeSource, /\/skin\/generate/);
    for (const path of ['/pet/cat', '/pet/dog', '/pet/discover']) assert.ok(homeSource.includes(path));
    // Space Voxel Multiverse
    assert.match(homeSource, /\/space\/intro/);
    // 3D Printed Figures
    assert.match(homeSource, /\/figure\/3dprint/);
    // Open source / transparency
    assert.match(homeSource, /github\.com\/EntropyDrop/);
    assert.match(homeSource, /huggingface\.co\/EntropyDrop/);
    assert.match(homeSource, /\/public\/ledger/);
    // Footer grand finale CTA includes avatar creation to match the heading
    assert.match(homeSource, /data\.footerCta\.title[\s\S]*?to="\/skin\/generate"[\s\S]*?quickStartSkin/);
});

test('HomePage.tsx uses smooth horizontal translucent Aether background (sides transparent, center semi-transparent) and physical figure photo', () => {
    const homeSource = readFileSync(join(__dirname, '../src/pages/HomePage.tsx'), 'utf8');
    assert.match(homeSource, /\/images\/space_world_aether\.webp/);
    assert.match(homeSource, /\/images\/figure_physical_showcase\.webp/);
    assert.match(homeSource, /linear-gradient\(90deg,\s*rgba\(6,11,8,0\)\s*0%/);
    assert.match(homeSource, /bg-\[\#1b2420\]/);
});

test('HomePage.tsx implements Apple-style progressive scroll reveal for copy and products', () => {
    const homeSource = readFileSync(join(__dirname, '../src/pages/HomePage.tsx'), 'utf8');
    assert.match(homeSource, /function ScrollReveal\(/);
    assert.match(homeSource, /IntersectionObserver/);
    assert.match(homeSource, /cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)/);
    assert.match(homeSource, /<ScrollReveal\s+delay=\{/);
});

test('HomePage.tsx renders Footer with contact info, terms of service, and privacy policy links', () => {
    const homeSource = readFileSync(join(__dirname, '../src/pages/HomePage.tsx'), 'utf8');
    assert.match(homeSource, /<Footer\s+current=\{current\}\s*\/>/);

    const footerSource = readFileSync(join(__dirname, '../src/components/Footer.tsx'), 'utf8');
    // Contact email through locale and mailto
    assert.match(footerSource, /mailto:\$\{data\.contact\.emailAddress\}/);
    assert.match(footerSource, /data\.contact\.emailAddress/);

    // Verify contact email in both en and zh-hans locales
    for (const locale of ['en', 'zh-hans']) {
        const localeSource = readFileSync(join(__dirname, `../src/constants/locales/${locale}.ts`), 'utf8');
        assert.match(localeSource, /emailAddress:\s*'support@entropydrop\.com'/);
    }

    // About us, Credit Packs, terms of service and privacy policy links
    assert.match(footerSource, /topUpLink = \{ to: '\/credits\?tab=topup' \}/);
    assert.match(footerSource, /current\.credits\.topUpTitle/);
    assert.match(footerSource, /to="\/public"/);
    assert.match(footerSource, /data\.links\.aboutUs/);
    assert.match(footerSource, /\/skin\/tos/);
    assert.match(footerSource, /\/skin\/privacy/);
    assert.doesNotMatch(footerSource, /custom-product-files|figurePrintTerms/);

    // Desktop unauthenticated visitors can also reach /credits from top-right UserMenu and HomePage Skin Studio section
    const userMenuSource = readFileSync(join(__dirname, '../src/components/UserMenu.tsx'), 'utf8');
    assert.match(userMenuSource, /to="\/credits"[\s\S]*?hidden lg:inline-flex[\s\S]*?current\.user\.credits/);
    assert.match(homeSource, /to="\/credits\?tab=topup"[\s\S]*?current\.credits\.topUpTitle/);
});

test('Footer.tsx renders language selector and UserMenu no longer contains it', () => {
    const footerSource = readFileSync(join(__dirname, '../src/components/Footer.tsx'), 'utf8');
    assert.match(footerSource, /SUPPORTED_LANGUAGES/);
    assert.match(footerSource, /LANGUAGE_LABELS/);
    assert.match(footerSource, /current\.common\.auto/);
    assert.match(footerSource, /pixelarticons:globe/);
    assert.match(footerSource, /footer-language-select/);

    const userMenuSource = readFileSync(join(__dirname, '../src/components/UserMenu.tsx'), 'utf8');
    assert.doesNotMatch(userMenuSource, /current\.user\.language/);
    assert.doesNotMatch(userMenuSource, /LANGUAGE_LABELS/);

    const dropdownSection = userMenuSource.slice(
        userMenuSource.indexOf('{isOpen && ('),
        userMenuSource.indexOf('{user && user.terms_agreed === false'),
    );
    assert.ok(dropdownSection.length > 0);
    assert.doesNotMatch(dropdownSection, /\/skin\/tos|\/skin\/privacy|current\.terms\.tos|current\.terms\.privacy/);
});

test('GeneratePage, SpacePage, PublicPage, ProPage, CreditsPage, FigurePrintPage, and FigureOrigamiPage render Footer', () => {
    for (const file of [
        'src/pages/GeneratePage.tsx',
        'src/pages/SpacePage.tsx',
        'src/pages/PublicPage.tsx',
        'src/pages/ProPage.tsx',
        'src/pages/CreditsPage.tsx',
        'src/pages/FigurePrintPage.tsx',
        'src/pages/FigureOrigamiPage.tsx',
    ]) {
        const source = readFileSync(join(__dirname, '..', file), 'utf8');
        assert.match(source, /import\s+.*Footer.*from\s+['"]\.\.\/components\/Footer['"]/);
        assert.match(source, /<Footer\s+current=\{current\}[^>]*\/>/);
    }
});

test('ProPage does not render duplicate Support & Refunds mailto block above Footer', () => {
    const proSource = readFileSync(join(__dirname, '../src/pages/ProPage.tsx'), 'utf8');
    assert.doesNotMatch(proSource, /current\.pro\.supportText/);
    assert.doesNotMatch(proSource, /mailto:support@entropydrop\.com/);
});

test('HomeHeroCarousel stacks text/CTA below the image on mobile and overlays on md+', () => {
    const source = readFileSync(join(__dirname, '../src/components/HomeHeroCarousel.tsx'), 'utf8');
    assert.match(source, /flex-none w-\[82%\] flex flex-col[\s\S]*?md:block md:aspect-video/);
    assert.match(source, /relative w-full aspect-video md:h-full/);
    assert.match(source, /relative z-30[\s\S]*?md:absolute md:bottom-4/);
});

test('Home page and figure/public copy avoid MineFigure, third-party IP names, and overclaimed specs', () => {
    for (const locale of ['en', 'zh-hans']) {
        const source = readFileSync(join(__dirname, `../src/constants/locales/${locale}.ts`), 'utf8');
        const homeSection = source.slice(source.indexOf('home: {'));
        assert.doesNotMatch(homeSection, /minefigure/i);
        assert.doesNotMatch(homeSection, /暴走萝莉|阻尼|耐磨贴膜|硬件开支与营收明细|24\/7|24 小时公开|10,000\+|Pixel Accuracy|像素还原/);
        assert.doesNotMatch(source, /EntropyDrop\/financial|Official Secure Payment Guarantee|官方安全支付保证|Credits Never Expire|点数永久有效|social impact|社会影响力/);
        assert.doesNotMatch(source, /Minecraft origami|AI Minecraft skin/i);
    }
    const homeSource = readFileSync(join(__dirname, '../src/pages/HomePage.tsx'), 'utf8');
    assert.doesNotMatch(homeSource, /minefigure/i);
    const svgVectorizer = readFileSync(join(__dirname, '../src/lib/minefigure/web_sticker/src/sticker/vectorTracer.js'), 'utf8');
    assert.doesNotMatch(svgVectorizer, /Generator:\s*Minefigure/i);
    const sitemapScript = readFileSync(join(__dirname, '../scripts/generate-sitemap.js'), 'utf8');
    assert.doesNotMatch(sitemapScript, /\/public\/(roadmap|financials|fixed-assets)/);
});

function renderHomePage() {
    const { buildSync } = require('esbuild');
    const React = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const { MemoryRouter } = require('react-router-dom');
    const { JSDOM } = require('jsdom');
    const { outputFiles } = buildSync({
        stdin: {
            contents: `export { HomePage } from './src/pages/HomePage';
                export { MobileNavigation } from './src/components/MobileNavigation';
                export { default as current } from './src/constants/locales/zh-hans';`,
            resolveDir: join(__dirname, '..'),
        },
        platform: 'node', bundle: true, write: false, format: 'cjs', jsx: 'automatic',
        packages: 'external', loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
    });
    const module = { exports: {} };
    require('node:vm').runInNewContext(outputFiles[0].text, { require, module, URL, URLSearchParams });
    const { HomePage, MobileNavigation, current } = module.exports;
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null,
        React.createElement(HomePage, { current }), React.createElement(MobileNavigation, { current })));
    return { doc: JSDOM.fragment(html), current };
}

test('Home hero keeps side previews visible beyond the content column and fits the full image', () => {
    const { doc } = renderHomePage();
    const hero = doc.querySelector('#section-overview [data-slide-current]').closest('[aria-hidden="false"]');
    const carousel = hero.parentElement.parentElement;
    assert.ok(carousel.classList.contains('overflow-visible'));
    const image = hero.querySelector('img');
    assert.ok(image.classList.contains('object-contain'));
    assert.doesNotMatch(image.className, /hover[^ ]*:scale-/);
});

test('mobile home shows all four product destinations independently of the current slide', () => {
    const { doc, current } = renderHomePage();
    assert.equal(doc.querySelector('#section-overview > nav'), null, 'avoid duplicating the bottom navigation');
    const links = [...doc.querySelectorAll('.mobile-primary a:not([href="/"])')];
    assert.deepEqual(links.map(link => link.getAttribute('href')), ['/skin/', '/pet/discover', '/space/intro', '/figure/3dprint']);
    assert.deepEqual(links.map(link => link.textContent), ['skin', 'pet', 'space', 'figure'].map(key => current.nav[key]));
    assert.ok(doc.querySelector('a[href="/space/intro#space-features"]'));
});

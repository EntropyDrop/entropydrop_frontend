const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('Space intro describes exactly two AI integrations in both languages', () => {
  for (const locale of ['en', 'zh-hans']) {
    const source = readFileSync(join(__dirname, `../src/constants/locales/${locale}.ts`), 'utf8');
    const modes = source.split('        agentModes: {')[1].split('        agentSetup:')[0];
    assert.deepEqual([...modes.matchAll(/id: '([^']+)'/g)].map(match => match[1]), ['external', 'entity']);
    assert.match(modes, /AGENT BUILD/);
    assert.doesNotMatch(source, /\bAI BUILD\b/);
    assert.doesNotMatch(modes, /All three|Three AI|三种/);
    assert.match(modes, /spaceAPI/);
    assert.match(modes, /entityAPI/);
    assert.match(modes, /Apply/);
  }
});

test('Space agent cards use a two-column layout and show the Agent Build entry', () => {
  const source = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.match(source, /lg:grid-cols-2 gap-4">\s*\{data\.agentModes\.cards\.map/);
  const external = source.split('{isExternal ? (')[1].split(') : (')[0];
  assert.match(external, /data\.agentSetup\.steps\.map/);
  assert.match(external, /navigator\.clipboard\.writeText\(agentPrompt\)/);
});

test('main site does not expose /space/apikeys route or page', () => {
  const { existsSync } = require('node:fs');
  assert.equal(existsSync(join(__dirname, '../src/pages/SpaceApiKeysPage.tsx')), false);
  const appSource = readFileSync(join(__dirname, '../src/App.tsx'), 'utf8');
  assert.doesNotMatch(appSource, /\/space\/apikeys/);
  const introSource = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.doesNotMatch(introSource, /\/space\/apikeys/);
});

test('Space welcome page exposes isolated offline mode entry for all worlds', () => {
  const source = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.match(source, /spaceOfflineWorldLaunchUrl/);
  assert.match(source, /data\.offlineCta/);
});

test('Space intro presents the donut world as the only terrain mode and avoids marketplace wording', () => {
  for (const locale of ['en', 'zh-hans']) {
    const source = readFileSync(join(__dirname, `../src/constants/locales/${locale}.ts`), 'utf8');
    const spacePage = source.split('    space_page: {')[1].split('    public_page: {')[0];
    assert.doesNotMatch(spacePage, /Earth|earth|地球/);
    assert.doesNotMatch(spacePage, /\bmarket(?:place)?\b|市场/i);
    assert.match(spacePage, /Torus|甜甜圈/);
    assert.match(spacePage, /Community Library|社区共享库/);
  }
});

test('Space entry points route to dedicated Space domain in production and local mount in dev', () => {
  const spacePageSource = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.match(spacePageSource, /import\.meta\.env\.DEV \? '\/space\/app\/' : 'https:\/\/space\.entropydrop\.com\/'/);

  const appSource = readFileSync(join(__dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSource, /import\.meta\.env\.DEV \? '\/space\/app\/' : 'https:\/\/space\.entropydrop\.com\/'/);

  const loginSource = readFileSync(join(__dirname, '../src/pages/SpaceLoginPage.tsx'), 'utf8');
  assert.match(loginSource, /import\.meta\.env\.DEV \? '\/space\/app\/' : 'https:\/\/space\.entropydrop\.com\/'/);
});

test('Space login handoff page is English-only', () => {
  const loginSource = readFileSync(join(__dirname, '../src/pages/SpaceLoginPage.tsx'), 'utf8');
  assert.doesNotMatch(loginSource, /[\u3400-\u9fff]/);
  assert.match(loginSource, /Sign in to your EntropyDrop account before entering Space\./);
  assert.match(loginSource, /loadingText="Loading Google sign-in…"/);
});

test('Space welcome page does not expose online player count or status polling', () => {
  const source = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.doesNotMatch(source, /SPACE_STATUS_PATH/);
  assert.doesNotMatch(source, /onlinePlayers/);
  assert.doesNotMatch(source, /refreshPopulation/);
});

test('Space intro uses pixel font across the page container, badges, code blocks, and world selector', () => {
  const spacePageSource = readFileSync(join(__dirname, '../src/pages/SpacePage.tsx'), 'utf8');
  assert.match(spacePageSource, /className=\{`relative space-world-page \$\{fontClass\}`\}/);
  assert.doesNotMatch(spacePageSource, /\bfont-mono\b/);
  assert.match(spacePageSource, /<kbd className=\{`[^`]*\$\{fontClass\}/);
  assert.match(spacePageSource, /<pre className=\{`[^`]*\$\{fontClass\}/);
  assert.match(spacePageSource, /<code className=\{fontClass\}>/);

  const carouselSource = readFileSync(join(__dirname, '../src/components/SpaceWorldCarousel.tsx'), 'utf8');
  assert.match(carouselSource, /className=\{`space-world-controls \$\{fontClass\}`\}/);
  assert.match(carouselSource, /className=\{`space-world-name \$\{fontClass\}`\}/);
});


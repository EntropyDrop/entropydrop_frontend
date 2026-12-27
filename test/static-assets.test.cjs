const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readdirSync, readFileSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');

const projectRoot = join(__dirname, '..');
const publicDir = join(projectRoot, 'public');

function walkFiles(dir) {
    const results = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(full));
        } else if (entry.isFile()) {
            results.push(full);
        }
    }
    return results;
}

test('public/ contains no macOS .DS_Store files', () => {
    const dsStores = walkFiles(publicDir)
        .filter(file => file.endsWith('/.DS_Store'))
        .map(file => relative(projectRoot, file));
    assert.deepEqual(dsStores, []);
});

test('all blog article images are valid and none in public/articles/images/ are orphaned', () => {
    const articlesDir = join(publicDir, 'articles');
    const imagesDir = join(articlesDir, 'images');
    const mdFiles = readdirSync(articlesDir).filter(name => name.endsWith('.md'));

    const referenced = new Set();
    const missing = [];
    const pattern = /\/articles\/images\/([^)"'\s?#]+)/g;

    for (const mdName of mdFiles) {
        const content = readFileSync(join(articlesDir, mdName), 'utf8');
        for (const match of content.matchAll(pattern)) {
            const filename = match[1];
            referenced.add(filename);
            if (!existsSync(join(imagesDir, filename))) {
                missing.push(`${mdName}: /articles/images/${filename}`);
            }
        }
    }

    assert.deepEqual(missing, [], `Broken article image references: ${missing.join(', ')}`);

    const onDisk = readdirSync(imagesDir).filter(name => statSync(join(imagesDir, name)).isFile());
    const orphaned = onDisk.filter(name => !referenced.has(name));
    assert.deepEqual(orphaned, [], `Unused files in public/articles/images/: ${orphaned.join(', ')}`);
});

test('all site images in public/images/ are referenced and site and article image URLs resolve', () => {
    const imagesDir = join(publicDir, 'images');
    const sourceFiles = [
        ...walkFiles(join(projectRoot, 'src')),
        join(projectRoot, 'index.html'),
    ].filter(file => /\.(tsx?|jsx?|css|html)$/.test(file));

    const referenced = new Set();
    const missing = [];
    // Photo to Pet reuses originals from the articles directory.
    const literalPattern = /\/((?:articles\/)?images)\/([^"'`\s)?#]+)/g;

    for (const file of sourceFiles) {
        const content = readFileSync(file, 'utf8');
        for (const [url, folder, filename] of content.matchAll(literalPattern)) {
            if (filename.includes('${')) continue;
            if (folder === 'images') referenced.add(filename);
            if (!existsSync(join(publicDir, folder, filename))) {
                missing.push(`${relative(projectRoot, file)}: ${url}`);
            }
        }
    }

    // SpaceWorldCarousel derives `<name>_960.webp` from each SPACE_ENTRANCE_WORLDS `.webp` image.
    const worldsSource = readFileSync(join(projectRoot, 'src/utils/spaceWorlds.ts'), 'utf8');
    for (const match of worldsSource.matchAll(/\/images\/(space_world_[a-z0-9_]+)\.webp/g)) {
        const responsive = `${match[1]}_960.webp`;
        referenced.add(responsive);
        if (!existsSync(join(imagesDir, responsive))) {
            missing.push(`src/utils/spaceWorlds.ts (responsive): /images/${responsive}`);
        }
    }

    assert.deepEqual(missing, [], `Broken /images/ references: ${missing.join(', ')}`);

    const onDisk = readdirSync(imagesDir).filter(name => statSync(join(imagesDir, name)).isFile());
    const orphaned = onDisk.filter(name => !referenced.has(name));
    assert.deepEqual(orphaned, [], `Unused files in public/images/: ${orphaned.join(', ')}`);
});

test('scripts/subset-fonts.py references an existing source font', () => {
    const script = readFileSync(join(projectRoot, 'scripts/subset-fonts.py'), 'utf8');
    const match = script.match(/SOURCE\s*=\s*ROOT\s*\/\s*["']([^"']+)["']/);
    assert.ok(match, 'SOURCE constant not found in scripts/subset-fonts.py');
    assert.equal(existsSync(join(projectRoot, match[1])), true, `Missing font source: ${match[1]}`);
});

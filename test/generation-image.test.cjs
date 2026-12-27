const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const code = buildSync({
    entryPoints: [path.resolve(__dirname, '../src/utils/generationImage.ts')],
    write: false, platform: 'node', format: 'cjs',
}).outputFiles[0].text;

function setup() {
    const module = { exports: {} };
    const context = {
        fillRect(...args) { this.background = [this.fillStyle, ...args]; },
        drawImage(...args) { this.image = args; },
    };
    const canvas = { getContext: () => context };
    const document = { createElement: () => canvas };
    vm.runInNewContext(code, { module, exports: module.exports, document, File });
    return { canvas, context, encode: module.exports.encodeGenerationImage };
}

test('skin and pet references fit the entire image on a centered white square', async () => {
    for (const [width, height, rect] of [
        [4000, 2000, [0, 192, 768, 384]],
        [320, 640, [192, 0, 384, 768]],
        [600, 600, [0, 0, 768, 768]],
    ]) {
        const { canvas, context, encode } = setup();
        canvas.toBlob = callback => callback(new Blob(['jpeg']));
        const source = { width, height };
        await encode(source, 'photo.jpg');
        assert.deepEqual([canvas.width, canvas.height], [768, 768]);
        assert.deepEqual(context.background, ['#fff', 0, 0, 768, 768]);
        assert.deepEqual(context.image, [source, ...rect]);
    }
});

test('generation retries JPEG compression and never uploads more than 480 KiB', async () => {
    const { canvas, encode } = setup();
    const qualities = [];
    const limit = 480 * 1024;
    const source = { width: 768, height: 768 };
    canvas.toBlob = (callback, type, quality) => {
        assert.equal(type, 'image/jpeg');
        qualities.push(quality);
        callback(new Blob([new Uint8Array(qualities.length === 1 ? limit + 1 : limit)]));
    };
    const { file } = await encode(source, 'pet.jpg');
    assert.deepEqual(qualities, [0.82, 0.74]);
    assert.equal(file.size, limit);
    assert.equal(file.type, 'image/jpeg');
    assert.equal(file.name, 'pet.jpg');
    canvas.toBlob = callback => callback({ size: limit + 1 });
    await assert.rejects(encode(source, 'pet.jpg'), /upload limit/);
});

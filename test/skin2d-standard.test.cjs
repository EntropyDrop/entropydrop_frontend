const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

// Minimal pixel-backed canvas matching skin2d-cute.test.cjs.
class PixelCanvas {
    constructor(width = 0, height = 0) { this.width = width; this.height = height; }
    get data() {
        if (this.pixels?.length !== this.width * this.height * 4) this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
        return this.pixels;
    }
    getContext() {
        const canvas = this;
        let transform = { x: 0, y: 0, sx: 1, sy: 1 }; const stack = [];
        return {
            clearRect() { canvas.data.fill(0); },
            save() { stack.push({ ...transform }); }, restore() { transform = stack.pop(); },
            translate(x, y) { transform.x += x; transform.y += y; }, scale(x, y) { transform.sx *= x; transform.sy *= y; },
            drawImage(source, ...args) {
                const [sx, sy, sw, sh, dx, dy, dw, dh] = args.length === 8 ? args : [0, 0, source.width, source.height, ...args];
                const original = source.data.slice();
                for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
                    const tx = Math.floor(transform.x + (dx + x + .5) * transform.sx);
                    const ty = Math.floor(transform.y + (dy + y + .5) * transform.sy);
                    const from = (Math.floor(sy + y * sh / dh) * source.width + Math.floor(sx + x * sw / dw)) * 4;
                    canvas.data.set(original.subarray(from, from + 4), (ty * canvas.width + tx) * 4);
                }
            },
            getImageData(x, y, width, height) {
                const data = new Uint8ClampedArray(width * height * 4);
                for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
                    const from = ((y + row) * canvas.width + x + col) * 4;
                    data.set(canvas.data.subarray(from, from + 4), (row * width + col) * 4);
                }
                return { data, width, height };
            },
            createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
            putImageData(image) { canvas.data.set(image.data); },
        };
    }
}

const moduleRef = { exports: {} };
vm.runInNewContext(
    buildSync({
        entryPoints: [path.resolve(__dirname, '../src/utils/skin2dRenderer.ts')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
    }).outputFiles[0].text,
    { module: moduleRef, exports: moduleRef.exports, document: { createElement: () => new PixelCanvas() } },
);
const { renderSkinIsometricFast, renderSkinFrontBack } = moduleRef.exports;

function paint(skin, x, y, width, height, color) {
    for (let row = y; row < y + height; row++) {
        for (let col = x; col < x + width; col++) {
            skin.data.set(color, (row * skin.width + col) * 4);
        }
    }
}

function baseSkin(slim = false, legacy = false, scale = 1) {
    const skin = new PixelCanvas(64 * scale, (legacy ? 32 : 64) * scale);
    const parts = [
        [0, 0, 8, 8, 8],
        [16, 16, 8, 12, 4],
        [40, 16, slim ? 3 : 4, 12, 4],
        [0, 16, 4, 12, 4],
    ];
    if (!legacy) parts.push([32, 48, slim ? 3 : 4, 12, 4], [16, 48, 4, 12, 4]);
    parts.forEach(([x, y, w, h, d]) => {
        paint(skin, (x + d) * scale, y * scale, (2 * w) * scale, d * scale, [240, 240, 240, 255]);
        paint(skin, x * scale, (y + d) * scale, (2 * w + 2 * d) * scale, h * scale, [240, 240, 240, 255]);
    });
    if (slim) paint(skin, 55 * scale, 20 * scale, scale, scale, [0, 0, 0, 0]);
    return skin;
}

function render(source, options = {}) {
    const output = new PixelCanvas();
    renderSkinIsometricFast(output, source, { scale: 8, showOverlay: true, overlayInflated: true, cuteMode: false, ...options });
    return output;
}

function frontBack(source, scale = 4) {
    const output = new PixelCanvas();
    renderSkinFrontBack(output, source, { scale, showOverlay: true, overlayInflated: true });
    return output;
}

function assertHalfMatches(pair, half, expected) {
    const width = pair.width / 2;
    assert.equal(pair.width, pair.height);
    assert.ok(expected.width < width && expected.height <= pair.height);
    const x = half * width + Math.floor((width - expected.width) / 2);
    const y = Math.floor((pair.height - expected.height) / 2);
    const actual = pair.getContext().getImageData(x, y, expected.width, expected.height);
    assert.deepEqual(actual.data, expected.data);
}

test('front/back uses the original isometric angle for both views and turns the skin 180 degrees', () => {
    for (const slim of [false, true]) {
        const skin = baseSkin(slim);
        const turned = baseSkin(slim);
        const arm = slim ? 3 : 4;
        // Mark asymmetric patches on the original and their independently mapped positions after a turn.
        const patches = [
            [24, 8, 8, 8], [0, 8, 16, 8], [8, 0, 14, 6], // back, side and top of head
            [32, 20, 20, 20], [40 + arm, 52, 44, 20], [48 + arm, 20, 36, 52],
            [28, 52, 4, 20], [12, 20, 20, 52], // legs swap sides
            [56, 8, 40, 8], [40, 8, 56, 8], [32, 36, 20, 36], // hat and jacket
        ];
        patches.forEach(([x, y, tx, ty], i) => {
            const color = [10 + i * 20, 0, 0, i === 8 ? 128 : 255];
            paint(skin, x, y, 2, 2, color);
            paint(turned, tx, ty, 2, 2, color);
        });
        const pair = frontBack(skin);
        assertHalfMatches(pair, 0, render(skin, { scale: 4 }));
        assertHalfMatches(pair, 1, render(turned, { scale: 4 }));
    }
});

test('angled front/back previews mirror legacy limbs and preserve HD textures', () => {
    const legacy = baseSkin(false, true);
    const hd = baseSkin(false, true, 2);
    const turned = baseSkin(false, true);
    const stripe = [120, 0, 0, 255];
    paint(legacy, 52, 20, 1, 12, stripe);
    paint(hd, 104, 40, 2, 24, stripe);
    paint(turned, 47, 20, 1, 12, stripe);
    const pair = frontBack(legacy);
    assertHalfMatches(pair, 1, render(turned, { scale: 4 }));
    assert.deepEqual(frontBack(hd).data, pair.data);
});

function findPixels(canvas, predicate) {
    const hits = [];
    for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            const rgba = [canvas.data[i], canvas.data[i + 1], canvas.data[i + 2], canvas.data[i + 3]];
            if (predicate(rgba, x, y)) hits.push({ x, y, rgba });
        }
    }
    return hits;
}

test('head outer right face maps u1 to back and u2 to front so back horns never protrude at the front-right temple', () => {
    const skin = baseSkin();
    // Paint red ONLY on the back-top corner of head.outer.right (u=32..34, v=8..9).
    // In Minecraft UV, u=32 is the back (-Z) edge and u=39 is the front (+Z) edge.
    paint(skin, 32, 8, 3, 2, [220, 20, 20, 255]);
    const out = render(skin, { scale: 8 });
    const reds = findPixels(out, ([r, g, b, a]) => a > 0 && r > 180 && g < 60 && b < 60);
    assert.ok(reds.length > 0, 'back horn on head.outer.right should still be visible behind the head top edge');

    // Inner head front-top-left corner is at X = -4, Y = 32, Z = +4 -> screen x = -6 - minX = (-6 - -8.25)*8 = 18.
    // Outer head front-top-left is at X = -4.5, Y = 32.5, Z = +4.5 -> screen x = (-6.75 - -8.25)*8 = 12, y = (-31.375 - -34.75)*8 = 27.
    // A flipped drawRightFace used to paint this red horn right at x in [12, 26], y in [20, 44].
    // Properly oriented at the back (-Z), head.outer.right u=32..34 lies at Z in [-4.5, -1.125],
    // which projects to x >= (-4.5 + 0.5*1.125 - -8.25)*8 = 34.5, strictly behind the front temple!
    const minRedX = Math.min(...reds.map(p => p.x));
    const maxRedY = Math.max(...reds.map(p => p.y));
    assert.ok(minRedX >= 32, `back horn pixels leaked toward front-right temple (minRedX=${minRedX})`);
    assert.ok(maxRedY <= 24, `back horn pixels leaked down onto front-right face (maxRedY=${maxRedY})`);
});

test('head outer back face mirrors horizontally when viewed from the front', () => {
    const skin = baseSkin();
    // On head.outer.back (u=56..63, v=8..15), u=56..57 connects to the character's LEFT side (viewer's RIGHT).
    paint(skin, 56, 8, 2, 2, [220, 20, 20, 255]);
    const out = render(skin, { scale: 8 });
    const reds = findPixels(out, ([r, g, b, a]) => a > 0 && r > 180 && g < 60 && b < 60);
    assert.ok(reds.length > 0, 'inflated top edge of head.outer.back should be visible');
    assert.ok(reds.every(p => p.x > out.width * 0.5), 'character left-back pixels must appear on viewer right half');
});

test('outer left horn is not clipped by inner head top, and head outer back stays behind shoulders', () => {
    const skin = baseSkin();
    // Paint red on head.outer.left back-top (u=53..55, v=8..10).
    paint(skin, 53, 8, 3, 3, [220, 20, 20, 255]);
    const out = render(skin, { scale: 8 });

    // Count red pixels with inner head white vs transparent inner head top: outer.left must cover inner.top identically.
    const skinNoInnerTop = baseSkin();
    paint(skinNoInnerTop, 8, 0, 8, 8, [0, 0, 0, 0]);
    paint(skinNoInnerTop, 53, 8, 3, 3, [220, 20, 20, 255]);
    const outNoInnerTop = render(skinNoInnerTop, { scale: 8 });

    const redCount = findPixels(out, ([r, g, b, a]) => a === 255 && r > 180 && g < 60 && b < 60).length;
    const redCountNoInnerTop = findPixels(outNoInnerTop, ([r, g, b, a]) => a === 255 && r > 180 && g < 60 && b < 60).length;
    assert.equal(redCount, redCountNoInnerTop, 'inner head top must never overwrite outer.left');

    // Verify head.outer.back bottom row (Z=-4.5) never overwrites leftArm.inner.top (Z in [-2,+2]).
    const shoulderOnly = new PixelCanvas(64, 64);
    paint(shoulderOnly, 36, 48, 4, 4, [20, 220, 40, 255]); // leftArm.inner.top = green
    const greenBefore = findPixels(render(shoulderOnly, { scale: 8 }), ([r, g, b, a]) => a === 255 && g === 220 && r === 20 && b === 40).length;
    paint(shoulderOnly, 56, 15, 8, 1, [20, 40, 220, 255]); // head.outer.back bottom row = blue
    const greenAfter = findPixels(render(shoulderOnly, { scale: 8 }), ([r, g, b, a]) => a === 255 && g === 220 && r === 20 && b === 40).length;
    assert.ok(greenBefore > 0);
    assert.equal(greenAfter, greenBefore, 'head.outer.back must stay occluded behind the left shoulder');
});

test('head outer bottom face maps v1 to back and v2 to front in both standard and cute modes', () => {
    for (const cuteMode of [false, true]) {
        const skin = new PixelCanvas(64, 64);
        // Only paint head.outer.bottom: green at v=0 (back edge, -Z), red at v=7 (front edge, +Z).
        paint(skin, 48, 0, 8, 1, [20, 200, 20, 255]);
        paint(skin, 48, 7, 8, 1, [220, 20, 20, 255]);
        const out = render(skin, { scale: 8, cuteMode });
        const greens = findPixels(out, ([r, g, b, a]) => a > 0 && g > 150 && r < 60);
        const reds = findPixels(out, ([r, g, b, a]) => a > 0 && r > 150 && g < 60);
        assert.ok(greens.length > 0 && reds.length > 0, `both bottom edges should render (cuteMode=${cuteMode})`);
        const avgGreenY = greens.reduce((sum, p) => sum + p.y, 0) / greens.length;
        const avgRedY = reds.reduce((sum, p) => sum + p.y, 0) / reds.length;
        // Back edge (-Z) projects higher (smaller y) and further right (larger x) than front edge (+Z).
        assert.ok(avgGreenY < avgRedY, `bottom v1 (back) must render above bottom v2 (front) (cuteMode=${cuteMode})`);
    }
});

test('standard odd-scale render has no semi-transparent cracks and no waist gap', () => {
    for (const slim of [false, true]) {
        const out = render(baseSkin(slim), { scale: 5 });
        const drawn = findPixels(out, ([, , , a]) => a > 0);
        assert.ok(drawn.length > 0);
        assert.ok(drawn.every(({ rgba }) => rgba[3] === 255), 'all drawn pixels on an opaque skin must be fully opaque');

        // Verify a vertical column through the center of the torso & legs has no transparent waist crack.
        const midX = Math.floor(out.width * 0.45);
        const colYs = drawn.filter(p => p.x === midX).map(p => p.y);
        assert.ok(colYs.length > 100);
        assert.equal(colYs.length, colYs[colYs.length - 1] - colYs[0] + 1, 'vertical span through body and leg must have zero hairline gaps');
    }
});

test('semi-transparent overlays composite cleanly and back overlays stay culled behind opaque inner faces', () => {
    const skin = baseSkin();
    paint(skin, 8, 8, 8, 8, [255, 0, 0, 255]);       // head.inner.front = opaque red
    paint(skin, 40, 8, 8, 8, [0, 0, 255, 128]);      // head.outer.front = 50% blue
    paint(skin, 56, 8, 8, 8, [0, 255, 0, 128]);      // head.outer.back  = 50% green (behind inner head)

    for (const overlayInflated of [false, true]) {
        const out = render(skin, { scale: 6, overlayInflated });
        const blended = findPixels(out, ([r, g, b, a]) => a === 255 && r >= 126 && r <= 128 && b >= 127 && b <= 129 && g === 0);
        assert.ok(blended.length > 100, `expected clean red+blue composite on face (overlayInflated=${overlayInflated})`);
        // Where opaque inner front (pure red) + translucent outer front (pure blue) cover the face, back green must NOT bleed through.
        const leakedGreenOnFace = findPixels(out, ([r, g, b, a]) => a === 255 && r < 200 && b < 200 && r > 60 && b > 60 && g > 0);
        assert.equal(leakedGreenOnFace.length, 0, `translucent back face must be culled behind opaque front (overlayInflated=${overlayInflated})`);
    }
});

test('legacy 64x32 per-face mirroring and HD 128x128 textures preserve standard preview pixels', () => {
    const legacy = baseSkin(false, true);
    paint(legacy, 44, 20, 4, 12, [200, 100, 50, 255]); // right arm front -> left arm front
    paint(legacy, 40, 20, 4, 12, [30, 180, 90, 255]);  // right arm right (outer) -> left arm left (outer)
    const modern = new PixelCanvas(64, 64);
    modern.data.set(legacy.data);
    for (const [sx, sy, dx, dy] of [[40, 16, 32, 48], [0, 16, 16, 48]]) {
        for (const [ox, oy, w, h, tx, ty] of [
            [4, 0, 4, 4, 4, 0],
            [8, 0, 4, 4, 8, 0],
            [4, 4, 4, 12, 4, 4],
            [12, 4, 4, 12, 12, 4],
            [0, 4, 4, 12, 8, 4],
            [8, 4, 4, 12, 0, 4],
        ]) {
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                const from = ((sy + oy + y) * 64 + sx + ox + (w - 1 - x)) * 4;
                modern.data.set(legacy.data.slice(from, from + 4), ((dy + ty + y) * 64 + dx + tx + x) * 4);
            }
        }
    }
    assert.deepEqual(render(legacy, { scale: 6 }).data, render(modern, { scale: 6 }).data);
    assert.deepEqual(render(baseSkin(false, false, 1), { scale: 6 }).data, render(baseSkin(false, false, 2), { scale: 6 }).data);
});

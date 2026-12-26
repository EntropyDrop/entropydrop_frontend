const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

const code = buildSync({
    stdin: {
        contents: `
            export * from './skinDiff';
            export * from './skinDiffRenderer';
            export { convertSkinLayoutPixels, upgradeSkinPixelsTo64 } from './skin64';
            export { getSkinPartSpecs } from './skinSymmetry';
        `,
        resolveDir: path.resolve(__dirname, '../src/utils'),
    },
    bundle: true, write: false, platform: 'node', format: 'cjs',
}).outputFiles[0].text;
const mod = { exports: {} };
new Function('module', code)(mod);
const {
    compareSkins, summarizeChanges, convertSkinLayoutPixels, upgradeSkinPixelsTo64, getSkinPartSpecs,
    makeSkinAtlas, drawSkinView, pickSkinTexel, FACE_ANGLES, CHANGE_COLORS,
} = mod.exports;

const blank = (slim = false) => ({ pixels: new Uint8ClampedArray(64 * 64 * 4), slim });
const paint = (skin, x, y, color) => skin.pixels.set(color, (y * 64 + x) * 4);
const blue = [10, 55, 191, 255];
const colorOf = kind => [...Buffer.from(CHANGE_COLORS[kind].slice(1), 'hex'), 255];

function makeCanvas(width = 400, height = 400) {
    const ctx = {
        outlines: [],
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData({ data }) { this.data = data; },
        setTransform(...args) { this.transform = args; },
        resetTransform() {},
        strokeRect(...args) { this.outlines.push(args); },
    };
    return {
        width, height, getContext: () => ctx,
        pixel(x, y) {
            const i = (y * this.width + x) * 4;
            return [...ctx.data.slice(i, i + 4)];
        },
    };
}

for (const slim of [false, true]) {
    const model = slim ? 'slim' : 'classic';
    test(`${model} skins count each of 6 × 6 × 2 face regions once, including inward-facing surfaces`, () => {
        const after = blank(slim);
        after.pixels.fill(255);
        const { changes } = compareSkins(blank(slim), after);
        const perLayer = slim ? 1568 : 1632;
        assert.equal(changes.length, perLayer * 2);
        assert.equal(new Set(changes.map(c => c.index)).size, perLayer * 2);
        assert.equal(new Set(changes.map(c => c.surface)).size, perLayer);
        assert.equal(new Set(changes.map(c => [c.part, c.face, c.layer].join('/'))).size, 72);
        assert.ok(changes.every(c => c.index >= 0 && c.index < 64 * 64 && c.kind === 'added'));
        const totals = summarizeChanges(changes, 'base', 'all');
        assert.deepEqual(totals.byLayer, { all: perLayer * 2, base: perLayer, overlay: perLayer });
        assert.deepEqual(totals.byPart, {
            all: perLayer, head: 384, body: 352, rightArm: slim ? 192 : 224,
            leftArm: slim ? 192 : 224, rightLeg: 224, leftLeg: 224,
        });
        const selected = summarizeChanges(changes, 'overlay', 'leftArm');
        assert.equal(selected.byFace.front, (slim ? 3 : 4) * 12);
        assert.equal(selected.byFace.right, 48);
        assert.equal(selected.byKind.added, selected.byPart.leftArm);
        assert.ok(selected.visible.every(c => c.layer === 'overlay' && c.part === 'leftArm'));
    });

    test(`${model} inspector projects each isolated face in UV order and marks its corresponding overlay pixel`, () => {
        const canvas = makeCanvas(320, 450);
        const ctx = canvas.getContext();
        for (const part of getSkinPartSpecs(slim)) {
            for (const face of part.faces) {
                ctx.outlines.length = 0;
                const [dx, dy] = part.decorOffset;
                const after = blank(slim);
                paint(after, face.u + dx + 1, face.v + dy + 2, blue);
                const [marker] = compareSkins(blank(slim), after).changes;
                drawSkinView(canvas, makeSkinAtlas(after, 'overlay'), part.id, FACE_ANGLES[face.name], marker);
                assert.deepEqual(ctx.outlines, [[1, 2, 1, 1], [1, 2, 1, 1]]);
                const [a, b, c, d, x, y] = ctx.transform;
                assert.equal(pickSkinTexel(canvas, x + 1.5 * a, y + 2.5 * d), marker.index);
                assert.deepEqual(canvas.pixel(Math.floor(x + 1.5 * a), Math.floor(y + 2.5 * d)), blue);
                assert.equal(pickSkinTexel(canvas, 0, 0), undefined);
                assert.ok(a > 0 && Math.abs(b) < 1e-10 && Math.abs(c) < 1e-10);
                assert.equal(Math.sign(d), face.name === 'bottom' ? -1 : 1);
                const scale = .83 * Math.min(canvas.width / face.w, canvas.height / face.h);
                const extra = part.id === 'head' ? 1 : .5;
                assert.ok(Math.abs(a * face.w - (face.w + extra) * scale) < 1e-6);
                assert.ok(Math.abs(Math.abs(d) * face.h - (face.h + extra) * scale) < 1e-6);
                assert.ok(Math.abs(x + a * face.w / 2 - canvas.width / 2) < 1e-6);
                assert.ok(Math.abs(y + d * face.h / 2 - canvas.height / 2) < 1e-6);
            }
        }
    });

    test(`${model} All layers and Overlay use the same raised surface on all six faces of each part`, () => {
        const canvas = makeCanvas(200, 200);
        const opaque = blank(slim);
        opaque.pixels.fill(255);
        const atlases = ['all', 'overlay'].map(layer => makeSkinAtlas(opaque, layer));
        for (const { id, faces, decorOffset: [dx, dy] } of getSkinPartSpecs(slim)) {
            for (const face of faces) {
                const { u, v, w, h, name } = face;
                const scale = 200 * .83 / Math.max(w, h);
                const offset = id === 'head' ? .5 : .25;
                const left = Math.round(100 - (w / 2 + offset) * scale);
                const top = Math.round(100 - (h / 2 + offset) * scale);
                const first = (v + dy + (name === 'bottom' ? h - 1 : 0)) * 64 + u + dx;
                for (const atlas of atlases) {
                    drawSkinView(canvas, atlas, id, FACE_ANGLES[name]);
                    assert.equal(pickSkinTexel(canvas, left, top), first, atlas.layer + '/' + id + '/' + name);
                    assert.equal(pickSkinTexel(canvas, left - 1, top), undefined);
                    assert.equal(pickSkinTexel(canvas, left, top - 1), undefined);
                    assert.equal(pickSkinTexel(canvas, 200 - left, 100), undefined);
                    assert.equal(pickSkinTexel(canvas, 100, 200 - top), undefined);
                }
            }
        }
    });
}

test('added, deleted and alpha-only changes stay distinct even when both layers share a surface', () => {
    const before = blank(), after = blank();
    paint(before, 8, 8, blue);
    paint(after, 8, 8, [...blue.slice(0, 3), 64]);
    paint(before, 40, 8, blue);
    paint(after, 40, 8, [123, 12, 73, 0]);
    paint(after, 4, 53, blue);
    paint(after, 9, 9, [31, 21, 1, 0]); // Invisible RGB.
    paint(after, 0, 0, blue); // Padding.
    const { changes } = compareSkins(before, after);
    assert.equal(changes.length, 3);
    assert.equal(changes[0].surface, changes[1].surface);
    assert.deepEqual(changes.map(c => [c.part, c.face, c.layer, c.kind]), [
        ['head', 'front', 'base', 'modified'], ['head', 'front', 'overlay', 'removed'],
        ['leftLeg', 'front', 'overlay', 'added'],
    ]);
    const filtered = summarizeChanges(changes, 'overlay', 'head');
    assert.deepEqual(filtered.byKind, { added: 0, modified: 0, removed: 1 });
    assert.equal(filtered.byPart.all, 2);
    assert.equal(filtered.byLayer.all, 3);
    assert.deepEqual(filtered.visible, [changes[1]]);
    assert.throws(() => compareSkins(before, { ...after, pixels: new Uint8ClampedArray(4) }), /64×64/);
});

test('model changes use editor resampling, preserve input buffers and exclude unused slim columns', () => {
    const steve = blank();
    for (let x = 0; x < 64; x++) {
        for (let y = 0; y < 64; y++) paint(steve, x, y, [x, y, 8, 255]);
    }
    const saved = steve.pixels.slice();
    const alex = { slim: true, pixels: convertSkinLayoutPixels(steve.pixels, 'alex') };
    assert.deepEqual(steve.pixels, saved);
    assert.equal(alex.pixels[(20 * 64 + 55) * 4 + 3], 0);
    assert.equal(alex.pixels[(52 * 64 + 54) * 4], 55);
    paint(alex, 54, 23, blue);
    assert.equal(compareSkins(steve, alex).changes.length, 0);
    paint(alex, 46, 40, blue);
    const { changes, original } = compareSkins(steve, alex);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].part, 'rightArm');
    assert.equal(original[changes[0].index * 4], 47);
    assert.deepEqual(steve.pixels, saved);
    const restored = { slim: false, pixels: convertSkinLayoutPixels(alex.pixels, 'steve') };
    assert.equal(compareSkins(alex, restored).changes.length, 0);
    assert.equal(restored.pixels[(20 * 64 + 55) * 4 + 3], 255);
});

test('legacy mirrored limbs match the upgraded skin and reveal an edit on the new left leg', () => {
    const legacy = blank();
    paint(legacy, 7, 20, blue);
    const before = { slim: false, pixels: upgradeSkinPixelsTo64(legacy.pixels.subarray(0, 64 * 32 * 4), 64, 32) };
    const after = blank();
    paint(after, 7, 20, blue);
    paint(after, 20, 52, blue);
    assert.equal(compareSkins(before, after).changes.length, 0);
    paint(after, 20, 52, [0, 0, 0, 0]);
    const [change] = compareSkins(before, after).changes;
    assert.deepEqual([change.part, change.face, change.kind], ['leftLeg', 'front', 'removed']);
});

test('the combined difference highlights changes underneath an opaque overlay while ordinary previews stay in color', () => {
    const before = blank(), after = blank();
    paint(before, 41, 9, blue);
    paint(after, 41, 9, blue);
    paint(after, 9, 9, [200, 1, 71, 255]);
    const { changes } = compareSkins(before, after);
    const canvas = makeCanvas();
    drawSkinView(canvas, makeSkinAtlas(after, 'all'), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(96, 96), blue);
    assert.equal(pickSkinTexel(canvas, 96, 96), 9 * 64 + 41);
    drawSkinView(canvas, makeSkinAtlas(after, 'overlay', changes), 'head', FACE_ANGLES.front);
    assert.notDeepEqual(canvas.pixel(96, 96), colorOf('added'));
    drawSkinView(canvas, makeSkinAtlas(after, 'all', changes), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(96, 96), colorOf('added'));
    assert.equal(pickSkinTexel(canvas, 96, 96), 9 * 64 + 9);
});

test('a removed hat pixel stays raised and pickable on the diff, with transparent gaps and no stale hits', () => {
    const before = blank(), after = blank();
    paint(before, 40, 8, blue);
    paint(after, 8, 8, blue);
    const { changes } = compareSkins(before, after);
    const canvas = makeCanvas();
    drawSkinView(canvas, makeSkinAtlas(before, 'all'), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 20), blue);
    drawSkinView(canvas, makeSkinAtlas(after, 'all', changes), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 20), colorOf('removed'));
    assert.equal(pickSkinTexel(canvas, 20, 20), 8 * 64 + 40);
    assert.equal(pickSkinTexel(canvas, 45, 45), 8 * 64 + 40);
    assert.deepEqual(canvas.pixel(70, 70), colorOf('added'));
    assert.equal(pickSkinTexel(canvas, 70, 70), 8 * 64 + 8);
    drawSkinView(canvas, makeSkinAtlas(after, 'all'), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 20), [0, 0, 0, 0]);
    assert.equal(pickSkinTexel(canvas, 20, 20), undefined);
    assert.deepEqual(canvas.pixel(45, 45), blue);
    drawSkinView(canvas, makeSkinAtlas(before, 'base'), 'head', FACE_ANGLES.front);
    assert.equal(pickSkinTexel(canvas, 20, 20), undefined);
    assert.equal(pickSkinTexel(canvas, 45, 45), 8 * 64 + 8);
    drawSkinView(canvas, makeSkinAtlas(before, 'overlay'), 'head', FACE_ANGLES.front);
    assert.equal(pickSkinTexel(canvas, 20, 20), 8 * 64 + 40);
    drawSkinView(canvas, makeSkinAtlas(after, 'overlay', changes), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 20), colorOf('removed'));
    assert.equal(pickSkinTexel(canvas, 20, 20), 8 * 64 + 40);
    assert.equal(pickSkinTexel(canvas, 70, 70), undefined);
    assert.notDeepEqual(canvas.pixel(70, 70), colorOf('added'));
});

test('Overlay keeps transparent gaps and a non-interactive checker underneath the raised texture', () => {
    const skin = blank(), canvas = makeCanvas();
    paint(skin, 8, 8, [255, 0, 0, 255]);
    paint(skin, 41, 8, [0, 0, 255, 128]);
    drawSkinView(canvas, makeSkinAtlas(skin, 'overlay'), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 20), [0, 0, 0, 0]);
    assert.deepEqual(canvas.pixel(45, 40), [57, 57, 57, 255]);
    assert.equal(pickSkinTexel(canvas, 45, 40), undefined);
    assert.deepEqual(canvas.pixel(65, 40), [28, 28, 156, 255]);
    assert.deepEqual(canvas.pixel(65, 20), [0, 0, 255, 128]);
    assert.equal(pickSkinTexel(canvas, 65, 20), 8 * 64 + 41);
});

test('inspecting a deleted outer pixel isolates the front face even if a back texel shows in the overview', () => {
    const before = blank(), after = blank(), canvas = makeCanvas();
    paint(before, 40, 8, blue);
    for (const skin of [before, after]) paint(skin, 63, 8, blue);
    const [marker] = compareSkins(before, after).changes;
    const atlas = makeSkinAtlas(after, 'overlay');
    drawSkinView(canvas, atlas, 'head', FACE_ANGLES.front);
    assert.equal(pickSkinTexel(canvas, 20, 20), 8 * 64 + 63);
    drawSkinView(canvas, atlas, 'head', FACE_ANGLES.front, marker);
    assert.deepEqual(canvas.pixel(20, 20), [0, 0, 0, 0]);
    assert.equal(pickSkinTexel(canvas, 20, 20), undefined);
    const outline = canvas.getContext().transform;
    drawSkinView(canvas, makeSkinAtlas(before, 'overlay'), 'head', FACE_ANGLES.front, marker);
    assert.deepEqual(canvas.getContext().transform, outline);
    assert.equal(pickSkinTexel(canvas, 20, 20), marker.index);
});

test('a translucent hat blends against the actual projected skin and its back only shows beyond the head', () => {
    const skin = blank(), canvas = makeCanvas();
    paint(skin, 8, 8, [255, 0, 0, 255]);
    paint(skin, 41, 8, [0, 0, 255, 128]);
    paint(skin, 63, 8, blue);
    drawSkinView(canvas, makeSkinAtlas(skin, 'all'), 'head', FACE_ANGLES.front);
    assert.deepEqual(canvas.pixel(20, 40), blue);
    assert.equal(pickSkinTexel(canvas, 20, 40), 8 * 64 + 63);
    assert.deepEqual(canvas.pixel(45, 40), [255, 0, 0, 255]);
    assert.deepEqual(canvas.pixel(65, 40), [127, 0, 128, 255]);
    assert.deepEqual(canvas.pixel(65, 20), [0, 0, 255, 128]);
});

test('an overhanging hat stays in front of the shoulder while its rear surface stays behind', () => {
    // At this scale the shoulder starts at (270, 200) and the hat ends at (280, 210).
    const skin = blank(), canvas = makeCanvas(380, 720);
    paint(skin, 56, 15, blue);
    drawSkinView(canvas, makeSkinAtlas(skin, 'all'), 'all', FACE_ANGLES.front);
    assert.equal(pickSkinTexel(canvas, 275, 195), 15 * 64 + 56);
    assert.equal(pickSkinTexel(canvas, 275, 205), 52 * 64 + 36);
    paint(skin, 47, 15, blue);
    drawSkinView(canvas, makeSkinAtlas(skin, 'all'), 'all', FACE_ANGLES.front);
    assert.equal(pickSkinTexel(canvas, 275, 205), 15 * 64 + 47);
});

test('the tilted front and side of a raised hat meet without cracks and pick the correct outer UVs', () => {
    const skin = blank(), canvas = makeCanvas();
    const angle = { yaw: 45, pitch: 0 };
    for (let x = 40; x < 56; x++) paint(skin, x, 11, blue);
    drawSkinView(canvas, makeSkinAtlas(skin, 'all'), 'head', angle);
    // The front projects to the left half, with its last column next to the side's first.
    assert.equal(pickSkinTexel(canvas, 20, 188), 11 * 64 + 40);
    assert.equal(pickSkinTexel(canvas, 199, 188), 11 * 64 + 47);
    assert.equal(pickSkinTexel(canvas, 200, 188), 11 * 64 + 48);
    assert.equal(pickSkinTexel(canvas, 380, 188), 11 * 64 + 55);
    for (let x = 14; x < 386; x++) assert.equal(canvas.pixel(x, 188)[3], 255);
    drawSkinView(canvas, makeSkinAtlas(skin, 'base'), 'head', angle);
    assert.equal(pickSkinTexel(canvas, 20, 188), undefined);
    assert.equal(pickSkinTexel(canvas, 380, 188), undefined);
});

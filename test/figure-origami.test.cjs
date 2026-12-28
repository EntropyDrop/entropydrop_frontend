const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build, buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const engineCode = buildSync({
    stdin: {
        contents: `
            export * from './src/pages/figure/origami/origamiModels';
            export * from './src/pages/figure/origami/origamiLayout';
            export * from './src/pages/figure/origami/origamiDualLayer';
            export * from './src/pages/figure/origami/origamiEngine';
            export * from './src/pages/figure/origami/origamiFoldAnimation';
            export { createCanvas, processSkin } from './src/lib/minefigure/web_sticker/src/sticker/skinHelper.js';
            export { createFigureSource, figureOrigamiPath } from './src/pages/figure/print/figureSource';
            export * from './src/pages/figure/helpers';
            export { default as enLocale } from './src/constants/locales/en';
            export { default as zhLocale } from './src/constants/locales/zh-hans';
        `,
        resolveDir: path.resolve(__dirname, '..'),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
}).outputFiles[0].text;

const engineModule = { exports: {} };
const engineBlobs = new Map();
let blobSeq = 0;
const engineContext = {
    module: engineModule,
    exports: engineModule.exports,
    require,
    console,
    Blob,
    AbortController,
    DOMException,
    URLSearchParams,
    URL: {
        createObjectURL(blob) {
            const url = `blob:origami-${++blobSeq}`;
            engineBlobs.set(url, blob);
            return url;
        },
        revokeObjectURL(url) {
            engineBlobs.delete(url);
        },
    },
};
vm.runInNewContext(engineCode, engineContext);
const engine = engineModule.exports;

function makeSkinCanvas({ legacy = false, slim = false, fillAllOverlay = false, markPixels = [] } = {}) {
    const canvas = engine.createCanvas(64, legacy ? 32 : 64);
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(64, canvas.height);
    const data = imgData.data;
    const fillRect = (x0, y0, w, h, rgba) => {
        for (let y = y0; y < y0 + h && y < canvas.height; y++) {
            for (let x = x0; x < x0 + w; x++) {
                const idx = (y * 64 + x) * 4;
                data[idx] = rgba[0];
                data[idx + 1] = rgba[1];
                data[idx + 2] = rgba[2];
                data[idx + 3] = rgba[3];
            }
        }
    };
    fillRect(0, 0, 32, 16, [180, 140, 110, 255]);
    fillRect(0, 16, 56, 16, [50, 110, 180, 255]);
    if (!legacy) {
        fillRect(16, 48, 32, 16, [50, 110, 180, 255]);
        if (fillAllOverlay) {
            fillRect(32, 0, 32, 16, [220, 70, 60, 255]); // hat overlay
            fillRect(0, 32, 56, 16, [60, 180, 120, 255]); // torso + right arm/leg overlay
            fillRect(0, 48, 16, 16, [60, 180, 120, 255]); // left leg overlay
            fillRect(48, 48, 16, 16, [60, 180, 120, 255]); // left arm overlay
        }
        if (slim) {
            const idx = (52 * 64 + 47) * 4;
            data[idx + 3] = 0;
        }
    }
    for (const [x, y, rgba] of markPixels) {
        const idx = (y * 64 + x) * 4;
        data[idx] = rgba[0];
        data[idx + 1] = rgba[1];
        data[idx + 2] = rgba[2];
        data[idx + 3] = rgba[3];
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
}

function rectsOverlap(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function edgeKey(a, b) {
    return [a.join(','), b.join(',')].sort().join('|');
}

function polygonEdges(points) {
    return points.map((p, i) => edgeKey(p, points[(i + 1) % points.length]));
}

for (const isSlim of [false, true]) {
    test(`classic ${isSlim ? 'slim (Alex)' : 'standard (Steve)'} PAPER-STD-10cm A4 layout fits safely with zero overlap`, () => {
        const layout = engine.buildOrigamiLayout(isSlim, 'paper-std-10cm');
        assert.equal(layout.modelName, 'PAPER-STD-10cm');
        assert.equal(layout.shape, 'standard');
        assert.equal(layout.pageWidthMm, 210);
        assert.equal(layout.pageHeightMm, 297);
        assert.equal(layout.heightCm, 10);
        assert.equal(layout.basePages.length, 1);
        assert.equal(layout.basePages[0].role, 'all');
        assert.equal(layout.parts.length, 6);

        const armW = isSlim ? 3 : 4;
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'head').sizePx), [8, 8, 8]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'torso').sizePx), [8, 12, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'rightArm').sizePx), [armW, 12, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'leftArm').sizePx), [armW, 12, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'rightLeg').sizePx), [4, 12, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'leftLeg').sizePx), [4, 12, 4]);

        for (const [index, part] of layout.parts.entries()) {
            assert.equal(part.faces.length, 6, `${part.id} has 6 cuboid faces`);
            assert.equal(part.tabs.length, 7, `${part.id} has exactly 7 glue tabs`);
            assert.equal(part.foldLines.length, 12, `${part.id} has 5 body + 7 tab fold lines`);
            assert.equal(part.cutPolygon.length, 26, `${part.id} has a single 26-vertex closed cut outline`);

            for (const [x, y] of part.cutPolygon) {
                assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6, `${part.id} x=${x} within horizontal margin`);
                assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM, `${part.id} y=${y} within vertical safe cut area`);
            }

            for (const other of layout.parts.slice(index + 1)) {
                assert.equal(rectsOverlap(part.bounds, other.bounds), false, `${part.id} overlaps ${other.id}`);
            }
            assert.equal(rectsOverlap(part.bounds, layout.infoArea), false, `${part.id} overlaps infoArea`);
        }
    });

    test(`cute ${isSlim ? 'slim (Alex)' : 'standard (Steve)'} PAPER-CUTE-10cm 2-page A4 layout fits safely with tapered torso and zero overlap`, () => {
        const layout = engine.buildOrigamiLayout(isSlim, 'paper-cute-10cm');
        assert.equal(layout.modelName, 'PAPER-CUTE-10cm');
        assert.equal(layout.shape, 'cute');
        assert.equal(layout.heightCm, 10);
        assert.equal(layout.basePages.length, 2);
        assert.equal(layout.basePages[0].role, 'headTorso');
        assert.equal(layout.basePages[1].role, 'limbs');
        assert.equal(layout.parts.length, 6);

        const armW = isSlim ? 3 : 4;
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'head').sizePx), [8, 8, 8]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'torso').sizePx), [8, 8, 4]);
        assert.equal(layout.parts.find(p => p.id === 'torso').taper, 0.3);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'rightArm').sizePx), [armW, 8, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'leftArm').sizePx), [armW, 8, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'rightLeg').sizePx), [4, 8, 4]);
        assert.deepEqual(Array.from(layout.parts.find(p => p.id === 'leftLeg').sizePx), [4, 8, 4]);

        for (const basePage of layout.basePages) {
            const expectedCount = basePage.role === 'headTorso' ? 2 : 4;
            assert.equal(basePage.parts.length, expectedCount);
            for (const [index, part] of basePage.parts.entries()) {
                assert.equal(part.faces.length, 6);
                assert.equal(part.tabs.length, 7);
                assert.equal(part.foldLines.length, 12);
                assert.equal(part.cutPolygon.length, part.id === 'torso' ? 28 : 26, `${part.id} closed cut polygon`);

                for (const [x, y] of part.cutPolygon) {
                    assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6, `P${basePage.pageNumber} ${part.id} x=${x} within margin`);
                    assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM, `P${basePage.pageNumber} ${part.id} y=${y} within safe cut area`);
                }
                for (const other of basePage.parts.slice(index + 1)) {
                    assert.equal(rectsOverlap(part.bounds, other.bounds), false, `P${basePage.pageNumber} ${part.id} overlaps ${other.id}`);
                }
                assert.equal(rectsOverlap(part.bounds, basePage.infoArea), false, `P${basePage.pageNumber} ${part.id} overlaps infoArea`);
            }

            const svg = engine.generateOrigamiBasePageSvg(basePage);
            assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
            assert.equal((svg.match(/<path id="cut-/g) || []).length, expectedCount);
            assert.equal((svg.match(/<path id="fold-/g) || []).length, expectedCount);
            assert.doesNotMatch(svg, /<rect|<image/);
        }
    });

    test(`13cm models (${isSlim ? 'slim' : 'standard'}): PAPER-STD-13cm (2 base pages) and PAPER-CUTE-13cm (3 base pages w/ rotated head) fit safely with zero overlap`, () => {
        // 1) PAPER-STD-13cm: 2 base pages (headTorso + limbs)
        const std13 = engine.buildOrigamiLayout(isSlim, 'paper-std-13cm');
        assert.equal(std13.modelName, 'PAPER-STD-13cm');
        assert.equal(std13.shape, 'standard');
        assert.equal(std13.heightCm, 13);
        assert.equal(std13.basePages.length, 2);
        assert.deepEqual(Array.from(std13.basePages, p => p.role), ['headTorso', 'limbs']);
        for (const basePage of std13.basePages) {
            const expectedCount = basePage.role === 'headTorso' ? 2 : 4;
            assert.equal(basePage.parts.length, expectedCount);
            for (const [index, part] of basePage.parts.entries()) {
                assert.equal(part.cutPolygon.length, 26);
                for (const [x, y] of part.cutPolygon) {
                    assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6, `STD-13 P${basePage.pageNumber} ${part.id} x=${x} within margin`);
                    assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM, `STD-13 P${basePage.pageNumber} ${part.id} y=${y} within safe cut area`);
                }
                for (const other of basePage.parts.slice(index + 1)) {
                    assert.equal(rectsOverlap(part.bounds, other.bounds), false, `STD-13 P${basePage.pageNumber} ${part.id} overlaps ${other.id}`);
                }
                assert.equal(rectsOverlap(part.bounds, basePage.infoArea), false);
            }
            const svg = engine.generateOrigamiBasePageSvg(basePage);
            assert.equal((svg.match(/<path id="cut-/g) || []).length, expectedCount);
        }

        // 2) PAPER-CUTE-13cm: 3 base pages (head rotated 90° + tapered torso + limbs)
        const cute13 = engine.buildOrigamiLayout(isSlim, 'paper-cute-13cm');
        assert.equal(cute13.modelName, 'PAPER-CUTE-13cm');
        assert.equal(cute13.shape, 'cute');
        assert.equal(cute13.heightCm, 13);
        assert.equal(cute13.basePages.length, 3);
        assert.deepEqual(Array.from(cute13.basePages, p => p.role), ['head', 'torso', 'limbs']);
        const head13 = cute13.parts.find(p => p.id === 'head');
        assert.ok(head13.bounds.height > head13.bounds.width, 'PAPER-CUTE-13cm head is rotated 90° so it fits within A4 width');
        for (const basePage of cute13.basePages) {
            const expectedCount = basePage.role === 'limbs' ? 4 : 1;
            assert.equal(basePage.parts.length, expectedCount);
            for (const [index, part] of basePage.parts.entries()) {
                assert.equal(part.cutPolygon.length, part.id === 'torso' ? 28 : 26);
                for (const [x, y] of part.cutPolygon) {
                    assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6, `CUTE-13 P${basePage.pageNumber} ${part.id} x=${x} within margin`);
                    assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM, `CUTE-13 P${basePage.pageNumber} ${part.id} y=${y} within safe cut area`);
                }
                for (const other of basePage.parts.slice(index + 1)) {
                    assert.equal(rectsOverlap(part.bounds, other.bounds), false, `CUTE-13 P${basePage.pageNumber} ${part.id} overlaps ${other.id}`);
                }
                assert.equal(rectsOverlap(part.bounds, basePage.infoArea), false);
            }
            const svg = engine.generateOrigamiBasePageSvg(basePage);
            assert.equal((svg.match(/<path id="cut-/g) || []).length, expectedCount);
        }
    });
}

test('face extraction flips bottom UV vertically, merges outer layer into base when enabled, and mirrors 64x32 legacy skins', () => {
    const canvas = makeSkinCanvas({
        markPixels: [
            [16, 0, [255, 0, 0, 255]],
            [16, 7, [0, 255, 0, 255]],
            [40, 8, [0, 0, 255, 255]],
        ],
    });
    const skin = engine.processSkin(canvas, 0.5);
    const layout = engine.buildOrigamiLayout(skin.isSlim);

    const withOverlay = engine.extractPartFaceCanvases(skin.data, layout, true);
    const withoutOverlay = engine.extractPartFaceCanvases(skin.data, layout, false);

    const bottomPixels = withOverlay.head.bottom.getContext('2d').getImageData(0, 0, 8, 8).data;
    assert.deepEqual(Array.from(bottomPixels.slice(0, 4)), [0, 255, 0, 255], 'bottom dy=0 matches front edge');
    const lastRowIdx = 7 * 8 * 4;
    assert.deepEqual(Array.from(bottomPixels.slice(lastRowIdx, lastRowIdx + 4)), [255, 0, 0, 255], 'bottom dy=7 matches back edge');

    const frontOn = withOverlay.head.front.getContext('2d').getImageData(0, 0, 8, 8).data;
    const frontOff = withoutOverlay.head.front.getContext('2d').getImageData(0, 0, 8, 8).data;
    assert.deepEqual(Array.from(frontOn.slice(0, 4)), [0, 0, 255, 255]);
    assert.deepEqual(Array.from(frontOff.slice(0, 4)), [180, 140, 110, 255]);

    const legacySkin = engine.processSkin(makeSkinCanvas({ legacy: true }), 0.5);
    assert.equal(legacySkin.width, 64);
    assert.equal(legacySkin.height, 64);
    assert.equal(legacySkin.isSlim, false);
});

test('dual-layer support algorithm segments islands, traces hollow cutouts, and sizes 1-piece equilateral triangular supports', () => {
    const mm = 3.125;

    // 1) Solid 8x8 patch -> 4 symmetric corner-inset key voxels, all 1-piece equilateral triangle supports
    const solid8x8 = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) solid8x8.push([x, y]);
    const anchors8x8 = engine.selectKeySupportVoxels(solid8x8);
    assert.deepEqual(
        Array.from(anchors8x8, p => Array.from(p)),
        [[1, 1], [6, 1], [1, 6], [6, 6]],
        'solid 8x8 gets 4 symmetric corner-inset anchors',
    );
    for (const pt of anchors8x8) {
        const sized = engine.sizeTriangleSupport(solid8x8, pt, mm);
        assert.equal(sized.kind, 'triangle');
        assert.ok(sized.sideMm > 2.5);
    }

    // 2) Thin 8x1 headband strip -> evenly spaced triangle supports hidden within 1px height
    const strip8x1 = Array.from({ length: 8 }, (_, x) => [x, 0]);
    const anchorsStrip = engine.selectKeySupportVoxels(strip8x1);
    assert.ok(anchorsStrip.length >= 2 && anchorsStrip.length <= 3, '8x1 strip gets 2-3 spaced supports');
    for (const pt of anchorsStrip) {
        const sized = engine.sizeTriangleSupport(strip8x1, pt, mm);
        assert.equal(sized.kind, 'triangle');
        assert.ok(sized.sideMm * (Math.sqrt(3) / 2) < mm, 'triangle altitude stays strictly inside 1px strip width');
    }

    // 3) Single isolated 1x1 voxel -> 1 triangle support strictly smaller than one 3.125 mm pixel
    const dot1x1 = [[3, 4]];
    const anchorsDot = engine.selectKeySupportVoxels(dot1x1);
    assert.deepEqual(Array.from(anchorsDot, p => Array.from(p)), [[3, 4]]);
    const dotSized = engine.sizeTriangleSupport(dot1x1, anchorsDot[0], mm);
    assert.equal(dotSized.kind, 'triangle');
    assert.ok(dotSized.sideMm < mm, 'single-voxel triangle support stays hidden behind 1x1 voxel');

    // 4) Hollow 5x5 helmet visor (center 3x1 eye slot cut out) -> produces 2 boundary loops (outer + inner hole)
    const hollow = [];
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
            if (y === 2 && x >= 1 && x <= 3) continue;
            hollow.push([x, y]);
        }
    }
    const loops = engine.tracePixelBoundaryLoops(hollow);
    assert.equal(loops.length, 2, 'hollow visor produces outer perimeter + inner eye cutout loop');

    // 5) 4-connected geodesic stability: 3x3 centered, 4x4 & 5x5 4-corner (no seesaw), 4x1 2-end, U-shape supports both legs across air, staircase supports middle bend
    const gridToPixels = rows => {
        const pts = [];
        rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') pts.push([x, y]); }));
        return pts;
    };
    const normPts = pts => Array.from(pts, p => Array.from(p));

    assert.deepEqual(normPts(engine.selectKeySupportVoxels(gridToPixels(['###', '###', '###']))), [[1, 1]], '3x3 centered');
    assert.deepEqual(normPts(engine.selectKeySupportVoxels(gridToPixels(['####']))), [[0, 0], [3, 0]], '4x1 bridged at both ends');
    assert.deepEqual(
        normPts(engine.selectKeySupportVoxels(gridToPixels(['####', '####', '####', '####']))),
        [[0, 0], [3, 0], [0, 3], [3, 3]],
        '4x4 gets 4 symmetric corner supports instead of 1 off-center support',
    );
    assert.deepEqual(
        normPts(engine.selectKeySupportVoxels(gridToPixels(['#####', '#####', '#####', '#####', '#####']))),
        [[1, 1], [3, 1], [1, 3], [3, 3]],
        '5x5 gets 4 symmetric inset supports (no diagonal seesaw)',
    );
    const uSupports = normPts(engine.selectKeySupportVoxels(gridToPixels(['####', '#..#', '#..#', '#..#'])));
    assert.ok(uSupports.some(([x, y]) => x === 0 && y === 3), 'narrow U-shape supports left hanging leg');
    assert.ok(uSupports.some(([x, y]) => x === 3 && y === 3), 'narrow U-shape supports right hanging leg (geodesic does not jump across air)');
    assert.ok(uSupports.length >= 3, 'narrow U-shape also braces top bridge');

    const stairSupports = normPts(engine.selectKeySupportVoxels(gridToPixels(['##..', '.##.', '..##', '...#'])));
    assert.equal(stairSupports.length, 3, '7px 1-wide diagonal staircase gets 3 supports (both ends + middle bend)');

    // 6) Pure diagonally-touching pixels are split into separate 4-connected islands, each with its own support
    const diagSkin = engine.processSkin(makeSkinCanvas({
        markPixels: [
            [40, 8, [255, 0, 0, 255]],
            [41, 9, [0, 255, 0, 255]],
            [42, 10, [0, 0, 255, 255]],
        ],
    }), 0.5);
    const diagPlan = engine.buildDualLayerPlan(engine.buildOrigamiLayout(false, 'paper-std-10cm'), diagSkin.data);
    assert.equal(diagPlan.islands.length, 3, 'diagonally-touching voxels are strictly split into 3 separate islands');
    assert.equal(diagPlan.supportCount, 3, 'every diagonal-only voxel gets its own L-support');
});

for (const modelId of ['paper-std-10cm', 'paper-std-13cm', 'paper-cute-10cm', 'paper-cute-13cm']) {
    test(`dual-layer A4 packing (${modelId}) places all islands & triangular supports inside safe bounds with zero overlap even on 100% overlay skins`, () => {
        const markPixels = [];
        for (let y = 8; y < 16; y++) for (let x = 40; x < 48; x++) markPixels.push([x, y, [0, 0, 0, 0]]);
        for (let x = 40; x < 48; x++) markPixels.push([x, 8, [255, 200, 40, 255]]);
        markPixels.push([43, 12, [40, 220, 255, 255]]);
        for (let y = 14; y < 16; y++) for (let x = 40; x < 42; x++) markPixels.push([x, y, [200, 40, 200, 255]]);

        const skin = engine.processSkin(makeSkinCanvas({ fillAllOverlay: true, markPixels }), 0.5);
        const layout = engine.buildOrigamiLayout(skin.isSlim, modelId);
        const plan = engine.buildDualLayerPlan(layout, skin.data);

        assert.ok(plan.islands.length >= 36, 'extracts islands across all faces');
        assert.ok(plan.supportCount > 0, 'generates equilateral triangle supports');
        assert.equal(plan.supports.length, plan.supportCount);
        assert.ok(plan.supports.every(s => s.kind === 'triangle'), 'every support uses the 1-piece equilateral triangular prism');

        const expectedStartPage = layout.basePages.length + 1;
        assert.equal(plan.overlayPages[0].pageNumber, expectedStartPage, `${modelId} overlay starts on Page ${expectedStartPage}`);

        if (layout.shape === 'cute') {
            const torsoFrontIsland = plan.islands.find(i => i.partId === 'torso' && i.faceName === 'front');
            assert.ok(torsoFrontIsland, 'Cute torso front overlay extracted');
            assert.equal(torsoFrontIsland.taperTopFactor, 0.3, 'Cute torso front overlay inherits CUTE_TAPER (0.3)');
            const placedTorsoFront = plan.overlayPages.flatMap(p => p.islands).find(p => p.island === torsoFrontIsland);
            assert.ok(placedTorsoFront);
            const [p0, p1, p2, p3] = placedTorsoFront.cutLoopsMm[0];
            const topW = Math.abs(p1[0] - p0[0]);
            const botW = Math.abs(p2[0] - p3[0]);
            assert.ok(Math.abs(topW / botW - 0.7) < 1e-3, `Cute torso front overlay top/bottom width ratio (${topW}/${botW}) should equal 0.7`);
        }

        // Every support anchor mounts strictly inside (0, 1) x (0, 1) on its base face
        for (const sup of plan.supports) {
            assert.ok(sup.baseU > 0 && sup.baseU < 1, `support #${sup.index} baseU=${sup.baseU} inside base face`);
            assert.ok(sup.baseV > 0 && sup.baseV < 1, `support #${sup.index} baseV=${sup.baseV} inside base face`);
        }

        for (const island of plan.islands) {
            assert.ok(island.supports.length >= 1, `${island.id} has at least 1 support`);
            const pixelSet = new Set(island.pixels.map(([x, y]) => `${x},${y}`));
            for (const sup of island.supports) {
                assert.ok(pixelSet.has(`${sup.x},${sup.y}`), `${island.id} support #${sup.index} sits on an occupied pixel`);
            }
        }

        assert.ok(plan.overlayPages.length >= 1);
        for (const page of plan.overlayPages) {
            const boxes = [
                ...page.islands.map(i => ({ id: `island-${i.island.id}`, x: i.x, y: i.y, width: i.widthMm, height: i.heightMm })),
                ...page.supports.map(s => ({ id: `support-${s.anchor.index}`, ...s.bounds })),
            ];
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    assert.equal(rectsOverlap(boxes[i], boxes[j]), false, `${boxes[i].id} overlaps ${boxes[j].id}`);
                }
            }
            for (const placed of page.islands) {
                for (const loop of placed.cutLoopsMm) {
                    for (const [x, y] of loop) {
                        assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6);
                        assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM);
                    }
                }
            }
            for (const placed of page.supports) {
                assert.equal(placed.pieces.length, 1, 'triangle support is 1 unfolded piece');
                const [piece] = placed.pieces;
                assert.equal(piece.foldLines.length, 7);
                assert.ok(piece.foldLines.every(l => l.kind === 'mountain'));
                assert.equal(piece.glueTabPolygons.length, 5, 'two end flaps, one seam tab and two auxiliary glue tabs');
                const [top, bottom, , topTab, bottomTab] = piece.glueTabPolygons;
                const cuts = new Set(polygonEdges(piece.cutPolygon));
                const folds = new Set(piece.foldLines.map(line => edgeKey(line.from, line.to)));
                for (const [end, tab] of [[top, topTab], [bottom, bottomTab]]) {
                    const endEdges = polygonEdges(end);
                    const shared = polygonEdges(tab).filter(edge => endEdges.includes(edge));
                    assert.equal(shared.length, 1, 'each auxiliary tab shares one edge with its end flap');
                    assert.ok(folds.has(shared[0]) && !cuts.has(shared[0]), 'the tab stays attached at its fold');
                    assert.ok(polygonEdges(tab).every(edge => edge === shared[0] || cuts.has(edge)), 'all exposed tab edges are cut');
                }
                const expectedWallW = 3 * placed.anchor.sideMm;
                assert.ok(Math.abs(placed.pieces[0].wallRect.width - expectedWallW) < 0.02, 'wall strip consists of 3 equal equilateral sides');
                assert.ok(placed.bounds.width > expectedWallW + 0.9, 'bounds extend past 3-wall strip with the extra self-gluing segment');
                for (const [x, y] of piece.cutPolygon) {
                    assert.ok(x >= placed.bounds.x - 1e-6 && x <= placed.bounds.x + placed.bounds.width + 1e-6);
                    assert.ok(y >= placed.bounds.y - 1e-6 && y <= placed.bounds.y + placed.bounds.height + 1e-6);
                    assert.ok(x >= engine.PAGE_MARGIN_X_MM - 1e-6 && x <= 210 - engine.PAGE_MARGIN_X_MM + 1e-6);
                    assert.ok(y >= engine.CUT_SAFE_TOP_MM && y <= engine.CUT_SAFE_BOTTOM_MM);
                }
            }

            const svg = engine.generateOverlayPageSvg(page);
            assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
            assert.match(svg, /<g id="cut-lines"/);
            assert.match(svg, /<g id="fold-lines"/);
            assert.doesNotMatch(svg, /<rect|<image/);
        }
    });
}

test('dual-layer outer skin dimensions and standoffs match MCModal (MC.tsx) ratios for STD and CUTE models', () => {
    const approx = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: got ${a}, expected ${b}`);

    // 1) PAPER-STD-10cm (Steve & Slim): Head 8->9 (+1 unit, +0.5/side), Body/Limbs +0.5 unit (+0.25/side)
    for (const isSlim of [false, true]) {
        const stdLayout = engine.buildOrigamiLayout(isSlim, 'paper-std-10cm');
        const mm = 100 / 32; // 3.125 mm
        const head = stdLayout.parts.find(p => p.id === 'head');
        const headFront = engine.getOverlayFaceMetrics(head, head.faces.find(f => f.name === 'front'), 'paper-std-10cm');
        approx(headFront.outerWidthMm, 9 * mm, 'STD head outer width = 9 units');
        approx(headFront.outerHeightMm, 9 * mm, 'STD head outer height = 9 units');
        approx(headFront.standoffMm, 0.5 * mm, 'STD head standoff = 0.5 unit');

        const torso = stdLayout.parts.find(p => p.id === 'torso');
        const torsoFront = engine.getOverlayFaceMetrics(torso, torso.faces.find(f => f.name === 'front'), 'paper-std-10cm');
        const torsoLeft = engine.getOverlayFaceMetrics(torso, torso.faces.find(f => f.name === 'left'), 'paper-std-10cm');
        approx(torsoFront.outerWidthMm, 8.5 * mm, 'STD torso front outer width = 8.5 units');
        approx(torsoFront.outerHeightMm, 12.5 * mm, 'STD torso front outer height = 12.5 units');
        approx(torsoFront.standoffMm, 0.25 * mm, 'STD torso front standoff = 0.25 unit');
        approx(torsoLeft.outerWidthMm, 4.5 * mm, 'STD torso side outer width = 4.5 units');
        approx(torsoLeft.standoffMm, 0.25 * mm, 'STD torso side standoff = 0.25 unit');

        const armW = isSlim ? 3 : 4;
        const arm = stdLayout.parts.find(p => p.id === 'rightArm');
        const armFront = engine.getOverlayFaceMetrics(arm, arm.faces.find(f => f.name === 'front'), 'paper-std-10cm');
        approx(armFront.outerWidthMm, (armW + 0.5) * mm, `STD arm (${armW}px) outer width = ${armW + 0.5} units`);
        approx(armFront.outerHeightMm, 12.5 * mm, 'STD arm outer height = 12.5 units');
        approx(armFront.standoffMm, 0.25 * mm, 'STD arm standoff = 0.25 unit');
    }

    // 2) PAPER-CUTE-10cm: Head 9x9x9, Body [8.5, 8.5, 4.5] scaled [0.85, 0.85, 1] with 0.3 taper, Limbs +0.5 scaled [0.85, 0.85, 1]
    const cuteLayout = engine.buildOrigamiLayout(false, 'paper-cute-10cm');
    const cmm = 100 / 21.6;
    const cHead = cuteLayout.parts.find(p => p.id === 'head');
    const cHeadFront = engine.getOverlayFaceMetrics(cHead, cHead.faces.find(f => f.name === 'front'), 'paper-cute-10cm');
    approx(cHeadFront.outerWidthMm, 9 * cmm, 'CUTE head outer width = 9 units');
    approx(cHeadFront.standoffMm, 0.5 * cmm, 'CUTE head standoff = 0.5 unit');

    const cTorso = cuteLayout.parts.find(p => p.id === 'torso');
    const cTorsoFront = engine.getOverlayFaceMetrics(cTorso, cTorso.faces.find(f => f.name === 'front'), 'paper-cute-10cm');
    const cTorsoTop = engine.getOverlayFaceMetrics(cTorso, cTorso.faces.find(f => f.name === 'top'), 'paper-cute-10cm');
    const cTorsoLeft = engine.getOverlayFaceMetrics(cTorso, cTorso.faces.find(f => f.name === 'left'), 'paper-cute-10cm');
    approx(cTorsoFront.outerWidthMm, 8.5 * 0.85 * cmm, 'CUTE torso front outer bottom width');
    approx(cTorsoFront.outerHeightMm, 8.5 * 0.85 * cmm, 'CUTE torso front outer height');
    approx(cTorsoFront.standoffMm, 0.25 * cmm, 'CUTE torso front standoff = 0.25 unit (Z scale 1)');
    approx(cTorsoTop.outerWidthMm, 8.5 * 0.7 * 0.85 * cmm, 'CUTE torso top outer width = 0.7x bottom');
    approx(cTorsoTop.outerHeightMm, 4.5 * cmm, 'CUTE torso top outer depth = 4.5 units');
    approx(cTorsoTop.standoffMm, 0.25 * 0.85 * cmm, 'CUTE torso top standoff = 0.25 * 0.85 unit');
    const tilt = Math.atan(0.15);
    approx(cTorsoLeft.outerWidthMm, 4.5 * cmm, 'CUTE torso side outer depth = 4.5 units');
    approx(cTorsoLeft.outerHeightMm, Math.hypot(8.5 * 0.85 * cmm, 8.5 * 0.85 * 0.15 * cmm), 'CUTE torso side outer slanted height');
    approx(cTorsoLeft.standoffMm, 0.25 * 0.85 * 0.85 * cmm * Math.cos(tilt), 'CUTE torso side perpendicular standoff');

    // 3) Verify actual packed A4 island dimensions match MCModal outer dimensions (not unscaled inner base!)
    const skin = engine.processSkin(makeSkinCanvas({ fillAllOverlay: true }), 0.5);
    const stdPlan = engine.buildDualLayerPlan(engine.buildOrigamiLayout(false, 'paper-std-10cm'), skin.data);
    const placedHeadFront = stdPlan.overlayPages.flatMap(p => p.islands).find(p => p.island.partId === 'head' && p.island.faceName === 'front');
    assert.ok(placedHeadFront);
    approx(placedHeadFront.widthMm, 9 * (100 / 32), 'packed A4 STD head overlay width is 28.125mm (9 units), not 25mm');
    approx(placedHeadFront.heightMm, 9 * (100 / 32), 'packed A4 STD head overlay height is 28.125mm (9 units), not 25mm');
    approx(placedHeadFront.island.supports[0].standoffMm, 0.5 * (100 / 32), 'head L-support height is 1.563mm');

    // 4) Single corner pixel [0, 0] on inflated Head still anchors strictly inside base face & behind outer pixel
    const cornerHead = engine.buildOrigamiLayout(false, 'paper-std-10cm').parts.find(p => p.id === 'head');
    const cornerFace = cornerHead.faces.find(f => f.name === 'front');
    const cornerMetrics = engine.getOverlayFaceMetrics(cornerHead, cornerFace, 'paper-std-10cm');
    const cornerPlacement = engine.computeSupportPlacement(cornerMetrics, cornerFace, [[0, 0]], [0, 0], 1.4);
    assert.ok(cornerPlacement.baseU > 0 && cornerPlacement.baseU < 0.125, 'corner anchor shifts inside base face');
    assert.ok(cornerPlacement.baseV > 0 && cornerPlacement.baseV < 0.125, 'corner anchor shifts inside base face vertically');
    assert.ok(Math.abs(cornerPlacement.faceOffsetXMm) + cornerPlacement.sideMm / 2 < cornerMetrics.baseWidthMm / 2, 'corner triangle does not overhang base edge');
});

test('dual-layer base sheets mark every support anchor on the inner-layer skin with an equilateral triangle and centered sequence number', () => {
    const skin = engine.processSkin(makeSkinCanvas({ fillAllOverlay: true }), 0.5);

    // 1) Verify exact equilateral triangle & incenter (centroid) math across all 4 models (including rotated & tapered faces)
    for (const modelId of ['paper-std-10cm', 'paper-std-13cm', 'paper-cute-10cm', 'paper-cute-13cm']) {
        const mLayout = engine.buildOrigamiLayout(false, modelId);
        const mPlan = engine.buildDualLayerPlan(mLayout, skin.data);
        for (const anchor of mPlan.supports) {
            const part = mLayout.parts.find(p => p.id === anchor.partId);
            const face = part.faces.find(f => f.name === anchor.faceName);
            const marker = engine.computeBaseSupportMarkerMm(anchor, face);
            const [a, b, c] = marker.triangle;
            const dAB = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const dBC = Math.hypot(c[0] - b[0], c[1] - b[1]);
            const dCA = Math.hypot(a[0] - c[0], a[1] - c[1]);
            assert.ok(Math.abs(dAB - marker.sideMm) < 1e-4, `${modelId} #${anchor.index} side AB is equilateral`);
            assert.ok(Math.abs(dBC - marker.sideMm) < 1e-4, `${modelId} #${anchor.index} side BC is equilateral`);
            assert.ok(Math.abs(dCA - marker.sideMm) < 1e-4, `${modelId} #${anchor.index} side CA is equilateral`);
            const centroidX = (a[0] + b[0] + c[0]) / 3;
            const centroidY = (a[1] + b[1] + c[1]) / 3;
            assert.ok(
                Math.hypot(marker.labelCenter[0] - centroidX, marker.labelCenter[1] - centroidY) < 1e-4,
                `${modelId} #${anchor.index} sequence number sits dead-center at triangle centroid`,
            );
        }
    }

    // 2) Verify renderOrigamiSheet draws closed 3-vertex triangle markers + centered numbers in DUAL mode, and 0 markers in SINGLE mode
    const layout = engine.buildOrigamiLayout(false, 'paper-std-10cm');
    const faceCanvases = engine.extractPartFaceCanvases(skin.data, layout, false);
    const plan = engine.buildDualLayerPlan(layout, skin.data);

    const runWithSpy = (supportAnchors) => {
        let strokeCount = 0;
        const closedPaths = [];
        const printedTexts = [];
        engineContext.OffscreenCanvas = function (w, h) {
            delete engineContext.OffscreenCanvas;
            const c = engine.createCanvas(w, h);
            engineContext.OffscreenCanvas = arguments.callee;
            const ctx = c.getContext('2d');
            let currentPts = [];
            const origBegin = ctx.beginPath;
            const origStroke = ctx.stroke;
            const origFillText = ctx.fillText;
            ctx.beginPath = (...args) => { currentPts = []; return origBegin.apply(ctx, args); };
            ctx.moveTo = (x, y) => { currentPts = [[x, y]]; };
            ctx.lineTo = (x, y) => { currentPts.push([x, y]); };
            ctx.closePath = () => { if (currentPts.length > 0) closedPaths.push([...currentPts]); };
            ctx.stroke = (...args) => { strokeCount++; return origStroke.apply(ctx, args); };
            ctx.fillText = (text, x, y, ...rest) => {
                if (supportAnchors) printedTexts.push({ text: String(text), x, y });
                return origFillText.call(ctx, text, x, y, ...rest);
            };
            c.getContext = () => ctx;
            return c;
        };
        try {
            engine.renderOrigamiSheet(layout, faceCanvases, 2, undefined, undefined, { supportAnchors, showGuideLines: false });
        } finally {
            delete engineContext.OffscreenCanvas;
        }
        return { strokeCount, closedPaths, printedTexts };
    };

    const singleSpy = runWithSpy(undefined);
    const dualSpy = runWithSpy(plan.supports);
    assert.equal(singleSpy.strokeCount, 0, 'SINGLE mode without supportAnchors draws zero support strokes');
    assert.equal(dualSpy.strokeCount, plan.supportCount * 2, 'DUAL mode strokes halo + triangle border for every support anchor');

    const trianglePaths = dualSpy.closedPaths.filter(pts => pts.length === 3);
    assert.equal(trianglePaths.length, plan.supportCount * 3, 'fill + halo stroke + crisp stroke trace 3-vertex triangles per support');

    for (const idxStr of ['1', String(plan.supportCount)]) {
        const anchor = plan.supports.find(a => String(a.index) === idxStr);
        const part = layout.parts.find(p => p.id === anchor.partId);
        const face = part.faces.find(f => f.name === anchor.faceName);
        const expected = engine.computeBaseSupportMarkerMm(anchor, face);
        const match = dualSpy.printedTexts.find(item => item.text === idxStr);
        assert.ok(match, `prints support number ${idxStr}`);
        assert.ok(Math.abs(match.x - expected.labelCenter[0] * 2) < 0.5, `number ${idxStr} X centered inside triangle`);
        assert.ok(Math.abs(match.y - expected.labelCenter[1] * 2) < 0.8, `number ${idxStr} Y centered inside triangle`);
    }
});

test('dual-layer generateOrigami defaults to DUAL on PAPER-STD-10cm, preserves pure base on Page 1, and exports full resolution per page', async () => {
    const controller = new AbortController();
    const markPixels = [
        [40, 8, [0, 0, 255, 255]],
        [41, 8, [0, 0, 255, 255]],
        [40, 9, [0, 0, 255, 255]],
        [41, 9, [0, 0, 255, 255]],
        [44, 8, [255, 255, 0, 255]],
    ];
    const output = await engine.generateOrigami(
        makeSkinCanvas({ markPixels }),
        controller.signal,
        () => {},
        { name: 'Dual Hero', publisher: 'Maker', publisherId: '1', sourceId: 's1', sourceUrl: 'https://entropydrop.com/skin/?id=s1', labels: { publisher: 'Publisher', userId: 'ID', source: 'Skin' } },
        { modelId: 'paper-std-10cm' },
    );
    try {
        assert.equal(output.layerMode, 'dual');
        assert.equal(output.layout.modelName, 'PAPER-STD-10cm');
        assert.equal(output.sheets.length, 2, 'Page 1 base + Page 2 overlay & L-supports');
        assert.equal(output.sheets[0].kind, 'base');
        assert.equal(output.sheets[0].filenameSuffix, 'DUAL_P1_base');
        assert.equal(output.sheets[1].kind, 'overlay');
        assert.equal(output.sheets[1].filenameSuffix, 'DUAL_P2_overlay_supports');
        assert.equal(output.dualPlan.islands.length, 2);
        assert.equal(output.dualPlan.supportCount, 2);

        const baseFront = output.faceCanvases.head.front.getContext('2d').getImageData(0, 0, 8, 8).data;
        assert.deepEqual(Array.from(baseFront.slice(0, 4)), [180, 140, 110, 255]);
        const ovFront = output.overlayFaceCanvases.head.front.getContext('2d').getImageData(0, 0, 8, 8).data;
        assert.deepEqual(Array.from(ovFront.slice(0, 4)), [0, 0, 255, 255]);

        const fullP2 = await engine.generateFullOrigamiAssets(output, controller.signal, () => {}, 1);
        assert.ok(fullP2.sheetUrl);
        assert.equal(output.sheets[1].isPreviewSheet, false);
        assert.equal(output.sheets[0].isPreviewSheet, true, 'exporting Page 2 leaves Page 1 untouched');
    } finally {
        engine.disposeOrigami(output);
    }
});

test('PAPER-CUTE-10cm generates 3 pages in DUAL mode and 2 pages in SINGLE mode with per-page full export', async () => {
    const controller = new AbortController();
    const markPixels = [
        [40, 8, [0, 0, 255, 255]],
        [20, 36, [255, 80, 40, 255]], // torso front overlay pixel
    ];
    const cuteDual = await engine.generateOrigami(
        makeSkinCanvas({ markPixels }),
        controller.signal,
        () => {},
        undefined,
        { modelId: 'paper-cute-10cm', layerMode: 'dual' },
    );
    try {
        assert.equal(cuteDual.layout.modelName, 'PAPER-CUTE-10cm');
        assert.equal(cuteDual.layerMode, 'dual');
        assert.equal(cuteDual.sheets.length, 3);
        assert.deepEqual(
            Array.from(cuteDual.sheets, s => [s.kind, s.baseRole || null, s.filenameSuffix]),
            [
                ['base', 'headTorso', 'DUAL_P1_head_torso'],
                ['base', 'limbs', 'DUAL_P2_limbs'],
                ['overlay', null, 'DUAL_P3_overlay_supports'],
            ],
        );
        const fullP2 = await engine.generateFullOrigamiAssets(cuteDual, controller.signal, () => {}, 1);
        const fullP3 = await engine.generateFullOrigamiAssets(cuteDual, controller.signal, () => {}, 2);
        assert.ok(fullP2.sheetUrl && fullP3.sheetUrl);
        assert.equal(cuteDual.sheets[1].isPreviewSheet, false);
        assert.equal(cuteDual.sheets[2].isPreviewSheet, false);
    } finally {
        engine.disposeOrigami(cuteDual);
    }

    const cuteSingle = await engine.generateOrigami(
        makeSkinCanvas({ markPixels }),
        controller.signal,
        () => {},
        undefined,
        { modelId: 'paper-cute-10cm', layerMode: 'single' },
    );
    try {
        assert.equal(cuteSingle.layerMode, 'single');
        assert.equal(cuteSingle.dualPlan, undefined);
        assert.equal(cuteSingle.sheets.length, 2);
        assert.deepEqual(
            Array.from(cuteSingle.sheets, s => [s.kind, s.baseRole, s.filenameSuffix]),
            [
                ['base', 'headTorso', 'SINGLE_P1_head_torso'],
                ['base', 'limbs', 'SINGLE_P2_limbs'],
            ],
        );
    } finally {
        engine.disposeOrigami(cuteSingle);
    }
});

test('showGuideLines: false hides cut borders and dashed fold strokes on PNG while preserving SVG', async () => {
    const skin = engine.processSkin(makeSkinCanvas({ fillAllOverlay: true }), 0.5);
    const layout = engine.buildOrigamiLayout(false, 'paper-std-10cm');
    const faceCanvases = engine.extractPartFaceCanvases(skin.data, layout, false);
    const plan = engine.buildDualLayerPlan(layout, skin.data);

    // Inspect both renderOrigamiSheet and renderDualLayerOverlaySheet with a stroke-counting spy via OffscreenCanvas
    const countStrokes = fn => {
        let strokeCount = 0;
        let strokeRectCount = 0;
        engineContext.OffscreenCanvas = function (w, h) {
            delete engineContext.OffscreenCanvas;
            const c = engine.createCanvas(w, h);
            engineContext.OffscreenCanvas = arguments.callee;
            const ctx = c.getContext('2d');
            const origStroke = ctx.stroke;
            const origStrokeRect = ctx.strokeRect;
            ctx.stroke = (...args) => { strokeCount++; return origStroke.apply(ctx, args); };
            ctx.strokeRect = (...args) => { strokeRectCount++; return origStrokeRect.apply(ctx, args); };
            c.getContext = () => ctx;
            return c;
        };
        try { fn(); } finally { delete engineContext.OffscreenCanvas; }
        return { strokeCount, strokeRectCount };
    };

    const page1On = countStrokes(() => engine.renderOrigamiSheet(layout, faceCanvases, 2, undefined, undefined, { showGuideLines: true }));
    const page1Off = countStrokes(() => engine.renderOrigamiSheet(layout, faceCanvases, 2, undefined, undefined, { showGuideLines: false }));
    assert.ok(page1Off.strokeCount < page1On.strokeCount, `Page 1 strokes should drop when guide lines are off (${page1Off.strokeCount} < ${page1On.strokeCount})`);
    assert.equal(page1Off.strokeCount, 0, 'Page 1 has zero cut/fold strokes when guide lines are off');
    assert.equal(page1On.strokeRectCount, 0, 'Page 1 renders no legend/guide border box next to Published by');
    assert.equal(page1Off.strokeRectCount, 0, 'Page 1 renders no legend/guide border box when guide lines are off');

    const page2On = countStrokes(() => engine.renderDualLayerOverlaySheet(plan.overlayPages[0], 2, layout, skin.data, 2, undefined, undefined, { showGuideLines: true }));
    const page2Off = countStrokes(() => engine.renderDualLayerOverlaySheet(plan.overlayPages[0], 2, layout, skin.data, 2, undefined, undefined, { showGuideLines: false }));
    assert.ok(page2Off.strokeCount < page2On.strokeCount, `Page 2 strokes should drop when guide lines are off (${page2Off.strokeCount} < ${page2On.strokeCount})`);
    assert.equal(page2Off.strokeCount, 0, 'Page 2 has zero island/support border or fold strokes when guide lines are off');
    assert.equal(page2On.strokeRectCount, 0, 'Page 2 overlay renders no legend border box next to Published by');
    assert.equal(page2Off.strokeRectCount, 0, 'Page 2 overlay renders no legend border box when guide lines are off');
});

test('cutting and scoring SVG uses exact A4 millimetres with separate cut-lines and fold-lines groups', () => {
    const layout = engine.buildOrigamiLayout(false);
    const svg = engine.generateOrigamiSvg(layout);
    assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
    assert.match(svg, /<g id="cut-lines"/);
    assert.match(svg, /<g id="fold-lines"/);
    assert.equal((svg.match(/<path id="cut-/g) || []).length, 6);
    assert.equal((svg.match(/<path id="fold-/g) || []).length, 6);
    assert.doesNotMatch(svg, /<rect|<image/);
});

test('origami engine SINGLE mode supports tiered preview + on-demand full export and cancellation', async () => {
    const controller = new AbortController();
    const info = {
        name: 'Craft Hero',
        publisher: 'Maker',
        publisherId: 'maker1',
        sourceId: 'skin99',
        sourceUrl: 'https://entropydrop.com/skin/?id=skin99',
        sourceIsPublic: false,
        labels: { publisher: 'Published by', userId: 'User ID', source: 'Skin' },
    };
    const output = await engine.generateOrigami(makeSkinCanvas(), controller.signal, () => {}, info, { layerMode: 'single' });
    try {
        assert.equal(output.isPreviewSheet, true);
        assert.equal(output.layout.modelName, 'PAPER-STD-10cm');
        assert.equal(output.layerMode, 'single');
        assert.equal(output.sheets.length, 1);
        assert.equal(output.sheets[0].filenameSuffix, 'SINGLE_origami');
        assert.ok(output.previewSheetUrl);
        assert.ok(output.svgUrl);
        assert.equal(output.fullSheetUrl, undefined);

        const svgBlob = engineBlobs.get(output.svgUrl);
        assert.ok(svgBlob);
        const svgText = await svgBlob.text();
        assert.match(svgText, /width="210mm" height="297mm"/);

        const full = await engine.generateFullOrigamiAssets(output, controller.signal, () => {});
        assert.ok(full.sheetUrl);
        assert.equal(output.isPreviewSheet, false);
        assert.equal(output.fullSheetUrl, full.sheetUrl);

        const cached = await engine.generateFullOrigamiAssets(output, controller.signal, () => {});
        assert.equal(cached.sheetUrl, full.sheetUrl);
    } finally {
        engine.disposeOrigami(output);
    }

    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
        engine.generateOrigami(makeSkinCanvas(), aborted.signal, () => assert.fail('must not report progress')),
        error => error.name === 'AbortError',
    );
});

test('figure forum exposes Sticker/Paper in bodyTypes and colorModes while preserving legacy Stickers mapping', () => {
    assert.ok(engine.BODY_TYPES_EN.includes('Sticker/Paper'));
    assert.equal(engine.MULTICOLOR_TYPES_EN[0], 'Sticker/Paper');
    assert.equal(engine.BODY_TYPES_EN.length, engine.enLocale.figureForum.bodyTypes.length);
    assert.equal(engine.BODY_TYPES_EN.length, engine.zhLocale.figureForum.bodyTypes.length);
    assert.equal(engine.MULTICOLOR_TYPES_EN.length, engine.enLocale.figureForum.colorModes.length);
    assert.equal(engine.MULTICOLOR_TYPES_EN.length, engine.zhLocale.figureForum.colorModes.length);

    assert.equal(engine.getBodyTypeLabel('Sticker/Paper', engine.enLocale), 'Sticker/Paper');
    assert.equal(engine.getBodyTypeLabel('Sticker/Paper', engine.zhLocale), '贴纸/纸张');
    assert.equal(engine.getMultiColorTypeLabel('Sticker/Paper', engine.enLocale), 'Sticker/Paper');
    assert.equal(engine.getMultiColorTypeLabel('Sticker/Paper', engine.zhLocale), '贴纸/纸张');
    // Legacy posts stored with "Stickers" still localize cleanly
    assert.equal(engine.getMultiColorTypeLabel('Stickers', engine.enLocale), 'Sticker/Paper');
    assert.equal(engine.getMultiColorTypeLabel('Stickers', engine.zhLocale), '贴纸/纸张');

    // VideoList shows support@entropydrop.com submission prompt
    const videoListSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/figure/VideoList.tsx'), 'utf8');
    assert.match(videoListSource, /support@entropydrop\.com/);
    assert.match(videoListSource, /mailto:/);
    assert.match(videoListSource, /submitVideoPrefix/);
    assert.ok(engine.enLocale.figureForum.submitVideoPrefix.includes('YouTube'));
    assert.ok(engine.zhLocale.figureForum.submitVideoPrefix.includes('YouTube'));
});

test('route, navigation, sitemap, and MCModal entry use /figure/origami', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf8');
    const origamiIdx = appSource.indexOf('<Route path="/figure/origami"');
    const wildcardIdx = appSource.indexOf('<Route path="/figure/:category"');
    assert.ok(origamiIdx > 0, 'App.tsx registers /figure/origami');
    assert.ok(origamiIdx < wildcardIdx, '/figure/origami must come before /figure/:category');

    const navSource = fs.readFileSync(path.resolve(__dirname, '../src/constants/nav.ts'), 'utf8');
    assert.match(navSource, /key:\s*'figureOrigami'[\s\S]*?path:\s*'\/figure\/origami'/);

    const sitemapSource = fs.readFileSync(path.resolve(__dirname, '../scripts/generate-sitemap.js'), 'utf8');
    assert.match(sitemapSource, /'\/figure\/origami'/);

    const modalSource = fs.readFileSync(path.resolve(__dirname, '../src/components/MCModal.tsx'), 'utf8');
    const modalPreviewSource = fs.readFileSync(path.resolve(__dirname, '../src/components/MCModalPreview.tsx'), 'utf8');
    assert.match(modalSource, /figureOrigamiPath\(figureSource,\s*getOrigamiModelForPreviewMode\(mode\)\)/);
    assert.match(modalSource, /origamiHref=\{origamiHref\}/);
    assert.match(modalPreviewSource, /<a[\s\S]*?href=\{origamiHref\}[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"/);

    const heroSource = engine.createFigureSource({ id: 'abc_123', name: 'Hero', is_public: true });
    assert.equal(engine.figureOrigamiPath(heroSource), '/figure/origami?id=abc_123');
    assert.equal(engine.figureOrigamiPath(heroSource, 'paper-std-10cm'), '/figure/origami?id=abc_123&model=paper-std-10cm');
    assert.equal(engine.figureOrigamiPath(heroSource, 'paper-cute-10cm'), '/figure/origami?id=abc_123&model=paper-cute-10cm');
    assert.equal(engine.getOrigamiModelForPreviewMode('plane'), 'paper-std-10cm');
    assert.equal(engine.getOrigamiModelForPreviewMode('voxel'), 'paper-std-10cm');
    assert.equal(engine.getOrigamiModelForPreviewMode('cute'), 'paper-cute-10cm');
    assert.equal(engine.getOrigamiModelFromSearch('?id=abc_123&model=paper-cute-10cm').id, 'paper-cute-10cm');
    assert.equal(engine.getOrigamiModelFromSearch('?id=abc_123&model=paper-std-10cm').id, 'paper-std-10cm');
    assert.equal(engine.getOrigamiModelFromSearch('?id=abc_123&model=paper-cute-13cm').id, 'paper-cute-13cm');
    assert.equal(engine.getOrigamiModelFromSearch('?id=abc_123&model=unknown').id, 'paper-std-10cm');
    assert.equal(engine.getOrigamiModelFromSearch('?id=abc_123').id, 'paper-std-10cm');
});

const pageCompiled = build({
    stdin: {
        contents: `
            export { FigureOrigamiPage } from './src/pages/FigureOrigamiPage';
            export { default as en } from './src/constants/locales/en';
            export { default as zh } from './src/constants/locales/zh-hans';
            export { FIGURE_PRINT_TERMS } from './src/constants/figurePrintTerms';
        `,
        resolveDir: path.resolve(__dirname, '..'),
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'],
    plugins: [{
        name: 'origami-page-boundaries',
        setup(b) {
            b.onResolve(
                { filter: /^@iconify\/react$|\/components\/(PageContainer|SEO|GoogleSignInButton)$|\/utils\/(httpClient|api|authClient|authSession)$|\/hooks\/(useAuthSession|useCurrentUser)$|\/origami\/(origamiEngine|OrigamiPreview)$|\/print\/download$/ },
                args => ({ path: args.path, external: true }),
            );
        },
    }],
}).then(result => result.outputFiles[0].text);

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

function makeOrigamiPngBytes(width = 64, height = 64, extraBytes = 0) {
    const out = new Uint8Array(37 + extraBytes);
    out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(out.buffer);
    view.setUint32(8, 13, false);
    out.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    out.set([8, 6, 0, 0, 0], 24);
    out.set([0x49, 0x45, 0x4e, 0x44], 33);
    return out;
}

function makeOrigamiPngFile(width = 64, height = 64, { name = 'origami-guest.png', type = 'image/png', extraBytes = 0, rawBytes = null } = {}) {
    return new File([rawBytes || makeOrigamiPngBytes(width, height, extraBytes)], name, { type });
}

async function withOrigamiPage(options, check) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

    const downloads = [];
    const requests = [];
    const generatedCalls = [];
    const previewPropsLog = [];
    const navigations = [];
    let currentDeferred = deferred();
    let session = options.guest ? null : 'account-a';
    const listeners = new Set();
    const defaultSource = { id: 'fixture-origami-skin', name: 'Fixture origami skin', publisher: 'Maker', publisherId: 'maker-1', parentId: '', publicLicense: 'CC BY-NC 4.0', isPublic: true };
    const location = {
        search: options.search || '',
        state: options.empty ? null : { textureUrl: 'data:image/png;base64,test', source: options.source === undefined ? defaultSource : options.source },
    };
    const createdBlobs = new Map();
    let mockBlobSeq = 0;
    let failNextDecode = false;

    const mod = { exports: {} };
    vm.runInNewContext(await pageCompiled, {
        module: mod,
        exports: mod.exports,
        console,
        AbortController,
        Blob,
        btoa,
        DOMException,
        document,
        URLSearchParams,
        window: dom.window,
        localStorage: dom.window.localStorage,
        sessionStorage: dom.window.sessionStorage,
        Event: dom.window.Event,
        URL: {
            createObjectURL(blob) {
                const u = `blob:mock-${++mockBlobSeq}`;
                createdBlobs.set(u, blob);
                return u;
            },
            revokeObjectURL(u) {
                createdBlobs.delete(u);
            },
        },
        Image: class {
            width = 64;
            height = 64;
            set src(url) {
                queueMicrotask(async () => {
                    if (failNextDecode) {
                        failNextDecode = false;
                        if (this.onerror) this.onerror(new Error('Decode failed'));
                        return;
                    }
                    const blob = createdBlobs.get(url);
                    if (blob && typeof blob.arrayBuffer === 'function') {
                        const buf = await blob.arrayBuffer();
                        if (buf.byteLength >= 24) {
                            const dv = new DataView(buf);
                            if (dv.getUint32(12, false) === 0x49484452) {
                                this.width = dv.getUint32(16, false);
                                this.height = dv.getUint32(20, false);
                            }
                        }
                    } else if (typeof url === 'string' && url.startsWith('data:image/png;base64,')) {
                        const raw = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64');
                        if (raw.byteLength >= 24 && raw.readUInt32BE(12) === 0x49484452) {
                            this.width = raw.readUInt32BE(16);
                            this.height = raw.readUInt32BE(20);
                        }
                    }
                    if (this.onload) this.onload();
                });
            }
        },
        setTimeout: callback => callback(),
        require(name) {
            if (name.endsWith('/utils/httpClient')) return { request: async () => ({ ok: true, blob: async () => ({}) }) };
            if (name.endsWith('/utils/authClient')) return { waitForAuthReady: async () => {} };
            if (name.endsWith('/utils/authSession')) return { getAuthSessionKey: () => session };
            if (name.endsWith('/hooks/useAuthSession')) {
                return {
                    useAuthSession: () => React.useSyncExternalStore(
                        listener => { listeners.add(listener); return () => listeners.delete(listener); },
                        () => session,
                    ),
                };
            }
            if (name.endsWith('/hooks/useCurrentUser')) {
                return { useCurrentUser: () => ({ user: !session ? null : { id: session, is_pro: options.isPro === true, terms_agreed: options.termsAgreed ?? true }, isLoading: false }) };
            }
            if (name.endsWith('/utils/api')) {
                return {
                    apiResponseJson: response => response.json(),
                    apiFetch: async (url, init = {}) => {
                        requests.push({ url, ...init });
                        if (url.startsWith('/api/logs/')) {
                            const entry = options.skins?.[url.slice('/api/logs/'.length)] || { status: 404 };
                            return { ok: (entry.status || 200) === 200, status: entry.status || 200, json: async () => entry.data };
                        }
                        return { ok: false, status: 404, json: async () => ({}) };
                    },
                };
            }
            if (name.endsWith('/components/PageContainer')) return { PageContainer: ({ children }) => React.createElement('main', null, children) };
            if (name.endsWith('/components/SEO')) return { SEO: () => null };
            if (name.endsWith('/components/GoogleSignInButton')) return { GoogleSignInButton: () => React.createElement('button', null, 'Google sign in') };
            if (name.endsWith('/origami/OrigamiPreview')) {
                return {
                    OrigamiPreview: (props) => {
                        previewPropsLog.push(props);
                        return React.createElement('div', null, 'origami-3d');
                    },
                };
            }
            if (name.endsWith('/origami/origamiEngine')) {
                return {
                    generateOrigami: (_img, _sig, _prog, info, opts) => {
                        generatedCalls.push({ info, opts });
                        const modelId = opts?.modelId || 'paper-std-10cm';
                        const layerMode = opts?.layerMode || 'dual';
                        const isDual = layerMode === 'dual';
                        const isCute = modelId.startsWith('paper-cute-');
                        const heightCm = modelId.endsWith('-13cm') ? 13 : 10;
                        const layerTag = layerMode.toUpperCase();
                        const pending = currentDeferred;
                        const sheets = [];
                        if (modelId === 'paper-cute-13cm') {
                            sheets.push(
                                { pageNumber: 1, kind: 'base', baseRole: 'head', filenameSuffix: `${layerTag}_P1_head`, previewSheetUrl: 'blob:p1', sheetUrl: 'blob:p1', svgUrl: 'blob:svg1', isPreviewSheet: true },
                                { pageNumber: 2, kind: 'base', baseRole: 'torso', filenameSuffix: `${layerTag}_P2_torso`, previewSheetUrl: 'blob:p2', sheetUrl: 'blob:p2', svgUrl: 'blob:svg2', isPreviewSheet: true },
                                { pageNumber: 3, kind: 'base', baseRole: 'limbs', filenameSuffix: `${layerTag}_P3_limbs`, previewSheetUrl: 'blob:p3', sheetUrl: 'blob:p3', svgUrl: 'blob:svg3', isPreviewSheet: true },
                            );
                            if (isDual) {
                                sheets.push({ pageNumber: 4, kind: 'overlay', filenameSuffix: `${layerTag}_P4_overlay_supports`, previewSheetUrl: 'blob:p4', sheetUrl: 'blob:p4', svgUrl: 'blob:svg4', isPreviewSheet: true });
                            }
                        } else if (modelId === 'paper-cute-10cm' || modelId === 'paper-std-13cm') {
                            sheets.push(
                                { pageNumber: 1, kind: 'base', baseRole: 'headTorso', filenameSuffix: `${layerTag}_P1_head_torso`, previewSheetUrl: 'blob:p1', sheetUrl: 'blob:p1', svgUrl: 'blob:svg1', isPreviewSheet: true },
                                { pageNumber: 2, kind: 'base', baseRole: 'limbs', filenameSuffix: `${layerTag}_P2_limbs`, previewSheetUrl: 'blob:p2', sheetUrl: 'blob:p2', svgUrl: 'blob:svg2', isPreviewSheet: true },
                            );
                            if (isDual) {
                                sheets.push({ pageNumber: 3, kind: 'overlay', filenameSuffix: `${layerTag}_P3_overlay_supports`, previewSheetUrl: 'blob:p3', sheetUrl: 'blob:p3', svgUrl: 'blob:svg3', isPreviewSheet: true });
                            }
                        } else if (isDual) {
                            sheets.push(
                                { pageNumber: 1, kind: 'base', baseRole: 'all', filenameSuffix: `${layerTag}_P1_base`, previewSheetUrl: 'blob:p1', sheetUrl: 'blob:p1', svgUrl: 'blob:svg1', isPreviewSheet: true },
                                { pageNumber: 2, kind: 'overlay', filenameSuffix: `${layerTag}_P2_overlay_supports`, previewSheetUrl: 'blob:p2', sheetUrl: 'blob:p2', svgUrl: 'blob:svg2', isPreviewSheet: true },
                            );
                        } else {
                            sheets.push(
                                { pageNumber: 1, kind: 'base', baseRole: 'all', filenameSuffix: `${layerTag}_origami`, previewSheetUrl: 'blob:preview', sheetUrl: 'blob:preview', svgUrl: 'blob:svg', isPreviewSheet: true },
                            );
                        }
                        return pending.promise.then(() => ({
                            modelId,
                            layerMode,
                            isSlim: false,
                            includeOverlay: !isDual && (opts?.includeOverlay ?? true),
                            layout: { heightCm, shape: isCute ? 'cute' : 'standard', parts: [], basePages: [] },
                            faceCanvases: {},
                            dualPlan: isDual ? { islands: [{ id: 'H1' }, { id: 'T1' }], supports: [], supportCount: 5, overlayPages: [] } : undefined,
                            sheets,
                            previewSheetUrl: sheets[0].previewSheetUrl,
                            sheetUrl: sheets[0].sheetUrl,
                            svgUrl: sheets[0].svgUrl,
                            isPreviewSheet: true,
                        }));
                    },
                    generateFullOrigamiAssets: async (_out, _sig, _prog, pageIndex = 0) => ({
                        sheetUrl: `blob:full-sheet-${pageIndex}`,
                        svgUrl: `blob:svg-${pageIndex}`,
                    }),
                    disposeOrigami() {},
                };
            }
            if (name.endsWith('/print/download')) return { downloadUrl: (...args) => downloads.push(args) };
            if (name === 'react-router-dom') {
                return {
                    useLocation: () => location,
                    useNavigate: () => (...args) => navigations.push(args),
                    Link: ({ to, children, state, ...props }) => React.createElement('a', { href: to, 'data-route-state': state ? JSON.stringify(state) : undefined, ...props }, children),
                };
            }
            if (name === '@iconify/react') return { Icon: () => null };
            return require(name);
        },
    });

    const node = document.getElementById('root');
    let root = createRoot(node);
    const { FigureOrigamiPage } = mod.exports;
    const current = mod.exports[options.lang || 'en'];
    const render = () => React.act(async () => { root.render(React.createElement(FigureOrigamiPage, { current })); });
    const button = text => Array.from(document.querySelectorAll('button')).find(btn => btn.textContent === text);
    const click = el => { assert.ok(el, 'expected clickable element'); return React.act(async () => el.click()); };
    const setSelect = async (select, value) => {
        assert.ok(select, 'expected <select> element');
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
        await React.act(async () => {
            setter.call(select, value);
            select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        });
    };

    try {
        await render();
        await check({
            node,
            downloads,
            requests,
            generatedCalls,
            previewPropsLog,
            navigations,
            current,
            button,
            click,
            modal: () => document.querySelector('dialog'),
            cancel: () => click(button(current.modal.cancel)),
            confirmDownload: () => click(button(current.figurePrint.continueDownload)),
            finish: async () => {
                const toResolve = currentDeferred;
                currentDeferred = deferred();
                await React.act(async () => toResolve.resolve());
            },
            selectModel: value => setSelect(node.querySelectorAll('header select')[0], value),
            selectLayer: value => setSelect(node.querySelectorAll('header select')[1], value),
            switchAccount: account => React.act(async () => { session = account; listeners.forEach(l => l()); }),
            navigate: async (search, state = null) => { location.search = search; location.state = state; await render(); },
            remount: async () => { await React.act(() => root.unmount()); root = createRoot(node); await render(); },
            createdBlobs,
            failNextImageDecode: () => { failNextDecode = true; },
            importFile: async (file) => {
                const input = node.querySelector('input[type="file"]');
                assert.ok(input, 'expected file input');
                Object.defineProperty(input, 'files', { value: [file], configurable: true });
                await React.act(async () => {
                    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
                    await new Promise(resolve => setImmediate(resolve));
                });
            },
            dropFile: async (target, file) => {
                assert.ok(target, 'expected drop target');
                const dropEvent = new dom.window.Event('drop', { bubbles: true, cancelable: true });
                Object.defineProperty(dropEvent, 'dataTransfer', {
                    value: { types: ['Files'], files: [file] },
                });
                await React.act(async () => {
                    target.dispatchEvent(dropEvent);
                    await new Promise(resolve => setImmediate(resolve));
                });
            },
        });
    } finally {
        await React.act(() => root.unmount());
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
}

for (const lang of ['zh', 'en']) {
    test(`${lang}: origami workspace supports PAPER-STD-10cm & PAPER-CUTE-10cm with DUAL (default) / SINGLE layer selector and no purchase entry`, async () => {
        const source = { id: 'skin123', name: 'Paper Knight', publisher: 'CraftMaker', publisherId: 'm1', parentId: '', publicLicense: 'CC BY-NC 4.0', isPublic: true };
        await withOrigamiPage({ lang, source }, async env => {
            const headerFileInput = env.node.querySelector('header input[type="file"]');
            assert.ok(headerFileInput, 'origami workspace header exposes local skin PNG import');
            assert.equal(headerFileInput.accept, 'image/png,.png');
            assert.equal(env.node.querySelector(`header label[for="${headerFileInput.id}"]`).textContent, env.current.figurePrint.importSkinPng);
            assert.equal(env.node.textContent.includes(env.current.checkout.figuresPaused), false, 'header omits redundant preview-only figuresPaused text');
            const commissionBtn = env.button(env.current.figurePrint.commission);
            assert.ok(commissionBtn, 'header shows Order a Figure Kit button');
            assert.equal(commissionBtn.getAttribute('aria-disabled'), 'true', 'Order a Figure Kit button is aria-disabled on origami page');
            assert.equal(commissionBtn.disabled, false, 'Order a Figure Kit button stays focusable so assistive tech can read the pause reason');
            assert.equal(commissionBtn.textContent, env.current.figurePrint.commission, 'disabled button omits price');
            const reasonId = commissionBtn.getAttribute('aria-describedby');
            assert.ok(reasonId, 'coming-soon button references a visible reason via aria-describedby');
            const reasonEl = document.getElementById(reasonId);
            assert.ok(reasonEl, 'aria-describedby target exists on origami page');
            assert.equal(reasonEl.textContent, env.current.common.paymentUnderMaintenanceBtn);
            const clickEvent = new window.MouseEvent('click', { bubbles: true, cancelable: true });
            await React.act(async () => { commissionBtn.dispatchEvent(clickEvent); });
            assert.equal(clickEvent.defaultPrevented, true, 'clicking coming-soon button is prevented on origami page');
            for (const key of ['Enter', ' ']) {
                const keyEvent = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                await React.act(async () => { commissionBtn.dispatchEvent(keyEvent); });
                assert.equal(keyEvent.defaultPrevented, true, `pressing ${JSON.stringify(key)} on coming-soon button is prevented on origami page`);
            }
            assert.equal(env.requests.some(r => r.url.includes('/model-stock') || r.url.includes('/production-source')), false, 'no store/order API calls');

            const selects = Array.from(env.node.querySelectorAll('header select'));
            assert.equal(selects.length, 2, 'header renders Model select and Layer select side by side');
            const [modelSelect, layerSelect] = selects;
            assert.equal(modelSelect.value, 'paper-std-10cm');
            assert.deepEqual(
                Array.from(modelSelect.options).map(o => o.textContent),
                ['PAPER-STD-10cm', 'PAPER-STD-13cm', 'PAPER-CUTE-10cm', 'PAPER-CUTE-13cm'],
            );
            assert.equal(layerSelect.value, 'dual', 'layer defaults to DUAL');
            assert.deepEqual(
                Array.from(layerSelect.options).map(o => o.textContent),
                ['DUAL', 'SINGLE'],
            );
            assert.equal(env.node.querySelector('a[href="/skin/?id=skin123"]').textContent, 'Paper Knight');
            assert.equal(env.node.querySelector('a[href="/skin/edit"]').textContent, env.current.nav.edit);

            // A4 sheet instructions keep wooden sticks or glue guidance; 3D preview omits bottom-left color legend
            const jointHintRegex = lang === 'zh' ? /木棒或胶水/ : /wooden sticks or glue/i;
            assert.match(env.current.figureOrigami.sheetLabels.tipGlue, jointHintRegex);
            const previewSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/figure/origami/OrigamiPreview.tsx'), 'utf8');
            assert.doesNotMatch(previewSource, /legendLabels/);

            // Verify A4 guide lines switch defaults to ON and toggles showGuideLines cleanly
            const guideSwitch = Array.from(env.node.querySelectorAll('button[role="switch"]'))
                .find(btn => btn.textContent.includes(env.current.figureOrigami.guideLines));
            assert.ok(guideSwitch, 'A4 sheet header renders cut & fold lines toggle switch');
            assert.equal(guideSwitch.getAttribute('aria-checked'), 'true');
            assert.equal(env.generatedCalls.at(-1).opts.showGuideLines, true);
            assert.equal(env.generatedCalls.at(-1).opts.layerMode, 'dual');

            // Default PAPER-STD-10cm + DUAL renders 2 page tabs and downloads Page 2 files
            await env.finish();
            assert.equal(env.previewPropsLog.at(-1).foldDemoLabel, env.current.figureOrigami.foldDemo);
            assert.equal(env.previewPropsLog.at(-1).foldDemoHint, env.current.figureOrigami.foldDemoHint);
            assert.equal('explodedLabel' in env.previewPropsLog.at(-1), false, 'exploded view button prop is removed');
            await env.click(guideSwitch);
            assert.equal(guideSwitch.getAttribute('aria-checked'), 'false');
            assert.equal(env.generatedCalls.at(-1).opts.showGuideLines, false);
            await env.finish();
            const stdDualTabs = Array.from(env.node.querySelectorAll('[role="tab"]'));
            assert.equal(stdDualTabs.length, 2);
            await env.click(stdDualTabs[1]);
            await env.click(env.button(`${env.current.figureOrigami.exportSvg} (2/2)`));
            const firstNotice = env.modal();
            assert.ok(firstNotice, 'non-commercial notice dialog opens before first origami download');
            assert.ok(firstNotice.textContent.includes(env.current.figurePrint.nonCommercialTitle));
            assert.equal(firstNotice.textContent.includes(env.current.figurePrintTerms.summary), false);
            assert.equal(firstNotice.textContent.includes(env.current.figurePrint.existingRights), false);
            assert.ok(firstNotice.textContent.includes(env.current.figurePrint.nonCommercialTosPrompt));
            const tosLink = firstNotice.querySelector('a[href="/skin/tos#custom-product-files"]');
            assert.ok(tosLink, 'origami notice links to Terms of Service');
            assert.equal(tosLink.target, '_blank');
            assert.equal(tosLink.rel, 'noopener noreferrer');
            assert.equal(env.downloads.length, 0);
            await env.cancel();
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 0);

            // Confirm without checking "don't show again" -> downloads SVG, prompts again for PNG
            await env.click(env.button(`${env.current.figureOrigami.exportSvg} (2/2)`));
            await env.confirmDownload();
            assert.equal(env.modal(), null);
            assert.equal(env.downloads.length, 1);

            // Check "don't show again" and confirm -> downloads PNG and skips notice for later downloads
            await env.click(env.button(`${env.current.figureOrigami.downloadSheet} (2/2)`));
            const secondNotice = env.modal();
            assert.ok(secondNotice, 'notice reappears until "don\'t show again" is checked');
            await env.click(secondNotice.querySelector('input[type="checkbox"]'));
            await env.confirmDownload();
            assert.equal(env.modal(), null);
            assert.deepEqual(env.downloads.map(([, filename]) => filename), [
                'PAPER-STD-10cm_DUAL_P2_overlay_supports_cut_fold_A4.svg',
                'PAPER-STD-10cm_DUAL_P2_overlay_supports_A4.png',
            ]);
            assert.ok(env.node.querySelector('a[href="/pro"]'), 'Pro support prompt appears for non-Pro after download');

            // Switch Layer to SINGLE on PAPER-STD-10cm -> single A4 page, no tabs
            await env.selectLayer('single');
            await env.finish();
            assert.equal(env.node.querySelectorAll('[role="tab"]').length, 0);
            await env.click(env.button(env.current.figureOrigami.downloadSheet));
            assert.equal(env.downloads.at(-1)[1], 'PAPER-STD-10cm_SINGLE_origami_A4.png');

            // Switch Model to PAPER-CUTE-10cm (while SINGLE) -> 2 base pages (Head & Torso + Limbs)
            await env.selectModel('paper-cute-10cm');
            await env.finish();
            const cuteCommissionBtn = env.button(env.current.figurePrint.commission);
            assert.equal(cuteCommissionBtn.getAttribute('aria-disabled'), 'true', 'Order a Figure Kit stays aria-disabled even for PAPER-CUTE-10cm on origami page');
            assert.equal(document.getElementById(cuteCommissionBtn.getAttribute('aria-describedby')).textContent, env.current.common.paymentUnderMaintenanceBtn);
            const cuteSingleTabs = Array.from(env.node.querySelectorAll('[role="tab"]'));
            assert.deepEqual(
                cuteSingleTabs.map(el => el.textContent),
                [
                    env.current.figureOrigami.pages.headTorso,
                    env.current.figureOrigami.pages.limbs.replace('{page}', '2'),
                ],
            );
            await env.click(cuteSingleTabs[1]);
            await env.click(env.button(`${env.current.figureOrigami.downloadSheet} (2/2)`));
            assert.equal(env.downloads.at(-1)[1], 'PAPER-CUTE-10cm_SINGLE_P2_limbs_A4.png');

            // Switch Layer back to DUAL on PAPER-CUTE-10cm -> 3 pages (Head & Torso, Limbs, Overlay & Supports)
            await env.selectLayer('dual');
            await env.finish();
            const cuteDualTabs = Array.from(env.node.querySelectorAll('[role="tab"]'));
            assert.equal(cuteDualTabs.length, 3);
            await env.click(cuteDualTabs[2]);
            await env.click(env.button(`${env.current.figureOrigami.downloadSheet} (3/3)`));
            assert.equal(env.downloads.at(-1)[1], 'PAPER-CUTE-10cm_DUAL_P3_overlay_supports_A4.png');

            // Switch Model to PAPER-CUTE-13cm (DUAL) -> 4 pages (Head, Torso, Limbs, Overlay & Supports)
            await env.selectModel('paper-cute-13cm');
            await env.finish();
            const cute13Tabs = Array.from(env.node.querySelectorAll('[role="tab"]'));
            assert.deepEqual(
                cute13Tabs.map(el => el.textContent),
                [
                    env.current.figureOrigami.pages.head,
                    env.current.figureOrigami.pages.torso,
                    env.current.figureOrigami.pages.limbs.replace('{page}', '3'),
                    env.current.figureOrigami.pages.overlay.replace('{page}', '4'),
                ],
            );
            await env.click(cute13Tabs[0]);
            await env.click(env.button(`${env.current.figureOrigami.downloadSheet} (1/4)`));
            assert.equal(env.downloads.at(-1)[1], 'PAPER-CUTE-13cm_DUAL_P1_head_A4.png');
        });
    });
}

test('empty origami page offers browser PNG import alongside collections, Discover, Showcase, and Footer with zero purchase UI', async () => {
    await withOrigamiPage({ empty: true }, async env => {
        const heroFileInput = env.node.querySelector('input[type="file"]');
        assert.ok(heroFileInput, 'empty origami hero dock exposes local skin PNG import');
        assert.equal(heroFileInput.accept, 'image/png,.png');
        const panel = heroFileInput.closest('[role="group"]');
        const title = panel.querySelector('h1');
        assert.equal(title.textContent, env.current.figureOrigami.title);
        assert.equal(panel.getAttribute('aria-labelledby'), title.id);
        assert.equal(env.node.querySelector(`label[for="${heroFileInput.id}"]`).textContent, env.current.figurePrint.importSkinPng);
        assert.ok(env.node.textContent.includes(env.current.figurePrint.importSkinHint));
        assert.equal(env.node.querySelector('a[href="/skin/collection"]').textContent, env.current.figurePrint.chooseCollection);
        assert.equal(env.node.querySelector('a[href="/skin/"]').textContent, env.current.figurePrint.discoverSkins);
        assert.equal(env.node.querySelector('a[href="/figure/showcase"]').textContent, env.current.nav.showcase);
        assert.equal(env.button(env.current.figurePrint.commission), undefined);
        assert.ok(env.node.querySelector('footer'));
        assert.ok(env.node.textContent.includes(env.current.figureOrigami.empty));
        assert.equal(env.node.querySelector('[data-local-preview-notice="true"]'), null, 'empty origami landing page omits the workspace download-disabled license disclaimer');
        assert.equal(env.node.textContent.includes(env.current.figurePrint.localPreviewDownloadNotice), false);
    });
});

for (const lang of ['zh', 'en']) {
    test(`${lang}: a guest can directly import 64x64 and 64x32 skin PNGs on the origami page and preview 3D + A4 sheets without signing in`, async () => {
        await withOrigamiPage({ lang, guest: true, empty: true }, async env => {
            await env.importFile(makeOrigamiPngFile(64, 64, { name: 'paper-fox.png' }));
            assert.equal(env.requests.length, 0, 'guest PNG import makes zero API calls');
            assert.equal(env.createdBlobs.size, 0, 'temporary validation Blob URL is revoked cleanly');
            assert.equal(env.generatedCalls.length, 1);
            assert.equal(env.generatedCalls[0].info.name, 'paper-fox');
            assert.equal(env.generatedCalls[0].info.publisher, env.current.figurePrint.localPngSource);
            assert.equal(env.generatedCalls[0].info.sourceId, '');
            assert.equal(env.generatedCalls[0].info.sourceUrl, '');

            await env.finish();
            assert.ok(env.node.textContent.includes('origami-3d'), '3D OrigamiPreview renders for guest');
            assert.ok(env.node.textContent.includes(env.current.figurePrint.localPngSource), 'source bar shows Local PNG badge');
            assert.ok(env.node.textContent.includes('paper-fox.png'), 'source bar shows full imported filename');
            assert.equal(env.node.textContent.includes(env.current.figurePrint.sourceUnavailable), false);

            const editLink = env.node.querySelector('a[href="/skin/edit"]');
            assert.ok(editLink);
            const editState = JSON.parse(editLink.dataset.routeState);
            assert.match(editState.textureUrl, /^data:image\/png;base64,/);
            assert.equal(editState.name, 'paper-fox');

            // Guest can switch origami model & layer mode freely while previewing local PNG
            await env.selectModel('paper-cute-10cm');
            await env.finish();
            assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-cute-10cm');
            assert.equal(env.generatedCalls.at(-1).info.name, 'paper-fox');

            // Direct PNG imports are preview-only: downloads stay disabled for both guests and signed-in users because skin license cannot be verified
            const previewNotice = env.node.querySelector('[data-local-preview-notice="true"]');
            assert.ok(previewNotice, 'origami workspace displays preview-only license notice banner for local PNG import');
            assert.ok(previewNotice.textContent.includes(env.current.figurePrint.localPreviewDownloadNotice));
            assert.ok(previewNotice.querySelector('a[href="/skin/collection"]'), 'notice links to Collections');
            assert.ok(previewNotice.querySelector('a[href="/skin/"]'), 'notice links to Discover');

            const svgBtn = env.button(`${env.current.figureOrigami.exportSvg} (1/3)`);
            const pngBtn = env.button(`${env.current.figureOrigami.downloadSheet} (1/3)`);
            assert.ok(svgBtn && pngBtn, 'renders SVG and PNG download buttons');
            assert.equal(svgBtn.disabled, true, 'SVG download is disabled for direct PNG import');
            assert.equal(pngBtn.disabled, true, 'PNG sheet download is disabled for direct PNG import');
            assert.equal(svgBtn.getAttribute('aria-describedby'), previewNotice.id);
            assert.equal(pngBtn.getAttribute('aria-describedby'), previewNotice.id);
            await env.click(pngBtn);
            assert.equal(env.modal(), null, 'clicking disabled origami download button never opens download dialog');
            assert.equal(env.downloads.length, 0);

            // Even after signing in, directly imported PNG remains preview-only without platform skin license
            await env.switchAccount('account-a');
            assert.equal(env.button(`${env.current.figureOrigami.exportSvg} (1/3)`).disabled, true);
            assert.equal(env.button(`${env.current.figureOrigami.downloadSheet} (1/3)`).disabled, true);

            // Replace with legacy 64x32 skin PNG from workspace header
            await env.importFile(makeOrigamiPngFile(64, 32, { name: 'classic-paper.png' }));
            await env.finish();
            assert.equal(env.generatedCalls.at(-1).info.name, 'classic-paper');
            assert.ok(env.node.textContent.includes('classic-paper.png'));
            assert.equal(env.button(`${env.current.figureOrigami.downloadSheet} (1/3)`).disabled, true);
        });
    });
}

test('un-sourced navigation state without a verified platform skin source also disables origami downloads', async () => {
    await withOrigamiPage({ source: null }, async env => {
        await env.finish();
        assert.ok(env.node.querySelector('[data-local-preview-notice="true"]'));
        assert.ok(env.node.textContent.includes(env.current.figurePrint.sourceUnavailable));
        assert.equal(env.button(`${env.current.figureOrigami.exportSvg} (1/2)`).disabled, true);
        assert.equal(env.button(`${env.current.figureOrigami.downloadSheet} (1/2)`).disabled, true);
    });
});

test('origami local PNG import rejects invalid formats/dimensions/sizes, supports hero drag-and-drop, and replaces shared ?id= links', async () => {
    await withOrigamiPage({ guest: true, empty: true }, async env => {
        // Invalid dimensions
        await env.importFile(makeOrigamiPngFile(1024, 1024, { name: 'wallpaper.png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.node.querySelector('input[type="file"]').getAttribute('aria-invalid'), 'true');
        assert.equal(env.generatedCalls.length, 0);

        // Oversized (> 512KB)
        await env.importFile(makeOrigamiPngFile(64, 64, { name: 'oversized.png', extraBytes: 512 * 1024 }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.collection.fileTooLarge);
        assert.equal(env.generatedCalls.length, 0);

        // Corrupt decode
        env.failNextImageDecode();
        await env.importFile(makeOrigamiPngFile(64, 64, { name: 'corrupt.png' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.equal(env.generatedCalls.length, 0);

        // Drag-and-drop valid 64x64 PNG onto hero dock
        const heroCard = env.node.querySelector('input[type="file"]').closest('[role="group"]');
        await env.dropFile(heroCard, makeOrigamiPngFile(64, 64, { name: 'dropped-origami.png' }));
        await env.finish();
        assert.equal(env.node.querySelector('[role="alert"]'), null);
        assert.equal(env.generatedCalls.length, 1);
        assert.equal(env.generatedCalls[0].info.name, 'dropped-origami');

        // Invalid replacement inside workspace preserves current 3D origami preview
        await env.importFile(new File([new Uint8Array([1, 2, 3])], 'not-a-png.txt', { type: 'text/plain' }));
        assert.equal(env.node.querySelector('[role="alert"]').textContent, env.current.figurePrint.invalidSkin);
        assert.ok(env.node.textContent.includes('origami-3d'));
        assert.ok(env.node.textContent.includes('dropped-origami.png'));
    });

    // Shared ?id= replacement
    const publicSkin = {
        id: 'origami-skin',
        name: 'Paper Hero',
        is_public: true,
        result: 'https://cdn.example.test/origami-skin.png',
        creator: { id: 'maker1', username: 'CraftMaker' },
    };
    await withOrigamiPage({
        guest: true,
        empty: true,
        search: '?id=origami-skin&model=paper-cute-13cm',
        skins: { 'origami-skin': { data: publicSkin } },
    }, async env => {
        await env.finish();
        assert.equal(env.generatedCalls.at(-1).info.sourceId, 'origami-skin');
        await env.importFile(makeOrigamiPngFile(64, 64, { name: 'my-cute13.png' }));
        await env.finish();
        assert.equal(env.generatedCalls.at(-1).info.name, 'my-cute13');
        assert.equal(env.generatedCalls.at(-1).info.sourceId, '');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-cute-13cm');
        assert.equal(env.navigations.at(-1)[0].search, '?model=paper-cute-13cm');
        assert.equal(env.navigations.at(-1)[1].state.localImport, true);
    });
});

test('guests must sign in with the non-commercial notice before downloading origami files', async () => {
    await withOrigamiPage({ guest: true }, async env => {
        await env.finish();
        await env.click(env.button(`${env.current.figureOrigami.downloadSheet} (1/2)`));
        assert.ok(env.modal(), 'sign-in & non-commercial dialog opens for guest');
        assert.ok(env.modal().textContent.includes(env.current.figurePrint.loginForDownload));
        assert.ok(env.modal().textContent.includes(env.current.figurePrintTerms.summary));
        assert.equal(env.downloads.length, 0);
        await env.switchAccount('account-b');
        assert.equal(env.modal(), null, 'account switch cancels pending download');
    });
});

test('origami fold animation timeline and unfolded part poses stay above floor without overlap across STD and CUTE models', () => {
    assert.equal(engine.sampleOrigamiDemoProgress(0, false), 0);
    assert.equal(engine.sampleOrigamiDemoProgress(engine.ORIGAMI_DEMO_CYCLE_MS * 0.05, false), 0);
    const midForward = engine.sampleOrigamiDemoProgress(engine.ORIGAMI_DEMO_CYCLE_MS * 0.28, false);
    assert.ok(midForward > 0.45 && midForward < 0.55);
    assert.equal(engine.sampleOrigamiDemoProgress(engine.ORIGAMI_DEMO_CYCLE_MS * 0.60, false), 1);
    const midReverse = engine.sampleOrigamiDemoProgress(engine.ORIGAMI_DEMO_CYCLE_MS * 0.875, false);
    assert.ok(midReverse > 0.45 && midReverse < 0.55);

    // Reduced-motion mode slows down the cycle period instead of flashing rapidly
    assert.equal(engine.sampleOrigamiDemoProgress(engine.ORIGAMI_DEMO_REDUCED_CYCLE_MS * 0.60, true), 1);
    assert.ok(engine.ORIGAMI_DEMO_REDUCED_CYCLE_MS > engine.ORIGAMI_DEMO_CYCLE_MS);

    for (const hasDual of [true, false]) {
        const g0 = engine.evaluateOrigamiGlobalStage(0, hasDual);
        const g1 = engine.evaluateOrigamiGlobalStage(1, hasDual);
        assert.equal(g0.rulerOpacity, 0);
        assert.equal(g1.rulerOpacity, 1);
        assert.equal(g1.guidesOpacity, 0);
        assert.equal(g1.supportFold, 1);
        assert.equal(g1.overlayDrop, 1);
        for (const id of ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
            assert.deepEqual({ ...engine.evaluateOrigamiPartStage(0, id, hasDual) }, { tabFold: 0, bodyFold: 0, assemble: 0 });
            assert.deepEqual({ ...engine.evaluateOrigamiPartStage(1, id, hasDual) }, { tabFold: 1, bodyFold: 1, assemble: 1 });
        }
    }

    for (const modelId of ['paper-std-10cm', 'paper-std-13cm', 'paper-cute-10cm', 'paper-cute-13cm']) {
        const layout = engine.buildOrigamiLayout(false, modelId);
        const mmToWorld = 1 / 2.5;
        const unit = layout.mmPerPixel * mmToWorld;
        const tabWorld = layout.tabMm * mmToWorld;
        const floorY = 0;
        const poses = engine.computeUnfoldedPartPoses(
            layout.parts.map((part, idx) => ({
                id: part.id,
                widthWorld: part.sizeMm[0] * mmToWorld,
                heightWorld: part.sizeMm[1] * mmToWorld,
                depthWorld: part.sizeMm[2] * mmToWorld,
                taper: part.taper,
                assembledPos: [0, (6 - idx) * 4 * unit, 0],
            })),
            tabWorld,
            unit,
            floorY,
        );
        for (const part of layout.parts) {
            const ext = engine.computeFlatNetLocalExtents(
                part.sizeMm[0] * mmToWorld,
                part.sizeMm[1] * mmToWorld,
                part.sizeMm[2] * mmToWorld,
                tabWorld,
                part.taper,
            );
            const spec = poses[part.id];
            const lowestApproxY = spec.position[1] + ext.minY;
            assert.ok(lowestApproxY > floorY, `${modelId} ${part.id} unfolded lowest Y (${lowestApproxY}) stays above floor`);
        }
        assert.ok(poses.head.position[1] > poses.torso.position[1], `${modelId} head unfolds above torso`);
        assert.ok(poses.leftArm.position[0] > 0 && poses.rightArm.position[0] < 0, `${modelId} arms unfold symmetrically`);
        assert.ok(poses.leftLeg.position[0] > 0 && poses.rightLeg.position[0] < 0, `${modelId} legs unfold symmetrically`);
    }
});

test('OrigamiPreview defaults folding demo checkbox to checked, omits exploded button, animates folds, and snaps to final state when unchecked', async () => {
    const THREE = require('three');
    const previewCode = buildSync({
        entryPoints: [path.resolve(__dirname, '../src/pages/figure/origami/OrigamiPreview.tsx')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'three', 'three/*'],
    }).outputFiles[0].text;

    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 900, height: 650, left: 0, top: 0 });

    const rafCallbacks = new Map();
    let nextRafId = 1;
    dom.window.requestAnimationFrame = cb => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
    };
    dom.window.cancelAnimationFrame = id => {
        rafCallbacks.delete(id);
    };
    const stepRaf = async nowMs => {
        const entries = Array.from(rafCallbacks.entries());
        rafCallbacks.clear();
        await React.act(async () => {
            for (const [, cb] of entries) cb(nowMs);
        });
    };

    const renderers = [];
    class Renderer {
        constructor() {
            this.domElement = document.createElement('canvas');
            this.shadowMap = {};
            renderers.push(this);
        }
        setPixelRatio() {}
        setSize() {}
        dispose() { this.disposed = true; }
        forceContextLoss() {}
        render(scene, camera) { this.scene = scene; this.camera = camera; }
    }
    class Orbit extends THREE.EventDispatcher {
        constructor() { super(); this.target = new THREE.Vector3(); }
        update() {}
        dispose() {}
    }
    class Transform extends THREE.EventDispatcher {
        constructor() { super(); this.helper = new THREE.Group(); }
        setMode() {}
        setSpace() {}
        setSize() {}
        dispose() {}
        detach() {}
        getHelper() { return this.helper; }
    }

    const previewModule = { exports: {} };
    vm.runInNewContext(previewCode, {
        module: previewModule,
        exports: previewModule.exports,
        console,
        window: dom.window,
        document: dom.window.document,
        ResizeObserver: class {
            constructor(callback) { this.callback = callback; }
            observe() { this.callback(); }
            disconnect() {}
        },
        require(name) {
            if (name === 'three') return { ...THREE, WebGLRenderer: Renderer };
            if (name.endsWith('/OrbitControls.js')) return { OrbitControls: Orbit };
            if (name.endsWith('/TransformControls.js')) return { TransformControls: Transform };
            return require(name);
        },
    });

    const skin = engine.processSkin(makeSkinCanvas({
        markPixels: [
            [40, 8, [0, 120, 255, 255]],
            [20, 36, [255, 90, 40, 255]],
        ],
    }), 0.5);
    const layout = engine.buildOrigamiLayout(skin.isSlim, 'paper-cute-10cm');
    const faceCanvases = engine.extractPartFaceCanvases(skin.data, layout, false);
    const overlayFaceCanvases = engine.extractOverlayFaceCanvases(skin.data, layout);
    const dualPlan = engine.buildDualLayerPlan(layout, skin.data);

    const root = createRoot(document.getElementById('root'));
    try {
        await React.act(async () => {
            root.render(React.createElement(previewModule.exports.OrigamiPreview, {
                layout,
                faceCanvases,
                overlayFaceCanvases,
                dualPlan,
                includeOverlay: false,
                onToggleOverlay: () => {},
                partLabels: { head: 'Head', torso: 'Torso', leftArm: 'Left arm', rightArm: 'Right arm', leftLeg: 'Left leg', rightLeg: 'Right leg' },
                foldDemoLabel: 'Fold animation',
                foldDemoHint: 'Animate folding',
                overlayLabel: 'Outer layer',
                overlayHint: 'Merge outer layer',
                xrayLabel: 'X-ray supports',
                xrayHint: 'Inspect supports',
                onError: () => assert.fail('OrigamiPreview WebGL setup failed'),
            }));
        });

        // 1) No exploded view button; checkbox is checked by default; X-ray switch remains intact
        assert.equal(document.querySelector('button[aria-pressed]'), null, 'exploded view button is gone');
        const buttons = Array.from(document.querySelectorAll('button'), b => b.textContent);
        assert.deepEqual(buttons, ['X-ray supports']);

        const checkbox = document.querySelector('input[type="checkbox"][name="foldDemo"]');
        assert.ok(checkbox, 'renders folding demo checkbox');
        assert.equal(checkbox.checked, true, 'folding demo checkbox is checked by default');
        const label = document.querySelector(`label[for="${checkbox.id}"]`);
        assert.ok(label && label.textContent.includes('Fold animation'), 'checkbox is paired with accessible label');

        // 2) Initial animation frame starts flat (p = 0) with active RAF loop
        assert.ok(rafCallbacks.size === 1, 'animation loop is running while checked');
        const renderer = renderers[0];
        const headPivot = renderer.scene.children[0];
        const headFrontPanel = headPivot.children[0];
        const headTopHinge = headFrontPanel.children.find(c => c.type === 'Group' && c.position.y > 0);
        assert.ok(headTopHinge, 'head front panel carries hinged top flap');
        assert.ok(Math.abs(headTopHinge.rotation.x) < 1e-6, 'starts flat at 0 rad fold');

        // 3) Step RAF through mid-fold and into assembled hold (p = 1)
        await stepRaf(1000);
        for (let t = 1100; t <= 2600; t += 100) {
            await stepRaf(t);
        }
        assert.ok(headTopHinge.rotation.x < -0.2 && headTopHinge.rotation.x > -Math.PI / 2, 'mid-fold creases between 0 and -90°');

        for (let t = 2700; t <= 6600; t += 100) {
            await stepRaf(t);
        }
        assert.ok(Math.abs(headTopHinge.rotation.x + Math.PI / 2) < 1e-5, 'assembled hold reaches exact -90° crease');

        // 4) Unchecking stops RAF and keeps final assembled state (p = 1) without recreating renderer
        await stepRaf(9900); // move away from p=1 first
        await stepRaf(10000);
        await React.act(async () => {
            checkbox.click();
        });
        assert.equal(checkbox.checked, false);
        assert.equal(rafCallbacks.size, 0, 'unchecking stops requestAnimationFrame loop');
        assert.ok(Math.abs(headTopHinge.rotation.x + Math.PI / 2) < 1e-5, 'unchecking snaps to exact assembled 90° state');
        assert.equal(document.querySelector('svg[role="img"]').style.visibility, 'visible', 'height ruler is visible in final state');
        assert.equal(renderers.length, 1, 'toggling checkbox does not recreate WebGLRenderer');

        // 5) Re-checking restarts folding animation from flat nets
        await React.act(async () => {
            checkbox.click();
        });
        assert.equal(checkbox.checked, true);
        assert.equal(rafCallbacks.size, 1, 're-checking resumes animation loop');
        assert.ok(Math.abs(headTopHinge.rotation.x) < 1e-6, 'restarts cleanly from flat cutout state');
        assert.equal(renderers.length, 1);

        // 6) FE-STU-3: support materials/geometries are shared and support material.version never bumps during 60Hz ticks
        const supportMatSet = new Set();
        const supportGeoSet = new Set();
        let supportMeshCount = 0;
        renderer.scene.traverse(obj => {
            if (obj.isMesh && obj.material && obj.material.isMeshLambertMaterial && !obj.material.map && obj.material.color.getHex() !== 0xebe8e0 && obj.material.color.getHex() !== 0xdfdcd2) {
                supportMeshCount++;
                supportMatSet.add(obj.material);
                supportGeoSet.add(obj.geometry);
            }
        });
        assert.ok(supportMeshCount >= 5, 'dual preview renders support prism meshes');
        assert.ok(supportMatSet.size < supportMeshCount, `support materials are shared (${supportMatSet.size} < ${supportMeshCount})`);
        assert.ok(supportGeoSet.size < supportMeshCount, `support geometries are shared (${supportGeoSet.size} < ${supportMeshCount})`);
        const versionsBeforeTick = new Map([...supportMatSet].map(m => [m, m.version]));
        for (let t = 10100; t <= 10600; t += 100) {
            await stepRaf(t);
        }
        for (const [mat, ver] of versionsBeforeTick) {
            assert.equal(mat.version, ver, 'support material needsUpdate must not fire during per-frame fold ticks');
        }
        const xrayBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'X-ray supports');
        await React.act(async () => { xrayBtn.click(); });
        for (const [mat, ver] of versionsBeforeTick) {
            assert.ok(mat.version > ver, 'toggling X-ray updates shared support material once');
        }

        // 7) FE-STU-14: webglcontextlost stops rAF loop and webglcontextrestored resumes cleanly
        const lostEvt = new dom.window.Event('webglcontextlost', { cancelable: true });
        let contextErrors = 0;
        await React.act(async () => {
            root.render(React.createElement(previewModule.exports.OrigamiPreview, {
                layout,
                faceCanvases,
                overlayFaceCanvases,
                dualPlan,
                includeOverlay: false,
                onToggleOverlay: () => {},
                partLabels: { head: 'Head', torso: 'Torso', leftArm: 'Left arm', rightArm: 'Right arm', leftLeg: 'Left leg', rightLeg: 'Right leg' },
                foldDemoLabel: 'Fold animation',
                foldDemoHint: 'Animate folding',
                overlayLabel: 'Outer layer',
                overlayHint: 'Merge outer layer',
                xrayLabel: 'X-ray supports',
                xrayHint: 'Inspect supports',
                onError: () => { contextErrors++; },
            }));
        });
        const latestRenderer = renderers[renderers.length - 1];
        latestRenderer.domElement.dispatchEvent(lostEvt);
        assert.equal(lostEvt.defaultPrevented, true);
        assert.equal(contextErrors, 1);
        assert.equal(rafCallbacks.size, 0, 'webglcontextlost cancels active rAF loop');
        dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
        assert.equal(rafCallbacks.size, 0, 'visibilitychange does not restart rAF while context is lost');
        latestRenderer.domElement.dispatchEvent(new dom.window.Event('webglcontextrestored'));
        assert.equal(rafCallbacks.size, 1, 'webglcontextrestored resumes active rAF loop');
    } finally {
        await React.act(async () => root.unmount());
        assert.equal(renderers[0].disposed, true);
        assert.equal(rafCallbacks.size, 0, 'unmount cancels animation loop');
        global.window = previous.window;
        global.document = previous.document;
        global.IS_REACT_ACT_ENVIRONMENT = previous.act;
        dom.window.close();
    }
});

test('3D triangular supports use inward-mitered walls and stay 100% clip-free against base faces, outer layers, and sibling body parts across all frames', async () => {
    const THREE = require('three');

    // 1) Pure mitered wall vertex check: zero outward (-Y) extrusion and exact 120° inner-corner join
    const miter = engine.buildMiteredPrismWallPositions(3.2, 0.18, 1.2);
    assert.equal(miter.positions.length, 108);
    for (let i = 0; i < miter.positions.length; i += 3) {
        const vx = miter.positions[i];
        const vy = miter.positions[i + 1];
        const vz = miter.positions[i + 2];
        assert.ok(vy >= -1e-6 && vy <= miter.thickness + 1e-6, `mitered wall y=${vy} stays strictly inward`);
        assert.ok(Math.abs(vx) <= 1.6 + 1e-5, `mitered wall x=${vx} never protrudes past triangle corner`);
        assert.ok(Math.abs(vz) <= 0.6 + 1e-5, `mitered wall z=${vz} stays within prismHeight`);
    }

    const previewCode = buildSync({
        entryPoints: [path.resolve(__dirname, '../src/pages/figure/origami/OrigamiPreview.tsx')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'three', 'three/*'],
    }).outputFiles[0].text;

    for (const modelId of ['paper-std-10cm', 'paper-cute-10cm']) {
        const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
        const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
        global.window = dom.window;
        global.document = dom.window.document;
        global.IS_REACT_ACT_ENVIRONMENT = true;
        dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 900, height: 650, left: 0, top: 0 });

        const rafCallbacks = new Map();
        let nextRafId = 1;
        dom.window.requestAnimationFrame = cb => {
            const id = nextRafId++;
            rafCallbacks.set(id, cb);
            return id;
        };
        dom.window.cancelAnimationFrame = id => rafCallbacks.delete(id);
        const stepRaf = async nowMs => {
            const entries = Array.from(rafCallbacks.entries());
            rafCallbacks.clear();
            await React.act(async () => {
                for (const [, cb] of entries) cb(nowMs);
            });
        };

        const renderers = [];
        class Renderer {
            constructor() {
                this.domElement = document.createElement('canvas');
                this.shadowMap = {};
                renderers.push(this);
            }
            setPixelRatio() {}
            setSize() {}
            dispose() {}
            forceContextLoss() {}
            render(scene, camera) { this.scene = scene; this.camera = camera; }
        }
        class Orbit extends THREE.EventDispatcher {
            constructor() { super(); this.target = new THREE.Vector3(); }
            update() {}
            dispose() {}
        }
        class Transform extends THREE.EventDispatcher {
            constructor() { super(); this.helper = new THREE.Group(); }
            setMode() {}
            setSpace() {}
            setSize() {}
            dispose() {}
            detach() {}
            getHelper() { return this.helper; }
        }

        const previewModule = { exports: {} };
        vm.runInNewContext(previewCode, {
            module: previewModule,
            exports: previewModule.exports,
            console,
            window: dom.window,
            document: dom.window.document,
            ResizeObserver: class {
                constructor(callback) { this.callback = callback; }
                observe() { this.callback(); }
                disconnect() {}
            },
            require(name) {
                if (name === 'three') return { ...THREE, WebGLRenderer: Renderer };
                if (name.endsWith('/OrbitControls.js')) return { OrbitControls: Orbit };
                if (name.endsWith('/TransformControls.js')) return { TransformControls: Transform };
                return require(name);
            },
        });

        const skin = engine.processSkin(makeSkinCanvas({ fillAllOverlay: true }), 0.5);
        const layout = engine.buildOrigamiLayout(skin.isSlim, modelId);
        const faceCanvases = engine.extractPartFaceCanvases(skin.data, layout, false);
        const overlayFaceCanvases = engine.extractOverlayFaceCanvases(skin.data, layout);
        const dualPlan = engine.buildDualLayerPlan(layout, skin.data);
        const mmToWorld = 1 / 3.011111111111111;

        const root = createRoot(document.getElementById('root'));
        try {
            await React.act(async () => {
                root.render(React.createElement(previewModule.exports.OrigamiPreview, {
                    layout,
                    faceCanvases,
                    overlayFaceCanvases,
                    dualPlan,
                    includeOverlay: false,
                    onToggleOverlay: () => {},
                    partLabels: { head: 'Head', torso: 'Torso', leftArm: 'Left arm', rightArm: 'Right arm', leftLeg: 'Left leg', rightLeg: 'Right leg' },
                    foldDemoLabel: 'Fold animation',
                    overlayLabel: 'Outer layer',
                    overlayHint: 'Merge outer layer',
                    xrayLabel: 'X-ray supports',
                    xrayHint: 'Inspect supports',
                    onError: () => assert.fail('OrigamiPreview WebGL setup failed'),
                }));
            });

            const scene = renderers[0].scene;
            const partPivots = scene.children.slice(0, 6);
            assert.equal(partPivots.length, 6);

            const isAncestorsVisible = obj => {
                let cur = obj;
                while (cur) {
                    if (!cur.visible) return false;
                    cur = cur.parent;
                }
                return true;
            };

            const collectFaceAttachments = () => {
                const entries = [];
                partPivots.forEach((pivot, partIdx) => {
                    const part = layout.parts[partIdx];
                    pivot.traverse(obj => {
                        // A face panelGroup has frontMesh (PlaneGeometry), backMesh (PlaneGeometry), plus optional ovMesh & supportRoot Groups
                        if (obj.type !== 'Group') return;
                        const planeMeshes = obj.children.filter(c => c.isMesh && c.geometry.type === 'PlaneGeometry');
                        if (planeMeshes.length < 2) return;
                        const ovMesh = planeMeshes.find(m => m.material && m.material.transparent);
                        const supportRoots = obj.children.filter(c => c.type === 'Group' && c.children.some(gc => gc.isMesh && gc.geometry.type === 'BufferGeometry'));
                        if (supportRoots.length > 0) {
                            entries.push({ part, partIdx, pivot, facePanel: obj, ovMesh, supportRoots });
                        }
                    });
                });
                return entries;
            };

            const faceEntries = collectFaceAttachments();
            const totalSupportRoots = faceEntries.reduce((sum, e) => sum + e.supportRoots.length, 0);
            assert.ok(totalSupportRoots >= 80, `${modelId} retains >= 80 visible exterior 3D triangular supports (got ${totalSupportRoots})`);

            const auditNoClippingAtCurrentPose = (frameTag, checkAssembledBodySolids, checkBaseXYBounds = false) => {
                scene.updateMatrixWorld(true);
                const partInvs = partPivots.map(p => p.matrixWorld.clone().invert());
                const vWorld = new THREE.Vector3();
                const vFace = new THREE.Vector3();
                const vOther = new THREE.Vector3();

                for (const entry of faceEntries) {
                    const faceInv = entry.facePanel.matrixWorld.clone().invert();
                    const basePlaneGeo = entry.facePanel.children.find(c => c.isMesh && c.geometry.type === 'PlaneGeometry' && (!c.material || !c.material.transparent)).geometry;
                    basePlaneGeo.computeBoundingBox();
                    const baseBox = basePlaneGeo.boundingBox;
                    const baseW = baseBox.max.x - baseBox.min.x;
                    const baseH = baseBox.max.y - baseBox.min.y;
                    const isTaperedFrontBack = entry.part.taper > 0 && Math.abs(baseW - entry.part.sizeMm[0] * mmToWorld) < 1e-3 && Math.abs(baseH - entry.part.sizeMm[1] * mmToWorld) < 1e-3;
                    const ovVisible = entry.ovMesh && isAncestorsVisible(entry.ovMesh);
                    const ovZ = ovVisible ? entry.ovMesh.position.z : Infinity;
                    const supportAABBs = [];

                    for (const supRoot of entry.supportRoots) {
                        if (!isAncestorsVisible(supRoot)) continue;
                        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
                        supRoot.traverse(mesh => {
                            if (!mesh.isMesh || !isAncestorsVisible(mesh)) return;
                            const pos = mesh.geometry.attributes.position;
                            for (let i = 0; i < pos.count; i++) {
                                vWorld.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
                                vFace.copy(vWorld).applyMatrix4(faceInv);
                                if (vFace.x < minX) minX = vFace.x;
                                if (vFace.x > maxX) maxX = vFace.x;
                                if (vFace.y < minY) minY = vFace.y;
                                if (vFace.y > maxY) maxY = vFace.y;

                                // 1) Strictly above base face (z > 0) — no z-fighting or base-face penetration
                                assert.ok(
                                    vFace.z >= 1e-4,
                                    `${modelId} [${frameTag}] ${entry.part.id} support vertex dipped into base face (z=${vFace.z})`,
                                );
                                // 2) Strictly below floating outer-layer sticker whenever sticker is visible
                                if (ovVisible) {
                                    assert.ok(
                                        vFace.z <= ovZ - 1e-4,
                                        `${modelId} [${frameTag}] ${entry.part.id} support vertex poked through outer sticker (z=${vFace.z} vs ovZ=${ovZ})`,
                                    );
                                }
                                // 3) Strictly inside host base face lateral (X, Y) bounds (no corner overhang!)
                                if (checkBaseXYBounds) {
                                    assert.ok(
                                        Math.abs(vFace.y) <= baseH / 2 + 1e-4,
                                        `${modelId} [${frameTag}] ${entry.part.id} support vertex overhung base Y (${vFace.y} vs ±${baseH / 2})`,
                                    );
                                    const ty = Math.max(0, Math.min(1, (vFace.y + baseH / 2) / baseH));
                                    const halfRowW = (baseW * (1 - (isTaperedFrontBack ? entry.part.taper : 0) * ty)) / 2;
                                    assert.ok(
                                        Math.abs(vFace.x) <= halfRowW + 1e-4,
                                        `${modelId} [${frameTag}] ${entry.part.id} support vertex overhung base X (${vFace.x} vs ±${halfRowW})`,
                                    );
                                }
                                // 4) Never penetrates any other body part's solid 3D block
                                if (checkAssembledBodySolids) {
                                    for (let q = 0; q < 6; q++) {
                                        if (q === entry.partIdx) continue;
                                        const otherPart = layout.parts[q];
                                        const W = otherPart.sizeMm[0] * mmToWorld;
                                        const H = otherPart.sizeMm[1] * mmToWorld;
                                        const D = otherPart.sizeMm[2] * mmToWorld;
                                        vOther.copy(vWorld).applyMatrix4(partInvs[q]);
                                        if (Math.abs(vOther.y) < H / 2 - 1e-4 && Math.abs(vOther.z) < D / 2 - 1e-4) {
                                            const ty = Math.max(0, Math.min(1, (vOther.y + H / 2) / H));
                                            const halfW = (W * (1 - otherPart.taper * ty)) / 2;
                                            assert.ok(
                                                Math.abs(vOther.x) >= halfW - 1e-4,
                                                `${modelId} [${frameTag}] ${entry.part.id} support vertex penetrated ${otherPart.id} solid block`,
                                            );
                                        }
                                    }
                                }
                            }
                        });
                        if (minX <= maxX) supportAABBs.push({ minX, maxX, minY, maxY });
                    }

                    // 5) Same-face sibling supports never overlap each other even while unfolding
                    for (let a = 0; a < supportAABBs.length; a++) {
                        for (let b = a + 1; b < supportAABBs.length; b++) {
                            const A = supportAABBs[a];
                            const B = supportAABBs[b];
                            const overlaps = A.minX < B.maxX - 1e-4 && A.maxX > B.minX + 1e-4 && A.minY < B.maxY - 1e-4 && A.maxY > B.minY + 1e-4;
                            assert.equal(overlaps, false, `${modelId} [${frameTag}] ${entry.part.id} same-face supports #${a} and #${b} overlapped`);
                        }
                    }
                }
            };

            // Step through an entire 9.6s cycle at 100ms resolution and verify zero clipping at EVERY frame (both mid-animation and assembled!)
            await stepRaf(1000);
            for (let t = 1100; t <= 10600; t += 100) {
                await stepRaf(t);
                const elapsed = t - 1000;
                const p = engine.sampleOrigamiDemoProgress(elapsed, false);
                auditNoClippingAtCurrentPose(`t=${elapsed}ms(p=${p.toFixed(2)})`, true, true);
            }

            // Uncheck checkbox -> static final assembled pose must also be 100% clip-free
            const checkbox = document.querySelector('input[type="checkbox"][name="foldDemo"]');
            await React.act(async () => checkbox.click());
            auditNoClippingAtCurrentPose('static-assembled', true, true);
        } finally {
            await React.act(async () => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            dom.window.close();
        }
    }
});

test('OrigamiPreview paints numbered triangle markers onto 3D inner-layer skin textures in DUAL mode and none in SINGLE mode', async () => {
    const THREE = require('three');
    const previewCode = buildSync({
        entryPoints: [path.resolve(__dirname, '../src/pages/figure/origami/OrigamiPreview.tsx')],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        external: ['react', 'react/jsx-runtime', 'three', 'three/*'],
    }).outputFiles[0].text;

    const runPreviewMarkerSpy = async (isDualMode) => {
        const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
        const previous = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
        global.window = dom.window;
        global.document = dom.window.document;
        global.IS_REACT_ACT_ENVIRONMENT = true;
        dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height: 600, left: 0, top: 0 });
        dom.window.requestAnimationFrame = () => 1;
        dom.window.cancelAnimationFrame = () => {};

        const closedTriangles = [];
        const drawnLabels = [];
        dom.window.HTMLCanvasElement.prototype.getContext = function (type) {
            if (type !== '2d') return null;
            let pts = [];
            return {
                imageSmoothingEnabled: false,
                fillStyle: '',
                strokeStyle: '',
                lineWidth: 1,
                lineJoin: 'round',
                font: '',
                textAlign: 'center',
                textBaseline: 'middle',
                drawImage() {},
                getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(180), width: w, height: h }),
                save() {},
                restore() {},
                beginPath() { pts = []; },
                moveTo(x, y) { pts = [[x, y]]; },
                lineTo(x, y) { pts.push([x, y]); },
                closePath() { if (pts.length === 3) closedTriangles.push([...pts]); },
                fill() {},
                stroke() {},
                strokeText() {},
                fillText(text, x, y) { drawnLabels.push({ text: String(text), x, y }); },
            };
        };

        class Renderer {
            constructor() { this.domElement = document.createElement('canvas'); this.shadowMap = {}; }
            setPixelRatio() {} setSize() {} dispose() {} forceContextLoss() {} render() {}
        }
        class Orbit extends THREE.EventDispatcher {
            constructor() { super(); this.target = new THREE.Vector3(); }
            update() {} dispose() {}
        }
        class Transform extends THREE.EventDispatcher {
            constructor() { super(); this.helper = new THREE.Group(); }
            setMode() {} setSpace() {} setSize() {} dispose() {} detach() {} getHelper() { return this.helper; }
        }

        const previewModule = { exports: {} };
        vm.runInNewContext(previewCode, {
            module: previewModule,
            exports: previewModule.exports,
            console,
            window: dom.window,
            document: dom.window.document,
            ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb(); } disconnect() {} },
            require(name) {
                if (name === 'three') return { ...THREE, WebGLRenderer: Renderer };
                if (name.endsWith('/OrbitControls.js')) return { OrbitControls: Orbit };
                if (name.endsWith('/TransformControls.js')) return { TransformControls: Transform };
                return require(name);
            },
        });

        const skin = engine.processSkin(makeSkinCanvas({
            markPixels: [
                [40, 8, [0, 120, 255, 255]],
                [23, 38, [255, 90, 40, 255]],
            ],
        }), 0.5);
        const layout = engine.buildOrigamiLayout(skin.isSlim, 'paper-std-10cm');
        const faceCanvases = engine.extractPartFaceCanvases(skin.data, layout, !isDualMode);
        const overlayFaceCanvases = isDualMode ? engine.extractOverlayFaceCanvases(skin.data, layout) : undefined;
        const dualPlan = isDualMode ? engine.buildDualLayerPlan(layout, skin.data) : undefined;

        const root = createRoot(dom.window.document.getElementById('root'));
        try {
            await React.act(async () => {
                root.render(React.createElement(previewModule.exports.OrigamiPreview, {
                    layout,
                    faceCanvases,
                    overlayFaceCanvases,
                    dualPlan,
                    includeOverlay: !isDualMode,
                    onToggleOverlay: () => {},
                    partLabels: { head: 'Head', torso: 'Torso', leftArm: 'Left arm', rightArm: 'Right arm', leftLeg: 'Left leg', rightLeg: 'Right leg' },
                    foldDemoLabel: 'Fold animation',
                    overlayLabel: 'Outer layer',
                    overlayHint: 'Merge outer layer',
                    xrayLabel: 'X-ray supports',
                    xrayHint: 'Inspect supports',
                    onError: () => assert.fail('OrigamiPreview setup failed'),
                }));
            });
            return { closedTriangles, drawnLabels, supportCount: dualPlan ? dualPlan.supportCount : 0 };
        } finally {
            await React.act(async () => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            dom.window.close();
        }
    };

    const dualRes = await runPreviewMarkerSpy(true);
    assert.equal(dualRes.supportCount, 2);
    assert.equal(dualRes.closedTriangles.length, 2 * 3, 'DUAL 3D preview draws triangle fill + halo + outline for both supports');
    assert.deepEqual(dualRes.drawnLabels.map(l => l.text), ['1', '2'], 'DUAL 3D preview draws sequence numbers 1 and 2');
    // Verify each label sits at the centroid of its drawn triangle
    for (let i = 0; i < 2; i++) {
        const [a, b, c] = dualRes.closedTriangles[i * 3];
        const cx = (a[0] + b[0] + c[0]) / 3;
        const cy = (a[1] + b[1] + c[1]) / 3;
        assert.ok(Math.abs(dualRes.drawnLabels[i].x - cx) < 1e-3, `3D label #${i + 1} X centered in triangle`);
        assert.ok(Math.abs(dualRes.drawnLabels[i].y - cy) < 2.0, `3D label #${i + 1} Y centered in triangle`);
    }

    const singleRes = await runPreviewMarkerSpy(false);
    assert.equal(singleRes.closedTriangles.length, 0, 'SINGLE 3D preview draws zero triangle markers');
    assert.equal(singleRes.drawnLabels.length, 0, 'SINGLE 3D preview draws zero support numbers');
});

test('origami page reads ?model= query parameter on load, persists across remount, syncs manual changes, and updates on navigation', async () => {
    const publicSkin = {
        id: 'origami-skin',
        name: 'Paper Hero',
        is_public: true,
        result: 'https://cdn.example.test/origami-skin.png',
        creator: { id: 'maker1', username: 'CraftMaker' },
    };
    await withOrigamiPage({
        guest: true,
        empty: true,
        search: '?id=origami-skin&model=paper-cute-10cm',
        skins: { 'origami-skin': { data: publicSkin } },
    }, async env => {
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-cute-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-cute-10cm');
        assert.equal(env.generatedCalls.at(-1).info.modelName, 'PAPER-CUTE-10cm · DUAL');

        await env.remount();
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-cute-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-cute-10cm');

        await env.selectModel('paper-std-10cm');
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-std-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-std-10cm');
        assert.deepEqual(
            JSON.parse(JSON.stringify(env.navigations.at(-1))),
            [{ search: '?id=origami-skin&model=paper-std-10cm' }, { replace: true, state: null }],
        );

        await env.navigate('?id=origami-skin&model=paper-std-10cm');
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-std-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-std-10cm');

        await env.navigate('?id=origami-skin&model=paper-cute-10cm');
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-cute-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-cute-10cm');

        await env.navigate('?id=origami-skin&model=unknown-model');
        await env.finish();
        assert.equal(env.node.querySelectorAll('header select')[0].value, 'paper-std-10cm');
        assert.equal(env.generatedCalls.at(-1).opts.modelId, 'paper-std-10cm');
    });
});

test('review | cancelling between the base and overlay sheets releases all partial Blob URLs', async () => {
    const controller = new AbortController();
    const before = new Set(engineBlobs.keys());
    try {
        await assert.rejects(engine.generateOrigami(
            makeSkinCanvas({ fillAllOverlay: true }), controller.signal,
            progress => { if (progress === 78) controller.abort(); },
            undefined, { modelId: 'paper-std-10cm', layerMode: 'dual' },
        ), { name: 'AbortError' });
        assert.deepEqual([...engineBlobs.keys()].filter(key => !before.has(key)), []);
    } finally {
        for (const url of engineBlobs.keys()) if (!before.has(url)) engineContext.URL.revokeObjectURL(url);
    }
});

test('FE-STU-18: origamiEngine defers SVG blobs when generateSvg is false, caches face getImageData per face, and shrinks fullCanvas in try/finally', async () => {
    const controller = new AbortController();
    const beforeBlobs = new Set(engineBlobs.keys());
    const output = await engine.generateOrigami(
        makeSkinCanvas({ fillAllOverlay: true }),
        controller.signal,
        () => {},
        undefined,
        { modelId: 'paper-std-10cm', layerMode: 'dual', generateSvg: false },
    );
    try {
        assert.equal(output.svgUrl, '', 'SVG blob generation is deferred when generateSvg is false');
        assert.ok(output.sheets.every(sheet => sheet.svgUrl === ''));
        const lazySvgUrl = engine.ensureOrigamiSheetSvgUrl(output, 0);
        assert.ok(lazySvgUrl, 'ensureOrigamiSheetSvgUrl generates SVG lazily on demand');
        assert.equal(engine.ensureOrigamiSheetSvgUrl(output, 0), lazySvgUrl, 'subsequent calls reuse cached SVG URL');
        assert.ok(engineBlobs.has(lazySvgUrl));

        // Verify per-face ImageData caching: adding 5 anchors on head.front does not increase getImageData calls vs 1 anchor.
        const headFront = output.faceCanvases.head.front;
        const headFrontCtx = headFront.getContext('2d');
        const origGetImageData = headFrontCtx.getImageData.bind(headFrontCtx);
        let getImageDataCalls = 0;
        headFrontCtx.getImageData = (...args) => { getImageDataCalls++; return origGetImageData(...args); };
        headFront.getContext = () => headFrontCtx;
        const makeAnchor = index => ({ index, partId: 'head', faceName: 'front', islandId: `H${index}`, baseU: 0.25, baseV: 0.25, sideMm: 4, color: [100, 100, 100], faceOffsetXMm: 0, faceOffsetYMm: 0 });
        const sheetOne = engine.renderOrigamiBasePage(output.layout.basePages[0], output.layout, output.faceCanvases, 2, undefined, undefined, { supportAnchors: [makeAnchor(1)] });
        sheetOne.width = sheetOne.height = 1;
        const callsForOneAnchor = getImageDataCalls;
        getImageDataCalls = 0;
        const sheetFive = engine.renderOrigamiBasePage(output.layout.basePages[0], output.layout, output.faceCanvases, 2, undefined, undefined, { supportAnchors: [1, 2, 3, 4, 5].map(makeAnchor) });
        sheetFive.width = sheetFive.height = 1;
        assert.equal(getImageDataCalls, callsForOneAnchor, 'renderOrigamiBasePage caches face ImageData once per face regardless of anchor count');

        // Verify fullCanvas shrinks to 1x1 even if toBlob throws
        const createdFullCanvases = [];
        engineContext.OffscreenCanvas = function (w, h) {
            delete engineContext.OffscreenCanvas;
            const c = engine.createCanvas(w, h);
            engineContext.OffscreenCanvas = arguments.callee;
            if (w >= 3000) {
                c.toBlob = () => { throw new Error('Simulated PNG encode failure'); };
                createdFullCanvases.push(c);
            }
            return c;
        };
        try {
            await assert.rejects(
                engine.generateFullOrigamiAssets(output, controller.signal, () => {}, 0),
                /Simulated PNG encode failure/,
            );
            assert.equal(createdFullCanvases.length, 1);
            assert.equal(createdFullCanvases[0].width, 1, 'fullCanvas width shrunk to 1 in try/finally on error');
            assert.equal(createdFullCanvases[0].height, 1, 'fullCanvas height shrunk to 1 in try/finally on error');
        } finally {
            delete engineContext.OffscreenCanvas;
        }
    } finally {
        engine.disposeOrigami(output);
    }
    assert.deepEqual([...engineBlobs.keys()].filter(key => !beforeBlobs.has(key)), [], 'disposeOrigami revokes lazy SVG URL too');
});

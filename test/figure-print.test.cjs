const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const THREE = require('three');
const blank = Math.fround(new THREE.Color(0xe8e8e8).r);
const blankRgb = [blank, blank, blank];

const code = buildSync({
    stdin: { contents: `
        export * from './src/pages/figure/print/figureEngine';
        export { FIGURE_MODELS, getOrderPrintModel, getPrintModelProfile } from './src/pages/figure/print/figureModels';
        export { composeMergedPages, computeMergedSheetLayout } from './src/lib/minefigure/web_sticker/src/sticker/mergedComposer.js';
        export { generateParts, disposeStickerParts } from './src/lib/minefigure/web_sticker/src/sticker/stickerCore.js';
        export { resizeCanvasNearest } from './src/lib/minefigure/web_sticker/src/sticker/rasterTransform.js';
        export { getAssemblyCutterSource } from './src/lib/minefigure/web_sticker/src/sticker/assemblySettings.js';
        export { getUntaperedCuteTorsoCanvas } from './src/lib/minefigure/web_sticker/src/sticker/characterShape.js';
        export { projectHeightRuler } from './src/pages/figure/print/heightRuler';
        export { drawStickerInfo } from './src/pages/figure/print/stickerInfo';
        export { createPreviewPart } from './src/pages/figure/print/previewParts';
        export { createAssemblyPreview, ARM_TUBE_OUTER_DIAMETER_MM } from './src/pages/figure/print/explodedView';
        export { TokenRegistry } from './src/lib/minefigure/web_model/src/mcModel/tokens';
        export { createDecorCubes } from './src/lib/minefigure/web_model/src/mcModel/skinBlocks';
        export { buildHead } from './src/lib/minefigure/web_model/src/mcModel/parts';
        export { buildPartGeometry } from './src/lib/minefigure/web_model/src/mcModel/csg';
        export { createSkinVoxelGeometry } from './src/lib/minefigure/web_sticker/src/sticker/voxelPreview.js';
        export { buildFigure } from './src/lib/minefigure/web_model/src/mcModel/figure';
        export { getManifold } from './src/lib/minefigure/web_model/src/manifoldRuntime';
        export { buildStickerClearanceTool } from './src/lib/minefigure/web_model/src/mcModel/stickerClearance';
        export { createCanvas, processSkin, resolveVoxelConsistency } from './src/lib/minefigure/web_sticker/src/sticker/skinHelper.js';
        export { generatePageCutterSVG, traceCutterPathsWithCircularHoles } from './src/lib/minefigure/web_sticker/src/sticker/vectorTracer.js';
        export { renderSkinPreview, disposePreviewRenderer } from './src/lib/minefigure/web_sticker/src/sticker/previewRenderer.js';
        export { normalizeAssemblySettings, validateStickerAssemblySettings, assemblySockets, MODEL_MM_PER_UNIT, ASSEMBLY_HOLES, assemblyFaceSize, stickerHoleCircle } from './src/lib/minefigure/shared/assemblySettings.js';
    `, resolveDir: path.resolve(__dirname, '..'), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false,
    external: ['three', 'three/*', 'manifold-3d', 'manifold-3d/*'],
}).outputFiles[0].text;
const moduleRef = { exports: {} };
const engineContext = { module: moduleRef, exports: moduleRef.exports, require: name => name === 'manifold-3d' ? async options => (await import('manifold-3d')).default(options) : require(name), console, setTimeout, clearTimeout, requestAnimationFrame: callback => setTimeout(callback, 0), Blob, URL, AbortController, DOMException };
vm.runInNewContext(code, engineContext);
const engine = moduleRef.exports;

// Record the real composer's printed borders, labels and image placements while
// retaining the existing headless pixel canvas for all raster/cutter operations.
async function recordStickerSheet(options, slim, check, source = skinCanvas(false, slim)) {
    const sheets = [];
    function RecordingCanvas(width, height) {
        delete engineContext.OffscreenCanvas;
        const canvas = engine.createCanvas(width, height);
        engineContext.OffscreenCanvas = RecordingCanvas;
        if ((width === 840 && height === 1188) || (width === 4200 && height === 5940)) {
            const drawing = { canvas, borders: [], labels: [], images: [] };
            const context = canvas.getContext('2d');
            const drawImage = context.drawImage;
            context.strokeRect = (x, y, width, height) => drawing.borders.push({ x, y, width, height });
            context.fillText = (text, x, y) => drawing.labels.push({ text, x, y });
            context.drawImage = (image, ...args) => { drawing.images.push({ x: args[0], y: args[1], width: image.width, height: image.height }); drawImage(image, ...args); };
            canvas.getContext = () => context;
            sheets.push(drawing);
        }
        return canvas;
    }
    engineContext.OffscreenCanvas = RecordingCanvas;
    let pages = [];
    try {
        const skin = engine.processSkin(source, 0.5);
        pages = await engine.composeMergedPages(skin, { cuteMode: true, modelScale: 1.5, ...options });
        await check(pages, sheets.find(sheet => sheet.canvas === pages[0].pageCanvas));
    } finally {
        delete engineContext.OffscreenCanvas;
        for (const page of pages) for (const canvas of [page.pageCanvas, page.cutterCanvas, ...page.cutterLayers]) if (canvas) canvas.width = canvas.height = 1;
    }
}

function skinCanvas(legacy = false, slim = false) {
    const canvas = engine.createCanvas(64, legacy ? 32 : 64);
    const ctx = canvas.getContext('2d');
    ctx.fillRect(0, 0, 64, canvas.height);
    ctx.clearRect(32, 0, 32, 16);
    if (!legacy) {
        ctx.clearRect(0, 32, 64, 16);
        ctx.clearRect(0, 48, 16, 16);
        ctx.clearRect(48, 48, 16, 16);
        if (slim) ctx.clearRect(47, 52, 1, 1);
    }
    return canvas;
}

function previewFixture() {
    const geometries = [
        new THREE.BoxGeometry(3, 4, 5).rotateX(0.3).translate(6, -2, 9),
        new THREE.BoxGeometry(1, 2, 1).translate(8, -2, 10),
    ];
    const part = { id: 'leftArm', label: 'Arm', position: [0, 0, -4], meshes: geometries.map(geometry => ({ geometry, name: 'mesh' })), cutters: [] };
    const preview = engine.createPreviewPart(part);
    const scene = new THREE.Scene();
    const world = new THREE.Group();
    world.rotation.x = -Math.PI / 2;
    scene.add(world);
    world.add(preview.pivot);
    scene.updateMatrixWorld(true);
    return { geometries, part, preview, scene, world, dispose: () => {
        geometries.forEach(geometry => geometry.dispose());
        preview.meshes.forEach(mesh => mesh.material.dispose());
    } };
}

test('preview pivots sit at part centers without moving baked assembly geometry', () => {
    const fixture = previewFixture();
    try {
        const { preview, part, world } = fixture;
        const center = new THREE.Box3().setFromObject(preview.pivot).getCenter(new THREE.Vector3());
        assert.ok(preview.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(center) < 1e-8);
        const originalMatrix = world.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(...part.position));
        for (const mesh of preview.meshes) {
            const positions = mesh.geometry.getAttribute('position');
            for (let index = 0; index < positions.count; index++) {
                const vertex = new THREE.Vector3().fromBufferAttribute(positions, index);
                assert.ok(vertex.clone().applyMatrix4(originalMatrix).distanceTo(vertex.applyMatrix4(mesh.matrixWorld)) < 1e-8);
            }
        }
    } finally { fixture.dispose(); }
});

test('XYZ drags move only the selected part in world space and leave STL data intact', async () => {
    const { TransformControls } = await import('three/examples/jsm/controls/TransformControls.js');
    const fixture = previewFixture();
    const { preview, part, scene, world } = fixture;
    const neighbor = engine.createPreviewPart({ ...part, position: [10, 0, -4] });
    world.add(neighbor.pivot);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    const center = preview.pivot.getWorldPosition(new THREE.Vector3());
    camera.position.copy(center).add(new THREE.Vector3(25, 15, 30));
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const transform = new TransformControls(camera);
    scene.add(transform.getHelper());
    transform.setSpace('world');
    transform.attach(preview.pivot);
    const neighborPosition = neighbor.pivot.position.clone();
    const originalStl = Buffer.from(await engine.exportPartStl(part).arrayBuffer());
    try {
        for (const axis of ['X', 'Y', 'Z']) {
            transform.axis = axis;
            scene.updateMatrixWorld(true);
            const start = preview.pivot.getWorldPosition(new THREE.Vector3());
            const displacement = new THREE.Vector3().setComponent('XYZ'.indexOf(axis), 2);
            const down = start.clone().project(camera);
            const move = start.clone().add(displacement).project(camera);
            transform.pointerDown({ x: down.x, y: down.y, button: 0 });
            transform.pointerMove({ x: move.x, y: move.y, button: -1 });
            transform.pointerUp({ button: 0 });
            scene.updateMatrixWorld(true);
            assert.ok(preview.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(start.add(displacement)) < 1e-7, axis);
            assert.ok(neighbor.pivot.position.equals(neighborPosition), 'other parts stay in place');
        }
        assert.deepEqual(Buffer.from(await engine.exportPartStl(part).arrayBuffer()), originalStl, 'preview movement cannot alter printable mesh data');
        preview.pivot.position.copy(preview.initialPosition);
        scene.updateMatrixWorld(true);
        assert.ok(preview.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(center) < 1e-8, 'reset restores assembled position');
    } finally {
        transform.getHelper().dispose(); // Headless controls have no DOM listeners to disconnect.
        neighbor.meshes.forEach(mesh => mesh.material.dispose());
        fixture.dispose();
    }
});

test('only the head shell, sticker edges and socket datum change with the outer scale', () => {
    assert.equal(engine.normalizeAssemblySettings().headOuterScale, 9 / 8);
    for (const headOuterScale of [8 / 8, 9.1 / 8, Infinity, NaN, '8.5', null]) {
        assert.throws(() => engine.normalizeAssemblySettings({ headOuterScale }));
    }
    for (const width of [8.1, 8.5, 9]) {
        const headOuterScale = width / 8;
        const settings = engine.normalizeAssemblySettings({ headOuterScale }, true, 1.5);
        const layout = engine.computeMergedSheetLayout({ assemblySettings: settings });
        const headPixels = Math.floor(Math.floor(width * 50) * 1.5);
        const printPixels = Math.floor(headPixels * 542 / 450);
        assert.equal(layout.faceMap.get('0/2').width, printPixels);
        const reference = engine.computeMergedSheetLayout();
        for (const face of layout.faces.filter(face => face.partIndex !== 0)) {
            const other = reference.faceMap.get(`${face.partIndex}/${face.faceIndex}`);
            assert.equal(face.width, other.width);
            assert.equal(face.height, other.height);
        }
        const socket = engine.assemblySockets(0, settings, false, true, 1.5)[0];
        const surface = socket.center[2] - (10.2 / engine.MODEL_MM_PER_UNIT - socket.length / 2);
        assert.ok(Math.abs(surface + width / 2 * 1.5) < 1e-9);
    }
});

test('Cute defaults validate for both arm types and keep all six limbs whole', () => {
    for (const slim of [false, true]) {
        const settings = engine.validateStickerAssemblySettings(engine.normalizeAssemblySettings({}, true), slim, true);
        assert.equal(settings.splitArms, false);
        assert.equal(settings.splitLegs, false);
        assert.equal(settings.holeDiameters.leftArm, 4.1);
        assert.equal(settings.holeDiameters.headBottom, 7.8);
        assert.equal(settings.torsoSideHoleTopDistanceMm, 5);
        const shoulder = engine.assemblySockets(1, settings, slim, true).find(socket => socket.id === 'torsoLeftArm');
        assert.ok(Math.abs(shoulder.radius * 2 * engine.MODEL_MM_PER_UNIT - 4.1) < 1e-9);
    }
});

for (const slim of [false, true]) test(`exploded Cute assembly maps every joint and non-printed tube without modifying ${slim ? 'slim' : 'classic'} STL geometry`, async () => {
    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    const model = await engine.buildFigure(Float32Array.from(skin.data, channel => channel / 255), 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: true, isAlex: slim, fillTransparentBase: false,
        assemblySettings: engine.normalizeAssemblySettings({}, true),
    });
    const before = await Promise.all(model.results.map(async part => Buffer.from(await engine.exportPartStl(part).arrayBuffer())));
    const assembly = engine.createAssemblyPreview(model.results, slim, 'cute7');
    const { items } = assembly;
    const head = items.find(item => item.key === 'head');
    const arm = items.find(item => item.key === 'leftArm');
    const tube = items.find(item => item.key === 'leftTube');
    let externalDisposed = false, printableDisposed = false;
    tube.meshes[0].geometry.addEventListener('dispose', () => { externalDisposed = true; });
    model.results[0].meshes[0].geometry.addEventListener('dispose', () => { printableDisposed = true; });
    try {
        assert.equal(items.length, 11, 'six body parts, one long joint, two short joints and two tubes');
        assert.equal(items.filter(item => item.pivot.visible).length, 8);
        assert.deepEqual(Array.from(assembly.connections, link => [link.from.item.key, link.item.key, link.to.item.key]), [
            ['torso', 'longConnector', 'head'], ['torso', 'shortConnector', 'leftLeg'], ['torso', 'rightHipJoint', 'rightLeg'],
            ['torso', 'leftTube', 'leftArm'], ['torso', 'rightTube', 'rightArm'],
        ]);
        const short = items.find(item => item.key === 'shortConnector');
        const rightShort = items.find(item => item.key === 'rightHipJoint');
        assert.equal(short.meshes[0].geometry, rightShort.meshes[0].geometry);
        assert.notEqual(short.meshes[0].material, rightShort.meshes[0].material);
        const manualHead = head.pivot.position.clone().add(new THREE.Vector3(1, 2, 3));
        head.pivot.position.copy(manualHead);
        assembly.setExploded(true);
        assert.equal(items.filter(item => item.pivot.visible).length, 11);
        assert.ok(assembly.guides.visible);
        assert.ok(head.pivot.position.z > head.assembled.z);
        const tubes = items.filter(item => item.tubeLengthMm);
        assert.equal(tubes.length, 2);
        for (const item of tubes) {
            assert.ok(item.explodedOnly, 'tubes are preview-only purchased components');
            assert.equal(item.tubeLengthMm, 12, 'each purchased PTFE tube is 12 mm long');
            item.meshes[0].geometry.computeBoundingBox();
            const size = item.meshes[0].geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(engine.MODEL_MM_PER_UNIT);
            assert.ok(Math.abs(size.y - item.tubeLengthMm) < 1e-5);
            assert.ok(Math.abs(size.x - engine.ARM_TUBE_OUTER_DIAMETER_MM) < 1e-5);
        }
        const manualArm = arm.pivot.position.clone().add(new THREE.Vector3(2, 0, 0));
        arm.pivot.position.copy(manualArm);
        assembly.updateGuides();
        const armConnection = assembly.connections.find(link => link.item === tube);
        const guide = assembly.guides.children[assembly.connections.indexOf(armConnection)];
        const guideEnd = new THREE.Vector3().fromBufferAttribute(guide.geometry.getAttribute('position'), 3);
        assert.ok(guideEnd.distanceTo(armConnection.to.anchor.clone().add(manualArm)) < 1e-5, 'guides follow XYZ drags');
        assembly.setExploded(false);
        assert.ok(head.pivot.position.equals(manualHead), 'normal-view manual positions survive toggling');
        assert.equal(tube.pivot.visible, false);
        assembly.setExploded(true);
        assert.ok(arm.pivot.position.equals(manualArm), 'exploded-view manual positions survive toggling');
        assembly.resetPositions();
        assert.ok(arm.pivot.position.equals(arm.exploded));
        assembly.setExploded(false);
        assembly.resetPositions();
        assert.ok(head.pivot.position.equals(head.assembled));
        for (const [index, part] of model.results.entries()) {
            assert.deepEqual(Buffer.from(await engine.exportPartStl(part).arrayBuffer()), before[index]);
        }
    } finally {
        assembly.dispose();
        assert.equal(externalDisposed, true);
        assert.equal(printableDisposed, false, 'disposing the preview cannot dispose export geometry');
        engine.disposeParts(model.results);
    }
});

test('legacy skins are expanded and mirrored before body-type selection', () => {
    const skin = engine.processSkin(skinCanvas(true), 0.5);
    assert.equal(skin.width, 64);
    assert.equal(skin.height, 64);
    assert.equal(skin.isSlim, false);
    assert.equal(skin.data[(52 * 64 + 40) * 4 + 3], 255);
    assert.equal(engine.processSkin(skinCanvas(false, true), 0.5).isSlim, true);
    assert.throws(() => engine.processSkin(engine.createCanvas(128, 128), 0.5), /128/);
});

test('real Cute solids export all parts with millimetre scale and valid STL triangles', async () => {
    const skin = engine.processSkin(skinCanvas(), 0.5);
    engine.resolveVoxelConsistency(skin);
    const pixels = Float32Array.from(skin.data, channel => channel / 255);
    const snapshot = pixels.slice();
    const model = await engine.buildFigure(pixels, 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: true, isAlex: skin.isSlim, fillTransparentBase: false,
        assemblySettings: engine.normalizeAssemblySettings({}, true),
    });
    try {
        assert.deepEqual(Array.from(pixels), Array.from(snapshot), 'building must not change the shared sticker pixels');
        assert.deepEqual(Array.from(model.results, part => part.id), Array.from(engine.PRINT_PARTS));
        for (const part of model.results) {
            const geometry = part.exportGeometry;
            assert.ok(geometry.getAttribute('position').count > 0, part.id);
            const data = new DataView(await engine.exportPartStl(part).arrayBuffer());
            const triangles = data.getUint32(80, true);
            assert.equal(data.byteLength, 84 + triangles * 50);
            for (let i = 0; i < triangles; i++) for (let j = 0; j < 12; j++) {
                assert.ok(Number.isFinite(data.getFloat32(84 + i * 50 + j * 4, true)), part.id);
            }
            if (part.id.endsWith('Connector')) {
                assert.ok(Array.from(geometry.getAttribute('color').array).every(value => Math.abs(value - 1) < 1e-6), 'uncovered connectors must be white');
            }
            if (part.id === 'head') {
                geometry.computeBoundingBox();
                const size = geometry.boundingBox.getSize(new THREE.Vector3());
                assert.ok(Math.abs(size.x * engine.MODEL_MM_PER_UNIT - 8 * 27.1 / 9) < 1e-5, 'eight-pixel base head preserves physical sticker scale');
            }
        }
    } finally { engine.disposeParts(model.results); }
});

// Reference measurements from MineFigure 70becf9, in the slicer's millimetre frame.
const connectorSpecs = {
    shortConnector: { height: 15.871558, volume: 434.895727, arcX: 6.669080, arcZ: 2.102753, radius: 4.90 },
    longConnector: { height: 18.884276, volume: 488.254554, arcX: 11.517450, arcZ: 3.631438, radius: 9.75 },
};

function checkSeatedJoints(assembly) {
    assembly.setAnimationProgress(1);
    for (const { item, from, to, fromBallLocal, toBallLocal } of assembly.connections) {
        const y = item.key === 'longConnector' ? -2.5 : -1.95;
        const tip = new THREE.Vector3(0.625, y, 0);
        const flat = new THREE.Vector3(-0.625, y, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(145));
        const [a, b] = from.item.key.endsWith('ArmUpper') ? [flat, tip] : [tip, flat];
        const mesh = item.meshes[0];
        assert.ok(mesh.localToWorld(a).distanceTo(from.item.pivot.localToWorld(fromBallLocal.clone())) < 1e-5, item.key);
        assert.ok(mesh.localToWorld(b).distanceTo(to.item.pivot.localToWorld(toBallLocal.clone())) < 1e-5, item.key);
    }
}

async function checkConnectorStl(part) {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
    const spec = connectorSpecs[part.id];
    const stl = new STLLoader().parse(await engine.exportPartStl(part).arrayBuffer());
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    try {
        assert.equal(part.meshes[0].geometry, part.exportGeometry);
        assert.ok(part.exportGeometry.getAttribute('stickerCoverage').array.every(v => v === 0));
        const points = stl.getAttribute('position');
        const wasm = await engine.getManifold();
        const input = new wasm.Mesh({
            numProp: 3, vertProperties: points.array, triVerts: Uint32Array.from({ length: points.count }, (_, i) => i),
        });
        input.merge();
        const solid = wasm.Manifold.ofMesh(input);
        try {
            assert.equal(solid.status(), 'NoError', part.id);
            const shells = solid.decompose();
            shells.forEach(shell => shell.delete());
            assert.equal(shells.length, 1, 'one closed solid');
            assert.ok(Math.abs(solid.volume() - spec.volume) < 0.001, `${part.id} fillets and slots match the prototype`);
        } finally { solid.delete(); }

        // Remove just the display offset after checking the actual exported topology.
        const [x, y, z] = part.position.map(v => v * engine.MODEL_MM_PER_UNIT);
        stl.translate(-x, -z, y);
        stl.computeBoundingBox();
        const { min, max } = stl.boundingBox;
        assert.ok(Math.abs(max.z - min.z - (spec.height - 0.60)) < 0.001, '0.60 mm removed on the bed side');
        const pads = [0, 0];
        const tri = new THREE.Triangle();
        for (let i = 0; i < points.count; i += 3) {
            tri.setFromAttributeAndIndices(points, i, i + 1, i + 2);
            const { a, b, c } = tri;
            if (Math.max(a.z, b.z, c.z) > min.z + 1e-5) continue;
            assert.ok(Math.max(a.y, b.y, c.y) < -0.74 || Math.min(a.y, b.y, c.y) > 0.74, 'slot stays open at the bed');
            pads[a.y < 0 ? 0 : 1] += tri.getArea();
        }
        assert.ok(pads.every(area => Math.abs(area - 2.38658) < 0.005), 'two separated bed contact pads');

        const mesh = new THREE.Mesh(stl, material);
        const ray = new THREE.Raycaster();
        for (const offset of [-19.25, -9.625, 0, 9.625, 19.25]) {
            const theta = THREE.MathUtils.degToRad(17.5 + offset);
            const radial = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
            const center = new THREE.Vector3(spec.arcX, 0, spec.arcZ).addScaledVector(radial, -spec.radius);
            for (let i = 0; i < 16; i++) {
                const phi = 2 * Math.PI * (i + 0.125) / 16;
                const direction = radial.clone().multiplyScalar(Math.cos(phi)).setY(Math.sin(phi));
                ray.set(center, direction);
                const hit = ray.intersectObject(mesh)[0];
                assert.ok(hit && Math.abs(hit.distance - 2.30) < 0.004, `${part.id} solid Ø4.60 mm at ${offset}°`);
            }
        }
    } finally { material.dispose(); stl.dispose(); }
}

for (const { id } of engine.FIGURE_MODELS) test(`${id} exports both round joints at fixed physical size with the spring slot facing the bed`, async () => {
    const { cuteMode, modelScale } = engine.getPrintModelProfile(id);
    const { results } = await engine.buildFigure(new Float32Array(64 * 64 * 4).fill(1), 64, {
        parts: { head: true, shortConnector: true, longConnector: true }, decor: false, cuteMode, modelScale,
    });
    try {
        for (const key of Object.keys(connectorSpecs)) await checkConnectorStl(results.find(part => part.id === key));
    } finally { engine.disposeParts(results); }
});

test('cutting SVG preserves A4 size and vector paths without an extra page-border cut', () => {
    const canvas = engine.createCanvas(4200, 5940);
    const svg = engine.generatePageCutterSVG({ cutterCanvas: canvas, cutterTraceOptions: { vectorPaths: [{ points: [[100, 100], [300, 100], [300, 300], [100, 300]], closed: true }] } }, { includeBackground: false });
    assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 4200 5940"/);
    assert.match(svg, /<path d="[^"]+" fill="none" stroke=/);
    assert.doesNotMatch(svg, /<rect|<image/);
});

test('sticker annotations stay in reserved whitespace and cannot enter the cutting SVG', () => {
    const area = { x: 1500, y: 4500, width: 2540, height: 1100 };
    const drawn = [];
    const ctx = {
        save() {}, restore() {}, beginPath() {}, rect(...bounds) { assert.deepEqual(bounds, Object.values(area)); }, clip() {},
        measureText: text => ({ width: Array.from(text).length * 30 }),
        fillText(text, x, y) { drawn.push({ text, x, y, font: this.font }); },
    };
    const cutterCanvas = engine.createCanvas(4200, 5940);
    const page = { cutterCanvas, cutterTraceOptions: { vectorPaths: [{ points: [[400, 400], [500, 400], [500, 600]], closed: true }] } };
    const before = engine.generatePageCutterSVG(page, { includeBackground: false });
    engine.drawStickerInfo({ width: 4200, height: 5940, getContext: () => ctx }, area, {
        name: '很长的皮肤名称'.repeat(200), publisher: 'A\nB', publisherId: 'maker456', sourceId: 'skin123', sourceUrl: 'https://entropydrop.com/skin/?id=skin123', publicLicense: 'CC BY-NC 4.0',
        labels: { publisher: 'Publisher', userId: 'User ID', source: 'Skin' },
    });
    assert.equal(drawn[0].text, 'EntropyDrop · CUTE-10cm');
    assert.ok(drawn[1].text.endsWith('…'));
    assert.ok(drawn.some(line => line.text === 'Publisher: A B'));
    assert.ok(drawn.some(line => line.text === 'User ID: maker456'));
    assert.equal(drawn.at(-1).text, 'https://entropydrop.com/skin/?id=skin123', 'source URL is the final printed annotation');
    assert.ok(drawn.every(line => !line.text.includes('CC BY')));
    assert.ok(drawn.every(line => line.font.includes('"Fusion-Pixel-Zh-Hans"')));
    assert.ok(drawn.some(line => line.text.includes('https://entropydrop.com/skin/?id=skin123')));
    for (const line of drawn.slice(2)) {
        assert.ok(line.x >= area.x && line.y >= area.y);
        assert.ok(line.x + ctx.measureText(line.text).width <= area.x + area.width);
        assert.ok(line.y + 38 <= area.y + area.height);
    }
    assert.equal(engine.generatePageCutterSVG(page, { includeBackground: false }), before);
});

test('private sticker links keep their marker in previews and exports without changing the URL', () => {
    for (const width of [840, 4200]) for (const visibility of [false, true, undefined, null]) {
        const drawn = [];
        const area = { x: 0, y: 400, width: 2540 * width / 4200, height: 200 };
        const ctx = {
            save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
            measureText: text => ({ width: text.length * 6 }),
            fillText: text => drawn.push(text),
        };
        const info = { name: 'Skin', publisher: 'Maker', publisherId: 'maker', sourceId: 'skin',
            sourceUrl: 'https://entropydrop.com/skin/?id=skin', sourceIsPublic: visibility,
            labels: { publisher: 'Publisher', userId: 'User ID', source: 'Skin' } };
        const originalUrl = info.sourceUrl;
        engine.drawStickerInfo({ width, getContext: () => ctx }, area, info);
        assert.equal(drawn.at(-1), originalUrl + (visibility === false ? ' (private)' : ''));
        assert.equal(info.sourceUrl, originalUrl, 'privacy is a printed annotation, never part of the URL');
        if (visibility === false) {
            engine.drawStickerInfo({ width, getContext: () => ctx }, area, { ...info, sourceUrl: originalUrl.repeat(50) });
            assert.ok(drawn.at(-1).endsWith('… (private)'), 'truncation must preserve the marker');
            assert.ok(ctx.measureText(drawn.at(-1)).width <= area.width);
            engine.drawStickerInfo({ width, getContext: () => ctx }, area, { ...info, sourceUrl: '' });
            assert.equal(drawn.at(-1), 'Skin: #skin', 'an absent URL must not label another line as private');
        }
    }
});

test('tiered loading creates fast preview sticker first and generates full 4200x5940 assets on demand', async () => {
    const controller = new AbortController();
    const info = { name: 'Tiered Hero', publisher: 'Tester', publisherId: '1', sourceId: 'skin1', sourceUrl: 'http://localhost/skin1', labels: { publisher: 'Maker', userId: 'ID', source: 'Skin' } };
    const source = skinCanvas();
    source.getContext('2d').fillRect(32, 0, 32, 16);
    const output = await engine.generateFigure(source, controller.signal, () => {}, info, { headOuterScale: 8.5 / 8 });
    try {
        assert.equal(output.isPreviewSticker, true);
        assert.ok(output.stickerUrl);
        assert.equal(output.cutterUrl, '');
        assert.equal(output.fullStickerUrl, undefined);
        assert.equal(output.fullCutterUrl, undefined);
        assert.equal(output.parts.length, 8);
        assert.equal(output.modelType, 'cute10');
        assert.equal(output.headOuterScale, 8.5 / 8);
        const assembly = engine.createAssemblyPreview(output.parts, output.isSlim, output.modelType, output.headOuterScale);
        try {
            assert.equal(assembly.stickerSheetLayout.faceMap.get('0/2').width, 767);
            const head = output.parts.find(part => part.id === 'head').exportGeometry;
            head.computeBoundingBox();
            assert.ok(Math.abs(head.boundingBox.getSize(new THREE.Vector3()).x - 8.5 * 1.5) < 1e-4);
        } finally { assembly.dispose(); }
        const previewUrl = output.previewStickerUrl;
        assert.equal(previewUrl, output.stickerUrl);

        // On demand full asset generation
        const full = await engine.generateFullFigureAssets(output, controller.signal, () => {});
        assert.ok(full.stickerUrl);
        assert.ok(full.cutterUrl);
        const svg = await (await fetch(full.cutterUrl)).text();
        assert.match(svg, /width="210mm"/);
        assert.match(svg, /height="297mm"/);
        const cuttingWidths = [...svg.matchAll(/M([^Z]+) Z/g)].map(([, path]) => {
            const xs = path.split(' L').map(point => Number(point.split(',')[0]));
            return Math.max(...xs) - Math.min(...xs);
        });
        // The six solid head faces use the selected 8.5-unit width plus 1px of cut compensation on either side.
        assert.equal(cuttingWidths.filter(width => width === 769).length, 6);
        assert.equal(output.isPreviewSticker, false);
        assert.equal(output.fullStickerUrl, full.stickerUrl);
        assert.equal(output.fullCutterUrl, full.cutterUrl);
        assert.equal(output.cutterUrl, full.cutterUrl);
        assert.equal(output.previewStickerUrl, previewUrl, 'full downloads retain the lightweight screen preview');

        // Subsequent call returns cached assets immediately
        const cached = await engine.generateFullFigureAssets(output, controller.signal, () => {});
        assert.equal(cached.stickerUrl, full.stickerUrl);
        assert.equal(cached.cutterUrl, full.cutterUrl);
    } finally {
        engine.disposeFigure(output);
    }
});

test('cancelled generation stops before allocating a model', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(engine.generateFigure(null, controller.signal, () => assert.fail('cancelled progress')), error => error.name === 'AbortError');
});

test('model-only order previews skip sticker rasters and export URLs', async () => {
    const output = await engine.generateFigure(skinCanvas(), new AbortController().signal, () => {}, undefined, { generateStickers: false, modelType: 'cute7' });
    try {
        assert.equal(output.parts.length, 8);
        assert.equal(output.modelType, 'cute7');
        assert.equal(output.stickerUrl, '');
        assert.equal(output.cutterUrl, '');
        assert.equal(output.fullStickerUrl, undefined);
    } finally { engine.disposeFigure(output); }
});

for (const [slim, modelScale] of [[false, 1], [true, 1.5]]) test(`outer-only ${slim ? 'slim' : 'classic'} stickers preserve the complete generator's surface pixels`, () => {
    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    engine.resolveVoxelConsistency(skin);
    const options = { cuteMode: true, modelScale };
    const all = engine.generateParts(skin, 0.5, options);
    const outer = engine.generateParts(skin, 0.5, { ...options, outerOnly: true });
    try {
        assert.equal(Object.keys(outer).length, 72);
        assert.ok(Object.keys(all).length > Object.keys(outer).length);
        for (const [key, canvas] of Object.entries(outer)) {
            assert.match(key, /^\d\/\d\/(0|core)$/);
            assert.equal(canvas.width, all[key].width, key);
            assert.equal(canvas.height, all[key].height, key);
            assert.deepEqual(Buffer.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data),
                Buffer.from(all[key].getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data), key);
        }
    } finally { engine.disposeStickerParts(all); engine.disposeStickerParts(outer); }
});

test('packed RGBA copies preserve transparent colors and exact nearest-neighbor boundary sampling', () => {
    const source = engine.createCanvas(3, 2);
    const pixels = Uint8ClampedArray.from({ length: 24 }, (_, index) => index * 11 % 256);
    source.getContext('2d').putImageData({ data: pixels }, 0, 0);
    for (const [width, height] of [[4, 5], [6, 4], [3, 2]]) {
        const resized = engine.resizeCanvasNearest(source, width, height);
        const actual = resized.getContext('2d').getImageData(0, 0, width, height).data;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const sx = Math.floor(((2 * x + 1) * 3 - 1) / (2 * width));
            const sy = Math.floor(((2 * y + 1) * 2 - 1) / (2 * height));
            assert.deepEqual(Array.from(actual.slice((y * width + x) * 4, (y * width + x + 1) * 4)),
                Array.from(pixels.slice((sy * 3 + sx) * 4, (sy * 3 + sx + 1) * 4)));
        }
    }
});

for (const id of ['cute10', 'std13cm']) for (const slim of [false, true]) test(`lightweight ${id} ${slim ? 'slim' : 'classic'} sticker rasters keep physical socket positions and proportions`, () => {
    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    engine.resolveVoxelConsistency(skin);
    const { cuteMode, modelScale } = engine.getPrintModelProfile(id);
    const settings = engine.normalizeAssemblySettings({}, cuteMode, modelScale);
    const parts = engine.generateParts(skin, 0.5, { cuteMode, modelScale, outerOnly: true, rasterScale: 0.2 });
    try {
        assert.equal(Object.keys(parts).length, 72);
        for (const [key, canvas] of Object.entries(parts)) {
            const [part, face] = key.split('/').map(Number);
            const size = engine.assemblyFaceSize(part, face, slim, cuteMode, modelScale);
            assert.equal(canvas.width, Math.floor(size.width * 0.2), key);
            assert.equal(canvas.height, Math.floor(size.height * 0.2), key);
            assert.equal(engine.getAssemblyCutterSource(canvas), undefined, 'preview must not retain full cutting sources');
            assert.equal(engine.getUntaperedCuteTorsoCanvas(canvas), undefined, 'preview must not retain taper cutting sources');
        }
        for (const hole of engine.ASSEMBLY_HOLES) {
            const [part, face] = hole.face.split('/').map(Number);
            const size = engine.assemblyFaceSize(part, face, slim, cuteMode, modelScale);
            const circle = engine.stickerHoleCircle(hole, size.width, size.height, settings);
            const core = parts[`${hole.face}/core`];
            const decor = parts[`${hole.face}/0`];
            const cx = circle.cx * core.width / size.width;
            const cy = circle.cy * core.height / size.height;
            const radius = circle.radius * 0.2;
            const masks = [core, decor].map(canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
            const alpha = (x, y) => Math.max(...masks.map(mask => mask[(Math.floor(y) * core.width + Math.floor(x)) * 4 + 3]));
            assert.equal(alpha(cx, cy), 0, hole.id);
            assert.equal(alpha(cx + radius * 0.7, cy), 0, `${hole.id} radius`);
            assert.equal(alpha(cx + radius + 2, cy), 255, `${hole.id} outer edge`);
        }
    } finally { engine.disposeStickerParts(parts); }
});

for (const [slim, modelScale] of [[false, 1], [false, 1.5], [true, 1], [true, 1.5]]) test(`lightweight sheet keeps all 36 faces on A4 (${slim ? 'slim' : 'classic'}, scale ${modelScale})`, async () => {
    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    const pages = await engine.composeMergedPages(skin, { cuteMode: true, modelScale, preview: true });
    try {
        const page = pages[0];
        assert.equal(pages.length, 1);
        assert.equal(page.pageCanvas.width, 840);
        assert.equal(page.pageCanvas.height, 1188);
        assert.equal(page.faceCount, 36);
        assert.equal(page.isPreview, true);
        assert.equal(page.cutterCanvas, null);
        assert.deepEqual(Array.from(page.cutterLayers), []);
        assert.deepEqual(Array.from(page.cutterTraceOptions.vectorPaths), []);
        assert.ok(page.infoArea.height > 0);
        assert.ok(page.infoArea.y + page.infoArea.height <= page.pageCanvas.height);
    } finally { for (const page of pages) page.pageCanvas.width = page.pageCanvas.height = 1; }
});

for (const slim of [false, true]) test(`cute10 preview groups all six faces per part with safe margins (${slim ? 'slim' : 'classic'})`, async () => {
    await recordStickerSheet({ preview: true }, slim, (pages, drawing) => {
        assert.equal(pages.length, 1);
        assert.equal(drawing.borders.length, 6, 'one printed region per complete part');
        assert.equal(drawing.images.length, 36, 'all six faces of all six parts are printed');
        const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y
            && inner.x + (inner.width || 0) <= outer.x + outer.width
            && inner.y + (inner.height || 0) <= outer.y + outer.height;
        const names = ['HEAD', 'TORSO', 'RIGHT ARM', 'LEFT ARM', 'RIGHT LEG', 'LEFT LEG'];
        drawing.borders.forEach((region, index) => {
            const labels = drawing.labels.filter(label => contains(region, label)).map(label => label.text);
            assert.deepEqual(labels.filter(text => names.includes(text)), [names[index]]);
            assert.deepEqual(labels.filter(text => !names.includes(text)).sort(), ['Back', 'Bottom', 'Front', 'Left', 'Right', 'Top']);
            assert.equal(drawing.images.filter(image => contains(region, image)).length, 6, `${names[index]} keeps all textures inside its border`);
            assert.ok(region.x >= 40 && region.x + region.width <= 800, '10 mm horizontal inset');
            assert.ok(region.y + region.height < pages[0].infoArea.y, 'source annotations have their own whitespace');
            for (const other of drawing.borders.slice(index + 1)) {
                assert.ok(region.x + region.width <= other.x || other.x + other.width <= region.x
                    || region.y + region.height <= other.y || other.y + other.height <= region.y, 'part borders cannot overlap');
            }
        });
        const [head, torso, ...limbs] = drawing.borders;
        assert.equal(head.y, torso.y, 'head and torso share the first row');
        assert.ok(head.x < torso.x);
        assert.ok(limbs.every(region => region.y > Math.max(head.y + head.height, torso.y + torso.height)));
        assert.ok(limbs.every(region => region.y === limbs[0].y), 'four complete limbs share the second row');
        for (const image of drawing.images) {
            assert.ok(image.y >= Math.ceil(22.1 * 4));
            assert.ok(image.y + image.height <= Math.floor(274.9 * 4));
        }
        const headFaces = drawing.images.filter(image => contains(head, image));
        assert.ok(headFaces.every(image => image.width === 162 && image.height === 162), '9-unit head faces retain their preview scale');
    });
});

test('cute10 export keeps grouped print faces and cutter geometry aligned at full physical scale', async () => {
    await recordStickerSheet({ preview: false }, false, (pages, drawing) => {
        const page = pages[0];
        assert.equal(pages.length, 1);
        assert.equal(drawing.borders.length, 6);
        assert.equal(page.bleedMm, 0.2);
        assert.equal(page.cutSizeCompensationMm, 0.1);
        // Full exports paint core + outer bleed passes for each of 36 faces, plus 2 character guides.
        assert.equal(drawing.images.length, 74);
        const faces = [];
        for (let i = 0; i < 72; i += 2) {
            const coreDraw = drawing.images[i], decorDraw = drawing.images[i + 1];
            assert.deepEqual([coreDraw.x, coreDraw.y, coreDraw.width, coreDraw.height], [decorDraw.x, decorDraw.y, decorDraw.width, decorDraw.height]);
            faces.push({ x: coreDraw.x + 4, y: coreDraw.y + 4, width: coreDraw.width - 8, height: coreDraw.height - 8 });
        }
        const contains = (outer, x, y, pad = 0) => x >= outer.x - pad && y >= outer.y - pad && x <= outer.x + outer.width + pad && y <= outer.y + outer.height + pad;
        drawing.borders.forEach(region => {
            assert.equal(faces.filter(face => contains(region, face.x, face.y) && contains(region, face.x + face.width, face.y + face.height)).length, 6);
        });
        assert.ok(faces.slice(0, 6).every(face => face.width === 813 && face.height === 813), '9-unit heads match the export raster after Cute scaling');
        // 0.1 mm width/height cut size compensation expands each side by 0.05 mm (1 px at 20 px/mm).
        const inFace = (x, y) => faces.some(face => contains(face, x, y, 1.05));
        let vectorPoints = 0;
        assert.ok(Array.isArray(page.vectorCutterPaths) && page.vectorCutterPaths.length > 0);
        for (const path of page.vectorCutterPaths) for (const [x, y] of path.points) {
            assert.ok(x >= 160 && x <= 4040 && y >= 400 && y <= 5540, 'compensated cuts stay within the A4 safety zone');
            assert.ok(inFace(x, y), 'compensated cuts stay aligned with printed faces');
            vectorPoints++;
        }
        assert.ok(vectorPoints > 0);
        assert.equal(page.cutterLayers.length, 0, 'all faces emit direct compensated vector paths');
        const svg = engine.generatePageCutterSVG(page, { includeBackground: false });
        assert.match(svg, /viewBox="0 0 4200 5940"/);
        assert.match(svg, /<path d="M/);
    });
});

test('sticker preparation can be cancelled between parts before allocating an A4 page', async () => {
    const controller = new AbortController();
    const updates = [];
    const skin = engine.processSkin(skinCanvas(), 0.5);
    await assert.rejects(engine.composeMergedPages(skin, { cuteMode: true, modelScale: 1.5, preview: true, signal: controller.signal }, percent => {
        updates.push(percent);
        if (percent > 5) controller.abort();
    }), error => error.name === 'AbortError');
    assert.ok(updates.at(-1) < 20, 'cancelled before page composition');
});

test('historical Cute A4 sheets emit compensated vector paths for all 36 faces', async () => {
    const skin = engine.processSkin(skinCanvas(), 0.5);
    const pages = await engine.composeMergedPages(skin, { cuteMode: true, modelScale: 1, preview: false });
    try {
        const page = pages[0];
        assert.equal(page.pageCanvas.width, 4200);
        assert.equal(page.pageCanvas.height, 5940);
        assert.equal(page.faceCount, 36);
        assert.ok(page.vectorCutterPaths.length > 0, 'legacy group layout emits compensated vector paths');
        assert.equal(page.cutterTraceOptions.vectorPaths.length, page.vectorCutterPaths.length);
        const svg = engine.generatePageCutterSVG(page, { includeBackground: false });
        assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 4200 5940"/);
        assert.match(svg, /<path d="M/);
    } finally {
        for (const page of pages) for (const canvas of [page.pageCanvas, page.cutterCanvas, ...page.cutterLayers]) if (canvas) canvas.width = canvas.height = 1;
    }
});

test('cancelling during a build suppresses stale progress and prevents publishing old exports', async () => {
    const controller = new AbortController();
    const updates = [];
    await assert.rejects(engine.generateFigure(skinCanvas(), controller.signal, progress => {
        assert.equal(controller.signal.aborted, false, 'late progress must be ignored');
        updates.push(progress);
        if (progress >= 16) controller.abort();
    }), error => error.name === 'AbortError');
    assert.ok(updates.length > 1, 'the cancellation happened after generation started');
    assert.ok(updates.at(-1) < 65, 'no sticker or export stage was published');
});

const headFaceOffsets = [[8, 8], [16, 8], [0, 8], [8, 0], [16, 0], [24, 8]];
const headGuideUvs = { front: [40, 8, 8, 8], back: [56, 8, 8, 8], left: [48, 8, 8, 8], right: [32, 8, 8, 8], top: [40, 0, 8, 8], bottom: [48, 0, 8, 8] };
function setSkinPixel(pixels, x, y, color) { pixels.set(color, (y * 64 + x) * 4); }
function assertRgb(actual, expected, label) {
    for (let channel = 0; channel < 3; channel++) assert.ok(Math.abs(actual[channel] - expected[channel]) < 1e-6, `${label}: ${actual} != ${expected}`);
}

test('all six sticker directions leave unsupported voxel faces white, including multicolor corners', () => {
    const groupIds = [0, 2, 3, 4, 5, 1];
    for (const [faceIndex, [u, v]] of headFaceOffsets.entries()) {
        const pixels = new Float32Array(64 * 64 * 4);
        setSkinPixel(pixels, u + 32 + 3, v + 3, [1, 0, 0, 1]);
        const registry = new engine.TokenRegistry();
        const cubes = engine.createDecorCubes([0, 0, 0], [8, 8, 8], headFaceOffsets, [9 / 8, 9 / 8, 9 / 8], [32, 0], pixels, 64, registry);
        try {
            assert.equal(cubes.length, 1);
            cubes[0].groups.forEach((group, index) => assertRgb(registry.tokens[group.materialIndex].color,
                index === groupIds[faceIndex] ? [1, 0, 0] : [1, 1, 1], `face ${faceIndex}, cube side ${index}`));
        } finally { cubes.forEach(cube => cube.dispose()); }
    }
    const pixels = new Float32Array(64 * 64 * 4);
    // Front, left and top texels describe the same outer corner voxel.
    setSkinPixel(pixels, 47, 8, [1, 0, 0, 1]);
    setSkinPixel(pixels, 48, 8, [0, 1, 0, 1]);
    setSkinPixel(pixels, 47, 7, [0, 0, 1, 1]);
    const registry = new engine.TokenRegistry();
    const cubes = engine.createDecorCubes([0, 0, 0], [8, 8, 8], headFaceOffsets, [9 / 8, 9 / 8, 9 / 8], [32, 0], pixels, 64, registry);
    try {
        assert.equal(cubes.length, 1, 'one solid corner, not overlapping cubes');
        const expected = [[1, 0, 0], [1, 1, 1], [0, 1, 0], [1, 1, 1], [0, 0, 1], [1, 1, 1]];
        cubes[0].groups.forEach((group, index) => assertRgb(registry.tokens[group.materialIndex].color, expected[index], `corner side ${index}`));
    } finally { cubes.forEach(cube => cube.dispose()); }
});

test('preview distinguishes white stickers from bare plastic without changing the export', () => {
    const geometry = new THREE.BoxGeometry();
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    geometry.setAttribute('stickerCoverage', new THREE.BufferAttribute(new Float32Array(count).fill(1, 0, 4), 1));
    const preview = engine.createPreviewPart({ id: 'head', meshes: [{ geometry }], position: [0, 0, 0] });
    try {
        const colors = preview.meshes[0].geometry.getAttribute('color');
        assertRgb([colors.getX(0), colors.getY(0), colors.getZ(0)], [1, 1, 1], 'white sticker');
        assertRgb([colors.getX(4), colors.getY(4), colors.getZ(4)], blankRgb, 'bare plastic');
        assert.ok(geometry.getAttribute('color').array.every(channel => channel === 1));
    } finally { preview.dispose(); geometry.dispose(); }
});

test('final CSG preview preserves skin caps and base while shading step walls and socket walls', async () => {
    const skin = engine.processSkin(skinCanvas(), 0.5);
    const pixels = Float32Array.from(skin.data, (channel, index) => index % 4 === 3 ? channel / 255 : (index % 4 === 2 ? 1 : 0));
    setSkinPixel(pixels, 43, 11, [1, 0, 0, 1]);
    const registry = new engine.TokenRegistry();
    const head = engine.buildHead(pixels, 64, registry, { parts: { head: true }, cuteMode: true, assemblySettings: engine.normalizeAssemblySettings({}, true) });
    let geometry;
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    try {
        geometry = await engine.buildPartGeometry(head.block, head.decorGeoms, registry.tokens, head.cutters);
        const mesh = new THREE.Mesh(geometry, material);
        const samples = [
            { label: 'outer sticker cap', origin: [10, -0.5, 14.5], direction: [-1, 0, 0], color: [1, 0, 0] },
            { label: 'exposed voxel side', origin: [4.125, 2, 14.5], direction: [0, -1, 0], color: [1, 1, 1], preview: blankRgb, voxelColor: [1, 0, 0] },
            { label: 'exposed voxel top', origin: [4.125, -0.5, 20], direction: [0, 0, -1], color: [1, 1, 1], preview: blankRgb, voxelColor: [1, 0, 0] },
            { label: 'exposed voxel bottom', origin: [4.125, -0.5, 8], direction: [0, 0, 1], color: [1, 1, 1], preview: blankRgb, voxelColor: [1, 0, 0] },
            { label: 'base sticker', origin: [10, 1.5, 14.5], direction: [-1, 0, 0], color: [0, 0, 1] },
            { label: 'neck socket wall', origin: [0, 0, 11], direction: [1, 0, 0], color: [1, 1, 1], preview: blankRgb },
        ];
        const part = { id: 'head', position: [0, 0, 0], meshes: [{ geometry }], cutters: [], exportGeometry: geometry };
        const preview = engine.createPreviewPart(part);
        const secondPreview = engine.createPreviewPart(part);
        const otherColors = secondPreview.meshes[0].geometry.getAttribute('color').array.slice();
        const stlBefore = Buffer.from(await engine.exportPartStl(part).arrayBuffer());
        try {
            preview.pivot.updateMatrixWorld(true);
            for (const voxelMode of [true, false, true]) {
                preview.setVoxelMode(voxelMode);
                for (const sample of samples) {
                    const ray = new THREE.Raycaster(new THREE.Vector3(...sample.origin), new THREE.Vector3(...sample.direction));
                    const hit = ray.intersectObject(preview.meshes[0])[0];
                    assert.ok(hit, sample.label);
                    const colors = preview.meshes[0].geometry.getAttribute('color');
                    for (const index of [hit.face.a, hit.face.b, hit.face.c]) assertRgb([colors.getX(index), colors.getY(index), colors.getZ(index)], voxelMode ? sample.voxelColor ?? sample.color : sample.preview ?? sample.color, `voxel=${voxelMode}: ${sample.label}`);
                }
            }
            assert.deepEqual(Array.from(secondPreview.meshes[0].geometry.getAttribute('color').array), Array.from(otherColors), 'a separate preview retains its own mode');
            assert.deepEqual(Buffer.from(await engine.exportPartStl(part).arrayBuffer()), stlBefore, 'voxel mode never changes STL output');
        } finally { preview.dispose(); secondPreview.dispose(); }
        for (const sample of samples) {
            const ray = new THREE.Raycaster(new THREE.Vector3(...sample.origin), new THREE.Vector3(...sample.direction));
            const hit = ray.intersectObject(mesh)[0];
            assert.ok(hit, sample.label);
            const colors = geometry.getAttribute('color');
            for (const index of [hit.face.a, hit.face.b, hit.face.c]) assertRgb([colors.getX(index), colors.getY(index), colors.getZ(index)], sample.color, sample.label);
        }
    } finally {
        material.dispose(); geometry?.dispose(); head.block.dispose();
        head.decorGeoms.forEach(geometry => geometry.dispose());
        head.cutters.forEach(cutter => cutter.geometry.dispose());
    }
});

test('sticker assembly guides use white step walls and white unprinted core faces', () => {
    const skin = { getPixel: (x, y) => x === 43 && y === 11 ? [255, 0, 0, 255] : [0, 0, 0, 0] };
    const geometry = engine.createSkinVoxelGeometry(skin, headGuideUvs, [9, 9, 9], { cuteMode: true, partIndex: 0, isDecor: true });
    try {
        const normal = geometry.getAttribute('normal');
        const colors = geometry.getAttribute('color');
        assert.equal(normal.count, 36);
        for (let i = 0; i < normal.count; i++) assertRgb([colors.getX(i), colors.getY(i), colors.getZ(i)], normal.getZ(i) > 0.99 ? [1, 0, 0] : [1, 1, 1], 'guide voxel');
    } finally { geometry.dispose(); }
    const core = engine.createSkinVoxelGeometry({ getPixel: () => [0, 0, 0, 0] }, headGuideUvs, [8, 8, 8], { cuteMode: true, partIndex: 0, isDecor: false });
    try {
        assert.equal(core.getAttribute('position').count, 6 * 8 * 8 * 6, 'transparent core stays closed');
        assert.ok(Array.from(core.getAttribute('color').array).every(value => value === 1));
    } finally { core.dispose(); }
});


test('sticker headings use the stored brand and model instead of current catalog labels', () => {
    const texts = [];
    const ctx = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, measureText: text => ({ width: text.length * 10 }), fillText: text => texts.push(text) };
    engine.drawStickerInfo({ width: 4200, getContext: () => ctx }, { x: 1500, y: 4500, width: 2540, height: 1100 }, {
        brand: 'Original brand', modelName: 'Saved model name', name: 'Saved skin', publisher: 'Maker', publisherId: 'maker', sourceId: 'skin', sourceUrl: 'https://example.test/skin',
        labels: { publisher: 'Published by', userId: 'User ID', source: 'Skin' },
    });
    assert.equal(texts[0], 'Original brand · Saved model name');
});


test('10 cm ruler shares the STL scale and doubles its screen height when zooming twice as close', () => {
    const bounds = new THREE.Box3(new THREE.Vector3(-4, 0, -2), new THREE.Vector3(4, 24, 2));
    const camera = new THREE.PerspectiveCamera(35, 1.5, 0.1, 1000);
    camera.position.set(0, 12, 60); camera.lookAt(0, 12, 0);
    const far = engine.projectHeightRuler(bounds, 0, camera, 900, 600);
    const pixels = far.labels[0].y - far.labels.at(-1).y;
    const expected = (100 / engine.MODEL_MM_PER_UNIT) * 600 / (2 * 60 * Math.tan(35 * Math.PI / 360));
    assert.ok(Math.abs(pixels - expected) < 1e-8);
    assert.equal(far.labels.length, 11);
    camera.position.z = 30;
    const close = engine.projectHeightRuler(bounds, 0, camera, 900, 600);
    assert.ok(Math.abs(close.labels[0].y - close.labels.at(-1).y - pixels * 2) < 1e-8);
    const expanded = bounds.clone(); expanded.max.y = 80;
    const exploded = engine.projectHeightRuler(expanded, 0, camera, 900, 600);
    assert.ok(Math.abs(exploded.labels[0].y - exploded.labels.at(-1).y - pixels * 2) < 1e-8, 'exploding the parts must not stretch the 10 cm reference');
});

test('13 cm ruler retains every half-centimetre tick and fits its labels in a short preview', () => {
    const bounds = new THREE.Box3(new THREE.Vector3(-5, 0, -3), new THREE.Vector3(5, 42, 3));
    const camera = new THREE.PerspectiveCamera(35, 2.5, 0.1, 1000);
    camera.position.set(0, 21, 160);
    camera.lookAt(0, 21, 0);
    const compact = engine.projectHeightRuler(bounds, 0, camera, 600, 240, 13);
    assert.equal(compact.path.match(/h(?:10|5)/g).length, 27);
    assert.equal(compact.labels.length, 14);
    const shown = compact.labels.filter(label => label.visible);
    assert.equal(shown[0], compact.labels[0]);
    assert.equal(shown.at(-1), compact.labels[13]);
    for (let i = 1; i < shown.length; i++) assert.ok(shown[i - 1].y - shown[i].y >= 12);
    camera.position.z = 80;
    const enlarged = engine.projectHeightRuler(bounds, 0, camera, 600, 240, 13);
    assert.ok(enlarged.labels.every(label => label.visible));
});

test('ruler remains on the camera-facing right across orbit angles and hides behind-camera data', () => {
    const bounds = new THREE.Box3(new THREE.Vector3(-4, 0, -2), new THREE.Vector3(4, 24, 2));
    const camera = new THREE.PerspectiveCamera(35, 1.5, 0.1, 1000);
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        camera.position.set(Math.sin(angle) * 60, 12, Math.cos(angle) * 60); camera.lookAt(0, 12, 0);
        const result = engine.projectHeightRuler(bounds, 0, camera, 900, 600);
        assert.ok(result.labels.every(label => label.x > 450 && Number.isFinite(label.y)));
    }
    camera.lookAt(camera.position.clone().multiplyScalar(2));
    assert.equal(engine.projectHeightRuler(bounds, 0, camera, 900, 600), null);
    assert.equal(engine.projectHeightRuler(bounds, 0, camera, 0, 0), null);
});

for (const slim of [false, true]) test(`cute10 uses fixed 7.8 mm shoulder sockets and four short joints for ${slim ? 'slim' : 'classic'} arms`, async () => {
    const settings = engine.validateStickerAssemblySettings(engine.normalizeAssemblySettings({}, true, 1.5), slim, true, 1.5);
    assert.equal(settings.holeDepths.torsoLeftArm, 7);
    assert.equal(settings.holeDepths.leftArm, 11);
    assert.equal(settings.stickerAssemblyClearanceMm, 0.5);
    for (const index of [1, 2, 3]) {
        const sockets = engine.assemblySockets(index, settings, slim, true, 1.5);
        for (const socket of sockets) assert.ok(Math.abs(socket.radius * 2 * engine.MODEL_MM_PER_UNIT - 7.8) < 1e-8);
    }
    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    const model = await engine.buildFigure(Float32Array.from(skin.data, channel => channel / 255), 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: true, modelScale: 1.5, isAlex: slim, fillTransparentBase: false, assemblySettings: settings,
    });
    const assembly = engine.createAssemblyPreview(model.results, slim);
    try {
        assert.equal(assembly.items.length, 11);
        assert.equal(assembly.items.some(item => item.tubeLengthMm || /Tube/.test(item.key)), false);
        assert.equal(assembly.connections.length, 5);
        checkSeatedJoints(assembly);
        const short = assembly.items.find(item => item.key === 'shortConnector');
        for (const key of ['rightHipJoint', 'leftShoulderJoint', 'rightShoulderJoint']) {
            const joint = assembly.items.find(item => item.key === key);
            assert.equal(joint.meshes[0].geometry, short.meshes[0].geometry);
            assert.notEqual(joint.meshes[0].material, short.meshes[0].material);
        }
        assert.deepEqual(Array.from(assembly.connections.slice(3), link => [link.from.item.key, link.item.key, link.to.item.key]), [
            ['torso', 'leftShoulderJoint', 'leftArm'], ['torso', 'rightShoulderJoint', 'rightArm'],
        ]);
        assembly.setExploded(true);
        assert.ok(assembly.items.every(item => item.pivot.visible));
        const head = model.results.find(part => part.id === 'head');
        head.exportGeometry.computeBoundingBox();
        const size = head.exportGeometry.boundingBox.getSize(new THREE.Vector3());
        assert.ok(Math.abs(size.z * engine.MODEL_MM_PER_UNIT - 8 * 1.5 * engine.MODEL_MM_PER_UNIT) < 1e-4, 'head geometry is enlarged before sockets are cut');
    } finally {
        assembly.dispose();
        engine.disposeParts(model.results);
    }
});

test('saved order models preserve cute7, keep cute10 default, and register both Standard sizes as download-only', () => {
    assert.deepEqual(Array.from(engine.FIGURE_MODELS, model => [model.id, model.name, model.orderModelType]), [
        ['cute10', 'CUTE-10cm', 'Cute DIY Kit'],
        ['standard', 'STD-10cm', null],
        ['std13cm', 'STD-13cm', null],
    ]);
    assert.equal(engine.getOrderPrintModel('CUTE-10cm DIY kit'), 'cute10');
    assert.equal(engine.getOrderPrintModel('STD-10cm'), 'standard');
    assert.equal(engine.getOrderPrintModel('STD-13cm'), 'std13cm');
    assert.equal(engine.getOrderPrintModel('std13cm'), 'std13cm');
    assert.deepEqual({ ...engine.getPrintModelProfile('std13cm') }, { cuteMode: false, modelScale: 1.3, name: 'STD-13cm', heightCm: 13 });
    assert.equal(engine.getOrderPrintModel('CUTE-7cm'), 'cute7');
    assert.equal(engine.getOrderPrintModel(), 'cute7');
    assert.equal(engine.getPrintModelProfile().modelScale, 1.5);
    assert.deepEqual({ ...engine.getPrintModelProfile('standard') }, { cuteMode: false, modelScale: 1, name: 'STD-10cm', heightCm: 10 });
});

for (const modelType of ['cute10', 'cute7']) test(`3D print assembly animation (${modelType}) applies stickers to light gray blanks before assembling and keeps feet & stickers above floor`, async () => {
    const modelScale = modelType === 'cute10' ? 1.5 : 1;
    const settings = engine.normalizeAssemblySettings({}, true, modelScale);
    // Construct a colorful dual-layer skin (base + partial outer-layer decor across all 6 parts)
    const pixels = new Float32Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
            const i = (y * 64 + x) * 4;
            pixels[i] = 0.15 + 0.65 * ((x * 7) % 16) / 16;
            pixels[i + 1] = 0.25 + 0.55 * ((y * 5) % 16) / 16;
            pixels[i + 2] = 0.72;
            pixels[i + 3] = 1.0;
        }
    }
    // Leave half of each decor region transparent so both base and raised relief stickers exist
    for (let y = 0; y < 16; y++) for (let x = 32; x < 64; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 32; y < 48; y++) for (let x = 0; x < 56; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 48; y < 64; y++) for (let x = 0; x < 16; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 48; y < 64; y++) for (let x = 48; x < 64; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    const model = await engine.buildFigure(pixels, 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: true, modelScale, isAlex: false, fillTransparentBase: false, assemblySettings: settings,
    });
    const assembly = engine.createAssemblyPreview(model.results, false, modelType);
    try {
        const torso = assembly.items.find(item => item.key === 'torso');
        const head = assembly.items.find(item => item.key === 'head');
        const leftLeg = assembly.items.find(item => item.key === 'leftLeg');
        const rightLeg = assembly.items.find(item => item.key === 'rightLeg');
        const leftArm = assembly.items.find(item => item.key === 'leftArm');
        const neckConn = assembly.items.find(item => item.key === 'longConnector');
        const hipConn = assembly.items.find(item => item.key === 'shortConnector');

        // Measure floor height and front edge from assembled standing figure
        assembly.setAnimationProgress(1);
        const world = new THREE.Group();
        world.rotation.x = -Math.PI / 2;
        assembly.items.forEach(item => world.add(item.pivot));
        world.add(assembly.stickerSheet);
        world.updateMatrixWorld(true);
        const floorY = new THREE.Box3().setFromObject(leftLeg.pivot).min.y;
        const headAssembledBounds = new THREE.Box3().setFromObject(head.pivot);
        const figureFrontX = headAssembledBounds.max.x;

        // Act 0 (p = 0): light gray blank parts + coplanar non-overlapping flat sticker sheet in front; connectors & parts stationary
        const stage0 = assembly.setAnimationProgress(0);
        world.updateMatrixWorld(true);
        assert.equal(stage0.stickerPhase, 0);
        assert.equal(stage0.rulerOpacity, 0);
        assert.equal(assembly.items.filter(item => item.pivot.visible).length, 11);
        assert.equal(assembly.guides.visible, true);
        assert.equal(assembly.stickerSheet.visible, true, 'flat sticker sheet is visible at p=0');
        assert.equal(assembly.stickerPatches.length, 72, 'all 6 parts x 6 faces x 2 layers extracted onto flat sheet');

        for (const { item } of assembly.connections) {
            if (item.tubeLengthMm) continue;
            assert.equal(item.meshes[0].material.color.getHex(), 0xe8e8e8, 'connector uses the same plastic shade');
        }
        for (const key of ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
            const item = assembly.items.find(entry => entry.key === key);
            const colAttr = item.meshes[0].geometry.getAttribute('color');
            assert.ok(colAttr.array.every(value => value === blank), `${key} starts as light gray plastic at p=0`);
        }

        // Verify every sticker sits flat in its exact mergedComposer A4 slot (layer 0 + layer 1 share the face slot,
        // matching the right-side A4 sticker preview, with zero cross-slot overlap and < 0.02 unit slot fit error).
        const expectedLayout = engine.computeMergedSheetLayout({ isSlim: false, cuteMode: true, modelScale });
        assert.equal(assembly.stickerSheetLayout.compact, expectedLayout.compact);
        assert.equal(assembly.stickerSheetLayout.groups.length, 6);
        assert.equal(assembly.stickerSheetLayout.faces.length, 36);
        assert.deepEqual(
            assembly.stickerSheetLayout.groups.map(g => [g.title, g.x, g.y, g.width, g.height]),
            expectedLayout.groups.map(g => [g.title, g.x, g.y, g.width, g.height]),
            '3D A4 sheet groups match right-side mergedComposer layout identically',
        );

        const slotUnionBoxes = new Map();
        const vTemp = new THREE.Vector3();
        for (const patch of assembly.stickerPatches) {
            assert.equal(patch.holder.visible, true, `${patch.partId} face ${patch.faceIndex} layer ${patch.layer} visible on A4 sheet`);
            const expectedZ = assembly.stickerSheetZ + 0.12 + (patch.layer === 1 ? 0.04 : 0);
            assert.ok(Math.abs(patch.holder.position.z - expectedZ) < 1e-5, 'sticker rests coplanar on A4 sheet plane');
            const box = new THREE.Box3().setFromObject(patch.holder);
            assert.ok(box.max.y - box.min.y < 1e-3, 'sticker lies completely flat on horizontal A4 plane');
            assert.ok(box.min.x > figureFrontX, 'A4 sticker sheet sits cleanly in front of light gray blank figure');
            assert.ok(box.min.y >= floorY, 'sticker sits above build plate floor');

            // Verify every vertex of the patch fits inside its exact mergedComposer A4 face slot
            const posAttr = patch.holder.children[0].geometry.getAttribute('position');
            let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
            for (let i = 0; i < posAttr.count; i++) {
                vTemp.fromBufferAttribute(posAttr, i).multiplyScalar(patch.sheetScale).add(patch.holder.position);
                if (vTemp.x < pMinX) pMinX = vTemp.x; if (vTemp.x > pMaxX) pMaxX = vTemp.x;
                if (vTemp.y < pMinY) pMinY = vTemp.y; if (vTemp.y > pMaxY) pMaxY = vTemp.y;
            }
            const slot = patch.slotBoundsWorld;
            const overflow = Math.max(slot.minX - pMinX, pMaxX - slot.maxX, slot.minY - pMinY, pMaxY - slot.maxY);
            assert.ok(overflow < 0.02, `${patch.partId} face ${patch.faceIndex} L${patch.layer} fits exact A4 slot (overflow=${overflow})`);

            const slotKey = `${patch.partId}/${patch.faceIndex}`;
            const prev = slotUnionBoxes.get(slotKey);
            slotUnionBoxes.set(slotKey, prev
                ? { minX: Math.min(prev.minX, pMinX), maxX: Math.max(prev.maxX, pMaxX), minY: Math.min(prev.minY, pMinY), maxY: Math.max(prev.maxY, pMaxY) }
                : { minX: pMinX, maxX: pMaxX, minY: pMinY, maxY: pMaxY });
        }
        assert.equal(slotUnionBoxes.size, 36, 'all 36 distinct A4 face slots are populated');
        const slotBoxList = Array.from(slotUnionBoxes.values());
        for (let i = 0; i < slotBoxList.length; i++) {
            for (let j = i + 1; j < slotBoxList.length; j++) {
                const a = slotBoxList[i], b = slotBoxList[j];
                const overlaps = a.minX < b.maxX - 1e-4 && a.maxX > b.minX + 1e-4
                    && a.minY < b.maxY - 1e-4 && a.maxY > b.minY + 1e-4;
                assert.equal(overlaps, false, `A4 face slots ${i} and ${j} must not overlap`);
            }
        }
        const leftLegBounds = new THREE.Box3().setFromObject(leftLeg.pivot);
        assert.ok(leftLegBounds.min.y >= floorY - 0.05, 'feet stay above floor grid at p=0');
        assert.ok(torso.pivot.position.z > torso.assembled.z + 5, 'torso hovers above legs at p=0');
        assert.ok(head.pivot.position.z > torso.pivot.position.z, 'head hovers above torso at p=0');
        const neckStartDist = neckConn.pivot.position.distanceTo(torso.pivot.position);

        // Act 1 (p = 0.25): stickers actively peel up & fly from the flat sheet onto the light gray blanks while connectors & assembly wait
        const stageSticker = assembly.setAnimationProgress(0.25);
        world.updateMatrixWorld(true);
        assert.ok(stageSticker.stickerPhase > 0.3 && stageSticker.stickerPhase < 0.8);
        assert.equal(stageSticker.hipConnectorInsert, 0, 'connectors wait until stickers finish');
        assert.equal(stageSticker.shoulderConnectorInsert, 0);
        assert.equal(stageSticker.neckConnectorInsert, 0);
        assert.equal(stageSticker.legSeat, 0);
        assert.equal(stageSticker.armSeat, 0);
        assert.equal(stageSticker.headSeat, 0);
        const flyingPatches = assembly.stickerPatches.filter(p => p.holder.visible && p.holder.position.z > assembly.stickerSheetZ + 0.5);
        assert.ok(flyingPatches.length > 0, 'stickers visibly lift up off the flat sheet in mid-flight during Act 1');
        assert.ok(flyingPatches.some(p => p.holder.position.x < p.sheetPos.x - 0.5), 'flying stickers travel from sheet toward light gray blank parts');
        for (const p of assembly.stickerPatches) {
            if (!p.holder.visible) continue;
            const b = new THREE.Box3().setFromObject(p.holder);
            assert.ok(b.min.y >= floorY - 0.01, 'in-flight stickers never dip below build plate floor');
        }

        // Act 2 (p = 0.68): all stickers landed & sheet hidden, connectors fully seated in torso, legs planted on floor before arms/head seat
        const stageMid = assembly.setAnimationProgress(0.68);
        assert.equal(stageMid.stickerPhase, 1);
        assert.equal(stageMid.hipConnectorInsert, 1);
        assert.equal(stageMid.shoulderConnectorInsert, 1);
        assert.equal(stageMid.neckConnectorInsert, 1);
        assert.equal(stageMid.armSeat, 0);
        assert.equal(stageMid.headSeat, 0);
        assert.ok(Math.abs(leftLeg.pivot.position.z - leftLeg.assembled.z) < 1e-5, 'left leg grounded on floor for assembly');
        assert.ok(Math.abs(rightLeg.pivot.position.z - rightLeg.assembled.z) < 1e-5, 'right leg grounded on floor for assembly');
        assert.ok(neckConn.pivot.position.distanceTo(torso.pivot.position) < neckStartDist, 'neck connector seated into torso');
        assert.equal(hipConn.pivot.visible, true);
        assert.ok(leftArm.pivot.position.distanceTo(leftArm.assembled) > 1);
        assert.equal(assembly.stickerSheet.visible, false, 'flat sticker sheet hidden once Act 1 completes');
        assert.ok(assembly.stickerPatches.every(patch => !patch.holder.visible), 'all sticker overlays hidden once Act 1 completes');

        // Act 3 (p = 1): all 6 body parts seated in exact assembled positions with printed colors restored, guides & internal joints hidden
        const stage1 = assembly.setAnimationProgress(1);
        assert.equal(stage1.rulerOpacity, 1);
        assert.equal(assembly.guides.visible, false);
        for (const key of ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
            const item = assembly.items.find(entry => entry.key === key);
            assert.equal(item.pivot.visible, true, `${key} visible at p=1`);
            assert.ok(item.pivot.position.distanceTo(item.assembled) < 1e-5, `${key} reaches exact assembled position`);
            const colAttr = item.meshes[0].geometry.getAttribute('color');
            let coloredVerts = 0;
            for (let i = 0; i < colAttr.count; i++) {
                if (colAttr.getX(i) !== blank || colAttr.getY(i) !== blank || colAttr.getZ(i) !== blank) coloredVerts++;
            }
            assert.ok(coloredVerts > 0, `${key} displays full printed sticker colors at p=1`);
        }
        for (const conn of assembly.connections) {
            assert.equal(conn.item.pivot.visible, false, `internal connector ${conn.item.key} hidden once fully seated`);
        }
    } finally {
        assembly.dispose();
        engine.disposeParts(model.results);
    }
});

for (const id of ['cute7', 'cute10', 'standard', 'std13cm']) for (const slim of [false, true]) test(`${id} A4 preview layout matches the 3D sticker slots on one sheet (${slim ? 'slim' : 'classic'})`, async () => {
    const { cuteMode, modelScale } = engine.getPrintModelProfile(id);
    const layout = engine.computeMergedSheetLayout({ isSlim: slim, cuteMode, modelScale });
    assert.equal(layout.compact, modelScale > 1);
    assert.equal(layout.faces.length, 36);
    assert.deepEqual(Array.from(layout.groups, g => g.title), ['HEAD', 'TORSO', 'RIGHT ARM', 'LEFT ARM', 'RIGHT LEG', 'LEFT LEG']);
    const expectedPieces = layout.faces.flatMap(f => f.pieces);
    assert.equal(expectedPieces.length, cuteMode ? 36 : 52);
    if (id === 'std13cm') {
        const [head, torso, rightArm, leftArm, rightLeg, leftLeg] = layout.groups;
        assert.equal(head.y, torso.y);
        assert.equal(rightArm.y, leftArm.y);
        assert.equal(rightLeg.y, leftLeg.y);
        assert.ok(head.y + head.height < rightArm.y && rightArm.y + rightArm.height < rightLeg.y);
        for (const limb of [2, 3, 4, 5]) {
            const top = layout.faceMap.get(limb + '/0'), bottom = layout.faceMap.get(limb + '/1');
            assert.equal(top.x, bottom.x);
            assert.ok(top.y + top.height < bottom.y);
        }
    }
    await recordStickerSheet({ cuteMode, modelScale, preview: true }, slim, (pages, sheet) => {
        assert.equal(pages.length, 1);
        assert.equal(sheet.borders.length, 6);
        assert.equal(sheet.images.length, expectedPieces.length);
        for (const [i, g] of layout.groups.entries()) {
            assert.deepEqual(sheet.borders[i], { x: Math.round(g.x * 0.2), y: Math.round(g.y * 0.2),
                width: Math.round(g.width * 0.2), height: Math.round(g.height * 0.2) });
        }
        for (const [i, p] of expectedPieces.entries()) {
            assert.deepEqual(sheet.images[i], { x: Math.round(p.x * 0.2), y: Math.round(p.y * 0.2),
                width: Math.floor(p.width * 0.2), height: Math.floor(p.height * 0.2) });
        }
    });
});

for (const slim of [false, true]) test(`STD-10cm defaults build 12 split-limb parts with solid connectors, centered seams, and 0.5mm clearance (${slim ? 'slim' : 'classic'})`, async () => {
    const settings = engine.validateStickerAssemblySettings(engine.normalizeAssemblySettings({}, false, 1), slim, false, 1);
    assert.equal(settings.splitArms, true);
    assert.equal(settings.splitLegs, true);
    assert.equal(settings.stickerAssemblyClearanceMm, 0.5);
    assert.equal(settings.torsoSideHoleTopDistanceMm, 7);
    assert.equal(settings.armHoleTopDistanceMm, 5.5);
    assert.equal(settings.torsoBottomHoleEdgeDistanceMm, 6.4);
    assert.equal(settings.wideArmHoleDepthMm, 11);
    assert.equal(settings.holeDepths.leftArm, 9);
    assert.equal(settings.holeDepths.leftArmJoint, 8.3);
    for (const partIndex of [0, 1, 2, 3, 4, 5]) {
        for (const socket of engine.assemblySockets(partIndex, settings, slim, false, 1)) {
            assert.ok(Math.abs(socket.radius * 2 * engine.MODEL_MM_PER_UNIT - 7.8) < 1e-8, `${socket.id} diameter is 7.8 mm`);
        }
    }
    const leftShoulderSocket = engine.assemblySockets(2, settings, slim, false, 1).find(s => s.id === 'leftArm');
    const expectedShoulderDepth = (slim ? 9 : 11) / engine.MODEL_MM_PER_UNIT;
    assert.ok(Math.abs(leftShoulderSocket.length - (expectedShoulderDepth + 0.3)) < 1e-6, 'classic arms use 11 mm shoulder depth, slim arms use 9 mm');

    const skin = engine.processSkin(skinCanvas(false, slim), 0.5);
    const model = await engine.buildFigure(Float32Array.from(skin.data, channel => channel / 255), 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: false, modelScale: 1, isAlex: slim, fillTransparentBase: false, assemblySettings: settings,
    });
    try {
        assert.deepEqual(Array.from(model.results, part => part.id), [
            'head', 'torso',
            'leftArmUpper', 'leftArmLower', 'rightArmUpper', 'rightArmLower',
            'leftLegUpper', 'leftLegLower', 'rightLegUpper', 'rightLegLower',
            'shortConnector', 'longConnector',
        ]);
        // Centered limb split on the middle voxel row seam (lz = 4, splitGap = 0.01 -> upper minZ = 4.005, lower maxZ = 3.995).
        const armUpper = model.results.find(p => p.id === 'leftArmUpper');
        const armLower = model.results.find(p => p.id === 'leftArmLower');
        armUpper.exportGeometry.computeBoundingBox();
        armLower.exportGeometry.computeBoundingBox();
        assert.ok(Math.abs(armUpper.exportGeometry.boundingBox.min.z - 4.005) < 1e-3, 'upper arm split stays centered at lz + splitGap/2');
        assert.ok(Math.abs(armLower.exportGeometry.boundingBox.max.z - 3.995) < 1e-3, 'lower arm split stays centered at lz - splitGap/2');

        // Verify connectors are solid (no 0.3-unit pin hole through the bar center).
        const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        try {
            for (const [id, short] of [['shortConnector', true], ['longConnector', false]]) {
                const conn = model.results.find(p => p.id === id);
                const mesh = new THREE.Mesh(conn.exportGeometry, material);
                const hit = new THREE.Raycaster(new THREE.Vector3(0.625, short ? -0.95 : -1.5, 0), new THREE.Vector3(0, 0, 1)).intersectObject(mesh)[0];
                assert.ok(hit && hit.distance > 0.6, `${id} bar is solid without internal pin bore`);
                const data = new DataView(await engine.exportPartStl(conn).arrayBuffer());
                assert.ok(data.getUint32(80, true) > 100);
            }
        } finally { material.dispose(); }
    } finally {
        engine.disposeParts(model.results);
    }
});

// Probe the exported STL in millimetres, from the actual opening to the floor
// and from the axis to the wall just inside the opening.
function checkPrintedBore(mesh, label, surface, inward, depth) {
    const axial = new THREE.Raycaster(surface.clone().addScaledVector(inward, -1), inward);
    const radial = new THREE.Raycaster(surface.clone().add(inward), new THREE.Vector3(1, 0, 0));
    const measuredDepth = axial.intersectObject(mesh)[0]?.distance - 1;
    const diameter = radial.intersectObject(mesh)[0]?.distance * 2;
    assert.ok(Math.abs(measuredDepth - depth) < 1e-4, `${label} depth: ${measuredDepth} ≠ ${depth} mm`);
    assert.ok(Math.abs(diameter - 7.8) < 1e-4, `${label} diameter: ${diameter} ≠ 7.8 mm`);
}

for (const modelType of ['cute7', ...engine.FIGURE_MODELS.map(model => model.id)]) test(`${modelType} neck STL depths follow the outer-layer planes with and without decor`, async () => {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
    const { cuteMode, modelScale } = engine.getPrintModelProfile(modelType);
    const { holeDepths } = engine.normalizeAssemblySettings({}, cuteMode, modelScale);
    assert.equal(holeDepths.headBottom, 10.2);
    assert.equal(holeDepths.torsoTop, 9.3);
    const pixels = new Float32Array(64 * 64 * 4).fill(1);
    for (const decor of [false, true]) {
        const { results } = await engine.buildFigure(pixels, 64, {
            parts: { head: true, torso: true }, decor, cuteMode, modelScale,
        });
        const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        try {
            const unit = engine.MODEL_MM_PER_UNIT * modelScale;
            for (const [id, edge, sign, nominal, layer] of [
                ['head', 'min', 1, 10.2, 0.5],
                ['torso', 'max', -1, 9.3, 0.25 * (cuteMode ? 0.85 : 1)],
            ]) {
                const part = results.find(entry => entry.id === id);
                const geometry = new STLLoader().parse(await engine.exportPartStl(part).arrayBuffer());
                try {
                    geometry.rotateX(Math.PI / 2);
                    geometry.computeBoundingBox();
                    const mouth = new THREE.Vector3(0, 0, geometry.boundingBox[edge].z);
                    checkPrintedBore(new THREE.Mesh(geometry, material), `${id} decor=${decor}`, mouth,
                        new THREE.Vector3(0, 0, sign), nominal - (decor ? 0 : layer * unit));
                } finally { geometry.dispose(); }
            }
        } finally {
            material.dispose();
            engine.disposeParts(results);
        }
    }
});

for (const slim of [false, true]) test(`STD-13cm STL preserves physical bores and split clearances (${slim ? 'slim' : 'classic'})`, async () => {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
    const source = engine.createCanvas(64, 64);
    const ctx = source.getContext('2d');
    ctx.fillRect(0, 0, 64, 64);
    if (slim) ctx.clearRect(47, 52, 1, 1);
    const output = await engine.generateFigure(source, new AbortController().signal, () => {}, undefined,
        { modelType: 'std13cm', generateStickers: false });
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const meshes = new Map();
    const assembly = engine.createAssemblyPreview(output.parts, slim, 'std13cm');
    const sockets = assembly.connections.flatMap(({ from, to }) => [from, to]);
    const mm = engine.MODEL_MM_PER_UNIT;
    const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-4, `${label}: ${a} ≠ ${b} mm`);
    const bounds = id => meshes.get(id).geometry.boundingBox;
    const center = (id, edge) => bounds(id).getCenter(new THREE.Vector3()).setZ(bounds(id)[edge].z);
    function bore(id, surface, direction, depth) {
        const inward = new THREE.Vector3(...direction);
        const index = sockets.findIndex(({ item, anchor, normal }) => item.key === id && normal.dot(inward) < -0.999
            && anchor.clone().add(item.assembled).multiplyScalar(mm).distanceTo(surface) < 1e-4);
        assert.ok(index >= 0, id + ' animation anchor matches the STL socket');
        sockets.splice(index, 1);
        checkPrintedBore(meshes.get(id), id, surface, inward, depth);
    }
    try {
        assert.equal(output.isSlim, slim);
        assert.equal(output.modelType, 'std13cm');
        assert.equal(output.parts.length, 12);
        for (const part of output.parts) {
            if (part.id.endsWith('Connector')) continue;
            const geometry = new STLLoader().parse(await engine.exportPartStl(part).arrayBuffer());
            geometry.rotateX(Math.PI / 2);
            geometry.computeBoundingBox();
            meshes.set(part.id, new THREE.Mesh(geometry, material));
        }
        near(bounds('head').max.x - bounds('head').min.x, 9 * 1.3 * mm, 'head with decor');
        const torso = bounds('torso');
        near(torso.max.z - torso.min.z, 12.5 * 1.3 * mm, 'torso');
        bore('head', center('head', 'min'), [0, 0, 1], 10.2);
        bore('torso', center('torso', 'max'), [0, 0, -1], 9.3);
        for (const [side, sign, edge, inner] of [['left', 1, 'max', 'min'], ['right', -1, 'min', 'max']]) {
            const arm = side + 'ArmUpper';
            bore('torso', new THREE.Vector3(0, torso[edge].y, torso.max.z - 9.1), [0, -sign, 0], 7.5);
            bore('torso', center('torso', 'min').setY(torso[edge].y - sign * 8.32), [0, 0, 1], 8.1);
            bore(arm, new THREE.Vector3(0, bounds(arm)[inner].y, bounds(arm).max.z - 7.15), [0, sign, 0], slim ? 9 : 11);
            const thigh = side + 'LegUpper';
            bore(thigh, center(thigh, 'max'), [0, 0, -1], 9);
            for (const limb of [side + 'Arm', side + 'Leg']) {
                const upper = bounds(limb + 'Upper'), lower = bounds(limb + 'Lower');
                near(upper.max.y - upper.min.y, (slim && limb.endsWith('Arm') ? 3.5 : 4.5) * 1.3 * mm, limb + ' width');
                near(upper.max.z - lower.min.z, 12.5 * 1.3 * mm, limb + ' length');
                near(upper.min.z - lower.max.z, 0.01 * mm, limb + ' gap');
                bore(limb + 'Upper', center(limb + 'Upper', 'min'), [0, 0, 1], 8.3);
                bore(limb + 'Lower', center(limb + 'Lower', 'max'), [0, 0, -1], 8.3);
            }
        }
        assert.equal(sockets.length, 0, 'all 18 ends of the 9 joints match the printed bores');
    } finally {
        assembly.dispose();
        for (const mesh of meshes.values()) mesh.geometry.dispose();
        material.dispose();
        engine.disposeFigure(output);
    }
});

for (const modelType of ['standard', 'std13cm']) test(`${modelType} 3D assembly animation extracts all 52 split sticker slots, animates 9 connectors, and assembles cleanly`, async () => {
    const { modelScale } = engine.getPrintModelProfile(modelType);
    const settings = engine.normalizeAssemblySettings({}, false, modelScale);
    const pixels = new Float32Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
            const i = (y * 64 + x) * 4;
            pixels[i] = 0.2 + 0.6 * ((x * 5) % 16) / 16;
            pixels[i + 1] = 0.3 + 0.5 * ((y * 7) % 16) / 16;
            pixels[i + 2] = 0.65;
            pixels[i + 3] = 1.0;
        }
    }
    for (let y = 0; y < 16; y++) for (let x = 32; x < 64; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 32; y < 48; y++) for (let x = 0; x < 56; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 48; y < 64; y++) for (let x = 0; x < 16; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;
    for (let y = 48; y < 64; y++) for (let x = 48; x < 64; x++) if ((x + y) % 2 === 0) pixels[(y * 64 + x) * 4 + 3] = 0;

    const model = await engine.buildFigure(pixels, 64, {
        parts: Object.fromEntries(engine.PRINT_PARTS.map(id => [id, true])),
        decor: true, cuteMode: false, modelScale, isAlex: false, fillTransparentBase: false, assemblySettings: settings,
    });
    const assembly = engine.createAssemblyPreview(model.results, false, modelType);
    try {
        assert.equal(assembly.hasSplitLimbs, true);
        assert.equal(assembly.items.length, 19, '10 body parts + 1 long neck joint + 8 short joints');
        assert.equal(assembly.connections.length, 9, 'neck + 2 hips + 2 shoulders + 4 mid-limb joints');
        checkSeatedJoints(assembly);
        assembly.setShowcaseTime(8500); // Mid-stride, with several joints exposed.
        assert.ok(assembly.connections.some(({ item }) => item.pivot.visible));
        for (const { item, group, from, to } of assembly.connections) {
            assert.ok(item.pivot.scale.equals(new THREE.Vector3(1, 1, 1)), `${item.key} keeps its print size while moving`);
            if (group !== 'limb') continue;
            // The centre of curvature should lie on the inside of the moving elbow or knee.
            const { arcX, arcZ } = connectorSpecs.shortConnector;
            const arcCenter = new THREE.Vector3(arcX, -arcZ, 0).divideScalar(engine.MODEL_MM_PER_UNIT);
            const inward = item.meshes[0].localToWorld(arcCenter).sub(item.pivot.position).normalize();
            const bend = from.normal.clone().applyQuaternion(from.item.pivot.quaternion)
                .add(to.normal.clone().applyQuaternion(to.item.pivot.quaternion)).negate().normalize();
            assert.ok(inward.dot(bend) > 0.999, `${item.key} faces into the bend`);
        }

        const world = new THREE.Group();
        world.rotation.x = -Math.PI / 2;
        assembly.items.forEach(item => world.add(item.pivot));
        world.add(assembly.stickerSheet);

        assembly.setAnimationProgress(1);
        world.updateMatrixWorld(true);
        const leftLegLower = assembly.items.find(item => item.key === 'leftLegLower');
        const head = assembly.items.find(item => item.key === 'head');
        const floorY = new THREE.Box3().setFromObject(leftLegLower.pivot).min.y;
        const figureFrontX = new THREE.Box3().setFromObject(head.pivot).max.x;

        const stage0 = assembly.setAnimationProgress(0);
        world.updateMatrixWorld(true);
        assert.equal(stage0.stickerPhase, 0);
        assert.equal(assembly.items.filter(item => item.pivot.visible).length, 19);
        assert.equal(assembly.stickerSheet.visible, true);
        assert.equal(assembly.stickerPatches.length, 104, '52 physical split slots x 2 layers');

        const bodyKeys = ['head', 'torso', 'leftArmUpper', 'leftArmLower', 'rightArmUpper', 'rightArmLower', 'leftLegUpper', 'leftLegLower', 'rightLegUpper', 'rightLegLower'];
        for (const key of bodyKeys) {
            const item = assembly.items.find(entry => entry.key === key);
            const colAttr = item.meshes[0].geometry.getAttribute('color');
            assert.ok(colAttr.array.every(value => value === blank), `${key} starts as light gray plastic at p=0`);
        }

        const slotUnionBoxes = new Map();
        const vTemp = new THREE.Vector3();
        for (const patch of assembly.stickerPatches) {
            const box = new THREE.Box3().setFromObject(patch.holder);
            assert.ok(box.min.x > figureFrontX, 'Standard sticker sheet sits in front of figure');
            assert.ok(box.min.y >= floorY, 'Standard sticker sits above build plate floor');
            const posAttr = patch.holder.children[0].geometry.getAttribute('position');
            let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
            for (let i = 0; i < posAttr.count; i++) {
                vTemp.fromBufferAttribute(posAttr, i).multiplyScalar(patch.sheetScale).add(patch.holder.position);
                if (vTemp.x < pMinX) pMinX = vTemp.x; if (vTemp.x > pMaxX) pMaxX = vTemp.x;
                if (vTemp.y < pMinY) pMinY = vTemp.y; if (vTemp.y > pMaxY) pMaxY = vTemp.y;
            }
            const slot = patch.slotBoundsWorld;
            const overflow = Math.max(slot.minX - pMinX, pMaxX - slot.maxX, slot.minY - pMinY, pMaxY - slot.maxY);
            assert.ok(overflow < 0.02, `${patch.partId} face ${patch.faceIndex} L${patch.layer} fits exact A4 split slot (overflow=${overflow})`);
            const slotKey = `${patch.partId}/${patch.faceIndex}`;
            const prev = slotUnionBoxes.get(slotKey);
            slotUnionBoxes.set(slotKey, prev
                ? { minX: Math.min(prev.minX, pMinX), maxX: Math.max(prev.maxX, pMaxX), minY: Math.min(prev.minY, pMinY), maxY: Math.max(prev.maxY, pMaxY) }
                : { minX: pMinX, maxX: pMaxX, minY: pMinY, maxY: pMaxY });
        }
        assert.equal(slotUnionBoxes.size, 52, 'all 52 distinct split A4 slots are populated');
        const boxes = Array.from(slotUnionBoxes.values());
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i], b = boxes[j];
                const overlaps = a.minX < b.maxX - 1e-4 && a.maxX > b.minX + 1e-4
                    && a.minY < b.maxY - 1e-4 && a.maxY > b.minY + 1e-4;
                assert.equal(overlaps, false, `Standard A4 split slots ${i} and ${j} must not overlap`);
            }
        }
        assert.ok(new THREE.Box3().setFromObject(leftLegLower.pivot).min.y >= floorY - 0.05, 'Standard feet stay above floor grid at p=0');

        assembly.setAnimationProgress(1);
        for (const key of bodyKeys) {
            const item = assembly.items.find(entry => entry.key === key);
            assert.ok(item.pivot.position.distanceTo(item.assembled) < 1e-5, `${key} reaches exact assembled position`);
        }
        for (const conn of assembly.connections) {
            assert.equal(conn.item.pivot.visible, false, `${conn.item.key} hidden once fully seated`);
        }
    } finally {
        assembly.dispose();
        engine.disposeParts(model.results);
    }
});

test('STD-10cm full export emits outer-first 0.2 mm bleed and 0.1 mm compensated SVG cuts for all 52 split pieces', async () => {
    await recordStickerSheet({ cuteMode: false, modelScale: 1, preview: false }, false, (pages, drawing) => {
        const page = pages[0];
        assert.equal(pages.length, 1);
        assert.equal(page.bleedMm, 0.2);
        assert.equal(page.cutSizeCompensationMm, 0.1);
        assert.equal(drawing.borders.length, 6);
        // 52 physical sticker pieces x 2 bleed passes (core + decor) + 2 character guides = 106 draws.
        assert.equal(drawing.images.length, 106);
        assert.equal(page.cutterLayers.length, 0);
        assert.ok(Array.isArray(page.vectorCutterPaths) && page.vectorCutterPaths.length > 0);
        for (const path of page.vectorCutterPaths) for (const [x, y] of path.points) {
            assert.ok(x >= 160 && x <= 4040 && y >= 400 && y <= 5540, 'STD-10cm compensated cuts stay inside A4 safety bounds');
        }
        const svg = engine.generatePageCutterSVG(page, { includeBackground: false });
        assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 4200 5940"/);
        assert.match(svg, /<path d="M/);
    });
});

test('STD-13cm keeps all 52 print pieces and ten 8.8 mm cutter holes aligned on one A4', async () => {
    const source = engine.createCanvas(64, 64);
    source.getContext('2d').fillRect(0, 0, 64, 64);
    const options = engine.getPrintModelProfile('std13cm');
    const layout = engine.computeMergedSheetLayout(options);
    const pieces = layout.faces.flatMap(face => face.pieces);
    await recordStickerSheet(options, false, ([page, ...extra], drawing) => {
        assert.equal(extra.length, 0);
        assert.match(page.title, /std13cm/);
        assert.equal(page.faceCount, 36);
        assert.equal(page.bleedMm, 0.2);
        assert.equal(page.cutSizeCompensationMm, 0.1);
        assert.equal(pieces.length, 52);
        assert.equal(drawing.images.length, 52 * 2 + 2, 'each layer plus two assembly guides');
        for (const [i, piece] of pieces.entries()) {
            for (const image of drawing.images.slice(i * 2, i * 2 + 2)) {
                assert.deepEqual(image, { x: piece.x - 4, y: piece.y - 4, width: piece.width + 8, height: piece.height + 8 });
            }
        }
        assert.equal(layout.faceMap.get('0/2').width, Math.floor(542 * 1.3));
        const paths = page.vectorCutterPaths;
        const holes = paths.filter(path => path.points.length > 10);
        assert.equal(holes.length, 10);
        assert.equal(paths.length - holes.length, 52);
        for (const path of paths) {
            assert.ok(path.closed);
            for (const [x, y] of path.points) assert.ok(x >= 200 && x <= 4000 && y >= 440 && y <= 5500);
        }
        const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} ≠ ${b}`);
        const centers = holes.map(({ points }) => [0, 1].map(axis => {
            const values = points.map(point => point[axis]);
            const min = Math.min(...values), max = Math.max(...values);
            near((max - min) / 20, 8.8);
            return (max + min) / 2;
        }));
        for (const hole of engine.ASSEMBLY_HOLES) {
            const slot = layout.faceMap.get(hole.face);
            const index = centers.findIndex(([x, y]) => x > slot.x && x < slot.x + slot.width
                && y > slot.y && y < slot.y + slot.pieces[0].height);
            assert.ok(index >= 0, `${hole.id} has a matching cut`);
            const [[x, y]] = centers.splice(index, 1);
            if (hole.face === '1/1') {
                // Circle centres use the unrounded print width, before cropping to the final pixel.
                const widthMm = Math.floor(8.5 * 1.3 * 50) * engine.MODEL_MM_PER_UNIT / 50;
                const offsetMm = (x - slot.x) / 20;
                near(Math.min(offsetMm, widthMm - offsetMm), 8.32);
            }
            if (hole.face === '1/4' || hole.face === '1/5') near((y - slot.y) / 20, 9.1);
            if (hole.face === '2/5' || hole.face === '3/4') near((y - slot.y) / 20, 7.15);
        }
        assert.equal(centers.length, 0);
        assert.ok(page.infoArea.y > layout.groupsBottom);
        assert.match(engine.generatePageCutterSVG(page, { includeBackground: false }), /width="210mm" height="297mm" viewBox="0 0 4200 5940"/);
    }, source);
});

test('0.5 mm sticker assembly clearance bevels upper voxel walls while keeping downward walls flat for supports', async () => {
    const reg = new engine.TokenRegistry();
    const baseColor = reg.get([0.2, 0.4, 0.8, 1]);
    const capColor = reg.get([0.9, 0.3, 0.1, 1]);
    const bare = reg.withoutSticker(capColor);
    const core = new THREE.BoxGeometry(4, 4, 4);
    for (const group of core.groups) group.materialIndex = baseColor;
    const tile = new THREE.BoxGeometry(1, 3, 3).translate(2.25, 0, 0);
    for (const group of tile.groups) group.materialIndex = group.materialIndex === 0 ? capColor : bare;
    const clearance = 0.5 / engine.MODEL_MM_PER_UNIT;
    const relieved = await engine.buildPartGeometry(core, [tile], reg.tokens, [], clearance);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    try {
        const mesh = new THREE.Mesh(relieved, material);
        for (const t of [0.1, 0.5, 0.9]) {
            const topHit = new THREE.Raycaster(new THREE.Vector3(2 + 0.75 * t, 0.1, 3), new THREE.Vector3(0, 0, -1)).intersectObject(mesh)[0];
            const bottomHit = new THREE.Raycaster(new THREE.Vector3(2 + 0.75 * t, 0.1, -3), new THREE.Vector3(0, 0, 1)).intersectObject(mesh)[0];
            assert.ok(topHit && Math.abs(topHit.point.z - (1.5 - (1 - t) * clearance)) < 1e-4, `upper wall bevels linearly (t=${t})`);
            assert.ok(bottomHit && Math.abs(bottomHit.point.z - (-1.5)) < 1e-4, `downward wall stays flat for print supports (t=${t})`);
        }
    } finally {
        core.dispose(); tile.dispose(); relieved.dispose(); material.dispose();
    }
});

test('FE-STU-9 & FE-STU-18: buildFigure disposes replaced split-cutter geometry and cleans up all partial geometries on AbortSignal abort', async () => {
    const skin = engine.processSkin(skinCanvas(false, false), 0.5);
    const pixels = Float32Array.from(skin.data, c => c / 255);
    const settings = engine.normalizeAssemblySettings({}, false, 1);

    // 1) Track BufferGeometry disposal during split-limb STD build: every 100x100x100 split cutter box replaced by visual must be disposed
    const origDispose = THREE.BufferGeometry.prototype.dispose;
    const disposed = new Set();
    THREE.BufferGeometry.prototype.dispose = function (...args) {
        disposed.add(this);
        return origDispose.apply(this, args);
    };
    let model;
    try {
        model = await engine.buildFigure(pixels, 64, {
            parts: { leftArm: true },
            decor: false, cuteMode: false, modelScale: 1, isAlex: false, fillTransparentBase: false, assemblySettings: settings,
        });
        const upper = model.results.find(p => p.id === 'leftArmUpper');
        assert.ok(upper);
        const splitCutters = upper.cutters.filter(c => c.label.includes('拆分平面'));
        assert.equal(splitCutters.length, 2);
        // The visual slabs are attached (not disposed yet), while the replaced 100x100x100 cutter boxes were disposed inside buildFigure.
        for (const c of splitCutters) {
            assert.equal(disposed.has(c.geometry), false);
            c.geometry.computeBoundingBox();
            const size = c.geometry.boundingBox.getSize(new THREE.Vector3());
            assert.ok(size.z < 1, 'attached split cutter is the thin visual slab, not the 100-unit cutter box');
        }
        assert.ok(disposed.size >= 2, 'replaced split cutter geometries were disposed during buildFigure');
    } finally {
        THREE.BufferGeometry.prototype.dispose = origDispose;
        if (model) engine.disposeParts(model.results);
    }

    // 2) Aborting mid-build rejects with AbortError and disposes previously built parts
    const controller = new AbortController();
    const createdDuringAbort = new Set();
    const disposedDuringAbort = new Set();
    THREE.BufferGeometry.prototype.dispose = function (...args) {
        disposedDuringAbort.add(this);
        return origDispose.apply(this, args);
    };
    try {
        await assert.rejects(
            engine.buildFigure(pixels, 64, {
                parts: { head: true, torso: true, leftArm: true },
                decor: false, cuteMode: true, modelScale: 1, isAlex: false, fillTransparentBase: false,
                assemblySettings: engine.normalizeAssemblySettings({}, true),
                signal: controller.signal,
            }, (_msg, done) => {
                if (done >= 1) controller.abort();
            }),
            { name: 'AbortError' },
        );
        assert.ok(disposedDuringAbort.size > 0, 'aborting mid-build disposes partial geometries');
        assert.equal(createdDuringAbort.size, 0);
    } finally {
        THREE.BufferGeometry.prototype.dispose = origDispose;
    }
});

test('FE-STU-19: vectorTracer closes A4-scale circular hole contours when an edge intersects at angle < 1e-9', () => {
    // 200x200 solid square mask with circle of A4 radius (88px) centered at (100, 100 - 4e-8).
    // The horizontal edge y=100 cuts the circle at angle = atan2(4e-8, 88) ≈ 4.54e-10 < 1e-9,
    // where radius * angle ≈ 4e-8 > 1e-8 key precision (previously creating duplicate angle=0 vertices and failing closure).
    const canvas = engine.createCanvas(200, 200);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(10, 10, 180, 90); // bottom boundary edge lies cleanly along y = 100, x = 10..190
    const paths = engine.traceCutterPathsWithCircularHoles(canvas, [
        { cx: 100, cy: 100 - 4e-8, radius: 88 },
    ]);
    assert.ok(paths.length >= 1, 'contour traces cleanly without throwing unclosed outline error');
    assert.ok(paths.every(p => p.closed), 'all traced outer contours are closed');
});

test('FE-STU-19: stickerClearance eagerly tracks all decomposed onCore CrossSections and deletes them if an exception throws mid-loop', () => {
    const deleted = [];
    const makeCrossSection = (name, opts = {}) => ({
        name,
        area: () => opts.area ?? 10,
        offset: () => makeCrossSection(`${name}:offset`, { area: 10 }),
        subtract: () => makeCrossSection(`${name}:sub`, { area: 10 }),
        intersect: () => {
            if (opts.throwOnIntersect) throw new Error('Simulated WASM CrossSection failure');
            return makeCrossSection(`${name}:int`, { area: 10 });
        },
        decompose: () => opts.decomposed ?? [makeCrossSection(`${name}:part`)],
        toPolygons: () => [[[0, 0], [1, 0], [1, 1], [0, 1]]],
        delete: () => deleted.push(name),
    });

    const onCorePart1 = makeCrossSection('onCore-1');
    const onCorePart2 = makeCrossSection('onCore-2');
    const onCorePart3 = makeCrossSection('onCore-3');
    const fullPart = makeCrossSection('full-1', { throwOnIntersect: true });
    const footprint = makeCrossSection('footprint', {
        decomposed: [fullPart],
    });
    footprint.intersect = () => makeCrossSection('onCore', {
        decomposed: [onCorePart1, onCorePart2, onCorePart3],
    });
    const fakeCoreSolid = {
        transform: () => ({
            slice: () => makeCrossSection('face'),
            delete: () => deleted.push('localCore'),
        }),
    };
    const fakeDecorSolid = {
        transform: () => ({
            slice: () => footprint,
            delete: () => deleted.push('localDecor'),
        }),
    };
    const reg = new engine.TokenRegistry();
    const c = reg.get([0.5, 0.5, 0.5, 1]);
    const block = new THREE.BoxGeometry(2, 2, 2);
    const decor = new THREE.BoxGeometry(2, 2, 2);
    for (const g of decor.groups) g.materialIndex = c;
    try {
        assert.throws(
            () => engine.buildStickerClearanceTool({}, block, [decor], reg.tokens, fakeCoreSolid, fakeDecorSolid, 0.2),
            /Simulated WASM CrossSection failure/,
        );
        assert.ok(deleted.includes('onCore-1'), 'first decomposed component deleted');
        assert.ok(deleted.includes('onCore-2'), 'unvisited second decomposed component deleted (no WASM leak)');
        assert.ok(deleted.includes('onCore-3'), 'unvisited third decomposed component deleted (no WASM leak)');
    } finally {
        block.dispose();
        decor.dispose();
    }
});

test('FE-STU-19: previewRenderer uses left-then-right faceOrder, recreates lost sharedRenderer, and disposes resources on render error', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync(path.resolve(__dirname, '../src/lib/minefigure/web_sticker/src/sticker/previewRenderer.js'), 'utf8');
    assert.match(src, /const faceOrder = \['left', 'right', 'top', 'bottom', 'front', 'back'\];/, 'non-voxel faceOrder matches voxelPreview (+X=left, -X=right)');

    // Test sharedRenderer recreation on isContextLost() === true and try/finally disposal on render throw
    let contextLostFlag = false;
    let shouldThrowOnRender = false;
    const rendererInstances = [];
    const disposedGeos = [];
    const disposedMats = [];
    const disposedTexs = [];

    const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
    const origMatDispose = THREE.Material.prototype.dispose;
    const origTexDispose = THREE.Texture.prototype.dispose;
    const origWebGLRenderer = THREE.WebGLRenderer;

    class MockRenderer {
        constructor({ canvas }) {
            this.domElement = canvas;
            this.disposed = false;
            this.lost = false;
            rendererInstances.push(this);
        }
        setPixelRatio() {}
        setSize(w, h) { this.domElement.width = w; this.domElement.height = h; }
        getContext() { return { isContextLost: () => this.lost || contextLostFlag }; }
        render() { if (shouldThrowOnRender) throw new Error('Simulated WebGL render failure'); }
        dispose() { this.disposed = true; }
        forceContextLoss() { this.lost = true; }
    }

    const previewMod = { exports: {} };
    const previewBundle = buildSync({
        entryPoints: [path.resolve(__dirname, '../src/lib/minefigure/web_sticker/src/sticker/previewRenderer.js')],
        bundle: true, platform: 'node', format: 'cjs', write: false,
        external: ['three'],
    }).outputFiles[0].text;
    const fakeDocument = {
        createElement: () => engine.createCanvas(64, 64),
    };
    vm.runInNewContext(previewBundle, {
        module: previewMod,
        exports: previewMod.exports,
        console,
        document: fakeDocument,
        require: name => name === 'three' ? { ...THREE, WebGLRenderer: MockRenderer } : require(name),
    });

    THREE.BufferGeometry.prototype.dispose = function (...args) { disposedGeos.push(this); return origGeoDispose.apply(this, args); };
    THREE.Material.prototype.dispose = function (...args) { disposedMats.push(this); return origMatDispose.apply(this, args); };
    THREE.Texture.prototype.dispose = function (...args) { disposedTexs.push(this); return origTexDispose.apply(this, args); };
    try {
        const skin = engine.processSkin(skinCanvas(false, false), 0.5);
        previewMod.exports.renderSkinPreview({ skin, outputSize: [64, 64], coreDisplay: ['head'], decorDisplay: [] });
        assert.equal(rendererInstances.length, 1);

        // Simulate lost WebGL context -> next render disposes old renderer and creates a fresh one
        rendererInstances[0].lost = true;
        previewMod.exports.renderSkinPreview({ skin, outputSize: [64, 64], coreDisplay: ['head'], decorDisplay: [] });
        assert.equal(rendererInstances.length, 2, 'sharedRenderer recreated after context loss');
        assert.equal(rendererInstances[0].disposed, true, 'old lost renderer disposed');

        // Simulate render() throwing -> allocated geometries/materials/textures are still disposed in try/finally
        const geosBefore = disposedGeos.length;
        const matsBefore = disposedMats.length;
        const texsBefore = disposedTexs.length;
        shouldThrowOnRender = true;
        assert.throws(
            () => previewMod.exports.renderSkinPreview({ skin, outputSize: [64, 64], coreDisplay: ['head'], decorDisplay: [] }),
            /Simulated WebGL render failure/,
        );
        assert.ok(disposedGeos.length > geosBefore, 'geometries disposed on render throw');
        assert.ok(disposedMats.length > matsBefore, 'materials disposed on render throw');
        assert.ok(disposedTexs.length > texsBefore, 'textures disposed on render throw');
        previewMod.exports.disposePreviewRenderer();
    } finally {
        THREE.BufferGeometry.prototype.dispose = origGeoDispose;
        THREE.Material.prototype.dispose = origMatDispose;
        THREE.Texture.prototype.dispose = origTexDispose;
        assert.ok(origWebGLRenderer);
    }
});

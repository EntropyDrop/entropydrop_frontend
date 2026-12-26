const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const React = require('react');
const THREE = require('three');

// Inspect the real scene and pointer handlers without a GPU or animation loop.
const code = buildSync({
    entryPoints: [path.resolve(__dirname, '../src/components/MC.tsx')],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'three', '@react-three/fiber', '@react-three/drei', './utils'],
}).outputFiles[0].text;
const moduleRef = { exports: {} };
const frameCallbacks = [];
let danceSource;
vm.runInNewContext(code, {
    module: moduleRef, exports: moduleRef.exports,
    document: { createElement() {
        let source;
        return { getContext: () => ({
            drawImage(image) { source = image; },
            getImageData() { return source.pixels; },
        }) };
    } },
    require: name => {
        if (name === 'react') return { ...React, lazy: load => ({ load }), useMemo: fn => fn(), useRef: value => ({ current: value }), useEffect() {} };
        if (name === '@react-three/fiber') return { Canvas: 'canvas', useFrame: callback => frameCallbacks.push(callback), useThree: select => select({ invalidate() {} }) };
        if (name === '@react-three/drei') return { Stage: 'stage', OrbitControls: 'orbit-controls', useFBX: () => danceSource, useAnimations: () => ({ actions: {} }) };
        if (name === './utils') return { isSlim: image => image.slim, ensureSkinVoxelModeConsistency() {} };
        return require(name);
    },
});
const { MinecraftCharacterInner, MC } = moduleRef.exports;
const walkPoseModule = { exports: {} };
vm.runInNewContext(
    buildSync({
        entryPoints: [path.resolve(__dirname, '../src/utils/mcWalkPose.ts')],
        bundle: true, write: false, platform: 'node', format: 'cjs',
    }).outputFiles[0].text,
    { module: walkPoseModule, exports: walkPoseModule.exports, require },
);
const { computeStandardWalkPose } = walkPoseModule.exports;

function findAll(node, predicate) {
    if (Array.isArray(node)) return node.flatMap(child => findAll(child, predicate));
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [...(predicate(node) ? [node] : []), ...findAll(node.props.children, predicate)];
}
function fixture({ slim = false, ...props } = {}) {
    const texture = new THREE.Texture({ width: 64, height: 64, complete: false, slim });
    const painted = [], hovered = [];
    const tree = MinecraftCharacterInner({ texture, mode: 'plane', unifiedArms: true,
        onPaint: (...pixel) => painted.push(pixel), onHover: (...pixel) => hovered.push(pixel), ...props });
    const shoulders = findAll(tree, node => node.type === 'group' && Math.abs(node.props.position?.[0]) === (slim ? 5.5 : 6));
    return { tree, shoulders, painted, hovered };
}

for (const slim of [false, true]) {
    test(`${slim ? 'Slim' : 'Classic'} editor arms have one continuous base and one continuous overlay`, () => {
        const { shoulders } = fixture({ slim });
        assert.equal(shoulders.length, 2);
        for (const shoulder of shoulders) {
            const meshes = findAll(shoulder, node => node.type === 'mesh');
            assert.equal(meshes.length, 2, 'No overlapping elbow or forearm meshes remain');
            const boxes = meshes.map(mesh => findAll(mesh, node => node.type === 'boxGeometry')[0]);
            assert.deepEqual(Array.from(boxes[0].props.args), [slim ? 3 : 4, 12, 4]);
            assert.deepEqual(Array.from(boxes[1].props.args), [slim ? 3.5 : 4.5, 12.5, 4.5]);
            for (const mesh of meshes) assert.ok(mesh.props.material.every(material => material.map), 'Both end caps retain skin textures');
        }
    });
    for (const showOverlay of [false, true]) {
        test(`${slim ? 'Slim' : 'Classic'} ${showOverlay ? 'overlay' : 'base'} paints and samples across the former elbow`, () => {
            const { shoulders, painted, hovered } = fixture({ slim, showOverlay });
            for (const shoulder of shoulders) {
                const left = shoulder.props.position[0] > 0;
                const mesh = findAll(shoulder, node => node.type === 'mesh')[showOverlay ? 1 : 0];
                const frontX = 44 + (left ? -8 : 0) + (showOverlay && left ? 16 : 0);
                const frontY = 20 + (left ? 32 : 0) + (showOverlay && !left ? 16 : 0);
                const width = slim ? 3 : 4;
                for (let row = 0; row < 12; row++) {
                    const uv = new THREE.Vector2(0.5 / width, 1 - (row + 0.5) / 12);
                    const event = { face: { materialIndex: 4 }, uv, stopPropagation() {}, buttons: 1 };
                    mesh.props.onPointerDown(event);
                    mesh.props.onPointerMove({ ...event, buttons: 0 });
                    assert.deepEqual(painted.at(-1), [frontX, frontY + row]);
                    assert.deepEqual(hovered.at(-1), painted.at(-1));
                    const map = mesh.props.material[4].map;
                    map.updateMatrix();
                    const sampled = map.transformUv(uv.clone()).multiplyScalar(64).floor();
                    assert.deepEqual(sampled.toArray(), painted.at(-1), 'Painting must match the rendered texel');
                }
            }
        });
    }
}

test('ordinary and dance previews retain split arms', () => {
    for (const props of [{ unifiedArms: false }, { unifiedArms: false, action: 'dance' }, { unifiedArms: true, action: 'dance' }]) {
        const { shoulders } = fixture(props);
        for (const shoulder of shoulders) assert.equal(findAll(shoulder, node => node.type === 'mesh').length, 4);
    }
});

test('idle editors draw on demand while animated characters keep rendering', () => {
    for (const mode of ['plane', 'voxel']) {
        assert.equal(MC({ mode, action: 'idle' }).props.frameloop, 'demand');
    }
    assert.equal(MC({ mode: 'cute', action: 'idle' }).props.frameloop, 'always');
    for (const action of ['walk', 'walking', 'dance']) {
        assert.equal(MC({ mode: 'plane', action }).props.frameloop, 'always');
    }
});

test('editor lighting follows camera rotation and stays still when the camera stops', () => {
    const scene = MC({ litMaterials: true });
    const lighting = findAll(scene, node => typeof node.type === 'function' && node.type.name === 'EditorLighting')[0];
    assert.ok(lighting);
    const tree = lighting.type();
    const frame = frameCallbacks.at(-1);
    const rig = findAll(tree, node => node.type === 'group')[0];
    const group = new THREE.Group();
    rig.props.ref.current = group;
    const light = findAll(rig, node => node.type === 'directionalLight')[0];
    const key = new THREE.DirectionalLight(0xffffff, light.props.intensity);
    key.position.set(...light.props.position);
    group.add(key);
    const camera = new THREE.PerspectiveCamera();
    const positions = [[25, 25, 25], [-25, 25, 25], [-25, 25, -25], [25, 25, -25], [10, 45, -10], [0, -35, 25]];
    for (const position of positions) {
        camera.position.set(...position);
        camera.lookAt(0, 0, 0);
        frame({ camera }, 1 / 60);
        const worldPosition = key.getWorldPosition(new THREE.Vector3());
        const viewRelative = worldPosition.clone().applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()).invert());
        assert.ok(viewRelative.distanceTo(key.position) < 1e-8, 'Light keeps its screen-relative angle at every azimuth and elevation');
        assert.ok(viewRelative.z > 0, 'The light remains on the viewing side of the character');
        frame({ camera }, 10);
        assert.ok(key.getWorldPosition(new THREE.Vector3()).distanceTo(worldPosition) < 1e-8, 'Elapsed time no longer rotates the light');
        camera.position.multiplyScalar(2);
        frame({ camera }, 1 / 30);
        assert.ok(key.getWorldPosition(new THREE.Vector3()).distanceTo(worldPosition) < 1e-8, 'Zoom does not move the light or change its intensity');
    }
    assert.ok(findAll(tree, node => node.type === 'ambientLight' || node.type === 'hemisphereLight').length > 0);
    assert.equal(findAll(MC({ litMaterials: false, flatLighting: true }), node => node.type === lighting.type).length, 0, 'The lighting switch removes the camera light');
    assert.equal(findAll(MC({}), node => node.type === lighting.type).length, 0, 'Other previews keep their existing lighting');
});


test('model previews configure their own texture without changing the caller texture', () => {
    const texture = new THREE.Texture({ width: 64, height: 64, complete: false });
    const before = { mag: texture.magFilter, min: texture.minFilter, color: texture.colorSpace };
    const tree = MinecraftCharacterInner({ texture, mode: 'plane' });
    const face = findAll(tree, node => node.type === 'mesh')[0].props.material.find(material => material.map).map;
    assert.notEqual(face, texture);
    assert.equal(face.magFilter, THREE.NearestFilter);
    assert.equal(face.colorSpace, THREE.SRGBColorSpace);
    assert.deepEqual({ mag: texture.magFilter, min: texture.minFilter, color: texture.colorSpace }, before);
});

test('canvas-backed editor textures produce voxel overlays and refresh after pixel edits', () => {
    const pixels = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    const offset = (8 * 64 + 40) * 4; // Front of the head overlay.
    const texture = new THREE.Texture({ width: 64, height: 64, pixels });
    for (const [revision, color] of [[1, [255, 0, 0, 255]], [2, [0, 255, 0, 255]]]) {
        pixels.data.set(color, offset);
        const tree = MinecraftCharacterInner({ texture, mode: 'voxel', updateTrigger: revision, onPaint() {} });
        const overlays = findAll(tree, node => node.type === 'primitive' && node.props.object instanceof THREE.Group);
        const head = overlays.map(node => node.props.object).find(group => group.children.length === 1);
        assert.ok(head, 'Canvas images do not have HTMLImageElement.complete');
        assert.equal(head.children[0].material[4].color.getHex(), revision === 1 ? 0xff0000 : 0x00ff00);
    }
});


for (const mode of ['voxel', 'cute']) for (const slim of [false, true]) {
    test(`${mode} ${slim ? 'slim' : 'classic'} batches preview voxels without changing geometry or face colors`, t => {
        const pixels = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
        for (let i = 0; i < 64 * 64; i++) {
            pixels.data.set([i % 256, (i * 7) % 256, (i * 13) % 256, i % 11 === 0 ? 0 : i % 17 === 0 ? 128 : 255], i * 4);
        }
        const texture = new THREE.Texture({ width: 64, height: 64, pixels, slim });
        const preview = MinecraftCharacterInner({ texture, mode, action: 'dance' });
        const editor = MinecraftCharacterInner({ texture, mode, action: 'dance', onPaint() {} });
        const groups = tree => findAll(tree, node => node.type === 'primitive' && node.props.object instanceof THREE.Group).map(node => node.props.object);
        const previewGroups = groups(preview), editorGroups = groups(editor);
        assert.equal(previewGroups.length, 10);
        let oldDrawCalls = 0;
        for (let part = 0; part < previewGroups.length; part++) {
            const merged = previewGroups[part].children;
            const cells = editorGroups[part].children;
            assert.equal(merged.length, 1, 'One draw call per body part');
            assert.equal(Array.isArray(merged[0].material), false);
            assert.equal(merged[0].geometry.groups.length, 0);
            assert.ok(previewGroups[part].scale.equals(editorGroups[part].scale));
            const positions = merged[0].geometry.getAttribute('position');
            const colors = merged[0].geometry.getAttribute('color');
            assert.equal(positions.count, cells.length * 24);
            oldDrawCalls += cells.length * 6;
            cells.forEach((cell, index) => {
                cell.updateMatrix();
                const original = cell.geometry.getAttribute('position');
                for (let vertex = 0; vertex < original.count; vertex++) {
                    const expected = new THREE.Vector3().fromBufferAttribute(original, vertex).applyMatrix4(cell.matrix);
                    const actual = new THREE.Vector3().fromBufferAttribute(positions, index * 24 + vertex);
                    assert.ok(actual.distanceTo(expected) < 1e-5, 'Cube boundaries and Cute taper stay unchanged');
                    const expectedColor = cell.material[Math.floor(vertex / 4)].color;
                    const actualColor = new THREE.Color().fromBufferAttribute(colors, index * 24 + vertex);
                    assert.ok(Math.abs(actualColor.r - expectedColor.r) < 1e-6);
                    assert.ok(Math.abs(actualColor.g - expectedColor.g) < 1e-6);
                    assert.ok(Math.abs(actualColor.b - expectedColor.b) < 1e-6);
                }
            });
        }
        assert.ok(oldDrawCalls > previewGroups.length * 100);
        t.diagnostic(`Overlay draw calls per pass: ${oldDrawCalls} -> ${previewGroups.length}`);
        assert.equal(findAll(preview, node => node.props.onPointerMove || node.props.onPointerDown || node.props.onPointerLeave).length, 0,
            'Read-only previews must not run pixel raycasts during camera drags');
        assert.ok(findAll(editor, node => node.props.onPointerMove).length > 0);
    });
}

test('an empty overlay creates no preview geometry', () => {
    const pixels = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    const texture = new THREE.Texture({ width: 64, height: 64, pixels });
    const preview = MinecraftCharacterInner({ texture, mode: 'voxel' });
    for (const node of findAll(preview, node => node.type === 'primitive')) {
        assert.equal(node.props.object.children.length, 0);
    }
});


test('dance caches bone lookups and matches world rotations without mutating a shared FBX', async () => {
    danceSource = new THREE.Group();
    const names = ['body', 'head', 'left_up_arm', 'LeftLowArm', 'right up arm'];
    for (const [index, name] of names.entries()) {
        const bone = new THREE.Bone();
        bone.name = name;
        bone.rotation.set(index * 0.1, index * 0.2, index * 0.3);
        bone.position.set(0, index, 0);
        danceSource.add(bone);
    }
    const texture = new THREE.Texture({ width: 64, height: 64, complete: false });
    const idle = MinecraftCharacterInner({ texture, action: 'idle', mode: 'plane' });
    assert.equal(findAll(idle, node => node.type?.load).length, 0);
    const tree = MinecraftCharacterInner({ texture, action: 'dance', mode: 'plane' });
    const inner = findAll(tree, node => node.type?.load)[0];
    const { default: DanceController } = await inner.type.load();
    const refNames = ['body', 'head', 'left_arm', 'left_low_arm', 'right_arm'];
    const parent = new THREE.Group();
    parent.rotation.set(0.3, 0.1, -0.2);
    for (const name of refNames) {
        const part = new THREE.Group();
        parent.add(part);
        inner.props.partsRefs.current[name] = part;
    }
    const animation = DanceController(inner.props);
    const fbx = findAll(animation, node => node.type === 'primitive')[0].props.object;
    assert.notEqual(fbx, danceSource);
    assert.notEqual(fbx.children[0], danceSource.children[0]);
    const frame = frameCallbacks.at(-1);
    fbx.getObjectByName = () => assert.fail('No bone-name searches in the animation loop');
    fbx.traverse = () => assert.fail('No hierarchy searches in the animation loop');
    const flipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI).invert();
    for (let step = 0; step < 3; step++) {
        fbx.children.forEach(bone => { bone.rotation.y += 0.1; });
        fbx.children[0].position.x = step * 8;
        frame();
        refNames.forEach((name, index) => {
            const expected = fbx.children[index].getWorldQuaternion(new THREE.Quaternion());
            if (name !== 'body' && name !== 'head') expected.multiply(flipY);
            const actual = inner.props.partsRefs.current[name].getWorldQuaternion(new THREE.Quaternion());
            assert.ok(actual.angleTo(expected) < 1e-7);
            assert.ok(Math.abs(danceSource.children[index].rotation.y - index * 0.2) < 1e-7);
        });
        assert.equal(inner.props.partsRefs.current.body.position.x, step);
    }
});

test('missing limb faces use hidden MeshBasicMaterial instead of MeshStandardMaterial and MC uses PCFShadowMap', () => {
    const pixels = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(255) };
    const texture = new THREE.Texture({ width: 64, height: 64, pixels, slim: false });
    for (const mode of ['plane', 'cute']) {
        for (const litMaterials of [false, true]) {
            const tree = MinecraftCharacterInner({ texture, mode, litMaterials });
            const materials = findAll(tree, node => node.type === 'mesh')
                .flatMap(mesh => Array.isArray(mesh.props.material) ? mesh.props.material : [mesh.props.material])
                .filter(Boolean);
            const hiddenFaces = materials.filter(material => material.visible === false);
            if (mode === 'plane') {
                assert.ok(hiddenFaces.length > 0, 'plane mode has hidden inner joint faces');
            }
            for (const material of materials) {
                assert.equal(material instanceof THREE.MeshStandardMaterial, false, 'Must not compile MeshStandardMaterial for hidden faces');
            }
            for (const material of hiddenFaces) {
                assert.ok(material instanceof THREE.MeshBasicMaterial);
            }
        }
    }
    const litCanvas = MC({ litMaterials: true });
    assert.equal(litCanvas.props.shadows, 'percentage');
    assert.deepEqual(Array.from(litCanvas.props.dpr), [1, 1.5]);
    assert.equal(typeof litCanvas.props.onCreated, 'function');
    assert.equal(MC({ flatLighting: true }).props.shadows, false);
});

function buildThreeSubtree(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'group') {
        const group = new THREE.Group();
        if (node.props.position) group.position.set(...node.props.position);
        if (node.props.scale) {
            if (Array.isArray(node.props.scale)) group.scale.set(...node.props.scale);
            else group.scale.setScalar(node.props.scale);
        }
        if (node.props.visible !== undefined) group.visible = Boolean(node.props.visible);
        const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
        for (const child of children.flat(Infinity)) {
            const built = buildThreeSubtree(child);
            if (built) group.add(built);
        }
        return group;
    }
    if (node.type === 'mesh') {
        let geometry = node.props.geometry;
        if (!geometry) {
            const box = findAll(node, n => n.type === 'boxGeometry')[0];
            if (box) geometry = new THREE.BoxGeometry(...box.props.args);
        }
        if (!geometry) return null;
        const mesh = new THREE.Mesh(geometry, node.props.material);
        if (node.props.position) mesh.position.set(...node.props.position);
        if (node.props.visible !== undefined) mesh.visible = Boolean(node.props.visible);
        if (node.props.userData) mesh.userData = { ...node.props.userData };
        return mesh;
    }
    return null;
}

test('3D color picker raycasts front-to-back through transparent/overlapping/DoubleSide layers without parallax error', () => {
    const data = new Uint8ClampedArray(64 * 64 * 4);
    const setPx = (x, y, rgba) => {
        const idx = (y * 64 + x) * 4;
        data[idx] = rgba[0]; data[idx + 1] = rgba[1]; data[idx + 2] = rgba[2]; data[idx + 3] = rgba[3];
    };
    // Fill opaque inner head front (8..15, 8..15), body front (20..27, 20..31), leftArm front (36..39, 52..63)
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) setPx(x, y, [220, 180, 150, 255]);
    for (let y = 20; y < 32; y++) for (let x = 20; x < 28; x++) setPx(x, y, [50, 140, 90, 255]);
    for (let y = 52; y < 64; y++) for (let x = 36; x < 40; x++) setPx(x, y, [200, 90, 90, 255]);

    // 1. Opaque outer bang pixel on head overlay front at (45, 10) [col=5, row=2]
    setPx(45, 10, [140, 72, 40, 255]);
    // 2. Ghost semi-transparent pixel (< 128, invisible under WebGL alphaTest: 0.5) on head overlay front at (42, 11)
    setPx(42, 11, [1, 2, 3, 100]);
    // 3. Opaque outer pixel on leftArm overlay front (col=0 -> x=52, y=56), while body overlay is transparent
    setPx(52, 56, [240, 210, 60, 255]);
    // 4. Opaque outer pixel on head overlay BACK (DoubleSide inside wall) at (63, 8) [col=7, row=0 -> x=0, y=7, z=0]
    setPx(63, 8, [90, 40, 180, 255]);

    const texture = new THREE.Texture({ width: 64, height: 64, pixels: { width: 64, height: 64, data }, slim: false });
    const picked = [];
    const hovered = [];
    const mountPicker = (overrides = {}) => {
        const tree = MinecraftCharacterInner({
            texture,
            mode: 'plane',
            unifiedArms: true,
            showOverlay: true,
            onPick: (x, y, isOverlay) => picked.push({ x, y, isOverlay }),
            onPickHover: (x, y, isOverlay) => hovered.push({ x, y, isOverlay }),
            ...overrides,
        });
        const sceneGroup = buildThreeSubtree(tree);
        sceneGroup.updateMatrixWorld(true);
        tree.props.ref.current = sceneGroup;
        const clickHandlerMesh = findAll(tree, n => n.type === 'mesh' && n.props.onClick)[0];
        return { tree, sceneGroup, clickHandlerMesh };
    };

    const camOrigin = new THREE.Vector3(25, 25, 25);
    const firePick = (ctx, target, delta = 0) => {
        const dir = target.clone().sub(camOrigin).normalize();
        const ray = new THREE.Ray(camOrigin.clone(), dir);
        let stopped = false;
        ctx.clickHandlerMesh.props.onClick({ ray, delta, stopPropagation: () => { stopped = true; } });
        return stopped;
    };

    const ctx = mountPicker();

    // Case A: Aim directly at inner face eye (-2.5, 20.5, 4.0) [inner col=1, row=3 -> (9, 11)].
    // Overlay ray hits col=2, row=3 -> (42, 11) which has ghost alpha=100 (< 128).
    // Must skip ghost overlay AND avoid parallax shift, landing on exact inner pixel (9, 11)!
    firePick(ctx, new THREE.Vector3(-2.5, 20.5, 4.0));
    assert.deepEqual(picked.at(-1), { x: 9, y: 11, isOverlay: false });

    // Case B: Aim at inner face chin (-3.2, 16.5, 4.0) [inner col=0, row=7 -> (8, 15)].
    // Transparent overlay hits (col=1, row=6) due to parallax, but picker must hit exact inner (8, 15)!
    firePick(ctx, new THREE.Vector3(-3.2, 16.5, 4.0));
    assert.deepEqual(picked.at(-1), { x: 8, y: 15, isOverlay: false });

    // Case C: Aim directly at opaque outer bang pixel (col=5, row=2 on 9x9x9 head front: x=+1.6875, y=21.6875, z=4.5).
    // Must pick outer layer (45, 10) and NEVER penetrate to inner layer!
    firePick(ctx, new THREE.Vector3(1.6875, 21.6875, 4.5));
    assert.deepEqual(picked.at(-1), { x: 45, y: 10, isOverlay: true });

    // Case D: Aim at overlapping torso/leftArm overlay seam (3.9, 12.0, 2.25) where bodyOverlay is transparent
    // and leftArmOverlay is opaque at (52, 56). Must pick leftArmOverlay instead of penetrating to body base!
    firePick(ctx, new THREE.Vector3(3.9, 12.0, 2.25));
    assert.deepEqual(picked.at(-1), { x: 52, y: 56, isOverlay: true });

    // Case E: Orbit drag (delta > 5) must NOT trigger a pick
    const countBeforeDrag = picked.length;
    firePick(ctx, new THREE.Vector3(1.6875, 21.6875, 4.5), 12);
    assert.equal(picked.length, countBeforeDrag, 'dragging to orbit in picker mode must not trigger pick');

    // Case F: Live hover readout uses the exact same visible-pixel raycaster
    const dirHover = new THREE.Vector3(1.6875, 21.6875, 4.5).sub(camOrigin).normalize();
    ctx.clickHandlerMesh.props.onPointerMove({ ray: new THREE.Ray(camOrigin.clone(), dirHover), buttons: 0, stopPropagation() {} });
    assert.deepEqual(hovered.at(-1), { x: 45, y: 10, isOverlay: true });

    // Case G: With showOverlay=false, aiming at the outer bang spot skips hidden overlay and hits inner head
    const noOverlayCtx = mountPicker({ showOverlay: false });
    firePick(noOverlayCtx, new THREE.Vector3(1.6875, 21.6875, 4.5));
    assert.equal(picked.at(-1).isOverlay, false, 'hidden overlay must not be picked when showOverlay is false');

    // Case H: With visibleParts.head=false, aiming through hidden head hits visible body behind it
    const noHeadCtx = mountPicker({ visibleParts: { head: false } });
    firePick(noHeadCtx, new THREE.Vector3(0, 15.5, 2.0));
    assert.equal(picked.at(-1).isOverlay, false);
    assert.ok(picked.at(-1).x >= 20 && picked.at(-1).x < 28 && picked.at(-1).y >= 20 && picked.at(-1).y < 32, 'ray skips hidden head and hits torso');
});

function mountAnimatedRig(node) {
    const groups = [];
    const build = (n) => {
        if (!n || typeof n !== 'object') return null;
        if (n.type === 'group') {
            const group = new THREE.Group();
            if (n.props.position) group.position.set(...n.props.position);
            if (n.props.scale) {
                if (Array.isArray(n.props.scale)) group.scale.set(...n.props.scale);
                else group.scale.setScalar(n.props.scale);
            }
            if (typeof n.props.ref === 'function') n.props.ref(group);
            else if (n.props.ref && typeof n.props.ref === 'object') n.props.ref.current = group;
            groups.push(group);
            const children = Array.isArray(n.props.children) ? n.props.children : [n.props.children];
            for (const child of children.flat(Infinity)) {
                const built = build(child);
                if (built) group.add(built);
            }
            return group;
        }
        return null;
    };
    const root = build(node);
    return { root, groups };
}

test('standard plane/voxel walk uses cute-inspired sway, grounded bob, outward ZYX arms, and anatomical shoulder pivots', () => {
    // 1. Pure pose math checks across a full walk cycle for Steve and Alex.
    for (const isAlex of [false, true]) {
        const midStance = computeStandardWalkPose(0, isAlex, 10);
        const rightForward = computeStandardWalkPose(Math.PI / 2, isAlex, 10);
        const leftForward = computeStandardWalkPose((3 * Math.PI) / 2, isAlex, 10);

        // Smooth vertical gait vault: higher at mid-stance than stride contact.
        assert.ok(midStance.bodyPosY > 10.2 && midStance.bodyPosY < 10.5);
        assert.ok(Math.abs(rightForward.bodyPosY - 10) < 1e-6);
        assert.ok(Math.abs(leftForward.bodyPosY - 10) < 1e-6);

        // Weight-shift roll and head counter-roll mirror cute mode's opposite signs.
        assert.ok(rightForward.bodyRot[2] > 0);
        assert.ok(rightForward.headRot[2] < 0);
        assert.ok(Math.abs(rightForward.bodyRot[2] + leftForward.bodyRot[2]) < 1e-6);
        assert.ok(Math.abs(rightForward.headRot[2] + leftForward.headRot[2]) < 1e-6);

        // Contralateral limb swing with calmer amplitude than the legacy 0.8 rad march.
        assert.ok(rightForward.leftLegRot[0] > 0.35 && rightForward.leftLegRot[0] < 0.6);
        assert.ok(rightForward.rightLegRot[0] < -0.35 && rightForward.rightLegRot[0] > -0.6);
        assert.ok(rightForward.leftArmRot[0] < -0.3 && rightForward.leftArmRot[0] > -0.55);
        assert.ok(rightForward.rightArmRot[0] > 0.3 && rightForward.rightArmRot[0] < 0.55);
        assert.equal(rightForward.leftArmRot[3], 'ZYX');
        assert.equal(rightForward.rightArmRot[3], 'ZYX');
        assert.ok(rightForward.leftArmRot[2] > 0.04 && rightForward.leftArmRot[2] < 0.1);
        assert.ok(Math.abs(rightForward.leftArmRot[2] + rightForward.rightArmRot[2]) < 1e-6);

        // Alex stance carries subtle leg turnout and stronger roll than Steve (like cute mode).
        if (isAlex) {
            assert.ok(rightForward.leftLegRot[1] > 0);
            assert.ok(Math.abs(rightForward.leftLegRot[1] + rightForward.rightLegRot[1]) < 1e-6);
        } else {
            assert.equal(rightForward.leftLegRot[1], 0);
            assert.equal(rightForward.rightLegRot[1], 0);
        }

        // Grounded foot stability: lowest foot point stays above the -8.0 shadow plane with tight vertical spread.
        let minFootY = Infinity;
        let maxFootY = -Infinity;
        for (let step = 0; step < 64; step++) {
            const phase = (step / 64) * Math.PI * 2;
            const pose = computeStandardWalkPose(phase, isAlex, 10);
            const legAngle = Math.abs(Math.sin(phase) * 0.5);
            const reach = 12 * Math.cos(legAngle) + 2 * Math.sin(legAngle);
            const footY = pose.bodyPosY - 6 - reach;
            minFootY = Math.min(minFootY, footY);
            maxFootY = Math.max(maxFootY, footY);
        }
        assert.ok(minFootY > -8.0, `feet must not sink below the shadow plane (got ${minFootY})`);
        assert.ok(maxFootY - minFootY < 0.45, `feet should stay grounded with minimal bounce drift (got ${maxFootY - minFootY})`);
    }
    assert.ok(
        computeStandardWalkPose(Math.PI / 2, true).bodyRot[2] > computeStandardWalkPose(Math.PI / 2, false).bodyRot[2],
        'Slim (Alex) walk retains slightly livelier torso roll than Classic (Steve), matching cute mode',
    );

    // 2. Rig & useFrame integration for plane, voxel, and cute modes.
    for (const mode of ['plane', 'voxel']) {
        const texture = new THREE.Texture({ width: 64, height: 64, complete: false, slim: false });
        const tree = MinecraftCharacterInner({ texture, mode, action: 'walk' });
        const walkFrame = frameCallbacks.at(-1);
        const { root } = mountAnimatedRig(tree);
        const body = root.children[0];
        const [, head, leftArm, rightArm, leftLeg, rightLeg] = body.children;

        // Standard shoulder pivot sits 2 px below top of torso (y = 4) while rest arm bounds remain [0, 6] & [-6, 0].
        assert.equal(leftArm.position.y, 4);
        assert.equal(rightArm.position.y, 4);
        assert.equal(leftArm.children[0].position.y, -1); // 4 + (-1) = 3 -> spans [0, 6]
        assert.equal(leftArm.children[1].position.y, -4); // 4 + (-4) = 0 -> lower arm pivot at elbow y = 0

        // Seed stale dance rotations on lower limbs and verify walk clears all four.
        const leftLowArm = leftArm.children[1];
        const rightLowArm = rightArm.children[1];
        const leftLowLeg = leftLeg.children[1];
        const rightLowLeg = rightLeg.children[1];
        leftLowArm.rotation.set(0.5, 0.2, 0.1);
        rightLowArm.rotation.set(-0.4, 0.1, 0.2);
        leftLowLeg.rotation.set(0.6, 0, 0);
        rightLowLeg.rotation.set(0.7, 0, 0);

        // elapsed = PI / 10 -> t = PI -> phase = t * 0.5 = PI / 2 (peak stride)
        walkFrame({ clock: { getElapsedTime: () => Math.PI / 10 } });
        const expected = computeStandardWalkPose(Math.PI / 2, false, 10);
        assert.ok(Math.abs(body.position.y - expected.bodyPosY) < 1e-6);
        assert.ok(Math.abs(body.rotation.z - expected.bodyRot[2]) < 1e-6);
        assert.ok(Math.abs(head.rotation.z - expected.headRot[2]) < 1e-6);
        assert.equal(leftArm.rotation.order, 'ZYX');
        assert.equal(rightArm.rotation.order, 'ZYX');
        assert.ok(Math.abs(leftArm.rotation.x - expected.leftArmRot[0]) < 1e-6);
        assert.ok(Math.abs(leftArm.rotation.z - expected.leftArmRot[2]) < 1e-6);
        assert.ok(Math.abs(leftLeg.rotation.x - expected.leftLegRot[0]) < 1e-6);
        assert.equal(leftLowArm.rotation.x, 0);
        assert.equal(rightLowArm.rotation.x, 0);
        assert.equal(leftLowLeg.rotation.x, 0);
        assert.equal(rightLowLeg.rotation.x, 0);

        // Verify idle resets all lower limbs (including lower legs) and Euler orders cleanly.
        const idleTree = MinecraftCharacterInner({ texture, mode, action: 'idle' });
        const idleFrame = frameCallbacks.at(-1);
        const { root: idleRoot } = mountAnimatedRig(idleTree);
        const idleBody = idleRoot.children[0];
        const [, , idleLeftArm, , idleLeftLeg, idleRightLeg] = idleBody.children;
        idleLeftArm.rotation.set(-0.4, 0, 0.06, 'ZYX');
        idleLeftLeg.children[1].rotation.set(0.5, 0, 0);
        idleRightLeg.children[1].rotation.set(0.5, 0, 0);
        idleFrame({ clock: { getElapsedTime: () => 1.0 } });
        assert.equal(idleBody.position.y, 10);
        assert.equal(idleLeftArm.rotation.order, 'XYZ');
        assert.equal(idleLeftArm.rotation.x, 0);
        assert.equal(idleLeftArm.rotation.z, 0);
        assert.equal(idleLeftLeg.children[1].rotation.x, 0);
        assert.equal(idleRightLeg.children[1].rotation.x, 0);
    }

    // 3. Cute mode keeps its existing shoulder pivot and walk behavior unchanged.
    const cuteTexture = new THREE.Texture({ width: 64, height: 64, complete: false, slim: true });
    const cuteTree = MinecraftCharacterInner({ texture: cuteTexture, mode: 'cute', action: 'walk' });
    const cuteFrame = frameCallbacks.at(-1);
    const { root: cuteRoot } = mountAnimatedRig(cuteTree);
    const cuteBody = cuteRoot.children[0];
    const [, cuteHead, cuteLeftArm, , cuteLeftLeg] = cuteBody.children;
    assert.ok(Math.abs(cuteLeftArm.position.y - 3.4) < 1e-6);
    cuteLeftLeg.children[1].rotation.set(0.4, 0, 0);
    cuteFrame({ clock: { getElapsedTime: () => Math.PI / 10 } });
    assert.ok(Math.abs(cuteBody.position.y - 8.7) < 1e-6);
    assert.ok(Math.abs(cuteBody.rotation.z - 0.06) < 1e-6);
    assert.ok(Math.abs(cuteHead.rotation.z + 0.03) < 1e-6);
    assert.equal(cuteLeftLeg.children[1].rotation.x, 0);
});

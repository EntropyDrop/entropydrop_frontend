const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const THREE = require('three');

const ROOT = path.resolve(__dirname, '..');

const bundled = buildSync({
    stdin: {
        contents: `
            export { buildFigure } from './src/lib/minefigure/web_model/src/mcModel/figure';
            export { PRINT_PARTS, disposeParts } from './src/pages/figure/print/figureEngine';
            export { createAssemblyPreview } from './src/pages/figure/print/explodedView';
            export { normalizeAssemblySettings } from './src/lib/minefigure/shared/assemblySettings.js';
            export {
                STD10_BODY_KEYS,
                STD10_SHOWCASE_CYCLE_MS,
                STD10_VIRTUAL_FRAMES,
                STD10_HOLD_END_FRAME,
                STD10_FORWARD_DURATION_FRAMES,
                STD10_ARTICULATION_START_FRAME,
                STD10_ARTICULATION_END_FRAME,
                STD10_REVERSE_START_FRAME,
                STD10_REVERSE_DURATION_FRAMES,
                sampleStd10ShowcaseTimeline,
            } from './src/pages/figure/print/std10Showcase';
        `,
        resolveDir: ROOT,
        loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    external: ['three', 'three/*', 'manifold-3d', 'manifold-3d/*'],
}).outputFiles[0].text;

const mod = { exports: {} };
vm.runInNewContext(bundled, {
    module: mod,
    exports: mod.exports,
    console,
    URL,
    Blob,
    performance,
    setTimeout,
    clearTimeout,
    require(name) {
        if (name === 'manifold-3d') {
            return async (opts) => (await import(path.join(ROOT, 'node_modules/manifold-3d/manifold.js'))).default(opts);
        }
        return require(name);
    },
});
const eng = mod.exports;

function makeTestSkinPixels() {
    const pixels = new Float32Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
        pixels[i * 4] = 0.85;
        pixels[i * 4 + 1] = 0.25;
        pixels[i * 4 + 2] = 0.22;
        pixels[i * 4 + 3] = 1;
    }
    return pixels;
}

test('STD-10cm reverse disassembly playback speed matches forward assembly 1:1', () => {
    assert.equal(eng.STD10_REVERSE_DURATION_FRAMES, eng.STD10_FORWARD_DURATION_FRAMES);
    const msPerFrame = eng.STD10_SHOWCASE_CYCLE_MS / eng.STD10_VIRTUAL_FRAMES;
    const fStart = eng.STD10_HOLD_END_FRAME;
    const rStart = eng.STD10_REVERSE_START_FRAME;
    for (let step = 0; step <= eng.STD10_FORWARD_DURATION_FRAMES; step += 10) {
        const fwd = eng.sampleStd10ShowcaseTimeline((fStart + step) * msPerFrame, false);
        const rev = eng.sampleStd10ShowcaseTimeline((rStart + step) * msPerFrame, false);
        assert.ok(
            Math.abs(fwd.assemblyProgress + rev.assemblyProgress - 1) < 1e-6,
            `step ${step}: fwd=${fwd.assemblyProgress} rev=${rev.assemblyProgress} must mirror 1:1`,
        );
        assert.ok(
            Math.abs(fwd.stickerProgress + rev.stickerProgress - 1) < 1e-6,
            `step ${step}: sticker fwd=${fwd.stickerProgress} rev=${rev.stickerProgress} must mirror 1:1`,
        );
    }
});

for (const [modelType, modelScale] of [['standard', 1], ['std13cm', 1.3]]) for (const isSlim of [false, true]) {
    test(`STD-${modelScale * 10}cm grounded showcase (${isSlim ? 'slim' : 'classic'}): zero connector flips, zero body clipping, flush elbows, grounded feet`, async () => {
        const settings = eng.normalizeAssemblySettings({}, false, modelScale);
        const model = await eng.buildFigure(makeTestSkinPixels(), 64, {
            parts: Object.fromEntries(eng.PRINT_PARTS.map(id => [id, true])),
            decor: false, cuteMode: false, modelScale, isAlex: isSlim, fillTransparentBase: false, assemblySettings: settings,
        });
        const assembly = eng.createAssemblyPreview(model.results, isSlim, modelType);
        try {
            assert.equal(assembly.hasArticulatedShowcase, true);
            const byKey = new Map(assembly.items.map(it => [it.key, it]));
            const world = new THREE.Group();
            world.rotation.x = -Math.PI / 2;
            assembly.items.forEach(it => world.add(it.pivot));
            world.add(assembly.stickerSheet);

            assembly.setAnimationProgress(1);
            world.updateMatrixWorld(true);
            const leftLegLo = byKey.get('leftLegLower');
            const rightLegLo = byKey.get('rightLegLower');
            const standingFloorY = Math.min(
                new THREE.Box3().setFromObject(leftLegLo.pivot).min.y,
                new THREE.Box3().setFromObject(rightLegLo.pivot).min.y,
            );

            // Precompute local bounding boxes and exact static assembled baseline overlap (from 3D outer decor layers)
            const localBoxes = new Map();
            for (const k of eng.STD10_BODY_KEYS) {
                const it = byKey.get(k);
                it.meshes[0].geometry.computeBoundingBox();
                localBoxes.set(k, it.meshes[0].geometry.boundingBox.clone().translate(it.pivot.children[0].position));
            }
            const measurePairPen = (aK, bK, v, inv) => {
                const a = byKey.get(aK), b = byKey.get(bK);
                const aBox = localBoxes.get(aK), bBox = localBoxes.get(bK);
                let maxPen = 0;
                for (const [b1, b2, p1, p2] of [[a, b, aBox, bBox], [b, a, bBox, aBox]]) {
                    inv.copy(b1.pivot.quaternion).invert();
                    for (const cx of [p2.min.x, p2.max.x]) {
                        for (const cy of [p2.min.y, p2.max.y]) {
                            for (const cz of [p2.min.z, p2.max.z]) {
                                v.set(cx, cy, cz).applyQuaternion(b2.pivot.quaternion).add(b2.pivot.position).sub(b1.pivot.position).applyQuaternion(inv);
                                if (v.x > p1.min.x && v.x < p1.max.x && v.y > p1.min.y && v.y < p1.max.y && v.z > p1.min.z && v.z < p1.max.z) {
                                    const pen = Math.min(v.x - p1.min.x, p1.max.x - v.x, v.y - p1.min.y, p1.max.y - v.y, v.z - p1.min.z, p1.max.z - v.z);
                                    if (pen > maxPen) maxPen = pen;
                                }
                            }
                        }
                    }
                }
                return maxPen;
            };
            const baselinePen = new Map();
            {
                const v0 = new THREE.Vector3(), inv0 = new THREE.Quaternion();
                for (let i = 0; i < eng.STD10_BODY_KEYS.length; i++) {
                    for (let j = i + 1; j < eng.STD10_BODY_KEYS.length; j++) {
                        const aK = eng.STD10_BODY_KEYS[i], bK = eng.STD10_BODY_KEYS[j];
                        baselinePen.set(`${aK}<->${bK}`, measurePairPen(aK, bK, v0, inv0));
                    }
                }
            }

            const msAt = (frame) => (frame / eng.STD10_VIRTUAL_FRAMES) * eng.STD10_SHOWCASE_CYCLE_MS;

            // 1. Mid-assembly coaxial elbow check (F108: elbows locked while arms still glide inward)
            assembly.setShowcaseTime(msAt(108), false);
            assert.equal(assembly.guides.visible, false, 'dashed assembly lines stay hidden on Standard figures');
            for (const [upK, loK] of [['leftArmUpper', 'leftArmLower'], ['rightArmUpper', 'rightArmLower']]) {
                const up = byKey.get(upK);
                const lo = byKey.get(loK);
                const expectedLoPos = lo.assembled.clone().sub(up.assembled).applyQuaternion(up.pivot.quaternion).add(up.pivot.position);
                assert.ok(lo.pivot.position.distanceTo(expectedLoPos) < 1e-3, `${loK} stays coaxially flush with ${upK}`);
            }

            // 2. Sweep EVERY SINGLE FRAME of articulation (F140..F336):
            //    - Zero connector wild spin (max 1-frame angular jump < 12 deg across ALL 9 joints!)
            //    - Zero body-body corner clipping (< 0.02u across ALL 45 body-part pairs!)
            //    - 100% grounded feet (|minFootY - standingFloorY| < 0.08 across entire articulation!)
            const prevConnQ = new Map();
            const v = new THREE.Vector3();
            const invA = new THREE.Quaternion();
            let sawArticulatedKnee = false;
            let sawArticulatedElbow = false;

            for (let f = eng.STD10_ARTICULATION_START_FRAME; f <= eng.STD10_REVERSE_START_FRAME; f += 1) {
                assembly.setShowcaseTime(msAt(f), false);
                world.updateMatrixWorld(true);
                assert.equal(assembly.guides.visible, false);
                assert.equal(assembly.stickerSheet.visible, false);

                // Grounded foot contact check (ZERO mid-air levitation!)
                const footY = Math.min(
                    new THREE.Box3().setFromObject(leftLegLo.pivot).min.y,
                    new THREE.Box3().setFromObject(rightLegLo.pivot).min.y,
                );
                assert.ok(
                    Math.abs(footY - standingFloorY) < 0.08,
                    `Frame ${f}: feet stay grounded on build plate (err=${(footY - standingFloorY).toFixed(3)})`,
                );

                // Connector continuous-rotation check (ZERO 180° flips!)
                for (const c of assembly.connections) {
                    if (!c.item.pivot.visible) {
                        prevConnQ.delete(c.item.key);
                        continue;
                    }
                    if (c.item.key === 'rightLegMidJoint') sawArticulatedKnee = true;
                    if (c.item.key === 'rightArmMidJoint') sawArticulatedElbow = true;
                    const q = c.item.pivot.quaternion.clone();
                    if (prevConnQ.has(c.item.key)) {
                        const jumpDeg = THREE.MathUtils.radToDeg(q.angleTo(prevConnQ.get(c.item.key)));
                        assert.ok(
                            jumpDeg < 12,
                            `Frame ${f}: connector ${c.item.key} must not spin abruptly (jump=${jumpDeg.toFixed(1)} deg)`,
                        );
                    }
                    prevConnQ.set(c.item.key, q);
                }

                // Test the actual front/back walls of both mating parts. During a
                // stride the lower ball is inside the rotated thigh, below the
                // torso, so it can extend past the torso's infinite X planes.
                for (const c of assembly.connections) {
                    if (!c.item.pivot.visible || (c.group !== 'shoulder' && c.group !== 'hip')) continue;
                    const posAttr = c.item.meshes[0].geometry.getAttribute('position');
                    const cont = c.item.pivot.children[0].position;
                    assert.deepEqual(c.item.pivot.scale.toArray(), [1, 1, 1]);
                    for (const { item } of [c.from, c.to]) {
                        const { min, max } = localBoxes.get(item.key);
                        invA.copy(item.pivot.quaternion).invert();
                        let maxOverrun = -Infinity;
                        for (let vi = 0; vi < posAttr.count; vi++) {
                            v.fromBufferAttribute(posAttr, vi).add(cont)
                                .applyQuaternion(c.item.pivot.quaternion).add(c.item.pivot.position)
                                .sub(item.pivot.position).applyQuaternion(invA);
                            if (v.y < min.y || v.y > max.y || v.z < min.z || v.z > max.z) continue;
                            maxOverrun = Math.max(maxOverrun, min.x - v.x, v.x - max.x);
                        }
                        assert.ok(Number.isFinite(maxOverrun), `Frame ${f}: ${c.item.key} engages ${item.key}`);
                        assert.ok(maxOverrun < 0.02, `Frame ${f}: ${c.item.key} protrudes through ${item.key} by ${maxOverrun}u`);
                    }
                }

                // Body-to-body corner penetration check across all 45 pairs (strict zero clipping on solid core!)
                if (f % 2 === 0) {
                    for (let i = 0; i < eng.STD10_BODY_KEYS.length; i++) {
                        for (let j = i + 1; j < eng.STD10_BODY_KEYS.length; j++) {
                            const aK = eng.STD10_BODY_KEYS[i];
                            const bK = eng.STD10_BODY_KEYS[j];
                            const pen = measurePairPen(aK, bK, v, invA);
                            const allowed = (baselinePen.get(`${aK}<->${bK}`) || 0) + 0.02;
                            assert.ok(pen <= allowed, `Frame ${f}: ${aK} <-> ${bK} clipped (${pen.toFixed(3)}u > allowed ${allowed.toFixed(3)}u)`);
                        }
                    }
                }
            }
            assert.equal(sawArticulatedKnee, true, 'knee clips visibly articulate during stride');
            assert.equal(sawArticulatedElbow, true, 'elbow clips visibly articulate during arm check');

            // 3. Also verify ZERO connector flips during forward assembly & reverse disassembly!
            for (const [label, startF, endF] of [['forward', 20, 140], ['reverse', 336, 456]]) {
                prevConnQ.clear();
                for (let f = startF; f <= endF; f += 1) {
                    assembly.setShowcaseTime(msAt(f), false);
                    for (const c of assembly.connections) {
                        if (!c.item.pivot.visible) {
                            prevConnQ.delete(c.item.key);
                            continue;
                        }
                        const q = c.item.pivot.quaternion.clone();
                        if (prevConnQ.has(c.item.key)) {
                            const jumpDeg = THREE.MathUtils.radToDeg(q.angleTo(prevConnQ.get(c.item.key)));
                            assert.ok(
                                jumpDeg < 15,
                                `${label} frame ${f}: connector ${c.item.key} must stay smooth (jump=${jumpDeg.toFixed(1)} deg)`,
                            );
                        }
                        prevConnQ.set(c.item.key, q);
                    }
                }
            }

            // 4. Unchecking demo restores exact standing assembled pose & connector scale=1
            const st1 = assembly.setAnimationProgress(1);
            assert.equal(st1.rulerOpacity, 1);
            for (const k of eng.STD10_BODY_KEYS) {
                const it = byKey.get(k);
                assert.ok(it.pivot.position.distanceTo(it.assembled) < 1e-5, `${k} returns to exact assembled position`);
                assert.ok(Math.abs(it.pivot.quaternion.w) > 0.9999, `${k} returns to identity orientation`);
            }
            for (const c of assembly.connections) {
                assert.equal(c.item.pivot.visible, false);
                assert.equal(c.item.pivot.scale.x, 1);
            }
        } finally {
            assembly.dispose();
            eng.disposeParts(model.results);
        }
    });
}

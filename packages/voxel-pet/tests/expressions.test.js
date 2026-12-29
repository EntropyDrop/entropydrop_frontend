import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PRESETS as DOG_PRESETS, presetDog } from '../src/config.js';
import { buildDog, disposeDog } from '../src/model.js';
import { ANIMATION_OPTIONS as DOG_ANIMATIONS } from '../src/animations.js';
import { PRESETS as CAT_PRESETS, presetCat } from '../cat_editor/src/config.js';
import { buildCat, disposeCat } from '../cat_editor/src/model.js';
import { ANIMATION_OPTIONS as CAT_ANIMATIONS } from '../cat_editor/src/animations.js';
import { repaint } from '../src/voxel.js';
import { standingBounds } from '../src/framing.js';
import {
  EXPRESSION_OPTIONS,
  resolveAutoExpression,
  createExpressionOverlay,
} from '../src/expressions.js';

// Minimal canvas mock matching tests/model.test.js & tests/workshop.test.js (no getImageData, no clearRect).
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const pixels = [];
    const ctx = {
      fillStyle: '',
      fillRect(x, y) {
        (pixels[y] ??= [])[x] = this.fillStyle;
      },
    };
    return { width: 0, height: 0, pixels, getContext: () => ctx };
  },
};

function parseRgb(str) {
  if (typeof str !== 'string') return null;
  if (str.startsWith('#')) {
    return [
      Number.parseInt(str.slice(1, 3), 16),
      Number.parseInt(str.slice(3, 5), 16),
      Number.parseInt(str.slice(5, 7), 16),
    ];
  }
  const m = str.match(/\d+(\.\d+)?/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : null;
}

function luminance([r, g, b]) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function snapshotModel(model) {
  const nodes = [];
  model.traverse((n) => {
    nodes.push([n.uuid, n.name, n.children.length, ...n.position, ...n.quaternion, ...n.scale]);
  });
  return nodes;
}

function eyeSignature(overlay) {
  const r = overlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels;
  const l = overlay.group.getObjectByName('ExpressionEyeL').material.map.image.pixels;
  return JSON.stringify([r, l]);
}

const PIXEL_EXPRESSIONS = EXPRESSION_OPTIONS
  .map(([id]) => id)
  .filter((id) => id !== 'auto' && id !== 'normal');

test('EXPRESSION_OPTIONS exports all 14 entries in exact contract order', () => {
  const expected = [
    ['auto', '自动', 'expr-auto'],
    ['normal', '默认', 'expr-normal'],
    ['happy', '开心', 'expr-happy'],
    ['grin', '眯眯笑', 'expr-grin'],
    ['sparkle', '星星眼', 'expr-sparkle'],
    ['love', '爱心眼', 'expr-love'],
    ['wink', '眨眼杀', 'expr-wink'],
    ['teary', '委屈汪汪', 'expr-teary'],
    ['angry', '炸毛生气', 'expr-angry'],
    ['dizzy', '晕晕', 'expr-dizzy'],
    ['shy', '害羞脸红', 'expr-shy'],
    ['surprised', '惊讶', 'expr-surprised'],
    ['sleepy', '困倦', 'expr-sleepy'],
    ['smug', '傲娇半眯', 'expr-smug'],
  ];
  assert.deepEqual(EXPRESSION_OPTIONS, expected);
  assert.equal(PIXEL_EXPRESSIONS.length, 12);
});

test('resolveAutoExpression maps all 26 dog animations (+ none)', () => {
  const expectedDog = {
    idle: 'normal',
    walk: 'normal',
    run: 'happy',
    sit: 'normal',
    roll: 'happy',
    none: 'normal',
    happy: 'happy',
    belly: 'happy',
    pant: 'happy',
    beg: 'teary',
    hug: 'love',
    shake: 'wink',
    bow: 'sparkle',
    dig: 'sparkle',
    eat: 'grin',
    scratch: 'grin',
    shakeoff: 'normal',
    sneeze: 'normal',
    bark: 'angry',
    guilty: 'shy',
    playdead: 'normal',
    spin: 'dizzy',
    tilt: 'surprised',
    sniff: 'surprised',
    grab: 'surprised',
    sleep: 'sleepy',
    howl: 'normal',
  };

  assert.equal(DOG_ANIMATIONS.length, 27);
  for (const [animId] of DOG_ANIMATIONS) {
    assert.ok(Object.hasOwn(expectedDog, animId), `missing dog mapping for ${animId}`);
    assert.equal(resolveAutoExpression('dog', animId), expectedDog[animId], `dog/${animId}`);
  }

  assert.equal(resolveAutoExpression('dog', 'unknown-anim'), 'normal');
});

test('resolveAutoExpression maps all cat animations (+ none)', () => {
  const expectedCat = {
    idle: 'normal',
    walk: 'normal',
    run: 'happy',
    none: 'normal',
    knead: 'happy',
    groom: 'normal',
    stretch: 'normal',
    listen: 'surprised',
    shake: 'wink',
    bat: 'sparkle',
    yawn: 'normal',
    roll: 'happy',
    stalk: 'normal',
    happy: 'love',
    sleep: 'sleepy',
    loaf: 'sleepy',
    sit: 'smug',
  };

  assert.equal(CAT_ANIMATIONS.length, Object.keys(expectedCat).length);
  for (const [animId] of CAT_ANIMATIONS) {
    assert.ok(Object.hasOwn(expectedCat, animId), `missing cat mapping for ${animId}`);
    assert.equal(resolveAutoExpression('cat', animId), expectedCat[animId], `cat/${animId}`);
  }
  assert.equal(resolveAutoExpression('cat', 'unknown-anim'), 'normal');
});

test('idle responds to touch and sniffing in both species without overriding a playing action', () => {
  for (const kind of ['cat', 'dog']) {
    const idle = context => resolveAutoExpression(kind, 'idle', context);
    assert.equal(idle({ rub: .25 }), 'normal');
    assert.equal(idle({ rub: .26 }), 'happy');
    assert.equal(idle({ nuzzle: true }), 'happy');
    assert.equal(idle({ rub: .65 }), 'happy');
    assert.equal(idle({ rub: .66, nuzzle: true }), 'love');
    assert.equal(idle({ sniff: true }), 'surprised');
    const interaction = { activeAction: 'shake', rub: .9, sniff: true };
    assert.equal(resolveAutoExpression(kind, 'sleep', interaction), 'sleepy');
    assert.equal(resolveAutoExpression(kind, 'none', interaction), 'normal');
  }
  for (const [activeAction, expected] of Object.entries({ shake: 'wink', beg: 'teary', roll: 'happy', belly: 'happy' })) {
    assert.equal(resolveAutoExpression('dog', 'idle', { activeAction, rub: .9 }), expected);
  }
  assert.equal(resolveAutoExpression('cat', 'idle', { activeAction: 'shake' }), 'normal');
  assert.equal(resolveAutoExpression('dog', 'idle', { activeAction: 'constructor', sniff: true }), 'surprised');
});

test('all 12 pixel expressions render distinct pixel art, toggle isAnimated(), and hide cleanly on normal', () => {
  for (const [kind, options, build, dispose] of [
    ['dog', presetDog('corgi'), buildDog, disposeDog],
    ['cat', presetCat('orange-tabby'), buildCat, disposeCat],
  ]) {
    const model = build(options);
    const overlay = createExpressionOverlay(model, { petKind: kind, options });
    const signatures = new Set();

    try {
      // Initial auto + none -> normal & hidden
      overlay.update(0, 'none');
      assert.equal(overlay.getActiveExpression(), 'normal');
      assert.equal(overlay.isAnimated(), false);
      assert.equal(overlay.group.visible, false);

      for (const expr of PIXEL_EXPRESSIONS) {
        overlay.setMode(expr);
        assert.equal(overlay.getActiveExpression(), expr, `${kind}/${expr}`);
        assert.equal(overlay.isAnimated(), true, `${kind}/${expr} animated`);
        assert.equal(overlay.group.visible, true, `${kind}/${expr} visible`);

        const sig = eyeSignature(overlay);
        assert.ok(JSON.parse(sig).every(eye => eye[1].length === 4 && eye[2].length === 4), `${kind}/${expr} drew pixels`);
        signatures.add(sig);

        // Verify blush presence matches specification
        const blushL = overlay.group.getObjectByName('ExpressionBlushL');
        const blushR = overlay.group.getObjectByName('ExpressionBlushR');
        const shouldBlush = ['happy', 'grin', 'love', 'wink', 'shy', 'teary'].includes(expr);
        assert.equal(blushL.visible, shouldBlush, `${kind}/${expr} blushL`);
        assert.equal(blushR.visible, shouldBlush, `${kind}/${expr} blushR`);

        // Verify animation updates cleanly without throwing
        overlay.update(0.35, 'none');
        assert.equal(overlay.getActiveExpression(), expr);
      }

      assert.equal(signatures.size, 12, `${kind} all 12 expressions must be visually distinct`);

      // Verify auto cozy blush on cat loaf & knead
      if (kind === 'cat') {
        overlay.setMode('auto');
        overlay.update(0.016, 'loaf');
        assert.equal(overlay.getActiveExpression(), 'sleepy');
        assert.equal(overlay.group.getObjectByName('ExpressionBlushL').visible, true, 'cat loaf should show cozy blush');
        overlay.update(0.016, 'sleep');
        assert.equal(overlay.group.getObjectByName('ExpressionBlushL').visible, false, 'cat sleep has no blush');
      }

      // Verify surprised ? vs ! emote distinction on dog tilt vs grab
      if (kind === 'dog') {
        overlay.setMode('auto');
        overlay.update(0.016, 'tilt');
        const tiltEmoteMap = overlay.group.getObjectByName('ExpressionEmote0').material.map;
        overlay.update(0.016, 'grab');
        const grabEmoteMap = overlay.group.getObjectByName('ExpressionEmote0').material.map;
        assert.notEqual(tiltEmoteMap, grabEmoteMap, 'tilt should use ? emote while grab uses ! emote');
      }

      // Return to normal
      overlay.setMode('normal');
      assert.equal(overlay.getActiveExpression(), 'normal');
      assert.equal(overlay.isAnimated(), false);
      assert.equal(overlay.group.visible, false);
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('all 24 dog presets and 12 cat presets keep model untouched, clear eyelids/muzzles/crowns, and sync HeadRig transform', () => {
  const cases = [
    ...Object.keys(DOG_PRESETS).map((id) => ['dog', id, presetDog(id), buildDog, disposeDog]),
    ...Object.keys(CAT_PRESETS).map((id) => ['cat', id, presetCat(id), buildCat, disposeCat]),
  ];
  assert.equal(cases.length, 36);

  for (const [kind, id, options, build, dispose] of cases) {
    const model = build(options);
    const beforeSnapshot = snapshotModel(model);
    const beforeBounds = standingBounds(model);
    const headBefore = JSON.stringify(model.getObjectByName('Head').material.map.image.pixels);

    const overlay = createExpressionOverlay(model, { petKind: kind, options });
    try {
      // Standalone group: NEVER added to model!
      assert.equal(overlay.group.parent, null, `${kind}/${id} group must be detached from model`);
      assert.equal(model.getObjectByName('ExpressionOverlay'), undefined, `${kind}/${id} not inside model`);

      const head = model.getObjectByName('Head');
      const headRig = model.getObjectByName('HeadRig');
      const headRelFront = head.position.z + head.geometry.parameters.depth / 2;

      const eyeR = overlay.group.getObjectByName('ExpressionEyeR');
      const eyeL = overlay.group.getObjectByName('ExpressionEyeL');
      const blushR = overlay.group.getObjectByName('ExpressionBlushR');
      const blushL = overlay.group.getObjectByName('ExpressionBlushL');
      const emotes = overlay.group.getObjectByName('ExpressionEmotes');

      // Eye planes must clear closed eyelids (dog: +0.095, cat: +0.022)
      const minEyeZ = kind === 'dog' ? headRelFront + 0.10 : headRelFront + 0.03;
      assert.ok(eyeR.position.z >= minEyeZ, `${kind}/${id} eyeR z=${eyeR.position.z} < ${minEyeZ}`);
      assert.ok(eyeL.position.z >= minEyeZ, `${kind}/${id} eyeL z=${eyeL.position.z} < ${minEyeZ}`);

      // Blush must never overlap muzzle X span
      const muzzle = model.getObjectByName(kind === 'dog' ? 'Upper muzzle' : 'Muzzle');
      const muzzleHalfW = muzzle.geometry.parameters.width / 2;
      const blushHalfW = blushL.geometry.parameters.width / 2;
      assert.ok(
        blushL.position.x - blushHalfW >= muzzleHalfW - 1e-6,
        `${kind}/${id} blushL overlaps muzzle: inner=${blushL.position.x - blushHalfW}, muzzleHalfW=${muzzleHalfW}`,
      );
      assert.ok(
        blushR.position.x + blushHalfW <= -muzzleHalfW + 1e-6,
        `${kind}/${id} blushR overlaps muzzle`,
      );

      // Emote anchor stays outside curly crowns and compensates HeadRig.scale.x
      assert.ok(emotes.position.z > headRelFront + 0.15, `${kind}/${id} emote anchor behind front face`);
      assert.ok(
        Math.abs(emotes.scale.x * headRig.scale.x - 1) < 1e-6,
        `${kind}/${id} emote scale compensation failed`,
      );

      // Transform sync follows HeadRig.matrixWorld accurately
      const savedY = headRig.position.y;
      overlay.setMode('sparkle');
      headRig.rotation.set(0.25, -0.35, 0.12);
      headRig.position.y = savedY + 0.2;
      overlay.update(1 / 60, 'none');
      headRig.updateWorldMatrix(true, false);
      for (let i = 0; i < 16; i++) {
        assert.ok(
          Math.abs(overlay.group.matrix.elements[i] - headRig.matrixWorld.elements[i]) < 1e-6,
          `${kind}/${id} matrix mismatch at [${i}]`,
        );
      }

      // Restore headRig and confirm zero structural/pixel/bounds mutation on model
      headRig.rotation.set(0, 0, 0);
      headRig.position.y = savedY;
      headRig.updateWorldMatrix(true, false);
      assert.deepEqual(snapshotModel(model), beforeSnapshot, `${kind}/${id} model mutated`);
      assert.equal(
        JSON.stringify(model.getObjectByName('Head').material.map.image.pixels),
        headBefore,
        `${kind}/${id} Head pixels mutated`,
      );
      const afterBounds = standingBounds(model);
      assert.ok(afterBounds.size.distanceTo(beforeBounds.size) < 1e-6, `${kind}/${id} bounds changed`);
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('dark-furred, mid-dark, and light-furred breeds all maintain high line contrast and L/R consistency', () => {
  const darkCases = [
    ['dog', 'husky', presetDog('husky'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'rottweiler', presetDog('rottweiler'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'schnauzer', presetDog('schnauzer'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'schnauzer-L', presetDog('schnauzer'), buildDog, disposeDog, 'ExpressionEyeL'],
    ['dog', 'bloodhound', presetDog('bloodhound'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'labrador', presetDog('labrador'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'bulldog', presetDog('bulldog'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'frenchie-R', presetDog('frenchie'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'frenchie-L', presetDog('frenchie'), buildDog, disposeDog, 'ExpressionEyeL'],
    ['cat', 'tuxedo', presetCat('tuxedo'), buildCat, disposeCat, 'ExpressionEyeR'],
    ['cat', 'siamese', presetCat('siamese'), buildCat, disposeCat, 'ExpressionEyeR'],
    ['cat', 'ragdoll-R', presetCat('ragdoll'), buildCat, disposeCat, 'ExpressionEyeR'],
    ['cat', 'ragdoll-L', presetCat('ragdoll'), buildCat, disposeCat, 'ExpressionEyeL'],
    // Calico cat viewer-right eye (ExpressionEyeL) sits on black patch!
    ['cat', 'calico-dark-side', presetCat('calico'), buildCat, disposeCat, 'ExpressionEyeL'],
  ];

  const lightCases = [
    ['dog', 'samoyed', presetDog('samoyed'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'corgi', presetDog('corgi'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['dog', 'sighthound', presetDog('sighthound'), buildDog, disposeDog, 'ExpressionEyeR'],
    ['cat', 'maine', presetCat('maine'), buildCat, disposeCat, 'ExpressionEyeR'],
    ['cat', 'white-odd', presetCat('white-odd'), buildCat, disposeCat, 'ExpressionEyeR'],
  ];

  for (const [isDark, list] of [[true, darkCases], [false, lightCases]]) {
    for (const [kind, label, options, build, dispose, meshName] of list) {
      const model = build(options);
      const overlay = createExpressionOverlay(model, { petKind: kind, options });
      try {
        for (const expr of ['happy', 'grin', 'dizzy', 'sleepy']) {
          overlay.setMode(expr);
          const pixels = overlay.group.getObjectByName(meshName).material.map.image.pixels;
          // The first regular row starts just below the transparent brow.
          const bgRgb = parseRgb(pixels[1][0]);
          assert.ok(bgRgb, `${label}/${expr} missing background pixel`);
          const bgLum = luminance(bgRgb);

          let maxDelta = 0;
          let contrastingPixels = 0;
          for (let y = 1; y < 3; y++) {
            for (let x = 0; x < 4; x++) {
              const rgb = parseRgb(pixels[y]?.[x]);
              if (!rgb) continue;
              const lum = luminance(rgb);
              const delta = isDark ? lum - bgLum : Math.abs(lum - bgLum);
              if (delta > maxDelta) maxDelta = delta;
              if (delta > 0.32) contrastingPixels++;
            }
          }
          assert.ok(
            maxDelta > 0.45 && contrastingPixels >= 2,
            `${label}/${expr} insufficient contrast: bgLum=${bgLum.toFixed(2)}, maxDelta=${maxDelta.toFixed(2)}, px=${contrastingPixels}`,
          );
        }
      } finally {
        overlay.dispose();
        dispose(model);
      }
    }
  }

  // Symmetric L/R background & ink parity regression for frenchie (brindle), schnauzer, and ragdoll
  for (const [kind, id, options, build, dispose] of [
    ['dog', 'frenchie', presetDog('frenchie'), buildDog, disposeDog],
    ['dog', 'schnauzer', presetDog('schnauzer'), buildDog, disposeDog],
    ['cat', 'ragdoll', presetCat('ragdoll'), buildCat, disposeCat],
  ]) {
    const model = build(options);
    const overlay = createExpressionOverlay(model, { petKind: kind, options });
    try {
      overlay.setMode('happy');
      const rPx = overlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels;
      const lPx = overlay.group.getObjectByName('ExpressionEyeL').material.map.image.pixels;
      const rBg = luminance(parseRgb(rPx[1][0]));
      const rInnerBg = luminance(parseRgb(rPx[1][3]));
      const lBg = luminance(parseRgb(lPx[1][3]));
      const lInnerBg = luminance(parseRgb(lPx[1][0]));
      assert.ok(Math.abs(rBg - lBg) < 0.08, `${id} L/R outer bg mismatch: R=${rBg.toFixed(3)}, L=${lBg.toFixed(3)}`);
      assert.ok(Math.abs(rBg - rInnerBg) < 0.05 && Math.abs(lBg - lInnerBg) < 0.05, `${id} split eye bg detected`);
      // The top middle pixel of the smile is bright ivory on both eyes.
      const rPeak = luminance(parseRgb(rPx[1][2]));
      const lPeak = luminance(parseRgb(lPx[1][2]));
      assert.ok(rPeak > 0.85 && lPeak > 0.85, `${id} both eyes should use bright ivory ink: R=${rPeak.toFixed(2)}, L=${lPeak.toFixed(2)}`);
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('split/odd eyes preserve distinct left & right iris colors and syncPalette() updates after repaint()', () => {
  // 1. Odd-eyed cat (blue left, amber right)
  const oddCatOpts = presetCat('white-odd');
  const oddCat = buildCat(oddCatOpts);
  const catOverlay = createExpressionOverlay(oddCat, { petKind: 'cat', options: oddCatOpts });
  try {
    catOverlay.setMode('sparkle');
    const rPixels = catOverlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels;
    const lPixels = catOverlay.group.getObjectByName('ExpressionEyeL').material.map.image.pixels;
    assert.notEqual(
      JSON.stringify(rPixels),
      JSON.stringify(lPixels),
      'white-odd cat should render distinct blue & amber irises',
    );
  } finally {
    catOverlay.dispose();
    disposeCat(oddCat);
  }

  // 2. Dog repaint + syncPalette (white coat -> obsidian black coat)
  const baseDog = presetDog('samoyed');
  const dogModel = buildDog(baseDog);
  const dogOverlay = createExpressionOverlay(dogModel, { petKind: 'dog', options: baseDog });
  try {
    dogOverlay.setMode('happy');
    const beforeBg = parseRgb(
      dogOverlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels[1][0],
    );
    assert.ok(luminance(beforeBg) > 0.7, `samoyed initial fur should be bright, got ${beforeBg}`);

    const darkDog = { ...baseDog, coat: '#222328', accent: '#1b1c20', eyeMode: 'split', eyes: '#5a361e', leftEye: '#3b87d9' };
    assert.equal(repaint(dogModel, darkDog, buildDog), true);
    dogOverlay.syncPalette(dogModel, darkDog);

    const afterBg = parseRgb(
      dogOverlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels[1][0],
    );
    assert.ok(luminance(afterBg) < 0.30, `after syncPalette fur should be dark, got ${afterBg}`);

    // Split eyes should now show distinct iris colors on sparkle
    dogOverlay.setMode('sparkle');
    const rSig = JSON.stringify(dogOverlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels);
    const lSig = JSON.stringify(dogOverlay.group.getObjectByName('ExpressionEyeL').material.map.image.pixels);
    assert.notEqual(rSig, lSig, 'split-eye dog should show distinct iris colors after syncPalette');
  } finally {
    dogOverlay.dispose();
    disposeDog(dogModel);
  }

  // 3. Fallback when Head canvas exposes neither getImageData nor .pixels
  const fallbackDog = buildDog(presetDog('husky'));
  const head = fallbackDog.getObjectByName('Head');
  head.material.map.image = { width: 16, height: 16, getContext: () => ({ fillRect() {} }) };
  const fbOverlay = createExpressionOverlay(fallbackDog, { petKind: 'dog', options: presetDog('husky') });
  try {
    fbOverlay.setMode('happy');
    const bg = parseRgb(fbOverlay.group.getObjectByName('ExpressionEyeR').material.map.image.pixels[1][0]);
    assert.ok(bg && luminance(bg) < 0.22, `fallback palette should use husky dark coat, got ${bg}`);
  } finally {
    fbOverlay.dispose();
    disposeDog(fallbackDog);
  }
});

test('animations advance over time and dispose() frees every created GPU resource cleanly', () => {
  const model = buildDog(presetDog('corgi'));
  const overlay = createExpressionOverlay(model, { petKind: 'dog', options: presetDog('corgi') });

  // Collect every geometry, material, and texture owned by overlay
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const disposedCounts = { geo: 0, mat: 0, tex: 0 };

  const track = (obj, kind) => {
    if (!obj || obj.__tracked) return;
    obj.__tracked = true;
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => {
      disposedCounts[kind]++;
      orig();
    };
  };

  overlay.setMode('auto');
  overlay.update(0, 'sleep');
  overlay.update(0.1, 'sleep');
  const z0PosA = overlay.group.getObjectByName('ExpressionEmote0').position.clone();
  overlay.update(0.4, 'sleep');
  const z0PosB = overlay.group.getObjectByName('ExpressionEmote0').position.clone();
  assert.ok(z0PosB.y > z0PosA.y, 'sleepy Z should rise a step over time');

  overlay.setMode('sparkle');
  overlay.update(0.05, 'none');
  const frameA = eyeSignature(overlay);
  overlay.update(0.28, 'none');
  assert.equal(eyeSignature(overlay), frameA, 'no flash just after selecting sparkle');
  overlay.update(overlay.nextFrameIn() + .001, 'none');
  const frameB = eyeSignature(overlay);
  assert.notEqual(frameA, frameB, 'sparkle eye twinkle should animate between frames');

  // Traverse all overlay meshes and spy on their GPU resources
  overlay.group.traverse((node) => {
    if (!node.isMesh) return;
    geometries.add(node.geometry);
    track(node.geometry, 'geo');
    materials.add(node.material);
    track(node.material, 'mat');
    if (node.material.map) {
      textures.add(node.material.map);
      track(node.material.map, 'tex');
    }
  });

  overlay.dispose();
  assert.equal(disposedCounts.geo, geometries.size, 'every geometry disposed');
  assert.equal(disposedCounts.mat, materials.size, 'every material disposed');
  assert.equal(disposedCounts.tex, textures.size, 'every active texture disposed');
  assert.equal(overlay.group.visible, false);
  assert.equal(overlay.isAnimated(), false);

  // Idempotent second dispose & safe post-dispose calls
  overlay.dispose();
  overlay.setMode('happy');
  overlay.update(0.1, 'happy');
  assert.equal(overlay.group.visible, false);
  assert.equal(overlay.isAnimated(), false);

  disposeDog(model);
});

const everyPet = [
  ...Object.keys(DOG_PRESETS).map(id => [id, presetDog, buildDog, disposeDog]),
  ...Object.keys(CAT_PRESETS).map(id => [id, presetCat, buildCat, disposeCat]),
];

test('all 36 pets use half-voxel marks, solid cheeks and no floating decorations in manual mode', () => {
  let samples = 0;
  for (const [id, preset, build, dispose] of everyPet) {
    const model = build(preset(id));
    const overlay = createExpressionOverlay(model);
    const find = name => overlay.group.getObjectByName(name);
    try {
      const signatures = new Set();
      for (const expr of PIXEL_EXPRESSIONS) {
        overlay.setMode(expr);
        signatures.add(eyeSignature(overlay));
        for (const side of ['L', 'R']) {
          const mesh = find('ExpressionEye' + side);
          const { map } = mesh.material;
          assert.equal(map.magFilter, THREE.NearestFilter);
          assert.equal(map.minFilter, THREE.NearestFilter);
          assert.equal(map.generateMipmaps, false);
          assert.equal(mesh.material.transparent, false);
          const { width, height, pixels } = map.image;
          // Four real pixels per row, not interpolated or upscaled tiles.
          assert.deepEqual([width, height], [4, 3]);
          assert.equal(mesh.geometry.parameters.width / width, .5);
          assert.equal(mesh.geometry.parameters.height / height, .5);
          const cheek = find('ExpressionBlush' + side);
          const tex = cheek.material.map.image;
          assert.deepEqual([tex.width, tex.height], [1, 1]);
          assert.equal(cheek.geometry.parameters.width, 1);
          assert.equal(cheek.geometry.parameters.height, model.getObjectByName('Beard R') ? .5 : 1);
          const colors = new Set();
          for (let y = 0; y < height; ++y) {
            for (let x = 0; x < width; ++x) {
              const paint = pixels[y]?.[x];
              if (paint) colors.add(paint);
              else assert(y === 0, `${id}/${expr}: hole inside eye`);
            }
          }
          // A half-closed eye can show both coat colours. A scowling dog
          // shows fur at the inner corner alongside the brow, white and iris.
          const maxColors = expr === 'smug' || (expr === 'angry' && build === buildDog) ? 4 : 3;
          assert(colors.size <= maxColors && colors.size >= 2, `${id}/${expr}: ${colors.size} colours`);
          assert([...colors].every(c => /^rgb\(\d+,\d+,\d+\)$/.test(c)));
          assert.equal(find('ExpressionBlush' + side).material.opacity, 1);
        }
        const visible = find('ExpressionEmotes').children.filter(n => n.visible);
        assert.equal(visible.length, 0, `${id}/${expr} manual cue`);
        ++samples;
      }
      assert.equal(signatures.size, 12, id);
      overlay.setMode('wink');
      assert.equal(find('ExpressionEyeR').visible, false, 'keep the original open eye');
      assert.equal(find('ExpressionEyeL').visible, true);
      overlay.setMode('normal');
      assert(!overlay.group.visible);
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
  assert.equal(samples, 432);
});

test('eye decals stay on the two original cells at oblique angles, with hints clear of ears', () => {
  const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, .1, 60);
  const point = new THREE.Vector3();
  const part = new THREE.Box3();
  const transform = new THREE.Matrix4();
  for (const [id, preset, build, dispose] of everyPet) {
    const model = build(preset(id));
    const overlay = createExpressionOverlay(model);
    const rig = model.getObjectByName('HeadRig'), head = model.getObjectByName('Head');
    const { height, depth } = head.geometry.parameters;
    const top = head.position.y + height / 2 - (build === buildCat && model.userData.face !== 'ragdoll' ? 1 : 2);
    rig.rotation.set(.09, -.11, -.18);
    model.updateMatrixWorld(true);
    const center = head.getWorldPosition(new THREE.Vector3());
    overlay.setMode('auto');
    try {
      for (const yaw of [-1.16, -.59, 0, .64, 1.07]) {
        camera.position.setFromSphericalCoords(12, Math.PI / 2 - .27, yaw).add(center);
        camera.lookAt(center);
        camera.updateMatrixWorld();
        overlay.update(0, 'sleep', {}, camera);
        overlay.group.updateMatrixWorld(true);
        assert(overlay.group.visible, id);
        for (const [side, suffix] of [[-1, 'R'], [1, 'L']]) {
          const eye = overlay.group.getObjectByName('ExpressionEye' + suffix);
          const actual = eye.localToWorld(point.set(0, -.25, 0)).project(camera).clone();
          const wanted = rig.localToWorld(point.set(2 * side, top - .5, head.position.z + depth / 2)).project(camera);
          assert(Math.hypot(actual.x - wanted.x, actual.y - wanted.y) < 1e-6, `${id}/${yaw}`);
          const cheek = overlay.group.getObjectByName('ExpressionBlush' + suffix);
          const corner = cheek.localToWorld(point.set(side * .5, cheek.geometry.parameters.height / 2, 0))
            .project(camera).clone();
          const target = rig.localToWorld(point.set(side * 3, top - 1, head.position.z + depth / 2)).project(camera);
          assert(Math.hypot(corner.x - target.x, corner.y - target.y) < 1e-6, `${id}/${yaw}: cheek`);
        }
        const cue = overlay.group.getObjectByName('ExpressionEmote0');
        assert(cue.visible);
        const left = cue.localToWorld(point.set(-cue.geometry.parameters.width / 2, 0, 0)).applyMatrix4(camera.matrixWorldInverse).x;
        rig.traverse(mesh => {
          if (!mesh.isMesh) return;
          part.copy(mesh.geometry.boundingBox).applyMatrix4(transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld));
          assert(left > part.max.x, `${id}/${yaw}: cue on ${mesh.name}`);
        });
      }
      camera.position.set(0, 0, -12).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      overlay.update(0, 'sleep', {}, camera);
      assert.equal(overlay.group.visible, false);
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('reduced motion, blink recovery, frame reuse and high-key custom irises', () => {
  const options = { ...presetDog('husky'), eyes: '#ffdf6e', eyeMode: 'split', leftEye: '#f75e83' };
  const model = buildDog(options);
  const overlay = createExpressionOverlay(model);
  const map = side => overlay.group.getObjectByName('ExpressionEye' + side).material.map;
  try {
    overlay.setMode('sparkle');
    const base = eyeSignature(overlay);
    const rev = map('R').version;
    overlay.update(.05, 'none');
    assert.equal(map('R').version, rev);
    assert(Math.abs(overlay.nextFrameIn() - 3.3) < .001);
    const px = map('R').image.pixels;
    assert.notEqual(px[1][2], px[1][3], 'gold star contrasts with gold iris');
    overlay.update(3.31, 'none');
    assert.notEqual(eyeSignature(overlay), base);
    overlay.setReducedMotion(true);
    assert(!overlay.isAnimated());
    for (let i = 0; i < 60; ++i) overlay.update(.1, 'idle');
    assert.equal(eyeSignature(overlay), base);
    overlay.setReducedMotion(false);
    const lid = model.getObjectByName('EyelidR');
    lid.scale.y = .94;
    overlay.update(0, 'idle');
    assert.equal(eyeSignature(overlay), base, 'no blink during the initial hold');
    overlay.update(3.1, 'idle');
    assert.notEqual(eyeSignature(overlay), base);
    lid.scale.y = .01;
    overlay.update(0, 'idle');
    assert.equal(eyeSignature(overlay), base);
    lid.scale.y = .94;
    overlay.update(.11, 'idle');
    lid.scale.y = .01;
    overlay.update(.25, 'idle');
    assert.equal(eyeSignature(overlay), base, 'neither a double blink nor the old scheduled accent follows a blink');
    assert(overlay.nextFrameIn() > 2.9);
    overlay.setMode('love');
    const heart = map('L').image.pixels;
    const red = heart[1][1];
    assert.equal(heart.flat().filter(c => c === red).length, 6, 'six-pixel heart even on pink irises');
    assert.notEqual(red, heart[1][3], 'the heart stands out against fur');
    overlay.setMode('auto');
    for (const unknown of ['__proto__', 'constructor', 'bad-action']) {
      overlay.update(.01, unknown);
      assert.equal(overlay.getActiveExpression(), 'normal');
    }
  } finally {
    overlay.dispose();
    disposeDog(model);
  }
});

test('every alternate frame stays on the same grid and returns to its first pose on schedule', () => {
  for (const [id, preset, build, dispose] of everyPet) {
    const model = build(preset(id));
    const overlay = createExpressionOverlay(model);
    try {
      for (const expr of PIXEL_EXPRESSIONS) {
        overlay.setMode(expr);
        const sig = eyeSignature(overlay);
        const wait = overlay.nextFrameIn();
        assert(wait >= 3 && wait < 4, id + '/' + expr + ' key pose duration');
        overlay.update(wait - .001);
        assert.equal(eyeSignature(overlay), sig);
        overlay.update(.002);
        const alternate = eyeSignature(overlay);
        assert.notEqual(alternate, sig, `${id}/${expr}: missing change`);
        for (const rows of JSON.parse(alternate)) {
          assert.equal(rows.length, 3);
          for (const row of rows.slice(1)) {
            assert.equal(row.length, 4);
            assert(row.every(Boolean), `${id}/${expr}: uncovered eye`);
          }
          assert(new Set(rows.flat().filter(Boolean)).size <= 4, `${id}/${expr}: too many colours`);
        }
        overlay.update(overlay.nextFrameIn() + .001);
        assert.equal(eyeSignature(overlay), sig, `${id}/${expr}: missing return`);
        assert(overlay.nextFrameIn() >= 3, id + '/' + expr + ' full hold after each return');
      }
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('idle petting needs a steady signal and holds each automatic face through changing pressure', () => {
  const model = buildDog(presetDog('pug'));
  const overlay = createExpressionOverlay(model);
  function pet(seconds, rub, expected) {
    overlay.update(seconds, 'idle', { rub });
    assert.equal(overlay.getActiveExpression(), expected);
  }
  try {
    pet(0, 0, 'normal');
    for (let i = 0; i < 20; i++) pet(.1, i % 2 ? .24 : .26, 'normal');
    pet(.24, .4, 'normal');
    pet(.01, .4, 'happy');
    pet(1, .8, 'happy');
    overlay.syncPalette();
    pet(1, 0, 'happy');
    pet(.99, .9, 'happy');
    pet(.02, .9, 'love');
    pet(2.95, 0, 'love');
    pet(.1, .45, 'love');
    pet(.2, .45, 'happy'); // The abandoned release must never be replayed.
    pet(2.99, 0, 'happy');
    pet(.02, 0, 'normal');
    pet(.5, .9, 'normal');
    overlay.update(0, 'sleep');
    assert.equal(overlay.getActiveExpression(), 'sleepy', 'explicit actions respond immediately');
    overlay.setMode('wink');
    assert.equal(overlay.getActiveExpression(), 'wink');
    overlay.setMode('love');
    assert.equal(overlay.getActiveExpression(), 'love');
  } finally {
    overlay.dispose();
    disposeDog(model);
  }
});

test('idle gestures share the face dwell and hold while explicit actions respond immediately', () => {
  for (const [model, dispose, signal, expected, action, face] of [
    [buildDog(presetDog('pug')), disposeDog, { activeAction: 'shake' }, 'wink', 'beg', 'teary'],
    [buildCat(presetCat('scottish')), disposeCat, { sniff: true }, 'surprised', 'bat', 'sparkle'],
  ]) {
    const overlay = createExpressionOverlay(model);
    try {
      overlay.update(.24, 'idle', signal);
      assert.equal(overlay.getActiveExpression(), 'normal');
      overlay.update(.01, 'idle', signal);
      assert.equal(overlay.getActiveExpression(), expected);
      overlay.update(2.99, 'idle', { rub: .9 });
      assert.equal(overlay.getActiveExpression(), expected);
      overlay.update(.02, 'idle', { rub: .9 });
      assert.equal(overlay.getActiveExpression(), 'love');
      overlay.update(0, action, signal);
      assert.equal(overlay.getActiveExpression(), face);
      overlay.setMode('shy');
      overlay.update(4, 'idle', signal);
      assert.equal(overlay.getActiveExpression(), 'shy');
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('automatic faces leave the eyelids exposed for expressive eye closures', () => {
  for (const [model, dispose, actions] of [
    [buildDog(presetDog('pug')), disposeDog, ['howl', 'sneeze', 'shakeoff', 'playdead']],
    [buildCat(presetCat('scottish')), disposeCat, ['stretch', 'groom', 'yawn', 'stalk']],
  ]) {
    const overlay = createExpressionOverlay(model);
    try {
      for (const action of actions) {
        overlay.update(0, 'run');
        assert(overlay.group.visible);
        overlay.update(0, action, { rub: .9 });
        assert.equal(overlay.group.visible, false, action);
      }
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('reduced motion freezes eye animation but still lets a held interaction settle', () => {
  const model = buildDog(presetDog('corgi'));
  const overlay = createExpressionOverlay(model);
  try {
    overlay.setReducedMotion(true);
    overlay.update(.3, 'idle', { nuzzle:true });
    assert.equal(overlay.getActiveExpression(), 'happy');
    overlay.update(2.9, 'idle');
    assert.equal(overlay.getActiveExpression(), 'happy');
    assert.equal(overlay.isAnimated(), false);
    overlay.update(.2, 'idle');
    assert.equal(overlay.getActiveExpression(), 'normal');
  } finally {
    overlay.dispose();
    disposeDog(model);
  }
});

test('a listening cat shows a short question cue only during automatic playback', () => {
  const model = buildCat(presetCat('scottish'));
  const overlay = createExpressionOverlay(model);
  const cue = overlay.group.getObjectByName('ExpressionEmote0');
  try {
    overlay.update(0, 'listen');
    assert(cue.visible);
    overlay.update(.86, 'listen');
    assert.equal(cue.visible, false);
    overlay.update(0, 'idle', { sniff: true });
    overlay.update(.3, 'idle', { sniff: true });
    assert.equal(overlay.getActiveExpression(), 'surprised');
    assert.equal(cue.visible, false);
    overlay.update(0, 'listen');
    assert(cue.visible);
    overlay.setMode('surprised');
    assert.equal(cue.visible, false);
    overlay.setReducedMotion(true);
    overlay.setMode('auto');
    assert.equal(cue.visible, false);
  } finally {
    overlay.dispose();
    disposeCat(model);
  }
});

test('short action cues reset between actions sharing a face, never on manual or reduced motion', () => {
  const model = buildDog(presetDog('corgi'));
  const overlay = createExpressionOverlay(model);
  const cue = overlay.group.getObjectByName('ExpressionEmote0');
  try {
    for (const anim of ['tilt', 'sniff', 'grab']) {
      overlay.update(.01, anim);
      assert(cue.visible);
      assert.equal(cue.position.y, .5);
      const { width, height } = cue.material.map.image;
      assert.deepEqual([width, height], [4, 5]);
      overlay.update(.21, anim);
      assert.equal(cue.position.y, 0);
      overlay.update(.65, anim);
      assert.equal(cue.visible, false);
      overlay.update(3, anim);
      assert.equal(cue.visible, false);
    }
    overlay.update(0, 'sleep');
    assert(cue.visible);
    overlay.update(1.51, 'sleep');
    assert.equal(cue.visible, false);
    overlay.update(1.7, 'sleep');
    assert(cue.visible);
    overlay.setMode('sleepy');
    assert.equal(cue.visible, false);
    overlay.setMode('auto');
    assert(cue.visible);
    overlay.setReducedMotion(true);
    for (const anim of ['tilt', 'grab', 'sleep']) {
      overlay.update(.01, anim);
      assert.equal(cue.visible, false);
      assert.equal(overlay.isAnimated(), false);
    }
  } finally {
    overlay.dispose();
    disposeDog(model);
  }
});

test('angry dogs narrow the eye itself on every face width, even under dark masks and wire brows', () => {
  for (const id of Object.keys(DOG_PRESETS)) for (const shape of ['narrow', 'standard', 'wide']) {
    const model = buildDog({ ...presetDog(id), head: shape });
    const overlay = createExpressionOverlay(model);
    const head = model.getObjectByName('Head');
    const { width, height, depth } = head.geometry.parameters;
    const front = (x, y) => parseRgb(head.material.map.image.pixels
      [Math.max(height, depth) + 3 + y][Math.max(width, depth) + 3 + x]);
    const eyes = () => {
      const [right, left] = JSON.parse(eyeSignature(overlay));
      return [right, left.map(row => row.reverse())];
    };
    try {
      overlay.update(0, 'bark');
      assert.equal(overlay.getActiveExpression(), 'angry');
      const open = eyes();
      overlay.setMode('normal');
      overlay.setMode('angry');
      assert.deepEqual(eyes(), open);
      overlay.update(overlay.nextFrameIn() + .001, 'idle');
      const squeezed = eyes();
      for (const [i, side] of ['R', 'L'].entries()) {
        const label = `${id} ${shape} ${side}`;
        const outer = i ? 5 : 0;
        const inner = i ? 4 : 1;
        const ink = open[i][0][0];
        const tone = luminance(parseRgb(ink));
        assert.ok(Math.abs(tone - luminance(front(outer, 1))) > .28, label + ' lost brow on fur');
        assert.ok(Math.abs(tone - luminance(front(outer, 2))) > .28, label + ' lost slant on eye white');
        for (const eye of [open[i], squeezed[i]]) {
          assert.equal(eye[1][1], ink, label + ' brow must extend into the eye white');
          assert.deepEqual(parseRgb(eye[1][3]), front(inner, 1), label + ' fur at upper inner corner');
          assert.equal(eye[2][3], ink, label + ' inner corner');
          assert.deepEqual(parseRgb(eye[2][2]), front(inner, 2), label + ' iris');
        }
        assert.notEqual(open[i][1][0], squeezed[i][1][0], label + ' missing squeeze');
      }
      overlay.update(overlay.nextFrameIn() + .001, 'idle');
      for (const side of ['L', 'R']) model.getObjectByName('Eyelid' + side).scale.y = 1;
      overlay.update(3.1, 'idle');
      assert.deepEqual(eyes(), squeezed, id + ' blinking should retain the angled brows');
    } finally {
      overlay.dispose();
      disposeDog(model);
    }
  }
});

test('angry dog brows follow repainted patches independently and retain bright split irises', () => {
  const dog = presetDog('dalmatian');
  const model = buildDog(dog);
  const overlay = createExpressionOverlay(model);
  try {
    overlay.setMode('angry');
    for (const face of ['1....2', '2....1']) {
      const colors = {
        ...dog, eyes: '#ffffff', leftEye: '#feec91', eyeMode: 'split',
        marks: { paint1: '#101010', paint2: '#f9f9f9' },
        markingMap: { face: ['......', face, '......', '......', '......'] },
      };
      assert.ok(repaint(model, colors, buildDog));
      overlay.syncPalette();
      const [right, left] = JSON.parse(eyeSignature(overlay));
      for (const [eye, col, iris] of [[right, 0, colors.eyes], [left.map(r => r.reverse()), 5, colors.leftEye]]) {
        const lightLine = luminance(parseRgb(eye[0][0])) > .5;
        assert.equal(lightLine, face[col] === '1');
        assert.deepEqual(parseRgb(eye[2][2]), parseRgb(iris));
        assert.ok(Math.abs(luminance(parseRgb(eye[2][1])) - luminance(parseRgb(iris))) > .3);
      }
    }
  } finally {
    overlay.dispose();
    disposeDog(model);
  }
});

test('angry cats keep both stepped brows through blinks and only squeeze briefly', () => {
  for (const [kind, make, preset, dispose] of [
    ['cat',buildCat,presetCat('orange-tabby'),disposeCat],
    ['dog',buildDog,presetDog('corgi'),disposeDog],
  ]) {
    const model = make(preset);
    const overlay = createExpressionOverlay(model,{petKind:kind});
    try {
      overlay.setMode('angry');
      const open = eyeSignature(overlay);
      assert.equal(overlay.nextFrameIn(),kind === 'cat' ? 3.74 : 3.5);
      model.getObjectByName(kind === 'cat' ? 'Eyelids' : 'EyelidR').scale.y = 1;
      overlay.update(.75,'idle');
      if (kind === 'dog') {
        assert.equal(eyeSignature(overlay),open);
        overlay.update(2.4,'idle');
        assert.notEqual(eyeSignature(overlay),open);
        continue;
      }
      assert.equal(eyeSignature(overlay),open);
      overlay.update(2.98,'idle');
      assert.equal(eyeSignature(overlay),open);
      overlay.update(.02,'idle');
      const narrowed = eyeSignature(overlay);
      assert.notEqual(narrowed,open);
      const original = JSON.parse(open);
      JSON.parse(narrowed).forEach((rows,i) => assert.deepEqual(rows[0],original[i][0]));
      assert.ok(overlay.nextFrameIn()<.17);
      overlay.update(.16,'idle');
      assert.equal(eyeSignature(overlay),open);
      overlay.setMode('auto');
      overlay.update(0,'arch');
      assert.equal(overlay.getActiveExpression(),'normal');
    } finally {
      overlay.dispose();
      dispose(model);
    }
  }
});

test('a cat scowl keeps both irises, presses ears back for one render and leaves the rig untouched', () => {
  for (const id of Object.keys(CAT_PRESETS)) {
    const model = buildCat(presetCat(id));
    const overlay = createExpressionOverlay(model,{petKind:'cat'});
    const ears = ['EarR','EarL'].map(name=>model.getObjectByName(name));
    const head = model.getObjectByName('HeadRig');
    const rest = ears.map(ear=>ear.quaternion.clone());
    const checkRest = () => ears.forEach((ear,i)=>assert.ok(ear.quaternion.equals(rest[i]),id+' leaked ear pose'));
    try {
      overlay.setMode('angry');
      const [right,left] = JSON.parse(eyeSignature(overlay));
      for (const rows of [right,left.map(row=>[...row].reverse())]) {
        const ink = rows[0][0];
        assert.equal(rows[0][1],ink,id+' outer brow');
        assert.equal(rows[1][2],ink,id+' middle step');
        assert.equal(rows[2][3],ink,id+' inner corner');
        assert.notEqual(rows[2][0],ink,id+' missing iris');
        assert.notEqual(rows[2][0],rows[2][2],id+' missing pupil');
      }
      checkRest();
      const original = head.quaternion.clone();
      assert.throws(()=>overlay.withPose(()=>{
        ears.forEach((ear,i)=>assert.ok(ear.quaternion.angleTo(rest[i])>.35,id+' upright ear'));
        assert.ok(head.quaternion.equals(original));
        throw new Error('simulated render error');
      }),/simulated render error/);
      checkRest();
      // The baked ear fold takes over when the head turns upside down.
      head.rotateZ(Math.PI);
      overlay.update(0,'roll');
      overlay.withPose(checkRest);
      head.quaternion.copy(original);
      overlay.setMode('normal');
      overlay.withPose(checkRest);
    } finally {
      overlay.dispose();
      disposeCat(model);
    }
  }
});

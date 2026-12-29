import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PRESETS as DOG_PRESETS,
  SHAPE_OPTIONS as DOG_SHAPE_OPTIONS,
  COAT_OPTIONS as DOG_COAT_OPTIONS,
  ANIMATION_OPTIONS as DOG_ANIMATION_OPTIONS,
  MARK_REGIONS,
  MARK_SWATCHES,
  presetDog,
  randomDog,
  selectOption,
  usesTrim,
  normalizeDog,
  readDogJSON,
  buildDog,
  disposeDog,
  shoulderHeightCm,
  encodeDogGLB,
  exportDogGLB,
  buildDogAnimations,
  createViewport as createDogViewport,
  createPlayer as createDogPlayer,
  gridSize,
  nativeMap,
  icon as dogIcon,
} from '@entropydrop/voxel-pet/dog';
import {
  PRESETS as CAT_PRESETS,
  SHAPE_OPTIONS as CAT_SHAPE_OPTIONS,
  COAT_OPTIONS as CAT_COAT_OPTIONS,
  ANIMATION_OPTIONS as CAT_ANIMATION_OPTIONS,
  presetCat,
  randomCat,
  distinctColors,
  normalizeCat,
  readCatJSON,
  buildCat,
  disposeCat,
  buildCatAnimations,
  encodeCatGLB,
  createViewport as createCatViewport,
  createPlayer as createCatPlayer,
  icon as catIcon,
} from '@entropydrop/voxel-pet/cat';
import {
  createWorkshop,
  EXPRESSION_OPTIONS,
  resolveAutoExpression,
  STAGE_STYLES,
  requestDownload,
  icon as workshopDogIcon,
  catIcon as workshopCatIcon,
  expressionIcon,
} from '@entropydrop/voxel-pet/workshop';
import {
  fitDog,
  faceFrame,
  applyCoat,
  swapTemplate,
  keepDetails,
  readDogConfig,
  buildPhotoDog,
  exportGlb,
} from '@entropydrop/voxel-pet/photo';
import { loadDog, saveDog } from '../src/config.js';
import { repaint } from '../src/voxel.js';

// Minimal valid 1x1 PNG for GLTFExporter texture encoding in Node tests.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64',
);

function installMockCanvas() {
  class MockCanvas {
    constructor() {
      this.width = 0;
      this.height = 0;
      this.pixels = [];
      const pixels = this.pixels;
      this._ctx = {
        fillStyle: '',
        createRadialGradient: () => ({ addColorStop() {} }),
        translate() {},
        scale() {},
        drawImage(src, sx, sy, sw, sh, dx, dy) {
          if (dx === undefined) {
            // 5-arg form: drawImage(src, dx, dy, dw, dh) used by GLTFExporter
            if (Array.isArray(src?.pixels)) {
              pixels.length = 0;
              for (let j = 0; j < src.pixels.length; j++) {
                if (src.pixels[j]) pixels[j] = [...src.pixels[j]];
              }
            }
            return;
          }
          for (let j = 0; j < sh; j++) {
            for (let i = 0; i < sw; i++) {
              const value = src?.pixels?.[sy + j]?.[sx + i];
              if (value !== undefined) (pixels[dy + j] ??= [])[dx + i] = value;
            }
          }
        },
        fillRect(x, y, w = 1, h = 1) {
          for (let j = y; j < y + h; j++) {
            for (let i = x; i < x + w; i++) {
              (pixels[j] ??= [])[i] = this.fillStyle;
            }
          }
        },
      };
    }
    getContext() {
      return this._ctx;
    }
    toBlob(cb) {
      // Encode deterministic canvas signature in a PNG-like blob so GLB tests can
      // inspect both glTF structure and texture differences.
      const payload = Buffer.concat([TINY_PNG, Buffer.from(JSON.stringify(this.pixels))]);
      cb(new Blob([payload], { type: 'image/png' }));
    }
    toDataURL() {
      const payload = Buffer.concat([TINY_PNG, Buffer.from(JSON.stringify(this.pixels))]);
      return `data:image/png;base64,${payload.toString('base64')}`;
    }
  }
  globalThis.HTMLCanvasElement = MockCanvas;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return new MockCanvas();
    },
  };
  if (typeof globalThis.FileReader === 'undefined') {
    globalThis.FileReader = class MockFileReader {
      readAsArrayBuffer(blob) {
        blob.arrayBuffer().then((buf) => {
          this.result = buf;
          this.onloadend?.();
        });
      }
      readAsDataURL(blob) {
        blob.arrayBuffer().then((buf) => {
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
          this.onloadend?.();
        });
      }
    };
  }
}

installMockCanvas();

function pixel(model, name, side, x, y) {
  const { width, height, pixels } = model.getObjectByName(name).material.map.image;
  return pixels[(Math.floor(side / 3) * height) / 2 + 1 + y][((side % 3) * width) / 3 + 1 + x];
}

function parseGlbJson(buffer) {
  const view = new DataView(buffer);
  assert.equal(view.getUint32(0, true), 0x46546c67, 'GLB magic must be glTF');
  assert.equal(view.getUint32(4, true), 2, 'GLB version must be 2');
  const jsonLength = view.getUint32(12, true);
  assert.equal(view.getUint32(16, true), 0x4e4f534a, 'first chunk must be JSON');
  const jsonText = Buffer.from(buffer, 20, jsonLength).toString('utf8');
  return JSON.parse(jsonText);
}

test('package exports are completely DOM-free on import and expose all required APIs', () => {
  const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
  const check = `
    delete globalThis.document;
    delete globalThis.window;
    const dog = await import('@entropydrop/voxel-pet/dog');
    const cat = await import('@entropydrop/voxel-pet/cat');
    const workshop = await import('@entropydrop/voxel-pet/workshop');
    const photo = await import('@entropydrop/voxel-pet/photo');
    if (Object.keys(dog.PRESETS).length !== 24) throw new Error('dog presets');
    if (Object.keys(cat.PRESETS).length !== 12) throw new Error('cat presets');
    if (workshop.EXPRESSION_OPTIONS.length !== 14) throw new Error('expressions');
    if (typeof photo.fitDog !== 'function') throw new Error('photo fitDog');
    console.log('DOM_FREE_OK');
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', check], {
    cwd: pkgRoot,
    encoding: 'utf8',
  });
  assert.match(out, /DOM_FREE_OK/);

  assert.equal(Object.keys(DOG_PRESETS).length, 24);
  assert.equal(DOG_SHAPE_OPTIONS.length, 5);
  assert.equal(DOG_COAT_OPTIONS.length, 11);
  assert.equal(DOG_ANIMATION_OPTIONS.length, 27);
  assert.equal(typeof presetDog, 'function');
  assert.equal(typeof randomDog, 'function');
  assert.equal(typeof selectOption, 'function');
  assert.equal(typeof usesTrim, 'function');
  assert.equal(typeof normalizeDog, 'function');
  assert.equal(typeof readDogJSON, 'function');
  assert.equal(typeof buildDog, 'function');
  assert.equal(typeof disposeDog, 'function');
  assert.equal(typeof shoulderHeightCm, 'function');
  assert.equal(typeof encodeDogGLB, 'function');
  assert.equal(typeof exportDogGLB, 'function');
  assert.equal(typeof buildDogAnimations, 'function');
  assert.equal(typeof createDogViewport, 'function');
  assert.equal(typeof createDogPlayer, 'function');
  assert.ok(dogIcon('paw').startsWith('<svg'));

  assert.equal(Object.keys(CAT_PRESETS).length, 12);
  assert.deepEqual(CAT_SHAPE_OPTIONS.map(group => group.key), ['face', 'head', 'cheeks', 'muzzle', 'ears', 'body', 'tail']);
  assert.deepEqual(CAT_COAT_OPTIONS.map(group => group.key), ['coat', 'accent', 'pattern', 'eyes', 'nose', 'accessory', 'accessoryColor']);
  assert.equal(CAT_ANIMATION_OPTIONS.length, 17);
  assert.equal(typeof presetCat, 'function');
  assert.equal(typeof randomCat, 'function');
  assert.equal(typeof distinctColors, 'function');
  assert.equal(typeof normalizeCat, 'function');
  assert.equal(typeof readCatJSON, 'function');
  assert.equal(typeof buildCat, 'function');
  assert.equal(typeof disposeCat, 'function');
  assert.equal(typeof buildCatAnimations, 'function');
  assert.equal(typeof encodeCatGLB, 'function');
  assert.equal(typeof createCatViewport, 'function');
  assert.equal(typeof createCatPlayer, 'function');
  assert.ok(catIcon('cat').startsWith('<svg'));

  assert.equal(typeof createWorkshop, 'function');
  assert.equal(EXPRESSION_OPTIONS.length, 14);
  assert.equal(typeof resolveAutoExpression, 'function');
  assert.deepEqual(Object.keys(STAGE_STYLES).sort(), ['dark', 'light', 'teal']);
  assert.equal(typeof requestDownload, 'function');
  assert.equal(workshopDogIcon, dogIcon);
  assert.equal(workshopCatIcon, catIcon);
  assert.ok(expressionIcon('happy').startsWith('<svg'));

  assert.equal(typeof fitDog, 'function');
  assert.equal(typeof faceFrame, 'function');
  assert.equal(typeof applyCoat, 'function');
  assert.equal(typeof swapTemplate, 'function');
  assert.equal(typeof keepDetails, 'function');
  assert.equal(typeof readDogConfig, 'function');
  assert.equal(typeof buildPhotoDog, 'function');
  assert.equal(typeof exportGlb, 'function');

  // Verify cat JSON sanitization helper.
  assert.equal(readCatJSON('bad'), null);
  assert.deepEqual(readCatJSON('{"preset":"siamese","coat":"#AABBCC","bodyScale":115,"legScale":999}'), {
    ...presetCat('siamese'),
    coat: '#aabbcc',
    bodyScale: 115,
  });
  assert.deepEqual(normalizeCat({ preset: 'white-odd', eyes: 'odd' }), presetCat('white-odd'));
  const cat = presetCat('siamese');
  assert.deepEqual(normalizeCat({ preset: 'siamese', head: 'huge', cheeks: -1, nose: 'odd' }), cat);
  assert.deepEqual(readCatJSON('{"preset":"siamese","head":"wide","cheeks":"full","nose":"#A35F56"}'),
    { ...cat, head: 'wide', cheeks: 'full', nose: '#a35f56' });
});

test('marks and markingMap sanitize, persist, migrate dense maps, and never mutate presets', () => {
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
    },
  });

  // Synthetic legacy design without a pixel map.
  const shibaFixture = { ...presetDog('shiba'), marks: { brows: '#c2711e', chest: '#fafafa' } };
  const loadedShiba = readDogJSON(JSON.stringify(shibaFixture));
  assert.equal(loadedShiba.preset, 'shiba');
  assert.deepEqual(loadedShiba.marks, shibaFixture.marks);
  saveDog(loadedShiba);
  assert.deepEqual(loadDog(), loadedShiba);

  // Unknown mark keys and invalid hex strings are stripped; valid ones are lowercased.
  const dirty = {
    ...presetDog('aussie'),
    marks: {
      brows: '#DE8833',
      paint1: '#12AB34',
      tag: '#AA44FF',
      unknownRegion: '#ffffff',
      blaze: 'not-a-hex',
      chest: ['#ffffff'],
    },
  };
  const cleaned = normalizeDog(dirty);
  assert.deepEqual(cleaned.marks, {
    brows: '#de8833',
    paint1: '#12ab34',
    tag: '#aa44ff',
  });

  // Empty or completely invalid marks omit the marks field cleanly.
  assert.deepEqual(normalizeDog({ ...presetDog('corgi'), marks: {} }), presetDog('corgi'));
  assert.deepEqual(normalizeDog({ ...presetDog('corgi'), marks: { invalid: '#112233' } }), presetDog('corgi'));
  assert.deepEqual(normalizeDog({ ...presetDog('corgi'), marks: null }), presetDog('corgi'));

  // Native markingMap round-trips and deep-clones rows.
  const nativeDog = {
    ...presetDog('shiba'),
    marks: { brows: '#decbb7', paint1: '#38ff29', bridge: '#6b605c' },
    markingMap: {
      face: ['1CCFCC', 'CBCFBC', '..CF..', 'CC..CC', 'CC..CC'],
      bib: Array(4).fill('CCHHCC'),
      snout: ['CGC', 'C.C'],
      lips: ['1..', '.1.'],
      shoeR: ['CC', 'KK', 'PP'],
      shoeL: ['CC', 'KK', 'PP'],
    },
  };
  const roundTripped = readDogJSON(JSON.stringify(nativeDog));
  assert.deepEqual(roundTripped, nativeDog);
  roundTripped.markingMap.face[0] = '......';
  assert.notEqual(roundTripped.markingMap.face[0], nativeDog.markingMap.face[0]);

  // Dense 12x10 legacy markingMap downsamples to native grid on load.
  const denseDog = {
    ...presetDog('shiba'),
    muzzle: 'regular',
    marks: { paint1: '#38ff29', brows: '#dd8531', blaze: '#f7f6f2' },
    markingMap: {
      face: [
        '1CCCCFFCCCCC', 'CCCCCFFCCCCC', 'CCCCCFFCCCCC', 'CCBCCCFCCBCC',
        '....CCFC....', '....CCFC....', 'CCCCCCCCCCCC', 'CCCCCCCCCCCC',
        'CCCCCCCCCCCC', 'CCCCCCCCCCCC',
      ],
      bib: Array(8).fill('CCCCHHHHCCCC'),
      lips: ['.11.....', '........', '...11...', '...11...'],
      snout: Array(4).fill('CCGGCC'),
      shoeR: Array(6).fill('PPPP'),
    },
  };
  const migrated = normalizeDog(denseDog);
  assert.deepEqual(migrated.markingMap.face, ['1CCFCC', 'CBCFBC', '..CF..', 'CC..CC', 'CC..CC']);
  assert.deepEqual(migrated.markingMap.bib, Array(4).fill('CCHHCC'));
  assert.deepEqual(migrated.markingMap.lips, ['1..', '.1.']);
  assert.deepEqual(migrated.markingMap.snout, ['CGC', 'CGC', 'C.C']);
  assert.deepEqual(migrated.markingMap.shoeR, ['PP', 'PP', 'PP']);

  // Invalid markingMaps are ignored cleanly.
  for (const badMap of [
    null,
    [],
    {},
    { face: ['short'] },
    { face: Array(5).fill('??????') },
    { bib: Array(4).fill('CCHHCC') },
  ]) {
    const out = normalizeDog({ ...presetDog('corgi'), markingMap: badMap });
    assert.equal(Object.hasOwn(out, 'markingMap'), false);
  }

  // selectOption preserves marks & markingMap without mutating input or PRESETS,
  // and reprojects snout/lips grids when muzzle length changes.
  const presetSnapshot = structuredClone(DOG_PRESETS.shiba);
  const before = structuredClone(nativeDog);
  const withSplitEyes = selectOption(nativeDog, 'eyeMode', 'split');
  assert.deepEqual(withSplitEyes.marks, nativeDog.marks);
  assert.deepEqual(withSplitEyes.markingMap, nativeDog.markingMap);
  withSplitEyes.marks.brows = '#000000';
  withSplitEyes.markingMap.face[0] = 'CCCCCC';
  assert.deepEqual(nativeDog, before);

  const longMuzzle = selectOption(nativeDog, 'muzzle', 'long');
  assert.equal(longMuzzle.muzzle, 'long');
  assert.deepEqual(gridSize(longMuzzle, 'snout'), [3, 4]);
  assert.equal(longMuzzle.markingMap.snout.length, 4);
  assert.equal(longMuzzle.markingMap.snout[0].length, 3);
  const flatMuzzle = selectOption(longMuzzle, 'muzzle', 'flat');
  assert.deepEqual(gridSize(flatMuzzle, 'snout'), [4, 1]);
  assert.equal(flatMuzzle.markingMap.snout.length, 1);
  assert.equal(flatMuzzle.markingMap.snout[0].length, 4);
  assert.equal(flatMuzzle.markingMap.lips[0].length, 4);
  assert.deepEqual(DOG_PRESETS.shiba, presetSnapshot);

  // Calling selectOption on a plain preset dog never injects marks/markingMap keys.
  const plainNext = selectOption(presetDog('corgi'), 'coat', '#222328');
  assert.equal(Object.hasOwn(plainNext, 'marks'), false);
  assert.equal(Object.hasOwn(plainNext, 'markingMap'), false);
  assert.ok(Object.keys(MARK_REGIONS).length === 24);
  assert.ok(Object.keys(MARK_SWATCHES).length === 21);
});

test('buildDog natively renders marks and markingMap while protecting eyes, nose, mouth, and gutters', () => {
  const base = { ...presetDog('shiba'), accessory: 'collar', eyeMode: 'split', eyes: '#5a361e', leftEye: '#3b87d9' };
  const marked = {
    ...base,
    marks: {
      brows: '#ffaa22',
      blaze: '#f4f6f8',
      patchL: '#2244aa',
      cheeks: '#eecc99',
      muzzleFur: '#f5efe6',
      chest: '#e8edf2',
      ankles: '#cc8844',
      paws: '#ffffff',
      earFur: '#332211',
      innerEar: '#dd99aa',
      chin: '#dddddd',
      tag: '#44dd88',
      paint1: '#36d9ba',
      paint2: '#dc1744',
    },
    markingMap: {
      face: ['11FF22', '1BFFB2', '..FF..', 'QQ..QQ', 'MM..MM'],
      bib: Array(4).fill('11HH22'),
      snout: ['111', '1.1'],
      lips: ['1.2', '122'],
      shoeR: ['CC', 'KK', '11'],
      shoeL: ['CC', 'KK', '22'],
    },
  };

  const plainModel = buildDog(base);
  const markedModel = buildDog(marked);
  try {
    // Node hierarchy, geometry, and texture dimensions remain identical.
    let count = 0;
    plainModel.traverse(() => count++);
    markedModel.traverse((node) => {
      count--;
      const ref = plainModel.getObjectByName(node.name);
      assert.ok(ref, `unexpected node ${node.name}`);
      if (!node.isMesh) return;
      assert.equal(node.material.map.image.width, ref.material.map.image.width);
      assert.equal(node.material.map.image.height, ref.material.map.image.height);
    });
    assert.equal(count, 0);

    // Eyes (sclera + both split irises) and nose are strictly protected.
    assert.equal(pixel(markedModel, 'Head', 4, 0, 2), '#ffffff');
    assert.equal(pixel(markedModel, 'Head', 4, 5, 2), '#ffffff');
    assert.equal(pixel(markedModel, 'Head', 4, 1, 2), '#5a361e');
    assert.equal(pixel(markedModel, 'Head', 4, 4, 2), '#3b87d9');
    assert.equal(pixel(markedModel, 'Upper muzzle', 4, 1, 0), base.nose);
    assert.equal(pixel(markedModel, 'Nose', 4, 0, 0), base.nose);
    assert.equal(pixel(markedModel, 'Upper muzzle', 3, 1, 0), '#3f161d');
    assert.equal(pixel(markedModel, 'Mouth throat', 4, 0, 0), '#341116');

    // Collar tag takes exact marks.tag color.
    assert.equal(pixel(markedModel, 'Collar tag', 4, 0, 0), '#44dd88');

    // Painted cells visibly differ from the unmarked model and respect L/R asymmetry.
    assert.notEqual(pixel(markedModel, 'Head', 4, 0, 0), pixel(plainModel, 'Head', 4, 0, 0));
    assert.notEqual(pixel(markedModel, 'Head', 4, 5, 0), pixel(plainModel, 'Head', 4, 5, 0));
    assert.notEqual(pixel(markedModel, 'Head', 4, 0, 0), pixel(markedModel, 'Head', 4, 5, 0));
    assert.notEqual(pixel(markedModel, 'Front leg R', 4, 0, 2), pixel(markedModel, 'Front leg L', 4, 0, 2));
    assert.notEqual(pixel(markedModel, 'Upper muzzle', 4, 0, 0), pixel(markedModel, 'Upper muzzle', 4, 2, 0));

    // Atlas 1px gutters replicate edge texels cleanly.
    const headImg = markedModel.getObjectByName('Head').material.map.image;
    const ox = headImg.width / 3 + 1;
    const oy = headImg.height / 2 + 1;
    assert.equal(headImg.pixels[oy][ox], headImg.pixels[oy - 1][ox]);
    assert.equal(headImg.pixels[oy][ox + 5], headImg.pixels[oy][ox + 6]);

    // Live repaint handles adding, updating, no-op, and removing marks/markingMap in-place.
    const headMesh = plainModel.getObjectByName('Head');
    const origGeo = headMesh.geometry;
    const origMat = headMesh.material;
    const origMap = headMesh.material.map;

    assert.equal(repaint(plainModel, marked, buildDog), true);
    assert.equal(headMesh.geometry, origGeo);
    assert.equal(headMesh.material, origMat);
    assert.equal(headMesh.material.map, origMap);
    assert.deepEqual(headMesh.material.map.image.pixels, markedModel.getObjectByName('Head').material.map.image.pixels);

    // Identical cloned options do not unnecessarily re-upload textures.
    const versionAfterMark = origMap.version;
    assert.equal(repaint(plainModel, structuredClone(marked), buildDog), true);
    assert.equal(origMap.version, versionAfterMark);

    // Removing marks & markingMap restores the exact unmarked preset pixels in-place.
    const freshPlain = buildDog(base);
    try {
      assert.equal(repaint(plainModel, base, buildDog), true);
      assert.equal(origMap.version, versionAfterMark + 1);
      assert.deepEqual(headMesh.material.map.image.pixels, freshPlain.getObjectByName('Head').material.map.image.pixels);
      assert.equal(Object.hasOwn(plainModel.userData, 'marks'), false);
      assert.equal(Object.hasOwn(plainModel.userData, 'markingMap'), false);
    } finally {
      disposeDog(freshPlain);
    }
  } finally {
    disposeDog(plainModel);
    disposeDog(markedModel);
  }
});

test('GLB exporters produce valid glTF 2.0 binaries for marked dogs and cats', async () => {
  const plainDog = presetDog('shiba');
  const markedDog = {
    ...plainDog,
    marks: { brows: '#decbb7', paint1: '#36d9ba' },
    markingMap: nativeMap({ face: ['1CCCCC', 'CBCCBC', '......', 'CCCCCC', 'CCCCCC'] }, plainDog),
  };

  const plainGlb = await exportDogGLB(plainDog);
  const markedGlb = await exportDogGLB(markedDog);
  assert.ok(plainGlb instanceof ArrayBuffer && plainGlb.byteLength > 1000);
  assert.ok(markedGlb instanceof ArrayBuffer && markedGlb.byteLength > 1000);

  const plainGltf = parseGlbJson(plainGlb);
  const markedGltf = parseGlbJson(markedGlb);
  for (const gltf of [plainGltf, markedGltf]) {
    assert.equal(gltf.animations.length, 26);
    assert.ok(gltf.animations.some(a => a.name === 'JumpHug'));
  }
  assert.notEqual(
    Buffer.from(plainGlb).equals(Buffer.from(markedGlb)),
    true,
    'marked dog GLB must carry the localized coat textures',
  );

  // encodeDogGLB also works directly on a built marked model.
  const model = buildDog(markedDog);
  try {
    const directGlb = await encodeDogGLB(model, { studioUnits: true });
    assert.equal(parseGlbJson(directGlb).animations.length, 26);
  } finally {
    disposeDog(model);
  }

  // encodeCatGLB works with both a cat config object and a built cat model.
  const cat = presetCat('calico');
  const catGlb = await encodeCatGLB(cat);
  assert.ok(catGlb instanceof ArrayBuffer && catGlb.byteLength > 1000);
  const catMotions = parseGlbJson(catGlb).animations.map(clip => clip.name);
  assert.equal(catMotions.length, CAT_ANIMATION_OPTIONS.length - 1);
  assert.ok(catMotions.includes('Shake') && catMotions.includes('Bat'));

  const catModel = buildCat(cat);
  try {
    const catModelGlb = await encodeCatGLB(catModel);
    assert.deepEqual(parseGlbJson(catModelGlb).animations.map(clip => clip.name), catMotions);
  } finally {
    disposeCat(catModel);
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { createHash } = require('node:crypto');
const path = require('node:path');

const compiled = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/pages/terrainLab/skyweaveInterchange.ts')],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  external: ['three'],
}).outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', 'require', compiled)(mod, mod.exports, name => (name === 'three' ? {} : require(name)));
const {
  generateSkyweaveInterchange: generate,
  planSkyweaveRoads,
  planSkyweaveSpans,
  skyweaveTerrainHeight,
  encodeSpaceMaterialId,
  WEAVE_DEFAULTS,
  WEAVE_MODE,
  WEAVE_CONSTANTS,
  SKYWEAVE_WORLD_X,
  SKYWEAVE_WORLD_Z,
  wrapSkyweaveX,
  wrapSkyweaveZ,
} = mod.exports;

// These fixtures target the original planar coordinates. Test the Space topology separately below.
const cfg = { ...WEAVE_DEFAULTS, weaveWrap: false, sizeX: 192, sizeY: 192, sizeZ: 192, offsetX: 0, offsetZ: 0, yCutoff: 192, seed: 42 };
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const REGION = [-1300, 1300, -1300, 1300];
const roads = planSkyweaveRoads(cfg, ...REGION);

test('emits coarse buildings, micro-voxel trees and exact Space material encodings', () => {
  const offsetX = -40, offsetZ = 24;
  const world = generate({ ...cfg, offsetX, offsetZ });
  const pavilion = world.buildings.find(b => b.family === 7);
  assert.ok(pavilion, 'the crop intersects a garden pavilion');
  const seen = new Set();
  const transparency = new Set();
  const emission = new Set();
  let micro = 0;
  let microTranslucent = 0;
  let timberFins = 0, glazedWalls = 0, bark = 0, leafSprays = 0;
  const barkColors = new Set([0x514035, 0x674d39, 0x86654a]);
  const leafColors = new Set([0x416a35, 0x527337, 0xb7767c, 0xb47731, 0x335e47]);
  for (const v of world.voxels) {
    assert.ok(v.sizeX === 1 || v.sizeX === 0.125);
    assert.equal(v.sizeY, v.sizeX);
    assert.equal(v.sizeZ, v.sizeX);
    if (v.sizeX < 1) {
      micro++;
      if (v.material === 'translucent') microTranslucent++;
    }
    if (barkColors.has(v.color)) { assert.equal(v.sizeX, 0.125); bark++; }
    if (leafColors.has(v.color)) { assert.equal(v.sizeX, 0.125); leafSprays++; }
    assert.ok(v.sizeX === 0.125 || v.color !== 0x5a4330, 'no coarse trunk blocks');
    if (v.y >= pavilion.base + 2 && v.y < pavilion.base + pavilion.height - 1
      && Math.abs(v.x + offsetX - pavilion.x) <= pavilion.radius + 1
      && Math.abs(v.z + offsetZ - pavilion.z) <= pavilion.radius + 1) {
      if (v.sizeX < 1 && v.color === 0xb18b64) timberFins++;
      if (v.sizeX === 1 && v.color === 0x214059) glazedWalls++;
    }
    if (v.material === 'normal') {
      assert.equal(v.materialId, 0);
      assert.equal(v.transparency + v.emission + v.intensity, 0);
    } else if (v.material === 'translucent') {
      assert.ok(Number.isInteger(v.transparency) && v.transparency >= 1 && v.transparency <= 100);
      assert.equal(v.materialId, v.transparency + 1);
      assert.equal(v.materialId, encodeSpaceMaterialId('translucent', v.transparency));
      transparency.add(v.transparency);
    } else {
      assert.equal(v.material, 'emissive');
      assert.ok(Number.isInteger(v.emission) && v.emission >= 1 && v.emission <= 100);
      assert.equal(v.materialId, v.emission + 101);
      assert.equal(v.intensity, v.emission / 50);
      emission.add(v.emission);
    }
    const key = `${v.x}:${v.y}:${v.z}:${v.sizeX}`;
    assert.ok(!seen.has(key), `duplicate voxel ${key}`);
    seen.add(key);
  }
  assert.ok(micro > 20000, `fine 0.125 m detail (sloped ramps, barriers, rails, paint) is present (${micro})`);
  assert.ok(microTranslucent > 200, `fine 0.125 m translucent glass barriers/balustrades present (${microTranslucent})`);
  assert.ok(timberFins > 20 && glazedWalls > 20, `pavilion has fine fins (${timberFins}) and coarse glazing (${glazedWalls})`);
  assert.ok(bark > 20 && leafSprays > 20, 'trees have micro-voxel branches and foliage');
  assert.ok(transparency.size >= 3, `several transparency levels (${[...transparency]})`);
  assert.ok(emission.size >= 4, `several glow levels (${[...emission]})`);
});

test('generation is deterministic and crop-independent: overlapping crops tile seamlessly', () => {
  const a = generate({ ...cfg, sizeX: 176, sizeZ: 176, offsetX: 0, offsetZ: 0 });
  const b = generate({ ...cfg, sizeX: 176, sizeZ: 176, offsetX: 96, offsetZ: 64 });
  const again = generate({ ...cfg, sizeX: 176, sizeZ: 176, offsetX: 0, offsetZ: 0 });
  assert.equal(digest(a.voxels.slice(0, 20000)), digest(again.voxels.slice(0, 20000)));
  // World-space keys for the overlap, ignoring a 2 m border where face culling sees the crop edge.
  const keys = (res, ox, oz) => {
    const out = new Set();
    for (const v of res.voxels) {
      const wx = v.x + ox, wz = v.z + oz;
      if (wx < 8 + 2 || wx > 88 - 2 || wz < -24 + 2 || wz > 88 - 2) continue;
      out.add(`${wx}|${v.y}|${wz}|${v.sizeX}|${v.color}|${v.materialId}`);
    }
    return out;
  };
  const ka = keys(a, 0, 0), kb = keys(b, 96, 64);
  assert.ok(ka.size > 20000, `overlap contains detail (${ka.size})`);
  let missing = 0;
  for (const k of ka) if (!kb.has(k)) missing++;
  for (const k of kb) if (!ka.has(k)) missing++;
  assert.equal(missing, 0, `${missing} voxels differ between overlapping crops`);
});

test('zebra paint and stop lines replace the road surface at intersection approaches', () => {
  const offsetX = 119, offsetZ = -37;
  const world = generate({ ...cfg, offsetX, offsetZ, sizeX: 40, sizeZ: 40, yCutoff: 28 });
  const segments = world.decks.filter(d => d.kind === 'art').flatMap(d => {
    const end = d.pts.at(-1).s;
    return d.pts.slice(0, -1).flatMap((p, i) => {
      const q = d.pts[i + 1];
      const approach = Math.min(p.s, end - p.s, q.s, end - q.s);
      return approach >= 9 && approach <= 16 ? [[p, q, end]] : [];
    });
  });
  let flat = 0, sloping = 0, stop = 0;
  for (const v of world.voxels) {
    const zebra = v.color === 0xe9ede8;
    if (!zebra && v.color !== 0xeef0ea) continue;
    assert.equal(v.sizeY, 0.125);
    const wx = v.x + offsetX, wz = v.z + offsetZ;
    const top = v.y + v.sizeY;
    const candidateTops = [];
    for (const [p, q, end] of segments) {
      const dx = q.x - p.x, dz = q.z - p.z;
      const len = Math.hypot(dx, dz);
      const t = ((wx - p.x) * dx + (wz - p.z) * dz) / (len * len);
      const lateral = ((wz - p.z) * dx - (wx - p.x) * dz) / len;
      if (t < -0.04 || t > 1.04) continue;
      const tc = Math.min(1, Math.max(0, t));
      const s = p.s + (q.s - p.s) * tc;
      const approach = Math.min(s, end - s);
      if (zebra) {
        if (approach < 10.5 || approach > 14.2 || Math.abs(lateral) > 6.5) continue;
      } else {
        const inbound = s <= end / 2 ? -lateral : lateral;
        if (approach < 15.2 || approach >= 15.575 || inbound < 0.6 || inbound > 6.6) continue;
      }
      const h = p.h + (q.h - p.h) * tc;
      const base = Math.floor(h);
      const rise = Math.round(Math.max(0, h - base - 0.58) * (8 / 0.42));
      candidateTops.push(base + 1 + rise / 8);
    }
    if (!zebra && !candidateTops.some(h => Math.abs(top - h) <= 0.125)) continue;
    assert.ok(candidateTops.includes(top), `paint top must match the avenue surface at ${wx}, ${wz}`);
    if (!zebra) stop++;
    else if (Number.isInteger(top)) flat++;
    else sloping++;
  }
  assert.ok(flat > 100 && sloping > 100, `flush paint on flat (${flat}) and sloped (${sloping}) pavement`);
  assert.ok(stop > 50, `flush stop-line paint (${stop})`);
});

test('center, lane and edge lines sit flush on flat sections of all four road classes', () => {
  const offsetX = -18, offsetZ = 25;
  const world = generate({ ...cfg, offsetX, offsetZ, sizeX: 112, sizeZ: 112, yCutoff: 64 });
  const white = 0xeef0ea, yellow = 0xe8c547;
  const bands = {
    exp: [[1.45, yellow], [5.3, white], [9, white]],
    ramp: [[2.55, white]],
    art: [[0.25, yellow], [3.5, white]],
    lane: [[0, yellow]],
  };
  const observed = new Map();
  const segments = [];
  for (const d of world.decks) {
    const height = h => d.kind === 'art'
      ? Math.floor(h) * 8 + Math.round(Math.max(0, h % 1 - 0.58) * 8 / 0.42)
      : Math.round(h * 8);
    for (let k = 0; k + 1 < d.pts.length; k++) {
      const p = d.pts[k], q = d.pts[k + 1];
      if (Math.abs(p.x - offsetX) > 49 || Math.abs(p.z - offsetZ) > 49 || p.s < d.trim0 || p.s > d.trim1) continue;
      const h = height(p.h);
      if (h % 8 || height(q.h) !== h) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      segments.push({ p, dx, dz, len: Math.hypot(dx, dz), top: h / 8 + 1, kind: d.kind });
    }
  }
  for (const v of world.voxels) {
    if (v.color !== white && v.color !== yellow) continue;
    const top = v.y + v.sizeY;
    for (const { p, dx, dz, len, top: roadTop, kind } of segments) {
      if (Math.abs(top - roadTop) > 0.125) continue;
      const x = v.x + offsetX - p.x, z = v.z + offsetZ - p.z;
      if (Math.abs(x) > 10 || Math.abs(z) > 10) continue;
      const t = (x * dx + z * dz) / (len * len);
      if (t < 0.05 || t > 0.95) continue;
      const w = Math.abs(z * dx - x * dz) / len;
      for (const [band, color] of bands[kind]) {
        if (color !== v.color || Math.abs(w - band) > 0.12) continue;
        const id = `${kind}:${band}`;
        assert.equal(top, roadTop, `${id} paint must sit at the top of the asphalt`);
        observed.set(id, (observed.get(id) ?? 0) + 1);
      }
    }
  }
  for (const [kind, styles] of Object.entries(bands)) {
    for (const [band] of styles) assert.ok(observed.get(`${kind}:${band}`) > 50, `visible flush ${kind} line at ${band} m`);
  }
});

test('expressway lattice yields varied interchanges: cloverleafs, trumpets and diamond slip ramps', () => {
  const kinds = new Set(roads.interchanges.map(ic => ic.kind));
  assert.ok(kinds.has('cloverleaf') && kinds.has('trumpet'), [...kinds].join(','));
  const diamonds = roads.segments.filter(s => s.diamonds.length);
  assert.ok(diamonds.length >= 1, `diamond / half-diamond interchanges (${diamonds.length})`);
  for (const ic of roads.interchanges) {
    assert.equal(ic.levelHigh - ic.levelLow, WEAVE_CONSTANTS.LEVEL_GAP, 'crossing expressways are one full level apart');
    assert.equal(ic.ramps.length, ic.kind === 'cloverleaf' ? 8 : 4);
  }
  // Jittered lattice: node spacing is never a fixed period, so large worlds do not visibly repeat.
  const xs = roads.interchanges.map(ic => Math.round(ic.x)).sort((p, q) => p - q);
  const gaps = new Set();
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > 200) gaps.add(xs[i] - xs[i - 1]);
  assert.ok(gaps.size >= 3, 'node spacing varies');
});

test('exit gantries follow the upstream expressway centerline and face the signed ramp', () => {
  const byId = new Map(roads.decks.map(d => [d.id, d]));
  const signs = roads.gantries.filter(g => g.roadId && byId.has(g.roadId) && byId.has(g.rampId));
  assert.ok(signs.some(g => g.rampId.startsWith('ic:')) && signs.some(g => !g.rampId.startsWith('ic:')));
  for (const g of signs) {
    const road = byId.get(g.roadId), ramp = byId.get(g.rampId);
    assert.equal(road.kind, 'exp');
    const k = road.pts.findIndex(p => p.s === g.s);
    assert.ok(k >= 3 && k < road.pts.length - 3);
    const p = road.pts[k];
    assert.deepEqual([g.x, g.z, g.h], [p.x, p.z, p.h]);
    assert.ok(road.mode.slice(k - 2, k + 3).every(m => m !== WEAVE_MODE.TUNNEL));
    assert.ok(g.tx * p.tx * g.travel + g.tz * p.tz * g.travel > 0.999);
    const lead = (g.exitS - g.s) * g.travel;
    assert.ok(lead >= 23 && lead <= 73, `sign is before its ramp (${g.rampId}, ${lead}m)`);
    const exit = road.pts.find(p => p.s === g.exitS);
    const mouth = ramp.pts[0];
    const right = ((mouth.z - exit.z) * exit.tx - (mouth.x - exit.x) * exit.tz) * g.travel;
    assert.ok(right >= 5 && right <= road.hw, `sign serves the exit on its right (${g.rampId})`);
    assert.ok((exit.tx * mouth.tx + exit.tz * mouth.tz) * g.travel > 0.95);
  }
});

test('every ramp diverges from / merges into the right-hand outer lane at the carriageway height', () => {
  const mains = roads.decks.filter(d => d.kind === 'exp');
  const arts = roads.decks.filter(d => d.kind === 'art');
  const ramps = roads.decks.filter(d => d.kind === 'ramp');
  assert.ok(ramps.length > 20);
  const attach = (p, h, tx, tz, decks, kind) => {
    let best = null;
    for (const d of decks) {
      if (p.x < d.minX - 2 || p.x > d.maxX + 2 || p.z < d.minZ - 2 || p.z > d.maxZ + 2) continue;
      for (const q of d.pts) {
        const dx = p.x - q.x, dz = p.z - q.z;
        const along = dx * q.tx + dz * q.tz;
        if (Math.abs(along) > 0.75) continue;
        const off = dx * -q.tz + dz * q.tx;
        if (Math.abs(off) > d.hw) continue;
        const score = Math.abs(h - q.h);
        if (!best || score < best.score) best = { score, off, dot: tx * q.tx + tz * q.tz, d };
      }
    }
    if (kind === 'exp' && best) {
      assert.ok(best.score < 0.6, `ramp end height matches mainline (${best.score.toFixed(2)})`);
      assert.ok(Math.abs(Math.abs(best.dot) - 1) < 0.03, 'ramp joins tangentially');
      // Right-hand traffic: the ramp lies on the outer lane on the right of its travel direction.
      const side = Math.sign(best.dot) * best.off;
      assert.ok(side > 5 && side < 9.6, `ramp attaches to the right-hand outer lane (offset ${side.toFixed(2)})`);
    }
    return best;
  };
  let mainEnds = 0, artEnds = 0;
  for (const r of ramps) {
    for (const end of [0, 1]) {
      const p = r.pts[end ? r.pts.length - 1 : 0];
      const tx = end ? p.tx : p.tx, tz = end ? p.tz : p.tz;
      const onMain = attach(p, p.h, tx, tz, mains, 'exp');
      if (onMain) { mainEnds++; continue; }
      // Trumpet stems and diamond terminals: must land on an expressway stem or an avenue.
      const onArt = attach(p, p.h, tx, tz, arts, 'art');
      const onStem = attach(p, p.h, tx, tz, mains.concat(ramps.filter(o => o !== r)), 'stem');
      assert.ok((onArt && onArt.score < 1.2) || (onStem && onStem.score < 0.6), `ramp ${r.id} end ${end} is connected`);
      if (onArt) artEnds++;
    }
  }
  assert.ok(mainEnds > ramps.length, 'most ramp ends sit on expressway mainlines');
  assert.ok(artEnds >= 2, 'diamond ramps terminate on avenues');
});

test('decks sharing a voxel column are either one connected surface or fully grade separated', () => {
  const decks = planSkyweaveRoads(cfg, -700, 700, -700, 700).decks;
  const related = (a, b) => {
    const pair = [a.kind, b.kind].sort().join('-');
    if (pair === 'art-art' || pair === 'art-lane' || pair === 'lane-lane') return true;
    if (pair === 'exp-ramp' || pair === 'exp-exp') return true;
    if (pair === 'ramp-ramp') return a.id.split(':').slice(0, 3).join(':') === b.id.split(':').slice(0, 3).join(':');
    if (pair === 'art-ramp') return (a.kind === 'ramp' ? a : b).to === (a.kind === 'art' ? a : b).id;
    return false;
  };
  // Rasterise every deck surface exactly like the voxel builder (0.5 m lattice, rounded heights).
  const cells = new Map();
  decks.forEach((d, di) => {
    for (let k = 0; k < d.pts.length; k++) {
      const p = d.pts[k];
      if (d.mode[k] === WEAVE_MODE.TUNNEL && d.kind !== 'exp') continue;
      for (let w = -d.hw + 0.5; w <= d.hw - 0.5; w += 0.5) {
        const key = `${Math.floor(p.x - p.tz * w)}|${Math.floor(p.z + p.tx * w)}`;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = new Map()));
        const y = Math.round(p.h);
        const old = list.get(di);
        if (old === undefined || Math.abs(y - old) > 0) list.set(di, old === undefined ? y : Math.min(old, y));
      }
    }
  });
  const problems = new Set();
  for (const [key, list] of cells) {
    if (list.size < 2) continue;
    const e = [...list.entries()];
    for (let i = 0; i < e.length; i++) {
      for (let j = i + 1; j < e.length; j++) {
        const a = decks[e[i][0]], b = decks[e[j][0]];
        const dy = Math.abs(e[i][1] - e[j][1]);
        if (dy >= 7 || (dy <= 1 && related(a, b))) continue;
        problems.add(`${a.id}~${b.id} dy=${dy} @${key}`);
      }
    }
  }
  assert.deepEqual([...problems].slice(0, 30), []);
});

test('expressways clear avenues, ramps keep sane grades, and tunnels are really underground', () => {
  for (const seg of roads.segments) {
    for (const c of seg.crossings) {
      const h = seg.deck.pts[Math.round(c.s)].h;
      assert.ok(h - c.ga >= WEAVE_CONSTANTS.LEVEL_GAP - 0.5 || c.ga - h >= 9.5, `${seg.id} clears avenue ${c.id} (${(h - c.ga).toFixed(1)})`);
    }
  }
  let tunnels = 0, cuts = 0, bridges = 0;
  for (const d of roads.decks) {
    const maxGrade = d.kind === 'exp' ? 0.075 : d.kind === 'ramp' ? 0.145 : 0.13;
    for (let k = 6; k < d.pts.length; k++) {
      const g = Math.abs(d.pts[k].h - d.pts[k - 6].h) / Math.max(0.5, d.pts[k].s - d.pts[k - 6].s);
      if (d.kind !== 'exp' || (d.pts[k].s > 160 && d.pts[k].s < d.pts[d.pts.length - 1].s - 160)) {
        assert.ok(g <= maxGrade, `${d.id} grade ${g.toFixed(3)} at s=${Math.round(d.pts[k].s)}`);
      }
      const m = d.mode[k];
      if (m === WEAVE_MODE.TUNNEL) {
        tunnels++;
        assert.ok(d.terr[k] - Math.round(d.pts[k].h) >= 7, `${d.id} tunnel has cover`);
      } else if (m === WEAVE_MODE.CUT) cuts++;
      else if (m === WEAVE_MODE.ELEVATED) bridges++;
    }
  }
  assert.ok(tunnels > 0 && cuts > 0 && bridges > 0, `tunnels ${tunnels}, cuts ${cuts}, elevated ${bridges}`);
});

test('glass sky-tubes and maglev guideways fly clear of every road and carry no vehicles', () => {
  const spans = planSkyweaveSpans(cfg, -700, 700, -700, 700);
  assert.ok(spans.some(s => s.kind === 'tube') && spans.some(s => s.kind === 'track'));
  const decks = planSkyweaveRoads(cfg, -700, 700, -700, 700).decks;
  for (const sp of spans) {
    const under = sp.kind === 'tube' ? WEAVE_CONSTANTS.TUBE_R + 2 : 3;
    for (let k = 0; k < sp.pts.length; k += 3) {
      const p = sp.pts[k];
      assert.ok(p.h - under - skyweaveTerrainHeight(p.x, p.z, cfg) > 12, `${sp.id} flies above terrain`);
      for (const d of decks) {
        if (p.x < d.minX - 8 || p.x > d.maxX + 8 || p.z < d.minZ - 8 || p.z > d.maxZ + 8) continue;
        for (let q = 0; q < d.pts.length; q += 3) {
          const e = d.pts[q];
          if ((e.x - p.x) ** 2 + (e.z - p.z) ** 2 > (d.hw + 8) ** 2) continue;
          assert.ok(p.h - under - e.h >= 5, `${sp.id} clears ${d.id} (${(p.h - under - e.h).toFixed(1)})`);
        }
      }
    }
  }
  // Tube interiors are hollow: no pod / train voxels on the centreline.
  const anchor = spans.filter(s => s.kind === 'tube').flatMap(s => s.pts)
    .sort((p, q) => Math.hypot(p.x, p.z) - Math.hypot(q.x, q.z))[0];
  const cx = Math.round(anchor.x), cz = Math.round(anchor.z);
  const world = generate({ ...cfg, sizeX: 160, sizeZ: 160, offsetX: cx, offsetZ: cz });
  const solid = new Set(world.voxels.filter(v => v.sizeX === 1).map(v => `${v.x - 0.5 + cx}|${v.y}|${v.z - 0.5 + cz}`));
  const tube = world.spans.find(s => s.kind === 'tube');
  assert.ok(tube, 'a glass tube crosses the crop');
  let checked = 0;
  for (const sp of world.spans.filter(s => s.kind === 'tube')) {
    for (const p of sp.pts) {
      if (Math.abs(p.x - cx) > 70 || Math.abs(p.z - cz) > 70 || p.h + 3 > 190) continue;
      for (let dy = -1; dy <= 2; dy++) assert.ok(!solid.has(`${Math.floor(p.x)}|${Math.round(p.h) + dy}|${Math.floor(p.z)}`), 'tube interior is empty');
      checked++;
    }
  }
  assert.ok(checked > 20);
});

test('a 448 m crop generates a dense, detailed city in reasonable time', () => {
  const t0 = Date.now();
  const world = generate({ ...cfg, sizeX: 448, sizeZ: 448 });
  const ms = Date.now() - t0;
  assert.ok(ms < 15000, `generation took ${ms} ms`);
  assert.ok(world.buildings.length >= 15, `buildings ${world.buildings.length}`);
  assert.ok(world.decks.filter(d => d.kind === 'art').length >= 10);
  assert.ok(world.interchanges.length >= 1);
  assert.ok(world.overviewView && world.landmarkViews.length >= 3);
  const families = new Set(world.buildings.map(b => b.family));
  assert.ok(families.size >= 4, `architecture variety (${[...families]})`);
  assert.ok(world.gantries.length >= 4, 'multiple exit signs are installed near the interchange');
  let green = 0;
  for (const v of world.voxels) {
    if (v.color !== 0x1d6a48) continue;
    green++;
    assert.ok(world.gantries.some(g => {
      const dx = v.x - g.x, dz = v.z - g.z;
      const along = dx * g.tx + dz * g.tz, right = -dx * g.tz + dz * g.tx;
      return along > -0.5 && along < 0 && right > 1.75 && right < 9 && v.y > g.h + 6.5 && v.y < g.h + 9;
    }), `green panel faces traffic on the exit carriageway at ${v.x}, ${v.z}`);
  }
  assert.ok(green > 1000, 'the installed exit signs emit visible green panels');
});

test('Space edge chunks join to the same voxels and heights as an uninterrupted crop', () => {
  const { weaveWrap: _planar, ...space } = cfg;
  const cases = [
    { axis: 'x', x: 0, z: 96, spanKinds: ['tube', 'track'] },
    { axis: 'z', x: -64, z: 0, spanKinds: ['tube'] },
    { axis: 'corner', x: 0, z: 0 },
    // This cut runs through an eco-tower. Pass one half in a translated Z copy.
    { axis: 'z', x: 52, z: -983, building: true },
  ];
  const size = 48, half = size / 2;
  const voxelKey = (v, dx, dz) => `${v.x + dx}|${v.z + dz}|${v.y}|${v.sizeX}|${v.color}|${v.materialId}`;
  for (const { axis, x, z, spanKinds, building } of cases) {
    const splitX = axis !== 'z', splitZ = axis !== 'x';
    const whole = generate({ ...space, sizeX: size, sizeZ: size, offsetX: x, offsetZ: z });
    assert.ok(whole.decks.length > 0);
    for (const kind of spanKinds ?? []) {
      const center = axis === 'x' ? x : z;
      assert.ok(whole.spans.some(span => span.kind === kind && span.pts.some((p, i) => i > 0 &&
        (p[axis] - center) * (span.pts[i - 1][axis] - center) <= 0)), `${kind} crosses the ${axis.toUpperCase()} edge`);
    }
    if (building) assert.ok(whole.buildings.some(b => Math.abs(b.z - whole.origin.z) < b.radius / 2));
    const remaining = new Set(whole.voxels.map(v => voxelKey(v, 0, 0)));
    let unexpected = 0;
    for (const sideX of splitX ? [-1, 1] : [0]) {
      for (const sideZ of splitZ ? [-1, 1] : [0]) {
        const dx = sideX * half / 2, dz = sideZ * half / 2;
        const chunk = generate({ ...space, sizeX: splitX ? half : size, sizeZ: splitZ ? half : size,
          offsetX: wrapSkyweaveX(x + dx), offsetZ: wrapSkyweaveZ(z + dz) });
        for (const v of chunk.voxels) if (!remaining.delete(voxelKey(v, dx, dz))) unexpected++;
        const startX = sideX === 1 ? half : 0, startZ = sideZ === 1 ? half : 0;
        for (let cz = 0; cz < chunk.depth; cz++) for (let cx = 0; cx < chunk.width; cx++) {
          assert.equal(chunk.heights[cx + cz * chunk.width], whole.heights[cx + startX + (cz + startZ) * size]);
        }
      }
    }
    assert.equal(unexpected + remaining.size, 0, `${axis.toUpperCase()} cut at ${x}, ${z} has no mismatched voxels`);
  }
});

test('roads and rail profiles repeat in both Space periods', () => {
  const space = { ...cfg, weaveWrap: true };
  const bounds = [-100, 100, 25, 130];
  const profiles = (dx, dz) => {
    const [x0, x1, z0, z1] = bounds;
    return [...planSkyweaveRoads(space, x0 + dx, x1 + dx, z0 + dz, z1 + dz).decks,
      ...planSkyweaveSpans(space, x0 + dx, x1 + dx, z0 + dz, z1 + dz)];
  };
  const first = profiles(0, 0);
  const types = new Set(first.map(item => item.kind));
  assert.ok(types.has('exp') && types.has('tube') && types.has('track'));
  for (const [dx, dz] of [[SKYWEAVE_WORLD_X, 0], [0, SKYWEAVE_WORLD_Z]]) {
    const shifted = profiles(dx, dz);
    assert.equal(shifted.length, first.length);
    for (const item of first) assert.ok(shifted.some(copy => copy.kind === item.kind && copy.pts.length === item.pts.length &&
      item.pts.every((p, i) => Math.abs(p.x + dx - copy.pts[i].x) < 1e-7 &&
        Math.abs(p.z + dz - copy.pts[i].z) < 1e-7 && Math.abs(p.h - copy.pts[i].h) < 1e-5)), `${item.id} is periodic`);
    assert.ok(Math.abs(skyweaveTerrainHeight(34.25, -0.5, space) - skyweaveTerrainHeight(34.25 + dx, -0.5 + dz, space)) < 1e-8);
  }
});

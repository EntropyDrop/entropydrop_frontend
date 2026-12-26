import { PRESETS, SHAPE_OPTIONS, COAT_OPTIONS, presetDog, usesTrim } from '../src/config.js';

import { mix, lum, chroma, warm, white, hex, delta, median, display, sample } from './color.js';
import { fitMarkings, furPixel } from './markings.js';
import { nativeMap } from './pixels.js';
import { applyCoat } from './settings.js';

const OPTIONS = Object.fromEntries([...SHAPE_OPTIONS, ...COAT_OPTIONS].map(({ key, items }) => [key, items.map(([id]) => id)]));
const fallback = {
  black: '#29292f', charcoal: '#46454a', gray: '#83858a', white: '#efefec',
  cream: '#efd9b0', tan: '#d4a675', gold: '#d9a565', ginger: '#c47e3f',
  brown: '#83512f', chocolate: '#523328', red: '#bb4140',
  blue: '#3f6491', green: '#438768', pink: '#d5808e',
};
const eyeColors = { dark: '#18181e', brown: '#593822', blue: '#76b7e3' };
const safe = (table, key) => typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null;
const choice = (key, value) => OPTIONS[key]?.includes(value) ? value : null;
function matches(rgb, label) {
  if (!rgb) return false;
  if (label === 'white') return white(rgb);
  if (label === 'black' || label === 'charcoal') return lum(rgb) < 88 && chroma(rgb) < 42;
  if (label === 'gray') return lum(rgb) >= 70 && lum(rgb) < 188 && chroma(rgb) < 42;
  if (['tan', 'cream', 'gold', 'ginger', 'brown', 'chocolate'].includes(label)) return warm(rgb);
  return false;
}

// Build a roll-invariant frame in pixels. A normalized square would distort non-square photos.
export function faceFrame({ width, height }, points) {
  function pt(id, confidence = .45) {
    const a = points?.[id];
    if (!Array.isArray(a) || a.length < 2 || !(a[2] >= confidence || a.length === 2) ||
        !a.slice(0,2).every(v => Number.isFinite(v) && v >= 0 && v <= 1)) return null;
    return [a[0] * width, a[1] * height];
  }
  let l = pt('eyeR'), r = pt('eyeL');
  const nose = pt('nose');
  if (!l || !r || !nose) return null;
  if (l[0] > r[0]) [l, r] = [r, l];
  const dx = r[0] - l[0], dy = r[1] - l[1], d = Math.hypot(dx,dy);
  const c = mix(l,r,.5);
  const at = (x,y,origin=c) => [origin[0]+dx*x-dy*y, origin[1]+dy*x+dx*y];
  const down = p => ((p[1]-c[1])*dx-(p[0]-c[0])*dy)/(d*d);
  const across = p => ((p[0]-c[0])*dx+(p[1]-c[1])*dy)/(d*d);
  if (d < 16 || Math.abs(across(nose)) > .53 || down(nose) < .1 || down(nose) > 1.65) return null;
  return { pt, at, d, down, across, nose, c };
}

// Separate broad bands of fabric from a small tag, toys above the throat and
// the floor below the chest. Only run when the classifier sees an accessory.
function fabricColor(photo, {pt,at,nose,down,d}, label, marks, collar) {
  const neck = pt('neck',.35) ?? at(0,.61,nose);
  const buckets = { red:[], blue:[], green:[] };
  const sides = { red:new Set(), blue:new Set(), green:new Set() };
  const dark=[], bright=[], metal=[], tags={blue:[],green:[]};
  const elbow = mix(pt('elbowR',.35),pt('elbowL',.35),.5);
  const end = elbow ? Math.min(1.04,down(elbow)-down(neck)-.13) : .87;
  for (let j=-12;j<=60*end;j++) for (let i=-42;i<=42;i++) {
    const [x,y]=[i/60,j/60];
    const p=at(x,y,neck);
    if (down(p)<down(nose)+.38) continue;
    const c=sample(photo,p,0);
    if (!c) continue;
    const [r,g,b]=c;
    if (collar && y>.13 && Math.abs(x)<.4) {
      if (b>95 && b>r+66 && b>=g-13) tags.blue.push(c);
      else if (g>66 && g>1.35*r && g>b+15) tags.green.push(c);
      else if (chroma(c)<24 && lum(c)>116 && lum(c)<192 && Math.abs(x)<.12) metal.push(c);
    }
    if (!elbow && y>.28) continue;
    const band=r>74 && r>1.65*g && r>1.45*b && g-b<30 &&
      (label==='red' || r>2.45*g && g-b<17) ? 'red' :
      b>52 && b>1.2*g && b>1.24*r ? 'blue' :
      g>54 && g>1.23*r && g>1.25*b ? 'green' : null;
    if (band) {
      buckets[band].push(c);
      sides[band].add(i);
    }
    if (y<.17 && Math.abs(x)<.5 && lum(c)<71 && chroma(c)<25) dark.push(c);
    if (white(c)) bright.push(c);
  }
  const best=Object.keys(buckets).filter(k=>(!label || label===k) && sides[k].size>=21)
    .sort((a,b)=>buckets[b].length-buckets[a].length)[0];
  if (collar && d>=35) {
    const tag=Object.keys(tags).filter(k=>k!==best && k!==label && tags[k].length>=14 && tags[k].length<290)
      .sort((a,b)=>tags[b].length-tags[a].length)[0];
    if (tag) marks.tag=hex(median(tags[tag]));
    else if (metal.length>=12) marks.tag=hex(median(metal));
  }
  if (best && buckets[best].length>=97) return display(median(buckets[best]));
  if (dark.length>=65 && (bright.length>=110 || label==='black')) return display(median(dark));
}

// A stripe thinner than a normal patch can disappear in its median. Require
// repeated central contrast plus a light bridge before encoding such a stripe
// as a muted forehead mark. Do not recolor the torso or the paws.
function narrowBlaze(photo, {at,d}) {
  if (d < 35) return;
  const peaks = [];
  for (let j=-9; j<0; j++) {
    const side = [-.17,.17].map(x=>sample(photo,at(x,j/20),d*.025));
    if (side.some(c=>!c)) continue;
    const mid = [-.075,-.05,-.025,0,.025,.05,.075]
      .map(x=>sample(photo,at(x,j/20),0)).filter(c=>c && chroma(c)<42);
    const peak = mid.sort((a,b)=>lum(b)-lum(a))[0];
    if (peak && lum(peak) > Math.max(...side.map(lum))+35) peaks.push(peak);
  }
  if (peaks.length<6) return;
  const bridge = [.1,.15,.2,.25,.3].map(y=>sample(photo,at(0,y),.04*d)).filter(c=>c && white(c));
  if (bridge.length>=2) return hex(median(peaks));
}

function patches(photo, frame) {
  const { pt, at, d, nose } = frame;
  const read = (points, radius=.05) => points.map(p => sample(photo,p,radius*d)).filter(furPixel);
  const row = (xs,y,origin) => xs.map(x => at(x,y,origin));
  const symmetric = (xs,y,origin) => row([...xs.map(x=>-x),...xs],y,origin);
  const sides = ['L','R'];
  const elbows = mix(pt('elbowL',.35), pt('elbowR',.35), .5);
  return {
    coat: read([...symmetric([.27,.46,.65],-.39), ...symmetric([.38,.62],-.52)]),
    blaze: read([-.44,-.27,-.10,.09].map(y => at(0,y))),
    brows: read(symmetric([.26,.34,.42],-.20)),
    cheeks: read([...symmetric([.54,.72,.86],.47), ...symmetric([.46,.65],-.08,nose)]),
    muzzleFur: read([...symmetric([.25,.35],-.16,nose), ...symmetric([.33,.42],-.08,nose), ...symmetric([.32,.4],.12,nose),at(0,.31,nose)]),
    earFur: read(sides.flatMap(s => [.18,.78,.90].map(t => mix(pt('root'+s),pt('ear'+s),t)))),
    chest: read([...[.65,.92,1.18].map(y => at(0,y,nose)),
      ...[.55,.72,.85,.94].flatMap(t => { const p = mix(pt('neck',.35),elbows,t); return p ? row([-.28,0,.28],0,p) : []; })]),
    ankles: read(sides.flatMap(s => [.23,.4,.54].map(t => mix(pt('knee'+s),pt('paw'+s),t)))),
    paws: read(sides.flatMap(s => { const paw=pt('paw'+s); return paw ? [at(0,-.06,paw), paw, at(0,.05,paw)] : []; })),
    patchR: read(row([-.5,-.65,-.73],-.13)),
    patchL: read(row([.5,.65,.73],-.13)),
  };
}

function detectTemplate(labels, observed, suggested) {
  const aliases = { german_shepherd:'shepherd', golden_retriever:'retriever', french_bulldog:'frenchie',
    labrador_retriever:'labrador', greyhound:'sighthound', shiba_inu:'shiba', malamute:'husky',
    australian_shepherd:'aussie', jack_russell_terrier:'jackRussell', border_collie:'borderCollie',
    bichon_frise:'bichon' };
  const [best, confidence] = Object.entries(labels).filter(([k,v]) => (safe(PRESETS,k) || safe(aliases,k)) && v >= .25)
    .sort((a,b) => b[1]-a[1])[0] ?? [];
  const preset = safe(aliases,best) ?? best;
  if (safe(PRESETS,suggested) && (!best || confidence < .75)) return { base:suggested, origin:'traits' };
  // A pointed-ear dark coat with two warm eyebrow dots is better represented by the shiba mask.
  if (observed && [undefined,'husky','corgi','shiba'].includes(preset) &&
      observed.brows.filter(warm).length >= 3 && observed.coat.filter(c => lum(c)<75).length >= 5) return { base:'shiba', origin:'coat' };
  return preset ? { base:preset, origin:'vision' } : { base:'retriever', origin:'fallback' };
}

function fitShape(dog, frame, traits) {
  for (const key of ['ears','muzzle','body','head']) {
    if (choice(key, traits[key])) dog[key] = traits[key];
  }
  dog.fur = choice('fur',traits.hair) ?? dog.fur;
  dog.nose = safe({black:'#17171b', brown:'#512b24', pink:'#9b665e'}, traits.nose) ?? dog.nose;
  let hasTail = false;
  if (frame) {
    const { pt, down, nose } = frame;
    const directions = [];
    for (const side of ['L','R']) {
      const tip = pt('ear'+side), root = pt('root'+side);
      if (tip && root) directions.push(down(tip)-down(root));
    }
    if (directions.length) {
      const slope = directions.reduce((a,b) => a+b) / directions.length;
      if (slope < -.37 && (dog.ears === 'bat' || dog.preset === 'frenchie' || dog.preset === 'bulldog')) dog.ears = 'bat';
      else if (slope < -.37) dog.ears = slope < -.9 ? 'upright' : 'small-upright';
      else if (slope > .55) dog.ears = slope > 1.7 ? 'long-floppy' : 'floppy';
      else if (Math.abs(slope) < .30) dog.ears = 'folded';
    }
    if (down(nose) < .33) dog.muzzle = 'flat';
    hasTail = Boolean(pt('tailEnd',.5) && pt('tailMid',.4));
  }
  if (hasTail && choice('tail',traits.tail)) dog.tail = traits.tail;
  dog.eyeMode = ['left-blue','right-blue'].includes(traits.eyes) ? 'split' : 'same';
  dog.eyes = safe(eyeColors,traits.eyes) ?? eyeColors.dark;
  if (dog.eyeMode === 'split') {
    dog.eyes = traits.eyes === 'right-blue' ? eyeColors.blue : eyeColors.brown;
    dog.leftEye = traits.eyes === 'left-blue' ? eyeColors.blue : eyeColors.brown;
  }
  dog.accessory = choice('accessory',traits.accessory) ?? 'none';
  return hasTail && Boolean(choice('tail',traits.tail));
}

export function fitDog(photo, analysis, lockTo=null) {
  const { subject, points = {}, labels = {}, traits = {} } = analysis;
  if (subject === 'multiple' || traits.subject === 'multiple') throw new Error('照片中有多只动物，请只保留一只狗。');
  if (subject === 'other' || traits.subject === 'other') throw new Error('没有识别到狗狗，请换一张单犬照片。');
  if (subject !== 'dog' && traits.subject !== 'dog') throw new Error('没有找到清晰的狗狗，请换正面照片或手动标记。');
  const frame = faceFrame(photo, points);
  const obs = frame && patches(photo,frame);
  let { base, origin } = detectTemplate(labels,obs,traits.base);
  if (base === 'bulldog' && frame && frame.down(frame.nose) < .35) {
    const {pt,down} = frame;
    if (['L','R'].some(s => pt('ear'+s) && down(pt('ear'+s)) < -.55)) {
      base = 'frenchie';
      origin = 'landmarks';
    }
  }
  const dog = presetDog(base);
  const tailSeen = fitShape(dog, frame, traits);
  // Small VLMs sometimes flatten the requested "fur" object. Never spread this into the model.
  const fur = traits.fur && typeof traits.fur === 'object' ? traits.fur : traits;
  const marks = {};
  const guessed = [];
  const hint = key => safe(fallback,fur[key]);
  const coatMatches = obs?.coat.filter(rgb => matches(rgb,fur.coat)) ?? [];
  const coat = median(coatMatches.length >= 4 ? coatMatches : obs?.coat ?? []);
  if (coat) dog.coat = display(coat);
  else if (hint('coat')) dog.coat = hint('coat');
  if (!coat) guessed.push('主毛色');
  const distinct = (rgb,min=62) => rgb && coat && delta(rgb,coat) > min;
  const named = (key) => hint(key) && fur[key] !== fur.coat;

  if (obs && coat) {
    const blaze = median(obs.blaze);
    if (distinct(blaze,90) && obs.blaze.filter(white).length >= 3) marks.blaze = display(blaze);
    const brow = median(obs.brows.filter(c => warm(c) || white(c)));
    if (distinct(brow,75) && obs.brows.filter(c => warm(c) || white(c)).length >= 3 &&
        (lum(brow) > lum(coat)+30 || named('brows'))) marks.brows = display(brow);
    for (const key of ['cheeks','muzzleFur','chest','ankles','paws','earFur']) {
      const samples = obs[key];
      const matching = hint(key) ? samples.filter(c => matches(c,fur[key])) : [];
      const light = samples.filter(white);
      const supported = matching.length >= Math.max(2, samples.length * (key === 'chest' ? .22 : .35));
      const whiteSnout = key === 'muzzleFur' && marks.blaze && light.length >= 2;
      const candidate = whiteSnout ? median(light) : supported ? median(matching) :
        light.length >= Math.max(2, samples.length * .4) ? median(light) : median(samples);
      if (!distinct(candidate,75)) continue;
      const contrasting = (white(candidate) && !white(coat)) ||
        (warm(candidate) && !warm(coat)) || (lum(candidate) < 80 && lum(coat) > 145);
      if (supported || contrasting && key !== 'earFur') {
        if (!supported && warm(candidate) && !marks.brows && (key === 'cheeks' || key === 'muzzleFur')) continue;
        if (!supported && !frame.pt('elbowR',.35) && !white(candidate) && key === 'chest') continue;
        if (key === 'cheeks' && white(candidate) && !white(median(samples)) && !marks.blaze && !marks.brows) continue;
        if (key === 'muzzleFur' && !matching.length && lum(candidate)<75 && traits.pattern !== 'mask') continue;
        if (key === 'earFur' && ['upright','small-upright','bat'].includes(dog.ears) && !matches(median(samples),fur[key])) continue;
        marks[key] = display(candidate);
      }
    }
    // Retain a unilateral eye patch only with strong evidence from the visible side.
    const right = median(obs.patchR), left = median(obs.patchL);
    if (right && left && delta(left,right)>155 && Math.max(lum(left),lum(right))>170) {
      const side = lum(left)<lum(right) ? 'patchL' : 'patchR';
      const dark = side === 'patchL' ? left : right;
      if (lum(coat)>145 && lum(dark)<100) marks[side] = display(dark);
    }
  } else {
    for (const key of ['brows','blaze','cheeks','muzzleFur','chest','ankles','paws','earFur']) {
      if (named(key)) marks[key] = hint(key);
    }
  }
  if (dog.accessory !== 'none') {
    const fabric = (frame && fabricColor(photo,frame,fur.fabric,marks,dog.accessory==='collar')) || hint('fabric');
    if (fabric) dog.accessoryColor = fabric;
    else {
      dog.accessoryColor = '#363637';
      guessed.push('配饰颜色');
    }
  }
  const pattern = choice('pattern',traits.pattern) ?? (['merle','spots'].includes(dog.pattern) ? dog.pattern : 'solid');
  if (usesTrim(pattern) || (dog.preset === 'aussie' && marks.blaze && marks.brows)) {
    dog.pattern = usesTrim(pattern) ? pattern : 'merle';
    dog.trim = marks.blaze ?? marks.chest ?? marks.muzzleFur ?? dog.trim;
    dog.accent = marks.earFur ?? (named('back') ? hint('back') : '#29292f');
  } else if (marks.brows && marks.ankles && !marks.blaze && dog.pattern === 'points') {
    dog.pattern = 'points';
    dog.accent = marks.brows;
  } else if (['points','brindle','patches'].includes(pattern) && !marks.blaze) {
    dog.pattern = pattern;
    dog.accent = marks.brows ?? marks.ankles ?? marks.patchR ?? marks.patchL ?? marks.earFur ?? dog.accent;
  } else if (pattern === 'spots' || pattern === 'saddle' || pattern === 'mask') {
    dog.pattern = pattern;
    dog.accent = (pattern === 'spots' ? hint('spots') : pattern === 'saddle' ? hint('back') : marks.muzzleFur) ?? '#25242a';
  } else {
    dog.pattern = marks.brows && !marks.blaze ? 'shiba' :
      marks.blaze ? 'bicolor' : pattern === 'husky' && marks.muzzleFur ? 'husky' : 'solid';
    dog.accent = marks.blaze ?? marks.muzzleFur ?? marks.chest ?? marks.paws ?? dog.coat;
  }
  if (named('back') && !usesTrim(dog.pattern) && dog.pattern !== 'saddle' && dog.coat !== hint('back')) marks.back = hint('back');
  const thin = !marks.blaze && frame && coat && lum(coat)<110 && fur.blaze==='white' && narrowBlaze(photo,frame);
  if (thin) marks.blaze = thin;
  dog.marks = marks;
  const samples=coat && frame && fitMarkings(photo,frame,dog,fur,traits,Boolean(thin),tailSeen);
  // Resolve colours using the photographed dog, then project only once, directly
  // onto the chosen rig. A flat source muzzle should not erase a long target bridge.
  const output=lockTo ? applyCoat(lockTo,dog) : dog;
  if (samples) output.markingMap=nativeMap(samples,output);
  if (!tailSeen && !lockTo) guessed.push('尾巴');
  if (!frame || !frame.pt('pawR') || !frame.pt('pawL')) guessed.push('四肢');
  return { dog:output, guessed, origin, sampledCoat:Boolean(coat), hasFace: Boolean(frame), hasSemantics: Boolean(safe(PRESETS,traits.base)), thinBlaze:Boolean(thin) };
}

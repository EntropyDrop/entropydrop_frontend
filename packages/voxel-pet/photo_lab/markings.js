// A compact, editable map of observed fur. Each cell names a swatch in the
// parameter file, never a photograph pixel. A dot means leave the template alone.
import { lum, chroma, white, warm, median, hex, display, delta, mix, sample } from './color.js';

import { sampleGrids, eyeCell as eyePixel } from './pixels.js';
export const swatches = {
  C:'coat', A:'accent', T:'trim', B:'brows', F:'blaze', M:'muzzleFur', Q:'cheeks',
  H:'chest', K:'ankles', P:'paws', L:'patchL', R:'patchR', J:'chin', G:'bridge',
  S:'flecks', W:'lightFur', D:'darkFur',
  1:'paint1', 2:'paint2', 3:'paint3', 4:'paint4',
};
export function pigment(dog,key) {
  const field=swatches[key];
  if (!field) return;
  return ['coat','accent','trim'].includes(field) ? dog[field] : dog.marks?.[field];
}

// Measurements are denser than the model. Mask the actual eye cells before voting.
const eyeCell=(x,y)=>eyePixel(x>>1,y>>1);
const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
const range = (n,fn) => Array.from({length:n},(_,i)=>fn(i));
const rgb = str => str.match(/[\da-f]{2}/gi).map(v=>parseInt(v,16));
const safePixels = data => data.flat().filter(Boolean);
const quantile = (list,q=.5) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a,b)=>lum(a)-lum(b));
  const i = Math.floor(q*(sorted.length-1));
  const k = Math.floor(sorted.length*.13);
  return median(sorted.slice(Math.max(0,i-k),i+k+1));
};
function grid(key,fn) {
  const [w,h] = sampleGrids[key];
  return range(h,y=>range(w,x=>fn((x+.5)/w,(y+.5)/h,x,y)));
}

// Reject colourful non-fur objects (toys, grass, fabric) and alpha edges.
// A change of illuminance alone should not turn black fur into a tan patch.
export function furPixel(c) {
  if (!c) return false;
  const [r,g,b] = c;
  return !(g>r+14 || b>r+38 || (g>b+32 && g>r-3) ||
    (r>90 && r>1.65*g && g-b<27) || (r>g+30 && b>g+10));
}
function tan(c) {
  return warm(c) && c[0]-c[2]>=Math.max(27,c[0]*.15);
}
const dark = c => lum(c)<92 && !tan(c);
const ash = c => lum(c)>=78 && lum(c)<194 && chroma(c)<35 && !tan(c);
const pale = c => white(c) && !tan(c);
const neutrals = c => chroma(c)<40 && !tan(c);
const byKey = { black:dark, charcoal:dark, gray:ash, white:pale,
  tan, ginger:tan, gold:tan, chocolate:tan, brown:tan, cream:c=>lum(c)>155 && c[0]>c[2]+16 };
function family(c) {
  if (tan(c)) return 'tan';
  if (pale(c)) return 'white';
  if (dark(c)) return 'black';
  return 'gray';
}

// Prefer an actual cluster to a channel-wise average across a stripe. Slate
// highlights and golden fur in the sun are particularly vulnerable to this.
function baseColor(dog,fur,crown,flanks) {
  const face = safePixels(crown);
  const known = Object.hasOwn(byKey,fur.coat) && face.filter(byKey[fur.coat]);
  const prev = rgb(dog.coat);
  if (['merle','tricolor'].includes(dog.pattern)) {
    const slate = face.filter(c=>ash(c) && lum(c)>97 && lum(c)<176 && c[2]>=c[0]-10);
    // The classifier may see a tricolour where several blue-grey islands
    // alternate with black and a white stripe. Require all three in the coat.
    const variegated = slate.length>=12 && face.filter(dark).length>=15 &&
      face.filter(pale).length>=14 && dog.marks.blaze && dog.marks.brows;
    if (variegated) dog.pattern='merle';
    if (dog.pattern==='merle' && slate.length>=5) {
      const cool=slate.filter(c=>c[2]>=c[0] && c[1]>=c[0]-4);
      return quantile(cool.length>=5 ? cool:slate,.51);
    }
  }
  const base = known?.length>=Math.max(6,face.length*.20) ? known : face.filter(c=>family(c)===family(prev));
  if (base.length<6) return prev;
  if (family(median(base))==='tan') {
    const warmCoat = [...base,...flanks.filter(c=>tan(c) && lum(c)>95)];
    // Bright ruffs can be almost white. Do not let them bleach the rest.
    const midtones = warmCoat.filter(c=>c[0]-c[2]>48 && c[0]<248);
    return quantile(midtones.length>10 ? midtones : warmCoat,.52);
  }
  if (family(median(base))==='black') {
    const c=quantile(base,.56);
    // Neutralize the colour cast of near-black pixels without removing brown.
    if (chroma(c)>6 && lum(c)<56) return c.map(v=>lum(c)+.5*(v-lum(c)));
    return c;
  }
  return median(base);
}

function ears(frame,read,dog,coat) {
  const { pt,at,d } = frame;
  const erect = ['upright','small-upright','bat','semi'].includes(dog.ears);
  const sides = [];
  for (const side of ['R','L']) {
    const root=pt('root'+side,.35), tip=pt('ear'+side,.35);
    if (!root || !tip || Math.hypot(root[0]-tip[0],root[1]-tip[1])<d*.23) continue;
    const outer=[],center=[];
    for (const t of [.16,.28,.4,.52,.64,.76,.84]) {
      const p=mix(root,tip,t);
      for (const u of [-.115,-.06,0,.06,.115]) {
        const v=read(at(u,0,p),.03);
        if (v) (Math.abs(u)>.09 ? outer : center).push(v);
      }
    }
    const colors=[...center,...outer];
    if (colors.length<10) continue;
    const pigment=colors.filter(c=>family(c)===family(coat));
    const e=quantile(erect && pigment.length>=6 ? pigment : colors,erect ? .32 : .42);
    if (!e) continue;
    // Do not mistake sky or a white studio background for an ear.
    if (!pale(coat) && pale(e) && colors.filter(pale).length<colors.length*.8) continue;
    sides.push({ side, color:e, inner:quantile(center.filter(c=>lum(c)>lum(e)+21 && lum(c)<212),.84) });
  }
  if (!sides.length) return;
  const marks=dog.marks;
  const both=sides.map(entry=>entry.color);
  // Pair the outer ears when the only difference is a cast shadow.
  const consistent=both.length===2 && (family(both[0])===family(both[1]) || delta(...both)<110);
  const e=consistent ? mix(...both,.5) : quantile(both,.4);
  if (delta(e,coat)>34 || marks.earFur) marks.earFur=display(e);
  if (both.length===2 && !consistent && delta(...both)>160) {
    for (const entry of sides) marks['ear'+entry.side]=display(entry.color);
  }
  if (erect) {
    const inner=median(sides.map(s=>s.inner).filter(Boolean));
    if (inner && delta(inner,e)>47) marks.innerEar=display(inner);
  }
}

// Only measure an iris inside a well-localised eye. Reject white reflections
// and near-black pupils. A single amber eyelid must not turn both eyes brown.
function facialColors(photo,{pt,at,nose,d},traits,dog,coat) {
  if (d<56) return;
  const ellipse=(p,rx,ry)=>{
    const colors=[];
    for(let i=-9;i<=9;i++) for(let j=-9;j<=9;j++) {
      if (i*i+j*j>81) continue;
      const c=sample(photo,at(rx*i/9,ry*j/9,p),0);
      if (c) colors.push(c);
    }
    return colors;
  };
  const irises=['R','L'].map(side=>{
    const eye=pt('eye'+side);
    const blue=traits.eyes==='blue' || traits.eyes===(side==='R'?'right-blue':'left-blue');
    const colors=ellipse(eye,.092,.065).filter(([r,g,b])=>blue ?
      b>r+18 && g>r+7 && b>90 && r<170 :
      r>63 && r>b+28 && g>b+3 && r>g+12 && g<148);
    return colors.length>=35?quantile(colors,.62):null;
  });
  if (dog.eyeMode==='split') {
    if (irises[0]) dog.eyes=hex(irises[0]);
    if (irises[1]) dog.leftEye=hex(irises[1]);
  } else if (irises.every(Boolean) && delta(...irises)<118) {
    dog.eyes=hex(mix(...irises,.5));
  }
  const tip=ellipse(nose,.17,.118);
  const c=quantile(tip,.35);
  if (c && tip.length>165 && lum(c)>22 && lum(c)<90 && chroma(c)<53 &&
      !['pink','brown'].includes(traits.nose)) {
    // Gradually trust a distinct nose; keep separation from a similar dark
    // muzzle and avoid a hard colour change between JPEG decoders.
    const support=clamp((delta(c,coat)-10)/25,0,1);
    dog.nose=hex(mix(rgb(dog.nose),c,support));
  }
}

function film(photo,frame) {
  const { at,pt,d,down,across,nose }=frame;
  const reach=down(nose), shift=across(nose);
  const read=(point,r=.05)=>{
    const c=sample(photo,point,d*r);
    return furPixel(c)?c:null;
  };
  const atFace=(x,y,r)=>read(at(x,y),r);
  // Eye centres are (3,5) and (9,5) on the 12×10 sampling grid. Taper the
  // sampling footprint at the top and towards the jaw to avoid the backdrop.
  const half=clamp(.71+.36*reach,.77,1.04);
  const rows=[-.555,-.425,-.29,-.167,-.055,.055,
    reach*.40+.015,reach*.67+.03,reach+.025,reach+.225];
  const face=grid('face',(u,v,x,y)=>{
    const t=clamp(rows[y]/reach,0,1);
    const w=half*(1-.19*Math.pow(Math.abs(v-.52)*2,2));
    return atFace((u*2-1)*w+shift*t*.74,rows[y],.058);
  });
  const crown=grid('face',(u,v)=>atFace((u*2-1)*.68,-.58+v*.34,.039));
  const elbows=['R','L'].map(k=>pt('elbow'+k,.35));
  const span=elbows.every(Boolean) ? down(mix(...elbows,.5)) : null;
  const neck=pt('neck',.35);
  const cropped=!span || span<reach+.7;
  const start=clamp(neck?down(neck)-.31:reach+.50,reach+.4,reach+.76);
  const end=cropped ? Math.max(start+.34,reach+.98) : span-.025;
  const center=neck?across(neck):shift*.45;
  const width=cropped ? .82 : clamp(Math.abs(across(elbows[0])-across(elbows[1]))/2,.57,1.24);
  const bib=grid('bib',(u,v)=>{
    const t=clamp((v-.15)*1.15,0,1);
    const mid=cropped?center*.5:center*(1-t)+t*across(mix(...elbows,.5));
    const x=(u*2-1)*width*(.88+.17*v)+mid;
    return atFace(x,start+(end-start)*v,.055);
  });
  // Sample the explorable part of the ridge, not the wet nose tip.
  const snout=grid('snout',(u,v)=>{
    const t=.12+v*.68;
    return atFace((u-.5)*.82+shift*t,t*reach,.036);
  });
  const legs={};
  for (const s of ['R','L']) {
    const foot=pt('paw'+s,.4), joint=pt('knee'+s,.35), elbow=pt('elbow'+s,.35);
    if (!foot || !joint || down(foot)-down(joint)<.16) continue;
    legs['shoe'+s]=grid('shoe'+s,(u,v,x,y)=>{
      const t=[-.56,-.29,-.07,.24,.62,.88][y];
      const p=t<0 ? mix(joint,elbow??joint,-t):mix(joint,foot,t);
      return read(at((u-.5)*.36,0,p),.042);
    });
  }
  return {read,atFace,face,crown,bib,snout,legs,reach,shift,cropped};
}

// Measure both edges of the blaze on each row. A single grey centre cell is
// retained only for a continuous, narrow streak confirmed by the bridge test.
function forehead(film,marks,coat,thin) {
  const profiles=[];
  for (const y of [-.555,-.425,-.29,-.167,-.055,.055,.2,.35]) {
    const candidates=range(35,i=>{
      const x=(i-17)*.025;
      return {x,c:film.atFace(x+film.shift*clamp(y/film.reach,0,1),y,.016)};
    });
    const middle=candidates.filter(p=>p.c && Math.abs(p.x)<.145 && neutrals(p.c))
      .sort((a,b)=>lum(b.c)-lum(a.c))[0];
    if (!middle || lum(middle.c)<(thin?82:156)) {profiles.push([]);continue;}
    const cut=Math.max(thin?68:139,lum(middle.c)-58);
    const lit=p=>p?.c && neutrals(p.c) && lum(p.c)>=cut;
    let l=candidates.indexOf(middle),r=l;
    while (lit(candidates[l-1])) l--;
    while (lit(candidates[r+1])) r++;
    profiles.push(candidates.slice(l,r+1));
  }
  const supported=profiles.filter(row=>row.length>=4 && row.length<33);
  const all=supported.flat().map(p=>p.c);
  if (!marks.blaze && supported.length>=4 && lum(coat)<165 && lum(median(all))-lum(coat)>65) {
    marks.blaze=display(median(all));
  }
  if (!marks.blaze) return [];
  const centres=profiles.filter(r=>r.length).map(row=>(row[0].x+row.at(-1).x)/2);
  const medianX=centres.sort((a,b)=>a-b)[centres.length>>1] ?? 0;
  if (thin && centres.length>=3) return profiles.map(()=>[medianX<0 ? 5:6]);
  return profiles.map((row,i)=>{
    if (!row.length && profiles[i-1]?.length && profiles[i+1]?.length) row=profiles[i-1];
    if (!row.length) return [];
    const centre=(row[0].x+row.at(-1).x)/2;
    const mid=Math.abs(centre-medianX)<.08 ? medianX:centre;
    // The width is represented in half voxels. Keep a narrow stripe narrow.
    const width=clamp(Math.round(row.length*.025*6.6),1,i<6?4:6);
    const start=clamp(Math.round(6+mid*6-width/2),2,10-width);
    return range(width,j=>start+j);
  });
}

function simplify(cells) {
  return cells.map((row,y)=>row.map((k,x)=>{
    if (k==='.' || k==='C' || k==='B' || k==='F') return k;
    const near=[row[x-1],row[x+1],cells[y-1]?.[x],cells[y+1]?.[x]].filter(Boolean);
    if (near.includes(k) || near.length<3) return k;
    const [winner,n]=Object.entries(near.reduce((m,t)=>{m[t]=(m[t]||0)+1;return m;},{})).sort((a,b)=>b[1]-a[1])[0];
    return n>=3?winner:k;
  }).join(''));
}

// A patch can be brown on white, white on a darker face, or slate. Do not
// expand a single sample into a whole half-face. Require a connected island
// above the eye and use its colour only on matching pixels on that side.
function eyePatches(face,dog,coat) {
  const patches={};
  if (dog.pattern==='merle') return patches;
  for (const [side,start] of [['R',0],['L',8]]) {
    const points=new Map();
    const key='patch'+side;
    const light=family(coat)==='white';
    const warmBase=family(coat)==='tan';
    for (let y=0;y<4;y++) for (let x=start;x<start+4;x++) {
      const c=face[y][x];
      if (!c || delta(c,coat)<102 || Math.abs(lum(c)-lum(coat))<52) continue;
      if (warmBase && dog.pattern==='solid' || family(c)===family(coat)) continue;
      if (light && lum(c)>193 || !light && ash(c) && !dark(c)) continue;
      if (dog.marks.brows && (tan(c) || pale(c)) && y>1) continue;
      points.set(y*12+x,c);
    }
    let best=[];
    while (points.size) {
      const [seed]=points.keys();
      const pending=[seed],region=[];
      const first=points.get(seed);
      while (pending.length) {
        const p=pending.pop(),c=points.get(p);
        if (!c || delta(c,first)>74) continue;
        region.push({p,c});
        points.delete(p);
        pending.push(p-1,p+1,p-12,p+12);
      }
      if (region.length>best.length) best=region;
    }
    if (best.length>=5 && new Set(best.map(({p})=>p%12)).size>=2) {
      const c=median(best.map(v=>v.c));
      patches[side]=c;
      dog.marks[key]=display(c);
    } else if (dog.marks[key]) {
      const c=rgb(dog.marks[key]);
      if (furPixel(c)) patches[side]=c;
      else delete dog.marks[key];
    }
  }
  if (dog.pattern==='patches' && (patches.R || patches.L)) dog.accent=dog.marks.patchR??dog.marks.patchL;
  return patches;
}

// Subtle tonal variation on an otherwise solid face. Require repeated
// evidence in the same colour family and limit the baked-in light contrast.
function coatTones(face,dog,coat) {
  if (dog.pattern!=='solid' || dog.marks.blaze || dog.marks.patchL || dog.marks.patchR) return ()=>null;
  const base=lum(coat);
  const warmBase=family(coat)==='tan';
  const candidates=c=>c && (warmBase ? c[0]-c[2]>24 && c[0]>c[1]+6 && lum(c)>base*.46 :
    neutrals(c) && Math.abs(lum(c)-base)<57);
  const regions={};
  const samples=face.flatMap((row,y)=>row.filter((c,x)=>!eyeCell(x,y) &&
    (y<6 || Math.abs(x-5.5)>2.5) && candidates(c)));
  for (const [key,sign] of [['D',-1],['W',1]]) {
    const group=samples.filter(c=>(lum(c)-base)*sign>(warmBase?28:21));
    if (group.length<6) continue;
    const observed=median(group);
    const strength=Math.min(.8, (warmBase?34:23)/Math.abs(lum(observed)-base));
    dog.marks[swatches[key]]=display(mix(coat,observed,strength));
    regions[key]=true;
  }
  return c=>{
    if (!candidates(c)) return;
    const k=lum(c)<base?'D':'W';
    if (regions[k] && Math.abs(lum(c)-base)>(warmBase?24:17)) return k;
  };
}

function brush(f,dog,coat,fur,thin) {
  const {face,crown,bib,snout,legs,atFace,reach,shift,cropped}=f;
  const {marks}=dog;
  const kind=family(coat), mottled=dog.pattern==='merle';
  const deep=kind==='black', golden=kind==='tan', snowy=kind==='white' && !mottled;
  const blaze=forehead(f,marks,coat,thin);
  const patches=eyePatches(face,dog,coat);
  const tone=coatTones(face,dog,coat);
  const cheeks=[...face.slice(6).flatMap(row=>[...row.slice(0,4),...row.slice(-4)])].filter(Boolean);
  const nearFace=safePixels(crown).concat(safePixels(face));
  const blacks=nearFace.filter(dark);
  const slate=nearFace.filter(ash);
  const tawny=cheeks.filter(c=>tan(c)&&c[0]-c[2]>47);
  const lights=cheeks.filter(pale);
  const chest=safePixels(bib);
  const cream=chest.filter(c=>lum(c)>140 && chroma(c)<42);
  const socks=Object.values(legs).flatMap(leg=>safePixels(leg.slice(3)));
  const whiteFeet=socks.filter(pale), warmFeet=socks.filter(tan);
  if (mottled && blacks.length>5) dog.accent=display(quantile(blacks,.39));
  if (mottled && slate.length>5) marks.flecks=hex(quantile(slate,.21));
  if (!golden && tawny.length>=4 && (marks.brows || fur.cheeks==='tan' || fur.cheeks==='brown')) {
    marks.cheeks=display(quantile(tawny,.61));
  }
  if (!snowy && !golden && lights.length>=5 && !marks.cheeks) marks.cheeks=display(median(lights));
  if (cream.length>=6 && !snowy && !golden && (marks.chest || fur.chest==='white' || cream.length>chest.length*.24)) {
    marks.chest=display(quantile(cream,.72));
  }
  const tanBib=chest.filter(tan);
  if (deep && tanBib.length>=5 && (marks.brows || fur.chest==='tan') && tanBib.length>cream.length) {
    marks.chest=display(quantile(tanBib,.68));
  }
  if (!golden && warmFeet.length>=4 && (marks.brows || fur.ankles)) marks.ankles=display(median(warmFeet));
  if (!snowy && !golden && whiteFeet.length>=3) marks.paws=display(quantile(whiteFeet,.6));
  if (golden) {
    // A shaded side, mouth or bright toy should not split a single golden coat.
    const chestWarm=chest.filter(c=>tan(c) && lum(c)>108);
    if (chestWarm.length>=10 && !fur.chest) {
      const gold=quantile(chestWarm,.63);
      if (delta(gold,coat)>30) marks.chest=display(gold);
    }
    if (fur.coat==='gold' && !fur.brows && marks.brows && !pale(rgb(marks.brows))) delete marks.brows;
  }
  const acrossNose=(xs,ys)=>ys.flatMap(y=>xs.map(x=>atFace(shift+x,reach+y,.038))).filter(Boolean);
  const under=acrossNose([-.17,-.08,0,.08,.17],[.31,.39,.47,.55]).filter(c=>lum(c)>154 && chroma(c)<45);
  if (!golden && !snowy && under.length>=5 && !marks.muzzleFur) marks.chin=display(quantile(under,.6));
  const mouth=acrossNose([-.4,-.32,.32,.4],[-.17,-.09,.02,.095]);
  const mouthWhite=mouth.filter(pale);
  if (mouthWhite.length>=4 && (marks.blaze || !golden && !snowy)) marks.muzzleFur=display(quantile(mouthWhite,.64));
  const paleGold=mouth.filter(c=>lum(c)>166 && c[0]-c[2]<58 && c[0]>c[2]);
  if (golden && !marks.muzzleFur && paleGold.length>=3) marks.muzzleFur=display(quantile(paleGold,.7));
  const overNose=acrossNose([-.14,-.07,0,.07,.14],[-.44,-.33,-.27]).filter(pale);
  if (thin && overNose.length>=3) marks.bridge=display(median(overNose));
  const center=snout.slice(0,3).flatMap(r=>r.slice(2,4)).filter(Boolean);
  if (!marks.blaze && !golden && center.length>=4 && marks.muzzleFur && lum(median(center))<138) {
    const ridge=quantile(center,.64);
    if (delta(ridge,coat)>38) marks.bridge=display(ridge);
  }
  const nearWhite = c=>pale(c) || (lum(c)>135 && neutrals(c) && !golden);
  const darkCode = side=>{
    if (patches[side] && dark(patches[side])) return side;
    if (deep) return 'C';
    if (mottled) return 'A';
    if (!marks.darkFur && blacks.length>=6) marks.darkFur=display(quantile(blacks,.4));
    return marks.darkFur?'D':'C';
  };
  const lightCode = ()=>{
    if (snowy) return 'C';
    if (mottled || dog.pattern==='tricolor') return 'T';
    if (marks.muzzleFur && nearWhite(rgb(marks.muzzleFur))) return 'M';
    if (marks.cheeks && nearWhite(rgb(marks.cheeks))) return 'Q';
    if (!marks.lightFur && lights.length>=4) marks.lightFur=display(quantile(lights,.6));
    return marks.lightFur?'W':'C';
  };
  const colour=(c,x,y)=>{
    const side=x<6?'R':'L', dx=Math.abs(x-5.5);
    if (eyeCell(x,y)) return '.';
    if (blaze[y]?.includes(x)) {
      if (thin && marks.bridge && y>=5 && c && pale(c)) return 'G';
      return 'F';
    }
    if (!c) return 'C';
    if (patches[side] && dx>=1.5 && delta(c,patches[side])<78 && delta(c,coat)>73) return side;
    if (y===2 || y===3) {
      if (marks.brows && dx>=1.5 && dx<=3.5 && (tan(c) || pale(c)) && delta(c,coat)>56) return 'B';
    }
    const shade=tone(c);
    if (shade) return shade;
    if (golden && dog.pattern==='solid') return 'C';
    if (dark(c) && (deep || mottled || snowy || marks['patch'+side])) return darkCode(side);
    if (mottled && ash(c) && lum(c)<167) return marks.flecks && lum(c)<127 ? 'S':'C';
    if (y>=6 && nearWhite(c) && !snowy) {
      if (dx>=4.5 && reach<.38 && !marks.muzzleFur) return 'C';
      if (dx>=5.5 && !nearWhite(face[y][x===0?1:10]??coat) &&
          !nearWhite(face[y+1]?.[x]??coat) && !nearWhite(face[y-1]?.[x]??coat)) return 'C';
      if (marks.cheeks && nearWhite(rgb(marks.cheeks)) && dx>=2.5) return 'Q';
      return lightCode();
    }
    if (y>=6 && (tan(c) || (lum(c)>53 && c[0]-c[2]>29)) && marks.cheeks && !golden) {
      if (!nearWhite(rgb(marks.cheeks))) return 'Q';
      if (marks.brows && dx<3.5 && y<=7 && lum(c)>98) return 'B';
    }
    if (y<4 && mottled && lum(c)<85) return 'A';
    return dog.pattern==='brindle'?'.':'C';
  };
  const faceCells=face.map((row,y)=>row.map((c,x)=>colour(c,x,y)));
  if (marks.brows && !golden) {
    // A compact pair of dots often sits between two grid centres.
    for (const sign of [-1,1]) {
      const support=[.27,.36,.45].flatMap(x=>[-.24,-.16].map(y=>atFace(x*sign,y,.04)))
        .filter(c=>c && (tan(c)||pale(c)) && delta(c,coat)>58);
      const x=sign===-1?3:8;
      if (support.length>=2 && faceCells[3][x]!=='F') {
        faceCells[3][x]='B';
        if (support.length>=4) for(const col of [x,x+sign]) {
          for(const row of [2,3]) if(faceCells[row][col]!=='F') faceCells[row][col]='B';
        }
      }
    }
  }
  const snoutCells=snout.map((row,y)=>row.map((c,x)=>{
    if (!c) return 'C';
    if (golden && dog.pattern==='solid') return marks.muzzleFur && y>=2?'M':'C';
    if (thin) return marks.bridge && Math.abs(x-2.5)<(y>0?1.5:1)?'G':'C';
    if (marks.blaze && Math.abs(x-2.5)<(y>1?2:1)) return marks.muzzleFur?'M':'F';
    if (marks.bridge && y<3 && Math.abs(x-2.5)<1.5) return 'G';
    if (marks.muzzleFur && nearWhite(c)) return 'M';
    if (marks.muzzleFur && tan(c) && !golden) return 'M';
    if (dark(c) && Math.abs(x-2.5)<=1.5) return marks.bridge?'G':darkCode(x<3?'R':'L');
    return y<2?'C':marks.muzzleFur?'M':'C';
  }));
  const map={face:simplify(faceCells),snout:simplify(snoutCells)};
  if (marks.chest && chest.length>=12) {
    const bibWhite=nearWhite(rgb(marks.chest));
    const isBib=c=>c && (bibWhite ? nearWhite(c) ||
      (cropped || deep) && lum(c)>Math.max(106,lum(coat)+52) && chroma(c)<39 :
      tan(c) || golden);
    const pixels=bib.map(row=>row.map(c=>{
      if (!c) return '.';
      if (golden && !bibWhite) return 'H';
      if (isBib(c)) return 'H';
      if (mottled && dark(c)) return 'A';
      return 'C';
    }));
    // Keep a narrow bib visible when projected onto a two-voxel torso.
    // Fill enclosed holes (leash, buckle) but keep open bands of dark coat.
    const rows = pixels.map(r=>r.filter(k=>k==='H').length);
    const filled=pixels.map((row,j)=>row.map((k,i)=>{
      if (k==='H') return k;
      const above=pixels[j-1]?.[i]==='H',below=pixels[j+1]?.[i]==='H';
      const left=row[i-1]==='H', right=row[i+1]==='H';
      if (above && below && (left || right) || rows[j]>=6 && left && right) return 'H';
      if (k==='.' && (above || below || left || right)) return 'H';
      // Preserve the opening when a band slopes down towards the centre.
      if (below && rows[j+1]>=8) {
        if (row[0]==='H' && row.at(-1)==='H' && rows[j]<6) return Math.abs(i-5.5)>=2.5?'H':k;
        if (rows[j]>=3) return 'H';
      }
      return k;
    }));
    if (rows.some(n=>n>=3)) map.bib=simplify(filled);
  }
  for (const [key,leg] of Object.entries(legs)) {
    if (safePixels(leg).length<10) continue;
    const cells=leg.map((row,y)=>row.map(c=>{
      if (!c) return '.';
      if (marks.paws && (pale(c) || tan(c) && !pale(rgb(marks.paws)) && y>=4)) return 'P';
      if (marks.ankles && tan(c)) return 'K';
      if (golden) return 'C';
      if (marks.paws && nearWhite(c) && y>=4) return 'P';
      return 'C';
    }));
    // A white toe is often shaded or partially out of frame. Keep the
    // terminal patch at least one visible voxel high on a short leg.
    if (cells[5].filter(k=>k==='P').length>=3 && marks.paws && pale(rgb(marks.paws))) {
      for (let x=0;x<4;x++) if (cells[5][x]==='P') cells[4][x]='P';
    }
    map[key]=simplify(cells);
  }
  return map;
}

export function fitMarkings(photo,frame,dog,fur,traits,thin,tailSeen) {
  if (frame.d<22 || traits.view==='back' || traits.view==='side') return;
  const f=film(photo,frame);
  const flanks=f.bib.flatMap(row=>[...row.slice(1,4),...row.slice(-4,-1)]).filter(Boolean);
  const coat=baseColor(dog,fur,f.crown,flanks);
  if (safePixels(f.crown).length<32) return;
  const old=dog.coat;
  dog.coat=dog.pattern==='merle' && ash(coat)?hex(coat):display(coat);
  if (dog.accent===old) dog.accent=dog.coat;
  facialColors(photo,frame,traits,dog,coat);
  ears(frame,f.read,dog,coat);
  const samples=brush(f,dog,coat,fur,thin);
  // A dark coat with tan points gives no evidence for the large white
  // inner curl in the red Shiba template. Keep the tail rig and mark it
  // as inferred, while the face and legs retain their measured colours.
  if (!tailSeen && dog.pattern==='shiba' && dark(coat) && dog.marks.brows &&
      warm(rgb(dog.marks.brows)) && !dog.marks.blaze) {
    dog.pattern='points';
    dog.accent=dog.marks.brows;
  }
  return samples;
}

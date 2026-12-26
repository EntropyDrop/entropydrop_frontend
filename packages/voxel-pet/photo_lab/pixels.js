// The large grids describe image measurements (and the previous JSON format).
// Only the small grids are stored or edited. Texture dimensions come from buildDog.
export const sampleGrids = {
  face:[12,10], bib:[12,8], shoeR:[4,6], shoeL:[4,6], snout:[6,4], lips:[8,4],
};
const sizes = {face:[6,5],bib:[6,4],shoeR:[2,3],shoeL:[2,3]};
const muzzles = {flat:[4,1], short:[3,2], regular:[3,3], long:[3,4]};
export function gridSize(dog,key) {
  const [w,d]=muzzles[dog.muzzle] ?? muzzles.regular;
  if (key==='snout') return [w,d];
  if (key==='lips') return [w,2];
  return sizes[key];
}

export const eyeCell=(x,y)=>y===2 && (x<2 || x>3);
export const noseCell=(w,x)=>x===1 || w===4 && x===2;
export function protectedCell(dog,key,x,y) {
  if (key==='face') return eyeCell(x,y) || y>=3 && Math.abs(x-2.5)<(dog.muzzle==='flat'?2:1);
  const [w,d]=gridSize(dog,'snout');
  return (key==='snout' && y===d-1 || key==='lips' && y===0) && noseCell(w,x);
}

const stripe=k=>k==='F' || k==='G';
const hand=k=>/^[1-4]$/.test(k);
// A thin blaze straddling the midline would disappear (or become twice as
// wide) with independent majority votes. Quantise its width once per row.
// Keep the measured side of the stripe consistent at half-pixel ties.
function blazeRows(face) {
  const rows=Array.from({length:3},(_,y)=>{
    const xs=[];
    for (const row of face.slice(y*2,y*2+2)) {
      for (let i=0;i<row.length;i++) if (stripe(row[i])) xs.push(i+.5);
    }
    return xs;
  });
  const mean=xs=>xs.reduce((sum,x)=>sum+x,0)/xs.length;
  const all=rows.flat();
  const left=all.length>0 && mean(all)<6;
  return rows.map(xs=>{
    if (!xs.length) return [];
    const w=Math.max(1,Math.min(2,Math.round(xs.length/4)));
    const center=(mean(xs)-w)/2;
    const snapped=left ? Math.ceil(center-.5) : Math.round(center);
    const start=Math.max(2,Math.min(4-w,snapped));
    return Array.from({length:w},(_,i)=>start+i);
  });
}

// Exact source-area votes, in integer units even for e.g. a 6×4 sample
// over a 3×3 muzzle. Never average RGB values or invent intermediate colours.
function reduceGrid(dog,key,source) {
  const [w,h]=gridSize(dog,key);
  const dense=key==='face' && source.length===sampleGrids.face[1];
  if (source.length===h && source[0].length===w) return [...source];
  if (key==='lips' && w===3 && source[0].length===8) source=source.map(row=>row.slice(1,-1));
  const sw=source[0].length,sh=source.length;
  const blaze=dense && blazeRows(source);
  const choose=(x,y)=>{
    if (protectedCell(dog,key,x,y)) return '.';
    const counts=new Map();
    for (let j=Math.floor(y*sh/h);j*h<(y+1)*sh;j++) {
      const dy=Math.min((j+1)*h,(y+1)*sh)-Math.max(j*h,y*sh);
      for (let i=Math.floor(x*sw/w);i*w<(x+1)*sw;i++) {
        const k=source[j][i];
        if (k==='.') continue;
        const dx=Math.min((i+1)*w,(x+1)*sw)-Math.max(i*w,x*sw);
        counts.set(k,(counts.get(k)??0)+dx*dy);
      }
    }
    const keys=[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a));
    const custom=keys.find(hand);
    if (custom) return custom;
    if (dense && y<3) {
      if (blaze[y].includes(x)) return (counts.get('G')??0)>(counts.get('F')??0)?'G':'F';
      if (y===1 && (x===1 || x===4) && counts.has('B')) return 'B';
      if (!keys.length) return '.';
      const visible=keys.filter(k=>!stripe(k) && k!=='B');
      const patch=x<3?'R':'L';
      if (counts.has(patch) && counts.get(patch)===counts.get(visible[0])) return patch;
      return visible[0] ?? 'C';
    }
    if (!keys.length) return '.';
    const tied=keys.filter(k=>counts.get(k)===counts.get(keys[0]));
    // Keep the dark edge below the eye and above a sock when half of a
    // cell is coat. This stops a thin highlight from joining the eye.
    if (key==='face' && y===3 && tied.includes('C') && tied.includes('Q')) return 'C';
    if (key.startsWith('shoe') && y===0 && tied.includes('C')) return 'C';
    const priority=key==='bib'?'H':key.startsWith('shoe')?'PK':key==='face'?'QRLA':'GM';
    return [...priority].find(k=>tied.includes(k)) ?? keys[0];
  };
  return Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>choose(x,y)).join(''));
}

export function nativeMap(map,dog) {
  return Object.fromEntries(Object.entries(map).map(([key,rows])=>[key,reduceGrid(dog,key,rows)]));
}

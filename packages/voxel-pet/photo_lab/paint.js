// Paint directly on the editor's six BoxGeometry faces. A colour occupies
// exactly one original texel. The one-pixel gutter replicates each edge.
import { buildDog, disposeDog } from '../src/model.js';
import { pigment } from './markings.js';
import { eyeCell, noseCell } from './pixels.js';

const TOP=2, BOTTOM=3, FRONT=4, BACK=5;
const limit=(n,max)=>Math.min(max-1,Math.max(0,n));
const at=(grid,u,v)=>grid?.[limit(Math.floor(v*grid.length),grid.length)][limit(Math.floor(u*grid[0].length),grid[0].length)];
const byte=n=>Math.min(255,Math.max(0,Math.round(n)));

export function project(dog,model) {
  const masks=dog.markingMap, marks=dog.marks ?? {};
  const chest=model.getObjectByName('Chest'), head=model.getObjectByName('Head');
  const chestWidth=chest.geometry.parameters.width*chest.scale.x;
  const throat=head.parent.position.y+head.position.y-head.geometry.parameters.height/2;
  const end=model.getObjectByName('Breast feathering') ?? chest;
  const bibHeight=throat-end.position.y+end.geometry.parameters.height*end.scale.y/2;
  const colour=key=>pigment(dog,key);
  const maskColour=(grid,u,v)=>colour(at(grid,u,v));
  const face=masks.face;

  return (mesh,side,x,y,w,h)=>{
    const {name}=mesh;
    const u=(x+.5)/w, v=(y+.5)/h;
    const edge=side===0?u:1-u;
    const right=name.endsWith(' R'), which=right?'R':'L';
    const flank=side<TOP;
    if (name==='Collar tag') return marks.tag;
    if (name==='Head') {
      if (side===FRONT) {
        if (eyeCell(x,y)) return;
        const k=at(face,u,v);
        return colour(k);
      }
      if (side===TOP && (v>.56 || Math.abs(u-.5)<.175 && v>.35)) {
        const k=at(face,u,0);
        if (k==='F' && v<.73) return dog.coat;
        if (v>.76 || k==='C' && Math.abs(u-.5)<.175) return colour(k);
      }
      if (flank && edge<.3) return maskColour(face,side===0 ? .97 : .03,v);
    }
    if (name.startsWith('Eyelid mesh ') && side!==BOTTOM) return maskColour(face,(right?0:2/3)+u/3,.30+v*.10);
    if (name.startsWith('Cheek ruff ') && side!==BACK) {
      const depth=flank?edge:side===FRONT?0:1-v;
      if (depth<.86 && side!==TOP) return maskColour(face,right ? .066 : .934,.5+v*.49);
    }
    if (name==='Upper muzzle' && side===TOP) {
      if (y===h-1 && noseCell(w,x)) return;
      return maskColour(masks.snout,u,v);
    }
    if (masks.lips && side===FRONT && ['Upper muzzle','Upper lip','Lower jaw'].includes(name)) {
      if (name==='Upper muzzle' && noseCell(w,x)) return;
      const custom=colour(masks.lips[name==='Lower jaw'?1:0][x]);
      if (custom) return custom;
    }
    if (name==='Lower jaw' && marks.chin && side!==TOP && side!==BACK) {
      if (side===BOTTOM || side===FRONT && Math.abs(u-.5)<.29 || flank && edge<.28) return marks.chin;
      return marks.muzzleFur ?? dog.coat;
    }
    if (/^(Upright ear|Small ear|Ear flap|Ear lobe|Ear fringe|Ear fold|Folded tip|Bat ear|Semi ear) /.test(name)) {
      if (side===FRONT && y>0) {
        const inside = name.startsWith('Bat ear ') ? x===1 :
          /^(Upright ear|Small ear|Semi ear [LR])/.test(name) && x===(right?w-1:0);
        if (inside) return marks.innerEar;
      }
      return marks['ear'+which] ?? marks.earFur;
    }
    if (masks.bib && ['Chest','Breast feathering','Neck ruff','Shoulders','Torso'].includes(name)) {
      const {width,height,depth}=mesh.geometry.parameters;
      const heightAtPixel=mesh.position.y+height*mesh.scale.y*(.5-v);
      const ty=(throat-heightAtPixel-.13)/Math.max(.3,bibHeight-.13);
      if (side===FRONT) {
        const tx=(u-.5)*width*mesh.scale.x/(chestWidth*1.15)+.5;
        if (tx<0 || tx>1) {
          if (dog.pattern==='merle') return;
          if (name==='Neck ruff' && Math.abs(tx-.5)<.64 && ty<.94 && ty>.1) {
            return maskColour(masks.bib,tx,ty);
          }
          return dog.coat;
        }
        if (ty<-.12) return dog.coat;
        return maskColour(masks.bib,tx,ty);
      }
      if (flank && edge*depth*mesh.scale.z<1.15 && ty>=0) {
        return maskColour(masks.bib,side===0?1:0,ty);
      }
    }
    if (name.startsWith('Front leg ') && masks['shoe'+which]) {
      const grid=masks['shoe'+which];
      if (side===TOP) return dog.coat;
      const length=mesh.geometry.parameters.height*mesh.scale.y;
      const hidden=Math.max(0,mesh.position.y+length/2-end.position.y+end.geometry.parameters.height*end.scale.y/2);
      const py=(v*length-hidden)/Math.max(.5,length-hidden);
      return maskColour(grid,flank?(side===0?1:0):side===BACK?1-u:u,side===BOTTOM?1:py);
    }
  };
}

// A single neutral version supplies the editor's original tuft noise and AO
// independent of the preset. In particular, a dark patch cannot tint a new
// white blaze, and a change to the palette never requires rebuilding N donors.
export function applyMarkings(model,dog,legacy) {
  const neutral=buildDog({...dog,pattern:'solid',coat:'#808080',accent:'#808080'});
  const projected=project(dog,model);
  const cache=new Map();
  const channels=color=>{
    if (!cache.has(color)) cache.set(color,color.slice(1).match(/../g).map(s=>parseInt(s,16)));
    return cache.get(color);
  };
  try {
    model.traverse(mesh=>{
      if (!mesh.isMesh || /^(Nose|Eye glint |Tongue |Mouth throat|Collar$|Bandana)/.test(mesh.name)) return;
      const { width:w, height:h, depth:d }=mesh.geometry.parameters;
      const map=mesh.material.map,src=map.image;
      const tw=src.width/3,th=src.height/2;
      if (tw!==Math.max(w,d)+2 || th!==Math.max(h,d)+2) throw Error('贴图尺寸不符。');
      const ctx=src.getContext('2d');
      const ref=neutral.getObjectByName(mesh.name).material.map.image;
      const shading=ref.getContext('2d').getImageData(0,0,src.width,src.height).data;
      const out=ctx.getImageData(0,0,src.width,src.height);
      const faces=[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
      let painted=false;
      for (const [side,[cols,rows]] of faces.entries()) {
        const ox=side%3*tw+1,oy=Math.floor(side/3)*th+1;
        for(let j=-1;j<=rows;j++) for(let i=-1;i<=cols;i++){
          const px=limit(i,cols),py=limit(j,rows);
          const c=projected(mesh,side,px,py,cols,rows) ??
            legacy(dog.marks ?? {},mesh.name,side,px,py,cols,rows);
          if (!c) continue;
          const original=4*((oy+py)*src.width+ox+px);
          const target=4*((oy+j)*src.width+ox+i);
          const base=channels(c);
          // Use neutral shading on the inner ear, whose source is deliberately pink.
          const tinted=Math.abs(shading[original]-shading[original+1])>10 ||
            Math.abs(shading[original+2]-shading[original+1])>10;
          const amount=tinted ? 0 : Math.min(1,(base[0]+base[1]+base[2])/288)*.72;
          for(let k=0;k<3;k++){
            const offset=shading[original+k]-128;
            out.data[target+k]=byte(base[k]+(Math.abs(offset)>53?0:offset*amount));
          }
          painted=true;
        }
      }
      if (painted) {
        ctx.putImageData(out,0,0);
        map.needsUpdate=true;
      }
    });
  } finally {disposeDog(neutral);}
}

import { swatches, pigment } from './markings.js';
import { gridSize, eyeCell, protectedCell, sampleGrids } from './pixels.js';
import { regions } from './settings.js';
import { hex, sample } from './color.js';

const codes=Object.fromEntries(Object.entries(swatches).map(([k,name])=>[name,k]));
const base={coat:'主毛色',accent:'花纹色',trim:'第三色'};
const separate={eyes:'眼睛',leftEye:'左眼',nose:'鼻尖',accessoryColor:'配饰颜色'};
const labels={...base,...separate,...regions};
const inkNames=['paint1','paint2','paint3','paint4'];
function symbolColor(background) {
  const [r,g,b]=background.slice(1).match(/../g).map(pair=>{
    const c=parseInt(pair,16)/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b>.179?'#000000':'#ffffff';
}
function blank(dog,area) {
  const [w,h]=gridSize(dog,area);
  return Array(h).fill('.'.repeat(w));
}

function maps(dog,area) {
  dog.markingMap??={face:blank(dog,'face')};
  return dog.markingMap[area]??=blank(dog,area);
}

export function paintCell(dog,area,x,y,code) {
  if (!Object.hasOwn(sampleGrids,area) || (code!=='.' && !Object.hasOwn(swatches,code))) return false;
  const [w,h]=gridSize(dog,area);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=w || y>=h ||
      protectedCell(dog,area,x,y)) return false;
  if ((dog.markingMap?.[area]?.[y]?.[x]??'.')===code) return false;
  const rows=maps(dog,area);
  rows[y]=rows[y].slice(0,x)+code+rows[y].slice(x+1);
  return true;
}

// Activating a previously undetected region should also work with a detailed
// photo. Keep an existing hand-painted outline when its swatch is re-enabled.
export function enableRegion(dog,key) {
  if (['earL','earR','innerEar','chin','tag','bridge'].includes(key)) maps(dog,'face');
  if (!dog.markingMap || !codes[key]) return;
  const code=codes[key];
  if (Object.values(dog.markingMap).some(rows=>rows.some(row=>row.includes(code)))) return;
  const start=(area,match)=>{
    const [w,h]=gridSize(dog,area);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      if (match(x,y) && !inkNames.includes(swatches[dog.markingMap[area]?.[y]?.[x]])) {
        paintCell(dog,area,x,y,code);
      }
    }
  };
  if (key==='blaze') start('face',(x,y)=>y<3 && (x===2 || x===3));
  if (key==='brows') start('face',(x,y)=>y===1 && (x===1 || x===4));
  if (key==='cheeks') start('face',(x,y)=>y>=3 && (x<2 || x>3));
  if (key==='patchL' || key==='patchR') start('face',(x,y)=>y<3 && (key==='patchR'?x<2:x>=4));
  if (key==='chest') start('bib',x=>x>=1 && x<5);
  if (key==='bridge') start('snout',x=>x===1 || dog.muzzle==='flat' && x===2);
  if (key==='paws' || key==='ankles') for (const area of ['shoeR','shoeL']) {
    start(area,(_,y)=>key==='paws'?y===2:y===1);
  }
}

// Fit a detail view to the photo, keeping its original aspect and handedness.
// The source pixels are retained separately from the canvas and all overlays.
function detailRect({pixels,frame},area) {
  const {width:w,height:h}=pixels;
  let [cx,cy,size]=[w/2,h/2,Math.max(w,h*1.2)];
  if (frame) {
    const {pt,d,nose,at,down}=frame;
    let mid=null;
    if (area==='face') {
      mid=at(0,down(nose)*.35);
      size=d*Math.max(2.52,1.36*(down(nose)+1.22));
    } else if (area==='snout' || area==='lips') {
      mid=at(0,area==='lips' ? .14 : -down(nose)*.32,nose);
      size=d*Math.max(1.32,down(nose)*1.4);
    } else {
      const side=area.endsWith('R')?'R':'L';
      const a=area==='bib'?pt('neck',.35)??at(0,.62,nose):pt('elbow'+side,.35);
      const b=area==='bib'?pt('elbowR',.35):pt('paw'+side,.4);
      if (a && b) {
        mid=[area==='bib'?a[0]:(a[0]+b[0])/2,(a[1]+b[1])/2];
        size=Math.max(d*1.28,Math.hypot(a[0]-b[0],a[1]-b[1])*1.55);
      }
    }
    if (mid) [cx,cy]=mid;
  }
  const width=Math.min(Math.max(w,h*1.2),size), height=width/1.2;
  const start=(c,extent,space)=>extent>space?(space-extent)/2:Math.max(0,Math.min(space-extent,c-extent/2));
  return [start(cx,width,w),start(cy,height,h),width,height];
}

export function createRetouch({current,refresh,reference,requestPick}) {
  const el=id=>document.getElementById(id);
  const area=el('area'), brush=el('brush'), ink=el('ink'), cells=el('cells');
  const history=[];
  let lastArea='', tab=0;
  let crop, detailKey, original;
  const report=msg=>{el('paintStatus').textContent=msg;};
  const currentColor=field=>current()[field] ?? current().marks[field] ?? current().accent;
  function reset(newDog=false) {
    history.length=0;
    if (newDog) {area.value='face';brush.value='paint1';tab=0;detailKey=null;original=null;}
    report('');
  }
  function remember() {
    history.push(structuredClone(current()));
    if (history.length>40) history.shift();
  }
  function applyColor(color) {
    const dog=current(), key=brush.value;
    if (!dog || !Object.hasOwn(labels,key)) return;
    remember();
    if (Object.hasOwn(base,key) || Object.hasOwn(separate,key)) dog[key]=color;
    else dog.marks[key]=color;
    refresh();
    report('已设置'+labels[key]+' '+color.toUpperCase()+'。');
  }
  ink.onchange=()=>applyColor(ink.value);
  el('pipette').onclick=()=>requestPick(labels[brush.value],applyColor);
  function preview() {
    if (!el('retouch').open || detailKey===area.value) return;
    const ref=reference();
    if (!ref.pixels) return;
    if (!original) {
      original=document.createElement('canvas');
      original.width=ref.pixels.width;
      original.height=ref.pixels.height;
      original.getContext('2d').putImageData(ref.pixels,0,0);
    }
    const canvas=el('detailPhoto'),ctx=canvas.getContext('2d');
    crop=detailRect(ref,area.value);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(original,...crop,0,0,canvas.width,canvas.height);
    detailKey=area.value;
  }
  el('retouch').ontoggle=preview;
  el('detailPick').onclick=e=>{
    if (!e.detail || !crop) return el('pipette').click();
    const r=el('detailPhoto').getBoundingClientRect();
    const p=[crop[0]+crop[2]*(e.clientX-r.left)/r.width,crop[1]+crop[3]*(e.clientY-r.top)/r.height];
    const {pixels}=reference();
    const color=sample(pixels,p,Math.max(1,Math.min(pixels.width,pixels.height)/600));
    if (color) applyColor(hex(color));
    else report('这个位置没有足够的颜色信息，请换一个点。');
  };
  el('undoPaint').onclick=()=>{
    if (!history.length) return;
    refresh(history.pop());
    report('已撤销上一步。');
  };
  function draw(x,y) {
    const dog=current(), key=brush.value, code=key==='.'?'.':codes[key];
    if (!dog || !code) return;
    remember();
    if (!paintCell(dog,area.value,x,y,code)) {history.pop();return;}
    if (inkNames.includes(key)) dog.marks[key]??=ink.value;
    refresh();
    report('第 '+(y+1)+' 行，第 '+(x+1)+' 列 · '+(labels[key]??'沿用模板'));
  }
  function makeGrid(id) {
    cells.replaceChildren();
    const [w,h]=gridSize(current(),area.value);
    cells.style.setProperty('--cols',w);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const b=document.createElement('button');
      b.type='button';
      b.dataset.x=x;
      b.dataset.y=y;
      b.onclick=()=>draw(x,y);
      b.onfocus=()=>{
        cells.children[tab].tabIndex=-1;
        tab=y*w+x;
        b.tabIndex=0;
      };
      cells.append(b);
    }
    tab=0;lastArea=id;
    el('gridLabel').textContent=['bib','shoeL','shoeR'].includes(area.value)?'花纹分区':'原版像素';
    el('gridSize').textContent=w+' × '+h+' 格';
  }
  cells.onkeydown=e=>{
    const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if (!move) return;
    e.preventDefault();
    const [w,h]=gridSize(current(),area.value);
    let x=tab%w,y=Math.floor(tab/w);
    while (true) {
      x+=move[0];y+=move[1];
      if (x<0 || x>=w || y<0 || y>=h) return;
      const b=cells.children[y*w+x];
      if (!b.disabled) {b.focus();return;}
    }
  };
  function options(dog) {
    const names=[...inkNames,...Object.keys(base),...Object.keys(regions).filter(k=>
      dog.marks[k] && !inkNames.includes(k)), 'eyes','nose'];
    if (dog.eyeMode==='split') names.push('leftEye');
    if (dog.accessory!=='none') names.push('accessoryColor');
    names.push('.');
    const old=brush.value;
    if (brush.dataset.keys!==names.join(',')) {
      brush.replaceChildren(...names.map(s=>new Option(labels[s]??'沿用模板',s)));
      brush.dataset.keys=names.join(',');
      brush.value=names.includes(old)?old:inkNames[0];
    }
  }
  function sync() {
    const dog=current();
    if (!dog) return;
    options(dog);
    const gridId=area.value+':'+gridSize(dog,area.value).join('x');
    if (gridId!==lastArea) makeGrid(gridId);
    const erase=brush.value==='.', canDraw=erase || !!codes[brush.value];
    preview();
    ink.disabled=el('pipette').disabled=el('detailPick').disabled=erase;
    if (!erase) ink.value=currentColor(brush.value);
    el('inkValue').value=erase?'模板':ink.value.toUpperCase();
    el('brushHelp').textContent=erase?'点击格子，让该处沿用基础花纹。':
      !canDraw?'取色后将更新这个部位。选择自选色可以逐格修正。':
      inkNames.includes(brush.value)?'先取色，再点格子。调整自选色会更新所有用过它的格子。':
      '调整这个颜色会同步更新所有使用它的部位。只改几格可选用自选色。';
    el('undoPaint').disabled=!history.length;
    const key=area.value;
    for (const [i,b] of Array.from(cells.children).entries()) {
      const x=Number(b.dataset.x),y=Number(b.dataset.y);
      const code=dog.markingMap?.[key]?.[y]?.[x]??'.';
      const fixed=protectedCell(dog,key,x,y);
      const eye=key==='face' && eyeCell(x,y);
      const rim=x===0 || x===5;
      const covered=fixed && !eye && key==='face';
      const lipShade=(key==='lips' || covered) && (
        (covered?y===4:y===1) && dog.marks.chin || dog.marks.muzzleFur ||
        (['merle','tricolor'].includes(dog.pattern)?dog.trim:
          ['bicolor','shiba','points','saddle','husky','mask'].includes(dog.pattern)?dog.accent:dog.coat));
      const c=eye ? (rim?'#eeeeee':x>=4 && dog.eyeMode==='split'?dog.leftEye:dog.eyes) :
        fixed ? (covered ? lipShade : dog.nose) : pigment(dog,code) || lipShade;
      const label=covered?'口鼻遮挡，请切换到嘴边与下巴':fixed?(eye?'眼睛':'鼻尖'):
        (c && labels[swatches[code]] || (key==='lips'?'口鼻':'模板'));
      b.disabled=fixed || !canDraw;
      b.tabIndex=i===tab?0:-1;
      const background=c || dog.coat;
      b.style.backgroundColor=background;
      b.style.color=symbolColor(background);
      b.textContent=fixed?'×':!c?'·':inkNames.includes(swatches[code])?code:'';
      b.title='第 '+(y+1)+' 行，第 '+(x+1)+' 列，'+label+(c?' '+c.toUpperCase():'');
      b.setAttribute('aria-label',b.title);
    }
    if (cells.children[tab].disabled) {
      cells.children[tab].tabIndex=-1;
      tab=Math.max(0,[...cells.children].findIndex(b=>!b.disabled));
    }
    if (!cells.children[tab].disabled) cells.children[tab].tabIndex=0;
  }
  area.onchange=brush.onchange=()=>{report('');sync();};
  return { reset, sync, remember };
}

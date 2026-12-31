import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, presetDog } from '../src/config.js';
import { pigment } from './markings.js';
import { hex, sample } from './color.js';
import { paintCell, enableRegion } from './retouch.js';
import { project } from './paint.js';
import { buildDog, disposeDog } from '../src/model.js';
import { faceFrame, fitDog } from './fit.js';
import { colorAt, buildPhotoDog } from './photo-model.js';
import { gridSize } from './pixels.js';
import { readDogConfig, regions, applyCoat, shapeKeys, keepDetails, swapTemplate } from './settings.js';

const points = {eyeR:[.375,.35],eyeL:[.625,.35],nose:[.5,.5],neck:[.5,.74]};
function image(rgb=[24,24,28]) {
  const width = 320, height = 320;
  const data = new Uint8ClampedArray(width*height*4);
  const fill = (x,y,w,h,color) => {
    for (let v=y;v<y+h;v++) for(let u=x;u<x+w;u++) data.set([...color,255],(v*width+u)*4);
  };
  fill(0,0,width,height,rgb);
  return {width,height,data,fill};
}
test('face frame is in pixels, order independent and rejects bad points',()=>{
  const p = {width:640,height:320};
  const f = faceFrame(p,points);
  assert.deepEqual(f.at(.5,0),[400,112]);
  assert.equal(f.d,160);
  assert.deepEqual(faceFrame(p,{...points,eyeR:points.eyeL,eyeL:points.eyeR}).at(.5,0),[400,112]);
  const tilted = faceFrame(p,{eyeL:[.6,.4],eyeR:[.4,.3],nose:[.48,.51]});
  assert(Math.abs(tilted.down(tilted.at(-.5,.73))-.73)<1e-10);
  for (const invalid of [{nose:[.5,.24]},{nose:[.99,.5]},{eyeR:[.625,.35]},{eyeR:[.4,.4,.1]},
                        {nose:[NaN,1]},{nose:[.5,2]},{eyeR:null}]) assert.equal(faceFrame(p,{...points,...invalid}),null);
});
test('cats, multiple animals and unknowns cannot silently use a breed preset',()=>{
  for (const subject of ['other','multiple','unknown']) assert.throws(()=>fitDog(image(),{subject,points}));
  for (const subject of ['other','multiple']) assert.throws(()=>fitDog(image(),{subject:'dog',points,traits:{subject}}));
});
test('synthetic coat samples fit every preset and round trip',()=>{
  const photo=image([162,119,83]);
  for (const base of Object.keys(PRESETS)) {
    const {dog}=fitDog(photo,{subject:'dog',points,traits:{base}});
    assert.equal(dog.preset,base);
    assert.deepEqual(readDogConfig(dog),dog);
  }
});
test('untrusted semantic suggestions cannot replace the sampled coat, preset options or an unseen tail',()=>{
  const v = {subject:'dog',points,traits:{base:'corGi',body:'cat',head:'__proto__',ears:'gone',tail:'stub',accessory:'chain',
    fur:{coat:'white',blaze:'white',chest:'white',earFur:'red'}}};
  const {dog,guessed}=fitDog(image([81,83,87]),v);
  assert.equal(dog.preset,'retriever');
  assert.equal(dog.body,presetDog(dog.preset).body);
  assert.equal(dog.coat,'#515357');
  assert.equal(dog.tail,presetDog(dog.preset).tail);
  assert(guessed.includes('尾巴'));
  assert.equal(dog.accessory,'none');
  assert.deepEqual(dog.marks,{});
  assert.deepEqual(readDogConfig(dog),dog);
});
test('closely aligned brow dots win over the husky fallback, with no false forehead stripe',()=>{
  const photo=image();
  photo.fill(120,88,24,16,[180,129,69]);
  photo.fill(176,88,24,16,[180,129,69]);
  const {dog}=fitDog(photo,{subject:'dog',points,labels:{husky:.65},traits:{blaze:'white'}});
  assert.equal(dog.preset,'shiba');
  assert.equal(dog.marks.brows,'#b48145');
  assert.equal(dog.pattern,'points');
  assert.equal(dog.tail,presetDog('shiba').tail);
  assert(!dog.marks.blaze);
});
test('a narrow stripe requires both local evidence and a semantic hint, and never recolors the body',()=>{
  const photo=image();
  photo.fill(162,75,2,38,[135,140,142]);
  photo.fill(151,122,20,20,[233,235,237]);
  const v={subject:'dog',points,traits:{base:'shepherd',pattern:'bicolor'}};
  assert.equal(fitDog(photo,v).thinBlaze,false);
  const {dog,thinBlaze}=fitDog(photo,{...v,traits:{...v.traits,fur:{blaze:'white'}}});
  assert(thinBlaze);
  assert.equal(dog.pattern,'solid');
  assert.equal(dog.marks.blaze,'#878c8e');
});
test('only measure neck fabric on a confirmed accessory',()=>{
  const photo=image();
  photo.fill(110,242,100,10,[177,30,24]);
  const v={subject:'dog',points,traits:{base:'shepherd'}};
  const first=fitDog(photo,v).dog;
  assert.equal(first.accessory,'none');
  assert.equal(first.accessoryColor,presetDog('shepherd').accessoryColor);
  v.traits.accessory='collar';
  const next=fitDog(photo,v);
  assert.equal(next.dog.accessoryColor,'#b11e18');
  assert(!next.guessed.includes('配饰颜色'));
});
test('import keeps the editor fields and local marks, rejects unsupported values',()=>{
  for(const key of Object.keys(PRESETS)){
    const dog = {...presetDog(key),marks:{patchL:'#543210',back:'#777799'}};
    assert.deepEqual(readDogConfig(JSON.parse(JSON.stringify(dog))),dog);
  }
  for (const invalid of [{preset:'constructor'},{ears:'unknown'},{marks:{tail:'#badbad'}},
     {legScale:56},{bodyScale:150},{coat:['#112233']},{nose:'red'},{marks:null}]) {
    assert.throws(()=>readDogConfig({preset:'shiba',...invalid}));
  }
  assert(!Object.hasOwn(readDogConfig({preset:'shiba',other:'ignored'}),'other'));
});
test('coat transfer keeps only the target’s optional face, ears and proportions',()=>{
  const styled={...presetDog('chihuahua'),ears:'bat',earStyle:'butterfly',faceStyle:'chihuahua',
    headHeight:'tall',bodyLength:'long'};
  const original=presetDog('shiba');
  const copied=applyCoat(styled,original);
  const restored=applyCoat(original,copied);
  for (const key of ['faceStyle','earStyle','headHeight','bodyLength']) {
    assert.equal(copied[key],styled[key]);
    assert(!Object.hasOwn(restored,key));
  }
  assert.equal(restored.ears,original.ears);
});
test('face paint cannot overwrite sclera, irises, the nose, or tongue',()=>{
  const marks=Object.fromEntries(Object.keys(regions).map(name=>[name,'#12ba42']));
  for (const x of [0,1,4,5]) assert.equal(colorAt(marks,'Head',4,x,2,6,5),undefined);
  for (const w of [3,4]) for(const x of w===4?[1,2]:[1]) {
    assert.equal(colorAt(marks,'Upper muzzle',4,x,0,w,1),undefined);
    assert.equal(colorAt(marks,'Upper muzzle',2,x,2,w,3),undefined);
  }
  assert.equal(colorAt(marks,'Tongue',4,0,0,1,1),undefined);
  assert.equal(colorAt({patchL:'#fefeff'},'Head',4,5,1,6,5),'#fefeff');
  assert.equal(colorAt({patchL:'#fefeff'},'Head',4,0,1,6,5),undefined);
});
test('all presets accept all local colors and preserve their atlas gutters',()=>{
  // Track the actual canvas compositor without a GPU or a canvas dependency.
  const old=globalThis.document;
  globalThis.document={createElement(tag){
    assert.equal(tag,'canvas');
    const pixels=[];
    const ctx={
      fillRect(x,y){ (pixels[y]??=[])[x]=this.fillStyle; },
      drawImage(src,sx,sy,sw,sh,x,y){
        assert(src.pixels[sy]?.[sx]);
        pixels[y][x]=src.pixels[sy][sx];
      }
    };
    return {pixels,getContext:()=>ctx};
  }};
  try {
    const marks=Object.fromEntries(Object.keys(regions).map((name,i)=>[name,i%2?'#dd8855':'#aa7799']));
    for (const id of Object.keys(PRESETS)) {
      const dog={...presetDog(id),marks};
      const m=buildPhotoDog(dog);
      try {
        const {pixels,width,height}=m.getObjectByName('Head').material.map.image;
        const x=width/3+1,y=height/2+1;
        assert.equal(pixels[y+2][x+1],dog.eyes);
        assert.equal(pixels[y+2][x+4],dog.eyeMode==='split'?dog.leftEye:dog.eyes);
        assert.equal(pixels[y][x+2],pixels[y-1][x+2]);
        assert.equal(pixels[y][x+5],pixels[y][x+6]);
        assert(m.getObjectByName('EyelidR') && m.getObjectByName('JawRig'));
      } finally { disposeDog(m); }
    }
  } finally {
    if(old) globalThis.document=old;
    else delete globalThis.document;
  }
});

test('one-sided black, brown and slate islands use the measured side without colouring its mirror',()=>{
  for (const [x,code,c] of [[85,'R',[43,40,39]],[85,'R',[174,104,39]],[193,'L',[155,156,160]]]) {
    const photo=image([240,239,238]);
    photo.fill(x,52,48,99,c);
    const {dog}=fitDog(photo,{subject:'dog',points,traits:{pattern:'patches',fur:{coat:'white'}}});
    const row=dog.markingMap.face[1], eye=code==='L'?4:1;
    assert.equal(row[eye],code);
    assert.equal(row[5-eye],'C');
    assert.equal(pigment(dog,code),hex(c));
    assert.equal(dog.coat,'#f0efee');
    assert.deepEqual(readDogConfig(dog),dog);
  }
  const photo=image([43,40,39]);
  photo.fill(85,52,48,99,[174,104,39]);
  const {dog}=fitDog(photo,{subject:'dog',points,traits:{pattern:'points',fur:{coat:'black'}}});
  assert.equal(dog.markingMap.face[1][1],'R');
  assert.equal(dog.markingMap.face[1][5],'C');
});
test('a displaced blaze is continuous and stays on its measured side',()=>{
  const photo=image([43,40,39]);
  photo.fill(169,52,14,99,[240,239,238]);
  const {dog}=fitDog(photo,{subject:'dog',points,traits:{pattern:'bicolor',fur:{coat:'black'}}});
  assert.equal(dog.marks.blaze,'#f0efee');
  for(const row of dog.markingMap.face.slice(0,3)) {
    assert.equal(row.indexOf('F'),3);
    assert.equal(row.lastIndexOf('F'),3);
  }
  assert(!dog.markingMap.bib);
});
test('a white bib intersection preserves the black band and independent paws',()=>{
  const photo=image([41,41,41]);
  const limbs={...points,neck:[.50,.62],elbowR:[.33,.78],elbowL:[.67,.78],kneeR:[.33,.85],kneeL:[.67,.85],
    pawR:[.33,.96],pawL:[.67,.96]};
  photo.fill(120,187,80,19,[235,235,235]);
  photo.fill(89,230,142,19,[235,235,235]);
  photo.fill(86,288,40,32,[238,238,238]);
  const {dog}=fitDog(photo,{subject:'dog',points:limbs,traits:{fur:{coat:'black',chest:'white',paws:'white'}}});
  const {bib,shoeR,shoeL}=dog.markingMap;
  assert(bib.at(0).includes('H') && bib.at(-1).includes('H'));
  assert(bib.slice(1,3).some(r=>r==='C'.repeat(6)));
  assert.equal(shoeR.at(-1),'PP');
  assert.equal(shoeL.at(-1),'CC');
});
test('red fabric, grass, alpha edges and unreliable poses cannot become face patches',()=>{
  const photo=image([240,239,238]);
  photo.fill(85,52,48,99,[240,15,25]);
  photo.fill(193,52,48,99,[20,230,15]);
  const {dog}=fitDog(photo,{subject:'dog',points,traits:{pattern:'solid',fur:{coat:'white'}}});
  assert(!dog.marks.patchL && !dog.marks.patchR);
  assert(!dog.markingMap.face.join('').match(/[RL]/));
  for(const view of ['side','back']) assert(!fitDog(photo,{subject:'dog',points,traits:{view}}).dog.markingMap);
  assert(!fitDog(photo,{subject:'dog',points:{}}).dog.markingMap);
  for(let i=3;i<photo.data.length;i+=4) photo.data[i]=0;
  assert(!fitDog(photo,{subject:'dog',points}).dog.markingMap);
  assert.equal(sample(photo,[100,100],3),null);
});
test('eye colour requires paired local evidence and excludes white glints',()=>{
  const photo=image([40,40,40]);
  const v={subject:'dog',points,traits:{eyes:'blue'}};
  const initial=fitDog(photo,v).dog.eyes;
  photo.fill(112,106,16,13,[98,137,173]);
  assert.equal(fitDog(photo,v).dog.eyes,initial);
  photo.fill(192,106,16,13,[98,137,173]);
  photo.fill(196,110,3,3,[255,255,255]);
  assert.equal(fitDog(photo,v).dog.eyes,'#6289ad');
});
test('data-only maps have fixed sizes, allowed swatches, and deep-copy on load',()=>{
  const d=fitDog(image(),{subject:'dog',points}).dog;
  const map=d.markingMap;
  const loaded=readDogConfig(d);
  assert.deepEqual(loaded,d);
  loaded.markingMap.face[0]='1'.repeat(6);
  assert.notEqual(loaded.markingMap.face[0],map.face[0]);
  for (const bad of [null,[],{}, {face:'xx'}, {face:map.face.slice(0,4)},
      {...map,unexpected:['XX']}, {...map,bib:Array(4).fill('!'.repeat(6))},
      {...map,shoeL:Array(3).fill(0)}, {...map,face:Array(10).fill('x'.repeat(12))},
      {...map,snout:Array(4).fill('C'.repeat(9))}]) {
    assert.throws(()=>readDogConfig({...d,markingMap:bad}),/参数格式/);
  }
});
test('retouch preserves the iris, muzzle tip and a custom swatch during region edits',()=>{
  const dog={...presetDog('shiba'),marks:{paint1:'#ffddee'}};
  assert.equal(paintCell(dog,'face',1,2,'1'),false);
  assert.equal(paintCell(dog,'face',2,3,'1'),false);
  assert.equal(paintCell(dog,'snout',1,gridSize(dog,'snout')[1]-1,'1'),false);
  assert.equal(paintCell(dog,'lips',1,0,'1'),false);
  assert.equal(paintCell(dog,'face',6,0,'C'),false);
  assert.equal(paintCell(dog,'face',0,0,'?'),false);
  assert.equal(paintCell(dog,'any',1,1,'C'),false);
  assert.equal(paintCell(dog,'face',2,0,'1'),true);
  enableRegion(dog,'blaze');
  dog.marks.blaze='#eeeeee';
  assert.equal(dog.markingMap.face[0].slice(2,4),'1F');
  assert.equal(pigment(dog,'1'),'#ffddee');
  assert.equal(paintCell(dog,'face',2,0,'.'),true);
  assert.equal(paintCell(dog,'lips',1,1,'1'),true);
  assert.equal(dog.markingMap.lips[1][1],'1');
  assert.equal(dog.markingMap.face[4][2],'.');
  assert.deepEqual(readDogConfig(dog),dog);
});
test('dense imports preserve narrow blazes, single-pixel brows, manual ink and the original swatches',()=>{
  const base={...presetDog('shiba'),muzzle:'regular',marks:{paint1:'#38ff29',brows:'#dd8531',blaze:'#f7f6f2'}};
  const map={
    face:['1CCCCFFCCCCC','CCCCCFFCCCCC','CCCCCFFCCCCC','CCBCCCFCCBCC','....CCFC....','....CCFC....',
      'CCCCCCCCCCCC','CCCCCCCCCCCC','CCCCCCCCCCCC','CCCCCCCCCCCC'],
    bib:Array(8).fill('CCCCHHHHCCCC'),
    lips:['.11.....','........','...11...','...11...'],
    snout:Array(4).fill('CCGGCC'),shoeR:Array(6).fill('PPPP')
  };
  const dog=readDogConfig({...base,markingMap:map});
  assert.deepEqual(dog.markingMap.face,['1CCFCC','CBCFBC','..CF..','CC..CC','CC..CC']);
  assert.deepEqual(dog.markingMap.bib,Array(4).fill('CCHHCC'));
  assert.deepEqual(dog.markingMap.lips,['1..','.1.']);
  assert.deepEqual(dog.markingMap.snout,['CGC','CGC','C.C']);
  assert.deepEqual(dog.markingMap.shoeR,['PP','PP','PP']);
  assert.deepEqual(dog.marks,base.marks);
  assert.deepEqual(readDogConfig(dog),dog);
  assert.equal(map.face[0].length,12);
  for(const bad of [ {...map,bib:dog.markingMap.bib}, {...map,lips:['CC']},
    {...map,shoeR:Array(6).fill('CC?C')}, {...map,unknown:[]} ]) {
    assert.throws(()=>readDogConfig({...base,markingMap:bad}),/参数格式/);
  }
});
test('texture transfers preserve every shape parameter, including the collar and muzzle grid',()=>{
  const source={...presetDog('shiba'),accessory:'none',marks:{paint1:'#446699'}};
  paintCell(source,'lips',0,1,'1');
  paintCell(source,'snout',0,0,'1');
  const old=structuredClone(source);
  for (const id of Object.keys(PRESETS)) {
    const target={...presetDog(id),bodyScale:85,legScale:120,accessory:'collar',accessoryColor:'#fe3419',marks:{tag:'#4a55ca'}};
    const out=applyCoat(target,source);
    for(const key of shapeKeys) assert.equal(out[key],target[key]);
    assert.equal(out.accessoryColor,target.accessoryColor);
    assert.equal(out.marks.tag,target.marks.tag);
    assert.equal(out.coat,source.coat);
    assert.equal(out.pattern,source.pattern);
    assert.equal(out.markingMap.lips[1][0],'1');
    assert.equal(out.markingMap.snout[0][0],'1');
    assert.deepEqual(readDogConfig(out),out);
  }
  assert.deepEqual(source,old);
});
test('fitting directly on a locked rig keeps the source colours and targets its muzzle only once',()=>{
  const photo=image([40,39,38]);
  photo.fill(150,30,20,145,[226,229,233]);
  const traits={base:'frenchie',muzzle:'flat',pattern:'bicolor',fur:{coat:'black',blaze:'white'}};
  const analysis={subject:'dog',points,traits};
  const auto=fitDog(photo,analysis).dog;
  const target={...presetDog('shiba'),muzzle:'long',fur:'wire',legScale:115,bodyScale:125};
  const locked=fitDog(photo,analysis,target).dog;
  assert.equal(auto.muzzle,'flat');
  assert.deepEqual(locked.marks,auto.marks);
  for(const key of shapeKeys) assert.equal(locked[key],target[key]);
  assert.deepEqual(readDogConfig(locked),locked);
  assert.equal(locked.markingMap.snout.length,4);
  assert(locked.markingMap.snout.slice(0,3).some(row=>/[MFG]/.test(row[1])));
  assert.equal(locked.markingMap.snout.at(-1)[1],'.');
  assert.throws(()=>fitDog(photo,{subject:'other'},target),/没有识别到狗狗/);
});

test('photo paint keeps the original geometry, UVs and texel dimensions on every preset',()=>{
  const old=globalThis.document;
  globalThis.document={createElement(){
    const ctx={
      fillRect(){},
      getImageData(x,y,w,h){return {data:new Uint8ClampedArray(w*h*4).fill(128)};},
      putImageData(){}
    };
    return {getContext:()=>ctx};
  }};
  try {
    const source=fitDog(image([84,66,58]),{subject:'dog',points}).dog;
    for(const id of Object.keys(PRESETS)) {
      const base={...presetDog(id),accessory:'collar'};
      const dog=applyCoat(base,source);
      const original=buildDog(dog),painted=buildPhotoDog(dog);
      try {
        let count=0;
        original.traverse(()=>count++);
        painted.traverse(node=>{
          count--;
          const before=original.getObjectByName(node.name);
          assert.equal(node.parent?.name,before.parent?.name);
          assert(node.position.equals(before.position));
          assert(node.quaternion.equals(before.quaternion));
          assert(node.scale.equals(before.scale));
          if(!node.isMesh) return;
          for(const name of ['position','normal','uv']) {
            assert.deepEqual(node.geometry.attributes[name].array,before.geometry.attributes[name].array);
          }
          assert.deepEqual(node.geometry.index.array,before.geometry.index.array);
          const map=node.material.map,ref=before.material.map;
          assert.equal(map.image.width,ref.image.width);
          assert.equal(map.image.height,ref.image.height);
          assert.equal(map.magFilter,ref.magFilter);
          assert.equal(map.minFilter,ref.minFilter);
          assert.equal(map.generateMipmaps,false);
        });
        assert.equal(count,0);
      } finally {disposeDog(original);disposeDog(painted);}
    }
  } finally {if(old)globalThis.document=old;else delete globalThis.document;}
});
test('all 24 rigs project original-size maps with protected eye and nose texels',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>({fillRect(){}})})};
  try {
    for (const id of Object.keys(PRESETS)) {
      const dog={...presetDog(id),marks:{paint1:'#36d9ba',paint2:'#dc1744'},markingMap:{
        face:Array(5).fill('111222'),shoeR:Array(3).fill('11'),shoeL:Array(3).fill('22'),
        bib:Array(4).fill('111222')
      }};
      const [mw,md]=gridSize(dog,'snout');
      dog.markingMap.snout=Array(md).fill('1'.repeat(mw));
      dog.markingMap.lips=Array(2).fill(mw===4?'1122':'112');
      const model=buildDog(dog);
      try {
        const p=project(dog,model);
        const head=model.getObjectByName('Head');
        for(let i=0;i<6;i++) for(let j=0;j<5;j++) {
          const eye=j===2&&(i<2||i>3);
          assert.equal(p(head,4,i,j,6,5),eye?undefined:i<3?'#36d9ba':'#dc1744');
        }
        assert.equal(p(head,0,0,0,5,5),'#dc1744');
        assert.equal(p(head,1,4,0,5,5),'#36d9ba');
        const snout=model.getObjectByName('Upper muzzle');
        const {width:w,depth:d}=snout.geometry.parameters;
        assert.deepEqual([mw,md],[w,d]);
        assert.equal(p(snout,2,1,d-1,w,d),undefined);
        assert.equal(p(snout,4,1,0,w,1),undefined);
        assert.equal(p(snout,4,0,0,w,1),'#36d9ba');
        assert.equal(p(model.getObjectByName('Lower jaw'),4,w-1,0,w,1),'#dc1744');
        assert.equal(p(snout,2,0,d-1,w,d),'#36d9ba');
        assert.equal(p(model.getObjectByName('Front leg R'),4,1,1,2,4),'#36d9ba');
        assert.equal(p(model.getObjectByName('Front leg L'),4,1,1,2,4),'#dc1744');
      } finally {disposeDog(model);}
    }
  } finally {if(old)globalThis.document=old;else delete globalThis.document;}
});

test('unknown breed is identified as a fallback, separate from a visual recommendation',()=>{
  const photo=image([122,126,127]);
  const data={subject:'dog',points,labels:[]};
  const quick=fitDog(photo,data);
  assert.equal(quick.origin,'fallback');
  assert.equal(quick.dog.preset,'retriever');
  assert(quick.guessed.includes('尾巴') && quick.guessed.includes('四肢'));
  const suggested=fitDog(photo,{...data,traits:{base:'jackRussell'}});
  assert.equal(suggested.origin,'traits');
  assert.equal(suggested.dog.preset,'jackRussell');
});

test('region locks reproject selected details without modifying either photo or unrelated regions',()=>{
  const old={...presetDog('aussie'),eyes:'#2d5125',eyeMode:'split',leftEye:'#62b5ea',
    accessory:'collar',marks:{paint1:'#d72465',brows:'#e2692e',patchL:'#302411',paws:'#ffebce',
      muzzleFur:'#efd9c8',chest:'#f0eee2'}};
  paintCell(old,'face',0,0,'1');
  paintCell(old,'face',1,1,'B');
  paintCell(old,'face',4,0,'L');
  paintCell(old,'snout',0,0,'M');
  paintCell(old,'shoeL',1,2,'P');
  const next={...presetDog('pug'),marks:{brows:'#aaaabb',chest:'#456abc',paint2:'#624314'}};
  paintCell(next,'face',4,1,'B');
  const a=structuredClone(old),b=structuredClone(next);
  assert.deepEqual(keepDetails(next,old,[]),next);
  assert.deepEqual(keepDetails(next,null,['eyes']),next);
  const full=keepDetails(next,old,['eyes','brows','patches','snout','painted','feet']);
  assert.equal(full.eyes,old.eyes);
  assert.equal(full.leftEye,old.leftEye);
  assert.equal(full.eyeMode,'split');
  assert.equal(full.preset,'pug');
  assert.equal(full.marks.chest,next.marks.chest);
  assert.equal(full.marks.brows,old.marks.brows);
  assert.equal(full.markingMap.face[0][0],'1');
  assert.equal(full.markingMap.face[1][1],'B');
  assert.equal(full.markingMap.face[1][4],'.');
  assert.equal(full.markingMap.face[0][4],'L');
  assert.equal(full.markingMap.shoeL[2][1],'P');
  assert.equal(full.markingMap.snout[0].length,4);
  assert.deepEqual(readDogConfig(full),full);
  for (const id of Object.keys(PRESETS)) {
    const swapped=swapTemplate(old,id);
    assert.equal(swapped.preset,id);
    assert.equal(swapped.accessory,'collar');
    assert.equal(swapped.leftEye,old.leftEye);
    assert.deepEqual(swapped.marks,old.marks);
    assert.equal(swapped.markingMap.face[0][0],'1');
    assert.deepEqual(readDogConfig(swapped),swapped);
  }
  assert.deepEqual(old,a);
  assert.deepEqual(next,b);
});

// Extract only local surface contrast. Keep illumination, skin tone,
// dye and print boundaries out of the laminated fabric and skin map.
// The artwork was drawn on orthographic renders of each rig.
import {readFileSync,writeFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {MathUtils} from 'three'
import {tile,zone} from './art.mjs'
import {legStudy} from './leg-study.mjs'
const {clamp,smoothstep}=MathUtils
const source=new URL('../../design/materials/',import.meta.url)
const save=(name,width,height,data)=>writeFileSync(new URL('../../web/visuals/'+name+'.png',import.meta.url),
  PNG.sync.write({width,height,data},{colorType:0,inputColorType:0}))

function swatch(out,w,name,cols,start=0,classify){
  const png=PNG.sync.read(readFileSync(new URL(name+'.png',source)))
  for(let k=0;k<cols;k++){
    const image=tile(png,k,0,cols,1,classify)
    const {lum,type,layers,average,W,H}=image
    const origin=start*w+Math.floor(k*png.width/cols+.5)
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
      const i=x+y*W,tag=type[i]
      if(!tag||(!start&&tag!==1&&tag!==4&&tag!==5))continue
      const layer=layers[tag-1]
      const high=average(layer,x,y,1,7)
      const mid=average(layer,x,y,8,93)
      const low=average(layer,x,y,23,300)
      const broad=average(layer,x,y,59,530)
      if(!high||!low||!mid||!broad)continue
      const same=type[i-1]===tag&&type[i+1]===tag&&type[i-W]===tag&&type[i+W]===tag
      const skin=tag===1
      const fine=1.18*(lum[i]-high)+1.12*(high-mid)
      const relief=(mid-low)*(skin?.52:.93)+(low-broad)*(skin?.14:.41)
      const ratio=((same?fine:0)+relief)/Math.max(skin?98:52,broad)
      // Discard the high-contrast lit edge against paper. It is not
      // an anatomical feature and would create a second silhouette.
      let support=1
      for(const d of [2,4])if(!type[i-d]||!type[i+d]||!type[i-d*W]||!type[i+d*W])support*=.44
      if(!skin&&!start)support*=smoothstep(broad,30,53)*.78+.22
      out[origin+y*w+x]=clamp(Math.round(128+465*support*ratio),0,255)
    }
  }
}
// The empty corner above the shoulder in each study holds the same
// embroidered crest. Only the coverage is needed in the grayscale atlas.
const mark=await loadImage(readFileSync(new URL('../../web/home/assets/mark.svg',import.meta.url)))
const ctx=createCanvas(128,128).getContext('2d')
ctx.drawImage(mark,0,0,128,128)
const rgba=ctx.getImageData(0,0,128,128).data
function crest(out,width){
  for(let y=0;y<128;y++)for(let x=0;x<128;x++)out[y*width+x]=rgba[(y*128+x)*4+3]
}
if(!process.argv.includes('--female')){
  const out=Buffer.alloc(1792*1920,128)
  swatch(out,1792,'upper',3)
  swatch(out,1792,'trousers',4,924)
  crest(out,1792)
  save('fiber',1792,1920,out)
}

// The top half uses a three-view study in the same spread as the bind
// mesh. Keep the high-frequency strands at the crown separate from skin.
const out=Buffer.alloc(1536*2048,128)
swatch(out,1536,'leotard',3,0,(r,g,b,y)=>{
  if(y<266&&r<158&&r>b)return 5
  if(b>r*1.3&&b>g*1.07)return 4
  return zone(r,g,b)
})
legStudy(PNG.sync.read(readFileSync(new URL('legs.png',source))),out)
crest(out,1536)
save('female-fiber',1536,2048,out)

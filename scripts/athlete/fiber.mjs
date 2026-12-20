// Extract only local surface contrast. Keep illumination, skin tone,
// dye and print boundaries out of the laminated fabric and skin map.
// Both artwork sheets were drawn on orthographic renders of this rig.
import {readFileSync,writeFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import {MathUtils} from 'three'
import {tile} from './art.mjs'
const {clamp,smoothstep}=MathUtils
const w=1792,h=1920
const out=Buffer.alloc(w*h,128)
const source=new URL('../../design/materials/',import.meta.url)

function swatch(name,cols,start){
  const png=PNG.sync.read(readFileSync(new URL(name+'.png',source)))
  for(let k=0;k<cols;k++){
    const image=tile(png,k,0,cols,1)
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
swatch('upper',3,0)
swatch('trousers',4,924)
writeFileSync(new URL('../../studies/physics/visuals/fiber.png',import.meta.url),
  PNG.sync.write({width:w,height:h,data:out},{colorType:0,inputColorType:0}))

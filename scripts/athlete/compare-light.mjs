// Pool the masked interior pixels of all views to check exposure by
// material. This is a diagnostic for the lighting, not a similarity score.
// Generate sheets first with node scripts/render-study.mjs --sheets <dir>.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {PNG} from 'pngjs'
import {zone} from './art.mjs'
import {names} from '../../studies/physics/visuals/stills.js'

const dir=process.argv[2]||'design/renders/practice'
const materials=['excluded','skin','trousers','socks','navy','orange']

function sample(folder){
  const hist=materials.map(()=>new Uint32Array(256))
  for(const name of Object.keys(names)){
    const {data,width:w,height:h}=PNG.sync.read(readFileSync(join(folder,name+'.png')))
    const mask=new Uint8Array(w*h)
    for(let i=0;i<mask.length;i++)mask[i]=zone(data[i*4],data[i*4+1],data[i*4+2])
    // Skip antialiased edges and samples on a material boundary.
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,k=mask[i]
      if(!k||mask[i-1]!==k||mask[i+1]!==k||mask[i-w]!==k||mask[i+w]!==k)continue
      const luma=.28*data[i*4]+.64*data[i*4+1]+.08*data[i*4+2]
      hist[k][Math.round(luma)]++
    }
  }
  return hist.map((counts,k)=>{
    const total=counts.reduce((a,b)=>a+b)
    if(k&&!total)throw Error('No samples for '+materials[k])
    return [.1,.5,.9].map(fraction=>{
      let count=0
      return counts.findIndex(v=>(count+=v)>=total*fraction)
    })
  })
}

const reference=sample('design/reference-turns'),model=sample(dir)
console.log('Brightness from 0 to 255, at the 10th, 50th and 90th percentiles')
console.log('Material      Artwork         3D')
for(let i=1;i<materials.length;i++){
  console.log(materials[i].padEnd(13),reference[i].join(' / ').padEnd(15),model[i].join(' / '))
}

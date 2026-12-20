// npm run bake. All input is original art or the rig used in the game.
import {writeFile} from 'node:fs/promises'
import {Group,MathUtils} from 'three'
import {shape,ambient} from './project.mjs'
import {transfer} from './art.mjs'
import {displayRig} from '../../studies/physics/visuals/rig.js'
import {names,setStill} from '../../studies/physics/visuals/stills.js'

const dir=new URL('../../studies/physics/visuals/',import.meta.url)
const pivot=new Group(),rig=displayRig()
pivot.add(rig.root)
const registration={},order=Object.keys(names)
const data=[],samples=112
const {clamp}=MathUtils
let layout
for(const name of order){
  setStill(pivot,rig,name)
  const model=shape(pivot)
  const {count,list,kind}=model
  const maps=transfer(name,model)
  const ao=ambient(model,samples)
  registration[name]=maps.registration
  const pattern=list.map(({m})=>m.geometry.attributes.position.count)
  if(layout&&pattern.join()!=layout.join())throw new Error('Mesh order changed')
  layout=pattern
  const plane=new Uint8Array(count)
  let sum=0,texture=0
  for(let i=0;i<count;i++){
    const tag=kind[i]
    const strength=[.50,.81,.85,.63,.62][tag]
    const gain=[1.02,1.08,1.04,1.03,1.02][tag]
    const detail=maps.detail[i]*[0,1.56,2.05,1.6,0][tag]
    const value=(1-strength*ao[i])*gain*(1+detail)
    sum+=ao[i];texture+=Math.abs(detail)
    plane[i]=clamp(Math.round(value*160),38,254)
  }
  console.log(name.padEnd(9),'occlusion', (sum/count).toFixed(3),'detail',(texture/count).toFixed(4),
    'visible skin / trousers / socks (%)',maps.coverage.join(' '))
  data.push(plane)
}
const file=name=>new URL(name,dir)
await writeFile(file('shading.bin'),Buffer.concat(data))
await writeFile(file('shading.json'),JSON.stringify({layout,order,samples})+'\n')
await writeFile(file('registration.json'),JSON.stringify(registration,null,1)+'\n')

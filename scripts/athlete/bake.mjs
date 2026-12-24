// npm run bake. All input is original art or the rig used in the game.
import {writeFile} from 'node:fs/promises'
import {Group,MathUtils} from 'three'
import {shape,ambient} from './project.mjs'
import {transfer} from './art.mjs'
import {contact,withoutHands} from './contact.mjs'
import {displayRig} from '../../web/visuals/rig.js'
import {names,setStill} from '../../web/visuals/stills.js'

const dir=new URL('../../web/visuals/',import.meta.url)
const female=process.argv.includes('--female')
const pivot=new Group(),rig=displayRig(female?'female':'male')
pivot.add(rig.root)
const registration={},order=Object.keys(names)
const data=[],samples=112,grips=[],uncovered=[]
const {clamp}=MathUtils
const strength=[.58,.935,.954,.71,.87],gain=[1.055,1.08,1.015,1.015,.986]
const textureScale=[0,.32,0,1.12,0]
function brightness(tag,occlusion,contact,detail=0){
  // The cloth receives the tight shadow of each gripping finger.
  const shade=tag===2?.82:.61
  const value=(1-strength[tag]*occlusion)*gain[tag]*(1+detail)*(1-contact*shade)
  return clamp(Math.round(value*160),22,254)
}
let layout
for(const name of order){
  setStill(pivot,rig,name)
  const model=shape(pivot)
  const {count,list,kind}=model
  // The ten full-pose paintings belong to the original fit. The leotard
  // and leg studies use a fixed atlas, built separately by fiber.mjs.
  const maps=female?null:transfer(name,model)
  const ao=ambient(model,samples)
  const local=contact(model)
  if(maps)registration[name]=maps.registration
  const pattern=list.map(({m})=>m.geometry.attributes.position.count)
  if(layout&&pattern.join()!=layout.join())throw new Error('Mesh order changed')
  layout=pattern
  const plane=new Uint8Array(count)
  let sum=0,texture=0
  for(let i=0;i<count;i++){
    const tag=kind[i]
    // Arm and leg detail is now carried by the unrolled surface atlas.
    // Keep a low-frequency contribution for the hands and non-UV regions.
    const detail=maps?maps.detail[i]*textureScale[tag]:0
    sum+=ao[i];texture+=Math.abs(detail)
    plane[i]=brightness(tag,ao[i],local[i],detail)
  }
  // The approach swings the arms away from the thighs. Keep a little
  // contact shade in the neutral studies without baking a dark palm
  // onto exposed skin for the entire stride.
  const swing=female&&(name==='straight'||name==='standing')
  if(name==='pike'||name==='tuck'||swing){
    // Store only the extra light the trousers receive as the hands lift.
    // Other materials need no extra bytes in the embedded bake.
    const open=withoutHands(model)
    const ambientOpen=ambient(open,samples),localOpen=contact(open)
    const values=[]
    for(let i=0;i<count;i++)if(kind[i]===2){
      const free=brightness(kind[i],ambientOpen[i],localOpen[i])
      const extra=Math.max(0,free-plane[i])
      if(swing)plane[i]+=Math.round(.85*extra)
      else values.push(extra)
    }
    if(!swing){
      grips.push(name)
      uncovered.push(Uint8Array.from(values))
    }
  }
  console.log(name.padEnd(9),'occlusion', (sum/count).toFixed(3),'detail',(texture/count).toFixed(4),
    maps?'visible skin / trousers / socks (%) '+maps.coverage.join(' '):'')
  data.push(plane)
}
const file=name=>new URL((female?'female-':'')+name,dir)
await writeFile(file('shading.bin'),Buffer.concat([...data,...uncovered]))
await writeFile(file('shading.json'),JSON.stringify({layout,order,samples,grips})+'\n')
if(!female)await writeFile(file('registration.json'),JSON.stringify(registration,null,1)+'\n')

// Make an honest same-scale comparison. Earlier frames can be generated
// in a checkout of athlete-v1 with npm run turns, then passed as --before.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {renderer} from './offscreen.mjs'

const args=process.argv.slice(2)
const flag=name=>args.includes(name)?args[args.indexOf(name)+1]:null
const source=flag('--before')
const output=flag('--out')||'design/renders/comparisons'
const plan=[
  ['twist',45,'upper'],['seat',0,'whole'],['tuck',45,'whole'],
  ['standing',90,'whole'],['pike',0,'whole'],['twist',90,'upper'],
  ['tuck',90,'whole'],['tuck',0,'whole'],['tuck',225,'whole'],['tuck',315,'whole'],
  ['puck',45,'whole'],['takeoff',90,'whole'],['straight',45,'whole'],
  ['front',0,'whole'],['back',0,'whole']
]
const image=async path=>(await readFile(path)).toString('base64')
await mkdir(output,{recursive:true})
await renderer('visuals/review.js',async invoke=>{
  await invoke('start')
  for(const [name,angle,area] of plan){
    const previous=source?await image(join(source,name,String(angle).padStart(3,'0')+'.png')):null
    const reference=await image('design/reference-turns/'+name+'.png')
    const png=await invoke('panel',name,angle,area,previous,reference)
    await writeFile(join(output,name+'-'+angle+'.png'),Buffer.from(png,'base64'))
    console.log(name,angle)
  }
})

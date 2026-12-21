// Orbit to a registered view and pause for a second at its painted angle.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {renderer,movie} from './offscreen.mjs'

const plan=[
  ['tuck',0,45],['tuck',45,90],['tuck',180,225],['pike',-45,0],
  ['twist',0,45],['puck',90,45],['seat',45,0],['takeoff',45,90],
  ['front',-45,0],['back',45,0],['straight',90,45],['standing',45,90]
]
const root='design/renders'
const dir=join(root,'frames','matches')
await mkdir(dir,{recursive:true})
let frame=0
await renderer('visuals/review.js',async invoke=>{
  await invoke('start')
  for(const [i,[name,from,to]] of plan.entries()){
    const art=await readFile('design/reference-turns/'+name+'.png','base64')
    await invoke('startMatch',name,from,to,art,i+1,plan.length)
    let jpg
    for(let j=0;j<60;j++){
      if(j<30){
        const t=.5-.5*Math.cos(Math.PI*j/29)
        jpg=Buffer.from(await invoke('matchFrame',from+(to-from)*t),'base64')
      }
      await writeFile(join(dir,String(frame++).padStart(3,'0')+'.jpg'),jpg)
    }
    console.log(name,to,frame)
  }
})
movie(join(dir,'%03d.jpg'),join(root,'reference-match.mp4'),30,frame)

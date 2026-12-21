// Render all requested camera bearings in 3D, retaining one lossless PNG
// per angle. No interpolated frames or duplicated 360° endpoint.
import {mkdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {renderer,movie} from './athlete/offscreen.mjs'

const args=process.argv.slice(2)
const target='design/renders/turns'
await mkdir(target,{recursive:true})
await renderer('visuals/sheets.js',async invoke=>{
  const names=await invoke('start')
  for(const name of args.length?args:names){
    if(!names.includes(name))throw RangeError(name)
    const frames=join('design/renders/frames',name)
    const tall=['standing','takeoff','straight','twist'].includes(name)
    const wide=['pike','front','back'].includes(name)
    const [w,h]=tall?[768,1280]:wide?[1344,864]:name==='seat'?[1232,1008]:[948,1120]
    const unique=new Set()
    await mkdir(frames,{recursive:true})
    for(let angle=0;angle<360;angle++){
      const data=Buffer.from(await invoke('bearing',name,angle,w,h),'base64')
      unique.add(createHash('sha256').update(data).digest('hex'))
      await writeFile(join(frames,String(angle).padStart(3,'0')+'.png'),data)
      if((angle+1)%90===0)console.log(name,angle+1,'of 360')
    }
    if(unique.size!==360)throw Error(name+' has a repeated frame')
    movie(join(frames,'%03d.png'),join(target,name+'.mp4'))
    console.log(name,'verified 360 unique bearings')
  }
})

import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {renderer,movie} from './athlete/offscreen.mjs'

// Each take samples the same Free Play inputs on the 200 Hz simulation
// clock. The second shot reviews the same skill slowly from a closer view.
const shots={
  seat:[[1100,1710,.73,false],[1240,1462,.22,true]],
  twist:[[32,480,.73,false],[103,350,.31,true]],
  tuck:[[789,1340,.73,false],[938,1288,.35,true]],
  pike:[[790,1350,.73,false],[882,1338,.23,true]]
}
const names=process.argv.slice(2)
const target='design/renders/motion'
await mkdir(target,{recursive:true})
await renderer('render-study.js',async invoke=>{
  await invoke('start')
  for(const name of names.length?names:Object.keys(shots)){
    if(!Object.hasOwn(shots,name))throw RangeError(name)
    const dir='design/renders/frames/'+name+'-motion'
    await mkdir(dir,{recursive:true})
    let n=0
    for(const [first,last,speed,close] of shots[name]){
      const count=Math.round((last-first)*30/(200*speed))
      for(let i=0;i<count;i++){
        const tick=first+Math.round(i*(last-first)/count)
        const {info,pixels}=await invoke('motion',name,tick,close)
        if(!Number.isFinite(info.com))throw Error('Missing frame '+tick)
        await writeFile(join(dir,String(n++).padStart(3,'0')+'.jpg'),Buffer.from(pixels,'base64'))
      }
      console.log(name,close?'review':'live',count,'frames')
    }
    movie(join(dir,'%03d.jpg'),join(target,name+'.mp4'),30,n)
    if(name==='pike'){
      const {pixels}=await invoke('motion',name,1152,true)
      await writeFile(join(target,'pike.jpg'),Buffer.from(pixels,'base64'))
    }
    console.log('Verified',name,n,'frames')
  }
})

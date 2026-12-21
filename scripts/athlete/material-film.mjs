// Pass the root of the athlete-v1 checkout. Load both playable athletes
// into one browser page, then draw both views on each comparison frame.
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {gameRoot} from './game-root.mjs'
import {renderer,movie} from './offscreen.mjs'

const [before,option]=process.argv.slice(2)
if(!before)throw Error('Pass the earlier Tramped checkout as the first argument')
const alias={'earlier-athlete':resolve(gameRoot(before),'visuals/athlete.js')}
const root='design/renders',dir=join(root,'frames','materials')
await mkdir(dir,{recursive:true})
await renderer('../scripts/athlete/material-view.js',async invoke=>{
  const {shots,length}=await invoke('start')
  const total=shots*length
  for(let i=0;i<total;i++){
    if(option==='--stills'&&i%length%15!==0&&i%length!==length-1)continue
    const bytes=await invoke('frame',i)
    await writeFile(join(dir,String(i).padStart(3,'0')+'.png'),Buffer.from(bytes,'base64'))
    if((i+1)%length===0)console.log(i+1,'of',total)
  }
  if(option!=='--stills')movie(join(dir,'%03d.png'),join(root,'material-study.mp4'),30,total)
},{alias})

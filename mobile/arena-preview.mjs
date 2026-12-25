// Optional art export. App builds use the checked-in images, just like the home poster.
import {mkdir,writeFile} from 'node:fs/promises'
import {renderer} from '../scripts/athlete/offscreen.mjs'
import {arenas} from '../web/arenas/catalog.js'

const vault=process.argv.includes('--vault')
const output=new URL(vault?'../web/home/arenas/':'./modules/arena/ios/ArenaPreviews/',import.meta.url)
await mkdir(output,{recursive:true})
await renderer('../mobile/arena-preview.js',async draw=>{
  for(const {id} of arenas){
    for(const sport of vault?['vault']:['trampoline','dmt']){
      const frames=await draw('preview',id,sport)
      for(const [format,data] of Object.entries(frames)){
        if(process.argv.includes('--female')&&format!=='female')continue
        const file=new URL(id+'-'+sport+'-'+format+'.webp',output)
        await writeFile(file,Buffer.from(data,'base64'))
      }
      console.log(id,sport)
    }
  }
})

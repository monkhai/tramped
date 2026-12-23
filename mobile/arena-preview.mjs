// Optional art export. App builds use the checked-in images, just like the home poster.
import {mkdir,writeFile} from 'node:fs/promises'
import {renderer} from '../scripts/athlete/offscreen.mjs'
import {arenas} from '../web/arenas/catalog.js'

const output=new URL('./modules/arena/ios/ArenaPreviews/',import.meta.url)
await mkdir(output,{recursive:true})
await renderer('../mobile/arena-preview.js',async draw=>{
  for(const id of [...arenas.map(a=>a.id),'male','female']){
    const athlete=id==='male'||id==='female'
    for(const sport of ['trampoline','dmt']){
      const frames=await draw('preview',athlete?'gym':id,sport,athlete?id:null)
      for(const [format,data] of Object.entries(frames)){
        const file=new URL(id+'-'+sport+'-'+format+(athlete?'.png':'.jpg'),output)
        await writeFile(file,Buffer.from(data,'base64'))
      }
      console.log(id,sport)
    }
  }
})

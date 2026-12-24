// Optional art export. Guides are separate from the checked-in paintings.
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {renderer} from './offscreen.mjs'

const output=process.argv[2]??'design/renders/practice'
await mkdir(output,{recursive:true})
await renderer('../scripts/athlete/material-guides.js',async draw=>{
  for(const [name,upper] of [['legs',false],['leotard',true]]){
    const pixels=await draw('draw',upper)
    await writeFile(join(output,name+'-guide.png'),Buffer.from(pixels,'base64'))
  }
})

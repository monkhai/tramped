// Draw the real game meshes into a detached canvas without the HUD.
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {renderer} from './athlete/offscreen.mjs'

const sheets=process.argv[2]==='--sheets'
const args=process.argv.slice(sheets?3:2)
const output=args[0]||'design/renders/practice'
await mkdir(output,{recursive:true})
await renderer(sheets?'visuals/sheets.js':'render-study.js',async invoke=>{
  const names=await invoke('start')
  const frames=args.slice(1)
  for(const name of frames.length?frames:names){
    const {pixels,info}=await invoke('draw',name)
    await writeFile(join(output,name+'.png'),Buffer.from(pixels,'base64'))
    console.log(name,JSON.stringify(info))
  }
})

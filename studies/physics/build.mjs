import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {ids} from '../../transition/motion.js'
import {validClip} from '../../transition/clips.js'
const path=name=>fileURLToPath(new URL(name,import.meta.url))
const read=name=>readFile(path(name),'utf8')
const saved={}
for(const id of ids){
  try{
    const clip=JSON.parse(await read('../../design/transitions/'+id+'.json'))
    if(!validClip(clip,id))throw Error('Invalid saved transition '+id)
    saved[id]=clip
  }catch(error){if(error.code!=='ENOENT')throw error}
}
const bundle=await build({entryPoints:[path('./practice.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],loader:{'.png':'dataurl'},minify:true,write:false,
  define:{__CLIPS__:JSON.stringify(saved)},format:'iife',legalComments:'inline'})
const script=bundle.outputFiles[0].text.replaceAll('</script','<\\/script')
const license=await read("../../node_modules/three/LICENSE")
const page=(await read('./template.html')).replace('/* BUNDLE */',()=>script)
  .replace('/* STYLE */',await read('./hud.css'))
  .replace('/* LICENSE */',()=>license)
await writeFile(path('./index.html'),page)

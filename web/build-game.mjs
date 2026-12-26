import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../engine/bundle.mjs'
import {savedClips} from '../transition/saved-clips.mjs'

// Double Mini and Vault share the same offline page format and arena UI.
export async function buildGame(base,styles=['game.css']){
  const path=name=>fileURLToPath(new URL(name,base))
  const read=name=>readFile(path(name),'utf8')
  const bundle=await build({entryPoints:[path('game.js')],bundle:true,platform:'browser',
    define:{__CLIPS__:JSON.stringify(await savedClips())},
    target:['es2021','safari16'],...engineBundle,minify:true,write:false})
  const page=await read('template.html')
  const sheets=[...styles,'../arenas/picker.css','../arenas/wardrobe.css']
  const style=(await Promise.all(sheets.map(read))).join('')
  const license=await read('../../node_modules/three/LICENSE')
  const script=bundle.outputFiles[0].text.replaceAll('</script','<\\/script')
  await writeFile(path('index.html'),page.replace('/* STYLE */',()=>style)
    .replace('/* LICENSE */',()=>license).replace('/* GAME */',()=>script))
}

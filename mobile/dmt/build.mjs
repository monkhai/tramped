import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const path=name=>fileURLToPath(new URL(name,import.meta.url))
const read=filename=>readFile(path(filename),'utf8')
const bundle=await build({entryPoints:[path('game.mjs')],platform:'browser',bundle:true,write:false,
  ...engineBundle,target:['es2021','safari16'],minify:true,define:{__CLIPS__:JSON.stringify(await savedClips()),
    __DMT_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null)}})
const style=await read('game.css')+await read('../../web/arenas/picker.css')+
  await read('../../web/arenas/wardrobe.css')+await read('../../web/dmt/bed-preview.css')
const license=await read('../../node_modules/three/LICENSE')
const page=(await read('template.html'))
  .replace('/* STYLE */',()=>style)
  .replace('/* LICENSE */',()=>license)
  .replace('/* GAME */',()=>bundle.outputFiles[0].text.replaceAll('</script','<\\/script'))
await mkdir(path('build'),{recursive:true})
await writeFile(path('build/DoubleMini.html'),page)
console.log('Built offline Double Mini for iOS · '+(Buffer.byteLength(page)/1e6).toFixed(2)+' MB')

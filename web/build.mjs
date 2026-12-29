import {engineBundle} from '../engine/bundle.mjs'
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {savedClips} from '../transition/saved-clips.mjs'
const path=name=>fileURLToPath(new URL(name,import.meta.url))
const read=name=>readFile(path(name),'utf8')
const saved=await savedClips()
const bundle=await build({entryPoints:[path('./practice.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],...engineBundle,minify:true,write:false,
  define:{__GAME_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null),
    __CLIPS__:JSON.stringify(saved)},format:'iife',legalComments:'inline'})
const script=bundle.outputFiles[0].text.replaceAll('</script','<\\/script')
const license=await read("../node_modules/three/LICENSE")
const page=(await read('./template.html')).replace('/* BUNDLE */',()=>script)
  .replace('/* STYLE */',await read('./hud.css')+await read('./arenas/picker.css')+await read('./arenas/wardrobe.css'))
  .replace('/* LICENSE */',()=>license)
await writeFile(path('./index.html'),page)

// Embed the reference paintings in the viewer only. Free Play needs just
// the baked mesh detail, and each page can still open directly from disk.
const study=await build({entryPoints:[path('./visuals/viewer.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],loader:{'.png':'dataurl','.bin':'binary'},minify:true,write:false,
  format:'iife',legalComments:'inline'})
const viewer=(await read('./visuals/viewer.html'))
  .replace('/* BUNDLE */',()=>study.outputFiles[0].text.replaceAll('</script','<\\/script'))
  .replace('/* STYLE */',await read('./visuals/viewer.css'))
  .replace('/* LICENSE */',()=>license)
await writeFile(path('./turntable.html'),viewer)

import {engineBundle} from '../../engine/bundle.mjs'
import {previewStats} from '../../scripts/preview.mjs'
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const path=name=>fileURLToPath(new URL(name,import.meta.url))
const preview=previewStats()
const bundle=await build({entryPoints:[path('game.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],...engineBundle,define:{__PREVIEW_STATS__:String(preview)},minify:true,write:false})
const page=await readFile(path('template.html'),'utf8')
const style=await readFile(path('game.css'),'utf8')+(preview?await readFile(path('../preview-stats.css'),'utf8'):'')
const license=await readFile(path('../../node_modules/three/LICENSE'),'utf8')
await writeFile(path('index.html'),page.replace('/* STYLE */',()=>style).replace('/* LICENSE */',()=>license)
  .replace('/* GAME */',()=>bundle.outputFiles[0].text.replaceAll('</script','<\\/script')))

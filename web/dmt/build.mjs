import {engineBundle} from '../../engine/bundle.mjs'
import {build} from 'esbuild'
import {embedArtwork} from '../../scripts/venue/embed.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {savedClips} from '../../transition/saved-clips.mjs'
const path=name=>fileURLToPath(new URL(name,import.meta.url))
const bundle=await build({entryPoints:[path('game.js')],bundle:true,platform:'browser',
  define:{__FILM_CAST__:'true',__CLIPS__:JSON.stringify(await savedClips()),
    __DMT_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null)},
  target:['es2021','safari16'],...engineBundle,plugins:[embedArtwork],loader:{...engineBundle.loader,'.webp':'dataurl'},minify:true,write:false})
const page=await readFile(path('template.html'),'utf8')
const style=await readFile(path('../hud.css'),'utf8')+await readFile(path('game.css'),'utf8')+await readFile(path('../arenas/picker.css'),'utf8')+await readFile(path('../arenas/wardrobe.css'),'utf8')+
  await readFile(path('bed-preview.css'),'utf8')
const license=(await Promise.all([
  '../../node_modules/three/LICENSE','../cast/ORIGIN.md','../cast/LICENSE.txt'
].map(file=>readFile(path(file),'utf8')))).join('\n\n')
await writeFile(path('index.html'),page.replace('/* STYLE */',()=>style).replace('/* LICENSE */',()=>license)
  .replace('/* GAME */',()=>bundle.outputFiles[0].text.replaceAll('</script','<\\/script')))

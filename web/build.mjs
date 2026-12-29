import {engineBundle} from '../engine/bundle.mjs'
import {build} from 'esbuild'
import {embedArtwork} from '../scripts/venue/embed.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {savedClips} from '../transition/saved-clips.mjs'
const path=name=>fileURLToPath(new URL(name,import.meta.url))
const read=name=>readFile(path(name),'utf8')
const saved=await savedClips()
const bundle=await build({entryPoints:[path('./practice.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],...engineBundle,plugins:[embedArtwork],loader:{...engineBundle.loader,'.webp':'dataurl'},minify:true,write:false,
  define:{__FILM_CAST__:'true',__GAME_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null),
    __CLIPS__:JSON.stringify(saved)},format:'iife',legalComments:'inline'})
const script=bundle.outputFiles[0].text.replaceAll('</script','<\\/script')
const license=(await Promise.all([
  read('../node_modules/three/LICENSE'),read('./cast/ORIGIN.md'),read('./cast/LICENSE.txt')
])).join('\n\n')
const page=(await read('./template.html')).replace('/* BUNDLE */',()=>script)
  .replace('/* STYLE */',await read('./hud.css')+await read('./arenas/picker.css')+await read('./arenas/wardrobe.css'))
  .replace('/* LICENSE */',()=>license)
await writeFile(path('./index.html'),page)

// The viewer shares the athlete and light field with Free Play. The
// reference paintings are only included here, the rooms only in play.
const study=await build({define:{__FILM_CAST__:'true'},entryPoints:[path('./visuals/viewer.js')],bundle:true,platform:'browser',
  target:['es2021','safari16'],plugins:[embedArtwork],loader:{'.png':'dataurl','.webp':'dataurl','.bin':'binary'},minify:true,write:false,
  format:'iife',legalComments:'inline'})
const viewer=(await read('./visuals/viewer.html'))
  .replace('/* BUNDLE */',()=>study.outputFiles[0].text.replaceAll('</script','<\\/script'))
  .replace('/* STYLE */',await read('./visuals/viewer.css'))
  .replace('/* LICENSE */',()=>license)
await writeFile(path('./turntable.html'),viewer)

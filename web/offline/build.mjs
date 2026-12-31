// A portable folder for file://. The start page and the two game pages
// share one classic script, so the archive only carries one copy of each
// asset. Only the entry module for the current page is evaluated.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'
import {embedArtwork} from '../../scripts/venue/embed.mjs'

import {previewStats} from '../../scripts/preview.mjs'

const preview=previewStats()
const here=name=>new URL(name,import.meta.url)
const out=name=>here('Tramped/'+name)
const read=name=>readFile(here(name),'utf8')
const license=(await Promise.all([
  '../../node_modules/three/LICENSE','../cast/ORIGIN.md','../cast/LICENSE.txt'
].map(read))).join('\n\n')
const logo=(await read('../home/assets/tramped.svg')).replaceAll('#f6f5ed','#182237')
await mkdir(out('games/dmt/'),{recursive:true})
await build({
  entryPoints:[fileURLToPath(here('launch.js'))],
  outfile:fileURLToPath(out('games/tramped.js')),bundle:true,format:'iife',minify:true,
  platform:'browser',target:['es2021','safari16'],legalComments:'inline',
  define:{__PREVIEW_STATS__:String(preview),__CONTACT_REVIEW__:'false',__FILM_CAST__:'true',__GAME_REVISION__:JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA||null),
    __CLIPS__:JSON.stringify(await savedClips())},
  ...engineBundle,plugins:[embedArtwork],loader:{...engineBundle.loader,'.webp':'dataurl'}
})
async function page(id,path,source,styles,script){
  const css=(await Promise.all(styles.map(read))).join('\n')
  const back=id==='trampoline'?'../Start.html':'../../Start.html'
  const html=(await read(source)).replace('<!-- LOGO -->',()=>logo)
    .replace(/<div class="brand">(.+?)<\/div>/,
      '<a class="brand" data-kit-home href="'+back+'" title="Change competition kit" aria-label="Change competition kit" style="color:inherit;text-decoration:none">$1</a>')
    .replace('/* STYLE */',()=>css).replace('/* LICENSE */',()=>license)
    .replace(/<script>\/\* (BUNDLE|GAME) \*\/<\/script>/,
      '<script data-page="'+id+'" src="'+script+'"></script>')
  if(!html.includes('data-page="'+id+'"'))throw Error('Missing script slot in '+source)
  await writeFile(out(path),html)
}
const shared=['../arenas/picker.css','../arenas/wardrobe.css']
if(preview)shared.push('../preview-stats.css')
await page('start','Start.html','start.html',['start.css'],'games/tramped.js')
await page('trampoline','games/index.html','../template.html',['../hud.css','../camera-controls.css',...shared],'tramped.js')
await page('dmt','games/dmt/index.html','../dmt/template.html',['../hud.css','../dmt/game.css',...shared,'../dmt/examples.css'],'../tramped.js')

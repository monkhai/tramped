import {build} from 'esbuild'
import {readFile, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const file = path => new URL(path, import.meta.url)
const read = path => readFile(file(path),'utf8')
const bundle = await build({
  entryPoints:[fileURLToPath(file('game.js'))], bundle:true, platform:'browser',
  define:{__CLIPS__:JSON.stringify(await savedClips())},
  target:['es2021','safari16'], ...engineBundle, minify:true, write:false
})
const css = await read('../hud.css') + await read('game.css')
const license = await read('../../node_modules/three/LICENSE')
const page = await read('template.html')
await writeFile(file('index.html'),page.replace('/* STYLE */', () => css)
  .replace('/* LICENSE */', () => license)
  .replace('/* GAME */', () => bundle.outputFiles[0].text.replaceAll('</script','<\\/script')))

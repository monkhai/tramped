import {build} from 'esbuild'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {compareFilm} from './references.js'
import {gameRates} from './timing.mjs'
const file=name=>fileURLToPath(new URL(name,import.meta.url))
const read=(name,encoding='utf8')=>readFile(file(name),encoding)
const {outputFiles}=await build({
  entryPoints:[file('app.js')],platform:'browser',target:['es2021','safari16'],
  bundle:true,format:'iife',minify:true,write:false,
  define:{FILM_FIT:JSON.stringify(compareFilm()),TIMING_RATES:JSON.stringify(await gameRates())}
})
const html=(await read('template.html'))
  .replace('ICON_DATA',await read('../../web/home/assets/favicon.svg','base64'))
  .replace('BRAND_DATA',await read('../../web/home/assets/tramped.svg','base64'))
  .replace('THREE_LICENCE',await read('../../node_modules/three/LICENSE'))
  .replace('/* STYLES */',await read('study.css'))
  .replace('/* PROGRAM */',()=>outputFiles[0].text.replaceAll('</script','<\\/script'))
await mkdir(file('../../dist'),{recursive:true})
await writeFile(file('../../dist/rotation.html'),html)
console.log('Built offline rotation lab in dist/rotation.html')

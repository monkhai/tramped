import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const file=name=>fileURLToPath(new URL(name,import.meta.url))
const read=name=>readFile(file(name),'utf8')
const bundle=await build({
  entryPoints:[file('./editor.js')],platform:'browser',target:['es2021','safari16'],
  bundle:true,loader:{'.png':'dataurl'},format:'iife',minify:true,write:false,legalComments:'inline'
})
const css=(await read('../pose/editor.css'))+'\n'+await read('./studio.css')
const script=bundle.outputFiles[0].text.replaceAll('</script','<\\/script')
const license=await read('../node_modules/three/LICENSE')
const page=(await read('./index.html')).replace('/* STYLE */',()=>css)
  .replace('/* BUNDLE */',()=>script).replace('/* LICENSE */',()=>license)
await writeFile(file('../transition-studio.html'),page)

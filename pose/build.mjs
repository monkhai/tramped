import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const file = path => fileURLToPath(new URL(path, import.meta.url))
const {outputFiles} = await build({
  entryPoints: [file('./editor.js')], platform: 'browser', target: ['es2021','safari16'],
  bundle: true, loader: {'.obj':'text','.png':'dataurl'}, format: 'iife', minify: true, write: false, legalComments:'inline'
})
const read = path=>readFile(file(path), 'utf8')
const page=(await read('index.html'))
const css=await read('editor.css')
const license=await read('../node_modules/three/LICENSE')
const script=outputFiles[0].text.replaceAll('</script','<\\/script')
await writeFile(file('../pose-studio.html'),page.replace('/* STYLE */',()=>css).replace('/* BUNDLE */',()=>script).replace('/* LICENSE */',()=>license))

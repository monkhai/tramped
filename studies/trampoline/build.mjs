import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const file=name=>fileURLToPath(new URL(name,import.meta.url))
const {outputFiles}=await build({
  entryPoints:[file('app.js')],platform:'browser',target:['es2021','safari16'],
  bundle:true,format:'iife',minify:true,write:false
})
const shell=await readFile(file('template.html'),'utf8')
const license=await readFile(file('../../node_modules/three/LICENSE'),'utf8')
const script=outputFiles[0].text.replaceAll('</script','<\\/script')
await writeFile(file('index.html'),shell.replace('/* PROGRAM */',()=>script).replace('THREE_LICENCE',()=>license))

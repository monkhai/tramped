import {build} from 'esbuild'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {engineBundle} from '../engine/bundle.mjs'

// The offline demo keeps the posing rig and removes the gameplay fabric
// maps, cloth shader and dynamic shadow pass from the shipped bundle.
const previewAthlete={name:'preview-athlete',setup(build){
  const path=fileURLToPath(new URL('./arena-preview-athlete.js',import.meta.url))
  build.onResolve({filter:/(?:^|\/)visuals\/athlete\.js$/},()=>({path}))
}}

export async function nativeArenaPreview(clips){
  const entry=fileURLToPath(new URL('./arena-preview.js',import.meta.url))
  const bundle=await build({entryPoints:[entry],platform:'browser',bundle:true,write:false,
    ...engineBundle,plugins:[previewAthlete],target:['es2021','safari16'],minify:true,define:{__CLIPS__:JSON.stringify(clips)}})
  const license=await readFile(new URL('../node_modules/three/LICENSE',import.meta.url),'utf8')
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Arena preview</title>
<style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#101e32}
canvas{display:block;width:100vw;height:100vh}
</style>
<canvas></canvas>
<script>${bundle.outputFiles[0].text.replaceAll('</script','<\\/script')}</script>
<!-- ${license} -->
</html>`
}

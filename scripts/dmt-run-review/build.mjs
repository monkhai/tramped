// Bundle two versions of the real Double Mini renderer for offline review.
// Keep the comparison camera and the old stride out of the playable game.
import {execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {engineBundle} from '../../engine/bundle.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const here=dirname(fileURLToPath(import.meta.url))
const root=join(here,'../..'),game=join(root,'web/dmt')
const before='ca82af03736044374d4ac0f9f80fbd1aba50217e'
const original=name=>execFileSync('git',['show',before+':web/dmt/'+name],{cwd:root,encoding:'utf8'})
const target=process.argv[2]
if(!target)throw Error('Pass a destination HTML file')
function pane(source){
  // Both canvases live inside the same viewport. Only this build lets
  // the caller pass a closer side camera in place of the gameplay view.
  const call='view(camera,g,mode,focusX,y)'
  if(!source.includes(call))throw Error('Update the review camera adapter for arena.js')
  return source.replaceAll('innerWidth','canvas.clientWidth').replaceAll('innerHeight','canvas.clientHeight')
    .replace('[-bayWidth,bayWidth]','[-bayWidth,bayWidth,-2*bayWidth,2*bayWidth]')
    .replace(call,'if(typeof mode==="function")mode(camera,g);else '+call)
}
const result=await build({
  entryPoints:[join(here,'study.js')],bundle:true,platform:'browser',minify:true,write:false,
  define:{__CLIPS__:JSON.stringify(await savedClips())},target:['es2021','safari16'],
  ...engineBundle,plugins:[{name:'stride-pair',setup(b){
    b.onResolve({filter:/^before:/},({path})=>({path:path.slice(7),namespace:'archive'}))
    b.onLoad({filter:/.*/,namespace:'archive'},({path})=>{
      const source=original(path)
      return {contents:path==='arena.js'?pane(source).replace('./stride.js','before:stride.js'):source,resolveDir:game}
    })
    b.onLoad({filter:/web\/dmt\/arena\.js$/},async({path})=>({contents:pane(await readFile(path,'utf8'))}))
  }}]
})
const shell=await readFile(join(here,'page.html'),'utf8')
const license=await readFile(join(root,'node_modules/three/LICENSE'),'utf8')
await writeFile(resolve(target),shell.replace('/* LICENSE */',()=>license)
  .replace('/* REVIEW */',()=>result.outputFiles[0].text.replaceAll('</script','<\\/script')))

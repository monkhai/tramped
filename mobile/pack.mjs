import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
import {ids} from '../transition/motion.js'
import {existsSync} from 'node:fs'
const saved={}
for(const id of ids){
  const file='../design/transitions/'+id+'.json'
  if(existsSync(file))saved[id]=JSON.parse(readFileSync(file,'utf8'))
}
// Adapt only the browser renderer, keeping rig, bed, placement and camera intact.
const result=await build({entryPoints:['game.js'],bundle:true,write:false,format:'iife',minify:true,target:'safari16',
 // Three initializes a loading manager even though all data is local.
 banner:{js:'globalThis.AbortController ??= class { signal={aborted:false}; abort(){this.signal.aborted=true} };'},
 define:{__CLIPS__:JSON.stringify(saved)},
 plugins:[{name:'metal',setup(b){
  b.onLoad({filter:/physics\/input-clock\.js$/},({path})=>({
    contents:readFileSync(path,'utf8')
      .replace('  const recent = []',readFileSync('hold-history.txt','utf8')+'  const recent = []')
      .replace(/recent\.push\(\{time:previous,[^\n]+\n[^\n]+/, 'recent.push(remember(game,now))')
  }))
  b.onLoad({filter:/physics\/anatomy\.js$/},({path})=>({
    contents:readFileSync(path,'utf8').replace('  let minY = Infinity',"  if(globalThis.arenaSupport){\n"+readFileSync('support.txt','utf8')+"  }\n  let minY = Infinity")
  }))
  b.onLoad({filter:/pose\/athlete\.js$/},({path})=>({
    contents:readFileSync(path,'utf8').replace('    coords.needsUpdate = true',`    coords.needsUpdate = true
    if(bends.length&&globalThis.arenaSkin){
      if(!g.attributes.normal)g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(count*3),3))
      return
    }`)
  }))
  // Lower tessellation only for the display meshes. Keep the simulation socks intact.
  b.onLoad({filter:/\/(body|trousers|bed)\.js$/},({path})=>{
    if(path.includes('decomp'))return
    let contents=readFileSync(path,'utf8')
    contents=contents.replace('const nx=128,nz=64','const nx=32,nz=16')
      .replace('steps:72, spacing:.004','steps:16, spacing:.034')
      .replace('const {refined,indices}=subdivide(base)','const refined=base.vertices,indices=base.faces.flatMap(([a,b,c,d])=>[a,b,c,a,c,d])')
      .replace('it<22','it<2')
    if(path.endsWith('body.js'))contents=contents.replace('  function deform(){',readFileSync('skin.txt','utf8')+'  function fallback(){').replace('return {deform,dress}', 'return {deform:globalThis.arenaSkin?deform:fallback,dress}')
    return {contents}
  })
  b.onLoad({filter:/physics\/scene\.js$/},({path})=>{
    const contents=readFileSync(path,'utf8')
      .replace('const focus=shot?.focus', 'let focus=shot?.focus')
      .replace('const distance=11.6', `const follow=1-1/(canvas.magnification*canvas.magnification)
    camera.zoom=canvas.magnification
    focus+=(person.position.y-focus)*follow
    const distance=11.6`)
      .replace('if(zoom>1)camera.position.x+=x','camera.position.x+=x*follow')
      .replace('camera.lookAt(zoom>1?x:0,focus,0)','camera.lookAt(x*follow,focus,0)')
      .replace('async function stage','function stage')
      .replace(/const renderer=new T.WebGLRenderer.*\n.*\n.*/, 'const renderer=canvas.renderer')
      .replace(/import card from .*/, '').replace(/  if\(!await loadDetail.*/,'')
    return {contents}
  })
 }}]})
writeFileSync('game.generated.js','export default '+JSON.stringify(result.outputFiles[0].text))

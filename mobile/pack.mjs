import {build} from 'esbuild'
import {installRuntime} from './runtime.mjs'
import {bake,captureEdits} from './bake.mjs'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {ids} from '../transition/motion.js'
import {graphics,revision} from './graphics-source.mjs'
import {shaderSource} from './metal-source.mjs'
import {nativePoster} from './poster.mjs'
import {nativeArenaPreview} from './arena-preview.mjs'

const saved={}
for(const id of ids){
  const file='../design/transitions/'+id+'.json'
  if(existsSync(file))saved[id]=JSON.parse(readFileSync(file,'utf8'))
}
const source=file=>readFileSync(file,'utf8')
async function compile(cache){
const capturing=!cache
function transform(path,edits){
  if(capturing)edits.push(...captureEdits(path,graphics))
  else if(path.endsWith('/web/visuals/shading.js'))edits.push(
    [/  const cloth=rig.root[\s\S]*?  const tuck=order/,'  const tuck=order'],
    [/  rig\.applyPose\(stillPose[\s\S]*?  const pose=rig.applyPose/,'  const pose=rig.applyPose']
  )
  let contents=source(path)
  for(const [needle,replacement] of edits){
    const next=contents.replace(needle,()=>replacement)
    if(next===contents)throw Error('Phone adaptation no longer matches '+path+': '+needle)
    contents=next
  }
  return {contents}
}
const result=await build({entryPoints:['game.js'],bundle:true,write:false,format:'iife',minify:true,target:'safari16',
 banner:{js:'globalThis.AbortController ??= class { signal={aborted:false}; abort(){this.signal.aborted=true} };'},
 define:{__PACKED__:String(!!cache),__CLIPS__:JSON.stringify(saved),__ART_REV__:JSON.stringify(revision),__DATA__:JSON.stringify(cache??null)},
 loader:{'.bin':'binary','.png':'binary','.metal':'text'},
 plugins:[{name:'metal',setup(b){
  if(cache)installRuntime(b,graphics,transform)
  b.onResolve({filter:/^arena-rooms$/},()=>cache?{path:resolve('native-rig.js')}:{path:'rooms',namespace:'reference'})
  b.onLoad({filter:/^rooms$/,namespace:'reference'},()=>({contents:'export function createArenaRoom(){}'}))
  b.onLoad({filter:/athlete\.metal$/},()=>({contents:shaderSource(),loader:'text'}))
  // Keep the athlete pinned. Both builds use the live trampoline, its
  // floor contact shadows and the same bed and suspension geometry.
  const art=new Set(['./visuals/athlete.js','./visuals/contact-light.js'])
  b.onResolve({filter:/^\./},({importer,path})=>
    importer===resolve('../web/scene.js')&&art.has(path)?
      {path:resolve(graphics,'web',path)}:undefined)
  b.onLoad({filter:/pose\/body\.js$/},({path})=>{
    if(!path.startsWith(graphics))return
    return transform(path,[
      ['  function deform(){',source('skin.txt')+'  function fallback(){'],
      ['return {deform,dress}','return {deform:globalThis.arenaSkin?deform:fallback,dress}'],
      ['  return function smoothCap(lift,angle){',source('smooth.txt')+'  return function smoothCap(lift,angle){'],
      ['    for(let it=0;it<22;it++){','    if(globalThis.arenaSmooth)smoothNative(p,amount)\n    else for(let it=0;it<22;it++){']
    ])
  })
  b.onLoad({filter:/pose\/normals\.js$/},({path})=>transform(path,[
    ['export function refreshBounds(geometry){','export function refreshBounds(geometry){\n  if(globalThis.arenaSkin)return'],
    ['export function refreshNormals(geometry){','export function refreshNormals(geometry){\n  if(globalThis.arenaSkin && geometry.attributes.normal && globalThis.metalReady)return']
  ]))
  b.onLoad({filter:/web\/visuals\/athlete\.js$/},({path})=>transform(path,[
    ['async function performanceAthlete','function performanceAthlete'],
    [/  const loader=new T\.TextureLoader\(\)[\s\S]*?  shadeAthlete\(rig,shading,\.\.\.maps\)/,
      '  globalThis.artMaps=[texture,fiber]\n  shadeAthlete(rig,shading,null,null)']
  ]))
  b.onLoad({filter:/web\/visuals\/shading\.js$/},({path})=>transform(path,[
    [/      shapeC.value.set\([^\n]+/,source(path).match(/      shapeC.value.set\([^\n]+/)[0]+
      '\n      const out=globalThis.metalLight\n      shapeA.value.toArray(out,0);shapeB.value.toArray(out,4);shapeC.value.toArray(out,8)']
  ]))
  b.onLoad({filter:/web\/visuals\/surface\.js$/},({path})=>transform(path,[
    ['    selectDetails(weights,studies)',`    selectDetails(weights,studies)
    const out=globalThis.metalLight
    out[12]=uniforms.overheadReach.value;out[13]=fold.x;out[14]=fold.y;out[15]=uniforms.elbowBend.value
    for(let i=0;i<3;i++)studies[i].toArray(out,16+i*4)`]
  ]))
  b.onLoad({filter:/web\/visuals\/contact-light\.js$/},({path})=>transform(path,[
    ['joints[i].set(x,z,gap,r)','joints[i].set(x,z,gap,r).toArray(globalThis.metalLight,32+4*i)']
  ]))
  b.onLoad({filter:/web\/scene\.js$/},({path})=>transform(path,[
    ['async function stage','function stage'],
    [/const renderer=sharedRenderer\?\?new T.WebGLRenderer.*\n/,'const renderer=canvas.renderer\n'],
    ['const aim=lighting(scene,renderer,exporting)','const aim=()=>{}'],
    ['rig=await performanceAthlete()','rig=performanceAthlete()']
  ]))
  if(capturing)b.onLoad({filter:/\.js$/},({path})=>{
    if(!path.includes('node_modules')&&captureEdits(path,graphics).length)return transform(path,[])
  })
 }}]})
return result.outputFiles[0].text
}
const reference=await compile()
const {cache,catalog}=bake(reference,revision)
writeFileSync('.expo/cache.json',JSON.stringify(cache))
writeFileSync('.expo/reference.js',reference)
const game=await compile(cache)
writeFileSync('game.generated.js','export default '+JSON.stringify(game))
writeFileSync('arenas.generated.js','export default '+JSON.stringify(JSON.stringify(catalog)))
writeFileSync('home.generated.js','export default '+JSON.stringify(nativePoster()))
writeFileSync('arena-preview.generated.html',await nativeArenaPreview(saved))
console.log('Packed '+revision.slice(0,7)+' · '+game.length+' bytes')

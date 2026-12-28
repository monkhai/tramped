import {build} from 'esbuild'
import {deflateSync} from 'node:zlib'
import {installRuntime} from './runtime.mjs'
import {bake,captureEdits} from './bake.mjs'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {ids} from '../transition/motion.js'
import {graphics,revision} from './graphics-source.mjs'
import {shaderSource} from './metal-source.mjs'
import {previewStats} from '../scripts/preview.mjs'

const saved={}
for(const id of ids){
  const file='../design/transitions/'+id+'.json'
  if(existsSync(file))saved[id]=JSON.parse(readFileSync(file,'utf8'))
}
const source=file=>readFileSync(file,'utf8')
async function compile(cache){
const capturing=!cache
function transform(path,edits){
  if(!path.startsWith(graphics))return
  if(capturing)edits.push(...captureEdits(path,graphics))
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
  if(cache)installRuntime(b,graphics)
  b.onResolve({filter:/^arena-scene$/},()=>({path:resolve(cache?'play-scene.js':'bake-scene.js')}))
  b.onResolve({filter:/^arena-skeleton$/},()=>({path:resolve(graphics,'pose/athlete.js')}))
  b.onResolve({filter:/^arena-loft$/},()=>({path:resolve('../pose/athlete.js')}))
  b.onLoad({filter:/athlete\.metal$/},()=>({contents:capturing?shaderSource():'',loader:'text'}))
  // Both gymnasts use the production contact rig and feet. Keep pose
  // fitting on the web source so a fall releases the same grips on iOS.
  const pinned=new Set(['../../pose/athlete.js','./feet.js'])
  b.onResolve({filter:/^\./},({importer,path})=>{
    if(importer===resolve('../web/visuals/rig.js')&&pinned.has(path))
      return {path:resolve(graphics,'web/visuals',path)}
    if(importer===resolve(graphics,'pose/athlete.js')&&path==='./trousers.js')
      return {path:resolve('../pose/trousers.js')}
    if(importer===resolve('../web/play-stage.js')&&path==='./visuals/contact-light.js')
      return {path:resolve(graphics,'web',path)}
  })
  b.onLoad({filter:/pose\/body\.js$/},({path})=>{
    if(!path.startsWith(graphics))return
    return transform(path,[
      ['smooth(y,.052,.209)','smooth(y,finish?.waistStart??.052,.209)'],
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
  b.onLoad({filter:/web\/visuals\/contact-light\.js$/},({path})=>transform(path,[
    ['joints[i].set(x,z,gap,r)','joints[i].set(x,z,gap,r).toArray(globalThis.metalLight,32+4*i)']
  ]))
  if(capturing)b.onLoad({filter:/\.js$/},({path})=>{
    if(!path.includes('node_modules')&&captureEdits(path,graphics).length)return transform(path,[])
  })
 }}]})
return result.outputFiles[0].text
}
const reference=await compile()
const {cache,catalog,parts,maps,shader,warm,checks}=bake(reference)
// Per-stream reference hashes are test fixtures, never part of the app.
writeFileSync('.expo/cache.json',JSON.stringify({...cache,checks}))
writeFileSync('.expo/reference.js',reference)
const game=Buffer.from(await compile(cache))
const compressed=deflateSync(game)
const index={signature:cache.signature,maps,shader,catalog,warm,source:[cache.bytes,compressed.length],sourceBytes:game.length}
if(previewStats())index.previewStats=true
// Only the small index crosses the Expo bridge. Code is inflated on Play.
const file=Buffer.concat([Buffer.from(cache.signature),...parts,compressed])
const path='game.generated.bin'
if(!existsSync(path)||!readFileSync(path).equals(file))writeFileSync(path,file)
writeFileSync('game.generated.json',JSON.stringify(index))
console.log('Packed '+revision.slice(0,7)+' · '+(file.length/1048576).toFixed(2)+' MiB including code and catalogue')

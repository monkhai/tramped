import {build} from 'esbuild'
import {deflateSync} from 'node:zlib'
import {bake} from './bake.mjs'
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {ids} from '../transition/motion.js'
import {previewStats} from '../scripts/preview.mjs'

const saved={}
for(const id of ids){
  const file='../design/transitions/'+id+'.json'
  if(existsSync(file))saved[id]=JSON.parse(readFileSync(file,'utf8'))
}
const {cache,catalog,parts,maps,lighting,shader,warm,checks}=await bake()
async function compile(packed){
  const result=await build({entryPoints:['game.js'],bundle:true,write:false,format:'iife',minify:true,target:'safari16',
    banner:{js:'globalThis.AbortController ??= class { signal={aborted:false}; abort(){this.signal.aborted=true} };'},
    define:{__PACKED__:String(packed),__CLIPS__:JSON.stringify(saved),__DATA__:JSON.stringify(cache)},
    plugins:[{name:'metal',setup(b){
      const core=fileURLToPath(import.meta.resolve('three/src/Three.Core.js'))
      b.onResolve({filter:/^three$/},()=>({path:core}))
      // The display rig's old studio materials have module-level shader
      // strings. The packed cast imports only the joints and contact fit.
      b.onResolve({filter:/^\.\/(head|anatomy|female|pelvis|trousers)\.js$/},({resolveDir,importer,path})=>{
        if(importer.endsWith('/web/visuals/rig.js'))return {path:resolve(resolveDir,path),sideEffects:false}
      })
      b.onLoad({filter:/pose\/textile\.js$/},()=>({contents:
        "export const cardTexture={value:null},useDetail={value:0},sampleCard='',armDetail='',trouserDetail=''"}))
      // Only the two hidden contact soles are needed. The visible body is
      // the web cast, so never embed the pose editor's second body.json.
      b.onLoad({filter:/pose\/body\.js$/},()=>({contents:
        'export function addBody(root,base,joints,sides,finish){if(!finish?.contactsOnly)throw Error("Expected contact rig");return {deform(){},dress:null}}'}))
      b.onLoad({filter:/web\/gym\.js$/},()=>({contents:
        'export function createGym(){throw Error("Expected packed venue")}'}))
    }}]})
  return result.outputFiles[0].text
}
// The comparison build changes the solver backend, never the scene inputs.
mkdirSync('.expo',{recursive:true})
writeFileSync('.expo/cache.json',JSON.stringify({...cache,checks}))
writeFileSync('.expo/reference.js',await compile(false))
const game=Buffer.from(await compile(true))
const compressed=deflateSync(game)
const notices=['ORIGIN.md','LICENSE.txt'].map(name=>readFileSync('../web/cast/'+name,'utf8')).join('\n\n')
const index={signature:cache.signature,maps,lighting,shader,catalog,warm,source:[cache.bytes,compressed.length],sourceBytes:game.length,notices}
if(previewStats())index.previewStats=true
const file=Buffer.concat([Buffer.from(cache.signature),...parts,compressed])
const path='game.generated.bin'
if(!existsSync(path)||!readFileSync(path).equals(file))writeFileSync(path,file)
writeFileSync('game.generated.json',JSON.stringify(index))
console.log('Packed web cast and '+catalog.length+' venues · '+(file.length/1048576).toFixed(2)+' MiB including code')

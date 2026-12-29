import {readFileSync} from 'node:fs'
import {graphics,wardrobe} from './graphics-source.mjs'
import {legSurface} from '../web/visuals/legs.js'
import {hairFinish} from '../web/visuals/bun.js'
import {printDye,hipPrint} from '../web/arenas/fabric.js'

// Reuse the game's material expressions for markings, dye boundaries,
// shadows and room light. Only the rasterizer and BRDF are Metal-specific.
const [{createGym},{createTrampoline},{makeKit,homeKit},{skinSurface,reliefNormals},{Color},
  {competitionKit,bodiceFinish,hipFinish},{teamFabric,singletPrint}]=await Promise.all([
  import('../web/gym.js'),import('../studies/trampoline/model.js'),
  import(graphics+'/pose/leotard.js'),import(graphics+'/web/visuals/skin.js'),import('three'),
  import(wardrobe+'/web/visuals/female.js'),import(wardrobe+'/web/visuals/team-kit.js')
])
const room=createGym(),tramp=createTrampoline()
const {mat}=makeKit()
const kit=competitionKit(skinSurface,'female')
mat.userData.surface={...kit,waist:kit.waist+singletPrint('!female&&!hasPrint'),
  detail:printDye('tex.sample(atlas,panelUV)','female')}
function pass(material,token){
  const marker='#include <'+token+'>'
  const shader={vertexShader:'',fragmentShader:'//START\n'+marker+'\n//END',uniforms:{}}
  material.onBeforeCompile(shader)
  const text=shader.fragmentShader.split('//START')[1].split('//END')[0].replace(marker,'').trim()
  if(!text)throw Error('Missing '+token+' in '+material.name)
  return text
}
function region(path,start,end){
  const text=readFileSync(graphics+'/'+path,'utf8')
  const i=text.indexOf(start)
  const j=text.indexOf(end,i+start.length)
  if(i<0||j<0)throw Error('Stale material extraction from '+path)
  return text.slice(i+start.length,j)
}
const pad=tramp.pads.material
const dye=k=>'hasPrint?float3(1.):float3('+new Color(homeKit[k]).toArray().map(n=>n.toFixed(8)).join(',')+')'
const pieces={
  KIT:pass(mat,'map_fragment'),
  DYES:'const float3 clothColor='+dye('body')+',panelColor='+dye('accent')+',bindingColor='+dye('binding')+';',
  FLOOR:pass(room.getObjectByName('Maple court').material,'opaque_fragment').replace('roomEye','cameraPosition'),
  WOOD:pass(room.getObjectByName('Seats, mats, doors and joinery').material,'opaque_fragment'),
  REPEAT:'const float2 bedRepeat=float2('+tramp.bed.material.map.repeat.toArray().join(',')+');',
  BED:pass(tramp.bed.material,'map_fragment'),
  CUSHION:pass(pad,'color_fragment'),
  GLOSS:pass(pad,'opaque_fragment').replace('inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix)','reflect(-geometryViewDir,normal)'),
  WAIST:teamFabric,BODICE:bodiceFinish,HIP:hipFinish,
  EMBOSS:reliefNormals,HAIR:hairFinish,
  LEOTARD:legSurface(hipPrint('tex.sample(atlas,panelUV)')),
  WEAVE:region('web/visuals/trousers.js','const threads=`','`'),
  CONTACT:region('web/visuals/contact-light.js','float soft=','bodyLight=(1.-soft)*(1.-nearContact);').replace('${joints.length}','30'),
}
function msl(src){
  return src.replaceAll('texture2D(fiber,','fiber.sample(atlas,')
    .replace(/\bvec([234])\b/g,'float$1').replace(/\batan\(/g,'atan2(')
    .replace(/\bdFdx\b/g,'dfdx').replace(/\bdFdy\b/g,'dfdy').replace(/\binversesqrt\b/g,'rsqrt')
    .replace(/\bthread\b/g,'threadWave').replace(/\bmetal\b/g,'metalReflection')
    .replace(/\bmesh\b/g,'stitchGrid').replace(/\bkernel\b/g,'clothKernel')
}
export function shaderSource(){
  const src=readFileSync('athlete.metal','utf8')
  return src.replace(/\/\/ @([A-Z]+)/g,(_,key)=>{
    if(!(key in pieces))throw Error('Unknown material '+key)
    return msl(pieces[key])
  })
}
if(import.meta.main)process.stdout.write(shaderSource())

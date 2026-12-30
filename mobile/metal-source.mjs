// Compile the game's own shader snippets into the native material library.
// Keep authoring the patterns, fabric boundaries and contact shadows once.
import {readFileSync} from 'node:fs'
import {Color} from 'three'
import {castParameters,castDress} from '../web/cast/material.js'
import {weave} from '../web/film/webbing.js'
import {bedGeometry,bedVertex,bedFragment} from '../web/film/bed-shadow.js'
import {floorCommon,maple} from '../web/film/floor.js'
import {felt} from '../web/film/felt.js'
import {floorAtlas,chart} from '../web/film/format.js'
import {gymLights,eventLights} from '../web/film/banks.js'
import {vinyl} from '../web/film/padding.js'
import {upholstery} from '../web/film/decks.js'
import {pigment,strands,comb} from '../web/film/groom.js'
import {response,resolve} from '../web/film/sensor.js'
import {probeShader} from '../web/visuals/radiance.js'
import {irradiance} from '../web/film/irradiance.js'

function msl(src){
  return src.replace(/^\s*(varying|uniform)\s+[^;]*;/gm,'')
    .replace(/\bvec([234])\b/g,'float$1').replace(/\bmat3\b/g,'float3x3')
    .replace(/\bsampler2D\b/g,'texture2d<float>').replace(/\batan\(/g,'atan2(')
    .replace(/\binversesqrt\b/g,'rsqrt').replace(/\bdFdx\b/g,'dfdx').replace(/\bdFdy\b/g,'dfdy')
    .replace(/\b(thread|metal|mesh|kernel|half|vertex|fragment|constant|device)\b/g,'m_$1')
    .replace(/\b(inout|out) (float[234]?) /g,'thread $2 &')
    .replace(/textureSize\(lightAtlas,0\)/g,'198.,284.')
    .replace(/texture2D\((\w+),/g,'$1.sample(linearMap,')
    .replace(/\b(textile|bumpMap)\.sample\(linearMap,/g,'$1.sample(repeated,')
    .replace(/textureGrad\(feltMap,/g,'repeatGrad(feltMap,')
    .replace(/textureLod\(enclosure,/g,'roomLod(enclosure,')
    .replace(/textureGrad\(map,/g,'roomGrad(map,')
    .replace(/textureGrad\(panelMap,/g,'panelGrad(panelMap,')
}
// Keep the same tracking, shutter taps and response as the web game.
// The output target is BGRA8. Apply the display curve before dithering.
function sensor(){
  const constants=[]
  const body=resolve.replace(response,'')
    .replace('void main()', 'void capture(vec4 centreSample)')
    .replace('texelFetch(frame,ivec2(gl_FragCoord.xy),0)','centreSample')
    .replace('textureLod(frame,uv,0.)','frame.sample(lensMap,flip(uv),level(0.))')
    .replace('mix(movement,nearest.zw,bvec2(d<best))','select(movement,nearest.zw,d<best)')
    .replace('any(greaterThan(p,athleteBounds.zw))','any(p>athleteBounds.zw)')
    .replace(/\b(landmarks|cameraStep|priorEye|olderEye|athleteBounds)\b/g,'sensor->$1')
    .replace(/\bconst (?:float|int) [^;]+;/g,s=>{constants.push(s);return ''})
    .replace('#include <colorspace_fragment>',[
      'vec3 rgb=gl_FragColor.rgb;',
      'gl_FragColor.rgb=select(12.92*rgb,1.055*powr(rgb,vec3(1./2.4))-.055,rgb>.0031308);'
    ].join('\n'))
  return {body,globals:constants.join('\n').replace(/\bconst /g,'constant ')}
}

function fabric(factory){
  const mat=factory()
  const template=['color_fragment','roughnessmap_fragment','normal_fragment_maps'].map(key=>'#include <'+key+'>').join('\n')
  const shader={uniforms:{},vertexShader:'',fragmentShader:'// MARK\n'+template}
  mat.onBeforeCompile(shader)
  const [helpers,code]=shader.fragmentShader.split('// MARK')
  mat.dispose()
  if(!code?.includes('roughnessFactor'))throw Error('Missing material '+mat.name)
  return {helpers,code:code.replace(/#include <\w+>/g,'')}
}

function lights(banks){
  const colour=(c,k=1)=>'float3('+new Color(c).multiplyScalar(k).toArray().join(',')+')'
  const lamp=b=>['normalize(float3('+b.offset+'))',colour(b.colour,b.intensity)]
  return '{'+[...lamp(banks.key),...lamp(banks.rim),colour(banks.sky,banks.ambient),colour(banks.ground,banks.ambient)].join(',')+'}'
}

export function shaderSource(){
  const pads=fabric(vinyl),deck=fabric(upholstery)
  const chartFor=k=>'float4('+chart(floorAtlas,k).join(',')+')'
  const lens=sensor()
  const pieces={
    RESPONSE:response,SENSOR:lens.body,OPTICS:lens.globals,
    GYM:lights(gymLights),EVENT:lights(eventLights),
    PROBE:probeShader+irradiance,
    CAST:castParameters,DRESS:castDress,
    SHADOW:bedGeometry+bedVertex.replaceAll('*mat3(modelMatrix)',''),
    CONTACT:bedFragment.replace('#include <opaque_fragment>',''),
    WEAVE:weave.replace('const vec2 bedSize','vec2 bedSize'),
    HAIR:(pigment+strands+comb).replace('#ifdef GROOM_FINE\n    float span','if(mode==4){\n    float span')
      .replace('#endif\n  float tuft','}\n  float tuft')
      .replace('#ifdef GROOM_FINE\n    if(!gl_FrontFacing)normal=-normal;\n  #endif','if(mode==4&&!gl_FrontFacing)normal=-normal;')
      .replace(/#ifdef GROOM_SWEPT[\s\S]*?#endif/,'float drift=(swept?.24:.41)*combSample.a; float tilt=swept?.32*fibre.y+.079*fibre.z:.51*fibre.y+.16*fibre.z;')
      .replace('texture2D(map,','map.sample(repeated,'),
    PAD:pads.code,DECK:deck.code,HELPERS:pads.helpers+deck.helpers,
    FLOOR:floorCommon+maple+felt,
    COURT:chartFor('court'),CARPET:chartFor('carpet'),FRAME:chartFor('frame'),MEET:chartFor('event')
  }
  const src=readFileSync('athlete.metal','utf8')
  const fitted=src.slice(src.indexOf('struct Male {'),src.indexOf('// @FEMALE')).replace('struct Male','struct Female')
  return src.replace('// @FEMALE','#define FEMALE_CAST\n'+fitted+'#undef FEMALE_CAST\n').replace(/@([A-Z]+)/g,(_,key)=>{
    if(!pieces[key])throw Error('Unknown material '+key)
    return key==='OPTICS'?pieces[key]:msl(pieces[key])
  })
}
if(import.meta.main)process.stdout.write(shaderSource())

import * as T from 'three'
import {officials,spectators} from '../arenas/people.js'
import {upholstery,spill} from '../arenas/upholstery.js'
import grandstand from '../arenas/grandstand.webp'
import crew from '../arenas/officials.webp'
import male from './portrait.webp'
import female from './portrait-female.webp'
import canopy from './canopy.webp'
import anatomy from './head.bin'
import {fitPortrait} from './portrait.js'
import {radiance,probeShader} from './radiance.js'
import {daylight} from './daylight.js'
import {lens} from './lens.js'

// Compress highlights in linear RGB without changing hue or lifting
// black. This leaves coloured mats and the red scoring marks saturated.
const shoulder=`
  float peak=max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b);
  if(peak>.8)outgoingLight*=(1.-.04/(peak-.6))/peak;
`
// Three normalizes the two screen-space tangents in perturbNormalArb.
// Divide the height difference by the distance covered in each direction
// to keep the same crease at different resolutions and camera distances.
const vinyl=`
  vec2 coverSlope(vec3 point,float height){
    vec2 spacing=vec2(length(dFdx(point)),length(dFdy(point)));
    vec2 slope=vec2(dFdx(height),dFdy(height))/max(spacing,vec2(.00001));
    // Limit the normal change where neighbouring panels meet.
    return slope*inversesqrt(1.+25.*dot(slope,slope));
  }
`
const coating=`
  {
    vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    vec3 coat=mix(hallLight(ray,0.),hallLight(ray,1.),smoothstep(.28,.58,material.roughness));
    vec3 fresnel=EnvironmentBRDF(normal,geometryViewDir,material.specularColor,material.specularF90,material.roughness);
    outgoingLight=mix(outgoingLight,coat,fresnel);
  }
`

// Evaluate the same directional albedo as Three's environment lighting.
// The narrow lobe carries the strip lights. Multiple bounces between
// microfacets pick up diffuse light from the surrounding hall.
const steel=`
  vec3 hallSteel(vec3 ray,vec3 N,vec3 V,PhysicalMaterial metal){
    vec3 single=vec3(0.),multi=vec3(0.);
    computeMultiscattering(N,V,metal.specularColor,metal.specularF90,metal.roughness,single,multi);
    vec3 narrow=hallLight(ray,0.);
    vec3 broad=hallLight(ray,1.);
    vec3 ambient=hallLight(inverseTransformDirection(N,viewMatrix),2.);
    return mix(narrow,broad,smoothstep(.30,.50,metal.roughness))*single+ambient*multi;
  }
`

// Cast soft body shadows onto the runway, moving webbing and deforming
// cover. The broad penumbra fits the vertex grid. Resolve each sole in
// the fragment shader so a planted shoe stays in contact between vertices.
function footContact(shader,joints){
  shader.uniforms.runner={value:joints}
  const shared='uniform vec3 runner[9]; varying vec3 surfacePoint; varying float shade;\n'
  shader.vertexShader=shared+`
    float occlusion(vec3 p,vec3 a,vec3 b,float radius){
      vec3 axis=b-a,delta=p-a;
      float t=clamp(dot(delta.xz,axis.xz)/max(.00001,dot(axis.xz,axis.xz)),0.,1.);
      vec3 gap=delta-t*axis;
      float h=max(.0,-gap.y-radius);
      // The higher a limb rises above the receiving surface, the
      // farther its shadow falls from it and the softer the outline.
      vec2 offset=gap.xz+vec2(.21,.18)*h;
      float width=radius*1.48+.23*h;
      return exp(-dot(offset,offset)/(width*width)-.70*h);
    }
  `+shader.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    surfacePoint=(modelMatrix*vec4(transformed,1.)).xyz;
    float body=occlusion(surfacePoint,runner[6],runner[7],.18);
    body=max(body,occlusion(surfacePoint,runner[7],runner[8],.13));
    for(int i=0;i<2;i++){
      body=max(body,occlusion(surfacePoint,runner[6],runner[4+i],.107));
      body=max(body,occlusion(surfacePoint,runner[4+i],runner[i*2],.083));
    }
    shade=1.-.41*body;
  `)
  shader.fragmentShader=shared+shader.fragmentShader
    .replace('#include <opaque_fragment>',`
      outgoingLight*=shade;
      for(int i=0;i<4;i+=2){
        vec3 v=runner[i+1]-runner[i],p=surfacePoint-runner[i];
        float u=clamp(dot(p.xz,v.xz)/max(.00001,dot(v.xz,v.xz)),0.,1.);
        vec3 d=p-u*v;
        float gap=max(0.,-d.y-mix(.061,.026,u));
        float width=.066+.55*gap;
        outgoingLight*=1.-.61*exp(-dot(d.xz,d.xz)/(width*width)-8.*gap);
      }
      #include <opaque_fragment>
    `)
}

// The standalone bundle already contains the quad stream. On the hosted
// site both athletes use the same immutable file.
async function loadHead(){
  if(typeof anatomy!=='string')return anatomy
  const data=await new T.FileLoader().setResponseType('arraybuffer').loadAsync(anatomy)
  return new Uint8Array(data)
}

// Materials and the active arena have different lifetimes. Own the probe
// here so switching arena can dispose every old mesh and printed texture.
export async function gameLighting(athlete){
  const loader=new T.ImageLoader()
  const [portrait,audience,staff,trees,shape,{pixels,size}]=await Promise.all([
    loader.loadAsync(athlete==='female'?female:male),
    loader.loadAsync(grandstand),loader.loadAsync(crew),loader.loadAsync(canopy),loadHead(),radiance()
  ])
  const texture=new T.DataTexture(pixels,(size+2)*3,(size+2)*2)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  const competition={value:0}
  const uniforms={lightAtlas:{value:texture},probeSize:{value:size},competition}
  const registered=new WeakSet()
  const runner=Array.from({length:9},()=>new T.Vector3())
  let joints
  function finish(root,person=false){
    root.traverse(mesh=>{
      const mat=mesh.material
      if(!mat?.isMeshStandardMaterial||registered.has(mat))return
      registered.add(mat)
      if(mat.userData.cover||mesh.geometry.attributes.sew)mat.roughness=.43
      const coat=!person&&mat.metalness<.1&&mat.roughness<.86&&!mat.transparent
      const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()
      const soles=mat.userData.footContact
      if(soles)mesh.onBeforeRender=()=>{
        for(let i=0;i<runner.length;i++)runner[i].setFromMatrixPosition(joints[i].matrixWorld)
      }
      mat.customProgramCacheKey=()=>key+'-hall-'+coat+'-'+!!soles
      mat.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer)
        if(soles)footContact(shader,runner)
        Object.assign(shader.uniforms,uniforms)
        shader.fragmentShader='#define TRAMPED_HALL\n'+probeShader+vinyl+shader.fragmentShader
          .replace('#include <lights_physical_pars_fragment>','#include <lights_physical_pars_fragment>\n'+steel)
          .replace('#include <opaque_fragment>',(coat?coating:'')+shoulder+'\n#include <opaque_fragment>')
      }
    })
  }
  let lights
  function balance(){
    if(!lights)return
    const {key,rim,fill,scene}=lights
    const event=competition.value
    key.color.set(event?0xfffbf5:0xfff0dd)
    key.intensity=event?2.0:1.64
    rim.color.set(event?0xdbecff:0xe0eeff)
    rim.intensity=event?1.44:1.18
    fill.color.set(event?0xd5e4ff:0xe2edff)
    fill.groundColor.set(event?0x96b2da:0xffc993)
    fill.intensity=event?1.55:1.76
    scene.fog=event?new T.Fog(0x2b3850,16,60):new T.Fog(0xa7b4c4,17,74)
    scene.background.copy(scene.fog.color)
  }
  return {
    ...lens(texture),
    daylight:(...args)=>daylight(trees,...args),
    upholstery,spill,
    spectators:(entry,rows,seats)=>spectators(audience,entry,rows,seats),
    officials:(field,near,entry,sport,centre)=>officials(field,near,entry,sport,centre,staff),
    venue(group,entry){
      competition.value=entry?1:0
      finish(group)
      balance()
    },
    light(scene,rig,trampoline){
      joints=rig.sides.flatMap(({ankle,toe})=>[ankle,toe])
      joints.push(...rig.sides.map(side=>side.knee),rig.joints.hip,rig.joints.chest,rig.joints.head)
      const face=new T.Texture(portrait)
      face.needsUpdate=true
      fitPortrait(rig,face,shape)
      finish(rig.root,true)
      if(trampoline)finish(trampoline.root)
      const [key,rim]=scene.children.filter(x=>x.isDirectionalLight)
      lights={key,rim,fill:scene.children.find(x=>x.isHemisphereLight),scene}
      for(const light of [key,rim,lights.fill])light.layers.enable(1)
      balance()
    }
  }
}

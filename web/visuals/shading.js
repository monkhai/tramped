import {Uint8BufferAttribute,Vector4,MathUtils} from 'three'
import profile from './shading.json' with {type:'json'}
import femaleProfile from './female-shading.json' with {type:'json'}
import {names,stillPose} from './stills.js'
import {fittedPose} from './positions.js'
import {surfaceMaterial} from './surface.js'
import {studioLight} from './studio-light.js'
import {fitBinding} from './binding.js'

// Each frozen pose carries its own light visibility and registered detail.
// Interpolate the nearest studies from joint angles. This also works during
// a scrub, when an athlete changes shape in mid-turn, and on interrupted keys.
const features={hip:42,knee:52,shoulder:50,spread:32,elbow:55,lumbar:25,hold:.57,sit:.42,ankle:22}
const keys=Object.keys(features)
const studies=profile.order.map(name=>{
  const p=fittedPose(stillPose(name),Number(name==='puck'))
  return keys.map(k=>p[k]??0)
})

export function weights(p,out=new Float32Array(studies.length)){
  let total=0
  for(let i=0;i<out.length;i++){
    let d=.095
    for(let j=0;j<keys.length;j++){
      const key=keys[j]
      const distance=((p[key]??0)-studies[i][j])/features[key]
      d+=distance*distance
    }
    total+=out[i]=1/(d*d)
  }
  for(let i=0;i<out.length;i++)out[i]/=total
  return out
}

const attributes=`
  attribute vec4 shadeA, shadeB;
  attribute vec4 shadeC;
  uniform vec4 shapeA, shapeB;
  uniform vec4 shapeC;
`
const apply=`
  #include <color_vertex>
  vColor.rgb *= 1.59375 * (dot(shadeA,shapeA) + dot(shadeB,shapeB) + dot(shadeC,shapeC));
`

// Contact is much later than the initial fold. Fade the hand shadow
// in as the palm closes. Below half a byte of influence leave the
// original pose blend alone, including all ten fully held studies.
export function openLight(weight,closure){
  return weight*MathUtils.smoothstep(weight,0.0005,0.002)*
    (1-MathUtils.smoothstep(closure,.53,1))
}

export function shadeAthlete(rig,data,texture,fiber){
  const {layout,order,grips}=rig.female?femaleProfile:profile
  const plane=layout.reduce((x,y)=>x+y)
  const shapeA={value:new Vector4()},shapeB={value:new Vector4()},shapeC={value:new Vector4()}
  const cloth=rig.root.getObjectsByProperty('isMesh',true)
    .filter(m=>m.material.name.startsWith('Silver'))
  const panel=cloth.reduce((n,m)=>n+m.geometry.attributes.position.count,0)
  const extra=plane*order.length
  const tuck=order.indexOf('tuck'),pike=order.indexOf('pike')
  const mixes=new Float32Array(order.length)
  const material=surfaceMaterial(texture,fiber,rig.female)
  rig.applyPose(stillPose('takeoff'))
  fitBinding(rig.root.children.find(m=>m.geometry?.attributes.bindPoint).geometry)
  // This exact inspection stance was used for both material guides.
  // Capture it once. Three.js interpolates the frozen coordinates with
  // the moving mesh when the forearms twist or the trousers stretch.
  rig.applyPose({spread:9})
  if(order.length!==10||order.some(n=>!names[n])||grips?.join()!=='tuck,pike'||data.length!==extra+2*panel)
    throw Error('Rebuild athlete shading with npm run bake')
  let start=0,index=0,panelOffset=0
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {geometry:g,material:m}=mesh
    const attr=g.attributes
    if(attr.study){
      attr.study.copyArray(attr.position.array)
      attr.studyNormal.copyArray(attr.normal.array)
    }
    const n=g.attributes.position.count
    if(n!==layout[index++])throw Error('Mesh changed. Run npm run bake')
    for(const [id,k,size] of [['shadeA',0,4],['shadeB',4,4],['shadeC',8,4]]){
      const a=new Uint8Array(n*size)
      for(let j=0;j<size&&k+j<order.length;j++)
        for(let i=0;i<n;i++)a[i*size+j]=data[(k+j)*plane+start+i]
      // The last two channels of shadeC restore the light hidden
      // by the tucked and piked hands only on the two trouser panels.
      if(k===8&&cloth.includes(mesh)){
        for(let i=0;i<n;i++){
          a[4*i+2]=data[extra+panelOffset+i]
          a[4*i+3]=data[extra+panel+panelOffset+i]
        }
        panelOffset+=n
      }
      g.setAttribute(id,new Uint8BufferAttribute(a,size,true))
    }
    start+=n
    const cache=m.customProgramCacheKey()
    const compile=m.onBeforeCompile
    const details=material.prepare(mesh)
    // Register uniform-only maps once. Keep the bindings for context recovery.
    if(attr.bindPoint)m.userData.shaderTextures=[texture,fiber,m.userData.jersey]
    else if(m.userData.drape)m.userData.shaderTextures=[m.userData.drape]
    m.customProgramCacheKey=()=>cache+'-fitted'
    m.onBeforeCompile=(shader,renderer)=>{
      compile.call(m,shader,renderer)
      Object.assign(shader.uniforms,{shapeA,shapeB,shapeC})
      shader.vertexShader=attributes+shader.vertexShader.replace('#include <color_vertex>',apply)
      details?.(shader)
      studioLight(mesh,shader)
    }
  })
  if(start!==plane||panelOffset!==panel)throw Error('Incomplete athlete shading')
  const pose=rig.applyPose
  rig.applyPose=(source,transformsOnly,wrap,stride)=>{
    const p=pose(source,transformsOnly,wrap,stride)
    if(!transformsOnly){
      weights(p,mixes)
      material.update(mixes,p)
      shapeA.value.fromArray(mixes)
      shapeB.value.fromArray(mixes,4)
      shapeC.value.set(mixes[8],mixes[9],openLight(mixes[tuck],p.grab),openLight(mixes[pike],p.cradle))
    }
    return p
  }
}

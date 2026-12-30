import {BufferAttribute} from 'three'
import profile from './shading.json' with {type:'json'}
import femaleProfile from './female-shading.json' with {type:'json'}
import {names,stillPose} from './stills.js'
import {poseLight} from './pose-light.js'
import {surfaceMaterial} from './surface.js'
import {studioLight} from './studio-light.js'
import {fitBinding} from './binding.js'

export {weights,openLight} from './pose-light.js'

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

export function shadeAthlete(rig,data,texture,fiber,publish){
  const {layout,order,grips}=rig.female?femaleProfile:profile
  const plane=layout.reduce((x,y)=>x+y)
  const light=poseLight(rig.female)
  const cloth=rig.root.getObjectsByProperty('isMesh',true)
    .filter(m=>m.material.name.startsWith('Silver'))
  const panel=cloth.reduce((n,m)=>n+m.geometry.attributes.position.count,0)
  const extra=plane*order.length
  const material=surfaceMaterial(texture,fiber,rig.female,light.detail)
  rig.applyPose(stillPose('takeoff'))
  fitBinding(rig.root.children.find(m=>m.geometry?.attributes.bindPoint).geometry)
  // This exact inspection stance was used for both material guides.
  // Capture it once. Three.js interpolates the frozen coordinates with
  // the moving mesh when the forearms twist or the trousers stretch.
  rig.applyPose({spread:9})
  if(order.length!==9||order.some(n=>!names[n])||grips?.join()!=='tuck,pike'||data.length!==extra+2*panel)
    throw Error('Rebuild athlete shading with npm run bake')
  let start=0,index=0,panelOffset=0
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {geometry:g,material:m}=mesh
    const attr=g.attributes
    if(m.userData.studySurface&&!attr.study){
      g.setAttribute('study',attr.position.clone())
      g.setAttribute('studyNormal',attr.normal.clone())
    }else if(attr.study){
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
      g.setAttribute(id,new BufferAttribute(a,size,true))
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
      Object.assign(shader.uniforms,light.shapes)
      shader.vertexShader=attributes+shader.vertexShader.replace('#include <color_vertex>',apply)
      details?.(shader)
      studioLight(mesh,shader)
    }
  })
  if(start!==plane||panelOffset!==panel)throw Error('Incomplete athlete shading')
  light.bind(rig,publish)
}

import {Float32BufferAttribute, MathUtils, Uint8BufferAttribute, Vector4, Vector2} from 'three'
import profile from './shading.json' with {type:'json'}
import {names,stillPose} from './stills.js'
import {fittedPose} from './positions.js'
import {surfaceMaterial} from './surface.js'
import {studioLight} from './studio-light.js'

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
  attribute vec2 shadeC;
  uniform vec4 shapeA, shapeB;
  uniform vec2 shapeC;
`
const apply=`
  #include <color_vertex>
  vColor.rgb *= 1.59375 * (dot(shadeA,shapeA) + dot(shadeB,shapeB) + dot(shadeC,shapeC));
`

// The skin under a raised arm stretches farther than the hem of the
// singlet. Fit the armhole once to the actual overhead silhouette and
// interpolate the distance to that edge as the arm goes up.
function raisedHem(rig){
  rig.applyPose(stillPose('takeoff'))
  const g=rig.root.children.find(m=>m.geometry?.attributes.bindPoint).geometry
  const p=g.attributes.position,raised=new Float32BufferAttribute(new Float32Array(p.count*4),4)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=Math.abs(p.getZ(i))
    const curve=.374+(x>0?7.75:9.95)*x*x-y
    const strap=.138-.027*MathUtils.smoothstep(y,.385,.536)-z
    const cut=.5*(curve+strap+Math.hypot(curve-strap,.043))
    raised.setXYZW(i,x,y,z,cut)
  }
  g.setAttribute('raisedPoint',raised)
}

export function shadeAthlete(rig,data,texture,fiber){
  const {layout,order}=profile
  const plane=layout.reduce((x,y)=>x+y)
  const shapeA={value:new Vector4()},shapeB={value:new Vector4()},shapeC={value:new Vector2()}
  const mixes=new Float32Array(order.length)
  const material=surfaceMaterial(texture,fiber)
  raisedHem(rig)
  // This exact inspection stance was used for both material guides.
  // Capture it once. Three.js interpolates the frozen coordinates with
  // the moving mesh when the forearms twist or the trousers stretch.
  rig.applyPose({spread:9})
  if(order.length!==10||order.some(n=>!names[n])||data.length!==plane*order.length)
    throw Error('Athlete shading table and pose list do not match')
  let start=0,index=0
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {geometry:g,material:m}=mesh
    const attr=g.attributes
    if(attr.study){
      attr.study.copyArray(attr.position.array)
      attr.studyNormal.copyArray(attr.normal.array)
    }
    const n=g.attributes.position.count
    if(n!==layout[index++])throw Error('Athlete mesh does not match the baked shading data')
    for(const [id,k,size] of [['shadeA',0,4],['shadeB',4,4],['shadeC',8,2]]){
      const a=new Uint8Array(n*size)
      for(let j=0;j<size;j++)for(let i=0;i<n;i++)a[i*size+j]=data[(k+j)*plane+start+i]
      g.setAttribute(id,new Uint8BufferAttribute(a,size,true))
    }
    start+=n
    const cache=m.customProgramCacheKey()
    const compile=m.onBeforeCompile
    const details=material.prepare(mesh)
    m.customProgramCacheKey=()=>cache+'-fitted'
    m.onBeforeCompile=(shader,renderer)=>{
      compile.call(m,shader,renderer)
      Object.assign(shader.uniforms,{shapeA,shapeB,shapeC})
      shader.vertexShader=attributes+shader.vertexShader.replace('#include <color_vertex>',apply)
      details?.(shader)
      studioLight(mesh,shader)
    }
  })
  if(start!==plane)throw Error('Incomplete athlete shading')
  const pose=rig.applyPose
  rig.applyPose=(source,transformsOnly,wrap,stride)=>{
    const p=pose(source,transformsOnly,wrap,stride)
    if(!transformsOnly){
      weights(p,mixes)
      material.update(mixes,p)
      shapeA.value.fromArray(mixes)
      shapeB.value.fromArray(mixes,4)
      shapeC.value.fromArray(mixes,8)
    }
    return p
  }
}

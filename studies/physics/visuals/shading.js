import {Uint8BufferAttribute, Vector4, Vector2} from 'three'
import profile from './shading.json' with {type:'json'}
import {names,stillPose} from './stills.js'
import {fittedPose} from './positions.js'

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

export function shadeAthlete(rig,data){
  const {layout,order}=profile
  const plane=layout.reduce((x,y)=>x+y)
  const shapeA={value:new Vector4()},shapeB={value:new Vector4()},shapeC={value:new Vector2()}
  const mixes=new Float32Array(order.length)
  if(order.length!==10||order.some(n=>!names[n])||data.length!==plane*order.length)
    throw Error('Rebuild athlete shading with npm run bake')
  let start=0,index=0
  rig.root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {geometry:g,material:m}=mesh
    const n=g.attributes.position.count
    if(n!==layout[index++])throw Error('Mesh changed. Run npm run bake')
    for(const [id,k,size] of [['shadeA',0,4],['shadeB',4,4],['shadeC',8,2]]){
      const a=new Uint8Array(n*size)
      for(let j=0;j<size;j++)for(let i=0;i<n;i++)a[i*size+j]=data[(k+j)*plane+start+i]
      g.setAttribute(id,new Uint8BufferAttribute(a,size,true))
    }
    start+=n
    const cache=m.customProgramCacheKey()
    const compile=m.onBeforeCompile
    m.customProgramCacheKey=()=>cache+'-fitted'
    m.onBeforeCompile=(shader,renderer)=>{
      compile.call(m,shader,renderer)
      Object.assign(shader.uniforms,{shapeA,shapeB,shapeC})
      shader.vertexShader=attributes+shader.vertexShader.replace('#include <color_vertex>',apply)
    }
  })
  if(start!==plane)throw Error('Incomplete athlete shading')
  const pose=rig.applyPose
  rig.applyPose=(source,transformsOnly,wrap)=>{
    const p=pose(source,transformsOnly,wrap)
    if(!transformsOnly){
      weights(p,mixes)
      shapeA.value.fromArray(mixes)
      shapeB.value.fromArray(mixes,4)
      shapeC.value.fromArray(mixes,8)
    }
    return p
  }
}

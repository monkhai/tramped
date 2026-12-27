// Export the playable mesh *after* its GPU fitting operations. There is
// no camera lighting here. Only Blender evaluates the photograph.
import * as T from 'three'
import {performanceAthlete} from '../../../web/visuals/athlete.js'
import {appearance} from '../../../web/visuals/appearance.js'
import {setStill,stillPose} from '../../../web/visuals/stills.js'
import {fitLeotard} from '../../../web/arenas/fabric.js'
import {arenaById} from '../../../web/arenas/catalog.js'

const renderer=new T.WebGLRenderer()
const lens=new T.OrthographicCamera(-1,1,1,-1,.01,10)
const scene=new T.Scene()
const slotName=m=>{
  if(m.geometry.attributes.castIndex)return 'body'
  if(m.name==='Film groom')return 'hair'
  if(m.name==='Hairline and flyaways')return 'wisps'
  throw Error('Unknown athlete surface '+m.name)
}

async function write(name,data){
  const response=await fetch(name,{method:'POST',body:data})
  if(!response.ok)throw Error('Could not write '+name)
}

// The index order and vertex count remain identical to the source
// mesh. This keeps each Cycles visibility sample tied to one vertex.
const points=`
  int col=gl_VertexID%int(sheet.x);
  int row=gl_VertexID/int(sheet.x);
  gl_Position=vec4((vec2(col,row)+.5)*2./sheet-1.,0.,1.);
  gl_PointSize=1.;
`
const shape=`
  varying vec3 vViewPosition;
  varying vec3 vNormal;
  layout(location=1) out vec4 direction;
  void main(){
    gl_FragColor=vec4(-vViewPosition,1.);
    direction=vec4(normalize(vNormal),1.);
  }
`

// Per-face material charts. Fit two opposing right triangles inside
// each square. Their first texel centres coincide with the corners, so
// the entire perpendicular boundary can be shared between samples.
const chart=`
  int face=gl_VertexID/3,corner=gl_VertexID%3;
  int square=face/2;
  vec2 cell=vec2(square%columns,square/columns);
  vec2 uvCorner=vec2(corner==1?1.:0.,corner==2?1.:0.);
  vec2 pixel=(.45+uvCorner*(steps+.18));
  if(face%2==1)pixel=steps+3.-pixel;
  gl_Position=vec4((cell*(steps+3.)+pixel)*2./sheet-1.,0.,1.);
`

function surface(part){
  const hair=part==='hair'||part==='wisps'
  return `
    vec3 axis=${hair?'strandAxis':'threadAxis'};
    float skinAmount=${hair?'0.':'filmSkin'};
    // Pack signed vectors in Blender space (X,-Z,Y). Store square
    // roots of linear RGB so dark cloth and hair retain their range.
    gl_FragColor=vec4(sqrt(max(diffuseColor.rgb,vec3(0.))),skinAmount);
    direction=vec4(.5+.5*vec3(normal.x,-normal.z,normal.y),roughnessFactor);
    fibres=vec4(.5+.5*vec3(axis.x,-axis.z,axis.y),${part==='body'?'fabricType':'diffuseColor.a'});
  }`
}

function material(mesh,part,settings){
  const source=mesh.material
  const mat=source.clone()
  // MeshStandardMaterial.copy resets custom defines, including hair alpha.
  mat.defines={...source.defines}
  mat.transparent=false
  mat.side=T.FrontSide
  mat.blending=T.NoBlending
  mat.depthTest=mat.depthWrite=false
  mat.customProgramCacheKey=()=>source.customProgramCacheKey()+'-'+part+'-'+settings.shape
  mat.onBeforeCompile=(shader,renderer)=>{
    source.onBeforeCompile(shader,renderer)
    shader.uniforms.sheet={value:new T.Vector2(settings.width,settings.height)}
    shader.uniforms.steps={value:settings.step}
    shader.uniforms.columns={value:settings.columns}
    shader.vertexShader='uniform vec2 sheet;uniform float steps;uniform int columns;\n'+
      shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n'+(settings.shape?points:chart))
    if(settings.shape){
      shader.fragmentShader=shape
      return
    }
    // Truncate before evaluating lights, reflections or tone mapping.
    const end=shader.fragmentShader.indexOf('#include <lights_fragment_begin>')
    if(end<0)throw Error('No material boundary in '+part)
    shader.fragmentShader='layout(location=1) out vec4 direction;\nlayout(location=2) out vec4 fibres;\n'+
      shader.fragmentShader.slice(0,end)+surface(part)
  }
  return mat
}

function geometry(source,unroll){
  const copy=new T.BufferGeometry()
  // BufferGeometry.toNonIndexed does not preserve half-float attributes
  // in r180. In particular, the hand corrections would become integers.
  const indices=unroll&&source.index?.array
  for(const [name,attr] of Object.entries(source.attributes)){
    const {itemSize:size,array,normalized}=attr
    let field=attr
    if(indices){
      const data=new array.constructor(indices.length*size)
      for(let i=0,j=0;i<indices.length;i++){
        const k=indices[i]*size
        for(let c=0;c<size;c++)data[j++]=array[k+c]
      }
      const A=attr.isFloat16BufferAttribute?T.Float16BufferAttribute:T.BufferAttribute
      field=new A(data,size,normalized)
    }
    // Don't illuminate a figure with an earlier visibility bake. The
    // last two channels hold hand-release corrections and must be zero.
    if(unroll&&['shadeA','shadeB','shadeC'].includes(name)){
      field=new T.Uint8BufferAttribute(new Uint8Array(field.count*4).fill(160),4,true)
      if(name==='shadeC')for(let j=2;j<field.array.length;j+=4)field.array[j]=field.array[j+1]=0
    }
    copy.setAttribute(name,field)
  }
  return copy
}

function sample(mesh,part,spec){
  const {shape,width,height}=spec
  const target=new T.WebGLRenderTarget(width,height,{count:shape?2:3,
    depthBuffer:false,type:shape?T.FloatType:T.UnsignedByteType,
    minFilter:T.NearestFilter,magFilter:T.NearestFilter})
  const geo=geometry(mesh.geometry,!shape)
  const mat=material(mesh,part,spec)
  const draw=shape?new T.Points(geo,mat):new T.Mesh(geo,mat)
  draw.matrixAutoUpdate=draw.frustumCulled=false
  draw.matrix.copy(mesh.matrixWorld)
  scene.add(draw)
  try{
    renderer.setRenderTarget(target)
    renderer.render(scene,lens)
    const Plane=shape?Float32Array:Uint8Array
    const planes=target.textures.map((t,i)=>{
      const data=new Plane(4*width*height)
      renderer.readRenderTargetPixels(target,0,0,width,height,data,0,i)
      return data
    })
    const error=renderer.getContext().getError()
    if(error)throw Error('GL '+error+' sampling '+part)
    return planes
  }finally{
    renderer.setRenderTarget(null)
    scene.remove(draw)
    geo.dispose()
    mat.dispose()
    target.dispose()
  }
}

async function dump(mesh,id,slot,step){
  const part=slotName(mesh),g=mesh.geometry,count=g.attributes.position.count
  const index=g.index?Uint32Array.from(g.index.array):Uint32Array.from({length:count},(_,i)=>i)
  const faces=index.length/3
  const size=Math.ceil(Math.sqrt(count))
  const [p,n]=sample(mesh,part,{width:size,height:size,shape:true})
  const bind=g.attributes.bindPoint
  for(let i=0;i<count;i++){
    if(p[4*i+3]!==1||n[4*i+3]!==1)throw Error('Missing vertex '+i+' on '+part)
    for(let j=4*i;j<4*i+3;j++)if(!Number.isFinite(p[j]+n[j]))throw Error('Nonfinite '+part+' '+i)
    // Open-palm pass for the extra two grip channels of the game.
    if(part==='body'){
      const first=g.attributes.castIndex.getX(i)
      p[4*i+3]=Number(first===7||first===13||first>=17)
    }else p[4*i+3]=bind&&bind.getW(i)>.62&&bind.getY(i)<.134?1:0
  }
  await write(id+'.mesh',new Blob([p.subarray(0,4*count),n.subarray(0,4*count),index]))
  const info={part,id,slot,count,faces}
  if(!step)return info
  if(part==='hair')info.locks=g.userData.locks
  if(part==='wisps')await write(id+'.edge',new Blob([g.attributes.lockEdge.array]))
  const columns=Math.ceil(Math.sqrt(faces*.5))
  const spec={columns,step,width:(step+3)*columns,height:(step+3)*Math.ceil(faces/(columns*2))}
  if(Math.max(spec.width,spec.height)>renderer.capabilities.maxTextureSize)throw Error('Use fewer texels per triangle')
  const planes=sample(mesh,part,spec)
  await write(id+'.layers',new Blob(planes))
  return {...info,...spec}
}

let subject
window.prepare=async(who,kit)=>{
  if(!renderer.extensions.has('EXT_color_buffer_float'))throw Error('Floating-point framebuffers required')
  const [rig,body]=await Promise.all([performanceAthlete(who),appearance(who)])
  const original=rig.root.getObjectsByProperty('isMesh',true)
  const pivot=new T.Group()
  pivot.add(rig.root)
  const dress=fitLeotard(rig)
  body.competition.value=1
  body.roomOrigin.set(1,1.15)
  body.balance()
  const frame={}
  const build=body.fit(rig,()=>frame,{active:true})
  dress(arenaById(kit))
  subject={who,rig,kit,pivot,build,original,frame}
}
window.capture=async(pose,step)=>{
  const {who,rig,kit,pivot,build,original,frame}=subject
  frame.state={pose:stillPose(pose),stance:pose==='standing',puckWeight:Number(pose==='puck')}
  setStill(pivot,rig,pose)
  const meshes=[],parts=[]
  try{
    build.apply()
    rig.root.traverseVisible(m=>{if(m.isMesh)meshes.push(m)})
    for(const [id,m] of meshes.entries()){
      if(!step&&m.material.transparent)continue
      parts.push(await dump(m,id,original.indexOf(m),step))
    }
    return {version:1,who,pose,kit,parts}
  }finally{
    build.restore()
  }
}

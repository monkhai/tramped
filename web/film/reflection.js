import * as T from 'three'
import {skinPalette} from '../cast/palette.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

const {height,footX,hingeZ}=TRAMPOLINE

// Look up from the eye mirrored through the floor. A point h above the
// maple projects onto (eyeHeight*point.xz + h*eye.xz)/(eyeHeight+h).
// Storing that footprint in metres keeps it still through camera pans,
// including objects outside the screen reflected back into the shot.
function layer(size,name,rows=size){
  const target=new T.WebGLRenderTarget(size,rows,{
    generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
  })
  target.texture.name=name
  const scene=new T.Scene(),area=new T.Vector4(),project=new T.Matrix4()
  const uvToClip=new T.Matrix4()
  function aim(eye,maxHeight,bounds){
    // Bound both ends of the apparatus volume, leaving a clear gutter
    // for the rough lobe. The wider moving chart includes the apex.
    const h=eye.y+height,t=maxHeight/(maxHeight+h)
    const x0=-3.4+t*Math.min(0,eye.x+3.4),x1=3.4+t*Math.max(0,eye.x-3.4)
    const z0=-2.3+t*Math.min(0,eye.z+2.3),z1=2.3+t*Math.max(0,eye.z-2.3)
    fit(eye,-height,x0,x1,z0,z1,bounds)
  }
  function fit(eye,base,x0,x1,z0,z1,bounds){
    const h=eye.y-base
    const u=1/(x1-x0+.8),v=1/(z1-z0+.8)
    area.set(u,v,(.4-x0)*u,(.4-z0)*v)
    if(bounds){
      bounds.min.set(x0-.4,base-.001,z0-.4)
      bounds.max.set(x1+.4,base+.001,z1+.4)
    }
    uvToClip.makeScale(2*u,2*v,1).setPosition(2*area.z-1,2*area.w-1,0)
    project.set(
      h,eye.x,0,-eye.x*base,
      0,eye.z,h,-eye.z*base,
      0,1,0,-base-h,
      0,1,0,-base+h
    ).premultiply(uvToClip)
  }
  return {scene,target,area,project,aim,fit}
}

// The empty part of each chart is transparent black. Hardware and
// equipment store covered radiance in RGB, so ordinary mip generation
// preserves the contribution across the edges of very small objects.
function mirrorPass(){
  const clear=new T.Color(),camera=new T.Camera()
  return function draw(renderer,first,second){
    const target=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
    const alpha=renderer.getClearAlpha(),shadows=renderer.shadowMap.enabled
    const {autoClear,autoClearColor,autoClearDepth}=renderer
    renderer.getClearColor(clear)
    try{
      renderer.setClearColor(0,0)
      renderer.autoClear=renderer.autoClearColor=renderer.autoClearDepth=true
      renderer.shadowMap.enabled=false
      if(first){
        renderer.setRenderTarget(first.target)
        renderer.render(first.scene,camera)
      }
      if(second){
        renderer.setRenderTarget(second.target)
        renderer.render(second.scene,camera)
      }
    }finally{
      renderer.setRenderTarget(target,face,level)
      renderer.setClearColor(clear,alpha)
      renderer.autoClear=autoClear
      renderer.autoClearColor=autoClearColor
      renderer.autoClearDepth=autoClearDepth
      renderer.shadowMap.enabled=shadows
    }
  }
}

const fragmentShader=/* glsl */`
  varying vec4 radiance;
  void main(){gl_FragColor=radiance;}
`

// Share just the three opaque meshes' geometry. The instanced coils lie
// under the pads and the transparent contact sheet is already on the floor.
function fixedParts({supports,suspension,pads},frame){
  const material=new T.ShaderMaterial({
    name:'Underside of the folding frame',vertexColors:true,side:T.DoubleSide,
    uniforms:{floorProjection:{value:frame.project}},fragmentShader,
    vertexShader:/* glsl */`
      uniform mat4 floorProjection;
      varying vec4 radiance;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        gl_Position=floorProjection*p;
        vec3 n=mat3(modelMatrix)*normal;
        float bounce=.31+.16*max(0.,-n.y)+.12*abs(n.z);
        float shade=.62+.38*smoothstep(.28,.81,-p.y);
        radiance=vec4(color.rgb*bounce*shade,1.);
      }
    `
  })
  const parts=[]
  for(const source of [...supports.children,...suspension.children,pads]){
    if(!source.isMesh||source.isInstancedMesh||source.material.transparent)continue
    const mesh=new T.Mesh(source.geometry,material)
    mesh.matrixAutoUpdate=mesh.frustumCulled=false
    frame.scene.add(mesh)
    parts.push({mesh,source})
  }
  // The venue picker sets the final pad dye on the live color attribute,
  // leaving the printed badge intact. A dye change invalidates this layer
  // even when the player returns to the exact same camera position.
  let dye=-1
  function changed(){
    let dirty=dye!==pads.geometry.attributes.color.version
    dye=pads.geometry.attributes.color.version
    for(const {mesh,source} of parts){
      if(mesh.geometry!==source.geometry){
        mesh.geometry=source.geometry
        dirty=true
      }
      if(!mesh.matrix.equals(source.matrixWorld)||mesh.visible!==source.visible){
        mesh.matrix.copy(source.matrixWorld)
        mesh.matrixWorldNeedsUpdate=true
        mesh.visible=source.visible
        dirty=true
      }
    }
    return dirty
  }
  return {changed,dispose:()=>material.dispose()}
}

// Collapse neighbouring vertices once in the fitting pose. Keep the actual
// vertex closest to each cell centre and remap the original triangles.
// The same palette drives the reduced mesh in the floor pass, including
// the final leg and ankle corrections from the foot plant.
function simplify(g,indices,start){
  const {position,bindPoint}=g.attributes
  const p=bindPoint??position,cells=new Map(),samples=[],distance=[]
  const remap=new Uint32Array(p.count)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*24,y=p.getY(i)*24,z=p.getZ(i)*24
    const a=Math.round(x),b=Math.round(y),c=Math.round(z)
    // At rest an arm can graze the torso. Keep their cells separate.
    const key=a+256*b+65536*c+(bindPoint?.getW(i)>.5?16777216:0)
    const d=(x-a)**2+(y-b)**2+(z-c)**2
    let k=cells.get(key)
    if(k===undefined){
      k=samples.length
      cells.set(key,k)
    }else if(d>=distance[k]){
      remap[i]=start+k
      continue
    }
    samples[k]=i
    distance[k]=d
    remap[i]=start+k
  }
  const faces=g.index?.array
  for(let i=0;i<(faces?.length??p.count);i+=3){
    const a=remap[faces?faces[i]:i],b=remap[faces?faces[i+1]:i+1],c=remap[faces?faces[i+2]:i+2]
    if(a!==b&&b!==c&&c!==a)indices.push(a,b,c)
  }
  return samples
}

// Only broad differences in reflected radiance survive the satin finish.
const skin=[.39,.19,.105],kit=[.033,.061,.119],white=[.54,.52,.49]
function pigment(mesh,i,female){
  const {bindPoint,cutPoint,position,cut}=mesh.geometry.attributes
  if(cut){
    if(cut.getY(i)>0)return white
    if(cut.getX(i)>0)return female||position.getY(i)>.14?kit:white
    return skin
  }
  if(bindPoint)return bindPoint.getW(i)>.39||bindPoint.getY(i)>.538?skin:kit
  if(cutPoint)return female?(cutPoint.getX(i)>.064?skin:kit):white
  if(mesh.material.name==='Rib knit socks')return white
  return position.getY(i)>.214?[.036,.023,.016]:skin
}

// Read a tiny filtered copy of the four sewing charts only when the
// outfit changes. The maple reflection has no high-frequency cloth
// detail, but a white sleeve needs to change to skin on a sleeveless kit.
function clothSampler(wardrobe){
  const image=wardrobe?.panelMap.value?.image
  if(!image||!wardrobe.hasPrint.value)return null
  const canvas=document.createElement('canvas')
  canvas.width=96;canvas.height=64
  const ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,96,64)
  const {data}=ctx.getImageData(0,0,96,64)
  const rgb=new T.Color(),tone=[0,0,0],sleeves=wardrobe.sleeveLength.value>0
  const c=Math.cos(Math.PI/5),s=Math.sin(Math.PI/5)
  return (p,cut,i)=>{
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),az=Math.abs(z)
    const a=Math.atan2(z,Math.max(.001,Math.abs(x)))
    const side=Math.max(-.48,Math.min(.48,1.7*z+.32*a/Math.PI))
    let u=(x>0?.5-side:1.5+side)*32,v=64*(.6-y)/.72
    const rise=.585-y
    if(sleeves&&(y>.40?az>.105+.29*rise+.32*rise*rise:cut.getZ(i)>.43)){
      const dy=c*(y-.53)-s*(az-.188),dz=s*(y-.53)+c*(az-.188)
      u=(z>0?72:88)-Math.atan2(x,dz)*8/Math.PI
      v=100*(.07-dy)
    }
    const col=Math.min(95,Math.max(0,Math.floor(u)))
    const row=Math.min(63,Math.max(0,Math.floor(v)))
    const k=(row*96+col)*4
    return rgb.setRGB(data[k]/255,data[k+1]/255,data[k+2]/255,T.SRGBColorSpace)
      .multiplyScalar(.72).toArray(tone)
  }
}

function movingParts({bed},rig,motion,eye,nylon=.365){
  const indices=[],tones=[],parts=[]
  function add(mesh,samples,cloth=false){
    const slot=parts.length
    const matrix=new T.Matrix4()
    parts.push({mesh,matrix,samples:new Uint32Array(samples)})
    for(const i of samples){
      const tint=cloth?[.46,.45,.42]:pigment(mesh,i,rig.female)
      tones.push(...tint,slot)
    }
  }
  rig.root.traverseVisible(mesh=>{
    if(!mesh.isMesh)return
    const g=mesh.geometry,a=g.attributes
    if(a.castIndex||a.bindPoint||a.cutPoint||mesh.material.name==='Rib knit socks'||mesh.name==='Featureless study head')
      add(mesh,simplify(g,indices,tones.length/4))
  })
  // Draw the open nylon last, over the opaque athlete. A separate depth
  // test for each fold lets the compressed bed occlude the body from below.
  const {widthSegments:w,heightSegments:h}=bed.geometry.parameters
  const grid=[],row=w/4+1
  for(let j=0;j<=h;j+=4)for(let i=0;i<=w;i+=4){
    const k=tones.length/4+grid.length
    if(i&&j)indices.push(k-row-1,k-1,k-row,k-1,k,k-row)
    grid.push(j*(w+1)+i)
  }
  add(bed,grid,true)
  const g=new T.BufferGeometry().setIndex(indices)
  const xyz=new T.BufferAttribute(new Float32Array(tones.length/4*3),3).setUsage(T.DynamicDrawUsage)
  g.setAttribute('position',xyz)
  g.setAttribute('tintPart',new T.Float32BufferAttribute(tones,4))
  const cast=parts.find(p=>p.mesh.userData.cast)
  const bones=cast?.mesh.userData.cast.uniform
  const previous=bones&&new Float32Array(bones.value.length).fill(NaN)
  const tint=g.attributes.tintPart
  if(cast){
    const start=parts.slice(0,parts.indexOf(cast)).reduce((n,p)=>n+p.samples.length,0)
    for(const key of ['castIndex','castWeight','castRow']){
      const src=cast.mesh.geometry.attributes[key]
      const size=src.itemSize
      const values=new src.array.constructor(tones.length/4*size)
      cast.samples.forEach((i,j)=>values.set(src.array.subarray(size*i,size*(i+1)),size*(start+j)))
      g.setAttribute(key,new T.BufferAttribute(values,size,src.normalized))
    }
  }
  const material=new T.ShaderMaterial({
    name:'Gymnast and moving web in maple',side:T.DoubleSide,forceSinglePass:true,
    transparent:true,premultipliedAlpha:true,depthWrite:true,
    uniforms:{floorProjection:{value:motion.project},mirrorEye:{value:eye},
      partFrame:{value:parts.map(p=>p.matrix)},...bones?{castBones:bones,
        capWeights:cast.mesh.userData.cast.capWeights,toePoint:cast.mesh.userData.cast.toePoint,
        castSculpt:{value:cast.mesh.geometry.userData.shoulders}}:{}},fragmentShader,
    vertexShader:/* glsl */`
      ${bones?skinPalette:''}
      attribute vec4 tintPart;
      uniform mat4 partFrame[${parts.length}],floorProjection;
      uniform vec3 mirrorEye;
      varying vec4 radiance;
      void main(){
        int part=int(tintPart.w);
        vec3 vertex=position;
        ${bones?'if(part=='+parts.indexOf(cast)+'){vec3 n=vec3(0.,1.,0.);poseSurface(vertex,n);}':''}
        vec4 p=partFrame[part]*vec4(vertex,1.);
        gl_Position=floorProjection*p;
        float coverage=1.;
        if(part==${parts.length-1}){
          vec2 slope=abs(mirrorEye.xz-p.xz)/gl_Position.w;
          coverage=min(.78,${nylon}+.048*(slope.x+slope.y));
        }
        radiance=vec4(tintPart.rgb*coverage,coverage);
      }
    `
  })
  const mesh=new T.Mesh(g,material)
  mesh.frustumCulled=false
  motion.scene.add(mesh)
  function changed(){
    let k=0,dirty=false,upload=false
    if(bones)for(let i=0;i<previous.length;i++)if(previous[i]!==bones.value[i]){
      previous.set(bones.value)
      dirty=true
      break
    }
    for(const part of parts){
      const {mesh,matrix,samples}=part
      if(!matrix.equals(mesh.matrixWorld)){
        matrix.copy(mesh.matrixWorld)
        dirty=true
      }
      const p=mesh.geometry.attributes.position
      if(part.source===p&&part.version===p.version){
        k+=3*samples.length
        continue
      }
      if(part===cast&&rig.female){
        const dye=clothSampler(rig.wardrobe),{cut}=mesh.geometry.attributes
        for(let i=0;i<samples.length;i++){
          const j=samples[i]
          let colour=pigment(mesh,j,true)
          if(dye&&colour===kit)colour=dye(p,cut,j)
          tint.setXYZ(k/3+i,...colour)
        }
        tint.needsUpdate=true
      }
      part.source=p
      part.version=p.version
      upload=true
      for(let i=0;i<samples.length;i++){
        const q=3*samples[i]
        xyz.array[k++]=p.array[q]
        xyz.array[k++]=p.array[q+1]
        xyz.array[k++]=p.array[q+2]
      }
    }
    if(upload)xyz.needsUpdate=true
    return upload||dirty
  }
  return {changed,dispose(){g.dispose();material.dispose()}}
}

const maple=/* glsl */`
  uniform sampler2D mirrorFrame,mirrorMotion;
  uniform vec4 mirrorFrameArea,mirrorMotionArea;
  uniform float mirrorReady;
  vec3 reflectedApparatus(vec3 hall,vec2 p,vec3 ray,vec3 incident,float grade){
    vec2 uv=p*mirrorFrameArea.xy+mirrorFrameArea.zw;
    vec2 live=p*mirrorMotionArea.xy+mirrorMotionArea.zw;
    if(mirrorReady<.5||any(greaterThan(abs(live-.5),vec2(.5))))return hall;
    // Preserve the sharp contact at each rubber foot. Higher parts see a
    // wider cone and follow the same grain deflection as the hall lights.
    float gap=abs(abs(p.x)-${footX})+max(0.,abs(p.y)-${hingeZ});
    float lift=smoothstep(.015,.31,gap);
    float slope=max(.18,-incident.y);
    vec2 drift=clamp(ray.xz/max(.18,ray.y)-incident.xz/slope,vec2(-.14),vec2(.14));
    float blur=clamp(.55*log2(1./slope)+.42*grade,0.,1.4);
    vec4 moving=textureLod(mirrorMotion,live+1.14*drift*mirrorMotionArea.xy,1.7+blur);
    vec4 rigid=textureLod(mirrorFrame,uv+.74*lift*drift*mirrorFrameArea.xy,.55+lift*(1.65+blur));
    // Premultiplied coverage replaces the hidden part of the enclosure.
    // The existing varnish Fresnel then mixes the whole reflection once.
    vec3 back=moving.rgb+hall*(1.-moving.a);
    return rigid.rgb+back*(1.-rigid.a);
  }
`

// At runway height the ceiling reflections reach the very edge of the
// take-off track. Collapse all rigid pieces of the course into one opaque
// underside. The low-frequency reflection does not need individual coils.
function underside(course){
  const xyz=[],color=[],indices=[]
  const position=new T.Vector3(),dye=new T.Color()
  course.updateWorldMatrix(true,true)
  course.traverseVisible(m=>{
    if(!m.isMesh||m.isInstancedMesh||!m.material.isMeshStandardMaterial||
      m.material.transparent||m.material.userData.footContact)return
    const g=m.geometry,{position:p,color:c}=g.attributes
    if(p.usage===T.DynamicDrawUsage)return
    const tone=m.material.metalness>.45?.26:.49
    for(const i of simplify(g,indices,xyz.length/3)){
      position.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld)
      if(c)dye.fromBufferAttribute(c,i).multiply(m.material.color)
      else dye.copy(m.material.color)
      xyz.push(position.x,position.y,position.z)
      color.push(dye.r*tone,dye.g*tone,dye.b*tone)
    }
  })
  const g=new T.BufferGeometry().setIndex(indices)
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  return g
}

// The stored mats, wheels, chalk stand and column shoes stand in front of
// the baked walls. Their reflections obscure the wall, including when the
// objects themselves leave the shot. Reuse the real indexed, lit geometry.
export function storageReflection(source,base,runway=false){
  const image=layer(1536,'Maple · stored equipment',runway?608:384)
  const material=new T.ShaderMaterial({
    name:'Equipment in maple',vertexColors:true,side:T.DoubleSide,
    uniforms:{floorProjection:{value:image.project}},fragmentShader,
    vertexShader:/* glsl */`
      uniform mat4 floorProjection;
      varying vec4 radiance;
      void main(){
        gl_Position=floorProjection*vec4(position,1.);
        radiance=vec4(color.rgb,1.);
      }
    `
  })
  const mesh=new T.Mesh(source.geometry,material)
  mesh.frustumCulled=false
  image.scene.add(mesh)
  const {geometry}=mesh
  if(!geometry.boundingBox)geometry.computeBoundingBox()
  const {min,max}=geometry.boundingBox.clone()
  const eye=new T.Vector3(),previous=new T.Vector3(),draw=mirrorPass()
  let rigid,moving
  // The room and the gymnast can finish loading in either order. Bind
  // them on their first draw. Only the DMT camera translates, so its
  // runner and webbing can share the same changing projection.
  function bindCourse(rig){
    const course=source.parent.getObjectByName('Double Mini course')
    const bed=course.getObjectByName('Continuous open-ended 6 mm webbing')
    rigid=underside(course)
    rigid.computeBoundingBox()
    min.x=Math.min(min.x,rigid.boundingBox.min.x-1.8)
    max.x=Math.max(max.x,rigid.boundingBox.max.x+1.8)
    const fixed=new T.Mesh(rigid,material)
    fixed.frustumCulled=false
    image.scene.add(fixed)
    moving=movingParts({bed},rig,image,eye,.51)
  }
  const volume=new T.Frustum(),clip=new T.Matrix4(),bounds=new T.Box3()
  const storedMap={value:null},storedArea={value:image.area}
  function install(shader){
    Object.assign(shader.uniforms,{storedMap,storedArea})
    shader.fragmentShader='uniform sampler2D storedMap;\nuniform vec4 storedArea;\n'+
      shader.fragmentShader.replace('// REFLECT_STORAGE',/* glsl */`
        vec2 place=p*storedArea.xy+storedArea.zw;
        if(all(lessThan(abs(place-.5),vec2(.5)))){
          // Keep the feet sharp. The cone of reflected directions spreads
          // out over the upper mats and follows the slope of the finish.
          float h=max(.18,-incident.y);
          float rise=smoothstep(0.,1.35,(p.y+10.)*h/max(.2,-incident.z));
          ${runway?'rise*=1.-smoothstep(-3.,-2.,p.y)*(1.-smoothstep(.25,1.9,abs(p.y)*h));':''}
          vec2 offset=clamp(reflected.xz/max(.18,reflected.y)-incident.xz/h,vec2(-.17),vec2(.17));
          vec4 gear=textureLod(storedMap,place+rise*offset*storedArea.xy,
            .46+rise*(1.56+.51*log2(1./h)+.39*grade));
          highlight=gear.rgb+(1.-gear.a)*highlight;
        }
      `)
  }
  function render(renderer,view,runner){
    // Storage positions are already in floor-local metres, including the
    // foot of every post. Move the reflected eye into those coordinates.
    view.getWorldPosition(eye)
    eye.y-=base
    if(runway){
      if(!moving)bindCourse(runner)
      runner.root.updateWorldMatrix(true,true)
    }
    const animated=moving?.changed()
    if(!animated&&storedMap.value&&eye.equals(previous))return
    storedMap.value=null
    const t=max.y/(max.y+eye.y)
    const back=max.z+t*Math.max(0,eye.z-max.z)
    const front=runway?Math.max(2,2+8/(8+eye.y)*(eye.z-2)):back
    image.fit(eye,0,min.x+t*Math.min(0,eye.x-min.x),max.x+t*Math.max(0,eye.x-max.x),
      min.z+t*Math.min(0,eye.z-min.z),front,bounds)
    bounds.min.y+=base
    bounds.max.y+=base
    volume.setFromProjectionMatrix(clip.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse))
    if(!volume.intersectsBox(bounds))return
    draw(renderer,image)
    previous.copy(eye)
    storedMap.value=image.target.texture
  }
  function dispose(){
    storedMap.value=null
    image.target.dispose()
    rigid?.dispose()
    moving?.dispose()
    material.dispose()
  }
  return {render,install,dispose}
}

export function createReflection(trampoline,rig){
  const frame=layer(384,'Maple · apparatus'),motion=layer(256,'Maple · motion')
  const eye=new T.Vector3(),previous=new T.Vector3(),draw=mirrorPass()
  const viewVolume=new T.Frustum(),clip=new T.Matrix4(),footprint=new T.Box3()
  const fixed=fixedParts(trampoline,frame),moving=movingParts(trampoline,rig,motion,eye)
  const uniforms={mirrorFrame:{value:null},mirrorMotion:{value:null},mirrorReady:{value:0},
    mirrorFrameArea:{value:frame.area},mirrorMotionArea:{value:motion.area}}
  function install(shader){
    const mark='// REFLECT_HARDWARE'
    if(!shader.fragmentShader.includes(mark))return
    Object.assign(shader.uniforms,uniforms)
    shader.fragmentShader=maple+shader.fragmentShader.replace(mark,
      'highlight=reflectedApparatus(highlight,p,reflected,incident,grade);')
  }
  function render(renderer,view){
    view.getWorldPosition(eye)
    const moved=!uniforms.mirrorReady.value||!eye.equals(previous)
    if(moved){
      uniforms.mirrorReady.value=0
      frame.aim(eye,height+.16)
      motion.aim(eye,10.5,footprint)
    }
    // Cull the receiving rectangle, never the reflected meshes. Leave
    // buffer versions untouched at the apex so the next visible frame
    // sees every change made while the view was tilted away.
    viewVolume.setFromProjectionMatrix(clip.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse))
    if(!viewVolume.intersectsBox(footprint))return
    const refresh=fixed.changed()||moved,animate=moving.changed()||moved
    if(!refresh&&!animate)return
    uniforms.mirrorReady.value=0
    draw(renderer,refresh&&frame,animate&&motion)
    previous.copy(eye)
    uniforms.mirrorFrame.value=frame.target.texture
    uniforms.mirrorMotion.value=motion.target.texture
    uniforms.mirrorReady.value=1
  }
  function dispose(){
    uniforms.mirrorReady.value=0
    uniforms.mirrorFrame.value=uniforms.mirrorMotion.value=null
    fixed.dispose()
    moving.dispose()
    frame.target.dispose()
    motion.target.dispose()
  }
  return {install,render,dispose}
}

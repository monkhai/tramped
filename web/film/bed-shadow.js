import {MathUtils,Matrix4,Vector3,Vector4} from 'three'
import {eventLights} from './banks.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

// The web is only 128 × 64 quads. Filter the broad cast shadow there,
// then resolve the much smaller contacts between those vertices on the
// actual triangles. Positions and radii are in metres in the bed frame.
export const penumbra=/* glsl */`
  uniform vec3 bedKey,bedFill;
  // X runs along the strip banks. Express both the caster and receiver
  // in a plane perpendicular to the light, also on the sides of a dip.
  mat3 bedLightFrame(vec3 source){
    vec3 z=normalize(source*mat3(modelMatrix));
    vec3 x=normalize(vec3(source.y,-source.x,0.)*mat3(modelMatrix));
    return mat3(x,cross(z,x),z);
  }

  float bedPenumbra(vec4 a,vec4 b,mat3 frame,vec2 spread){
    vec3 p=a.xyz*frame, axis=(b.xyz-a.xyz)*frame;
    // A nearly end-on limb still has depth. Prefer its nearer end
    // smoothly instead of flipping between the two projected endpoints.
    float span2=dot(axis.xy,axis.xy);
    float d=span2+.017*axis.z*axis.z;
    float t=clamp(-(dot(p.xy,axis.xy)+.017*p.z*axis.z)/max(d,.000001),0.,1.);
    vec3 q=p+axis*t;
    float r=mix(a.w,b.w,t);
    vec2 blur=.014+spread*max(0.,q.z-r);
    vec2 width2=r*r+blur*blur;
    float area=r*r*inversesqrt(width2.x*width2.y);
    float u=dot(q.xy,q.xy/width2);
    // A foreshortened limb blurs away on two axes. A long one still
    // fills the source along its length and loses contrast across it.
    float extent=span2/(span2+dot(blur,blur));
    float density=sqrt(area*mix(area,1.,extent));
    return smoothstep(-r,.25*r,q.z)*density*exp(-mix(u,.72*u*u,area));
  }

`

const foam=/* glsl */`
  // Intersect a ray from the actual moving surface with the top and
  // underside of the two different thicknesses of foam. Oblique light
  // can reach the web through the open frame from underneath a pad.
  float rimShadow(vec3 p,vec3 light,vec2 radius){
    const vec2 lip=vec2(${TRAMPOLINE.endJoint},${TRAMPOLINE.sideLip});
    const vec2 top=vec2(${TRAMPOLINE.endPadTop},${TRAMPOLINE.padTop});
    const vec2 rail=vec2(${TRAMPOLINE.length*.5},${TRAMPOLINE.width*.5});
    float low=max(0.,${TRAMPOLINE.padBase}-p.y);
    vec2 high=max(vec2(0.),top-p.y);
    vec2 slope=light.xz/max(.05,light.y);
    vec2 underside=abs(p.xz+slope*low);
    vec2 crest=abs(p.xz+slope*high);
    vec2 width=.022+radius*high;
    vec2 hit=smoothstep(-width,width,max(underside,crest)-lip);
    hit*=1.-smoothstep(-width,width,min(underside,crest)-rail);
    hit*=smoothstep(0.,.03,high);
    return max(hit.x,hit.y);
  }

  vec4 bedLighting(vec3 point,vec3 n,vec3 key,vec3 fill,vec2 windowSize,vec2 fillSize,float event,vec2 cover){
    vec2 border=vec2(rimShadow(point,key,windowSize),rimShadow(point,fill,fillSize));
    cover+=.78*border*(1.-cover);
    vec2 direct=max(vec2(0.),vec2(dot(n,key),dot(n,fill)));
    direct*=mix(vec2(.58,.49),vec2(.55,.46),event);
    vec3 keyColour=mix(vec3(.97,.99,1.05),vec3(.98,1.,1.03),event);
    vec3 fillColour=mix(vec3(1.08,.99,.88),vec3(.88,.95,1.07),event);
    return vec4(keyColour*direct.x*cover.x+fillColour*direct.y*cover.y,1.-direct.x-direct.y);
  }
`

const vertex=penumbra+foam+/* glsl */`
  void bedVisibility(vec3 point,vec3 n){
    float event=bedCompetition;
    mat3 key=bedLightFrame(bedKey);
    mat3 fill=bedLightFrame(bedFill);
    vec2 windowSize=mix(vec2(.252,.202),vec2(.216,.151),event);
    vec2 fillSize=mix(vec2(.288,.195),vec2(.275,.194),event);
    vec2 peak=vec2(0.),sum=vec2(0.);
    float contact=0., detail=0.;
    for(int i=0;i<BED_POINTS;i+=2){
      vec4 a=bedPoints[i],b=bedPoints[i+1];
      a.xyz-=point;
      b.xyz-=point;
      vec2 cover=vec2(bedPenumbra(a,b,key,windowSize),bedPenumbra(a,b,fill,fillSize));
      peak=max(peak,cover);
      sum+=cover;
      vec4 nearest=bedNearest(a,b);
      if(i<BED_DETAIL){
        // Conservative band around the feet and hands. Most fragments
        // never run the detailed test, even in a close-up.
        detail=max(detail,1.-smoothstep(.0196,.0529,dot(nearest.xyz,nearest.xyz)));
      }else{
        contact=max(contact,bedContact(nearest,n));
      }
    }

    // Adjacent links can hide the same light. Keep the strongest core
    // once and let the other links fill in the diffuse penumbra.
    vec2 cover=1.-(1.-peak)*exp(-.43*(sum-peak));
    bedCast=bedLighting(point,n,key[2],fill[2],windowSize,fillSize,event,cover);
    bedReceiver=vec4(point,detail);
    bedFacing=vec4(n,contact);
  }
`

const shared=/* glsl */`
  uniform vec4 bedPoints[BED_POINTS];
  varying vec4 bedCast, bedReceiver, bedFacing;

  // Nearest sphere on a tapered limb, relative to this point of webbing.
  vec4 bedNearest(vec4 a,vec4 b){
    vec3 axis=b.xyz-a.xyz;
    float t=clamp(-dot(a.xyz,axis)/max(.000001,dot(axis,axis)),0.,1.);
    return mix(a,b,t);
  }

  // Approximate the solid angle lost from the ambient hemisphere.
  float bedContact(vec4 q,vec3 n){
    float h=dot(q.xyz,n), r=q.w+.003;
    float inv=inversesqrt(max(r*r,dot(q.xyz,q.xyz)));
    float area=r*r*inv*inv;
    return smoothstep(-r,0.,h)*area*mix(max(0.,h*inv),1.,area);
  }
`

const fragment=/* glsl */`
  {
    float contact=bedFacing.w;
    if(bedReceiver.w>0.){
      vec3 n=normalize(bedFacing.xyz);
      for(int i=0;i<BED_DETAIL;i+=2){
        vec4 a=bedPoints[i],b=bedPoints[i+1];
        a.xyz-=bedReceiver.xyz;
        b.xyz-=bedReceiver.xyz;
        contact=max(contact,bedReceiver.w*bedContact(bedNearest(a,b),n));
      }
    }
    // Share one contact term across all limbs and light sources. Keep
    // the openings, hems, coloured yarn and alpha of the woven material.
    vec3 blocked=bedCast.rgb+bedCast.a*contact;
    outgoingLight*=1.-clamp(blocked,.84*contact,.93);
  }
  #include <opaque_fragment>
`

// A flat bed needs only the pad silhouette. Use the competition lamps
// in bed space and skip the full limb traversal and moving shadow map.
// Evaluate near the hem, where a ray can actually reach the foam.
export function restingShadow(bed){
  bed.receiveShadow=false
  const mat=bed.material,compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+'-resting'
  mat.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.fragmentShader=foam+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 p=(vMapUv-.5)*bedSize*vec2(1.,-1.);
      if(any(greaterThan(abs(p),bedSize*.5-.20))){
        vec3 key=normalize(vec3(${eventLights.key.offset}));
        vec3 fill=normalize(vec3(${eventLights.rim.offset}));
        vec4 occlusion=bedLighting(vec3(p.x,0.,p.y),vec3(0.,1.,0.),key,fill,vec2(.216,.151),vec2(.275,.194),1.,vec2(0.));
        outgoingLight*=1.-clamp(occlusion.rgb,0.,.93);
      }
      #include <opaque_fragment>
    `)
  }
}

export function bedContacts({bed,heightAt},rig,bindSection){
  // The small shadow camera follows the athlete and crops the bed in
  // flight. Receiving it as well would draw a second, hard contact.
  bed.receiveShadow=false
  const toBed=new Matrix4(),local=new Matrix4()
  const limit=48,surface=new Float64Array(limit*3),vertexPoint=new Vector3()
  const updates=[],body=[],detail=[]
  function joint(node,r,x=0,y=0){
    const point=new Vector4()
    updates.push(()=>{
      point.set(x,y,0,1).applyMatrix4(node.matrixWorld).applyMatrix4(toBed)
      point.w=r
    })
    return point
  }

  // Select a sparse cross-section once in the bind pose. Read its posed
  // lower envelope after toe roll and palm planting, both of which move
  // the visible surface independently of the toe and wrist pivots.
  function section(mesh,inside,r,axis=false){
    const p=mesh.geometry.attributes.position,indices=[],palette=mesh.userData.cast
    for(let i=0;i<p.count;i++)if(inside(i))indices.push(i)
    if(indices.length<2)throw new Error('Expected a fitted body cross-section')
    const count=Math.min(limit,indices.length)
    const samples=Array.from({length:count},(_,i)=>indices[Math.round(i*(indices.length-1)/(count-1))])
    const sampleCast=palette&&bindSection?.(mesh.geometry,samples,palette)
    const point=new Vector4()
    updates.push(()=>{
      const posed=sampleCast?.()
      const m=local.multiplyMatrices(toBed,mesh.matrixWorld).elements
      const a=mesh.geometry.attributes.position.array
      let x=0,y=0,z=0,low=Infinity
      for(let i=0;i<count;i++){
        const k=samples[i]
        if(posed)vertexPoint.fromArray(posed,3*i)
        else if(palette)palette.point(mesh.geometry,k,vertexPoint)
        else vertexPoint.fromArray(a,3*k)
        const {x:u,y:v,z:w}=vertexPoint
        const px=m[0]*u+m[4]*v+m[8]*w+m[12]
        const py=m[1]*u+m[5]*v+m[9]*w+m[13]
        const pz=m[2]*u+m[6]*v+m[10]*w+m[14]
        surface[3*i]=px;surface[3*i+1]=py;surface[3*i+2]=pz
        x+=px;y+=py;z+=pz;low=Math.min(low,py)
      }
      x/=count;z/=count
      if(axis)return point.set(x,y/count,z,r)
      // A planted palm follows the slope. Its lowest vertex can be
      // several centimetres below the web at the middle of the hand.
      // Match the minimum *clearance* only while close to the bed.
      const level=heightAt(x,z),free=MathUtils.smoothstep(low-level,.025,.14)
      if(free<1){
        let gap=Infinity
        for(let i=0;i<3*count;i+=3)
          gap=Math.min(gap,surface[i+1]-heightAt(surface[i],surface[i+2]))
        low=MathUtils.lerp(level+gap,low,free)
      }
      point.set(x,low+r,z,r)
    })
    return point
  }

  const j=rig.joints,hip=joint(j.hip,.11),waist=joint(j.lumbar,.106)
  const chest=joint(j.chest,.132),neck=joint(j.neck,.073)
  // The rig's head pivot is at the crown.
  const skull=joint(j.neck,.10,.014,.185)
  body.push(hip,waist,waist,chest,chest,neck,neck,skull)
  const cast=rig.castSurface
  const skin=cast??rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {bindPoint:bind,position,cut}=skin.geometry.attributes
  // Select the same part of each limb before and after posing. The
  // DQ palette includes the solved shin rotation and the wrist fit.
  function slice(side,leg,lo,hi,r,axis=false){
    const angle=(leg?7:36)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
    const y=leg?0:.53,z=leg?.078:.188
    return section(skin,i=>{
      const lateral=side.s*position.getZ(i)
      if(lateral<=0||(leg?cut.getW(i):cut.getZ(i))<.90)return false
      const down=(y-position.getY(i))*c+(lateral-z)*s-y
      return down>=lo&&down<=hi
    },r,axis)
  }
  const thighs=[],shoulders=[]
  for(const side of rig.sides){
    // Foot roll also corrects the displayed knee by swapping the draw
    // buffer on the leg. Its joint stays fixed for the simulation.
    const leg=side.thigh.parent.children.find(m=>{
      const g=m.geometry
      return g?.attributes.cutPoint&&g.attributes.study.getZ(g.userData.rings.count-1)*side.s>0
    })
    const thigh=joint(side.thigh,.096)
    const knee=cast?slice(side,true,.431,.459,.065,true):leg?section(leg,i=>Math.abs(leg.geometry.attributes.cutPoint.getX(i)-.445)<.001,.065,true):
      joint(side.knee,.065)
    const shoulder=joint(side.shoulder,.076),elbow=joint(side.elbow,.047),wrist=joint(side.wrist,.029)
    thighs.push(thigh)
    shoulders.push(shoulder)
    let sock
    side.ankle.traverse(m=>{if(m.isMesh&&m.material.name==='Rib knit socks')sock=m})
    const uv=sock.geometry.attributes.uv
    const sole=(lo,hi,r)=>section(sock,i=>uv.getY(i)>=lo&&uv.getY(i)<=hi,r)
    const hand=(lo,hi,r)=>section(skin,i=>bind.getW(i)>.9&&bind.getZ(i)*side.s>.096&&
      -bind.getY(i)>=lo&&-bind.getY(i)<=hi,r)
    const heel=sole(-.031,.008,.043),ball=sole(.122,.156,.039),toe=sole(.185,.21,.022)
    const palm=cast?slice(side,false,.060,.103,.039):hand(.06,.103,.039)
    const tips=cast?slice(side,false,.169,.204,.027):hand(.182,.225,.028)
    body.push(thigh,knee,knee,heel,shoulder,elbow,elbow,wrist)
    detail.push(heel,ball,ball,toe,wrist,palm,palm,tips)
  }
  body.push(...thighs,...shoulders)
  const points=detail.concat(body)
  function update(){
    toBed.copy(bed.matrixWorld).invert()
    for(let i=0;i<updates.length;i++)updates[i]()
  }
  return {points,detail,body,update}
}

export function bedShadow(trampoline,rig,competition,transmission){
  const {bed}=trampoline
  const {points,detail,body,update}=bedContacts(trampoline,rig)
  transmission.bind(body)
  const declarations=`#define BED_POINTS ${points.length}\n#define BED_DETAIL ${detail.length}\n`+shared
  const mat=bed.material,compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+'-film-bed-shadow'
  mat.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.uniforms.bedPoints={value:points}
    Object.assign(shader.uniforms,transmission.lights)
    shader.uniforms.bedCompetition=competition
    shader.vertexShader=declarations+'uniform float bedCompetition;\n'+vertex+shader.vertexShader
      .replace('#include <project_vertex>',`
        bedVisibility(transformed,normalize(objectNormal));
        #include <project_vertex>
      `)
    shader.fragmentShader=declarations+shader.fragmentShader.replace('#include <opaque_fragment>',fragment)
  }
  mat.needsUpdate=true
  return ()=>{
    update()
    transmission.update()
  }
}

export {shared as bedGeometry,vertex as bedVertex,fragment as bedFragment}

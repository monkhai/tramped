import {BufferAttribute,DynamicDrawUsage,MeshDepthMaterial,RGBADepthPacking,Sphere,Vector4} from 'three'
import {bedStream} from '../../engine/surface.js'

// The solver moves the bed vertically. The contact solver and bounds still
// need its live XYZ array, but WebGL only needs a fresh Y per vertex.
function heightStream(bed){
  const geometry=bed.geometry,points=geometry.attributes.position
  const stream=bedStream(points)
  const heights=new BufferAttribute(stream?.values??new Float32Array(points.count),1).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position',new BufferAttribute(points.array,3))
  geometry.setAttribute('bedHeight',heights)
  geometry.computeBoundingBox()
  const box=geometry.boundingBox,sphere=new Sphere()
  const depth=bed.customDepthMaterial=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  depth.onBeforeCompile=lift
  bed.material.addEventListener('dispose',()=>depth.dispose())
  let version=-1
  return ()=>{
    if(version===points.version)return
    version=points.version
    // Collect the live bounds here so the camera and shadow passes don't
    // have to scan the same grid again. X and Z keep the rest footprint.
    if(stream){
      box.min.y=stream.bounds[0]
      box.max.y=stream.bounds[1]
    }else{
      let low=Infinity,high=-Infinity
      for(let i=0;i<points.count;i++){
        const y=points.array[3*i+1]
        heights.array[i]=y
        low=Math.min(low,y)
        high=Math.max(high,y)
      }
      box.min.y=low
      box.max.y=high
    }
    geometry.boundingBox=box
    geometry.boundingSphere=box.getBoundingSphere(sphere)
    heights.needsUpdate=true
  }
}

// Use the same height in the colour and directional shadow passes.
function lift(shader){
  shader.vertexShader='attribute float bedHeight;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>','#include <begin_vertex>\ntransformed.y=bedHeight;')
}

// Soft shadow of the athlete on moving webbing. Each endpoint stores its
// bed-space position, gap to the local grid and approximate body radius.
// Evaluate at bed vertices, so a full-screen close-up costs the same as a
// small landing. Only the existing bed mesh receives the extra shading.
export function contactLight({bed,heightAt},rig){
  const updateHeight=heightStream(bed)
  // The key light's small shadow camera travels with the athlete.
  // Its cropped shadow would double this one and cut off mid-flight.
  bed.receiveShadow=false
  const {hip,chest,neck,head}=rig.joints
  const links=[[hip,chest,.155,.164],[chest,neck,.164,.092],[neck,head,.09,.10]]
  for(const {knee,ankle,toe,shoulder,elbow,wrist,hand} of rig.sides){
    links.push([hip,knee,.121,.079],[knee,ankle,.079,.055],[ankle,toe,.056,.038],
      [shoulder,elbow,.085,.059],[elbow,wrist,.059,.04],[wrist,hand,.041,.032])
  }
  const endpoints=links.flatMap(([a,b,r,t])=>[[a,r],[b,t]])
  const joints=endpoints.map(()=>new Vector4())
  const mat=bed.material,compile=mat.onBeforeCompile
  mat.customProgramCacheKey=()=> 'tramped-cloth-shadow-height'
  mat.onBeforeCompile=(shader,renderer)=>{
    compile.call(mat,shader,renderer)
    shader.uniforms.limbs={value:joints}
    shader.vertexShader=`
      uniform vec4 limbs[${joints.length}];
      varying float bodyLight;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float soft=0., nearContact=0.;
      for(int k=0;k<${joints.length};k+=2){
        vec4 a=limbs[k], b=limbs[k+1];
        vec2 line=b.xy-a.xy;
        float along=clamp(dot(position.xz-a.xy,line)/max(.00001,dot(line,line)),0.,1.);
        vec4 q=mix(a,b,along);
        vec2 delta=position.xz-q.xy;
        float radius=q.w*1.54+.034+.126*q.z;
        float distanceSq=dot(delta,delta);
        float spread=distanceSq/(radius*radius);
        // A broad overhead strip gives a short, denser core on medium
        // jumps, fading back to diffuse skylight at full height.
        float overhead=smoothstep(.25,.97,q.z)*(1.-smoothstep(1.72,3.84,q.z));
        float falloff=mix(spread,spread*spread,overhead*.76);
        soft=max(soft,(.51+.95*q.w+.142*overhead)*exp(-falloff-.32*q.z));
        float pad=q.w+.014+.13*q.z;
        nearContact=max(nearContact,.57*exp(-.92*distanceSq/(pad*pad)-10.*q.z));
      }
      bodyLight=(1.-soft)*(1.-nearContact);
    `)
    lift(shader)
    shader.fragmentShader='varying float bodyLight;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        // Light transmitted between the open tapes loses contrast at
        // grazing angles. Keep the actual openings visible from above.
        float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
        diffuseColor.a+=diffuseColor.a*(1.-diffuseColor.a)*.64*grazing;
        outgoingLight*=vec3(1.165,1.215,1.284);
        outgoingLight*=mix(vec3(.76,.84,.99),vec3(1.),bodyLight)*bodyLight;
        #include <opaque_fragment>
      `)
  }
  return ()=>{
    updateHeight()
    for(let i=0;i<joints.length;i++){
      const [node,r]=endpoints[i],m=node.matrixWorld.elements
      const x=m[12],z=m[14],gap=Math.max(0,m[13]-heightAt(x,z)-r)
      joints[i].set(x,z,gap,r)
    }
  }
}

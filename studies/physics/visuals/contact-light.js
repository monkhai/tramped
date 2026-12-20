import {Vector4} from 'three'

// Soft shadow of the athlete on moving webbing. Each endpoint stores its
// bed-space position, gap to the local grid and approximate body radius.
// Evaluate at bed vertices, so a full-screen close-up costs the same as a
// small landing. Only the existing bed mesh receives the extra shading.
export function contactLight({bed,heightAt},rig){
  const {hip,chest,neck,head}=rig.joints
  const links=[[hip,chest,.155,.164],[chest,neck,.164,.092],[neck,head,.09,.10]]
  for(const {knee,ankle,toe,shoulder,elbow,wrist,hand} of rig.sides){
    links.push([hip,knee,.121,.079],[knee,ankle,.079,.055],[ankle,toe,.056,.038],
      [shoulder,elbow,.085,.059],[elbow,wrist,.059,.04],[wrist,hand,.041,.032])
  }
  const endpoints=links.flatMap(([a,b,r,t])=>[[a,r],[b,t]])
  const joints=endpoints.map(()=>new Vector4())
  const mat=bed.material,compile=mat.onBeforeCompile
  mat.customProgramCacheKey=()=> 'tramped-cloth-shadow'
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
        float radius=q.w*1.62+.035+.105*q.z;
        float distanceSq=dot(delta,delta);
        float spread=distanceSq/(radius*radius);
        soft=max(soft,(.448+.74*q.w)*exp(-spread-.51*q.z));
        float pad=q.w+.014+.13*q.z;
        nearContact=max(nearContact,.52*exp(-.92*distanceSq/(pad*pad)-10.*q.z));
      }
      bodyLight=(1.-soft)*(1.-nearContact);
    `)
    shader.fragmentShader='varying float bodyLight;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        outgoingLight*=mix(vec3(.85,.90,1.),vec3(1.),bodyLight)*bodyLight;
        #include <opaque_fragment>
      `)
  }
  return ()=>{
    for(let i=0;i<joints.length;i++){
      const [node,r]=endpoints[i],m=node.matrixWorld.elements
      const x=m[12],z=m[14],gap=Math.max(0,m[13]-heightAt(x,z)-r)
      joints[i].set(x,z,gap,r)
    }
  }
}

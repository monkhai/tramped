import {Vector3,Vector4} from 'three'
import {eventLights,gymLights} from './banks.js'
import {near,far} from '../visuals/window-shadow.js'
import {training,championship} from './format.js'

// World metres. The first six points are heel, ball and toe on each foot.
// The others are pairs of endpoints of tapered capsules. The caller writes
// the posed joints in onBeforeRender. Refit at uniform upload so each draw
// sees that exact pose, including fractional replays and context restores.
function silhouette(joints,refresh){
  const points=Array.from({length:6},()=>new Vector4())
  const along=new Vector3(),up=new Vector3(),across=new Vector3(),p=new Vector3()
  const updates=[]
  function joint(i,r,j=i,t=0){
    const point=new Vector4()
    updates.push(()=>{
      p.lerpVectors(joints[i],joints[j],t)
      point.set(p.x,p.y,p.z,r)
    })
    return point
  }
  function section(index,ankle,x,y,z,r){
    p.copy(ankle).addScaledVector(along,x).addScaledVector(up,y).addScaledVector(across,z)
    points[index].set(p.x,p.y,p.z,r)
  }
  function sock(i){
    const ankle=joints[2*i],toe=joints[2*i+1],knee=joints[4+i]
    along.subVectors(toe,ankle).normalize()
    up.subVectors(knee,ankle)
    up.addScaledVector(along,-along.dot(up))
    // The knee, ankle and toe almost line up at full extension. Collapse
    // the small off-axis offsets smoothly there instead of flipping a
    // normalized cross product as the toe passes through the shin axis.
    up.multiplyScalar(1/Math.sqrt(up.lengthSq()+.0016))
    across.crossVectors(along,up)
    // The toe pivot is at (.180,-.055), not on the sole. Express the
    // three sections in that tilted basis. The knit reaches 72 mm below
    // the ankle at heel and ball and curves in towards the big toe.
    section(3*i,ankle,-.008,-.039,0,.037)
    section(3*i+1,ankle,.144,.0095,0,.039)
    section(3*i+2,ankle,.196,.005,i?.011:-.011,.020)
  }

  const hip=joint(6,.127),chest=joint(7,.143)
  // The head pivot is the crown. End the volume one skull radius short.
  points.push(hip,chest,chest,joint(7,.1,8,.80))
  for(let i=0;i<2;i++){
    const knee=joint(4+i,.067)
    points.push(joint(6,.112),knee,knee,joint(2*i,.043))
  }
  // Optional side pairs follow the original nine joints, elbow then
  // wrist. Carry the forearm a palm length past the wrist in free flight.
  if(joints.length>=13){
    const collar=joint(7,.084,8,.31)
    for(let i=9;i<13;i+=2){
      const elbow=joint(i,.048)
      points.push(collar,elbow,elbow,joint(i,.033,i+1,1.33))
    }
  }
  return {
    count:points.length,
    get value(){
      refresh?.()
      sock(0);sock(1)
      for(let i=0;i<updates.length;i++)updates[i]()
      return points
    }
  }
}

// The baked deck fixtures are 8 × 1.3 m, the gym strips 5 × 1.25 m.
// Each bank represents several fixtures. Keep the full spread along
// the row and a cross-row spread wider than a single narrow lamp.
const acrossBank=spread=>(.54*spread).toFixed(5)

const volumes=/* glsl */`
  uniform vec4 runner[RUNNER_POINTS];
  uniform float runnerCompetition;

  struct RunnerBanks {
    mat3 key;
    mat3 rim;
    vec2 keySize;
    vec2 rimSize;
  };

  mat3 runnerFrame(vec3 z){
    vec3 x=normalize(vec3(z.y,-z.x,0.));
    return mat3(x,cross(z,x),z);
  }
  RunnerBanks runnerSources(vec3 key,vec3 rim){
    return RunnerBanks(runnerFrame(key),runnerFrame(rim),
      mix(vec2(.252,${acrossBank(.202)}),vec2(.216,${acrossBank(.151)}),runnerCompetition),
      mix(vec2(.288,${acrossBank(.195)}),vec2(.275,${acrossBank(.194)}),runnerCompetition));
  }

  // Project onto a plane normal to the beam. A small depth term keeps
  // the near end of a foreshortened limb stable as its projection turns.
  float runnerCast(vec4 a,vec4 b,mat3 frame,vec2 aperture,float filter2){
    vec3 p=a.xyz*frame,v=(b.xyz-a.xyz)*frame;
    float span=dot(v.xy,v.xy);
    float t=clamp(-(dot(p.xy,v.xy)+.012*p.z*v.z)/max(.000001,span+.012*v.z*v.z),0.,1.);
    vec3 q=p+t*v;
    float r=mix(a.w,b.w,t);
    vec2 blur=aperture*max(0.,q.z-r);
    vec2 width2=r*r+filter2+blur*blur;
    float area=min(1.,r*r*inversesqrt(width2.x*width2.y));
    // A long link covers more of a broad source than an end-on disc.
    float extent=span/(span+filter2+dot(blur,blur));
    float density=sqrt(area*mix(area,1.,extent));
    float edge=min(1.,.06+1.5*sqrt(1.-area));
    float d=dot(q.xy,q.xy/width2);
    return smoothstep(-r,.2*r,q.z)*density*(1.-smoothstep(1.-edge,1.+edge,d));
  }

  // Cosine-weighted solid angle lost from the receiving hemisphere.
  // Include the visible length of the link as well as its end cap.
  float runnerRoom(vec4 a,vec4 b,vec3 n,float filter2){
    vec3 v=b.xyz-a.xyz;
    float t=clamp(-dot(a.xyz,v)/max(.000001,dot(v,v)),0.,1.);
    vec4 q=mix(a,b,t);
    float h=dot(q.xyz,n);
    float inv=inversesqrt(max(q.w*q.w,dot(q.xyz,q.xyz)+filter2));
    float radius=q.w*inv,cap=radius*radius;
    float side=.6*radius*min(1.4,length(cross(v,q.xyz))*inv*inv);
    float facing=mix(max(0.,h*inv),1.,cap);
    return smoothstep(-q.w,0.,h)*facing*(cap+(1.-cap)*side);
  }

  vec3 runnerBlock(vec4 a,vec4 b,RunnerBanks banks,vec3 n,float filter2){
    return vec3(runnerCast(a,b,banks.key,banks.keySize,filter2),
                runnerCast(a,b,banks.rim,banks.rimSize,filter2),
                runnerRoom(a,b,n,filter2));
  }
  vec3 runnerSoles(vec3 p,RunnerBanks banks,vec3 n,float filter2){
    vec3 feet=vec3(0.);
    for(int i=0;i<6;i+=3){
      vec4 heel=runner[i],ball=runner[i+1],toe=runner[i+2];
      heel.xyz-=p;ball.xyz-=p;toe.xyz-=p;
      feet=max(feet,runnerBlock(heel,ball,banks,n,filter2));
      feet=max(feet,runnerBlock(ball,toe,banks,n,filter2));
    }
    return feet;
  }

  vec3 runnerUnion(vec3 body,vec3 feet){
    vec3 peak=max(body,feet);
    return peak+.44*(1.-peak)*min(body,feet);
  }
`

const shared=volumes+/* glsl */`
  varying vec4 runnerSurface;
  varying vec3 runnerBody,runnerFeet;
  // Use the live light directions in both stages. Three puts the
  // shadow-casting key first, then the rim. Their coordinates are in
  // view space. Keep the two axes of each bank fixed in world space.
  RunnerBanks runnerBanks(){
    vec3 key=vec3(0.,1.,0.),rim=key;
    #if NUM_DIR_LIGHTS > 0
      key=directionalLights[0].direction*mat3(viewMatrix);
    #endif
    #if NUM_DIR_LIGHTS > 1
      rim=directionalLights[1].direction*mat3(viewMatrix);
    #endif
    return runnerSources(key,rim);
  }
`

const field=/* glsl */`
  vec3 runnerLinks(vec3 p,RunnerBanks banks,vec3 n,float filter2){
    vec3 peak=vec3(0.),sum=vec3(0.);
    // Join adjacent links before attenuating each light bank.
    for(int i=6;i<RUNNER_POINTS;i+=2){
      vec4 a=runner[i],b=runner[i+1];
      a.xyz-=p;b.xyz-=p;
      vec3 blocked=runnerBlock(a,b,banks,n,filter2);
      peak=max(peak,blocked);
      sum+=blocked;
    }
    return (1.-(1.-peak)*exp(-vec3(.46,.46,.68)*(sum-peak)));
  }
`

const vertex=field+/* glsl */`
  void runnerShade(vec3 p,vec3 n){
    runnerSurface=vec4(p,0.);
    runnerBody=runnerFeet=vec3(0.);
    vec3 pelvis=runner[6].xyz-p;
    float distance2=dot(pelvis,pelvis);
    if(distance2>=25.)return;
    float fade=1.-smoothstep(12.,25.,distance2);
    RunnerBanks banks=runnerBanks();
    // The coarsest receiver is the 83 mm approach grid.
    runnerBody=fade*runnerLinks(p,banks,n,.0036);
    runnerFeet=fade*runnerSoles(p,banks,n,.0036);
    vec3 left=runner[1].xyz-p,right=runner[4].xyz-p;
    runnerSurface.w=1.-smoothstep(.09,.25,min(dot(left,left),dot(right,right)));
  }
`

const fragment=/* glsl */`
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    // Four comparisons against the actual underside of the sock or a
    // close piece of hardware. Fade each tap by its own separation before
    // filtering. A distant body in the map must not leave a second,
    // hard-edged silhouette inside the analytical penumbra.
    float runnerGap(vec2 uv,float depth){
      float z=unpackRGBAToDepth(texture2D(directionalShadowMap[0],uv));
      return (depth-z)*${(far-near).toFixed(5)};
    }
    float runnerContact(){
      vec4 coord=vDirectionalShadowCoord[0];
      vec3 q=coord.xyz/coord.w;
      q.z+=directionalLightShadows[0].shadowBias;
      if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 0.;
      vec2 size=directionalLightShadows[0].shadowMapSize;
      vec2 texel=q.xy*size-.5,f=fract(texel);
      vec2 uv=(floor(texel)+.5)/size,pixel=1./size;
      vec4 gap=vec4(runnerGap(uv,q.z),runnerGap(uv+vec2(pixel.x,0.),q.z),
                    runnerGap(uv+vec2(0.,pixel.y),q.z),runnerGap(uv+pixel,q.z));
      vec4 hits=smoothstep(.0,.004,gap)*(1.-smoothstep(.014,.092,gap));
      vec2 rows=mix(hits.xz,hits.yw,f.x);
      // The small tracking camera can cross a stationary seam or rail.
      // Feather just the measured correction at the crop, never the cast.
      vec2 edge=min(q.xy,1.-q.xy);
      return mix(rows.x,rows.y,f.y)*smoothstep(.0,.035,min(edge.x,edge.y));
    }
  #endif

  vec3 runnerOcclusion(vec3 n){
    vec3 feet=runnerFeet;
    vec3 dx=dFdx(runnerSurface.xyz),dy=dFdy(runnerSurface.xyz);
    if(runnerSurface.w>0.){
      float filter2=.000025+min(.000625,(dot(dx,dx)+dot(dy,dy))*.08333);
      vec3 detail=runnerSoles(runnerSurface.xyz,runnerBanks(),n,filter2);
      feet=mix(feet,detail,runnerSurface.w);
    }
    vec3 loss=runnerUnion(runnerBody,feet);
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      if(receiveShadow)loss.x=max(loss.x,runnerContact());
    #endif
    return min(loss,vec3(.96,.96,.93));
  }

  #if NUM_DIR_LIGHTS > 0
    void runnerLight(DirectionalLight source,out IncidentLight light,vec2 loss){
      getDirectionalLightInfo(source,light);
      float key=step(0.,dot(source.direction,viewMatrix[2].xyz));
      light.color*=1.-mix(loss.y,loss.x,key);
    }
  #endif
`

// Mask each light before Three evaluates the material BRDF. The web's
// actual openings, cover normals, hall coating and response curve remain
// under the original material hooks. No additional receiver or pass.
export function footContact(shader,joints,competition){
  const runner=silhouette(joints)
  shader.uniforms.runner=runner
  shader.uniforms.runnerCompetition=competition
  const code='#define RUNNER_POINTS '+runner.count+'\n'+shared
  shader.vertexShader=`
    #if NUM_DIR_LIGHTS > 0
      struct DirectionalLight { vec3 direction; vec3 color; };
      uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
    #endif
  `+code+vertex+shader.vertexShader.replace('#include <project_vertex>',`
    runnerShade((modelMatrix*vec4(transformed,1.)).xyz,normalize(transformedNormal*mat3(viewMatrix)));
    #include <project_vertex>
  `)
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>','#include <shadowmap_pars_fragment>\n'+code+fragment)
    .replace('#include <lights_fragment_begin>',`
      vec3 runnerLoss=runnerOcclusion(nonPerturbedNormal*mat3(viewMatrix));
      #define getDirectionalLightInfo(L,I) runnerLight(L,I,runnerLoss.xy)
      #define getShadow(T,S,I,B,R,P) 1.
      #include <lights_fragment_begin>
      #undef getShadow
      #undef getDirectionalLightInfo
    `)
    .replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse*=1.-runnerLoss.z;
      reflectedLight.indirectSpecular*=1.-runnerLoss.z;
    `)
}

// The court is one unlit draw. Use its existing 88 × 88 inner grid
// (transmission.receiver) for both throws, then leave the four outside
// edges pinned to the room. Expand with height to retain the wide, faint
// shadows at the apex. The patch follows the midpoint of the two throws.
function floorWindow(hip,key,rim,room,out){
  const h=Math.max(0,hip.y)
  const ax=-key.x/key.y,az=-key.z/key.y,bx=-rim.x/rim.y,bz=-rim.z/rim.y
  const width=Math.min(room.half-.1,2.55+(.48+.5*Math.abs(ax-bx))*h)
  const depth=Math.min((room.rear+room.near)*.5-.1,2.75+(.57+.5*Math.abs(az-bz))*h)
  const x=hip.x+.5*(ax+bx)*h,z=hip.z+.5*(az+bz)*h
  return out.set(
    Math.min(room.half-width-.01,Math.max(-room.half+width+.01,x)),
    Math.min(room.near-depth-.01,Math.max(-room.rear+depth+.01,z)),width,depth)
}

const floorMetric=({half,near,rear})=>`vec2(${1/(2*half)},${-1/(near+rear)})`
const floorCast=/* glsl */`
  uniform vec4 runnerWindow;
  uniform vec3 runnerKey,runnerRim;
  varying vec3 runnerFloorLight;

  vec3 runnerFloor(vec3 p,vec2 grid){
    float edge=max(abs(grid.x),abs(grid.y));
    if(edge>=1.)return vec3(1.);
    RunnerBanks banks=runnerSources(normalize(runnerKey),normalize(runnerRim));
    vec3 n=vec3(0.,1.,0.);
    float width=max(.060,.015*max(runnerWindow.z,runnerWindow.w));
    vec3 body=runnerLinks(p,banks,n,width*width);
    vec3 feet=runnerSoles(p,banks,n,width*width);
    vec3 loss=runnerUnion(body,feet);

    // Linear RGB fractions on an upward-facing surface. Weight each
    // lamp by intensity and cosine, leaving the rest to the hemisphere.
    vec3 key=mix(vec3(${gymLights.key.fraction}),vec3(${eventLights.key.fraction}),runnerCompetition);
    vec3 rim=mix(vec3(${gymLights.rim.fraction}),vec3(${eventLights.rim.fraction}),runnerCompetition);
    vec3 blocked=key*loss.x+rim*loss.y+(1.-key-rim)*loss.z;
    return 1.-min(vec3(.93),blocked)*(1.-smoothstep(.81,1.,edge));
  }
`

const floorVertex=/* glsl */`
  {
    vec2 grid=courtWorld.xz*.2;
    // The outside ring spans the full room. Its X and Z coordinates
    // must be pinned independently along the four long return strips.
    vec2 freeAxis=1.-step(vec2(1.01),abs(grid));
    vec2 shift=freeAxis*(runnerWindow.xy+grid*runnerWindow.zw-courtWorld.xz);
    transformed.xz+=shift;
    courtWorld.xz+=shift;
    #ifdef USE_MAP
      vec2 metric=mix(${floorMetric(training)},${floorMetric(championship)},runnerCompetition);
      vMapUv=(mapTransform*vec3(uv+shift*metric,1.)).xy;
    #endif
    runnerFloorLight=runnerFloor(courtWorld,grid);
  }
  #include <project_vertex>
`

// Supply this as the DMT floor's transmission in venue(). The room can
// precede the rig. Resolve the nodes only when its material compiles and
// read their matrices at upload, even if the floor draws before the strip.
export function castOnLane(readJoints,competition,key,rim){
  function install(shader){
    const joints=readJoints().map(()=>new Vector3())
    const runner=silhouette(joints,()=>{
      const nodes=readJoints()
      for(let i=0;i<joints.length;i++)joints[i].setFromMatrixPosition(nodes[i].matrixWorld)
    })
    const hip=new Vector3(),bounds=new Vector4()
    Object.assign(shader.uniforms,{
      runner,runnerCompetition:competition,runnerKey:{value:key},runnerRim:{value:rim},
      runnerWindow:{get value(){
        hip.setFromMatrixPosition(readJoints()[6].matrixWorld)
        return floorWindow(hip,key,rim,competition.value?championship:training,bounds)
      }}
    })
    shader.vertexShader='#define RUNNER_POINTS '+runner.count+'\n'+volumes+field+floorCast+
      shader.vertexShader.replace('#include <project_vertex>',floorVertex)
    // Attenuate light on the maple below the varnish. The hall reflected
    // in the finish is still there when the gymnast screens the lamps.
    let f=shader.fragmentShader
    if(f.includes('// REFLECT_HARDWARE'))
      f=f.replace('// REFLECT_HARDWARE','colour*=runnerFloorLight;\n    // REFLECT_HARDWARE')
    else f=f.replace('#include <color_fragment>','diffuseColor.rgb*=runnerFloorLight;\n#include <color_fragment>')
    shader.fragmentShader='varying vec3 runnerFloorLight;\n'+f
  }
  return {install}
}

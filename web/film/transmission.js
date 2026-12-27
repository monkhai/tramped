import {PlaneGeometry,Vector3,Vector4} from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {penumbra} from './bed-shadow.js'

// Fold the two broad light banks through the *moving* bed. The static
// occlusion atlas deliberately only contains the rigid frame. Each patch
// of webbing has a projected area, a fraction occupied by nylon, and a
// penumbra that shrinks as the fabric approaches the floor. Projecting
// patches forward also works when several folds overlap in light space.
const nx=10,nz=6,count=nx*nz
const {bedLength,height}=TRAMPOLINE
const dx=bedLength/nx

function bank(source,spread){
  const patches=Array.from({length:count},()=>new Vector4())
  const previous=new Vector3()
  let sx,sz
  function changed(){
    if(previous.equals(source))return false
    previous.copy(source)
    sx=source.x/source.y
    sz=source.z/source.y
    return true
  }
  function place(i,x,z,h,a,b,dz){
    // One 4 mm tape in each 19.7 mm interval. The visible narrow side
    // of the tape also screens part of the light at oblique incidence.
    const projected=Math.abs(1.+a*sx+b*sz)
    const area=dx*dz*(.365*projected+.048*(Math.abs(sx-a)+Math.abs(sz-b)))
    // Integrate a normalized Gaussian footprint. A minimum of half a
    // patch keeps the individual quadrature points invisible at contact.
    const variance=.044+(spread*h)**2
    const intensity=area/(2*Math.PI*variance)
    patches[i].set(x-h*sx,z-h*sz,-.5/variance,intensity)
  }
  return {changed,place,patches}
}

// Keep the floor in the same depth pass as the athlete, webbing and
// surrounding foam. Only the central 10 × 10 metres need subdivision.
export function receiver({half,near,rear}){
  const cuts=88,size=cuts+2,depth=near+rear
  const geometry=new PlaneGeometry(2*half,depth,size,size).rotateX(-Math.PI/2)
  const {position,uv}=geometry.attributes
  const at=(i,lo,hi)=>i===0?lo:i===size?hi:10*((i-1)/cuts-.5)
  for(let j=0,k=0;j<=size;j++)for(let i=0;i<=size;i++,k++){
    const x=at(i,-half,half),z=at(j,-rear,near)
    position.setXYZ(k,x,0,z-(near-rear)*.5)
    uv.setXY(k,.5+x/(2*half),(near-z)/depth)
  }
  return geometry
}

const distribution=/* glsl */`
  uniform vec4 webKey[${count}],webRim[${count}];
  uniform vec4 bodyPoints[BODY_POINTS];
  varying float transmission;

  float webPatch(vec2 p,vec4 patchData){
    vec2 d=patchData.xy-p;
    return patchData.w*exp(dot(d,d)*patchData.z);
  }

  float lightOnFloor(vec3 point){
    float edge=max(abs(point.x),abs(point.z));
    if(edge>=5.)return 1.;
    vec2 cloth=vec2(0.);
    for(int i=0;i<${count};i++){
      cloth+=vec2(webPatch(point.xz,webKey[i]),webPatch(point.xz,webRim[i]));
    }
    mat3 key=bedLightFrame(bedKey),fill=bedLightFrame(bedFill);
    vec2 sum=vec2(0.),peak=vec2(0.);
    for(int i=0;i<BODY_POINTS;i+=2){
      vec4 a=bodyPoints[i],b=bodyPoints[i+1];
      a.xyz-=point;
      b.xyz-=point;
      vec2 blocked=vec2(bedPenumbra(a,b,key,vec2(.33,.25)),
                        bedPenumbra(a,b,fill,vec2(.37,.28)));
      sum+=blocked;
      peak=max(peak,blocked);
    }
    vec2 open=(1.-min(cloth,vec2(.78)))*(1.-peak)*exp(-.48*(sum-peak));
    return mix(.29+dot(open,vec2(.41,.30)),1.,smoothstep(4.,5.,edge));
  }
`

export function castOnCourt(bed,key,rim){
  const front=bank(key,.36),back=bank(rim,.43)
  const {widthSegments:w,heightSegments:h}=bed.geometry.parameters
  const lights={bedKey:{value:key},bedFill:{value:rim}}
  // Tension pulls the outer rows inward while the soles and rail seats
  // stay put. Integrate the distance between displaced row edges. A fixed
  // area over-darkens the court when the centre strips are steepest.
  const row=3*(w+1)
  function sample(data,u,v,axis){
    const i=Math.floor(u),j=Math.min(h-1,Math.floor(v)),p=u-i,q=v-j
    const k=j*row+3*i+axis,l=k+row
    return (1-q)*((1-p)*data[k]+p*data[k+3])+q*((1-p)*data[l]+p*data[l+3])
  }
  let previous,version=-1,points
  function update(){
    const {position,normal}=bed.geometry.attributes
    const moved=front.changed(),turned=back.changed()
    if(previous===position&&version===position.version&&!moved&&!turned)return
    previous=position
    version=position.version
    const p=position.array,n=normal.array
    for(let j=0,k=0;j<nz;j++)for(let i=0;i<nx;i++,k++){
      const u=(i+.5)*w/nx,v=(j+.5)*h/nz
      const x=sample(p,u,v,0),z=sample(p,u,v,2)
      const y=Math.max(0,height+sample(p,u,v,1))
      const inv=1/Math.max(.24,sample(n,u,v,1))
      const a=sample(n,u,v,0)*inv,b=sample(n,u,v,2)*inv
      const dz=sample(p,u,(j+1)*h/nz,2)-sample(p,u,j*h/nz,2)
      front.place(k,x,z,y,a,b,dz)
      back.place(k,x,z,y,a,b,dz)
    }
  }
  function install(shader){
    Object.assign(shader.uniforms,lights,{
      webKey:{value:front.patches},webRim:{value:back.patches},bodyPoints:{value:points}
    })
    shader.vertexShader='#define BODY_POINTS '+points.length+'\n'+penumbra+distribution+shader.vertexShader
      .replace('#include <project_vertex>','transmission=lightOnFloor(courtWorld);\n#include <project_vertex>')
    shader.fragmentShader='varying float transmission;\n'+shader.fragmentShader
      .replace('#include <color_fragment>','diffuseColor.rgb*=transmission;\n#include <color_fragment>')
  }
  return {lights,bind(body){points=body},install,update}
}

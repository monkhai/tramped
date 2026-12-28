import {BufferAttribute,DataTexture,MathUtils,RGBAIntegerFormat,ShortType} from 'three'
import {fitInstep} from './instep.js'

// Seven corrective shapes share the dressed topology. Each affected
// vertex occupies 16 adjacent texels — a position and normal per sample,
// with the last pair reserved for an independent instep sample.
const width=1024,samples=7,perRow=width/16
const shifts=12000,tilts=63
export function fitShoulders(g,stream,remaining){
  const n=g.attributes.position.count
  const rows=stream(Uint16Array,n)
  let total=0
  for(const id of rows)if(id&&id!==++total)throw Error('Invalid shoulder row')
  const size=3*total*samples
  // Signed indices reserve the negative range for the sock correction.
  if(!total||total>32767||remaining!==2*n+3*size)throw Error('Invalid shoulder samples')
  const move=stream(Int16Array,size),tilt=stream(Int8Array,size)
  const height=Math.ceil(total/perRow)
  const data=new Int16Array(4*width*height)
  for(let i=0;i<total;i++){
    for(let j=0;j<samples;j++){
      const dst=64*i+8*j
      for(let axis=0;axis<3;axis++){
        const src=(3*j+axis)*total+i
        data[dst+axis]=move[src]
        data[dst+axis+4]=tilt[src]
      }
    }
  }
  const indices=Int16Array.from(rows)
  fitInstep(g,indices,data,shifts,tilts)
  const map=new DataTexture(data,width,height,RGBAIntegerFormat,ShortType)
  map.needsUpdate=true
  g.addEventListener('dispose',()=>map.dispose())
  g.setAttribute('castRow',new BufferAttribute(indices,1))
  g.userData.shoulders=map
}

const {smoothstep,RAD2DEG}=MathUtils
const angles=[-48,0,56,112,148,180]
export function shoulderSample({s,shoulder},dest,i){
  const pitch=shoulder.rotation.z*RAD2DEG
  const spread=-s*shoulder.rotation.x*RAD2DEG
  const wide=smoothstep(spread,6,51)
  const low=1-smoothstep(spread,5,34)
  let k=0
  while(k<angles.length-2&&pitch>angles[k+1])k++
  const weight=smoothstep(pitch,angles[k],angles[k+1])
  // Adjacent sagittal samples and the lateral pose. The arms may use
  // different keys in a stride, and no previous frame is consulted.
  dest[i]=k
  dest[i+1]=(1-weight)*(k<2?low:1-wide)
  dest[i+2]=weight*(k<1?low:1-wide)
  dest[i+3]=wide*smoothstep(pitch,30,108)
}

export const shoulderShader=`
  attribute float castRow;
  uniform highp isampler2D castSculpt;
  uniform vec4 capWeights[2];
  uniform float toePoint;

  vec3 shoulderField(ivec2 uv,vec4 k){
    ivec2 sampleUV=uv+ivec2(2*int(k.x),0);
    vec3 d=k.y*vec3(texelFetch(castSculpt,sampleUV,0).xyz)
          +k.z*vec3(texelFetch(castSculpt,sampleUV+ivec2(2,0),0).xyz);
    if(k.w>0.)d+=k.w*vec3(texelFetch(castSculpt,uv+ivec2(12,0),0).xyz);
    return d;
  }
  void sculptFit(inout vec3 p,inout vec3 n){
    if(castRow==0.)return;
    int i=int(abs(castRow))-1;
    ivec2 uv=ivec2((i&63)*16,i>>6);
    if(castRow<0.){
      if(toePoint>0.){
        p+=vec3(texelFetch(castSculpt,uv+ivec2(14,0),0).xyz)*(toePoint/${shifts}.);
        n+=vec3(texelFetch(castSculpt,uv+ivec2(15,0),0).xyz)*(toePoint/${tilts}.);
      }
      return;
    }
    vec4 k=capWeights[p.z>0.?0:1];
    p+=shoulderField(uv,k)*(1./${shifts}.);
    n=normalize(n+shoulderField(uv+ivec2(1,0),k)*(1./${tilts}.));
  }
`

// Sparse position reads for bounds, contact and transmission. Keep them
// in the same bind frame and on the same sample weights as the vertex pass.
export function sculptPoint(g,i,weights,p,point){
  const row=g.attributes.castRow?.array[i]
  if(!row)return
  const at=p.z>0?0:4
  const data=g.userData.shoulders.image.data
  if(row<0){
    const k=64*(-row-1)+56
    p.x+=data[k]*point/shifts
    p.y+=data[k+1]*point/shifts
    p.z+=data[k+2]*point/shifts
    return
  }
  const base=64*(row-1)
  const a=base+8*weights[at]
  const u=weights[at+1]/shifts,v=weights[at+2]/shifts,w=weights[at+3]/shifts
  p.x+=u*data[a]+v*data[a+8]+w*data[base+48]
  p.y+=u*data[a+1]+v*data[a+9]+w*data[base+49]
  p.z+=u*data[a+2]+v*data[a+10]+w*data[base+50]
}

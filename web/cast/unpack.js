import {BufferAttribute,BufferGeometry,Sphere,Vector3} from 'three'
import {fitShoulders} from './shoulder.js'
import {gunzipSync} from 'three/examples/jsm/libs/fflate.module.js'

// The signed residuals wrap modulo their storage type. Restore them in
// place, then transpose into vertex order for one immutable GPU upload.
export function unpackAthlete(bytes,female){
  const raw=gunzipSync(bytes)
  const header=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
  const count=header.getUint32(4,true),faces=header.getUint32(8,true)
  if(header.getUint32(0)!==0x41544834||header.getUint32(12,true)!==Number(female)||
     !count||count>155000||!faces||raw.length<16+count*36+faces*12)throw Error('Invalid athlete mesh')
  let cursor=16
  function stream(Type,n,deltas=true){
    const v=new Type(raw.buffer,raw.byteOffset+cursor,n)
    if(deltas)for(let i=1;i<n;i++)v[i]+=v[i-1]
    cursor+=v.byteLength
    return v
  }
  const g=new BufferGeometry()
  function field(name,Type,size,source,stride=size,normalized=false,divisor=1){
    const data=new Type(count*size)
    for(let i=0,k=0;i<count;i++){
      let total=0
      for(let j=0;j<stride;j++){
        const value=source[j*count+i]
        data[k++]=value/divisor
        total+=value
      }
      if(stride<size)data[k++]=65535-total
    }
    g.setAttribute(name,new BufferAttribute(data,size,normalized))
  }
  const index=stream(Uint32Array,3*faces)
  field('position',Float32Array,3,stream(Int16Array,3*count),3,false,32767)
  if(index.some(i=>i>=count))throw Error('Invalid athlete surface index')
  g.setIndex(new BufferAttribute(index.slice(),1))
  const cut=stream(Int16Array,2*count),part=stream(Uint8Array,2*count,false)
  const values=new Float32Array(count*4)
  for(let i=0;i<count;i++){
    values[i*4]=cut[i]/250000
    values[i*4+1]=cut[i+count]/250000
    values[i*4+2]=part[i]/255
    values[i*4+3]=part[i+count]/255
  }
  g.setAttribute('cut',new BufferAttribute(values,4))
  field('castIndex',Uint8Array,4,stream(Uint8Array,4*count,false))
  field('castWeight',Uint16Array,4,stream(Uint16Array,3*count),3,true)
  const light=stream(Uint8Array,12*count)
  for(const [i,name] of ['shadeA','shadeB','shadeC'].entries()){
    field(name,Uint8Array,4,light.subarray(i*4*count),4,true)
  }
  g.computeVertexNormals()
  fitShoulders(g,stream,raw.length-cursor)
  // The whole fitted body, including overhead reach, lies in this
  // hip-centred sphere even at the extremes of a double-mini stride.
  g.boundingSphere=new Sphere(new Vector3(),1.45)
  return g
}

import {BufferAttribute,BufferGeometry,Mesh,MeshBasicMaterial} from 'three'

// The PNG transfer in props.py already applied the hall's AgX look. Three
// interpolates vertex colors in linear light and applies the display transfer.
const linear=Float32Array.from({length:256},(_,i)=>{
  const c=i/255
  return c<=.04045?c/12.92:((c+.055)/1.055)**2.4
})

export function storage(bytes){
  const header=36
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<header)throw new Error('Missing storage header')
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(data.getUint32(0)!==0x53545231)throw new Error('Unknown storage format') // STR1
  const count=data.getUint32(4,true),length=data.getUint32(8,true)
  if(!count||count>65535||!length||length%3||header+2*length+9*count!==bytes.byteLength){
    throw new Error('Invalid storage mesh size')
  }
  const lo=[],step=[]
  for(let i=0;i<3;i++){
    lo[i]=data.getFloat32(12+4*i,true)
    step[i]=data.getFloat32(24+4*i,true)/65535
    if(!Number.isFinite(lo[i]+step[i])||step[i]<0)throw new Error('Invalid storage bounds')
  }

  // DataView also handles packed assets arriving on an unaligned byte offset.
  const indices=new Uint16Array(length)
  for(let i=0;i<length;i++){
    const index=data.getUint16(header+2*i,true)
    if(index>=count)throw new Error('Storage index out of range')
    indices[i]=index
  }
  const xyz=header+2*length,rgb=xyz+6*count
  const position=new Float32Array(3*count),color=new Float32Array(3*count)
  for(let i=0;i<position.length;i++){
    position[i]=lo[i%3]+step[i%3]*data.getUint16(xyz+2*i,true)
    color[i]=linear[bytes[rgb+i]]
  }
  const geometry=new BufferGeometry()
  geometry.setIndex(new BufferAttribute(indices,1))
  geometry.setAttribute('position',new BufferAttribute(position,3))
  geometry.setAttribute('color',new BufferAttribute(color,3))
  const material=new MeshBasicMaterial({vertexColors:true,toneMapped:false,fog:false})
  const mesh=new Mesh(geometry,material)
  mesh.name='Training hall equipment'
  return mesh
}

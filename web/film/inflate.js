import {gunzipSync} from 'three/examples/jsm/libs/fflate.module.js'

// STR1 stores little-endian triangle indices followed by interleaved XYZ.
// Predict each index from the last and each coordinate from the same axis
// on the preceding vertex. The header, RGB and other formats pass through.
export function storageStreams(bytes,visit){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(bytes.length<4||view.getUint32(0)!==0x53545231)return
  const count=view.getUint32(4,true),xyz=36+2*view.getUint32(8,true)
  if(xyz+9*count!==bytes.length)throw Error('Invalid storage mesh size')
  visit(view,36,xyz,2)
  visit(view,xyz,xyz+6*count,6)
}

export function unpack(packed){
  const bytes=gunzipSync(packed)
  storageStreams(bytes,(view,start,end,stride)=>{
    for(let i=start+stride;i<end;i+=2)
      view.setUint16(i,view.getUint16(i,true)+view.getUint16(i-stride,true),true)
  })
  return bytes
}

export async function unpackRemote(url){
  const response=await fetch(url)
  if(!response.ok)throw Error('Could not load venue data')
  return unpack(new Uint8Array(await response.arrayBuffer()))
}

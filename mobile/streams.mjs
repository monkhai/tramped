import {brotliCompressSync,brotliDecompressSync,constants} from 'node:zlib'

// Small buffers stay verbatim. A compressed stream starts with its byte
// stride (zero for plain Brotli). Bit 7 selects first differences. Splitting
// like bytes of each vertex into planes exposes repeated indices and signs
// without rounding the original floats or changing the order in memory.
function compress(bytes,mode){
  const packed=brotliCompressSync(bytes,{params:{
    [constants.BROTLI_PARAM_QUALITY]:5,
    [constants.BROTLI_PARAM_SIZE_HINT]:bytes.length
  }})
  return Buffer.concat([Buffer.from([mode]),packed])
}

export function packStream(raw,stride=0){
  if(raw.length<=96)return raw
  let best=compress(raw,0)
  if(stride&&raw.length>=4096&&raw.length%stride===0){
    const width=Math.abs(stride),planes=Buffer.allocUnsafe(raw.length)
    if(width>32)throw Error('Unexpected vertex stride')
    for(let lane=0,j=0;lane<width;lane++){
      let last=0
      for(let i=lane;i<raw.length;i+=width){
        planes[j++]=raw[i]-last
        if(stride<0)last=raw[i]
      }
    }
    const compact=compress(planes,width|(stride<0?128:0))
    if(compact.length<best.length)best=compact
  }
  return best.length<raw.length*.95?best:raw
}

// Node reference for the Apple decoder in GameStreams.cpp.
export function unpackStream(bytes){
  const mode=bytes[0],stride=mode&127
  const planes=brotliDecompressSync(bytes.subarray(1))
  if(!mode)return planes
  if(!stride||stride>32||planes.length%stride)throw Error('Invalid mesh stride')
  const out=Buffer.allocUnsafe(planes.length)
  for(let i=0;i<out.length;i++){
    const at=(i%stride)*(planes.length/stride)+Math.floor(i/stride)
    out[i]=planes[at]+((mode&128)&&i>=stride?out[i-stride]:0)
  }
  return out
}

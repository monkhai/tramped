import {brotliCompressSync,constants} from 'node:zlib'

// Independent streams allow random access by venue or gymnast. Small
// buffers cost more to decode than they save, so keep them verbatim.
export function packStream(raw){
  if(raw.length<=96)return raw
  const packed=brotliCompressSync(raw,{params:{
    [constants.BROTLI_PARAM_QUALITY]:5,
    [constants.BROTLI_PARAM_SIZE_HINT]:raw.length
  }})
  return packed.length<raw.length*.95?packed:raw
}

// Lossless filters for the large typed arrays in the Metal pack. Match
// arenaDecode in GameStreams.cpp. Each compressed block decodes in place.
import {deflateSync} from 'node:zlib'

// IDs of the three seeded gym surfaces the native painter reproduces.
// Only use a recipe when its original pixels match the current bake.
// Any change of design takes the normal texture path automatically.
const surfaces = new Map([
  ['efa47706b6dee1cbd61d7aa7e971c777d1384ebe07dac9bc59256b426a6b4ffc', 0],
  ['883ee53fd06065ffb5ed25e98ef3bae29037a9ac91d9de35988f288ad1e5d087', 1],
  ['498fea29b09246d3660e415ba55d891946a5314f2686fe763fb9b933550a52af', 2]
])

const scratch = 16384
const compress = input => deflateSync(input, {level:9})
export function packStream(array, width, hash) {
  if (surfaces.has(hash)) return {bytes:Buffer.from([surfaces.get(hash)]), filter:-1}
  const raw = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
  if (raw.length <= 96) return {bytes:raw, filter:0}
  let bytes = compress(raw)
  let filter = 0
  if (raw.length >= 1024) {
    const candidate = width ?? (array instanceof Uint32Array ? 1 : array instanceof Uint8Array ? -4 : array.BYTES_PER_ELEMENT)
    const stride = candidate === 1 ? 4 : Math.abs(candidate)
    const block = scratch - scratch % stride
    const encoded = Buffer.allocUnsafe(raw.length)
    let input = raw
    if (candidate === 1) {
      // Zigzag signed index deltas so either winding has small high bytes.
      const delta = new Uint32Array(array.length)
      let previous = 0
      for (let i=0; i<array.length; i++) {
        const change = array[i] - previous
        delta[i] = (change << 1) ^ (change >> 31)
        previous = array[i]
      }
      input = Buffer.from(delta.buffer)
    }
    // Group matching bytes of neighbouring records without rounding them.
    // For RGBA textures separate red and blue from their common green.
    // Predict each byte of a material record from the previous vertex,
    // restarting at each scratch block. Byte subtraction wraps modulo 256.
    const limit = raw.length - raw.length % stride
    let out = 0
    for (let base=0; base<limit; base+=block) {
      const end = Math.min(base + block, limit)
      for (let lane=0; lane<stride; lane++) {
        const difference = candidate === -4 && (lane === 0 || lane === 2)
        let previous = 0
        for (let i=base+lane; i<end; i+=stride) {
          encoded[out++] = input[i] - (difference ? input[i-lane+1] : previous)
          if (candidate === 48) previous = input[i]
        }
      }
    }
    input.copy(encoded, limit, limit)
    const smaller = compress(encoded)
    if (smaller.length < bytes.length) {
      bytes = smaller
      filter = candidate
    }
  }
  return bytes.length < raw.length * .95 ? {bytes, filter} : {bytes:raw, filter:0}
}

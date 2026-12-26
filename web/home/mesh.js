import {unzlibSync} from 'three/addons/libs/fflate.module.js'

// Reverse packRows at module load so the measuring and display rigs still
// receive the same arrays of JS numbers, including signed zero.
export function meshRows(base64, scales) {
  const binary = atob(base64)
  const packed = new Uint8Array(binary.length)
  for (let i=0; i<binary.length; i++) packed[i] = binary.charCodeAt(i)
  const data = unzlibSync(packed)
  const plane = data.length / 4
  const rows = Array.from({length:plane / scales.length}, () => [])
  let i = 0, previous = 0
  for (const scale of scales) {
    for (const row of rows) {
      const delta = data[i] | data[i+plane]<<8 | data[i+2*plane]<<16 | data[i+3*plane]<<24
      previous = (previous + ((delta>>>1) ^ -(delta&1))) | 0
      row.push(previous === -2147483648 ? -0 : previous / scale)
      i++
    }
  }
  return rows
}

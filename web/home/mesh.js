import {unzlibSync, strFromU8} from 'three/addons/libs/fflate.module.js'

export function readMesh(base64) {
  const data = atob(base64)
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
  return JSON.parse(strFromU8(unzlibSync(bytes)))
}

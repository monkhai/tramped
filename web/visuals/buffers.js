import {BufferAttribute} from 'three'
import {math} from '../../engine/runtime.js'

// Bind before the first upload. Keep the existing attributes so deformers,
// contact tests and Three all see the same live data and update counters.
export function bindGeometry(geometry,input,extra,skin){
  const {position,normal}=geometry.attributes
  const job=math.bindMesh(input,extra,skin,position.array,geometry.index.array)
  const {p,n,index}=job.surface
  position.array=p
  geometry.index.array=index
  if(normal){
    n.set(normal.array)
    normal.array=n
  }else geometry.setAttribute('normal',new BufferAttribute(n,3))
  return job
}

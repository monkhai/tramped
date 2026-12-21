import {existsSync} from 'node:fs'
import {resolve} from 'node:path'

// Older comparison tags store the browser game under studies/physics.
export function gameRoot(root){
  const web=resolve(root,'web')
  return existsSync(resolve(web,'flight.js'))?web:resolve(root,'studies/physics')
}

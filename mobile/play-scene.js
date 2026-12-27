import {createAthlete} from 'arena-skeleton'
import {fitArms,fitMotion} from '../web/visuals/positions.js'
import {poseLight} from '../web/visuals/pose-light.js'
import {writeLight} from './surface.js'

export {createTrampoline,createArenaRoom} from './native-rig.js'

// Reuse the browser pose and lighting functions. Geometry and grip targets
// already came from the same rig during the bake.
export function performanceAthlete(athlete){
  const state={female:athlete==='female'}
  const rig=createAthlete({state,arms:fitArms})
  rig.female=state.female
  fitMotion(rig,state)
  poseLight(state.female).bind(rig,writeLight)
  return rig
}

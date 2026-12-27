// Only the packer imports the original artwork. The app gets a ready rig.
import {displayRig} from '../web/visuals/rig.js'
import {shadeAthlete} from '../web/visuals/shading.js'
import shading from '../web/visuals/shading.bin'
import femaleShading from '../web/visuals/female-shading.bin'
import weave from '../web/visuals/weave.png'
import fiber from '../web/visuals/fiber.png'
import femaleFiber from '../web/visuals/female-fiber.png'
import {writeLight} from './surface.js'

export {createTrampoline} from '../studies/trampoline/model.js'
// Competition rooms are baked separately, after the training gym.
export function createArenaRoom(){throw Error('Unexpected room during the gym bake')}

export function performanceAthlete(athlete){
  globalThis.artMaps=[weave,fiber,femaleFiber]
  const rig=displayRig(athlete,{capture:arenaBake})
  shadeAthlete(rig,rig.female?femaleShading:shading,null,null,writeLight)
  return rig
}

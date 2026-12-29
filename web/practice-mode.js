import {trampolineSettings} from './spring-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

export function createPracticeFlight(meter,clips){
  return new PlayableSpring(trampolineSettings,meter,clips)
}

import {springDefaults,maxStats} from './spring-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

export function createPracticeFlight(meter,clips){
  return new PlayableSpring({...springDefaults,...maxStats,unload:true,recover:true,progressive:true},meter,clips)
}

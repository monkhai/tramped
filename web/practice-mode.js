import {springDefaults,maxStats} from './spring-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

export function createPracticeFlight(meter,clips,Game=PlayableSpring,tune){
  return new Game({...springDefaults,...maxStats,unload:true,recover:true,progressive:true},meter,clips,tune)
}

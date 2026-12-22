import {releaseDefaults} from './release-flight.js'
import {springDefaults,maxStats} from './spring-flight.js'

// Free Play and the original High Bounce link use the same spring solver.
// Explicit comparison links still select their own bed and athlete settings.
export function practiceMode(params){
  const feel=params.get('feel')
  const trial=feel==='fast'
  const timed=feel==='timed'
  const spring=feel===null||feel==='spring'
  const bed=params.get('bed')??(feel===null?'return':null)
  const recover=spring&&bed==='return'
  const progressive=recover&&params.get('lift')!=='previous'
  const unload=recover||spring&&bed==='unload'
  const base=spring?springDefaults:releaseDefaults
  const defaults=progressive?{...base,...maxStats}:base
  const settings={...(feel===null?defaults:base)}
  if(spring&&params.get('stats')==='max')Object.assign(settings,maxStats)
  return {trial,timed,spring,recover,progressive,unload,defaults,settings}
}

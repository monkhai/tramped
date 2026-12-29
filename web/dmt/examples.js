import {stepFrame} from './replay.js'
import {routines} from './routines.js'

export function dipReading(s){
  if(s.leg!=='Dismount'||s.ended)return null
  const time=Math.round(s.t*1000)+' ms'
  if(s.phase==='bed')return {
    action:s.v<0?'Compression':'Rebound',time,
    motion:Math.round(s.depth*100)+' cm dip'
  }
  return {action:'In flight',time,motion:Math.round(s.roll)+'° turned'}
}

// Start slow motion just before the feet reach the flat bed.
export function stroke(frames){
  const start=frames.findIndex(s=>s.phase==='bed'&&s.leg==='Dismount')
  const lift=frames.findIndex((s,i)=>i>start&&s.phase==='air')
  const land=frames.findIndex(s=>s.ended)
  if(start<0||lift<0||land<0)throw Error('Missing dismount in the example pass')
  const bed=frames.slice(start,lift)
  // The first airborne frame already includes the first 5 ms of flight.
  // Count elapsed ticks from that frame, just as in the video observations.
  return {bed,depth:Math.max(...bed.map(s=>s.depth)),duration:bed.at(-1).t,
    flight:(land-lift)*stepFrame,peak:frames[land].steps.at(-1).peak,
    start:Math.max(0,start-Math.round(.18/stepFrame))}
}

// Changing the example never changes the physics of a live pass.
export function examplePicker(){
  const url=new URLSearchParams(location.search)
  const routine=document.createElement('select')
  routine.id='routine'
  routine.setAttribute('aria-label','Choose an example pass')
  const lesson=document.getElementById('lessonName')
  if(lesson){
    routine.add(new Option(lesson.textContent,'lesson'))
    lesson.remove()
  }
  const group=document.createElement('optgroup')
  group.label='After a triple pike ½ out'
  for(const [key,{title}] of Object.entries(routines))group.append(new Option(title,key))
  routine.append(group)
  routine.add(new Option('Rudy out · Quad tuck','rudy'))
  routine.add(new Option('Flat bed · ¼×','contact'))
  const requested=url.get('routine')
  if(url.get('contact')==='1')routine.value='contact'
  else if(Object.hasOwn(routines,requested)||requested==='rudy')routine.value=requested
  routine.onchange=()=>routine.blur()
  document.getElementById('watch').before(routine)
  return routine
}

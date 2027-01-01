import {MathUtils} from 'three'
import {recordings} from '../shapes/motion.js'
import {names,stillPose} from '../../web/visuals/stills.js'
import {fittedPose} from '../../web/visuals/positions.js'

export const tracks=['takeoff-tuck','tuck-straight','straight-tuck','tuck-pike','pike-tuck','takeoff-pike',
  'pike-straight','straight-pike','takeoff-straight']
export const title=id=>id.split('-').map(k=>names[k]).join(' → ')

// Use the same recording and clock as Shape Studio, including the controller's
// rate, shoulder sweep, and distinct grip release. Stabilise the camera against
// the somersault so pausing at a joint is useful, even on a fast take.
export function motions(saved){
  const get=recordings(saved)
  const cache=new Map()
  return id=>{
    if(!tracks.includes(id))throw RangeError(id)
    if(cache.has(id))return cache.get(id)
    const {frames,lift,step,speed}=get(id,'forward')
    const samples=frames.slice(lift??0).map(f=>f.displayPose??f.pose)
    const last=samples.length-1
    const [from,to]=id.split('-')
    // Real ticks are 5 ms apart. Retain each exactly, including the holds.
    function pose(at){
      const frame=MathUtils.clamp(at,0,last)
      const i=Math.floor(frame),a=samples[i],b=samples[i+1]
      if(i===frame)return {...a}
      const p={}
      for(const key of Object.keys(a))p[key]=MathUtils.lerp(a[key],b[key]??a[key],frame-i)
      return p
    }
    const clip={id,from,to,last,step,seconds:last*step/speed,pose}
    cache.set(id,clip)
    return clip
  }
}

export const sequences={
  'takeoff-tuck-straight':'Tuck sequence',
  'takeoff-pike-straight':'Pike sequence',
  'straight-tuck-straight':'Close and open',
  'tuck-pike-tuck':'Tuck and pike'
}

// Join real clips only where their recorded poses coincide. The centre
// tick belongs to both clips and occurs just once in the review timeline.
export function timeline(get,id){
  const keys=id.split('-')
  const stops=[{at:0,name:keys[0]}]
  const sections=[]
  let last=0,period
  for(let i=1;i<keys.length;i++){
    const clip=get(keys[i-1]+'-'+keys[i])
    sections.push({clip,start:last})
    last+=clip.last
    stops.push({at:last,name:keys[i]})
    period=clip.seconds/clip.last
  }
  const sample=at=>{
    const tick=MathUtils.clamp(at,0,last)
    const {clip,start}=sections.find(({clip,start})=>tick<=start+clip.last)
    const frame=tick-start,t=MathUtils.smoothstep(frame,0,clip.last)
    return {pose:clip.pose(frame),rotation:MathUtils.lerp(level(clip.from),level(clip.to),t)}
  }
  return {id,stops,last,period,sample}
}

// The painted drops and pike were drawn levelled to the bed. This rotation
// belongs to the turntable, never to the body or to the pose being measured.
export function level(name){
  if(name==='pike')return MathUtils.degToRad(90-fittedPose(stillPose('pike')).hip)
  if(name==='front')return -Math.PI/2
  if(name==='back')return Math.PI/2
  return 0
}

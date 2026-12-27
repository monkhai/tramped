import {acceleration,runSpeed,hurdlePose} from '../dmt/approach.js'
import {incline} from '../dmt/course.js'

const slope=Math.tan(incline)

// Pass.advance keeps the unspent fraction in simulation seconds. Use it
// only for the picture and its shutter timestamp. The original frame still
// drives controls, the timing stripe, sound and judging.
export function sampleApproach(s,game){
  if(s.phase!=='run'&&s.phase!=='hurdle')return s
  const h=game.stepSize,dt=Math.min(game.buffer,h)
  if(!(dt>0))return s
  const u=dt/h,t=s.t+dt,total=s.total+dt
  if(s.phase==='run'){
    // The next tick moves at its new speed. Sample the distance first
    // and let stride() solve the planted leg at that point on the track.
    const speed=Math.min(runSpeed,s.vx+acceleration*h)
    return {...s,t,total,x:s.x+speed*dt,vx:s.vx+(speed-s.vx)*u}
  }

  // Carry the same fractional clock through Jump. The hurdle integrates
  // gravity before height, and the knee drive needs both age and velocity.
  const x=s.x+s.vx*dt,v=s.v-game.gravity*dt
  let dy=(s.v-game.gravity*h)*h
  // A jump in the timing band meets the incline. In the final interval,
  // consume the measured gap as the webbing rises under the gathering feet.
  // Leave the actual plant, its timing and the whole bed stroke to Pass.
  const {window,releaseX}=s
  if(s.v<0&&game.clearance>0&&window&&releaseX>=window.early&&releaseX<=window.late){
    dy=Math.max(dy,s.vx*h*slope-game.clearance)
  }
  return {...s,t,total,x,v,airY:s.airY+dy*u,pose:hurdlePose(t)}
}

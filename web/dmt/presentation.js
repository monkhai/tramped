import {Pass,TrialPass,usesTrial} from './pass.js'
import {frame,stepFrame} from './replay.js'
import {blend,hurdleSpeed} from './approach.js'
import {smooth} from './course.js'

// Use the same adjacent 5 ms samples for live play and slow motion.
// Inputs, audio and scoring always read the current simulation tick.
const live=Base=>class extends Base{
  reset(){
    super.reset()
    this.previousFrame=null
  }
  step(dt){
    if(this.worlds&&!this.fall)this.previousFrame=frame(this)
    super.step(dt)
  }
}

export const LivePass=live(Pass)
const LiveTrialPass=live(TrialPass)
export function livePass(options,meter,clips){
  const Game=usesTrial(options)?LiveTrialPass:LivePass
  return new Game(options,meter,clips)
}

// The collision step stops at the sheet or mat. If touchdown happened
// just after the previous tick, share its short travel between the two
// final flight intervals. Both the point and time of contact stay fixed.
function height(s){
  if(!s.flight||s.v>=0||s.shape||s.turning||!(s.clearance>0))return s.airY
  return s.airY+.5*Math.max(0,-s.v*stepFrame-s.clearance)
}
function sample(s){
  const airY=height(s)
  return airY===s.airY?s:{...s,airY}
}

export function between(a,b,u){
  if(!a||a.ready)return b??a
  if(!b||u===0)return sample(a)
  if(!a.worlds||a.fall||b.fall)return a
  if(u===1)return sample(b)
  const mix=(x,y)=>x+(y-x)*u
  const pose=a.pose===b.pose?a.pose:blend(a.pose,b.pose,u)
  // The timed arm overlay only supplies this channel during a wrap.
  if(a.pose!==b.pose&&(a.pose.twistPull!==undefined||b.pose.twistPull!==undefined))
    pose.twistPull=mix(a.pose.twistPull??0,b.pose.twistPull??0)
  const s={...a,pose,t:a.t+u*stepFrame,airY:mix(height(a),height(b))}
  for(const key of ['x','v','vx','angle','depth','matDent','puckWeight','ring','total'])
    s[key]=mix(a[key],b[key])
  // Touchdown rebases yaw to the new facing, possibly a full turn away.
  const yaw=b.yaw-a.yaw
  s.yaw=a.yaw+u*Math.atan2(Math.sin(yaw),Math.cos(yaw))
  if(a.run&&b.phase==='hurdle'){
    // Jump is an input at the end of this interval. Its impulse belongs
    // entirely to the next interval, even when replay already knows it.
    s.v=a.v
    s.vx=a.vx
  }else if(a.phase==='hurdle'&&b.phase==='bed'){
    // The gather follows the incoming arc up to the redirected impulse.
    const v=a.v+(a.v-hurdleSpeed)*stepFrame/a.t
    s.airY=a.airY+v*stepFrame*u
    s.v=mix(a.v,v)
    s.vx=a.vx
  }
  if(a.phase==='bed'){
    // At the free edge, toe-off can precede the sheet's return to
    // rest. End support at the airborne sample even on those strokes.
    if(b.flight&&!a.flatStroke)s.supportWeight=1-smooth(u)
    s.hullY=mix(a.hullY,b.flight?a.hullY+b.v*stepFrame:b.hullY)
    s.extension=mix(a.extension,b.flight?1:b.extension)
    if(a.flatStroke)s.footLevel=mix(a.footLevel,b.flight?a.footLevel+b.v*stepFrame:b.footLevel)
  }
  if(a.surface&&b.surface){
    const heights=a.surface.heights.map((v,i)=>mix(v,b.surface.heights[i]))
    s.surface={...a.surface,heights}
  }
  if(a.stance&&b.stance){
    const p=a.stance,q=b.stance
    s.stance={weight:1,hipX:mix(p.hipX,q.hipX),hipY:mix(p.hipY,q.hipY),
      near:blend(p.near,q.near,u),far:blend(p.far,q.far,u)}
  }
  return s
}

export function picture(game,s,review){
  if(!s.worlds||s.fall)return s
  if(!review)return between(game.previousFrame,s,game.buffer/stepFrame)
  const i=Math.floor(review.i)
  return between(s,review.frames[i+1],review.i-i)
}

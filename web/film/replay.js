// DMT records a tick every 5 ms. A sample is for the renderer alone.
// Keep total time, inputs, impact report and contact locations on the left tick.
const rad=Math.PI/180
const mix=(a,b,u)=>a+(b-a)*u
function arc(a,b,u,turn){
  let d=b-a
  if(Math.abs(d)>turn/2)d-=turn*Math.round(d/turn)
  return a+d*u
}

// The rig takes joint angles in degrees and world rotations in radians.
// Reuse a held pose so the renderer can keep its cached mesh.
function joints(a,b,u){
  if(a===b||!a||!b)return a
  let pose=a
  for(const k in a){
    if(a[k]===b[k]||!Number.isFinite(a[k])||!Number.isFinite(b[k]))continue
    if(pose===a)pose={...a}
    pose[k]=arc(a[k],b[k],u,360)
  }
  return pose
}

const channels=['x','airY','vx','v','t','depth','hullY','footLevel','extension','ring','matDent']
const fallChannels=['x','y','depth']
const rotations=['angle','yaw']
function motion(a,b,u,fields){
  const frame={...a}
  for(const k of fields){
    if(Number.isFinite(a[k])&&Number.isFinite(b[k]))frame[k]=mix(a[k],b[k],u)
  }
  for(const k of rotations){
    if(Number.isFinite(a[k])&&Number.isFinite(b[k]))frame[k]=arc(a[k],b[k],u,2*Math.PI)
  }
  if(a.pose)frame.pose=joints(a.pose,b.pose,u)
  return frame
}

// Project the two links and lateral ankle offset from pose/athlete.js
// with the same ZYX root rotation as the renderer, including quarter turns.
function ankle(leg,{angle=0,yaw=0},side){
  const hip=leg.hip*rad,shin=hip-leg.knee*rad
  const reach=.445*Math.sin(hip)+.43*Math.sin(shin)
  const x=reach*Math.cos(yaw)+side*.041*Math.sin(yaw)
  const y=-.445*Math.cos(hip)-.43*Math.cos(shin)
  const c=Math.cos(angle),s=Math.sin(angle)
  return {x:x*c-y*s,y:x*s+y*c}
}
function landing(a,b,frame,u){
  const p=a.stance,q=b.stance
  const stance={...p,hipX:mix(p.hipX,q.hipX,u),hipY:mix(p.hipY,q.hipY,u),
    near:joints(p.near,q.near,u),far:joints(p.far,q.far,u)}
  if(p.weight!==1||q.weight!==1){
    if(Number.isFinite(p.weight)&&Number.isFinite(q.weight))stance.weight=mix(p.weight,q.weight,u)
    return stance
  }
  // The planted ankle rolls with the sole and follows the mat dent.
  // Interpolating hip position and knee angles separately would arc that
  // ankle through the mat. Keep it on the chord of its two world positions.
  const side=a.footfalls%2?1:-1,foot=side===1?'near':'far'
  const from=ankle(p[foot],a,side),to=ankle(q[foot],b,side)
  const at=ankle(stance[foot],frame,side)
  stance.hipX+=mix(from.x,to.x,u)-at.x
  stance.hipY+=mix(from.y,to.y,u)-at.y
  return stance
}

function compatible(a,b){
  // A strike changes the support point instantly. Never sweep a dent
  // between feet, or blend a mass-centred pose into a hip-centred one.
  if(a.phase!==b.phase||a.leg!==b.leg||a.t>b.t||a.releaseX!==b.releaseX||
     a.plant!==b.plant||a.matX!==b.matX||a.footfalls!==b.footfalls||
     a.landingX!==b.landingX||a.arrival?.time!==b.arrival?.time||!!a.stance!==!!b.stance||
     !!a.fall!==!!b.fall||a.fall?.terrain!==b.fall?.terrain)return false
  const p=a.surface,q=b.surface
  // The last airborne vibration fades via ring in apparatus.offsetAt.
  // The next tick drops the grid entirely when it reaches zero.
  if(!p)return !q
  if(!q)return a.phase==='air'&&a.ring>0&&b.ring===0
  return p.columns===q.columns&&p.rows===q.rows&&p.heights.length===q.heights.length
}

// Treat the result as read-only. Exact ticks, endpoints and incompatible
// pairs return the recorded object itself, even after an arbitrary seek.
export function sampleReplay(frames,i){
  if(!(i>0))return frames[0]
  const end=frames.length-1
  if(i>=end)return frames[end]
  const k=Math.floor(i),u=i-k,a=frames[k]
  if(!u)return a
  const b=frames[k+1]
  if(!a||!b||!compatible(a,b))return a

  // stride() solves the run from distance and the hurdle from local time
  // and velocity. Sample its inputs, never blend its alternating foot targets.
  const frame=motion(a,b,u,channels)
  if(a.fall)frame.fall=motion(a.fall,b.fall,u,fallChannels)
  if(a.stance&&a.stance!==b.stance)frame.stance=landing(a,b,frame,u)
  if(a.surface){
    const heights=a.surface.heights.slice(),next=b.surface?.heights
    if(next)for(let j=0;j<heights.length;j++)heights[j]=mix(heights[j],next[j],u)
    frame.surface={...a.surface,heights}
  }
  return frame
}

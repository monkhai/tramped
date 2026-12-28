// Display-only mount entry. All times come from the current tick. Running
// backwards in a replay or drawing the same tick twice needs no pose history.
import {standing,poses} from '../flight.js'
import {releaseTick} from '../release-flight.js'
import {clamp,smooth,trackHeight,incline,mountHeight,corner,floor,canPlantMount} from './course.js'
import {blend,hurdleSpeed,launchHeight,plantPose,hurdlePose} from './approach.js'
import {soleCenter} from './landing.js'

const rad=Math.PI/180,slope=Math.tan(incline),thigh=.445,shin=.430
const mix=(a,b,t)=>a+(b-a)*t
const gather={...standing,lean:-3,lumbar:3,middle:2,chest:2,neck:-4,
  hip:38,knee:17,ankle:21-incline/rad,hipSide:5.2,shoulder:99,elbow:43,
  shoulderTwist:-20,spread:8,wrist:-7}

// The player can jump at different places on the runway. Project the
// descending arc onto the incline to phase the swing. Only the actual
// collision can start the block, stop forward motion or change the score.
function entryTime(g,foot,atTime,heel){
  if(!g.t||g.v>=hurdleSpeed)return {u:0,correction:0}
  const gravity=(hurdleSpeed-g.v)/g.t
  if(!g.worlds){
    const start=launchHeight-mountHeight-foot.height-(g.releaseX+foot.dx)*slope
    const v=hurdleSpeed-.5*gravity*releaseTick-g.vx*slope
    const until=(v+Math.sqrt(Math.max(0,v*v+2*gravity*start)))/gravity
    return {u:clamp(g.t/Math.max(releaseTick,until)),correction:0}
  }
  // Find the first descending tick that reaches the surface. The feet
  // can still be gathering and the incline levels off at the hinge.
  function sample(i){
    const t=i*releaseTick,target=t<.59?atTime(t):foot
    const x=g.releaseX+g.vx*t+target.dx
    const y=launchHeight+t*(hurdleSpeed-.5*gravity*(t+releaseTick))
    return {t,x,target,gap:y-target.height-floor(x)}
  }
  const apex=Math.ceil(hurdleSpeed/(gravity*releaseTick))
  let low=apex,high=2*apex
  while(high-low>1){
    const mid=Math.floor((low+high)/2)
    if(sample(mid).gap>0)low=mid
    else high=mid
  }
  const {t,x,target,gap}=sample(high)
  const u=clamp(g.t/t)
  // The reach ends at the same hip height as a planted foot. Just
  // beyond the hinge, the rear of the sock is still on the incline.
  const rise=clamp((x-corner)*slope,0,heel)
  return {u,plant:canPlantMount(x,gap),dx:target.dx-foot.dx,
    correction:(foot.height-target.height-gap+rise)*smooth((u-.75)/.25)}
}

// Rows are phases of the hurdle. Angles run from the vertical downwards.
// The lead thigh rises first. The other heel is still behind the pelvis
// until the hips fold and the two shins drive towards the sheet together.
const kneeDrive=[
  [0,75,104,0],[.17,88,100,9],[.40,97,98,8],[.59,99,91,5],
  [.70,94,74,1],[.81,77,40,8],[.93,53,21,11],[1,38,17,gather.ankle]
]
const trail=[
  [0,-10,38,14],[.14,-12,63,30],[.27,9,96,23],[.42,40,117,11],
  [.56,74,110,5],[.68,93,83,1],[.79,81,44,9],[.93,53,21,11],[1,38,17,gather.ankle]
]
// One hand rises first. The wide part of the circle coincides with
// the trailing knee coming through. Then both hands turn up at the face.
const frontArm=[
  [0,96,41,-21],[.15,137,30,-34],[.28,149,20,-43],
  [.43,127,12,-48],[.60,91,8,-33],[.76,66,11,-20],
  [.87,70,16,-24],[1,gather.shoulder,gather.elbow,gather.shoulderTwist]
]
const otherArm=[
  [0,-17,28,10],[.14,33,37,15],[.32,97,30,36],
  [.48,90,15,60],[.66,69,10,44],[.77,66,11,22],
  [.88,71,17,13],[1,gather.shoulder,gather.elbow,gather.spread]
]
const spine=[
  [0,5,3,-7],[.28,-1,1,-1],[.56,3,6,-6],
  [.75,9,10,-11],[.88,4,7,-8],[1,-3,3,-4]
]
const hips=[
  [0,0,0,0],[.38,1.8,1,2],[.62,4.2,4,4],[.82,5.2,4,3],[1,5.2,2,2]
]

function reachX(p,angle=0){
  return thigh*Math.sin(p.hip*rad+angle)+shin*Math.sin((p.hip-p.knee)*rad+angle)
}
// Place the flat sole on the incline, then solve back to the hips.
function support(p,sole,tilt=incline){
  const a=p.hip*rad,b=a-p.knee*rad
  const foot=sole((b-tilt)/rad-p.ankle)
  const along=foot.dx-soleCenter
  return {
    ankle:along*Math.cos(tilt)-foot.h*Math.sin(tilt),
    y:along*Math.sin(tilt)+foot.h*Math.cos(tilt)+thigh*Math.cos(a)+shin*Math.cos(b)
  }
}
export function mountEntry(meter,sole,curve,run,ordinaryHurdle){
  const foot=meter.sole(plantPose,0,0),hit=support(gather,sole)
  // Only a few discrete hurdle poses can reach the incline before the
  // gather is complete. Measure each once, including during replay.
  const feet=new Map()
  function atTime(t){
    if(!feet.has(t))feet.set(t,meter.sole(hurdlePose(t),0,0))
    return feet.get(t)
  }
  const last=meter.sole(poses.takeoff,0,0,(rig,center,sole)=>
    rig.joints.ankle.matrixWorld.elements[12]-center.x-sole.dx)
  const travel=foot.dx+hit.ankle-reachX(gather)
  const heel=support(gather,sole,0).y-hit.y
  return function entry(g){
    const x=g.releaseX,w=g.window
    if(!w||x==null)return null
    // The bed accepts a wider range than the green timing guide. Use
    // the same full gather and support on both sides of a valid contact.
    const arc=g.phase==='hurdle'?entryTime(g,foot,atTime,heel):null
    const planted=g.worlds&&(g.phase==='bed'||arc.plant)
    const weight=planted?1:smooth((x-w.early+.24)/.24)*smooth((w.late+.22-x)/.22)
    const base=weight<1&&g.phase==='hurdle'&&g.t<.295?ordinaryHurdle(g):null
    if(!weight)return base
    if(g.phase==='bed'){
      const leg=g.nextLeg||g.leg
      if((leg!=='Mount'&&leg!=='Entry')||(!g.worlds&&g.t>=.18))return null
      const load=1-(1-clamp(g.t/.09))**1.45
      const a=weight*(1-smooth((g.hullY??0)/.06))*(g.supportWeight??1)
      if(!a)return null
      const flex=mix(38,22,load),knee=mix(17,29,load)
      // A heel that clears the hinge meets the level sheet first.
      // Let the sole settle flat under load before rolling onto the toes.
      const flat=g.worlds?smooth((g.plant-corner)*slope/heel)*smooth(g.t/.056):0
      const bent={...gather,hip:flex,knee,ankle:flex-knee-(1-flat)*incline/rad,
        lean:mix(-3,0,load),lumbar:3-2*load,neck:-4+3*load,
        elbow:mix(gather.elbow,4,load),spread:mix(gather.spread,-11,load),
        shoulderTwist:mix(gather.shoulderTwist,0,load),shoulder:mix(gather.shoulder,172,load)}
      // Start rolling over the ball of the foot as the knees finish
      // loading. Waiting for the whole bed to rise snaps the ankle on a
      // fast block. The hips and knees extend with the spring itself.
      const extend=g.extension??smooth((g.t-.069)/.081)
      const roll=g.worlds?mix(extend,1,.2*smooth((g.t-.056)/.05)):extend
      // A queued twist can already be entering the arms between the
      // last supported frame and lift-off. Preserve its extra channels.
      const p=g.worlds?{...g.pose,...blend(bent,g.pose,extend)}:
        blend(g.pose,blend(bent,poses.takeoff,extend),weight)
      if(g.worlds)p.ankle=mix(g.pose.ankle,mix(bent.ankle,poses.takeoff.ankle,roll),a)
      const ankle=mix(hit.ankle,last,roll)
      return {pose:p,near:p,far:p,weight:1,grip:0,placement:{
        x:g.plant+ankle-reachX(p,g.angle),a,contact:true}}
    }
    const {u,correction,dx=0}=arc
    const follow=Math.min(g.t,.063)
    const takeoff=run(x),step=run(x+g.vx*follow*(1-.5*follow/.063))
    const ease=smooth(u/.25)
    const [hipSide,middle,chest]=curve(hips,u)
    const [lean,lumbar,neck]=curve(spine,u)
    const [shoulder,elbow,shoulderTwist]=curve(frontArm,u)
    const [farShoulder,farElbow,spread]=curve(otherArm,u)
    const reach={...gather,hipSide,lean,lumbar,middle,chest,neck,spread,
      shoulderTwist,shoulder:(shoulder+farShoulder)/2,elbow:(elbow+farElbow)/2}
    const pose=blend(base?.pose??g.pose,blend(step.pose,reach,ease),weight)
    function side(key,joints,shoulder,elbow){
      const [hip,knee,ankle]=curve(joints,u)
      const goal=blend(step[key],{hip,knee,ankle,shoulder,elbow},ease)
      const actual=base?.[key]??g.pose
      const result={}
      for(const k in goal)result[k]=mix(mix(g.pose[k],actual[k],base?.weight??0),goal[k],weight)
      return result
    }
    const near=side('near',kneeDrive,shoulder,elbow),far=side('far',trail,farShoulder,farElbow)
    // Carry the hurdle arc through the gather. Flattening the centre of
    // the arc makes the gymnast hover just before the inclined bed.
    const a=mix(base?.weight??0,1,weight)
    const hipHeight=mix(takeoff.hipHeight+trackHeight-launchHeight,hit.y-foot.height,u)
    return {pose,near,far,weight:1,grip:mix(base?.grip??0,takeoff.grip*(1-smooth(g.t/.12)),weight),
      hipHeight:takeoff.hipHeight,placement:{
        x:g.x+weight*(travel+dx)*smooth(u),
        y:g.airY+mix((base?.hipHeight??takeoff.hipHeight)+trackHeight-launchHeight,
          g.worlds?hipHeight+correction:hipHeight-.92*u*(1-u),weight),a}}
  }
}

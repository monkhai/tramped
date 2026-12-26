import {MathUtils} from 'three'
import {poses,signed} from '../flight.js'
import {flatAngle} from '../drops.js'
import {SpringFlight} from '../spring-flight.js'
import {flatReach,seatReach} from '../spring-bed.js'
import {blendTime} from '../release-flight.js'
import {armReach,feetPose,flatApproach,flatPose} from './contact.js'
import {seatApproach,seatRecovery} from './seat.js'
import {advanceView} from './camera.js'

const {clamp,lerp,smoothstep}=MathUtils

// Draw the elbows back as the hands pass the waist. The final reach
// across the chest is fitted on the rig, separately from finger curl.
const lowArms={shoulder:-42,shoulderTwist:-25,elbow:130,elbowSide:0,
  wrist:60,wristSide:3,wristTwist:60}
function twistArms(game,pose){
  const turn=game.turns[0],pull=game.armFold
  const age=game.t-turn.start+turn.delay
  const overhead=turn.entry.shoulder>90&&age<.20
  const puck=turn.shape==='puck'||game.twistPoseChange?clamp(pose.hip/poses.puck.hip,0,1):0
  if(!overhead&&!pull&&!puck)return pose
  const p={...pose}
  const low=1-(1-pull)**2
  if(pull){
    for(const key in lowArms)p[key]=lerp(poses.straight[key],lowArms[key],low)
    p.spread=lerp(poses.puck.spread*puck,4,low)
  }
  if(overhead){
    // Lead with the elbows so the hands drop near the face instead of
    // sweeping a full arm's length forward. Yaw can start on schedule.
    const down=smoothstep(age,0,.13),follow=smoothstep(age,.07,.20)
    const lift=armReach(game)
    const lag=turn.entry.shoulder*lift*(down-follow)*(1-low)
    p.shoulder=lerp(turn.entry.shoulder*lift,pull?p.shoulder:turn.goal.shoulder,down)-.18*lag
    p.spread=lerp(turn.entry.spread*lift,pull?p.spread:poses.puck.spread*puck,down)
    p.elbow+=lag
    p.wrist+=.18*lag
  }
  p.twistPull=pull
  if(puck){
    // Follow the actual hip bend when the puck key changes mid-turn.
    // Sweep around the raised thighs before rotating the forearms in.
    const folded=puck*smoothstep(age,0,blendTime)*smoothstep(turn.end-game.t,0,blendTime)
    const clear=puck*smoothstep(pull,0,.3)*(1-smoothstep(pull,.3,.56))
    p.spread=lerp(p.spread,4,folded)+3*clear
    p.shoulderTwist+=19*clear
  }
  return p
}

// Only visual channels cross a display interval. Keyboard/touch state,
// landing verdicts, the session clock and energy all stay on the live tick.
function geometry(game){
  const {x,h,airY,hullY,angle,yaw,puckWeight=0,phase,support,surface}=game
  const approach=flatApproach(game)
  let pose=phase==='bed'&&support==='feet'?feetPose(game):seatRecovery(game)??flatPose(game,approach)
  if(phase==='air'&&game.action==='takeoff'&&game.liftoffSupport==='feet'){
    pose=blendPose(poses.straight,pose,armReach(game))
  }
  if(game.usesCadenceTwist&&game.turns.length)pose=twistArms(game,pose)
  // The final tick of a shape blend can be reassigned to a different
  // collision shape on impact. A shorter collision radius is not lift.
  const sin=Math.sin(angle)
  const flat=MathUtils.smoothstep(Math.abs(sin),.60,.88)
  const side=sin*Math.cos(yaw)<0?'front':'back'
  const seatWeight=seatApproach(game)
  let low=flat?lerp(hullY,airY-flatReach(side,angle),flat):hullY
  const folding=phase==='bed'?game.stroke?.foldStart!=null:game.activeShape!=='pike'
  if(seatWeight){
    const reach=seatReach(angle,game.formDirection)
    if(folding){
      // At the start of a last-moment fold the legs are still almost
      // vertical. The changing collision radius must not lift the toes.
      const age=phase==='bed'?game.total-game.stroke.foldStart:game.blendElapsed
      const u=MathUtils.smoothstep(age,0,blendTime)
      low=Math.min(low,airY-lerp(flatReach('open',angle),reach,u))
    }else low=lerp(low,airY-reach,seatWeight)
  }
  // The arms can prepare in flight, but wait for a confirmed front drop
  // to level the body. A near miss must still show the incoming tilt.
  const landing=phase==='bed'&&support==='front'
  const leaving=phase==='air'&&game.liftoffSupport==='front'&&game.t<blendTime
  const release=leaving?1-smoothstep(game.t,0,blendTime):0
  const frontWeight=landing?1:Math.max(-approach,release)
  // Fade out just the takeoff tilt, so a new rotation starts immediately.
  const settle=landing?smoothstep(game.t,0,.075):release
  const tilt=settle?signed(flatAngle('front',yaw)-(leaving?game.startAngle:angle)):0
  const visualAngle=angle+settle*tilt
  return {x,h,airY,hullY:low,angle,visualAngle,yaw,puckWeight,seatWeight,frontWeight,
    pose,surface,phase,t:game.t,v:game.v,spin:game.spin}
}

// Releasing a pike can produce either seat or feet contact during the
// 100 ms opening. Once, at release, check the remaining blend on a copy.
// This includes the four observations needed to confirm the landing and
// the actual moving bed. The result only guides the visible reach.
function opensOnSeat(state){
  if(state.v>=0||state.airY+state.v*blendTime>1.8||state.turns.length)return false
  const copy=Object.assign(Object.create(SpringFlight.prototype),state,{
    dynamics:state.dynamics.checkpoint()(),keys:new Set(state.keys),turns:[],
    curve:state.curve&&{...state.curve},spentArrows:state.spentArrows.slice()
  })
  for(let i=0;i<Math.ceil(blendTime/state.stepSize);i++){
    copy.step()
    if(copy.phase!=='air'||copy.activeShape!=='pike')break
  }
  return copy.phase==='bed'&&copy.support==='seat'
}

// A checkpoint can be retained for a late key release. Never recycle a
// mutable spring array under a replay. Pose objects are already immutable.
export class PlayableSpring extends SpringFlight {
  get fraction(){return clamp(this.buffer/this.stepSize,0,1)}
  get cameraDrop(){return lerp(this.lastDrop,this.dropView,this.fraction)}
  get displayHeight(){
    return this.previousFrame&&!this.fall?lerp(this.previousFrame.h,this.h,this.fraction):this.h
  }
  reset(){
    super.reset()
    this.previousFrame=null
    this.openingToSeat=false
    this.dropTarget=this.lastDrop=this.dropView=0
  }
  step(dt){
    if(this.phase!=='ready'&&!this.fall){
      const frame=geometry(this)
      frame.surface={...frame.surface,heights:frame.surface.heights.slice()}
      this.previousFrame=frame
    }
    const wasPike=this.nextShape==='pike'
    this.lastDrop=this.dropView
    super.step(dt)
    advanceView(this,dt??this.stepSize)
    const opening=this.nextShape==='open'||this.nextShape==='straight'
    if(this.phase!=='air'||this.activeShape!=='pike'||!opening)this.openingToSeat=false
    else if(wasPike)this.openingToSeat=opensOnSeat(this)
  }
}

function blendPose(a,b,u){
  if(a===b||u===1)return b
  if(u===0)return a
  const pose={}
  for(const key in b)pose[key]=lerp(a[key]??b[key],b[key],u)
  return pose
}

// The screen samples the two adjacent simulation ticks even if several
// ticks ran since the last draw. Never integrate a fractional physics tick.
export function springFrame(game){
  if(!game.surface||game.fall)return game
  const frame=geometry(game),prev=game.previousFrame
  if(prev){
    const u=game.fraction
    for(const key of ['x','h','airY','hullY','puckWeight','seatWeight','frontWeight','v','spin']){
      frame[key]=lerp(prev[key],frame[key],u)
    }
    frame.t=lerp(prev.phase===frame.phase?prev.t:0,frame.t,u)
    for(const key of ['angle','visualAngle','yaw']){
      const d=frame[key]-prev[key]
      frame[key]=prev[key]+u*Math.atan2(Math.sin(d),Math.cos(d))
    }
    frame.pose=blendPose(prev.pose,frame.pose,u)
    const a=prev.surface.heights,b=frame.surface.heights
    const heights=new Float64Array(b.length)
    for(let i=0;i<b.length;i++)heights[i]=lerp(a[i],b[i],u)
    frame.surface={...frame.surface,heights}
  }
  const {support,action,activeShape,nextShape,turns,liftoffSupport,curve}=game
  return Object.assign(frame,{support,action,activeShape,nextShape,turns,liftoffSupport,curve,cameraDrop:game.cameraDrop})
}

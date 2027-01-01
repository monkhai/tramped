import {MathUtils} from 'three'
import {blendTime} from '../release-flight.js'
import {openSpinFraction} from '../timed-flight.js'
import {poses,signed} from '../flight.js'
import {flatAngle} from '../drops.js'
import {SpringFlight} from '../spring-flight.js'
import {flatReach,seatReach} from '../spring-bed.js'
import {armReach,backPose,feetPose,flatApproach,pikeSupport} from './contact.js'
import {seatApproach,seatRecovery} from './seat.js'
import {advanceView} from './camera.js'
import {OutBounce} from './out-bounce.js'
import {freeBed} from './free-bed.js'
import {recordFold,setReach} from './fold-input.js'

const {clamp,lerp,smoothstep}=MathUtils

// Draw the elbows back as the hands pass the waist. The final reach
// across the chest is fitted on the rig, separately from finger curl.
const lowArms={shoulder:-42,shoulderTwist:-25,elbow:130,elbowSide:0,
  wrist:60,wristSide:3,wristTwist:60}
export function twistArms(game,pose){
  const turn=game.turns[0],pull=game.armFold
  const age=game.t-turn.start+turn.delay
  const overhead=turn.entry.shoulder>90&&age<.20
  if(!overhead&&!pull)return pose
  const p={...pose}
  const low=1-(1-pull)**2
  if(pull){
    for(const key in lowArms)p[key]=lerp(poses.straight[key],lowArms[key],low)
    p.spread=lerp(0,4,low)
  }
  if(overhead){
    // Lead with the elbows so the hands drop near the face instead of
    // sweeping a full arm's length forward. Yaw can start on schedule.
    const down=smoothstep(age,0,.13),follow=smoothstep(age,.07,.20)
    const lift=armReach(game)
    const lag=turn.entry.shoulder*lift*(down-follow)*(1-low)
    p.shoulder=lerp(turn.entry.shoulder*lift,pull?p.shoulder:turn.goal.shoulder,down)-.18*lag
    p.spread=lerp(turn.entry.spread*lift,pull?p.spread:0,down)
    p.elbow+=lag
    p.wrist+=.18*lag
  }
  p.twistPull=pull
  return p
}

// Only visual channels cross a display interval. Keyboard/touch state,
// landing verdicts, the session clock and energy all stay on the live tick.
function geometry(game){
  const {x,h,airY,hullY,angle,yaw,phase,support,surface}=game
  const approach=flatApproach(game)
  const backWeight=game.backReach??Math.max(0,approach)
  let pose=phase==='bed'&&support==='feet'?feetPose(game):seatRecovery(game)??backPose(game,backWeight)
  if(phase==='bed'&&support==='back'&&game.backReach<1)pose=blendPose(game.pose,pose,backWeight)
  if(phase==='air'&&game.action==='takeoff'&&game.liftoffSupport==='feet'){
    pose=blendPose(poses.straight,pose,armReach(game))
  }
  const change=game.shortBlend
  if(change)pose=blendPose(change.pose,pose,smoothstep(game.total-change.time,0,blendTime))
  if(game.turns.length)pose=twistArms(game,pose)
  // The final tick of a shape blend can be reassigned to a different
  // collision shape on impact. A shorter collision radius is not lift.
  const sin=Math.sin(angle)
  const flat=MathUtils.smoothstep(Math.abs(sin),.60,.88)
  const side=sin*Math.cos(yaw)<0?'front':'back'
  const seatWeight=game.seatProgress??seatApproach(game)
  let low=flat?lerp(hullY,airY-flatReach(side,angle),flat):hullY
  const folding=phase==='bed'?game.stroke?.foldStart!=null:game.nextShape==='pike'&&game.activeShape!=='pike'
  if(seatWeight){
    const reach=seatReach(angle,game.formDirection)
    if(folding){
      // At the start of a last-moment fold the legs are still almost
      // vertical. The changing collision radius must not lift the toes.
      const age=phase==='bed'?game.total-game.stroke.foldStart:game.blendElapsed
      // Restarting a pike can reset the blend clock while the thighs
      // are already up. Keep the travel the visible hip has made.
      const u=Math.max(smoothstep(age,0,blendTime),smoothstep(pose.hip,0,90))
      low=Math.min(low,airY-lerp(flatReach('open',angle),reach,u))
    }else low=lerp(low,airY-reach,seatWeight)
  }
  // The contact preview rolls over the toes. Rotation already changes
  // the collision radius while the sock is still on the sheet. Carry
  // the final loaded radius and speed through that part of the push.
  const release=game.footRelease
  if(release&&phase==='air'&&game.t<.08&&game.v>0){
    const impulse=release.boost*game.t*Math.max(0,1-game.t/.03)**2
    low=lerp(airY-release.depth-impulse,low,smoothstep(game.t,.04,.08))
  }
  const landing=phase==='bed'&&support==='front'
  const frontWeight=smoothstep(game.frontReach??(landing?1:-approach),0,1)
  const tilt=game.frontTilt??(landing?signed(flatAngle('front',yaw)-angle):0)
  const offset=tilt*smoothstep(game.frontProgress??1,0,1)
  const visualAngle=angle+offset
  return {x,h,airY,hullY:low,angle,visualAngle,yaw,seatWeight,frontWeight,backWeight,
    pose:game.outBounce?.pose??pose,surface,phase,t:game.t,v:game.v,spin:game.spin,
    planted:!!game.outBounce?.bottom}
}

// Check a landing against the moving bed without advancing the live
// controller. Keep the actual flight rules but step without drawing or
// recursively forecasting. Neither forecast runs during a twist.
export function previewFlight(state){
  return Object.assign(Object.create(Object.getPrototypeOf(state)),state,{
    dynamics:state.dynamics.checkpoint()(),keys:new Set(state.keys),turns:[],
    predicting:true,contactInputs:null,foldInput:null,
    curve:state.curve&&{...state.curve},spentArrows:state.spentArrows.slice()
  })
}

// Releasing a pike can produce either seat or feet contact during the
// 100 ms opening. Once, at release, check the remaining blend on a copy.
function opensOnSeat(state){
  if(state.v>=0||state.airY+state.v*blendTime>1.8||state.turns.length)return false
  const copy=previewFlight(state)
  for(let i=0;i<Math.ceil(blendTime/state.stepSize);i++){
    // Keep the live controller's rotation law, skipping the drawing and
    // this same visual prediction on the simulated frames.
    SpringFlight.prototype.step.call(copy)
    if(copy.phase!=='air'||copy.activeShape!=='pike')break
  }
  return copy.phase==='bed'&&copy.support==='seat'
}

// Run once on an open approach. Even a near miss can look like a front
// drop until the last few ticks. Aim to finish just inside compression,
// allowing enough time to turn smoothly after a last-moment opening.
function frontDuration(state){
  const copy=previewFlight(state)
  for(let i=0;i<Math.ceil(.4/state.stepSize)&&copy.phase==='air';i++)SpringFlight.prototype.step.call(copy)
  if(copy.phase!=='bed'||copy.support!=='front')return 0
  return Math.max(.12,copy.total-state.total+.02)
}

// Keep the visual correction across a passive bounce. On a new move
// release just that offset, leaving the player's rotation free to start
// on the first tick. All values live on the replayable simulation clock.
function advanceDrops(g,dt){
  const landed=g.phase==='bed'&&g.support==='front'
  const open=g.phase==='air'&&!g.turns.length&&g.nextShape==='open'
  const hold=open&&g.liftoffSupport==='front'&&!g.flipped&&!g.twist&&g.frontProgress===1
  const approach=flatApproach(g)
  const reach=landed?1:Math.max(0,-approach)
  // Committing a pike changes the predicted angle as soon as its spin
  // kicks in. Give the hands time to leave the seat and find the calves.
  const rising=g.phase==='air'&&g.v>0
  const step=dt/blendTime
  g.seatProgress=rising?0:clamp(seatApproach(g),g.seatProgress-step,g.seatProgress+1.5*step)
  // A late release can change the predicted back drop from zero to
  // full weight in a tick. Finish unfolding on the bed if necessary.
  const back=g.phase==='bed'&&g.support==='back'?1:Math.max(0,approach)
  g.backReach=rising?0:clamp(back,g.backReach-step,g.backReach+step)
  // A late twist or shape input can change the prediction in one tick.
  // Let the arms travel from their current position in either direction.
  g.frontReach=clamp(reach,g.frontReach-dt/(open?.26:blendTime),g.frontReach+dt/.12)
  if(!landed){
    if(!open||hold||g.v>=0)g.frontDuration=null
    else if(g.frontDuration===null&&reach)g.frontDuration=frontDuration(g)
  }
  if(landed||hold||g.frontDuration){
    g.frontProgress=Math.min(1,g.frontProgress+dt/(g.frontDuration||.12))
    g.frontTilt=signed(flatAngle('front',g.yaw)-g.angle)
  }else{
    // If unwinding the offset opposes a new flip, spend at most three
    // quarters of the turn on it (smoothstep's peak slope is 1.5).
    const opposed=g.liftoffSupport==='front'&&g.flipped&&g.frontTilt*g.spin>0
    const rate=opposed?Math.min(1/.32,.5*g.spin/g.frontTilt):1/.32
    g.frontProgress=Math.max(0,g.frontProgress-dt*rate)
  }
}

export const entryFade = .09

// The contact study matches a live opening on the simulation clock.
// Keep one descent and the few changes that can affect its rebound.
// Resets and input clock replays discard later events automatically.
function recordApproach(g,dt){
  const bed=g.phase==='bed'&&g.support==='feet'
  if(!bed){
    if(g.phase!=='air'||g.v>=0)return
    // A shape pressed during the initial drop is queued for the first
    // bounce. It cannot interrupt the feet already coming down.
    if(g.count&&(g.heldShape||g.turns.length||(!g.settings.entryTime&&g.nextShape!=='open'))){
      if(g.contactInputs?.[0].count===g.count)g.contactStop??=g.total-dt
      return
    }
    // This is only the forecast horizon. The first contact tick on the
    // simulated sheet determines when an open approach can actually start.
    const lead=g.settings.entryTime&&g.flipped ? .50 : .27
    if(g.airY+lead*g.v-.5*g.gravity*lead**2>1.5)return
  }
  const same=g.contactInputs?.[0].count===g.count
  if(same&&g.contactStop==null){
    // Changing the exit hold changes the predicted angle and time of
    // contact. Rejoin from the old pose just like a brief shape tap.
    if(bed||g.exitInput===g.contactInputs.at(-1).exitInput)return
    g.contactStop=g.total-dt
  }
  // A tap can begin and end between draws. Retain the previous plan
  // while its pose is still fading, with the cancellation on the new
  // checkpoint so a replay can reconstruct the same join.
  const resume=same&&g.total-g.contactStop<entryFade
  const source=previewFlight(g)
  g.contactInputs=resume?[...g.contactInputs,source]:[source]
  g.contactStop=null
}

function jumping(g){
  return g.keys.has('Space')||(g.phase==='bed'&&g.powered)
}

function recordPush(g){
  const last=g.contactInputs?.at(-1)
  if(!last||g.contactStop!=null)return
  // A simultaneous Jump and shape press cancels the descent. Let
  // recordApproach keep the old plan to fade from, rather than fitting
  // the new collision shape to a landing the player just interrupted.
  if(g.count&&g.phase==='air'&&g.v<0&&(g.heldShape||g.turns.length||g.exitHeld!==!!g.exitInput?.held))return
  // The solver can start a flip on the rise while the toes are still
  // on the sheet. Capture simultaneous arrow and shape keys together.
  const rise=g.phase==='air'&&g.t<.1&&g.flipInput?.time===g.total
  if(!rise){
    if(g.count!==last.count||g.phase==='air'&&g.v>=0)return
    const change=g.phase==='bed'&&(g.armed!==last.armed||g.heldShape!==last.heldShape||
      g.bedTwists!==last.bedTwists)
    if(!change&&jumping(g)===jumping(last))return
  }
  g.contactInputs=[...g.contactInputs,previewFlight(g)]
}

// Keep the first airborne tick of a turn from the overhead set. A
// renderer can miss that tick or see both taps in a single draw. Later
// taps replace the arm plan, but never change this first impulse.
function recordTwist(g,dt){
  const turn=g.turns[0]
  if(!turn||turn.from){g.twistInput=null;return}
  if(!g.flipped||turn.entry.shoulder!==poses.takeoff.shoulder||turn.targets[0]!==.5||
     g.t-turn.start+turn.delay>dt+1e-9)return
  const input=previewFlight(g)
  input.turns=[turn]
  g.twistInput=input
}

const setRelease=.14

// Store the last edge, not a per-draw fade. A late key, a change of
// shape and a twist can all interrupt a partly completed exit hold.
export function exitAmount(input,time){
  if(!input)return 0
  const u=smoothstep(time-input.time,0,input.held ? setReach : setRelease)
  return lerp(input.from,Number(input.held),u)
}

// Integrate a symmetric speed change around the braking tick. The
// visible angle rejoins the scored angle exactly half a release later.
export function setOpening({time,delta,stop},now){
  const half=setRelease/2
  const elapsed=stop==null ? 0 : Math.max(0,now-stop)
  const u=Math.max(0,1-Math.abs(now-elapsed-time)/half)
  // A new grip can cancel the brake. Continue at the current slope
  // and fade the remaining offset out over the same half interval.
  return delta*u**2*(half*u/6+elapsed/2)*(1-smoothstep(elapsed,0,half))
}

function recordExit(g,dt){
  if(g.phase!=='air'||!g.flipped||g.liftoffSupport!=='feet')return
  // An early release finishes building Set before the opening starts.
  // Always use the opening clock, even when no frame is drawn. Only
  // ease the initial set when there is room to finish before the apex.
  const {activeShape,nextShape,blendElapsed}=g.spinBlend
  const time=g.total-dt
  if(g.setBlend&&activeShape==='straight'&&nextShape==='open'&&blendElapsed<=dt+1e-9&&
      g.foldAt==null&&g.v>(blendTime+setRelease/2)*g.gravity){
    g.setBrake={time:time+blendTime-dt,delta:g.rotation*(openSpinFraction-1)}
  }else if(g.setBrake&&time<=g.setBrake.time+1e-9&&nextShape!=='open'&&g.setBrake.stop==null){
    g.setBrake={...g.setBrake,stop:time}
  }
  const held=g.exitHeld&&!g.turns.length
  if(held===!!g.exitInput?.held)return
  const from=g.t<=dt+1e-9 ? 1 : exitAmount(g.exitInput,time)
  // Releasing or tapping again must not bring back a slower takeoff
  // bend. Preserve how far the hold reached, even between draws.
  const peak=Math.max(g.exitInput?.peak??0,from)
  g.exitInput={time,from,held,peak}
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
    this.outBounce=null
    this.foldAt=this.flipInput=this.contactInputs=this.contactStop=this.footRelease=null
    this.twistInput=this.shapeInput=this.exitInput=this.setBrake=this.shortBlend=this.foldInput=null
    this.previousFrame=this.priorHold=this.waitingFold=null
    this.bedRelease=null
    this.openingToSeat=false
    this.frontDuration=null
    this.frontTilt=this.frontProgress=this.frontReach=this.backReach=this.seatProgress=0
    this.dropTarget=this.lastDrop=this.dropView=0
  }
  takeoff(){
    const speed=this.v
    super.takeoff()
    if(this.settings.controlledTravel){
      this.foldAt=this.shapeInput=this.exitInput=this.setBrake=this.foldInput=this.waitingFold=null
      this.footRelease=this.liftoffSupport==='feet'
        ?{depth:this.airY-this.hullY,boost:Math.max(0,this.v-speed)}:null
    }
  }
  posture(dt){
    const before=this.action
    super.posture(dt)
    // The scoring clock credits time spent on the previous shape.
    // A new tuck may have only one tick left. Let the visible joints
    // use a full blend, starting at the last simulated pose.
    if(this.shortBlend&&this.total-this.shortBlend.time>=blendTime)this.shortBlend=null
    if(before!==this.action&&!this.turns.length&&this.motionDuration<blendTime-1e-9&&this.previousFrame){
      this.shortBlend={time:this.total-dt,pose:this.previousFrame.pose}
    }
    // The first fold can precede a flip committed just after liftoff.
    // Its start must survive later shape changes between two draws.
    if(this.settings.controlledTravel&&this.action!=='takeoff')this.foldAt??=this.total-dt
    // Keep the accepted edges of the first reach on the replay clock.
    // The whole press, or a change of shape, may fall between two draws.
    if(!this.settings.controlledTravel||this.predicting||this.liftoffSupport!=='feet')return
    if(this.settings.directionalFolds)recordFold(this,before,dt)
    if(!this.flipped||!this.flipInput)return
    const input=this.shapeInput
    if(input){
      if(input.stop==null&&(this.exitHeld||this.nextShape!==input.name)){
        this.shapeInput={...input,stop:this.total-dt}
      }
    }else if(before==='takeoff'&&!this.exitHeld&&this.heldShape&&this.motionShape&&this.v>0&&armReach(this)===1){
      const name=this.motionShape
      // A held exit may already have spent the layout kick. Smooth
      // only a fresh launch impulse, in the direction of this flip.
      const boost=this.kicks ? 0 : Math.sign(this.flipInput.request)*this.shapeBoost(name)
      const time=this.total-dt
      // The first forward reach starts at the open arms. It replaces
      // the exit fade, so a return to A blends from the partial grip.
      const forward=!this.flipInput.airborne&&this.flipInput.request*Math.cos(this.startYaw)<0
      const fromExit=forward?exitAmount(this.exitInput,time):0
      if(fromExit)this.exitInput={time,from:0,held:false,peak:Math.max(this.exitInput.peak,fromExit)}
      this.shapeInput={name,time,boost,fromExit}
    }
  }
  commitFlip(request){
    const pending=!this.queuedFlip&&!this.flipped
    super.commitFlip(request)
    // Keep the accepted edge on the replayable clock. A draw can miss
    // the entire interval between the release and confirmed liftoff.
    if(this.settings.controlledTravel&&pending&&(this.queuedFlip||this.flipped)){
      this.flipInput={request,time:this.total,angle:this.angle,airborne:this.phase==='air'}
    }
  }
  startOutBounce(){
    this.outBounce=new OutBounce(this)
  }
  step(dt=this.stepSize){
    if(this.settings.controlledTravel&&!this.predicting)recordPush(this)
    if(this.phase!=='ready'&&!this.fall){
      if(this.settings.directionalFolds)this.priorHold=this.exitInput?.held?this.previousFrame:null
      const frame=geometry(this)
      frame.surface={...frame.surface,heights:frame.surface.heights.slice()}
      this.previousFrame=frame
    }
    const wasPike=this.nextShape==='pike',low=this.hullY
    this.lastDrop=this.dropView
    if(this.outBounce?.bottom)this.outBounce.settle(this,dt)
    else{
      super.step(dt)
      this.outBounce?.guide(this)
    }
    // Support confirmation can precede or follow the sheet crossing rest.
    // Capture that crossing once per stroke, even on a skipped display frame.
    if(this.stroke&&low<=0&&this.hullY>0&&this.v>0&&
       (!this.bedRelease||this.bedRelease.time<this.stroke.time)){
      const u=-low/(this.hullY-low)
      this.bedRelease={time:this.total-dt*(1-u),x:lerp(this.previousFrame.x,this.x,u),speed:this.v}
    }
    advanceView(this,dt)
    const opening=this.nextShape==='open'||this.nextShape==='straight'
    if(this.phase!=='air'||this.activeShape!=='pike'||!opening)this.openingToSeat=false
    else if(wasPike)this.openingToSeat=opensOnSeat(this)
    advanceDrops(this,dt)
    if(this.settings.controlledTravel&&!this.predicting){
      recordExit(this,dt)
      recordTwist(this,dt)
      recordApproach(this,dt)
    }
  }
}

export function blendPose(a,b,u){
  if(a===b||u===1)return b
  if(u===0)return a
  const pose={}
  for(const key in b)pose[key]=lerp(a[key]??b[key],b[key],u)
  // These channels only exist on a seat reach. A small exit weight
  // must not remove all support underneath the pelvis.
  if(a.seatTouch!=null||b.seatTouch!=null){
    pose.seatTouch=lerp(a.seatTouch??0,b.seatTouch??0,u)
    pose.bedSlope=lerp(a.bedSlope??0,b.bedSlope??0,u)
  }
  return pose
}

// The screen samples the two adjacent simulation ticks even if several
// ticks ran since the last draw. Never integrate a fractional physics tick.
export function springFrame(game){
  if(!game.surface||game.fall)return game
  const frame=geometry(game),prev=game.previousFrame
  if(prev){
    const u=game.fraction
    for(const key of ['x','h','airY','hullY','seatWeight','frontWeight','backWeight','v','spin']){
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
    if(!frame.planted)freeBed(frame,game.support,game.bedRelease,game.total-game.stepSize*(1-u))
  }
  const {support,action,activeShape,nextShape,turns,liftoffSupport,curve}=game
  pikeSupport(frame,game.inertia)
  return Object.assign(frame,{support,action,activeShape,nextShape,turns,liftoffSupport,curve,cameraDrop:game.cameraDrop})
}

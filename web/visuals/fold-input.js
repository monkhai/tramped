import {MathUtils} from 'three'

// The hands travel farther from an overhead exit than from layout.
export function foldDuration(name,overhead){
  return overhead ? (name==='pike' ? .230 : .180) : (name==='pike' ? .140 : .100)
}

export const interruptTime=.085
export const setReach=.18

// Start with the momentum of the fitted gymnast. Hand the rate back to
// the game as the limbs close, so catching the legs doesn't slam on the
// brakes. Both paths integrate the same weight at the middle of each tick.
export const foldLead=u=>1-MathUtils.smoothstep(u,.4,.9)

function advance(input,g,frame,time,dt){
  const interrupted=g.action!==input.name||g.turns.length||g.exitHeld
  if(!input.end){
    const age=time-input.start.time
    const weight=foldLead((age-dt/2)/input.duration)
    const earned=input.earned+(frame.angle-input.angle)*weight
    input={...input,angle:frame.angle,earned,partial:foldLead((age+dt/2)/input.duration)}
    if(interrupted||age>=input.duration-1e-9)input.end={time,spin:frame.spin}
  }
  if(interrupted&&input.stop==null){
    // When A comes back under the fingers, the arms should go directly
    // to Set. Keep the release independent of the controller's layout.
    const set=g.exitHeld&&g.flipped
    const depth=Math.min(1,(time-input.start.time)/input.duration)
    // Opening a partial pull from overhead can still require the
    // entire downward arm sweep, even if the knees barely moved.
    const layout=foldDuration(input.name,false)
    const length=set?setReach:input.overhead?MathUtils.lerp(setReach,layout,depth):layout
    const room=time+length<input.end.time+input.recovery
    const opening=room&&!g.turns.length&&(set||g.action==='straight')?{set,depth,length}:null
    input={...input,stop:time,opening}
  }
  // A short tap keeps its original impulse for 100 ms. The held exit
  // can already be visible during the last part of that impulse.
  if(input.opening&&input.change==null){
    // A second grip may have to wait for the current impulse. Keep
    // opening toward A instead of inserting a layout in that gap.
    const key=g.heldShape
    const queued=(key==='pike'||key==='tuck')&&key!==g.action
    const changing=input.opening.set?!g.exitHeld&&!queued:g.exitHeld||g.action!=='straight'
    if(g.turns.length||changing)input={...input,change:time}
  }
  return input.end&&time>=input.end.time+input.recovery ? null : input
}

// Keep the accepted edges on the simulation clock. A draw may skip
// either edge, and a rewind may still be using a previous checkpoint.
export function recordFold(g,before,dt){
  const time=g.total-dt,frame=g.previousFrame
  if(g.foldInput)g.foldInput=advance(g.foldInput,g,frame,time,dt)
  const waiting=g.waitingFold
  g.waitingFold=null
  const name=g.action==='tuck'||g.action==='pike'?g.action:waiting
  if(!name||!frame||Math.abs(Math.cos(frame.yaw))<.999)return
  // A new pull can interrupt a return to Set while the controller
  // still reports the same shape. Resume at the visible grip depth.
  const prev=g.foldInput
  const returning=prev?.opening?.set&&prev.change===time&&time-prev.stop<setReach&&name===g.heldShape
  if(!waiting&&((before===name&&!returning)||g.turns.length||g.exitHeld||g.armFold))return

  // The solver accepts a held S/D while the toes are still on the bed.
  // Wait for the ankle to roll off and for an arrow charged on the
  // bed to resolve. A late release sets the spin on the next tick.
  const direct=!!waiting||before==='takeoff'
  const cancelled=g.action!==name||g.turns.length||g.exitHeld
  if(direct&&!cancelled&&(frame.phase==='bed'||(frame.v>0&&(
      (frame.t<.085&&frame.hullY<=frame.v*dt)||g.inReleaseGrace||g.pendingSpin)))){
    g.waitingFold=name
    return
  }
  // A may be released just before S/D, especially on touch. A change
  // between grips mustn't restart the reach from a nominal layout.
  const fromSet=returning||!!(g.exitInput&&(g.exitInput.held||time-g.exitInput.time<.070))
  if(!direct&&!fromSet&&before!=='straight')return
  if(!returning&&!waiting&&(frame.pose.knee>40||frame.pose.hip>35))return
  if(!returning&&prev&&(prev.stop==null||time-prev.stop<interruptTime))return
  const overhead=direct||fromSet
  const duration=foldDuration(name,overhead)
  // Leave room for the contact and entry fits on low or late pulls.
  const {v,airY}=frame,gravity=g.gravity
  const clear=v*v+2*gravity*(airY-1.5)
  if(clear<=0||(!direct&&airY<1.4))return
  const room=(v+Math.sqrt(clear))/gravity-duration
  const weight=MathUtils.smoothstep(room,.12,.55)
  if(!weight)return

  const {count,contactInputs,contactStop,flipInput,startAngle,startYaw,shapeInput,
    exitInput,setBrake,foldAt,stepSize,liftoffSupport,stroke,incomingSpin,flipped}=g
  const start={frame,prior:fromSet?g.priorHold:null,foldInput:prev,time,
    count,contactInputs,contactStop,flipInput,startAngle,startYaw,shapeInput,
    exitInput,setBrake,foldAt,stepSize,liftoffSupport,stroke,incomingSpin,
    total:time,t:frame.t,v,flipped,phase:'air',waitingFold:waiting}
  g.foldInput={start,name,overhead,duration,weight,recovery:Math.min(room,.75),
    angle:frame.angle,earned:0,partial:1}
  // The key can come up before the arrow resolves. The solver has
  // already folded, but the visible release starts at zero depth.
  if(cancelled)g.foldInput=advance(g.foldInput,g,frame,time,0)
}

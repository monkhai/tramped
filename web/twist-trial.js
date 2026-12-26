import {MathUtils} from 'three'
import {blendTime} from './release-flight.js'
import {impulseRate} from './timed-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

// Seconds of simulated time. The gentle curve adds 10 ms to each
// successive full twist. The earlier timing chart stays playable for A/B.
const gentle={freeTurns:0,slowdown:.005}
const chart={freeTurns:1.5,slowdown:.08}
const layoutRate=552*Math.PI/180
const extraTime=(turns,{freeTurns,slowdown})=>slowdown*Math.max(0,turns-freeTurns)**2

export class TwistTrial extends PlayableSpring {
  resetShapes(){
    super.resetShapes()
    this.flipCost=null
    this.wrapStart=null
    this.wrapGain=1
    this.wrapOpened=false
    this.openTime=0
  }
  get twistCurve(){
    // The controller calls an opening pike a straight twist as well.
    // Keep those exits on their existing timing.
    const {activeShape,nextShape}=this.spinBlend
    return activeShape==='pike'||nextShape==='pike'||this.heldShape==='pike'?chart:gentle
  }
  requestTwist(){
    const accepted=super.requestTwist()
    const turn=this.turns[0]
    if(!accepted||turn?.shape!=='straight')return accepted
    if(turn.halves===1){
      turn.curve=this.twistCurve
      if(turn.curve===gentle){
        // Sample before the wrap adds its temporary flip boost. Reopening
        // the arms or releasing F can't buy a faster clock on this bounce.
        this.flipCost??=.14*Math.min(1,Math.abs(impulseRate(this))/layoutRate)**2
        turn.cruise+=this.flipCost/2
        turn.end+=this.flipCost/2
      }
    }
    // The controller already added the half at cruise speed. Queue only
    // the additional time, without moving the athlete at the tap.
    turn.end+=extraTime(this.twistGoal,turn.curve)-extraTime(this.twistGoal-.5,turn.curve)
    return accepted
  }
  advanceYaw(){
    super.advanceYaw()
    if(!this.twisting||this.twistShape!=='straight')return
    const {cruise,from,curve}=this.turns[0]
    const {freeTurns,slowdown}=curve
    if(this.twist<=freeTurns)return
    // Invert the same clock used to schedule the end of the turn.
    // Include previous wraps on this flight, excluding pauses between them.
    const period=2*cruise
    const seconds=(this.twist-freeTurns)*period+extraTime(from,curve)
    this.twist=freeTurns+2*seconds/(period+Math.sqrt(period**2+4*slowdown*seconds))
    this.yaw=this.startYaw+2*Math.PI*this.twist
  }
  changeSpin(from,to,state=this){
    if(this.flipped&&from==='straight'&&to==='twist'&&this.turns[0]?.shape==='straight'){
      // One short boost per completed wrap, regardless of taps in the queue.
      this.wrapStart=this.t
      this.wrapOpened=false
      return
    }
    if(from==='twist'&&this.wrapStart!==null){
      this.spin/=this.wrapGain
      this.wrapGain=1
      this.wrapStart=null
      // Returning to layout simply removes the temporary boost.
      if(to==='straight'||(to==='open'&&this.wrapOpened))return
    }
    super.changeSpin(from,to,state)
  }
  rotationStep(dt){
    // Releasing layout starts the normal opening even while yaw continues.
    // Count only uninterrupted opening time, including during preparation.
    this.openTime=this.heldShape?0:this.openTime+dt
    if(this.wrapStart!==null&&!this.wrapOpened){
      const age=this.t-this.wrapStart
      const gain=1+.06*(1-MathUtils.smoothstep(age,.18,.33))
      if(this.openTime+1e-9>=blendTime){
        this.spin/=this.wrapGain
        this.wrapGain=1
        super.changeSpin('twist','open')
        this.wrapOpened=true
      }else{
        this.spin*=gain/this.wrapGain
        this.wrapGain=gain
      }
    }
    return super.rotationStep(dt)
  }
}

export class ChartTwistTrial extends TwistTrial {
  get twistCurve(){return chart}
}

// Let a partially completed straight takeoff earn part of the advantage
// of going straight first. The visible fold still takes a full blend.
export class TakeoffTrial extends TwistTrial {
  resetShapes(){
    super.resetShapes()
    this.straightLead=0
  }
  updateShape(dt){
    const before=this.spinBlend
    if(this.impulseShape!=='pike')this.straightLead=0
    else if(this.flipped&&before.activeShape==='open'&&before.nextShape==='straight'&&
        Math.abs(this.t-dt-before.blendElapsed)<1e-9){
      // The first sampled tick belongs to toe-off itself.
      this.straightLead=MathUtils.smoothstep(before.blendElapsed,dt,blendTime)
    }
    super.updateShape(dt)
    if(this.straightLead&&this.activeShape==='pike'){
      // Only the completed part of the straight setup gets a second
      // impulse. Spend the same fraction of the remaining shape budget.
      const {spin,pendingSpin,kicks}=this
      const folded={spin,pendingSpin,kicks}
      super.changeSpin('straight','pike',folded)
      this.pendingSpin=MathUtils.lerp(pendingSpin,folded.pendingSpin,this.straightLead)
      this.kicks=MathUtils.lerp(kicks,folded.kicks,this.straightLead)
      this.straightLead=0
    }
  }
  changeSpin(from,to){
    if(this.straightLead&&from==='open'&&to==='pike'){
      const {spin,pendingSpin,kicks}=this
      const layout={spin,pendingSpin,kicks}
      super.changeSpin(from,'straight',layout)
      super.changeSpin(from,to)
      this.pendingSpin=MathUtils.lerp(this.pendingSpin,layout.pendingSpin,this.straightLead)
      return
    }
    super.changeSpin(from,to)
  }
}

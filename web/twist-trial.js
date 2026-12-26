import {MathUtils} from 'three'
import {blendTime} from './release-flight.js'
import {PlayableSpring} from './visuals/spring-frame.js'

// An opt-in play test of the timing chart. These are gameplay parameters.
// Measure turns across a flight so pausing between wraps doesn't reset pace.
const freeTurns=1.5
const slowdown=.08
const extraTime=turns=>slowdown*Math.max(0,turns-freeTurns)**2

export class TwistTrial extends PlayableSpring {
  resetShapes(){
    super.resetShapes()
    this.wrapStart=null
    this.wrapGain=1
    this.wrapOpened=false
    this.openTime=0
  }
  requestTwist(){
    const accepted=super.requestTwist()
    const turn=this.turns[0]
    if(accepted&&turn?.shape==='straight'){
      // The normal controller has already added one half at cruise speed.
      // Only extend the future end time. Tapping never moves the athlete.
      turn.end+=extraTime(this.twistGoal)-extraTime(this.twistGoal-.5)
    }
    return accepted
  }
  advanceYaw(){
    super.advanceYaw()
    if(!this.twisting||this.twistShape!=='straight'||this.twist<=freeTurns)return
    // The base controller gives the angle at constant speed. Convert the
    // time beyond 1½ turns back to an angle using the same curve as above:
    // seconds = period * additional turns + slowdown * additional turns².
    const {cruise,from}=this.turns[0]
    const period=2*cruise
    const seconds=(this.twist-freeTurns)*period+extraTime(from)
    this.twist=freeTurns+2*seconds/(period+Math.sqrt(period**2+4*slowdown*seconds))
    this.yaw=this.startYaw+2*Math.PI*this.twist
  }
  changeSpin(from,to){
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
    super.changeSpin(from,to)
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

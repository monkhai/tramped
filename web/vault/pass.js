import {Flight,standing,poses,signed,commands} from '../flight.js'
import {releaseTick} from '../release-flight.js'
import {fps} from '../../transition/motion.js'
import {Fall} from '../fall.js'
import {blend} from '../dmt/approach.js'
import {clamp,smooth,matHeight} from '../dmt/course.js'
import {firstContact,footProfile,landingFor,settleLanding} from '../dmt/landing-motion.js'
import {entryFor,nextTurn,mix,rad,tableLength,matLength} from './course.js'
import {planEntry,jumpTime,roundRunTime,runPose,hurdlePose,roundoffPose,boardPose,preflightPose,tablePose} from './entry.js'

const tau=2*Math.PI,dt=releaseTick
const moves={hurdle:hurdlePose,roundoff:roundoffPose,board:boardPose,preflight:preflightPose,table:tablePose}
const foldTime=.135
// Like Double Mini, moderate the advantage of a compact fold relative
// to the measured layout. Keep the same inertia model for every entry.
const reserve=.27
const quality=(error,center,limit)=>1-clamp((Math.abs(error)-center)/(limit-center))**2
const mat=x=>x>=tableLength&&x<=tableLength+matLength?matHeight:0
const terrain=hit=>({hit,top:matHeight,height:mat,low:0,stiffness:380,profile:()=>0,slope:()=>0})
export const controls=commands
export const chargeTime=.50
const shapes={KeyA:'Puck',KeyS:'Tuck',KeyD:'Pike',KeyF:'Layout'}
const direction=k=>k==='ArrowLeft'?1:k==='ArrowRight'?-1:0

export class Vault extends Flight{
  constructor({athlete='male'}={},meter,clips){
    super({speed:.88},meter,clips)
    this.athlete=athlete
    this.tableHeight=athlete==='female'?1.25:1.35
    this.profile=footProfile(this.inertia)
    this.mount(entryFor('handspring'))
    this.inputs=[]
    this.tick=this.depth=this.matDent=this.footfalls=this.prepared=this.openArms=0
    this.hurdleQuality=this.boardQuality=this.jumpAt=this.releaseError=null
    this.pendingTurns=[]
    this.opened=false
    this.missedRelease=''
    this.outcome=null
    this.stance=null
    runPose(this,0)
  }
  get stepSize(){return dt}
  // Match the Double Mini approach in wall time. Slow the short
  // contacts and the fold, without changing the 200 Hz motion.
  get timeScale(){
    if(this.outcome)return this.settings.speed
    if(this.approaching)return .692
    if(this.canTurn&&this.phase!=='board')return .80
    return this.phase==='air'&&this.motionShape!=='straight'?.32:.48
  }
  get done(){
    if(!this.outcome)return false
    if(this.fall)return this.fall.settled||this.t>2.5
    return !this.landing||this.t>=this.landing.duration
  }
  mount(entry){
    this.entry=entry
    const plan=planEntry(this)
    if(this.phase!=='ready'&&this.phase!=='run'){
      // Keep the hurdle we actually launched, even if the player
      // turns just before the board. Only the reach can still change.
      plan.hurdle=this.plan.hurdle
    }else this.duration=plan.runTime
    this.plan=plan
  }
  get approaching(){return this.phase==='run'&&this.jumpAt==null}
  get canTurn(){return ['run','hurdle','roundoff','board'].includes(this.phase)}
  canCharge(key){
    if(this.hand||this.boardQuality!=null||!this.canTurn)return false
    // Jump and the other thumb can arrive a little apart. The two
    // approaches still share the same stride until round-off toe-off.
    return (key==='ArrowLeft')===!!this.entry.round||this.phase==='run'&&this.t<roundRunTime
  }
  get canLift(){return this.jumpAt!=null&&!this.powered&&this.phase!=='air'&&!this.outcome}
  get jumpError(){return this.t-jumpTime}
  // Aim a little past the initial foot contact, at peak compression.
  get boardError(){
    const p=this.plan
    switch(this.phase){
      case 'run':return this.t-this.duration-p.hurdle-p.round-.055
      case 'hurdle':return this.t-this.duration-p.round-.055
      case 'roundoff':return this.t-this.duration-.055
      case 'board':return this.t-.055
      case 'preflight':return this.t+p.boardTime-.055
    }
    return Infinity
  }
  // The input clock may rewind a late arrow or twist by a few frames.
  // Replace the log on each edge to leave older checkpoints untouched.
  press(key,amount){return this.input(key,true,false,amount)}
  release(key){return this.input(key,false)}
  clearKeys(){for(const k of this.keys)this.input(k,false,true)}
  input(key,down=true,cancel=false,amount=.5){
    if(this.outcome||!controls.includes(key)||this.keys.has(key)===down)return false
    if(down&&this.phase==='ready'&&key!=='Space')return false
    const action=down?this.pressKey(key,amount):this.releaseKey(key,cancel)
    if(action===false)return false
    if(down)this.keys.add(key)
    else this.keys.delete(key)
    this.inputs=[...this.inputs,{tick:this.tick,key,down,action,cancel,amount}]
    return true
  }
  pressKey(key,amount){
    if(shapes[key])return shapes[key]
    if(key==='Space'){
      if(this.phase==='ready'){
        this.phase='run'
        return 'Run'
      }
      if(this.approaching){
        if(this.jumpError<-.155)this.stop('Early jump','Wait for the runway stripe before tapping Jump.')
        else{
          this.jumpAt=this.t
          this.hurdleQuality=quality(this.jumpError,.06,.155)
        }
        return 'Jump'
      }
      if(!this.canLift)return false
      this.powered=true
      return 'Lift'
    }
    if(key==='ArrowUp'){
      if(this.canTurn){
        this.mount(nextTurn(this.entry))
        return this.entry.name
      }
      // Keep taps made just as the hands hit the table. The normal
      // twist budget and shoulder preparation still apply at release.
      if(this.phase==='air')this.requestTwist(amount)
      else this.pendingTurns=[...this.pendingTurns,amount]
      return amount===.25?'¼ twist':'½ twist'
    }
    if(!this.canCharge(key))return false
    const round=key==='ArrowLeft'
    if(!!this.entry.round!==round)this.mount(entryFor(round?'yurchenko':'handspring'))
    this.hand=direction(key)
    this.charge=0
    this.missedRelease=''
    return round?'Round-off':'Forward'
  }
  releaseKey(key,cancel){
    if(shapes[key]){
      if(this.phase==='air')this.opened=true
      return 'Release '+shapes[key].toLowerCase()
    }
    if(!this.hand||direction(key)!==this.hand)return
    this.hand=0
    const error=this.boardError
    if(!cancel&&this.jumpAt!=null&&error>=-.15&&error<.23){
      this.releaseError=error
      this.boardQuality=quality(error,.085,.24)
      return 'Flip'
    }
    // A tap on the runway can change the entry without adding a flip.
    // Losing a pointer or window focus must never launch a charge.
    const tapped=this.jumpAt==null&&this.charge===0
    this.charge=0
    if(cancel)return 'Cancel'
    // Record the key-up, but let the down mark show this as a single tap.
    if(tapped)return
    if(this.jumpAt!=null)this.missedRelease=error<0?'early':'late'
    return 'Release'
  }
  stop(message,hint){
    this.phase='stop'
    this.outcome={ok:false,message,hint}
  }
  step(){
    if(this.done||this.phase==='ready')return
    this.total=++this.tick*dt
    this.t+=dt
    if(this.fall)return this.fall.advance(dt)
    if(this.landing){
      settleLanding(this,dt)
      if(this.landing.lost&&this.t>=this.landing.compression){
        this.rotation=-this.vx/this.landing.low
        this.stance=null
        this.matDent=0
        this.miss('Lost balance')
      }else if(this.done)this.v=this.vx=this.rotation=0
      return
    }
    if(this.phase==='air')return this.fly()
    if(this.hand)this.charge=clamp(this.charge+dt/chargeTime)
    const p=this.plan
    const over=this.t>=this.duration-1e-9
    if(this.phase==='run'){
      runPose(this,Math.min(this.t,this.duration))
      if(this.approaching&&this.t>=roundRunTime)return this.stop('Missed the jump','Tap Jump as you reach the runway stripe.')
      if(!over)return
      this.takeoff={x:this.x,y:this.airY,pose:this.pose,legs:this.legs}
      return this.begin('hurdle',p.hurdle)
    }
    moves[this.phase](this,clamp(this.t/this.duration))
    if(!over)return
    switch(this.phase){
      case 'hurdle':return p.round?this.begin('roundoff',p.round):this.begin('board',p.boardTime)
      case 'roundoff':return this.begin('board',p.boardTime)
      case 'board':return this.begin('preflight',p.preflight)
      case 'preflight':return this.begin('table',this.family.contact)
      case 'table':return this.pushOff()
    }
  }
  begin(phase,duration){
    this.phase=phase
    this.duration=duration
    this.t=0
    moves[phase](this,0)
  }
  pushOff(){
    this.phase='air'
    this.t=0
    this.support=''
    this.depth=0
    this.count=1
    this.startAngle=this.angle
    this.startYaw=this.yaw
    this.basePose=this.pose
    if(this.hand){
      this.hand=this.charge=0
      this.missedRelease='late'
    }
    // The springboard sets rotation. Without a flip, the momentum of
    // the entry still carries the gymnast over to the feet. An active
    // shoulder block redirects more of the approach speed into height.
    const {vx,vy,passive,spin}=this.family
    const loss=.42*(1-this.hurdleQuality)+.58*(1-(this.boardQuality??1))
    const shortfall=this.powered?0:.18
    this.vx=vx+.32*loss+.20*shortfall
    this.v=vy-.88*loss-shortfall-.66*(1-smooth(this.charge/.41))+(1.35-this.tableHeight)*.8
    this.spin=-mix(passive,spin,this.charge)*(1-.088*loss)
    this.origin={x:this.x,y:this.airY,v:this.v}
    const drop=this.airY-matHeight-1.01
    this.duration=(this.v+Math.sqrt(this.v**2+2*this.gravity*drop))/this.gravity
    this.peak=this.airY+.5*this.v**2/this.gravity
    for(const amount of this.pendingTurns)this.requestTwist(amount)
    this.pendingTurns=[]
  }
  get motionShape(){return this.heldShape??'straight'}
  motionStep(step){
    const {clip,offset}=this.curve
    return step*(clip.frames-offset)/fps/foldTime
  }
  twistPreparation(){return .075}
  get puckRecovery(){return foldTime}
  get twistDeadline(){return this.duration-.065}
  twistTiming(shape){
    const axial=shape==='puck'?Math.sqrt(this.inertia.axial(poses.puck)):1
    return {ramp:.055,cruise:.118*axial,reach:.075}
  }
  rotationStep(){
    // Measure the actual changing pose about the flip axis, without
    // yaw. Turning sideways must not make a layout spin like a tuck.
    return this.spin*(1+reserve)/(this.inertia(this.pose,0)+reserve)
  }
  get opening(){
    const held=this.heldShape
    if(this.phase!=='air'||!held||this.turns.length)return null
    const time=this.duration-this.t
    if(held==='straight')return time-.24
    const speed=-this.spin,fast=speed*(1+reserve)/(reserve+this.inertia(poses[held]))
    const angle=-this.angle-(this.entry.round?tau:0)
    // Estimate how far the fold could carry us, leaving time to open
    // and brace. This only moves the cue, never the body or its spin.
    // The saved opening clips spend about 50 ms at the folded rate.
    // After that the outstretched arms slow the coast by roughly 7%.
    const coast=angle+speed*time+(fast-speed)*.05-.07*speed*Math.max(0,time-.25)
    const reach=coast+(fast-speed)*Math.max(0,time-.24)
    const turns=clamp(Math.round(reach/tau),1,3)
    return clamp((turns*tau-.25-coast)/(fast-speed),.19-this.t,time-.17)
  }
  fly(){
    const o=this.origin,t=this.t,prev=this.twist
    this.x=o.x+this.vx*t
    this.airY=o.y+o.v*t-.5*this.gravity*t*t
    this.v=o.v-this.gravity*t
    this.posture(dt)
    this.turnBody()
    // F keeps the arms tight. Reaching out on release increases the
    // measured inertia, so the flip slows without changing momentum.
    const open=this.opened&&!this.heldShape&&!this.turns.length
    this.openArms=clamp(this.openArms+(open?dt/foldTime:-dt/.075))
    if(this.openArms){
      const weight=smooth(this.openArms)
      this.pose={...this.pose,shoulder:mix(this.pose.shoulder,80,weight),spread:mix(this.pose.spread,24,weight)}
    }
    this.flex=1-smooth(t/foldTime)
    this.rotation=this.rotationStep()
    this.advanceRotation(dt,prev)
    // Reach the feet into the travel direction, without changing the
    // flip angle or trajectory. Keep the trunk free to absorb impact.
    const clear=this.action==='straight'&&!this.heldShape&&!this.turns.length&&!this.curve
    const aim=clear?smooth((t-this.duration+.20)/.17):0
    this.prepared+=clamp(aim-this.prepared,-dt/.065,dt/.09)
    if(this.prepared){
      const facing=Math.sign(Math.cos(this.yaw))
      const hip=8+facing*(this.charge>.3?29:22)
      const brace={...standing,hip,knee:11,ankle:hip+13,lean:6,neck:-4,shoulder:72,spread:27,elbow:12}
      this.pose=blend(this.pose,brace,this.prepared)
    }
    if(this.v>=0||this.airY>matHeight+1.4)return
    const contact=firstContact(this,mat)
    const floor=mat(this.x+contact.dx)
    if(this.airY>floor+contact.height)return
    this.airY=floor+contact.height
    this.land(contact)
  }
  land(contact){
    const tilt=signed(this.angle)/rad
    const flips=Math.round(-this.angle/tau)-Number(!!this.entry.round)-1
    const shape=this.landingShape==='straight'?'layout':this.landingShape
    // The input clock can rewind a late release, never a judged landing.
    this.lastLanding=this.result={flips,shape,twists:this.twist,tilt,duration:this.t,peak:this.peak}
    if(this.turns.length||this.twistRemainingAtLanding()>0)
      return this.miss('Twist unfinished','Turn earlier or try fewer twists.')
    if(!Number.isInteger(2*this.twist))
      return this.miss('Sideways landing','Finish the half turn with a second quarter twist.')
    if(this.prepared<.2||this.action!=='straight'||this.pose.hip>55)
      return this.miss('Open earlier',this.heldShape?
        'Let go of your shape before touchdown.':'Leave more time to straighten your legs.')
    if(!contact.feet||flips<0||Math.abs(tilt)>32)
      return this.miss(tilt<0?'Over-rotated':'Under-rotated')
    this.impact={pose:this.pose,angle:this.angle,tilt,spin:this.rotation,vx:this.vx,v:this.v,yaw:this.yaw}
    const p=this.landing=landingFor(this)
    this.matX=p.support
    this.landingX=this.x
    this.phase='landed'
    this.support='feet'
    this.t=0
    const out=[p.support,p.rest.base].some(x=>x<tableLength||x>tableLength+matLength)
    const steps=p.steps.length
    const message=out?'Outside the mat':p.lost?'Lost balance':steps?steps+' recovery step'+(steps>1?'s':''):'Stuck it'
    this.outcome={ok:!out&&!p.lost,message,hint:''}
  }
  miss(message,hint=''){
    this.phase='miss'
    this.t=this.puckWeight=0
    this.support=''
    this.outcome={ok:false,message,hint}
    this.fall=new Fall(this,terrain(this.x))
  }
}

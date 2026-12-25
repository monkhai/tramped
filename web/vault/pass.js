import {Flight,standing,poses,signed} from '../flight.js'
import {releaseTick} from '../release-flight.js'
import {fps} from '../../transition/motion.js'
import {Fall} from '../fall.js'
import {blend} from '../dmt/approach.js'
import {twistShape} from '../dmt/rotation.js'
import {clamp,smooth,matHeight} from '../dmt/course.js'
import {firstContact,footProfile,landingFor,settleLanding} from '../dmt/landing-motion.js'
import {entryFor,flightsFor,rad,tableLength,matLength} from './course.js'
import {planEntry,runPose,hurdlePose,roundoffPose,boardPose,preflightPose,tablePose} from './entry.js'

const tau=2*Math.PI,dt=releaseTick
const moves={hurdle:hurdlePose,roundoff:roundoffPose,board:boardPose,preflight:preflightPose,table:tablePose}
const foldTime=.135
const reserve=.34
const quality=error=>1-clamp((Math.abs(error)-.036)/.124)**2
const mat=x=>x>=tableLength&&x<=tableLength+matLength?matHeight:0
const terrain=hit=>({hit,top:matHeight,height:mat,low:0,stiffness:380,profile:()=>0,slope:()=>0})
export const controls=['Space','KeyS','KeyD','KeyF','ArrowUp']

export class Vault extends Flight{
  constructor({entry,athlete='male',flight}={},meter,clips){
    super({speed:.88},meter,clips)
    this.entry=entryFor(entry)
    this.athlete=athlete
    this.tableHeight=athlete==='female'?1.25:1.35
    const choices=flightsFor(this.entry)
    this.flight=choices.find(f=>f.id===flight)??choices[0]
    this.salto=this.flight.flips>0
    this.opened=false
    this.profile=footProfile(this.inertia)
    this.plan=planEntry(this)
    this.inputs=[]
    this.tick=this.depth=this.matDent=this.footfalls=this.prepared=0
    this.hurdleQuality=this.blockQuality=null
    this.outcome=null
    this.stance=null
    this.duration=this.plan.runTime
    runPose(this,0)
  }
  get stepSize(){return dt}
  // Give the player time to hit the block and open. All dynamics,
  // including the landing, still advance in 5 ms simulated seconds.
  get timeScale(){
    const approach=this.phase==='run'&&this.duration-this.t>.65
    if(approach||this.outcome)return this.settings.speed
    return this.phase==='air'&&this.flight.fold&&!this.opened?.32:.48
  }
  get done(){
    if(!this.outcome)return false
    if(this.fall)return this.fall.settled||this.t>2.5
    return !this.landing||this.t>=this.landing.duration
  }
  get timing(){
    if(this.outcome||this.phase==='ready'||this.phase==='air')return null
    const left=this.duration-this.t
    if(this.phase==='run'){
      return this.hurdleQuality==null?{action:'Hurdle',error:.15-left}:null
    }
    if(this.blockQuality!=null)return null
    const p=this.plan
    const until={
      hurdle:p.round+p.boardTime+p.preflight,
      roundoff:p.boardTime+p.preflight,board:p.preflight,preflight:0,table:-this.duration
    }[this.phase]+left
    return {action:'Block',error:-.04-until}
  }
  get primary(){
    if(this.outcome)return null
    if(this.phase==='ready')return 'Run'
    if(this.phase==='air')return this.flight.fold&&!this.opened?'Open':'½ twist'
    return this.timing?.action
  }
  input(key,down=true){
    if(this.outcome||!controls.includes(key)||this.keys.has(key)===down)return
    const action=key==='Space'?this.primary:{ArrowUp:'½ twist',KeyS:'Tuck',KeyD:'Pike',KeyF:'Straight'}[key]
    this.inputs.push({tick:this.tick,key,down,action})
    if(!down)return this.keys.delete(key)
    this.keys.add(key)
    if(action==='½ twist')return this.requestTwist()
    if(key!=='Space')return
    if(this.phase==='ready'){
      this.phase='run'
      return
    }
    if(this.phase==='air'){
      this.opened=true
      return
    }
    const cue=this.timing
    if(!cue)return
    if(this.phase==='run'){
      if(cue.error<-.15)return this.stop('Early hurdle','Wait for the green band before you jump.')
      this.hurdleQuality=quality(cue.error)
    }else this.blockQuality=quality(cue.error)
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
        this.miss('Lost balance','Try a stronger block or open earlier.')
      }else if(this.done)this.v=this.vx=this.rotation=0
      return
    }
    if(this.phase==='air')return this.fly()
    const p=this.plan
    const over=this.t>=this.duration-1e-9
    if(this.phase==='run'){
      runPose(this,Math.min(this.t,this.duration))
      if(!over)return
      if(this.hurdleQuality==null)return this.stop('Missed the hurdle','Tap Hurdle in the green band.')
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
    this.blockQuality??=0
    const {vx,vy}=this.family
    const loss=.38*(1-this.hurdleQuality)+.62*(1-this.blockQuality)
    // One impulse at hand release. A weak block carries the gymnast
    // forward instead of up and leaves less time and momentum to turn.
    this.vx=vx+.32*loss
    this.v=vy-.88*loss-(this.salto?0:.66)+(1.35-this.tableHeight)*.8
    const speed=this.salto?this.family.spin:3.60+(this.entry.round?.16:0)
    this.spin=-speed*(this.flight.effort??1)*(1-.088*loss)
    this.origin={x:this.x,y:this.airY,v:this.v}
    const drop=this.airY-matHeight-1.01
    this.duration=(this.v+Math.sqrt(this.v**2+2*this.gravity*drop))/this.gravity
    this.peak=this.airY+.5*this.v**2/this.gravity
    if(this.entry.kas)this.requestTwist(1)
  }
  get heldShape(){return super.heldShape??(this.opened?null:this.flight.fold)}
  get motionShape(){return this.heldShape??'straight'}
  motionStep(step){
    const {clip,offset}=this.curve
    return step*(clip.frames-offset)/fps/foldTime
  }
  twistPreparation(){return .075}
  get followsPuckKeyDuringTwist(){return false}
  get requestedTwistShape(){return twistShape(this)}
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
    if(this.phase!=='air'||!held||held==='straight'||this.turns.length)return null
    const time=this.duration-this.t
    const speed=-this.spin,fast=speed*(1+reserve)/(reserve+this.inertia(poses[held]))
    const angle=-this.angle-(this.entry.round?tau:0)
    const flips=this.flight.fold?this.flight.flips:2
    // Forecast a symmetric opening. This cue never drives the athlete.
    return ((flips+1)*tau-.25-angle-speed*time)/(fast-speed)-foldTime*.5
  }
  fly(){
    const o=this.origin,t=this.t,prev=this.twist
    this.x=o.x+this.vx*t
    this.airY=o.y+o.v*t-.5*this.gravity*t*t
    this.v=o.v-this.gravity*t
    this.posture(dt)
    this.turnBody()
    this.flex=1-smooth(t/foldTime)
    this.rotation=this.rotationStep()
    this.advanceRotation(dt,prev)
    // Reach the feet into the travel direction, without changing the
    // flip angle or trajectory. Keep the trunk free to absorb impact.
    const clear=this.action==='straight'&&!this.turns.length&&!this.curve
    const aim=clear?smooth((t-this.duration+.20)/.17):0
    this.prepared+=clamp(aim-this.prepared,-dt/.065,dt/.09)
    if(this.prepared){
      const facing=Math.sign(Math.cos(this.yaw))
      const hip=8+facing*(this.salto?29:22)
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
    const shape=this.tuckTime>.12?'tuck':this.pikeTime>.12?'pike':'layout'
    this.result={flips,shape,twists:this.twist,tilt,duration:this.t,peak:this.peak}
    if(this.turns.length||this.twistRemainingAtLanding()>0)
      return this.miss('Twist unfinished','Turn earlier or try fewer twists.')
    if(this.blockQuality<.12)return this.miss('Missed the block','Tap Block as the marker enters the green band.')
    if(this.prepared<.2||this.action!=='straight'||this.pose.hip>55)
      return this.miss('Open earlier','Let go of your shape before touchdown.')
    if(!contact.feet||flips<Number(this.salto)||Math.abs(tilt)>32){
      const over=flips===this.flight.flips?tilt<0:flips>this.flight.flips
      return this.miss(over?'Over-rotated':'Under-rotated',
        over?'Open earlier to slow the flip.':'Aim for the middle of both bands or hold your shape longer.')
    }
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
  miss(message,hint){
    this.phase='miss'
    this.t=this.puckWeight=0
    this.support=''
    this.outcome={ok:false,message,hint}
    this.fall=new Fall(this,terrain(this.x))
  }
}

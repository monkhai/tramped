import {bodyMeter,standing} from '../flight.js'
import {Fall} from '../fall.js'
import {acceleration,runSpeed,blend} from '../dmt/approach.js'
import {smooth,clamp} from '../dmt/course.js'
import {footProfile,settleLanding,landingFor} from '../dmt/landing-motion.js'
import {start,gravity,seconds,pace,geometry,laneStride,plane,surface,trackEnd,matEnd,
  running,legsBetween,split,lunge,mix,rad,samplePose} from './motion.js'
import {beginLink,moveLink,beginPunch,movePunch,impulse,strike,labels,isLink,
  connectors,shapes,snapAt} from './connection.js'
import {beginSalto,moveSalto,addTwist,saltoName} from './salto.js'

export const controls=['Space',...Object.keys(connectors),...Object.keys(shapes),'ArrowUp']
export const windowX={early:-2.59,late:-.97}
const intent=key=>connectors[key]??shapes[key]
const terrain=hit=>({hit,top:surface,height:plane,low:0,stiffness:380,profile:()=>0,slope:()=>0})
const maxSkills=8
export class Pass{
  constructor(mode='hold',meter=bodyMeter()){
    this.mode=mode
    this.inertia=meter
    this.profile=footProfile(meter)
    this.tick=this.total=this.buffer=this.t=0
    this.gravity=gravity
    this.phase='ready'
    this.keys=new Set()
    this.inputs=[]
    this.history=[]
    this.count=0
    this.pose=standing
    this.x=start
    this.airY=surface+meter.sole(standing,0,0).height
    this.v=this.vx=this.rotation=this.angle=this.yaw=0
    this.dent=this.matDent=this.quality=this.lastSnap=0
    this.footfalls=this.halves=this.puckWeight=0
    this.legs=this.pending=this.stance=this.outcome=null
    this.type=this.support=''
  }
  get done(){
    if(!this.outcome)return false
    return this.fall?this.fall.settled||this.t>2.6:this.t>=this.landing.duration
  }
  get remaining(){
    return this.phase==='punch'?-this.t:(this.duration??0)-this.t
  }
  get next(){
    if(this.phase==='punch'&&this.commit)return this.commit
    if(this.count>=maxSkills)return null
    let want=this.pending
    if(!want&&this.mode==='hold'){
      for(const k of this.keys)if(connectors[k])want=connectors[k]
    }
    if(this.count===maxSkills-1&&isLink(want))return 'straight'
    return want
  }
  input(key,down){
    if(this.outcome||!controls.includes(key)||this.keys.has(key)===down)return
    this.inputs.push({tick:this.tick,key,down})
    if(down)this.keys.add(key)
    else this.keys.delete(key)
    if(this.phase==='ready'){
      if(key==='Space'&&down)this.phase='run'
      else if(down&&intent(key))this.pending=intent(key)
      return
    }
    if(this.phase==='run'){
      if(key==='Space'&&!down)this.hurdle()
      else if(down&&intent(key))this.pending=intent(key)
      return
    }
    if(!down){
      if(this.phase==='salto'&&shapes[key]===this.hold){
        this.hold=null
        for(const k of this.keys)if(shapes[k])this.hold=shapes[k]
        if(key!=='KeyF')this.hasOpened=true
      }
      return
    }
    if(this.phase==='salto'){
      if(key==='ArrowUp')return addTwist(this)
      if(shapes[key]){
        this.hasOpened=key!=='KeyF'
        this.hold=shapes[key]
        return
      }
    }
    if(this.count===maxSkills)return
    if(intent(key))this.pending=intent(key)
    if(this.phase==='hurdle'||(this.phase==='punch'&&this.commit))return
    const drive=this.mode==='hold'?key==='Space':!!intent(key)
    if(drive){
      this.lastPress=this.remaining
      this.quality=snapAt(this.remaining)
    }
  }
  hurdle(){
    if(this.x<windowX.early)return this.fail('Early release','Let the marker reach the band.')
    if(this.x>windowX.late)return this.fail('Late release','Release Space inside the band.')
    this.releaseTick=this.tick
    this.runOrigin={x:this.x,y:this.airY,legs:this.legs,pose:this.pose}
    this.phase='hurdle'
    this.t=0
    this.duration=.235
    this.vx*=.936
    this.hurdleHeight=samplePose(this.inertia,'roundoff',0).body.height
  }
  advance(elapsed,onTick){
    if(this.phase==='ready'||this.done)return
    this.buffer+=pace*elapsed
    while(this.buffer+1e-10>=seconds&&!this.done){
      this.buffer-=seconds
      this.step()
      onTick?.(this)
    }
  }
  step(){
    if(this.done||this.phase==='ready')return
    this.total=++this.tick*seconds
    this.t+=seconds
    if(this.fall){
      this.fall.advance(seconds)
      return
    }
    if(this.phase==='landed'){
      settleLanding(this,seconds)
      if(this.landing.lost&&this.t>=this.landing.compression){
        this.rotation=-this.vx/this.landing.low
        this.stance=null
        this.matDent=0
        this.fail('Lost balance','Open with your feet farther ahead.')
      }else if(this.done)this.v=this.vx=this.rotation=0
      return
    }
    if(this.phase==='run'){
      this.vx=Math.min(runSpeed,this.vx+acceleration*seconds)
      this.x+=this.vx*seconds
      this.legs=laneStride(this.x,this.t)
      this.pose=running(this.t)
      const body=geometry(this.inertia,this.pose,0,0,this.legs)
      this.airY=surface+Math.max(body.height,this.legs.hipHeight+body.cy)
      if(this.x>windowX.late)this.fail('Late release','Release Space inside the band.')
      return
    }
    const u=clamp(this.t/this.duration)
    const over=this.t>=this.duration-1e-8
    if(this.phase==='hurdle'){
      const a=this.runOrigin
      this.x=a.x+this.vx*this.t
      this.legs=legsBetween(a.legs,split,smooth(u))
      this.pose=blend(a.pose,lunge,smooth(u))
      this.angle=-13*rad*smooth(u)
      const b=geometry(this.inertia,this.pose,0,this.angle,this.legs)
      const h=mix(a.y-surface,this.hurdleHeight,u)+.36*u*(1-u)
      this.airY=surface+Math.max(h,b.low)
      if(over){
        this.count=1
        this.type='roundoff'
        beginLink(this,'roundoff')
      }
      return
    }
    if(this.phase==='link'){
      moveLink(this)
      if(over)this.touch(strike(this),labels[this.type])
      return
    }
    if(this.phase==='punch'){
      if(!this.commit&&u>=.5-1e-8){
        this.commit=this.next
        if(!this.commit)return this.stop()
        this.pending=null
        this.lastSnap=this.quality
        const hit=this.history.at(-1)
        hit.snap=this.quality
        hit.timing=this.lastPress
      }
      movePunch(this)
      if(over){
        const outgoing=impulse(this)
        this.count++
        this.type=this.commit
        this.vx=outgoing.vx
        this.quality=0
        this.lastPress=null
        if(isLink(this.type))beginLink(this,this.type)
        else beginSalto(this,outgoing)
      }
      return
    }
    if(this.phase==='salto'){
      const hit=moveSalto(this)
      if(!hit)return
      if(hit.reason){
        const hint=hit.reason==='Twist earlier'?'Start the arm pull sooner or use fewer half turns.':
          this.halves%2&&this.count<maxSkills?'Tap ↑ twice to face back down the track.':
          hit.reason==='Under-rotated'?'Keep the shape closed a little longer.':
          'Open a little sooner before touchdown.'
        return this.fail(hit.reason,hint)
      }
      this.impact={pose:this.pose,angle:this.angle,tilt:hit.tilt,spin:this.rotation,
        vx:this.vx,v:this.v,yaw:this.yaw}
      const plan=landingFor(this)
      const name=saltoName(this,hit.turns)
      if(this.count<maxSkills)return this.touch(plan.support,name)
      this.finish(plan,name)
    }
  }
  touch(plant,name){
    if(plant>trackEnd)return this.fail('Out of track','Try a shorter run-up or fewer whips.')
    if(plant<0)return this.fail('Short round-off','Release Space a little later.')
    this.history.push({name,type:this.type,plant,duration:this.duration,tick:this.tick,vx:this.vx,turns:this.halves})
    beginPunch(this,plant)
  }
  finish(plan,name){
    this.history.push({name,type:this.type,plant:plan.support,tick:this.tick,vx:this.vx,turns:this.halves})
    const short=plan.support<trackEnd
    const out=plan.support>matEnd||plan.rest.base>matEnd||plan.rest.base<trackEnd
    const ok=!(short||out||plan.lost)
    const count=plan.steps.length
    const message=short?'Short of the mat':out?'Outside the mat':plan.lost?'Lost balance':
      count?count+' step'+(count===1?'':'s')+(plan.travel*plan.facing>0?' forward':' back'):'Stuck it'
    this.outcome={ok,message,hint:short?'Carry more speed into the set.':out?'Reduce the run-up.':''}
    this.phase='landed'
    this.t=0
    this.support='feet'
    this.landing=plan
    this.landingX=this.x
    this.matX=this.plant=plan.support
    this.legs=null
    this.puckWeight=0
  }
  stop(){
    // The gymnast can run out of a connection. Absorb the remaining
    // energy with the recovery used on the mat if a balance is possible.
    this.angle=-this.incoming.pitch*rad
    this.impact={pose:this.pose,angle:this.angle,tilt:-this.incoming.pitch,
      spin:this.rotation,vx:this.vx,v:-this.incoming.down,yaw:this.yaw}
    const plan=landingFor(this)
    if(plan.lost)return this.fail('No connection','Choose your next skill before your feet land.')
    this.phase='landed'
    this.landing=plan
    this.matX=plan.support
    this.landingX=this.x
    this.dent=this.t=0
    this.outcome={ok:false,message:'No connection',hint:'Choose a skill before touchdown.'}
  }
  fail(message,hint){
    this.outcome={ok:false,message,hint}
    this.phase='miss'
    this.t=this.dent=this.puckWeight=0
    this.support=''
    this.legs=null
    this.fall=new Fall(this,terrain(this.x))
  }
}

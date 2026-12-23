import {SpringFlight,maxStats,highBounceLaunch} from '../spring-flight.js'
import {spinRates,loadedRates,shapeTime,openingTime,wrapTime,takeoffSet,kickRate,kickCue} from './rotation.js'
import {footProfile,brace,matReach,landingFor,settleLanding} from './landing-motion.js'
import {releaseTick,blendTime} from '../release-flight.js'
import {standing,poses,signed,bodyMeter} from '../flight.js'
import {standingPlane} from '../spring-bed.js'
import {Fall} from '../fall.js'
import {MiniBed,block,transfer,contactPlane,displacement,ringTime,reboundFor} from './rebound.js'
import {tunedBed,flatTension,flatPose,flatLevel,returnPose,prepareReturn,rollingSole} from './flat-bed.js'
import {start,barHeight,flatHeight,matHeight,bed,end,corner,floor,along,region,mountArea,returnArea,zone,clamp,smooth} from './course.js'
import {runSpeed,acceleration,launchHeight,hurdleSpeed,hurdleCarry,plantPose,releaseWindow,blend,drive,hurdlePose} from './approach.js'

const rad=Math.PI/180
const setupTime=.23
const shapeKeys={KeyS:'tuck',KeyD:'pike',KeyF:'straight'}
const bend={...standing,hip:20,knee:48,ankle:-23,lean:10,lumbar:6,neck:-12,shoulder:74,spread:8,elbow:9}
const blockBend={...bend,hip:18,knee:29,ankle:0,lean:4,lumbar:2,neck:-5,shoulder:151,elbow:3}
const centerHeight=1.19764
const planar=(x,hit)=>x>=0&&x<=end?Math.exp(-3*(x-hit)**2):0
export const missTerrain=hit=>({
  hit,top:flatHeight,height:floor,low:-.39,stiffness:380,
  profile:x=>Math.min(planar(x,hit),(bed(x)-barHeight)/.39),
  slope:x=>x>0&&x<corner?.25/corner:0
})
// Probe the posed skeleton over the piecewise floor. A fingertip, knee
// or head can be on a different part of the course from the socks.
const bodyPoints=[['hip',.116],['lumbar',.105],['middle',.117],['chest',.132],['head',.113]]
const armLegPoints=[['elbow',.042],['wrist',.030],['hand',.055],['knee',.058]]
function support(g){
  return g.inertia.sole(g.pose,g.yaw,g.angle,(rig,center,sole)=>{
    let hit={...sole,feet:true}
    let top=floor(g.x+hit.dx)+hit.height
    const test=(joints,points)=>{
      for(const [name,radius] of points){
        const m=joints[name].matrixWorld.elements
        const dx=m[12]-center.x,height=center.y-m[13]+radius
        const contact=floor(g.x+dx)+height
        if(contact>top){
          hit={dx,height,feet:false}
          top=contact
        }
      }
    }
    test(rig.joints,bodyPoints)
    for(const side of rig.sides)test(side,armLegPoints)
    return hit
  })
}
export class Pass extends SpringFlight{
  constructor(options={},meter=bodyMeter(),clips){
    // Run the whole Worlds pass in real time, including the runway.
    if(options.flatBed==='worlds')options={speed:1,...options}
    super({...maxStats,unload:true,...options,auto:false,recover:false,progressive:false},meter,clips)
  }
  createDynamics(){return new MiniBed()}
  reset(){
    super.reset()
    this.x=start
    this.airY=launchHeight
    this.h=this.peak=this.depth=this.v=this.vx=0
    this.pose=this.basePose=standing
    this.leg=''
    this.nextLeg=''
    this.inputs=[]
    this.recording=true
    this.steps=[]
    this.contacts=[]
    this.plant=this.ring=this.matDent=this.maxDepth=0
    this.flatStroke=false
    this.footLevel=0
    this.blockAngle=0
    this.fromBottom=null
    this.impact=null
    this.footAnchor=0
    this.outcome=null
    this.releaseX=null
    this.reminder=null
    this.footfalls=this.matX=0
    this.stance=null
    this.prepared=0
    this.profile=footProfile(this.inertia)
    this.landing=null
    this.setup=null
    this.hurdleFoot=this.inertia.sole(plantPose,0,0)
    this.window=releaseWindow(this.hurdleFoot,this.gravity)
  }
  get bodyHeight(){
    return this.phase==='air'?standingPlane+this.airY-this.destination-centerHeight:super.bodyHeight
  }
  get destination(){return this.leg==='Dismount'?matHeight:flatHeight}
  get worlds(){return this.settings.flatBed==='worlds'}
  // Show the release before the feet arrive. Only the next bed can use
  // the saved charge. A held fold or a missed landing still costs the pass.
  get settingUp(){
    if(!this.worlds||this.entry)return false
    if(this.phase==='air')return this.leg!=='Dismount'&&this.duration-this.t<=setupTime
    if(this.phase!=='hurdle')return false
    const x=this.x+this.vx*setupTime+this.hurdleFoot.dx
    return x>0&&this.airY+(this.v-.5*this.gravity*setupTime)*setupTime<=bed(x)+this.hurdleFoot.height
  }
  // The constrained body moves smoothly through the turning point even
  // when individual spring nodes oscillate. Roll onto the toes as it rises.
  get extension(){
    if(!this.worlds)return
    if(this.phase!=='bed'||this.v<=0)return 0
    const stroke=Math.max(.01,contactPlane-this.contactLow)
    return 1-clamp((contactPlane-this.bodyHeight)/stroke)**2
  }
  get ended(){return this.phase==='miss'||this.phase==='landed'}
  get entry(){return !!this.settings.spotter&&!this.count}
  get canCharge(){
    if(!this.worlds)return true
    if(this.phase==='ready'||this.ended||this.entry||this.setup?.flip)return false
    if(this.phase==='bed')return !this.queuedFlip
    return this.phase!=='air'||this.leg!=='Dismount'||!this.flipped&&this.v>0
  }
  get stage(){return this.phase==='hurdle'||this.phase==='run'?this.phase:super.stage}
  contact(){
    if(this.phase!=='ready')return
    this.phase='run'
    this.t=0
    this.status='run'
  }
  // Immutable input history lets the shared input clock rewind a late
  // keyup without mutating the history attached to the previous frame.
  record(event){
    if(this.recording&&!this.ended)
      this.inputs=[...this.inputs,{at:Math.round(this.total/releaseTick),...event}]
  }
  clearKeys(){
    // Losing focus cancels a charge. Releasing an arrow would start a flip.
    if(this.keys.size||this.setup)this.record({cancel:true})
    this.setup=null
    super.clearKeys()
  }
  press(key){
    if(this.ended&&key!=='KeyR')return
    if(this.worlds){
      if(this.phase==='ready'&&key!=='Space'&&key!=='KeyR')return
      if(this.phase==='run'&&shapeKeys[key])return
      if((key==='ArrowLeft'||key==='ArrowRight')&&!this.canCharge)return
    }
    if(this.entry||this.leg==='Entry'&&this.phase==='air'&&!this.settingUp){
      // Charge the spotter while the straight entry is descending.
      if(key==='ArrowUp'||!this.count&&key.startsWith('Arrow'))return
    }
    if(this.worlds&&key==='ArrowUp'&&this.phase!=='air'&&this.phase!=='bed'&&!this.settingUp)return
    if(!this.keys.has(key)){
      this.record({key,down:true})
      if(shapeKeys[key]&&this.settingUp)this.setup={...this.setup,[key]:true}
    }
    super.press(key)
  }
  get heldShape(){
    if(this.leg==='Entry'&&this.phase==='air')return undefined
    if(this.setup){
      for(const key in shapeKeys)if(!this.setup[key]&&this.keys.has(key))return shapeKeys[key]
      return undefined
    }
    return super.heldShape
  }
  // The dismount hand has to leave the twist pad and set the next
  // direction in a single descent. Give it a shorter charge than the run.
  advanceCharge(dt){
    if(!this.worlds||this.leg!=='Mount')return super.advanceCharge(dt)
    if(this.total-this.chargeStarted>dt+1e-9)this.charge=Math.min(1,this.charge+dt/.33)
  }
  commitFlip(request){
    if(request&&this.settingUp){
      if(!this.setup?.flip)this.setup={...this.setup,flip:request}
      return
    }
    if(this.leg==='Entry'&&this.phase==='air')return
    if(request&&!this.flipped&&!this.queuedFlip){
      if(this.worlds&&this.phase==='bed'){
        this.load=(1-this.extension)*smooth((Math.abs(request)-.72)/.28)
      }
      const early=this.phase==='run'||this.phase==='hurdle'
      if(early||this.stage==='fall'){
        const message=early?'Early release · wait for bed contact':'Release on the bed or on the rise'
        this.reminder={message,until:this.total+.86}
      }
    }
    super.commitFlip(request)
  }
  release(key){
    if(!this.keys.has(key))return
    this.record({key,down:false})
    super.release(key)
    if(key!=='Space'||this.phase!=='run')return
    this.releaseX=this.x
    this.phase=this.status='hurdle'
    this.vx*=hurdleCarry
    this.v=hurdleSpeed
    this.airY=launchHeight
    this.pose=drive
    this.t=0
  }
  resetShapes(){
    super.resetShapes()
    this.load=0
    this.lineRate=0
    this.halves=[]
    this.rates=spinRates(this.inertia,this.worlds)
    // The second flight starts higher relative to its landing surface.
    if(this.worlds)this.rates={...this.rates,neutral:this.count ? .668 : .72}
    this.momentum=0
    this.spinForm='neutral'
    this.gainFrom=this.gain=this.rates.neutral
  }
  launchRotation(){
    super.launchRotation()
    this.momentum=this.spin
    if(this.worlds&&this.powered)this.rates=loadedRates(this.rates,this.inertia,this.load,this.leg==='Dismount')
  }
  // Once a turn is braking, link a new ramp instead of rewriting the
  // previous half turn at cruise speed. Preserve both taps on the bed.
  get extendThroughBraking(){return !this.worlds}
  requestTwist(){
    // A half-out still in progress owns the twist button. Only queue
    // a fresh half-in in the last 80 ms before the next contact.
    if(this.settingUp&&(this.phase!=='air'||this.duration-this.t<=.08)){
      this.setup={...this.setup,halves:(this.setup?.halves??0)+1}
      return true
    }
    const previous=this.turns.at(-1)
    const accepted=super.requestTwist()
    const turn=this.turns.at(-1)
    if(this.worlds&&turn&&turn!==previous){
      // A full-in can finish just beyond the first somersault. Keep the
      // hold cue through the whole turn, including a linked second tap.
      turn.entryTwist=previous?.entryTwist??(this.t<.65&&Math.abs(this.angle-this.startAngle)<2*Math.PI)
    }
    return accepted
  }
  advanceYaw(){
    super.advanceYaw()
    // Mark the midpoint of each half turn against the actual roll. Keep
    // prior input-clock and replay snapshots immutable.
    if(this.worlds&&this.twist>=this.halves.length*.5+.25){
      const at=Math.abs(this.angle-this.startAngle)/(2*Math.PI)
      this.halves=[...this.halves,{at,shape:this.twistShape}]
    }
  }
  result(to,reason){
    const result=super.result(to,reason)
    if(!this.worlds)return result
    // A later pike cannot turn a bent-knee entry into a full-in pike.
    const puck=this.halves.filter(h=>h.shape==='puck')
    const shape=puck.length>=2||puck.length&&result.shape==='pike'?'puck':result.shape
    return Object.freeze({...result,shape,halves:this.halves})
  }
  twistTiming(){
    const timing=super.twistTiming()
    if(!this.worlds)return timing
    const cruise=timing.cruise*1.5
    return {cruise,ramp:cruise*.26,reach:cruise*.26}
  }
  twistPreparation(shape){
    if(!this.worlds)return super.twistPreparation(shape)
    // Opening the pike just before tapping Up already did some of the
    // preparation. Keep the hip travel and the twist on one clock.
    if(this.lineRate&&this.activeShape==='pike'&&this.nextShape==='open')
      return Math.max(releaseTick,wrapTime*(1-this.blendElapsed/blendTime))
    // One tick after a completed half, the athlete is still wrapped.
    // Only pay for the part of the recovery that has actually happened.
    if(this.activeShape==='twist'&&this.twistShape===shape){
      const travel=super.twistPreparation(shape)/blendTime
      const arms=shape==='straight'?1-this.armFold:0
      return Math.max(releaseTick,wrapTime*Math.max(travel,arms))
    }
    return wrapTime
  }
  shapeStep(dt){
    if(!this.worlds||this.turns.length)return dt
    // A short tap still finishes its fold before it opens. Letting go
    // mid-fold must not accelerate the remaining joint travel.
    const folding=this.activeShape!==this.nextShape&&this.activeShape!=='twist'
    const form=folding&&!this.heldShape?this.nextShape:this.impulseShape
    return dt*blendTime/shapeTime(form)
  }
  takeoffAge(target,dt){
    const age=super.takeoffAge(target,dt)
    // The first six frames of the takeoff clips hold the pose which the
    // block has already reached. Spend that time on the moving joints.
    return this.worlds?age+.1:age
  }
  motionStep(dt){return super.motionStep(this.shapeStep(dt))}
  // Double Mini changes the rate of a single impulse instead of adding kicks.
  changeSpin(){}
  updateShape(dt){
    const desired=this.impulseShape
    if(desired!=='open'&&desired!=='twist')this.lineRate=0
    else if(this.activeShape===this.nextShape&&!this.lineRate){
      const line=kickRate(this)
      if(line){
        // Build the kick by holding the fold. A brief tap still opens
        // at the ordinary rate, even with a fully charged takeoff.
        const held=this.activeShape==='pike'?this.pikeTime:this.tuckTime
        if(held>.1)this.lineRate=this.rates.open+(line-this.rates.open)*smooth((held-.1)/.3)
      }
    }
    super.updateShape(this.shapeStep(dt))
    // An interrupted pike still gets its full joint path. In Worlds its
    // speed follows that path too. Keep the original timing for practice.
    const spin=this.worlds?this:this.spinBlend
    let form=spin.nextShape
    // An empty shape tap before the arrow release cannot brake a flip
    // that hasn't started. Neutral still gives the basic single.
    if(form==='open'&&(!this.flipped||this.spinForm==='neutral'))form='neutral'
    const turn=this.turns[0]
    if(form==='twist'&&turn?.shape==='puck')form='puck'
    if(form!==this.spinForm){
      this.gainFrom=this.gain
      this.spinForm=form
    }
    // A fresh tap can interrupt the recovery from a previous turn before
    // the shape name changes. Track the visible arm/hip preparation too.
    let u=1
    if(this.preparing)u=smooth(1+(this.t-turn.start)/turn.delay)
    else if(spin.activeShape!==spin.nextShape)u=smooth(1-(blendTime-spin.blendElapsed)/spin.motionDuration)
    const rate=this.lineRate||this.rates[form]
    this.gain=this.gainFrom+(rate-this.gainFrom)*u
  }
  posture(dt){
    super.posture(dt)
    if(this.worlds&&this.v>0)takeoffSet(this)
    if(this.leg==='Dismount'&&this.v<0)brace(this,dt)
    else if(this.worlds&&this.v<0)prepareReturn(this,dt)
  }
  wrapArms(pull,lead){
    // The last few degrees of arm recovery overlap the reach for the
    // next bed. Keep that reach in the pose without baking it into the clip.
    super.wrapArms(pull,lead,this.worlds?this.pose:this.basePose)
  }
  rotationStep(dt){
    this.spin=this.momentum
    this.momentum=super.rotationStep(dt)
    if(this.lineRate)return this.momentum*(this.gain+(this.rates.open-this.gain)*this.prepared)
    return this.momentum*this.gain
  }
  get openNow(){return this.openingCue?.open??false}
  get openingCue(){
    if(this.phase!=='air'||!this.spin||!this.heldShape||this.turns.length)return
    // The first few ticks of a fold still have the takeoff speed. A
    // projection from that rate can flash a false single opening cue.
    if(this.worlds&&this.activeShape!==this.heldShape)return
    const line=kickRate(this)
    if(line)return kickCue(this,line)
    // Project a short human response and the mean rate of the symmetric
    // opening blend. This is a cue only. It never alters angular velocity.
    const remaining=Math.max(0,this.duration-this.t)
    const speed=Math.abs(this.spin),slow=Math.abs(this.momentum)*this.rates.open
    const turn=2*Math.PI,progress=this.openingProgress
    // The last turn at full speed may require staying folded into the mat.
    // Leave time for a complete opening and a short feet-first approach.
    const open=this.worlds?openingTime:blendTime
    const braking=this.worlds?(speed-slow)*(.5*open+.06):0
    const goal=Math.max(1,Math.floor((progress+speed*remaining-braking+10*rad)/turn))
    const reaction=this.worlds ? .17*this.timeScale : .105
    const fast=Math.min(remaining,reaction+open*.5)
    return {goal,open:remaining<.15||progress+speed*fast+slow*(remaining-fast)>=goal*turn}
  }
  step(dt=releaseTick){
    if(this.ended){
      this.total+=dt
      this.t+=dt
      if(this.fall)this.fall.advance(dt)
      else if(this.t<=this.landing.duration+dt){
        settleLanding(this,dt)
        if(!this.outcome.ok&&this.t>=this.landing.compression){
          // Both feet have loaded. A failed recovery now tips around them
          // with the velocity left over after braking, even on a back step.
          this.rotation=this.spin=-this.vx/this.landing.low
          this.phase=this.status='miss'
          this.stance=null
          this.matDent=0
          this.fall=new Fall(this,missTerrain(end))
        }else if(this.t>=this.landing.duration){
          this.spin=this.rotation=this.v=this.vx=0
        }
      }
      return
    }
    if(this.phase==='ready')return
    if(this.phase==='run'||this.phase==='hurdle'){
      this.total+=dt
      this.t+=dt
      if(this.hand)this.advanceCharge(dt)
      if(this.phase==='run'){
        this.vx=Math.min(runSpeed,this.vx+acceleration*dt)
        this.x+=this.vx*dt
        this.pose=blend(standing,drive,smooth(this.t/.28))
        if(this.x>=-.28)this.crash('Runway ended')
      }else{
        this.pose=hurdlePose(this.t)
        this.v-=this.gravity*dt
        this.x+=this.vx*dt
        this.airY+=this.v*dt
        if(this.v<0||this.x>=0)this.intersect()
      }
      return
    }
    super.step(dt)
  }
  intersect(){
    if(this.airY>flatHeight+1.35)return
    const foot=support(this)
    const x=this.x+foot.dx
    const floorY=floor(x)
    this.clearance=this.airY-foot.height-floorY
    if(this.clearance>0)return
    const hit=region(x)
    if(this.phase==='hurdle'){
      // A foot below the leading edge cannot be lifted onto the webbing.
      if(this.v>=0||!mountArea(x)||this.clearance<-.065){
        return this.crash(this.releaseX<this.window.early?'Hurdle too early':'Hurdle too late')
      }
    }else if(this.leg==='Dismount'){
      if(hit!=='mat')return this.crash(hit==='beyond'?'Beyond the mat':'Short of the mat')
    }else if(!returnArea(x)){
      return this.crash('Missed the flat bed')
    }
    if(!foot.feet)return this.crash('Rotation unfinished')
    this.plant=x
    this.jointAngle=this.angle
    this.incomingVX=this.vx
    this.incomingSpin=this.spin
    this.impact={x,y:floorY,v:this.v,vx:this.vx,spin:this.spin,tilt:signed(this.angle)/rad,
      time:this.total,offset:foot.dx,pose:this.pose,angle:this.angle,yaw:this.yaw}
    // Hand the instant of contact to the same feet, shape and twist check.
    const initial=this.phase==='hurdle'
    this.phase='air'
    this.status='compression'
    this.candidate=null
    this.airY=floorY+foot.height
    super.touchdown()
    if(this.phase==='miss')return
    if(this.support!=='feet')return this.crash('Feet first')
    if(!initial){
      this.steps=[...this.steps,{...this.pendingLanding,leg:this.leg,x,tilt:this.impact.tilt}]
      if(this.leg==='Dismount')return this.finish()
    }
    this.nextLeg=initial?(this.entry?'Entry':'Mount'):this.leg==='Entry'?'Spotter':'Dismount'
    if(this.setup){
      const {flip,halves}=this.setup
      this.setup=null
      if(flip)this.commitFlip(flip)
      if(halves)this.twistGoal+=halves/2
    }
    if(initial)this.v=block(this.incomingVX,this.v,reboundFor(this.worlds).redirect)
    this.entrySpeed=this.v
    this.impactEnergy=.5*this.v**2
    const dismount=this.nextLeg==='Dismount'&&tunedBed(this.settings.flatBed)
    // The spotter also plants on the flat sheet, but still needs the
    // firmer vertical bounce that sets up a second landing on that sheet.
    this.flatStroke=dismount||this.worlds&&this.nextLeg==='Spotter'
    if(dismount)this.dynamics.grid.springScale=flatTension(x,this.settings.flatBed)
    if(this.worlds&&this.flatStroke)this.footAnchor=this.x+rollingSole(this).dx
    this.prepared=0
    this.blockAngle=0
    this.footLevel=0
    this.dynamics.plant(x,this.v)
    this.touching=true
    this.ring=0
    this.contactLow=this.contactHeight=contactPlane
    this.vx=0
    this.touch=this.pose
    this.depth=0
    // The first push belongs to the run. Space powers subsequent contacts
    // exactly as in the main game. Without it the bed returns stored energy.
    if(initial)this.power()
  }
  power(){
    // The athlete presses down to load the mesh. Once the net is already
    // rising a new press must not brake or reverse that rebound.
    if(this.v<0)super.power()
  }
  observe(){
    if(!this.worlds||this.phase!=='bed')return super.observe()
    // A DMT plant already locks both feet. Respond to the first upward
    // velocity and release at the first unloaded step near rest. Ignore
    // isolated gaps between spring nodes while the bed is still loaded.
    if(this.v<=0||(!this.touching&&this.bodyHeight<contactPlane-.04))return
    super.observe(1)
  }
  // The parent calls bedPose before integration. On DMT compression is
  // based on the live sheet depth, available after the load step below.
  bedPose(){}
  contactPose(){
    if(this.flatStroke){
      this.basePose=this.pose=flatPose(this)
      return
    }
    const u=clamp(this.maxDepth/(this.count?.34:.36))
    if(this.status==='compression'){
      this.pose=blend(this.touch,this.count?bend:blockBend,smooth(u))
    }else{
      this.fromBottom??=this.pose
      const progress=1-this.depth/Math.max(.01,this.maxDepth)
      this.pose=blend(this.fromBottom,poses.takeoff,this.extension??smooth(progress))
    }
    this.basePose=this.pose
  }
  integrate(dt){
    if(this.phase==='bed'){
      this.touching=this.dynamics.load(dt,this.status==='rebound')
      this.v=this.dynamics.athlete.vel[1]
      const sheet=displacement(this.surface,along(this.plant),0)
      const hull=this.bodyHeight-contactPlane
      this.footLevel=this.flatStroke?flatLevel(hull,sheet,this.worlds):sheet
      this.depth=Math.max(0,-this.footLevel)
      this.maxDepth=Math.max(this.depth,this.maxDepth||0)
      this.contactLow=Math.min(this.contactLow,this.bodyHeight)
      if(this.worlds&&this.armed){
        // The net arrests the feet first. The hips pass over that support
        // as the normal velocity reverses. Build the open-body rotation
        // here so there is no instant spin-up when the toes leave the bed.
        const drive=smooth((this.v/Math.max(1,-this.entrySpeed)+.4)/.95)
        this.blockAngle+=this.armed*this.fullSpin*this.rates.neutral*drive*dt
      }
      this.angle=this.impact.angle-signed(this.impact.angle)*.82*smooth(this.t/.155)+this.blockAngle
      this.jointAngle=this.angle
      this.contactPose()
      if(this.worlds)takeoffSet(this)
      const rolling=this.flatStroke&&this.worlds
      const sole=rolling?rollingSole(this):this.sole
      this.x=(rolling?this.footAnchor:this.plant)-sole.dx
      // The sheet overshoots its rest height. Keep moving with it, then
      // follow the unloaded athlete while the contact filter confirms lift.
      let rise=this.footLevel
      if(this.status==='rebound'){
        if(this.worlds&&!this.flatStroke)rise=hull
        else if(!this.touching)rise=Math.max(this.footLevel,hull)
      }
      this.airY=bed(this.plant)+rise+sole.height
      if(this.t>.40)return this.crash('Rebound stalled')
      return
    }
    if(this.phase!=='air')return
    if(this.ring>0){
      this.dynamics.relax(dt,this.ring)
      this.ring=Math.max(0,this.ring-dt)
    }
    const a=this.dynamics.fly(dt,this.x,this.airY,this.vx,this.v,this.spin)
    this.x=a.pos[0]
    this.airY=a.pos[1]
    this.v=a.vel[1]
    this.vx=a.vel[0]
    this.rotation=this.spin=a.omega[2]
    this.angle+=this.rotation*dt
    this.h=Math.max(0,this.airY-centerHeight-this.takeoffY)
    this.peak=Math.max(this.peak,this.h)
    this.clearance=this.airY-centerHeight-this.destination
    if(this.v<0)this.intersect()
  }
  travelSpeed(){return this.exit.vx}
  takeoff(){
    const {x,tilt,vx,spin}=this.impact
    const y=this.bodyHeight-contactPlane
    // Use High Bounce energy accounting, including the tuck opening bonus.
    // The compact bed dissipates more work and gives a shorter stroke.
    const launch=highBounceLaunch(this.v,y,this.impactEnergy/this.gravity,
      this.pushWork,this.tuckExtension,this.gravity)
    const response=reboundFor(this.worlds)
    const retained=launch*(this.count?response.returnRetention:response.mountRetention)
    this.exit=transfer(this.nextLeg,x,vx,tilt,spin,retained,this.settings.strictness,
      response.projection,this.worlds?this.x-x:0)
    this.v=this.exit.v
    this.leg=this.nextLeg
    this.takeoffY=bed(x)
    this.contacts=[...this.contacts,{...this.impact,leg:this.leg,depth:this.maxDepth,
      duration:this.t,launch:this.v,travel:this.exit.vx,power:this.powered}]
    this.maxDepth=0
    this.fromBottom=null
    this.ring=ringTime
    this.depth=0
    this.touching=false
    super.takeoff()
    // Count the turn earned on the bed as part of the same skill.
    if(this.worlds)this.startAngle-=this.blockAngle
    // Forecast the cues from an open arrival. The shoulders and hips
    // sit lower than on takeoff. Only intersect() ends a flight.
    const height=this.worlds?this.inertia.sole(this.leg==='Dismount'?matReach(this.vx):returnPose(this),0,0).height:centerHeight
    this.duration=(this.v+Math.sqrt(this.v**2+2*this.gravity*(this.airY-height-this.destination)))/this.gravity
  }
  finish(){
    const plan=this.landing=landingFor(this)
    const landing=this.pendingLanding
    this.pendingLanding=null
    this.phase=this.status='landed'
    this.t=0
    this.rotation=this.spin=this.impact.spin
    this.matX=plan.support
    const off=!zone(plan.rest.base)
    if(plan.lost||off){
      const reason=off?'No room to step':'Lost balance'
      this.lastLanding={...landing,ok:false,reason}
      this.notice=reason
      this.outcome={ok:false,message:reason,leg:this.leg,readyAt:plan.compression+.36}
      return
    }
    this.lastLanding=landing
    const count=plan.steps.length
    const direction=plan.travel*plan.facing>0?'forward':'back'
    const message=count?count+(count===1?' step ':' steps ')+direction:'Stuck it'
    this.outcome={ok:true,zone:zone(this.plant),message,count,travel:plan.travel,
      tilt:this.impact.tilt,spin:this.impact.spin,readyAt:plan.close+.1}
  }
  crash(reason){
    if(reason==='Open the pike before landing flat')reason='Feet first'
    this.lastLanding=this.result('feet',reason)
    this.outcome={ok:false,message:reason,leg:this.leg,angle:(this.angle-this.startAngle)/rad}
    this.phase=this.status='miss'
    this.notice=reason
    this.t=0
    this.fall=new Fall(this,missTerrain(clamp(this.x,0,end)))
    this.turns=[]
  }
}

// The lab is opt-in. Null runs regular High Bounce. Timing keeps that
// controller's somersaults, with the same takeoff and twist as Tuned.
// Straight uses the regular controller with a single adjusted layout impulse.
import {PlayableSpring} from './visuals/spring-frame.js'
import {poses} from './flight.js'
import {blendTime,boost,releaseTick} from './release-flight.js'
import {impulseRate} from './timed-flight.js'

const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x))
const smooth=x=>{const u=clamp(x);return u*u*(3-2*u)}
const mix=(a,b,t)=>a+(b-a)*t
const degrees=180/Math.PI
// Preserve the menu's relative Flip and Twist stats. The lab's absolute
// speeds refer to the release controller at maximum stats.
const fullImpulse=.35*(6.8+7.7)
const fullTwists=(390+1010)/360
const ms=t=>Math.round(t*1000)
const round=v=>Math.round(v*100)/100

// Slider values are also the units used in shared links and saved runs.
export const controls={
  build:{label:'Height build',min:40,max:110,step:5,value:70,unit:'%',help:'Work per bounce while building height.'},
  window:{label:'Release window',min:50,max:260,step:10,value:140,unit:' ms',help:'Full-power time around the bottom of the bed. Power fades on either side.'},
  carry:{label:'Rotation carry',min:0,max:25,step:1,value:12,unit:'%',help:'How much a clean landing can add to the next flip in the same direction.'},
  layout:{label:'Layout',min:310,max:580,step:5,value:450,unit:'°/s',help:'Straight somersault speed at full power before carry.'},
  pike:{label:'Pike',min:1,max:2.1,step:.05,value:1.55,unit:'×',help:'Pike speed relative to layout.'},
  tuck:{label:'Tuck',min:1,max:2.4,step:.05,value:1.8,unit:'×',help:'Tuck speed relative to layout.'},
  fold:{label:'Fold speed',min:.6,max:1.7,step:.05,value:1,unit:'×',help:'How quickly the hips and knees close into pike or tuck.'},
  twist:{label:'Twist',min:1,max:4,step:.05,value:2.45,unit:' turns/s',help:'Twist speed in a straight wrap at full height.'}
}
// A separate comparison against Free Play. The two controls affect
// only the extra spin earned by completing a layout from open.
export const straightControls={
  fullAt:{label:'Full boost at',min:0,max:100,step:5,value:60,unit:'%',help:'Arrow charge needed for the full layout boost. Zero keeps the boost fixed.'},
  straightSpeed:{label:'Full speed',min:80,max:105,step:1,value:100,unit:'%',help:'Straight flip speed at full charge, relative to Free Play.'}
}
const initial=ranges=>Object.freeze(Object.fromEntries(Object.entries(ranges).map(([k,c])=>[k,c.value])))
export const defaults=initial(controls)
export const straightDefaults=initial(straightControls)

// Scale the bonus, never the arrow itself. At full charge the total
// speed is one arrow plus one layout bonus. 100% keeps both exact.
function straightScale(charge,{fullAt,straightSpeed}){
  const fraction=fullAt?clamp(charge/fullAt):1
  return fraction*(1+(straightSpeed/100-1)*(1+boost.straight)/boost.straight)
}
export function straightRates({charge,base,bonus},tune){
  return [base+bonus,base+bonus*straightScale(charge,tune)].map(v=>Math.round(Math.abs(v)*degrees))
}
// Before the first layout, show a clearly labelled half-charge example.
export function exampleStraight(fullSpin){
  const unit=impulseRate({spin:0,pendingSpin:fullSpin})
  return {charge:50,base:.5*unit,bonus:boost.straight*unit}
}
// Only Timing and Tuned override the bed, carry and twist controller.
const bedTune=tune=>tune?.model==='straight'?null:tune

// Keep the inactive slider positions in the panel and shared link. Only
// record the parameters that actually drove this takeoff in the run log.
export function flightTune(tune,model){
  if(model==='original')return null
  if(model==='straight')return Object.freeze({model,fullAt:tune.fullAt,straightSpeed:tune.straightSpeed})
  if(model!=='timing')return tune
  const {build,window,carry,twist}=tune
  return Object.freeze({model,build,window,carry,twist})
}
export function readTune(params,ranges=controls){
  const tune={}
  for(const [k,{min,max,step,value}] of Object.entries(ranges)){
    tune[k]=value
    const v=params.get(k)
    if(v?.trim()&&Number.isFinite(+v))tune[k]=round(clamp(Math.round(+v/step)*step,min,max))
  }
  return Object.freeze(tune)
}

// The middle of the stroke is measured on this contact, not predicted
// from a fixed bounce duration. Leave a broad plateau with soft edges.
export function setStrength(offset,window){
  return 1-.4*smooth((Math.abs(offset)-window/2000)/.155)
}

// A tilted or travelling arrival spends part of the return on recovery.
// A little lean is useful. Closing the hips just before impact costs lift.
export function alignment(tilt,x,vx,pose){
  const end=smooth((Math.abs(tilt)-5)/18)
  const drift=smooth((Math.abs(x)-.18)/1.6)+.45*smooth(Math.abs(vx)/1.6)
  const bend=smooth((Math.max(pose.hip,pose.knee)-12)/80)
  return clamp(1-.9*end-.65*drift-.6*bend)
}

// Roll is signed in the bed's world frame. A half-out changes facing,
// so front into back can continue the very same rotation. A reversal
// first has to absorb that rotation. Never start a flip without input.
export function transfer(spin,tilt,direction,quality,carry){
  const roll=clamp(spin*direction/3.6,-1,1)
  const lean=clamp(tilt*direction/8,-1,1)
  return carry/100*quality*clamp(.86*roll+.22*lean,-1,1)
}

// Use the inertia of the displayed fold about the somersault axis,
// excluding yaw. The two ratios calibrate the fully closed positions.
// A half-formed pike only earns the reduction in inertia achieved so far.
function foldRate(g){
  const p=g.basePose
  if(p.hip<1&&p.knee<1)return 1
  const tuck=clamp(p.knee/Math.max(1,p.hip)*poses.tuck.hip/poses.tuck.knee)
  const closed=mix(g.pikeMoment,g.tuckMoment,tuck)
  const fraction=closed<.999?clamp((1-g.inertia(p,0))/(1-closed)):clamp(p.hip/mix(poses.pike.hip,poses.tuck.hip,tuck))
  const ratio=mix(g.tune.pike,g.tune.tuck,tuck)
  return 1/(1-fraction*(1-1/ratio))
}

export class LabFlight extends PlayableSpring {
  constructor(settings,meter,clips,tune=defaults){
    super(settings,meter,clips)
    this.nextTune=tune
    this.pikeMoment=this.inertia(poses.pike,0)
    this.tuckMoment=this.inertia(poses.tuck,0)
  }
  reset(){
    super.reset()
    this.tune=this.bedTune=null
    this.lastSet=this.lastTwist=this.lastStraight=this.early=this.releaseAt=null
    this.history=null
    this.initialSettings={...this.settings}
    this.topRate=this.lastRate=0
    this.setScale=this.rateScale=1
  }
  // The input clock can rewind a late release. Append an immutable tail
  // so each checkpoint keeps its own history without copying a long run.
  record(type,fields){
    const row={type,at:Math.round(this.total/releaseTick),...fields}
    this.history={row,previous:this.history}
  }
  get rows(){
    const rows=[]
    for(let node=this.history;node;node=node.previous)rows.push(node.row)
    return rows.reverse()
  }
  recordSettings(settings){
    if(Object.keys(settings).some(k=>this.settings[k]!==settings[k]))
      this.record('settings',{settings:{...settings}})
  }
  press(key,twist){
    if(this.keys.has(key))return
    super.press(key,twist)
    if(this.keys.has(key))this.record('input',{key,down:true,...(twist===undefined?{}:{twist})})
  }
  release(key){
    if(this.keys.has(key))this.record('input',{key,down:false})
    super.release(key)
  }
  clearKeys(){
    if(this.keys.size||this.early)this.record('cancel',{})
    this.early=null
    super.clearKeys()
  }
  commitFlip(request){
    if(request&&bedTune(this.nextTune)&&this.phase==='air'&&this.stage==='fall'){
      this.early={request,at:this.total}
      return
    }
    if(request&&this.phase==='bed'&&!this.queuedFlip)this.releaseAt=this.total
    super.commitFlip(request)
  }
  touchdown(){
    const arriving=this.phase==='air'
    const flipping=this.flipped
    super.touchdown()
    if(!arriving||this.phase!=='bed')return
    this.contactAt=this.total
    this.releaseAt=null
    this.link=flipping&&this.liftoffSupport==='feet'&&this.support==='feet'
    if(this.count)this.record('landing',{...this.pendingLanding,tilt:round(this.contactTilt),
      x:round(this.contactX),spin:round(this.incomingSpin*degrees),peakSpin:round(this.topRate)})
    if(this.early&&this.total-this.early.at<=.1&&bedTune(this.nextTune)&&this.support==='feet'){
      this.releaseAt=this.early.at
      super.commitFlip(this.early.request)
    }
    this.early=null
  }
  crash(reason){
    super.crash(reason)
    this.record('miss',{...this.lastLanding,peakSpin:round(this.topRate)})
  }
  takeoff(){
    // Latch the controls for a whole flight, even if a slider is moving.
    this.tune=this.nextTune
    this.bedTune=bedTune(this.tune)
    this.quality=alignment(this.contactTilt,this.contactX,this.incomingVX,this.touch)
    if(this.bedTune&&this.powered&&this.support==='feet'){
      const build=mix(this.tune.build/100,1,smooth(this.peak/5))
      this.pushWork*=build*(.7+.3*this.quality)
      this.peak*=.84+.16*this.quality
      this.tuckExtension=0
    }
    this.topRate=0
    this.setScale=this.rateScale=1
    this.line=.56
    this.shaped=false
    this.timing=1
    this.liftAt=this.total
    super.takeoff()
    this.record('takeoff',{jump:this.count,tune:this.tune,launch:round(this.v),quality:round(this.quality),
      contactMs:ms(this.total-this.contactAt),bottomMs:ms(this.turnaround-this.contactAt)})
  }
  setFlip(request){
    const offset=(this.releaseAt??this.total)-this.turnaround
    const tuning=this.bedTune
    const strength=tuning?setStrength(offset,tuning.window):1
    const carry=tuning&&this.link&&this.powered?transfer(this.incomingSpin,this.contactTilt,
      Math.sign(request),this.quality,tuning.carry):0
    this.timing=strength
    this.lastRate=0
    this.lastSet={jump:this.count,arrow:request>0?'left':'right',releaseMs:ms(offset),charge:round(100*Math.abs(request)),
      timing:round(100*strength),carry:round(100*carry),window:tuning?.window??0,
      bottomMs:ms(this.turnaround-this.contactAt),riseMs:ms(this.liftAt-this.turnaround)}
    this.record('set',this.lastSet)
    if(tuning?.model==='timing'){
      // High Bounce uses fullSpin both at launch and for every later
      // shape impulse. Scale that unit once, so folding cannot make up
      // for a mistimed release or count the incoming rotation twice.
      this.setScale=this.lift*strength*(1+carry)
      return request
    }
    return request*strength*(1+carry)
  }
  get fullSpin(){return super.fullSpin*this.setScale}
  get tunedShapes(){return !!this.bedTune&&this.tune.model!=='timing'}
  launchRotation(){
    this.lift=.74+.26*smooth((this.takeoffSpeed-5)/5)
    if(this.armed)this.armed=this.setFlip(this.armed)
    super.launchRotation()
  }
  startSpin(request){
    super.startSpin(this.setFlip(request))
  }
  get usesCadenceTwist(){return !this.bedTune}
  get requestedTwistShape(){
    return this.bedTune&&this.heldShape==='tuck'?'puck':super.requestedTwistShape
  }
  get extendThroughBraking(){return !this.bedTune}
  twistPreparation(shape,goal){
    if(this.tune?.model!=='timing')return super.twistPreparation(shape,goal)
    // Time spent folding is not time spent wrapping. Only a return
    // from a previous twist can already have the arms in position.
    if(this.activeShape!=='twist'||this.spinBlend.activeShape!=='twist')return blendTime
    return Math.max(this.spinBlend.blendElapsed,this.blendElapsed,super.twistPreparation(shape,goal))
  }
  twistTiming(shape){
    const normal=super.twistTiming(shape)
    if(!this.bedTune)return normal
    const wrap=shape==='puck'?.86:1
    const pace=this.tune.twist*this.lift*wrap*(.8+.2*this.timing)
    const cruise=normal.cruise*fullTwists/pace
    return {cruise,ramp:cruise*.23,reach:cruise*.23}
  }
  turnBody(){
    super.turnBody()
    if(this.tune?.model!=='timing'||!this.twisting)return
    // Flight time advances once on the takeoff tick. Use the run clock
    // for both ends and keep the exact onset between samples. Linked
    // taps extend the same wrap without another preparation.
    const turn=this.turns[0]
    const startMs=ms(this.total-this.liftAt-(this.t-turn.start))
    if(this.lastTwist?.jump===this.count&&this.lastTwist.startMs===startMs)return
    this.lastTwist={jump:this.count,shape:turn.shape,startMs,
      prepMs:ms(turn.delay),turnsPerSecond:round(.5/turn.cruise)}
    this.record('twist',this.lastTwist)
  }
  // Give the legs time to close and use the same clock for the pose
  // and the controller. An opening or twist keeps its own preparation.
  shapeStep(dt){
    if(!this.tunedShapes||this.turns.length)return dt
    const form=this.nextShape!==this.activeShape&&!this.heldShape?this.nextShape:this.impulseShape
    if(form!=='pike'&&form!=='tuck')return dt
    return dt*this.tune.fold*blendTime/(form==='pike'?.21:.17)
  }
  resetShapes(){
    super.resetShapes()
    this.recentShape=null
  }
  updateShape(dt){
    if(this.tune?.model==='timing'&&this.flipped&&this.turns.length){
      const {activeShape:from,nextShape:to,blendElapsed}=this.spinBlend
      // A tap keeps the part of the motion already made. During
      // recovery the player can also change their held shape on the
      // same tick as the new tap, before the next pose update.
      if(from!==to&&to!=='twist'){
        const target=from==='twist'?this.heldShape||'open':to
        const elapsed=target==='open'&&to!=='open'?0:blendElapsed
        this.shapeImpulse(from,target,smooth(elapsed/blendTime))
        if(from==='twist')this.spinBlend={...this.spinBlend,activeShape:target,blendElapsed:0}
      }
    }
    super.updateShape(this.shapeStep(dt))
  }
  motionStep(dt){return super.motionStep(this.shapeStep(dt))}
  wrapImpulse(from,at){
    const {spin,pendingSpin,kicks}=this
    const wrap={spin,pendingSpin,kicks}
    if(from!=='twist')super.changeSpin(from,'twist',wrap)
    const previous=this.recentShape
    if(!previous)return wrap
    // An immediate wrap replaces the fold. Holding the shape for two
    // blend periods earns the usual separate impulses. Use the tap
    // time, so preparation itself never earns a second kick.
    const held=smooth((at-previous.at)/(2*blendTime))
    if(held===1)return wrap
    return {spin:mix(impulseRate(this)*previous.ratio,wrap.spin,held),
      pendingSpin:wrap.pendingSpin*held,kicks:mix(previous.kicks,wrap.kicks,held)}
  }
  shapeImpulse(from,to,progress){
    const direct=this.wrapImpulse(from,this.t)
    const full={spin:this.spin,pendingSpin:this.pendingSpin,kicks:this.kicks}
    super.changeSpin(from,to,full)
    this.spin=mix(this.spin,full.spin,progress)
    this.pendingSpin=mix(this.pendingSpin,full.pendingSpin,progress)
    this.kicks=mix(this.kicks,full.kicks,progress)
    let rate=impulseRate(direct),kicks=direct.kicks
    if(to==='open'||from==='twist'){
      // For a kick-out or rewrap, blend towards the result of completing
      // recovery first. Its impulse would already be in the spin rate.
      const recovered={spin:impulseRate(full),pendingSpin:0,kicks:full.kicks}
      super.changeSpin(to,'twist',recovered)
      rate=mix(rate,impulseRate(recovered),progress)
      kicks=mix(kicks,recovered.kicks,progress)
    }
    // Keep the record immutable for input rewind. The ratio retains
    // the effects of air drag during twist preparation.
    const actual=impulseRate(this)
    this.recentShape=actual?{at:this.t,ratio:rate/actual,kicks}:null
  }
  enterLayout(){
    // Change only the new impulse. A late arrow can land on this same
    // tick, and the controller already discounts repeat layout entries.
    const pending=this.pendingSpin,base=impulseRate(this)
    super.changeSpin('open','straight')
    const {charge,jump}=this.lastSet
    this.lastStraight={jump,charge,base,bonus:impulseRate(this)-base}
    if(!this.tune)return
    const scale=straightScale(charge,this.tune)
    if(scale!==1)this.pendingSpin=pending+(this.pendingSpin-pending)*scale
    const [originalDegPerSec,trialDegPerSec]=straightRates(this.lastStraight,this.tune)
    this.record('layout',{jump,charge,originalDegPerSec,trialDegPerSec})
  }
  changeSpin(from,to){
    if(this.tunedShapes)return
    if(!this.bedTune&&this.flipped&&from==='open'&&to==='straight')return this.enterLayout()
    if(this.tune?.model!=='timing'||!this.flipped)return super.changeSpin(from,to)
    if(to==='twist'){
      const turn=this.turns[0]
      Object.assign(this,this.wrapImpulse(from,turn.start-turn.delay))
    }else if(to!=='open'&&from!=='twist'){
      this.shapeImpulse(from,to,1)
      return
    }else super.changeSpin(from,to)
    this.recentShape=null
  }
  rotationStep(dt){
    // Undo only the previous pose multiplier. Preserve any torque the
    // bed applied as the soles began loading it, plus ordinary air drag.
    if(this.bedTune&&!this.flipped)return 0
    if(this.tunedShapes)this.spin/=this.rateScale
    const impulse=super.rotationStep(dt)
    if(!this.flipped||!impulse)return impulse
    if(this.tunedShapes){
      const held=this.nextShape!=='open'
      if(held)this.shaped=true
      // Letting go brakes progressively. A fresh takeoff still has a
      // little rotation before the player chooses their first shape.
      const target=held?1:this.shaped?.39:.56
      this.line+=clamp(target-this.line,-dt*4.5,dt*4.5)
      this.rateScale=this.tune.layout/(fullImpulse*degrees)*this.lift*this.line*foldRate(this)
    }
    const rate=impulse*this.rateScale
    this.lastRate=this.topRate=Math.max(this.topRate,Math.abs(rate)*degrees)
    return rate
  }
}

export function labLog(g){
  const head={type:'run',format:'tramped.bounce-lab',version:1,tickMs:ms(releaseTick),
    settings:g.initialSettings,nextTune:g.nextTune}
  return [head,...g.rows].map(row=>JSON.stringify(row)).join('\n')+'\n'
}

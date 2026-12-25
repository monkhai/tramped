import {TimedFlight} from '../timed-flight.js'
import {poses, standing} from '../flight.js'
import {blendTime, releaseTick} from '../release-flight.js'
import {blend} from '../dmt/approach.js'
import {smooth} from '../dmt/course.js'
import {boardMotion, bottomTime, canLift, flex, freeBoard, liftAt, liftOffset, startAt} from './takeoff.js'
import {walk, walkTime, gather, hurdle, hurdleTime} from './hurdle.js'
import {meetWater, judge} from './entry.js'
import {divingMeter} from './twist.js'

const ready = {...standing, shoulder:177, spread:-7, elbow:1, lean:4, neck:12}
const crouch = {...standing, hip:44, knee:76, ankle:-25, lean:24, lumbar:6, neck:-21,
  shoulder:-46, spread:8, elbow:9}
export const streamline = {...poses.takeoff, spread:-11}
const pushTime = .52
const lip = -.05
const rad = Math.PI / 180
// As on Double Mini, a small fixed inertia moderates very tight folds.
const reserve = .10

// Use Tramped's clock, authored shape transitions, twist queue and signed
// arrow charge. Only support, launch, free flight and entry differ here.
export class Dive extends TimedFlight {
  constructor({height, speed=.68}={}, meter=divingMeter(), clips) {
    super({start:startAt(height), speed, flip:1, twist:1}, meter, clips)
    this.openMoment = meter(streamline, 0) + reserve
  }
  get start() { return this.settings.start }
  get ended() { return this.phase === 'water' }
  get settled() { return this.ended && this.t >= 1.1 }
  get onBoard() { return ['ready','walk','push','load'].includes(this.phase) }
  reset() {
    super.reset()
    this.boardSpeed = this.depth = this.reach = 0
    this.stride = this.impact = this.lift = null
    this.gain = 0
    if (!this.start.spring) return this.plant(ready)
    // Determine the two endpoints from the rig. Gravity and the horizontal
    // gap then set the hurdle velocity and the speed that loads the board.
    this.plant(gather)
    const endX = this.x, endY = this.airY
    this.placeStep(walkTime)
    const vx = (endX-this.x)/hurdleTime
    const vy = (endY-this.airY)/hurdleTime + this.gravity*hurdleTime/2
    this.incoming = this.gravity*hurdleTime-vy
    this.bottomTime = bottomTime(this.gravity,this.incoming)
    this.drive = {pose:this.pose,stride:this.stride,x:this.x,y:this.airY,vx,vy}
    this.placeStep(0)
  }
  plant(pose) {
    this.pose = this.basePose = pose
    const foot = this.inertia.sole(pose, 0, 0, (rig, center, sole) =>
      ({height:sole.height, toe:rig.joints.toe.matrixWorld.elements[12] - center.x}))
    this.x = lip - foot.toe
    this.airY = this.start.height - this.depth * flex(lip) + foot.height
  }
  press(key, amount) {
    if (key === 'KeyR') return this.reset()
    if (this.ended || key === 'ArrowUp' && !this.canStartTwist) return
    if (key.startsWith('Arrow') && key !== 'ArrowUp' && (this.phase === 'air' || this.queuedFlip)) return
    if (key === 'Space' && this.phase !== 'ready') {
      if (!canLift(this) || this.keys.has(key)) return
      this.lift = liftAt(liftOffset(this))
    }
    super.press(key, amount)
  }
  contact() {
    this.phase = this.start.spring ? 'walk' : 'push'
    this.t = 0
  }
  commitFlip(request) {
    if (!request || this.queuedFlip || this.phase === 'air' || this.ended) return
    this.armed = request
    this.queuedFlip = true
  }
  // A direction can be set on the platform or held through the push.
  // Releasing after toe-off cannot add another somersault impulse.
  launch() {
    const base = 3.35 + this.boardSpeed
    this.v = base + 1.32*(this.lift?.power ?? 0)
    this.gain = (this.v**2-base**2)/(2*this.gravity)
    const set = this.armed || this.hand*this.charge
    // Use a gentler forward set when driving more vertically. Charged
    // flips keep their full impulse and get the extra airtime for tricks.
    const rate = this.lift ? this.start.rate+(this.start.highRate-this.start.rate)*this.lift.power : this.start.rate
    const basic = rate * rad / this.fullSpin
    this.armed = set ? Math.sign(set) * (basic + (1-basic)*Math.abs(set)) : -basic
    this.queuedFlip = true
    this.launchRotation()
    this.armed = this.hand = this.charge = 0
    this.phase = 'air'
    this.count++
    this.t = 0
    this.vx = this.start.spring ? 2.15 : 1.85
    this.duration = (this.v + Math.sqrt(this.v**2 + 2*this.gravity*this.airY)) / this.gravity
    this.rotation = this.spin
    this.peak = this.airY
  }
  push() {
    const u = this.t / pushTime
    this.plant(u < .65 ? blend(ready, crouch, smooth(u/.65)) :
      blend(crouch, streamline, smooth((u-.65)/.35)))
    if (u >= 1-1e-9) this.launch()
  }
  placeStep(t) {
    const {pose,stride,x,foot,depth} = walk(t,this.inertia)
    this.pose = this.basePose = pose
    this.stride = stride
    this.depth = depth
    this.inertia.sole(pose,0,0,(_, center, sole) => {
      this.x = x + center.x
      this.airY = this.start.height - depth*flex(foot) + sole.height
    },stride)
  }
  walk() {
    this.placeStep(this.t)
    if (this.t < walkTime-1e-9) return
    this.phase = 'hurdle'
    this.v = this.drive.vy
    this.t = this.depth = 0
  }
  hurdle() {
    const {x,y,vx,vy} = this.drive
    this.x = x + this.t*vx
    this.v = vy - this.gravity*this.t
    this.airY = y + this.t*(vy - this.gravity*this.t/2)
    const {pose,stride} = hurdle(this.drive,this.t)
    this.pose = pose
    this.stride = stride
    if (this.t < hurdleTime-1e-9) return
    this.phase = 'load'
    this.t = this.v = 0
    this.stride = null
    this.plant(gather)
  }
  load() {
    const {speed, depth} = boardMotion(this.t, this.gravity, this.incoming)
    this.depth = Math.max(0, depth)
    if (speed > 0) this.bottom = this.depth
    const pose = speed > 0 ? blend(gather, crouch, smooth(this.t/this.bottomTime)) :
      blend(crouch, streamline, smooth(1-this.depth/this.bottom))
    // Start the arm swing as the feet load the board. By the time the
    // knees extend the hands are already travelling up past the hips.
    const swing = smooth(this.t/.295)
    pose.shoulder = gather.shoulder+(streamline.shoulder-gather.shoulder)*swing
    pose.spread = gather.spread+(streamline.spread-gather.spread)*swing
    this.plant(pose)
    if (depth <= 0) {
      this.boardSpeed = -speed
      this.launch()
    }
  }
  // A fold changes the moment of inertia, never the launch impulse. Measure
  // the actual intermediate pose without yaw as in the Trampoline lab.
  changeSpin() {}
  rotationStep(dt) {
    const rate = super.rotationStep(dt)
    return rate * this.openMoment / (this.inertia(this.pose, 0) + reserve)
  }
  get shapeScale() {
    const form = this.impulseShape
    if (form === 'twist') return 1
    const duration = form === 'pike' ? .26 : form === 'tuck' ? .22 : .16
    return blendTime / duration
  }
  updateShape(dt) { super.updateShape(dt * this.shapeScale) }
  motionStep(dt) { return super.motionStep(dt * this.shapeScale) }
  twistTiming() {
    // Accelerate into the wrap and brake on the final half. A second
    // tap while turning extends the cruise without another arm swing.
    return {ramp:.036,cruise:.154,reach:.055}
  }
  poseTwistArms() {
    const turn = this.turns[0]
    const close = turn && !turn.straightArms
    this.armFold = Math.max(0,Math.min(1,this.armFold+this.stepSize/(close ? .11 : -.155)))
  }
  posture(dt) {
    super.posture(dt)
    // A diver keeps the overhead line through descent. After opening a fold
    // the hands clear the shins before they extend past the head.
    if (this.action === 'takeoff' && !this.turns.length) this.pose = this.basePose = streamline
    const extend = this.action === 'straight' && !this.heldShape && !this.turns.length &&
      this.basePose.hip < 55
    this.reach = Math.max(0, Math.min(1, this.reach + (extend ? dt : -dt)/.16))
  }
  turnBody() {
    super.turnBody()
    // Apply after the controller's interrupted Puck transitions so the
    // twist survives switching holds. A linked turn never drops the wrap.
    if (this.armFold || 'wrap' in this.pose) {
      const together = smooth(this.armFold)*(1-smooth(this.pose.hip/50))
      this.pose = {...this.pose,wrap:this.armFold,hipSide:-1.22*together,kneeSide:2.34*together}
    }
    if (!this.reach) return
    const p = this.pose, u = smooth(this.reach)
    this.pose = {...p, shoulder:p.shoulder + (180-p.shoulder)*u, elbow:p.elbow*(1-u),
      spread:p.spread + (streamline.spread-p.spread)*u + 24*Math.sin(Math.PI*u)}
  }
  air(dt) {
    const {pose,yaw,twist,puckWeight} = this
    this.depth = freeBoard(this.t, this.boardSpeed)
    this.x += this.vx*dt
    this.airY += (this.v - this.gravity*dt/2)*dt
    this.v -= this.gravity*dt
    this.peak = Math.max(this.peak, this.airY)
    this.posture(dt)
    this.turnBody()
    this.rotation = this.rotationStep(dt)
    this.advanceRotation(dt, twist)
    if (this.v > 0 || this.airY > 1.35) return
    const hit = meetWater(this,{pose,yaw,twist,puckWeight},dt)
    if (!hit) return
    this.impact = this.lastLanding = judge(this, hit)
    this.phase = 'water'
    this.t = 0
    this.turns = []
    this.clearKeys()
  }
  submerge(dt) {
    // A wide entry meets more drag. Keep the judged pose and let the
    // residual roll decay as the diver disappears below the surface.
    const damping = Math.min(this.impact.speed/3, 3.8 + 2*this.impact.splash)
    const drag = Math.exp(-damping*dt)
    this.x += this.vx*dt
    this.airY += this.v*dt
    this.angle += this.rotation*dt
    this.vx *= drag
    this.v *= drag
    this.rotation *= Math.exp(-24*dt)
  }
  step(dt=releaseTick) {
    if (this.settled) return
    this.total += dt
    if (this.hand) this.advanceCharge(dt)
    if (this.phase === 'ready') return
    this.t += dt
    if (this.phase === 'push') this.push()
    else if (this.phase === 'walk') this.walk()
    else if (this.phase === 'hurdle') this.hurdle()
    else if (this.phase === 'load') this.load()
    else if (this.phase === 'air') this.air(dt)
    else if (this.ended) this.submerge(dt)
  }
}

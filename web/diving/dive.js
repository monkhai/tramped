import {TimedFlight} from '../timed-flight.js'
import {bodyMeter, poses, standing} from '../flight.js'
import {blendTime, releaseTick} from '../release-flight.js'
import {blend} from '../dmt/approach.js'
import {smooth} from '../dmt/course.js'
import {boardMotion, flex, freeBoard, hopSpeed, startAt} from './takeoff.js'
import {meetWater, judge} from './entry.js'

const ready = {...standing, shoulder:177, spread:-7, elbow:1, lean:4, neck:12}
const crouch = {...standing, hip:44, knee:76, ankle:-25, lean:24, lumbar:6, neck:-21,
  shoulder:-46, spread:8, elbow:9}
const rise = {...poses.takeoff, ankle:34, shoulder:132}
export const streamline = {...poses.takeoff, spread:-11}
const pushTime = .52
const lip = -.05
const rad = Math.PI / 180
// As on Double Mini, a small fixed inertia moderates very tight folds.
const reserve = .10

// Use Tramped's clock, authored shape transitions, twist queue and signed
// arrow charge. Only support, launch, free flight and entry differ here.
export class Dive extends TimedFlight {
  constructor({height, speed=.68}={}, meter=bodyMeter(), clips) {
    super({start:startAt(height), speed, flip:1, twist:1}, meter, clips)
    this.openMoment = meter(streamline, 0) + reserve
  }
  get start() { return this.settings.start }
  get ended() { return this.phase === 'water' }
  get settled() { return this.ended && this.t >= 1.1 }
  get onBoard() { return this.phase === 'ready' || this.phase === 'push' || this.phase === 'load' }
  reset() {
    super.reset()
    this.boardSpeed = this.depth = this.reach = 0
    this.impact = null
    this.plant(ready)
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
    super.press(key, amount)
  }
  contact() {
    this.phase = 'push'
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
    const set = this.armed || this.hand*this.charge
    const basic = this.start.rate * rad / this.fullSpin
    this.armed = set ? Math.sign(set) * (basic + (1-basic)*Math.abs(set)) : -basic
    this.queuedFlip = true
    this.launchRotation()
    this.armed = this.hand = this.charge = 0
    this.phase = 'air'
    this.count++
    this.t = 0
    this.v = 3.35 + this.boardSpeed
    this.vx = this.start.spring ? 2.15 : 1.85
    this.duration = (this.v + Math.sqrt(this.v**2 + 2*this.gravity*this.airY)) / this.gravity
    this.rotation = this.spin
    this.peak = this.airY
  }
  push() {
    const u = this.t / pushTime
    const goal = this.start.spring ? rise : streamline
    this.plant(u < .65 ? blend(ready, crouch, smooth(u/.65)) :
      blend(crouch, goal, smooth((u-.65)/.35)))
    if (u < 1-1e-9) return
    if (!this.start.spring) return this.launch()
    this.phase = 'hop'
    this.t = 0
    this.v = hopSpeed
    this.hopY = this.airY
  }
  hop() {
    this.v = hopSpeed - this.gravity*this.t
    this.airY = this.hopY + this.t*(hopSpeed - this.gravity*this.t/2)
    this.pose = blend(rise, streamline, Math.sin(Math.PI*this.t*this.gravity/(2*hopSpeed))**2)
    if (this.v > 0 || this.airY > this.hopY + 1e-9) return
    this.phase = 'load'
    this.t = 0
    this.plant(rise)
  }
  load() {
    const {speed, depth} = boardMotion(this.t, this.gravity)
    this.depth = Math.max(0, depth)
    if (speed > 0) {
      this.plant(blend(rise, crouch, smooth(this.t/.145)))
      this.bottom = this.depth
    } else {
      this.plant(blend(crouch, streamline, smooth(1-this.depth/this.bottom)))
      if (depth <= 0) {
        this.boardSpeed = -speed
        this.launch()
      }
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
    else if (this.phase === 'hop') this.hop()
    else if (this.phase === 'load') this.load()
    else if (this.phase === 'air') this.air(dt)
    else if (this.ended) this.submerge(dt)
  }
}

import {TimedFlight} from '../timed-flight.js'
import {blendTime, releaseTick} from '../release-flight.js'
import {smooth} from '../dmt/course.js'
import {boardMotion, bottomTime, releaseTime, aiming, canLift, flex, freeBoard, liftAt, liftOffset,
  startAt, ready, platformPush, pushTime, dipTime, armDrive, boardPose, streamline,
  launchVelocity, normalAngle, aimAngle, weightShift, platformStance} from './takeoff.js'
import {walk, walkTime, gather, hurdle, hurdleTime, releaseSpeed} from './hurdle.js'
import {displacement, meetWater, judge} from './entry.js'
import {meetEdge, tumble} from './edge.js'
import {divingMeter} from './twist.js'

export {streamline}
export const playSpeed = .75
export const resultTime = .55
const lip = -.05

// Use Tramped's clock, authored shape transitions, twist queue and signed
// arrow charge. Only support, launch, free flight and entry differ here.
export class Dive extends TimedFlight {
  constructor({height, speed=playSpeed}={}, meter=divingMeter(), clips) {
    super({start:startAt(height), speed, flip:1, twist:1}, meter, clips)
    this.openMoment = meter(streamline, 0)
  }
  get start() { return this.settings.start }
  get ended() { return !!this.impact }
  get settled() { return this.ended && this.t >= 1.1 }
  get onBoard() { return ['ready','lean','walk','push','load'].includes(this.phase) }
  // Only a held third press can become a tuck. A late tap can straddle
  // toe-off, so let it end before treating it as a deliberate hold.
  get liftTuck() {
    return this.phase === 'air' && !!this.spin && this.keys.has('Space') &&
      this.tuckAt != null && this.total+1e-9 >= this.tuckAt
  }
  get heldShape() { return this.liftTuck ? 'tuck' : super.heldShape }
  get takeoffAngle() {
    return this.phase === 'ready' ? null : Math.round(aimAngle(this.start,this.lockTime ?? this.t))
  }
  reset() {
    super.reset()
    this.boardSpeed = this.depth = this.reach = 0
    this.stride = this.impact = this.strike = this.lift = null
    this.gain = this.takeoffCharge = this.armBias = 0
    this.lockTime = this.tuckAt = null
    if (!this.start.spring) {
      this.bottomTime = dipTime
      this.loadTime = pushTime
      return this.position(this.plant(ready))
    }
    // Determine the two endpoints from the rig. Gravity and the horizontal
    // gap then set the hurdle velocity and the speed that loads the board.
    const end = this.plant(gather)
    const from = this.approachAt('walk',walkTime)
    const vx = (end.x-from.x)/hurdleTime
    const vy = (end.airY-from.airY)/hurdleTime + this.gravity*hurdleTime/2
    this.incoming = this.gravity*hurdleTime-vy
    this.bottomTime = bottomTime(this.gravity,this.incoming)
    this.releaseTime = releaseTime(this.gravity,this.incoming)
    this.loadTime = Math.round(this.releaseTime/releaseTick)*releaseTick
    this.drive = {...from,vx,vy}
    this.position(this.approachAt('walk',0))
  }
  // Until a lift is timed the guide shows the unassisted push.
  projection(s=this) {
    const speed = this.start.spring ? -boardMotion(this.releaseTime,this.gravity,this.incoming).speed : 0
    const angle = aiming(s) ? aimAngle(s.start,s.t) : s.takeoffAngle
    return {gravity:this.gravity,
      ...launchVelocity(this.start,speed,s.lift?.power ?? 0,angle,this.gravity)}
  }
  position({pose,stride=null,x,airY,depth}) {
    this.pose = this.basePose = pose
    this.stride = stride
    this.x = x
    this.airY = airY
    this.depth = depth
  }
  plant(pose, depth=0) {
    const foot = this.inertia.sole(pose, 0, 0, (rig, center, sole) =>
      ({height:sole.height, toe:rig.joints.toe.matrixWorld.elements[12] - center.x}))
    return {pose, stride:null, depth, x:lip-foot.toe,
      airY:this.start.height-depth*flex(lip)+foot.height}
  }
  press(key, amount) {
    if (key === 'KeyR') return this.reset()
    if (this.ended || this.strike || key === 'ArrowUp' && !this.canStartTwist) return
    const direction = key === 'ArrowLeft' || key === 'ArrowRight'
    if (direction && this.phase === 'air') return
    if (key === 'Space' && this.phase !== 'ready') {
      if (this.keys.has(key)) return
      if (aiming(this)) {
        this.lockTime = this.t
        // A plant selects the direction without restarting the stride.
        if (this.phase === 'lean') {
          this.phase = 'push'
          this.t = 0
        }
      } else if (canLift(this)) {
        this.lift = liftAt(liftOffset(this))
        this.tuckAt = this.total+.12
      } else return
    }
    super.press(key, amount)
    // Once a shape key takes over, releasing it always opens the body.
    if (super.heldShape) this.tuckAt = null
  }
  contact() {
    this.phase = this.start.spring ? 'walk' : 'lean'
    this.t = 0
  }
  // A fresh hold replaces the previous release. This also covers
  // switching direction by lifting one of two overlapping keys.
  readArrows() {
    super.readArrows()
    if (this.hand) this.armed = 0
  }
  commitFlip(request) {
    if (this.phase === 'air' || this.ended) return
    this.armed = request
  }
  // Sample the final direction exactly once, when the feet leave the
  // surface. The start and timed lift supply no angular impulse.
  launch() {
    Object.assign(this,launchVelocity(this.start,this.boardSpeed,this.lift?.power ?? 0,
      this.takeoffAngle,this.gravity))
    if (this.hand) this.armed = this.hand*this.charge
    this.queuedFlip = !!this.armed
    this.launchRotation()
    // Keep precision charges unchanged. At the top of the charge range
    // the springboard lets the diver drive harder through the set. Fix
    // both the impulse and the inertia allowance here, before any fold.
    this.takeoffCharge = Math.abs(this.armed)
    const drive = this.start.spring ? smooth(2*this.takeoffCharge-1) : 0
    this.spin *= 1 + .26*drive
    this.reserve = .10 + .08*drive
    this.keys.delete('ArrowLeft')
    this.keys.delete('ArrowRight')
    this.armed = this.hand = this.charge = 0
    this.phase = 'air'
    this.basePose = streamline
    this.count++
    this.t = 0
    this.duration = (this.v + Math.sqrt(this.v**2 + 2*this.gravity*this.airY)) / this.gravity
    this.rotation = this.spin
    this.peak = this.airY
  }
  // The lean and approach can be sampled between ticks without spending
  // inputs. Replays supply their own lock time, even during an example.
  approachAt(phase,t,lockTime=this.lockTime,direction=this.armBias) {
    if (phase === 'lean') return this.plant(platformStance(0,weightShift(t)))
    if (phase === 'push') {
      const pose = platformStance(t,weightShift(lockTime,t))
      return this.plant(armDrive(pose,pushTime-t,direction))
    }
    if (phase === 'walk') {
      const {pose,stride,x,foot,depth} = walk(t,this.inertia)
      return this.inertia.sole(pose,0,0,(_,center,sole) => ({
        pose,stride,depth,x:x+center.x,airY:this.start.height-depth*flex(foot)+sole.height
      }),stride)
    }
    if (phase === 'hurdle') {
      const {x,airY,vx,vy} = this.drive
      const depth = freeBoard(t,releaseSpeed)*(1-smooth(t/hurdleTime))
      return {...hurdle(this.drive,t),depth,x:x+t*vx,airY:airY+t*(vy-this.gravity*t/2)}
    }
    if (phase !== 'load') return
    // Fit the return to the nearest simulation tick. Spreading the
    // fraction over the recoil avoids a half-speed frame at separation.
    const u = Math.min(1,t/this.loadTime)
    const time = t+(this.releaseTime-this.loadTime)*smooth((u-.5)*2)
    const board = boardMotion(time, this.gravity, this.incoming)
    const depth = Math.max(0,board.depth)
    const pose = armDrive(boardPose(u,depth),this.loadTime-t,direction)
    return {...this.plant(pose,depth),speed:board.speed}
  }
  prepare() {
    const {phase,t} = this
    // A late change of direction should not snap the wrists. Launch
    // still uses the raw arrow charge on the exact separation tick.
    const intent = this.hand ? this.hand*this.charge : this.armed
    this.armBias += .18*(intent-this.armBias)
    const position = this.approachAt(phase,t)
    this.position(position)
    if (phase === 'lean') return
    if (phase === 'push') {
      if (t >= pushTime-1e-9) this.launch()
    } else if (phase === 'walk') {
      if (t < walkTime-1e-9) return
      // Missing the plant carries the full forward sweep into the hurdle.
      // Lift is still a separate input when the diver returns to the tip.
      this.lockTime ??= walkTime
      this.phase = 'hurdle'
      this.v = this.drive.vy
      this.t = this.depth = 0
    } else if (phase === 'hurdle') {
      this.v = this.drive.vy-this.gravity*t
      if (t < hurdleTime-1e-9) return
      this.phase = 'load'
      this.t = this.v = 0
      this.position(this.plant(gather))
    } else {
      if (position.speed > 0) this.bottom = this.depth
      if (t < this.loadTime-1e-9) return
      this.depth = 0
      this.boardSpeed = -position.speed
      this.launch()
    }
  }
  // A fold changes the moment of inertia, never the launch impulse. Measure
  // the actual intermediate pose without yaw as in the Trampoline lab.
  changeSpin() {}
  rotationStep(dt) {
    const rate = super.rotationStep(dt)
    return rate * (this.openMoment+this.reserve) / (this.inertia(this.pose, 0)+this.reserve)
  }
  takeoffAge(target,dt) {
    // The board and platform animations already take the arms overhead.
    // Skip the saved clip's lead-in, keeping the actual fold and contact.
    if (target === 'tuck' || target === 'pike') return .20
    return super.takeoffAge(target,dt)
  }
  get shapeScale() {
    const form = this.impulseShape
    if (form === 'twist') return 1
    // The arms are already in close as a twist ends. Let a held fold
    // follow it directly, without replaying the full overhead sweep.
    if (form === 'pike' || form === 'tuck') {
      if (this.activeShape === 'twist') return blendTime / .12
      return blendTime / (form === 'pike' ? .18 : .16)
    }
    return blendTime / (form === 'open' ? .14 : .16)
  }
  updateShape(dt) { super.updateShape(dt * this.shapeScale) }
  motionStep(dt) { return super.motionStep(dt * this.shapeScale) }
  twistTiming() {
    // Accelerate into the wrap and brake on the final half. A second
    // tap while turning extends the cruise without another arm swing.
    return {ramp:.036,cruise:.154,reach:.055}
  }
  requestTwist(amount) {
    const count = this.turns.length
    const left = count && this.turns.at(-1).end-this.t
    const goal = this.twistGoal
    if (!super.requestTwist(amount)) return false
    // A linked tap can replace the last turn with a new plan. A change
    // of arm position adds a separate turn and keeps the original brake.
    const turn = this.turns.at(-1)
    if (this.turns.length === count && left < turn.ramp) {
      // Extending the old cruise would erase braking that has already
      // happened. Mirror the remaining brake into a ramp from this yaw
      // and speed. Keep the original targets for judging water contact.
      turn.start = this.t-left
      turn.from = this.twist-(goal-this.twist)
      turn.end = turn.start+turn.ramp+(this.twistGoal-turn.from)*2*turn.cruise
    }
    return true
  }
  poseTwistArms() {
    const turn = this.turns[0]
    const close = turn && !turn.straightArms
    this.armFold = Math.max(0,Math.min(1,this.armFold+this.stepSize/(close ? .11 : -.155)))
  }
  posture(dt) {
    super.posture(dt)
    if (this.action === 'takeoff' && !this.turns.length) this.pose = this.basePose = streamline
    // The shape clips start from full extension. Finish pushing through
    // the toes underneath the clip, even with a fold held at takeoff.
    // Keep this residual out of basePose so it is only applied once.
    if (this.t < .08) {
      const follow = this.start.spring ? boardPose(1+this.t/this.loadTime,0) : platformPush(pushTime+this.t)
      this.pose = {...this.pose}
      for (const key in streamline) this.pose[key] += follow[key]-streamline[key]
    }
    // Let the hands clear the shins before reaching overhead for entry.
    const extend = this.action === 'straight' && !this.heldShape && !this.turns.length &&
      this.basePose.hip < 55
    this.reach = Math.max(0, Math.min(1, this.reach + (extend ? dt : -dt)/.14))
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
    this.x += this.vx*dt
    this.airY += (this.v - this.gravity*dt/2)*dt
    this.v -= this.gravity*dt
    this.peak = Math.max(this.peak, this.airY)
    this.posture(dt)
    this.turnBody()
    this.rotation = this.rotationStep(dt)
    this.advanceRotation(dt, twist)
    const before = {pose,yaw,twist,puckWeight}
    const strike = meetEdge(this,before,dt)
    if (strike) {
      this.strike = strike
      this.depth = freeBoard(this.t,this.boardSpeed)
      this.fall = tumble(this)
      this.phase = 'fall'
      this.pose = this.fall.pose
      this.turns = []
      this.clearKeys()
      return
    }
    this.checkWater(before,dt)
  }
  falling(dt) {
    const {fall,pose,yaw,twist,puckWeight,angle,x,airY,v} = this
    fall.advance(dt)
    this.x = fall.x
    this.airY = fall.y
    this.vx = fall.body.vx*fall.sign
    this.v = fall.body.vy
    this.rotation = (fall.angle-angle)/dt
    this.angle = fall.angle
    this.yaw = fall.yaw
    this.pose = fall.pose
    this.puckWeight *= 1-this.pose.ragdoll
    this.checkWater({pose,yaw,twist,puckWeight,x,airY,v},dt)
    // A vertical jump can leave the body lying entirely on the deck.
    if (!this.ended && fall.settled) this.finish()
  }
  checkWater(before,dt) {
    if (this.v > 0 || this.airY > 1.35) return
    const hit = meetWater(this,before,dt)
    if (hit) this.finish(hit)
  }
  finish(hit) {
    this.impact = this.strike ? {
      ok:false, score:0, message:this.strike.message, part:this.strike.part,
      hint:'Try a '+normalAngle(this.start)+'° takeoff angle for more clearance.',
      time:this.t, speed:hit ? -this.v : 0, x:this.x+(hit?.dx ?? 0), splash:hit ? 1 : 0
    } : judge(this,hit)
    if (hit) this.impact.water = displacement(this,hit)
    this.phase = hit ? 'water' : 'rest'
    this.t = 0
    this.turns = []
    this.clearKeys()
  }
  submerge(dt) {
    const {delay,drag,brake,strength} = this.impact.water
    // Keep the line of a clean entry until the heels have passed. The
    // pull-out below the surface then slows the whole body. Split the
    // tick that contains the transition so the wake stays on the diver.
    const after = Math.min(dt,Math.max(0,this.t-delay))
    const through = Math.exp(-drag*(dt-after)), pull = Math.exp(-brake*after)
    const travel = (1-through)/drag+through*(1-pull)/brake
    this.x += this.vx*travel
    this.airY += this.v*travel
    this.vx *= through*pull
    this.v *= through*pull
    const resist = 24+40*(1-strength)
    const spin = Math.exp(-resist*dt)
    this.angle += this.rotation*(1-spin)/resist
    this.rotation *= spin
  }
  step(dt=releaseTick) {
    if (this.settled) return
    this.total += dt
    if (this.hand) this.advanceCharge(dt)
    if (this.phase === 'ready') return
    this.t += dt
    if (this.phase === 'air' || this.phase === 'fall') this.depth = freeBoard(this.t,this.boardSpeed)
    if (this.phase === 'air') this.air(dt)
    else if (this.phase === 'fall') this.falling(dt)
    else if (this.ended) {
      if (this.phase === 'water') this.submerge(dt)
      // Impact starts the splash. Publish the score only when it is
      // shown, so a delayed airborne release can still bring the hands
      // to the water earlier. The input clock protects published scores.
      if (this.t >= resultTime) this.lastLanding = this.impact
    } else this.prepare()
  }
}

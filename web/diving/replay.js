import {Dive,streamline} from './dive.js'
import {contactPoint} from './entry.js'
import {forecast, openingMeter} from './timing.js'
import {leanPeriod, normalAngle, platform, springboard} from './takeoff.js'
import {plantTime} from './hurdle.js'
import {clamp,smooth} from '../dmt/course.js'
import {releaseTick} from '../release-flight.js'

// A fast change of hold can reverse the limbs in one input tick. Carry
// the previous joint positions for a few milliseconds, independently of
// screen refresh rate. Never filter the flight path, roll or twist. Finish
// the handoff to the exact contact pose above the apparatus and water.
function freeMotion(g) {
  // The diver can pass within 1.5 m of the edge on a normal jump.
  // Only yield to the contact rig within limb reach of the actual lip.
  // Start easing sooner over water because the descent is much faster.
  const h = g.airY-g.start.height+g.depth
  const {thickness} = g.start.spring ? springboard : platform
  const edge = Math.hypot(Math.max(0,g.x),Math.max(0,h,-h-thickness))
  const room = Math.min((edge-1.2)/.30,(g.airY-1.35)/.85)
  return smooth(room + Math.max(0,g.v)/2)
}
function carryPose(g) {
  const last = g.tail?.data
  if (g.phase !== 'air' || last?.phase !== 'air') return
  const from = last.carried ?? last.pose
  if (from === g.pose) return
  const carry = .72 * freeMotion(g)
  if (!carry) return
  const pose = {...g.pose}
  let moving = false
  for (const key in pose) {
    // The ankle is still finishing the push and the wrapped arms
    // already follow their own acceleration and braking curve.
    if (key === 'wrap' || key === 'ankle') continue
    const delta = (from[key]-pose[key])*carry
    if (Math.abs(delta) > .01) {
      pose[key] += delta
      moving = true
    }
  }
  if (moving) return pose
}

// In puck, gather the forearms as the hands pass the thighs. Waiting
// for a twist tap would sweep the straight arm through a much larger
// arc. A straight-arm quarter turn releases the gather.
function gatherArms(g) {
  if (g.phase !== 'air') return 0
  const quarter = g.turns[0]?.straightArms
  const close = g.heldShape === 'puck' && !quarter
  // Finish unfolding inside the quarter turn's arm-change interval.
  const duration = quarter ? .10 : .12
  return clamp((g.tail?.data.gather ?? 0)+(close ? 1 : -1)*releaseTick/duration)
}

function flightPose(s) {
  const pose = s.carried ?? s.pose
  // On a rip the hands separate below the surface. Keep the legs
  // stretched until the hips are through, then fold into the pull-out.
  if (s.phase === 'water' && s.impact.ok && s.airY < .42) {
    const pull = smooth((.42-s.airY)/1.1)
    const fold = smooth((s.t-s.impact.water.delay)/.22)
    return {...pose, shoulder:pose.shoulder-105*pull, spread:pose.spread+66*pull,
      elbow:pose.elbow+32*pull, hip:pose.hip+57*fold, knee:pose.knee+14*fold,
      lumbar:pose.lumbar+19*fold, neck:pose.neck+9*fold}
  }
  const w = pose.wrap ?? 0, u = s.reach
  if (s.phase !== 'air' || w >= 1 || (!w && !s.gather && (u === 0 || u === 1))) return pose
  const freedom = freeMotion(s)
  if (!freedom) return pose
  // Bring the palms towards each other as the elbows settle beside the
  // ribs. Roll the upper arms back out as the hands enter the wrap.
  const ready = smooth(s.gather)*smooth((180-pose.shoulder)/160)*freedom
  let elbow = pose.elbow + Math.max(0,124-pose.elbow)*ready
  // Forearm first, then the elbow travels over the crown. Keep the
  // fully wrapped pose and all contact poses exact.
  elbow += (132-elbow)*.32*freedom*Math.sin(Math.PI*w)**2
  // Lead the reach with the forearms. Peak at 40% of the reach and
  // finish with zero slope as the hands meet overhead.
  const scoop = 29*u*u*(1-u)**3*freedom*(1-w)*smooth((180-pose.shoulder)/70)
  return {...pose, wrap:w**(1+.45*freedom-.35*ready),
    shoulderTwist:(pose.shoulderTwist ?? 0)-26*ready*(1-smooth(w)),
    shoulder:pose.shoulder-16*scoop, elbow:elbow+(75-elbow)*scoop}
}

// An overhead set at takeoff stays open. Roll the hands together only
// on a descending reach, then release the clasp below the surface.
function entryGrip(g) {
  if (!g.reach || g.strike || (g.phase !== 'air' && g.phase !== 'water')) return 0
  const down = smooth(((g.impact?.speed ?? -g.v)-2)/2)
  const intoWater = smooth((3.9-g.airY)/1.85)*smooth((g.airY+.24)/1.1)
  const aligned = smooth((-Math.cos(g.angle)-.24)/.56)
  return down*intoWater*aligned*smooth((g.reach-.20)/.74)
}

export function frame(g) {
  const {phase, start, pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    twist, twistGoal, impact, strike, hand, charge, armed, keys, stride, bottomTime, loadTime, lift, gain, takeoffAngle, lockTime} = g
  const clasp = entryGrip(g)
  const carried = carryPose(g)
  if (clasp && carried) carried.clasp = clasp
  return {phase, start, pose:clasp ? {...pose,clasp} : pose, puckWeight, x, airY, angle, yaw, t, total, v, depth,
    carried, gather:gatherArms(g), reach:g.reach, armBias:g.armBias,
    shape:g.heldShape, liftTuck:g.liftTuck, takeoffCharge:g.takeoffCharge,
    forecast:g.forecast, opened:g.opened, lastPass:g.lastPass,
    twist, twistGoal, impact, strike, hand, charge, armed, keys:new Set(keys), stride, bottomTime, loadTime, lift, gain, takeoffAngle, lockTime}
}

// The authored approach has continuous curves. In flight interpolate
// between two actual ticks. Both angles are unwrapped, even on a 4½.
// No prediction or render history is needed when scrubbing backwards.
export function renderFrame(game, s, remainder, next) {
  const pose = flightPose(s)
  const exact = () => pose === s.pose ? s : {...s,pose}
  if (!remainder) return exact()
  const t = s.t+remainder
  const u = remainder/releaseTick
  const mix = (a,b) => a+(b-a)*u
  // A reversal can arrive halfway through the last arm sweep. The
  // underlying curve is continuous, so sample the player's drive too.
  const armBias = next ? mix(s.armBias,next.armBias) : s.armBias
  const sample = game.approachAt(s.phase,t,s.lockTime,armBias)
  if (sample) return {...s,...sample,t,armBias,total:s.total+remainder}
  if (!next || s.phase === 'ready' || s.phase === 'rest') return exact()
  const goal = flightPose(next)
  const joints = pose === goal ? pose : {...pose,...goal}
  if (pose !== goal) {
    for (const key in joints) joints[key] = mix(pose[key] ?? 0,goal[key] ?? 0)
  }
  return {...s, t, total:s.total+remainder, pose:joints, depth:mix(s.depth,next.depth),
    x:mix(s.x,next.x), airY:mix(s.airY,next.airY), angle:mix(s.angle,next.angle),
    yaw:mix(s.yaw,next.yaw), puckWeight:mix(s.puckWeight,next.puckWeight)}
}

// Store exactly what happened on each 5 ms tick, including interrupted
// holds. A late input can rewind the input clock to an earlier tail without
// modifying a previous checkpoint. Waiting at the edge costs no frames.
export class PracticeDive extends Dive {
  reset() {
    super.reset()
    this.opened = this.lastPass = null
    this.tail = this.previousLean = null
    this.nextCut = leanPeriod/2
  }
  launch() {
    super.launch()
    const hands = this.inertia.sole(streamline,0,Math.PI,contactPoint).height
    this.entryAt = (this.v + Math.sqrt(this.v**2 + 2*this.gravity*(this.airY-hands))) / this.gravity
  }
  get forecast() { return forecast(this,this.tail?.data.forecast) }
  press(key,amount) {
    const shape = this.heldShape
    super.press(key,amount)
    if (this.heldShape !== shape || this.turns.length) this.opened = this.lastPass = null
  }
  release(key) {
    const shape = this.heldShape
    const point = this.forecast
    super.release(key)
    if (this.heldShape && this.heldShape !== shape) this.lastPass = null
    if (point && !this.heldShape) this.opened = {...point,at:this.t}
  }
  step(dt) {
    if (this.phase !== 'ready' && !this.settled) {
      // The player can rock indefinitely. Keep the current and previous
      // half-cycle without mutating any list held by the input clock.
      if (this.phase === 'lean' && this.t >= this.nextCut-1e-9) {
        this.previousLean = this.tail
        this.tail = null
        this.nextCut += leanPeriod/2
      }
      const data = frame(this)
      // Remember the last reachable pass even if the player stays
      // folded long enough for the opening guide to disappear.
      const mark = data.forecast && openingMeter(data.forecast)
      if (mark?.inside && !mark.another) this.lastPass = mark.target
      this.tail = {data, previous:this.tail}
    }
    super.step(dt)
  }
  replay() {
    const frames = [frame(this)]
    for (const head of [this.tail,this.previousLean]) {
      for (let node=head; node; node=node.previous) frames.push(node.data)
    }
    return frames.reverse()
  }
}

// Script ordinary button presses, never a trajectory. The opening is timed
// from the moment the toes leave the board, in simulation milliseconds.
const routines = {
  1:   {shape:'KeyD', open:370, charge:.8},
  3:   {shape:'KeyS', open:1435},
  5:   {shape:'KeyA', open:520, taps:[235], back:true},
  7.5: {shape:'KeyD', open:1205, taps:[75,190]},
  10:  {shape:'KeyS', open:1290, taps:[425,540,655,770]}
}
// The introductory 2½ holds the third press instead of using S. Use
// measured release times so the demonstration also checks the guide.
const firstRelease = {1:550, 3:435, 5:695, 7.5:610, 10:530}
export function example(height, meter, clips, lesson=false) {
  const game = new PracticeDive({height}, meter, clips)
  return perform(game,lesson
    ? {shape:'Space', open:firstRelease[game.start.height]}
    : routines[game.start.height])
}

// Same approach and timed lift as the advanced example. Adjust the
// charge for flight time to hit broadside without holding a shape.
const splashCharge = {1:.59, 3:.53, 5:.57, 7.5:.51, 10:.47}
export function splashExample(height, meter, clips) {
  const game = new PracticeDive({height},meter,clips)
  return perform(game,{charge:splashCharge[game.start.height]})
}

function perform(game,{shape,open,taps=[],back,charge=1}) {
  const lesson = shape === 'Space'
  const arrow = back ? 'ArrowLeft' : 'ArrowRight'
  const intro = []
  game.press(arrow)
  // Only the lesson records standing at the edge. Finish charging and
  // show the release before asking the player to follow the marker.
  if (lesson) {
    while (game.total < .8) {
      if (game.charge === 1) game.release(arrow)
      intro.push(frame(game))
      game.step()
    }
  }
  game.press('Space')
  game.release('Space')
  while (!game.settled) {
    if (game.charge >= charge) game.release(arrow)
    // Plant on the last step. On platforms show the first swing in
    // the lesson and a return swing in the advanced examples.
    const plant = game.phase === 'walk' && game.lockTime == null && game.t >= plantTime-1e-9
    const lock = game.phase === 'lean' && (lesson || game.t >= leanPeriod/2) && game.takeoffAngle === normalAngle(game.start)
    if (plant || lock) {
      game.press('Space')
      game.release('Space')
    }
    if (game.phase === 'load' || game.phase === 'push') {
      if (!game.lift && game.t >= game.bottomTime) game.press('Space')
      if (!lesson && game.t > game.bottomTime+.065) game.release('Space')
    }
    if (game.phase === 'air') {
      const ms = Math.round(game.t*1000)
      if (shape && !lesson && !ms) game.press(shape)
      if (taps.includes(ms)) game.press('ArrowUp')
      if (taps.includes(ms-65)) game.release('ArrowUp')
      if (ms === open) game.release(shape)
    }
    game.step()
  }
  return intro.concat(game.replay())
}

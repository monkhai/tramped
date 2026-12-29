import {MathUtils} from 'three'
import {poses, signed, standing} from '../flight.js'
import {matTop, standingPlane} from '../spring-bed.js'

const {clamp, lerp, smoothstep} = MathUtils
const landing = {...standing, shoulder:-16, spread:12}
// Hip + ankle flexion balances the knee bend so the soles stay flat.
const absorb = {...standing, hip:58, knee:83, ankle:-25, lean:19, lumbar:8, neck:-20,
  shoulder:96, spread:18, elbow:9}

// This starts at the bottom of the last scored contact. The bed still
// contains the energy of that landing. Let it lift the gymnast once, with
// no extra jump power, queued rotation or new input from the player.
export class OutBounce {
  constructor(game) {
    game.clearKeys()
    game.armed = 0
    game.queuedFlip = false
    game.bedTwists = null
    game.bedTapTimes = []
    game.powered = false
    this.start = game.total
    this.jump = game.count
    this.tilt = signed(game.angle)
    this.upright = game.angle-this.tilt
    this.done = false
  }

  guide(g) {
    const elapsed = g.total-this.start
    // A lost bed contact must never strand a completed score behind the
    // animation. Even the maximum legal bounce has landed within 3 s.
    if (g.phase==='miss'||elapsed>3) {
      this.done = true
      return
    }
    // Right the body during the push, preserving any whole revolutions.
    g.angle = this.upright + this.tilt*(1-smoothstep(elapsed,0,.13))
    if (g.count===this.jump) return
    if (g.phase==='air') {
      if (!this.lifted) {
        this.lifted = true
        // Counter sideways travel on takeoff. Keep the landing on the
        // same part of the bed even after a tilted tenth skill.
        const drift = clamp(g.vx*.12,-.14,.14)
        const target = clamp(g.x+drift*g.duration,-1.9,1.9)
        g.vx = g.dynamics.athlete.vel[0] = (target-g.x)/g.duration
      }
      const fraction = g.t/g.duration
      const sweep = smoothstep(fraction,.32,.96)
      // Open from overhead through a wide arc. Unpoint the toes last.
      this.pose = {...poses.takeoff,
        shoulder:lerp(180,landing.shoulder,sweep),
        spread:lerp(-3,landing.spread,sweep)+68*Math.sin(Math.PI*sweep),
        elbow:landing.elbow*sweep,
        ankle:lerp(poses.takeoff.ankle,0,smoothstep(fraction,.80,.99))}
      return
    }
    // Follow the real spring compression until its first reversal. Never
    // give the controller a second takeoff or another landing to judge.
    if (g.v>=0) {
      this.bottom = {time:g.total, level:g.hullY, airY:g.airY, heights:g.surface.heights.slice()}
      g.pendingLanding = null
      g.v = g.vx = g.rotation = g.spin = 0
    }
    this.bend(g.t)
  }

  bend(time) {
    // The knees continue to yield as the bed comes up under the feet.
    // The arms counterbalance the hips, then return to the sides.
    const load = smoothstep(time,0,.27)
    const stand = smoothstep(time,.31,.84)
    this.pose = {}
    for (const key in standing)
      this.pose[key] = lerp(lerp(landing[key],absorb[key],load),standing[key],stand)
  }

  settle(g,dt) {
    g.total += dt
    g.t += dt
    // A critically damped return to the sag under a standing athlete.
    // Start with zero velocity at maximum deflection and keep both soles
    // planted on the same mesh while the knees absorb the rebound.
    const t = (g.total-this.bottom.time)*14
    const weight = (1+t)*Math.exp(-t)
    const sag = .12
    g.hullY = lerp(-sag,this.bottom.level,weight)
    g.airY = lerp(standingPlane-matTop-sag,this.bottom.airY,weight)
    const heights = g.surface.heights
    const load = lerp(sag/Math.max(sag,-this.bottom.level),1,weight)
    for (let i=0;i<heights.length;i++) heights[i] = this.bottom.heights[i]*load
    g.depth = -Math.min(...heights)
    this.bend(g.t)
    this.done = g.t>=1.23
  }
}

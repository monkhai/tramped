import {judgedHalfTwists} from '../difficulty.js'
import {releaseTick} from '../release-flight.js'

// FIG TRA §§13–14, §21.4 and DMT §13. The game measures the pose in the air.
// Use Flight's 40 ms hold threshold to ignore momentary transitions.
const hold = .04
const tau = 2*Math.PI

export class Repetitions {
  constructor() {
    this.credited = []
    this.resetFlight()
  }
  resetFlight() {
    this.folds = []
    this.pauses = new Set()
    this.still = 0
  }
  observe(g) {
    if (g.phase!=='air') return
    const rotation = Math.abs(g.angle-g.startAngle)/tau
    // The rig stores flexion from straight. 45° here means a 135° joint
    // angle. Keep each tick so two brief folds cannot add up to a hold.
    const shape = g.pose.hip<45 ? 'straight' : g.pose.knee<45 ? 'pike' : 'tuck'
    this.folds.push({rotation,shape})
    if (g.twisting || !g.twist) this.still = 0
    else if (++this.still*releaseTick >= hold) this.pauses.add(Math.round(g.twist*2))
  }
  position({direction,shape},quarters) {
    if (quarters<3) return shape
    const multiple = quarters>=7
    const start = multiple ? (direction==='back' ? .25 : .375) : 0
    const end = quarters/4 - (multiple ? .5 : .375)
    let last, ticks = 0, position = 'straight'
    for (const fold of this.folds) {
      if (fold.rotation<start || fold.rotation>end) continue
      ticks = fold.shape===last ? ticks+1 : 1
      last = fold.shape
      if (ticks*releaseTick<hold) continue
      // The least difficult sustained position in the judging window counts.
      if (last==='tuck') return 'tuck'
      if (last==='pike') position = 'pike'
    }
    return position
  }
  phases(quarters,halves,samples) {
    if (quarters<7 || !halves) return ''
    // The engine samples cumulative twist at each complete somersault.
    // A continuous turn across a boundary is not a new split. An unclear
    // split must not create an extra way to earn difficulty.
    const boundaries = Math.floor((quarters+1)/4)-1
    const split = []
    for (let i=0;i<boundaries;i++) {
      const n = samples[i]*2
      if (!Number.isInteger(n) || (n>0 && n<halves && !this.pauses.has(n))) return null
      split.push(n)
    }
    return split.join(',')
  }
  judge(landing,samples) {
    const {from='feet',to='feet',flip,twist,direction} = landing
    const feet = from==='feet' && to==='feet'
    const quarters = feet ? 4*Math.round(flip) : Math.round(flip*4)
    const halves = judgedHalfTwists(twist)
    const shape = this.position(landing,quarters)
    // Tuck, pike and straddle jumps are named elements (§17.1.2).
    // Rotating elements have one position below the §14.5 thresholds.
    const shaped = (feet && !quarters && !twist) || (halves<=1 ? quarters>=3 : quarters>5)
    const key = [from,to,quarters ? direction : '',quarters,halves,shaped ? shape : ''].join('/')
    const phase = this.phases(quarters,halves,samples)
    const repeat = this.credited.some(prior => prior.key===key &&
      (phase===null || prior.phase===null || prior.phase===phase))
    if (!repeat) this.credited.push({key,phase})
    return {shape,quarters,halves,repeat}
  }
}

import {releaseTick} from '../release-flight.js'
import {springDefaults,maxStats} from '../spring-flight.js'
import {scoreElement} from '../score.js'

export const rulesVersion = 1
export const tickMs = releaseTick * 1000 / springDefaults.speed
export const trampolineSettings = Object.freeze({...springDefaults,...maxStats,
  unload:true,recover:true,progressive:true,auto:false,focus:false})

// The A key is an optional Free Play pose. Double Mini still produces
// puck when a player twists out of tuck, using the normal S and ↑ controls.
export const rankedControls = Object.freeze(['Space','ArrowLeft','ArrowRight','ArrowUp','KeyS','KeyD','KeyF'])

// Tramped points in hundredths. Only a completed turn counts. A twisting
// transition through puck is never a separate trampoline position or bonus.
function element(landing, dmt) {
  const {from,to,direction,twist,flip} = landing
  const quarters = Math.round(flip * 4)
  const halves = Math.floor(twist * 2 + 1e-6)
  const flips = Math.floor(quarters / 4)
  const {shape} = landing
  if (!dmt) {
    const {label,difficulty} = scoreElement(landing)
    if (shape==='puck' || (!difficulty && !Math.round(twist*4))) return null
    return {label,difficulty:difficulty*10,
      identity:[from,to,quarters ? direction : '',quarters,Math.round(twist*4),shape].join('/')}
  }
  if (!quarters && !halves) return null
  const position = flips && (shape === 'pike' || shape === 'straight') ? flips * 10 : 0
  const difficulty = 10 * (quarters + halves + flips) + position
  return {difficulty:difficulty * Math.max(1,flips)}
}

function centerPoints(metres) {
  const distance = Math.abs(metres)
  return distance <= .2 ? 100 : distance <= .5 ? 90 : distance <= 1 ? 70 : distance <= 1.5 ? 50 : 0
}

// The server and the display step the same initial game. There is no API
// for declaring a landing, substituting game state or choosing a window.
export class Attempt {
  constructor(event, game) {
    this.event = event
    this.game = game
    this.tick = 0
    this.target = event === 'dmt' ? 2 : 10
    this.limit = Math.floor((event === 'dmt' ? 20000 : 80000) / tickMs)
    this.landings = []
    this.seen = new Set()
    this.result = null
  }
  get count() { return this.landings.length }
  input(key, down, quarter = false) {
    if (down) this.game.press(key, quarter ? .25 : undefined)
    else this.game.release(key)
  }
  end(reason) {
    this.result = {state:'incomplete', reason, count:this.count}
  }
  complete(parts) {
    const points = Object.values(parts).reduce((a,b) => a+b, 0)
    if (!Number.isSafeInteger(points) || points < 1 || points > 10000) return this.end('Outside scoring limits')
    this.result = {state:'verified', points, parts, count:this.count}
  }
  advance(until) {
    const g = this.game
    while (this.tick < until && !this.result) {
      const jump = g.count
      g.step()
      this.tick++
      if (g.phase === 'miss') this.end(g.outcome?.message || g.notice || 'Missed landing')
      else if (this.event === 'dmt') this.pass(g)
      else {
        if (g.count !== jump) this.takeoff = this.tick
        if (g.pendingLanding && g.pendingLanding.jump !== this.contact?.jump) {
          this.contact = {jump:g.pendingLanding.jump, ticks:this.tick-this.takeoff, x:g.contactX}
        }
        if (g.lastLanding && g.lastLanding.jump !== this.last) this.trampoline(g.lastLanding)
      }
      if (this.tick >= this.limit && !this.result) this.end('Time limit reached')
    }
  }
  trampoline(landing) {
    this.last = landing.jump
    const {x,ticks} = this.contact
    if (!landing.ok || !Number.isFinite(x) || !Number.isInteger(ticks) || ticks < 1 || ticks > 520)
      return this.end('Invalid contact')
    const skill = element(landing, false)
    if (!skill) {
      if (this.count) this.end('A straight bounce broke the routine')
      else if (this.last >= 8) this.end('Start a skill within eight bounces')
      return
    }
    const difficulty = this.seen.has(skill.identity) ? 0 : skill.difficulty
    this.seen.add(skill.identity)
    this.landings.push({jump:this.last, label:skill.label, center:centerPoints(x), ticks, difficulty})
    if (this.count !== 10) return
    if (landing.to !== 'feet') return this.end('Finish the tenth skill on your feet')
    const sum = key => this.landings.reduce((total,item) => total+item[key],0)
    this.complete({center:sum('center'),flight:Math.round(sum('ticks') * releaseTick * 100),difficulty:sum('difficulty')})
  }
  pass(game) {
    if (game.steps.length > this.count) {
      const step = game.steps[this.count]
      const skill = element(step, true)
      if (!step.ok || !skill || step.leg !== (this.count ? 'Dismount' : 'Mount'))
        return this.end('Land a skill on both the mount and dismount')
      this.landings.push({leg:step.leg,difficulty:skill.difficulty})
    }
    if (!game.ended) return
    const {ok,zone,count,message} = game.outcome
    if (!ok || this.count !== 2) return this.end(message || 'Pass incomplete')
    const landing = ({A:1000,B:800,C:600})[zone] - 30 * count
    this.complete({landing,difficulty:this.landings[0].difficulty+this.landings[1].difficulty})
  }
}

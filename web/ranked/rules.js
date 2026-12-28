import {releaseTick} from '../release-flight.js'
import {springDefaults,maxStats} from '../spring-flight.js'
import {scoreElement} from '../score.js'
import {Repetitions} from './repetition.js'

export {rulesVersion} from './version.js'
export const tickMs = releaseTick * 1000 / springDefaults.speed
// Ranked Double Mini keeps the original manual Lift and current bed.
// Neither practice bed selection nor trial timing enters the verified pass.
export const dmtSettings = Object.freeze({auto:false})
export const trampolineSettings = Object.freeze({...springDefaults,...maxStats,
  unload:true,recover:true,progressive:true,auto:false,focus:false})

// The A key is an optional Free Play pose. Double Mini still produces
// puck when a player twists out of tuck, using the normal S and ↑ controls.
export const rankedControls = Object.freeze(['Space','ArrowLeft','ArrowRight','ArrowUp','KeyS','KeyD','KeyF'])

// Tramped points in hundredths. Only a completed turn counts. A twisting
// transition through puck is never a separate trampoline position or bonus.
function element(landing,dmt,judging,samples=[]) {
  if (!dmt && landing.shape==='puck') return null
  const {shape,quarters,halves,repeat} = judging.judge(landing,samples)
  // Keep the observation and the original credit separate. Copy the
  // samples before the next takeoff resets the flight.
  const {flip,twist,direction,twistShape,from,to,peak,facing} = landing
  const raw = {flip,twist,direction,from,to,peak,facing,shape:landing.shape,twistShape,
    somersaultTwists:[...samples]}
  const flips = Math.floor(quarters / 4)
  if (!dmt) {
    const {label,difficulty} = scoreElement({...landing,shape})
    if (!difficulty && !Math.round(landing.twist*4)) return null
    return {label,difficulty:repeat ? 0 : difficulty*10,repeat,judgedShape:shape,raw}
  }
  if (!quarters && !halves) return null
  const position = flips && (shape === 'pike' || shape === 'straight') ? flips * 10 : 0
  const difficulty = 10 * (quarters + halves + flips) + position
  return {difficulty:repeat ? 0 : difficulty * Math.max(1,flips),repeat,judgedShape:shape,raw}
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
    this.judging = new Repetitions()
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
    const repeats = this.landings.filter(skill=>skill.repeat).length
    if (repeats) this.result.repeats = repeats
  }
  advance(until) {
    const g = this.game
    while (this.tick < until && !this.result) {
      const jump = g.count
      g.step()
      this.tick++
      if (g.count!==jump) this.judging.resetFlight()
      this.judging.observe(g)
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
    const skill = element(landing,false,this.judging,this.game.somersaultTwists)
    if (!skill) {
      if (this.count) this.end('A straight bounce broke the routine')
      else if (this.last >= 8) this.end('Start a skill within eight bounces')
      return
    }
    this.landings.push({jump:this.last,x,center:centerPoints(x),ticks,...skill})
    if (this.count !== 10) return
    if (landing.to !== 'feet') return this.end('Finish the tenth skill on your feet')
    const sum = key => this.landings.reduce((total,item) => total+item[key],0)
    this.complete({center:sum('center'),flight:Math.round(sum('ticks') * releaseTick * 100),difficulty:sum('difficulty')})
  }
  pass(game) {
    if (game.steps.length > this.count) {
      const step = game.steps[this.count]
      const skill = element(step,true,this.judging,game.somersaultTwists)
      if (!step.ok || !skill || step.leg !== (this.count ? 'Dismount' : 'Mount'))
        return this.end('Land a skill on both the mount and dismount')
      this.landings.push({leg:step.leg,x:step.x,tilt:step.tilt,...skill})
    }
    if (!game.ended) return
    const {ok,zone,count,message} = game.outcome
    if (!ok || this.count !== 2) return this.end(message || 'Pass incomplete')
    const {travel,spin} = game.outcome
    this.landings[1].finish = {zone,steps:count,travel,spin}
    const landing = ({A:1000,B:800,C:600})[zone] - 30 * count
    this.complete({landing,difficulty:this.landings[0].difficulty+this.landings[1].difficulty})
  }
}

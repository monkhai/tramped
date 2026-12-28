import {readFileSync} from 'node:fs'
import {createKernel} from '../engine/wasm.js'
import {useEngine} from '../engine/runtime.js'
import {bodyMeter, poses} from '../web/flight.js'
import {SpringFlight} from '../web/spring-flight.js'
import {Pass} from '../web/dmt/pass.js'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'
import {Attempt, dmtSettings, trampolineSettings, tickMs, rankedControls} from '../web/ranked/rules.js'
export {build} from './build.js'

const wasm = readFileSync(new URL('../engine/tramped.wasm',import.meta.url))
useEngine(createKernel(wasm))
const clips = session(poses,await savedClips()).clips
const meter = bodyMeter()

export function simulation(event) {
  if (event !== 'trampoline' && event !== 'dmt') throw Error('Unknown event')
  const game = event === 'dmt' ? new Pass(dmtSettings,meter,clips) : new SpringFlight(trampolineSettings,meter,clips)
  game.recording = false
  return new Attempt(event, game)
}

const invalid = () => { throw new Error('Invalid control stream') }

// Each message is a single control edge or a heartbeat. The tick preserves
// key timing across small network delays. Server elapsed time bounds it.
export class LiveRun {
  constructor(event) {
    this.attempt = simulation(event)
    this.inputs = []
    this.frames = 0
    this.start = null
    this.last = null
    this.burst = 0
    this.window = 0
  }
  receive(frame, now) {
    const a = this.attempt
    if (a.result || !Array.isArray(frame) || ++this.frames > 1500) invalid()
    const [tick,key,down,quarter] = frame
    const beat = frame.length === 1
    if (!Number.isSafeInteger(tick) || tick < a.tick || tick > a.limit + 150) invalid()
    if (!beat && ((frame.length !== 3 && !(frame.length === 4 && key === 'ArrowUp' && down === 1 && quarter === 1)) ||
        !rankedControls.includes(key) || (down !== 0 && down !== 1) || this.inputs.length >= 512)) invalid()
    if (this.start === null) {
      if (tick !== 0 || key !== 'Space' || down !== 1) invalid()
      this.start = now
    }
    const elapsed = now - this.start
    const skew = tick * tickMs - elapsed
    if (skew > 150 || skew < -900 || (this.last !== null && now - this.last > 1250)) invalid()
    if (elapsed - this.window >= 1000) { this.window = elapsed; this.burst = 0 }
    if (++this.burst > 72 || (beat && tick === a.tick)) invalid()
    this.last = now
    a.advance(tick)
    if (!beat && !a.result) {
      if (a.game.keys.has(key) === Boolean(down)) invalid()
      a.input(key, down, quarter)
      this.inputs.push(frame)
    }
    return a.result
  }
  recording() {
    // Display names are calculated at read time. Private inputs have a
    // shorter lifetime than the ordered landing observations.
    const landings = this.attempt.landings.map(({label,...landing}) => landing)
    return {inputs:this.inputs,ticks:this.attempt.tick,landings}
  }
}

// Used only by the operator's offline review command.
export function inspectRecording(event, recording) {
  const attempt = simulation(event)
  for (const [tick,key,down,quarter] of recording.inputs) {
    attempt.advance(tick)
    attempt.input(key,down,quarter)
  }
  attempt.advance(recording.ticks)
  return {result:attempt.result,landings:attempt.landings}
}

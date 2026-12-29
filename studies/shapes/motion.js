import {session} from '../../transition/session.js'
import {bodyMeter, poses} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'
import {springFrame} from '../../web/visuals/spring-frame.js'
import {reach} from '../../web/film/reach.js'

export const shapes = ['straight', 'pike', 'tuck', 'twist']
export const sources = ['takeoff', ...shapes]
export const pairs = sources.flatMap(from => shapes.filter(to => to !== from).map(to => from + '-' + to))
export const defaultPair = 'takeoff-tuck'
export const directions = ['forward', 'backward']
export const title = word => word[0].toUpperCase() + word.slice(1)
export const groupName = from => from === 'takeoff' ? 'Tramp takeoff' : 'From ' + title(from)
export const label = id => id.split('-').map(title).join(' → ')
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

const keys = {straight: 'KeyF', pike: 'KeyD', tuck: 'KeyS'}
const arrows = {forward: 'ArrowRight', backward: 'ArrowLeft'}

// Record the same Free Play run a player can make with the keyboard.
// Only the input schedule and the two cut points belong to the studio.
// In particular, never substitute authored clip time for the game's clock.
export function record(game, id, direction) {
  if (!pairs.includes(id) || !directions.includes(direction)) throw RangeError('Unknown transition')
  const [from, to] = id.split('-')
  const first = from === 'takeoff' ? to : from
  const arrow = arrows[direction]
  const frames = []
  let ticks = 0
  function step() {
    game.step()
    if (++ticks > 3 / game.stepSize || game.phase === 'miss') {
      throw Error('Could not capture ' + id + ' ' + direction)
    }
    if (game.phase === 'bed' || game.count) {
      // Free Play fits the visible arm swing at display time, while measuring
      // the centre of mass from the original pose. Resolve the fit before
      // discarding the live controller's mutable curve, stroke and turn queue.
      const state = springFrame(game)
      const {stroke, incomingSpin, count} = game
      const time = game.total - (game.previousFrame ? game.stepSize * (1 - game.fraction) : 0)
      const shown = reach(state.pose, {...state, time, stroke, incomingSpin, count})
      const {turns, curve, pose, ...frame} = state
      frames.push({...frame, pose: {...pose}, displayPose: shown === pose ? undefined : shown,
        touchPose: stroke?.touch && {...stroke.touch}, finishing: !!game.outBounce?.pose})
    }
  }
  function until(done) {
    while (!done()) step()
  }
  function enter(shape) {
    if (shape === 'twist') {
      // Two airborne half-turn taps trigger Free Play's arm wrap.
      // Cut at the middle of the real full twist, while the arms are in.
      const tap = ticks
      for (const offset of [0, 15]) {
        until(() => ticks === tap + offset)
        game.press('ArrowUp')
        until(() => ticks === tap + offset + 5)
        game.release('ArrowUp')
      }
      until(() => game.twist >= .5)
    } else {
      game.press(keys[shape])
      until(() => !game.turns.length && game.activeShape === shape && !game.curve)
    }
    // At an exact tick boundary Free Play draws the preceding tick.
    step()
  }

  game.press('Space')
  game.press(arrow)
  until(() => game.stage === 'rebound')
  game.release(arrow)
  if (first !== 'twist') game.press(keys[first])
  until(() => game.count === 1)
  const lift = frames.length - 1
  let start = 0
  for (let i = 1; i < lift; i++) if (frames[i].airY < frames[start].airY) start = i
  enter(first)
  if (from !== 'takeoff') {
    start = frames.length - 1
    if (keys[first]) game.release(keys[first])
    enter(to)
  }

  return {id, direction, frames: frames.slice(start), lift: from === 'takeoff' ? lift - start : null,
    step: game.stepSize, speed: game.timeScale}
}

// A clean controller per take keeps playback, scrubbing and previous
// selections out of the inputs. Use the same saved clips as web/practice.js.
export function recordings(saved = typeof __CLIPS__ === 'undefined' ? {} : __CLIPS__) {
  const meter = bodyMeter()
  const {clips} = session(poses, saved)
  const takes = new Map()
  return (id, direction) => {
    const key = id + '/' + direction
    if (!takes.has(key)) takes.set(key, record(createPracticeFlight(meter, clips), id, direction))
    return takes.get(key)
  }
}

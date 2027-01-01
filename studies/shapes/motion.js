import {session} from '../../transition/session.js'
import {bodyMeter, poses} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'
import {releaseTick} from '../../web/release-flight.js'
import {previewFlight, springFrame} from '../../web/visuals/spring-frame.js'
import {reach} from '../../web/film/reach.js'

export const shapes = ['straight', 'pike', 'tuck', 'twist']
export const sources = ['takeoff', 'set', ...shapes]
export const targets = from => from === 'set' ? ['tuck', 'pike'] : shapes.filter(to => to !== from)
export const transitions = sources.flatMap(from => targets(from).map(to => from + '-' + to))
export const isSetFold = id => id === 'set-tuck' || id === 'set-pike'
// Set needs the live exit fit for the selected athlete in the workspace.
export const pairs = transitions.filter(id => !isSetFold(id))
export const defaultPair = 'takeoff-tuck'
export const directions = ['forward', 'backward']
export const entries = ['blind', 'visible']
export const studies = [...entries.map(side => 'entry/' + side), ...directions.map(side => 'exit/' + side)]
export const isStudy = id => id === 'entry' || id === 'exit'
export const isFold = id => isSetFold(id) || id === 'straight-tuck' || id === 'straight-pike'
// An explicit Free Play selection is still part of a fold comparison.
// A plain link keeps the separate direction histories of ordinary takes.
export const validMotion = (id, motion) => motion === undefined ||
  (isFold(id) && (motion === 'study' || motion === 'game'))
export const isTakeoff = id => shapes.some(shape => id === 'takeoff-' + shape)
export const isBackwardTakeoff = (id, direction) => direction === 'backward' && isTakeoff(id)
export const validTwistArms = (id, direction, arms) => id === 'takeoff-twist' && direction === 'backward' &&
  (arms === 'bent' || arms === 'straight')
export const keyStep = releaseTick * 1000
export const maxKeyMs = 300
export const validKeyTime = ms => Number.isInteger(ms) && ms >= 0 && ms <= maxKeyMs && ms % keyStep === 0
export const validTake = (id, direction) => isStudy(id)
  ? studies.includes(id + '/' + direction)
  : transitions.includes(id) && directions.includes(direction)
export const title = word => word[0].toUpperCase() + word.slice(1)
export const groupName = from => from === 'takeoff' ? 'Tramp takeoff' : from === 'set' ? 'From Set · Hold A' : 'From ' + title(from)
export const label = (id, direction) => isStudy(id) ? title(direction) + ' ' + id : id.split('-').map(title).join(' → ')
export const takeName = ({id, direction}) => isStudy(id) ? label(id, direction) : title(direction) + ' · ' + label(id)
export const defaultRate = (id, direction) => isStudy(id) || isSetFold(id) || isBackwardTakeoff(id, direction) ? .1 : 1
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

const keys = {straight: 'KeyF', pike: 'KeyD', tuck: 'KeyS'}
export const takeoffKey = id => keys[id.split('-')[1]] ?? 'ArrowUp'
const arrows = {forward: 'ArrowRight', backward: 'ArrowLeft'}

// Use the previous skill's direction relative to the gymnast. Turning a
// half twist reverses the landing, regardless of the next takeoff.
export function entrySide({direction, twist}) {
  const halves = twist * 2
  if (!['front', 'back'].includes(direction) || !Number.isInteger(halves)) throw RangeError('Expected a completed flip')
  return entries[((direction === 'back' ? 1 : 0) + Math.abs(halves)) % 2]
}

export function lowest(frames, from, to) {
  let bottom = from
  for (let i = from + 1; i < to; i++) if (frames[i].airY < frames[bottom].airY) bottom = i
  return bottom
}

// Record the same Free Play run a player can make with the keyboard.
// Only the input schedule and the two cut points belong to the studio.
// In particular, never substitute authored clip time for the game's clock.
export function record(game, id, direction) {
  if (!validTake(id, direction) || isSetFold(id)) throw RangeError('Unknown recording')
  const [from, to] = id.split('-')
  const first = from === 'takeoff' ? to : from
  const frames = []
  let ticks = 0, capture = false
  function step() {
    game.step()
    if (++ticks > 3 / game.stepSize || game.phase === 'miss') {
      throw Error('Could not capture ' + id + ' ' + direction)
    }
    if (capture) {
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
  function cut(start, end, marks) {
    return {id, direction, frames: frames.slice(start, end), firstTick: ticks - frames.length + start + 1,
      step: game.stepSize, speed: game.timeScale, lift: null, ...marks}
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
  if (isStudy(id)) {
    // A 410 ms charge on the opening drop gives an untwisted single.
    // Leave the shape keys up through the whole return. Charge another
    // flip on descent and commit it on the second rebound.
    const arrow = id === 'entry' ? (direction === 'blind' ? arrows.forward : arrows.backward) : arrows[direction]
    until(() => ticks === 31)
    game.press(arrow)
    until(() => ticks === 113)
    game.release(arrow)
    until(() => game.count === 1 && game.stage === 'fall')
    capture = true
    game.press(arrow)
    // The released sheet settles before this return, while the collision
    // grid can still be ringing. Mark the sampled foot crossing the cloth.
    until(() => frames.at(-1)?.hullY <= 0)
    const contact = frames.length - 1
    until(() => game.stage === 'rebound')
    game.release(arrow)
    until(() => game.count === 2 && frames.at(-1).hullY > 0)
    const landing = game.lastLanding
    if (landing?.to !== 'feet' || (id === 'entry' && entrySide(landing) !== direction)) {
      throw Error('Unexpected landing for ' + label(id, direction))
    }
    const bottom = lowest(frames, contact, frames.length - 1)
    // Keep the actual approach to this rebound. The exit can then
    // pick up the approved entry at the same tick, even after a twist.
    // DMT's open approach window defines the cut only, not the pose.
    const lead = Math.round(.215 / game.stepSize)
    const entry = {...cut(contact - lead, bottom + 1, {contact: lead}), id: 'entry', direction: entrySide(landing)}
    if (id === 'entry') return entry
    return cut(bottom, frames.length, {lift: frames.length - 1 - bottom, entry})
  }

  const arrow = arrows[direction]
  game.press(arrow)
  until(() => game.phase === 'bed')
  capture = true
  until(() => game.stage === 'rebound')
  game.release(arrow)
  if (first !== 'twist') game.press(keys[first])
  until(() => game.count === 1)
  const lift = frames.length - 1
  let start = lowest(frames, 0, lift)
  enter(first)
  if (from !== 'takeoff') {
    start = frames.length - 1
    if (keys[first]) game.release(keys[first])
    enter(to)
    if (id === 'straight-pike') {
      // The pike study closes 40 ms later. Keep drawing the real held
      // pike so both motions can be inspected at the same flight tick.
      const arrival = frames.length - 1 - start
      const end = ticks + Math.round(.04 / game.stepSize)
      until(() => ticks === end)
      return cut(start, frames.length, {arrival})
    }
  }

  return cut(start, frames.length, {lift: from === 'takeoff' ? lift - start : null})
}

// Keep the last supported tick so dragging the first tap only replays
// the flight. A tap at zero queues before takeoff is confirmed.
function twistRecorder(game, take) {
  const lift = take.firstTick - 1 + take.lift
  const arrow = arrows[take.direction]
  game.press('Space')
  game.press(arrow)
  for (let i = 0; i < lift; i++) {
    if (game.stage === 'rebound' && game.keys.has(arrow)) game.release(arrow)
    game.step()
  }
  return (arms, delay, ticks) => {
    const flight = previewFlight(game)
    // Two half turns in either case. The actual controller picks the
    // arm position from the spacing (75 or 150 ms of simulation time).
    const second = delay + (arms === 'bent' ? 15 : 30)
    const frames = []
    for (let i = 0; i <= ticks; i++) {
      if (i === delay || i === second) flight.press('ArrowUp')
      if (i === delay + 5 || i === second + 5) flight.release('ArrowUp')
      flight.step()
      const {angle, visualAngle, spin, yaw, pose} = springFrame(flight)
      frames.push({angle, visualAngle, spin, yaw, pose})
    }
    return frames
  }
}

// A clean controller per take keeps playback, scrubbing and previous
// selections out of the inputs. Use the same saved clips as web/practice.js.
export function recordings(saved = typeof __CLIPS__ === 'undefined' ? {} : __CLIPS__) {
  const meter = bodyMeter()
  const {clips} = session(poses, saved)
  const takes = new Map()
  function read(id, direction) {
    const key = id + '/' + direction
    if (!takes.has(key)) takes.set(key, record(createPracticeFlight(meter, clips), id, direction))
    return takes.get(key)
  }
  let replay
  read.twist = (arms, delay, ticks) => {
    replay ??= twistRecorder(createPracticeFlight(meter, clips), read('takeoff-twist', 'backward'))
    return replay(arms, delay, ticks)
  }
  read.practice = () => createPracticeFlight(meter, clips)
  return read
}

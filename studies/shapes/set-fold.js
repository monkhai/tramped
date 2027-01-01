import {reach} from '../../web/film/reach.js'
import {springFrame} from '../../web/visuals/spring-frame.js'
import {contactMotion} from './free-play.js'
import {isSetFold, takeoffKey, validTake} from './motion.js'
import {duration} from './takeoff-pose.js'

// Hold A through the push and let the exit settle. The live controller
// records A as Shift. The arms and back come from the same display pass
// as Free Play, including the difference between a front and a back.
export function recordSetFold(game, athlete, id, direction) {
  if (!isSetFold(id) || !validTake(id, direction)) throw RangeError('Choose a Set transition')
  const draw = contactMotion(athlete)
  const arrow = direction === 'forward' ? 'ArrowRight' : 'ArrowLeft'
  const step = game.stepSize
  const ticks = seconds => Math.round(seconds / step)
  const setRelease = ticks(.05)
  const arrival = setRelease + ticks(duration[id.split('-')[1]])
  game.settings.controlledTravel = true
  game.press('Space')
  game.press(arrow)
  while (!game.count) {
    if (game.stage === 'rebound' && game.keys.has(arrow)) {
      game.release(arrow)
      game.press('Shift')
    }
    game.step()
    if (game.total > 2 || game.fall) throw Error('Could not record Set')
  }
  // Give the front time to finish opening after toe-off. At an exact
  // tick boundary the renderer draws the previous simulation tick.
  for (let i = 0; i < ticks(.18); i++) game.step()
  const firstTick = Math.round(game.total / step) + 1
  const frames = []
  for (let i = 0; i <= arrival; i++) {
    if (i === setRelease) {
      game.release('Shift')
      game.press(takeoffKey(id))
    }
    game.step()
    const state = springFrame(game)
    state.time = game.total - step
    const {stroke, incomingSpin, count} = game
    const ordinary = reach(state.pose, {...state, stroke, incomingSpin, count})
    const shown = draw(game, state, ordinary)
    const {turns, curve, ...frame} = state
    frames.push({...frame, pose: {...(shown?.pose ?? ordinary)}})
  }
  return {id, direction, frames, firstTick, step, speed: game.timeScale, lift: null, setRelease, arrival}
}

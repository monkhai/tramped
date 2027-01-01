import {clamp, defaultPair, defaultRate, directions, isBackwardTakeoff, isSetFold, isStudy, validMotion, validTwistArms} from './motion.js'
import {contactTake} from './contact-pose.js'
import {halfway, straightFold} from './straight-fold.js'
import {recordSetFold} from './set-fold.js'
import {backwardTakeoffs} from './takeoff-pose.js'
import {entryTrials} from './free-play.js'
import {entryQuery} from './entry-settings.js'

// Keep review settings in this tab. The recordings themselves remain untouched.
export function workspaces(read, athlete) {
  const selected = new Map(directions.map(direction => [direction, defaultPair]))
  const positions = new Map()
  const motions = new Map()
  let takeoff, testEntry, testKey, result
  let lastDirection = 'forward'

  function resolve({id, direction, keyMs = 0, arms, trial, motion = isSetFold(id) ? 'study' : undefined}) {
    if (arms !== undefined && !validTwistArms(id, direction, arms)) throw RangeError('Invalid twist arms')
    if (!validMotion(id, motion)) throw RangeError('Invalid fold study')
    if (trial) {
      if (id !== 'entry' || direction !== 'visible') throw RangeError('Choose visible entry')
      const key = entryQuery(trial)
      testEntry ??= entryTrials(read.practice, athlete)
      if (testKey !== key) {
        result = testEntry(trial)
        testKey = key
      }
      return result
    }
    const foldStudy = motion === 'study'
    const key = id + '/' + direction + (arms === 'straight' ? '/straight' : '')
      + (foldStudy ? '/study' : '')
    if (isBackwardTakeoff(id, direction)) {
      // Keep the most recent flight for each arm position so toggling
      // back at the same frame doesn't have to recalculate the motion.
      takeoff ??= backwardTakeoffs(read, athlete)
      if (motions.get(key)?.keyMs !== keyMs) motions.set(key, takeoff(id, keyMs, arms))
    } else if (!motions.has(key)) {
      if (foldStudy) {
        const recording = resolve({id, direction, motion: 'game'})
        motions.set(key, straightFold(recording, athlete))
      } else if (isSetFold(id)) {
        motions.set(key, recordSetFold(read.practice(), athlete, id, direction))
      } else {
        const recording = read(id, direction)
        motions.set(key, isStudy(id) ? contactTake(recording, athlete) : recording)
      }
    }
    return motions.get(key)
  }

  function open({id, direction, frame, motion = isSetFold(id) ? 'study' : undefined, rate = motion ? .1 : defaultRate(id, direction), camera, keyMs, arms, trial}) {
    const take = resolve({id, direction, keyMs, arms, trial, motion})
    const last = take.frames.length - 1
    const start = take.lift ?? 0
    // Open in the arm sweep, fold or wrap, where moving the key changes
    // the pose on screen. First play still starts at full compression.
    const sample = start && !id.endsWith('-twist') ? .75 : .5
    const initial = trial ? Math.round((take.trial.first + take.contact) / 2)
      : motion ? halfway(take)
      : isStudy(id) ? take.contact ?? 0
      : id === 'takeoff-straight' && take.keyFrame !== undefined ? start + 30
      : Math.round(start + ((take.arrival ?? last) - start) * sample)
    return {id, direction, rate, camera, motion, arms: take.arms, keyMs: take.keyMs, trial, loop: false, preset: 0, fresh: frame === undefined,
      frame: frame === undefined ? initial : clamp(frame, 0, last)}
  }

  function remember(position, camera) {
    const {id, direction} = position
    if (!isStudy(id)) {
      lastDirection = direction
      selected.set(direction, id)
    }
    positions.set(id + '/' + direction, {...position, camera: camera ?? position.camera})
  }

  function resume({direction, id = selected.get(direction), ...link}) {
    return positions.get(id + '/' + direction) ?? open({id, direction, ...link})
  }
  return {open, remember, resume, resolve, get lastDirection() { return lastDirection }}
}

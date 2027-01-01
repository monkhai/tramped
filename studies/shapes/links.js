import {defaultPair, defaultRate, isBackwardTakeoff, isStraightFold, isStudy, validKeyTime, validTake, validMotion, validTwistArms} from './motion.js'
import {charges, entryQuery, entrySettings, validEntrySetting} from './entry-settings.js'

export const speeds = [.1, .25, .5, 1]

// Older shared links can include a version before the frame. Only
// consume it on routes where that version existed.
function legacyVersion(id, direction, token) {
  if (id === 'entry' && direction === 'blind') return token === 'v2' || token === 'v3'
  return token === 'v1' && (isStudy(id) || isBackwardTakeoff(id, direction))
}

// A shared take can specify the input tick. Its pose and rotation are
// always recomputed from the same launch on the receiving device.
export function readPosition(hash) {
  const [route, options] = hash.slice(1).split(/\?(.*)/)
  const [id, mode, ...path] = route.split('/')
  // Old comparisons used the forward timeline. Keep its frame addressable
  // without seeding the backward workspace with the same review settings.
  const direction = mode === 'both' && !isStudy(id) ? 'forward' : mode
  if (legacyVersion(id, direction, path[0])) path.shift()
  const [frame, rate, camera, ...rest] = path
  const fallback = {id: defaultPair, direction: 'forward', rate: 1}
  if (!id && !hash) return fallback
  if (!validTake(id, direction) || rest.length ||
      (frame !== undefined && !/^\d{1,5}$/.test(frame)) || (rate && !speeds.includes(+rate))) {
    return {...fallback, invalid: true}
  }
  const position = {id, direction, rate: rate ? +rate : defaultRate(id, direction), frame: frame === undefined ? undefined : +frame}
  if (options !== undefined && id === 'entry' && direction === 'visible') {
    const params = new URLSearchParams(options)
    if (!Object.hasOwn(charges, params.get('sample')) || [...params].some(([key, value]) =>
      params.getAll(key).length > 1 || (key !== 'sample' &&
        (!/^\d{2,3}$/.test(value) || !validEntrySetting(key, +value))))) {
      return {...fallback, invalid: true}
    }
    position.trial = entrySettings(params)
  } else if (options !== undefined && isStraightFold(id)) {
    const params = new URLSearchParams(options)
    const motion = params.get('motion')
    if ([...params].length !== 1 || !validMotion(id, motion)) return {...fallback, invalid: true}
    position.motion = motion
    if (!rate) position.rate = .1
  } else if (options !== undefined) {
    const params = new URLSearchParams(options)
    const key = params.get('key'), arms = params.get('arms')
    const count = [...params].length
    if (!isBackwardTakeoff(id, direction) || !count ||
        count !== Number(key !== null) + Number(arms !== null) ||
        (key !== null && (!/^\d{1,3}$/.test(key) || !validKeyTime(+key))) ||
        (arms !== null && !validTwistArms(id, direction, arms))) return {...fallback, invalid: true}
    if (+key) position.keyMs = +key
    if (arms) position.arms = arms
  }
  if (mode === 'both') position.legacy = true
  if (camera) {
    const parts = camera.split(',').map(Number)
    const [azimuth, polar, zoom] = parts
    if (parts.length === 3 && parts.every(Number.isFinite) && Math.abs(azimuth) <= Math.PI &&
        polar >= 0 && polar <= Math.PI && zoom >= .55 && zoom <= 3.5) {
      position.camera = {azimuth, polar, zoom}
    }
  }
  return position
}

export function takePath({id, direction, keyMs = 0, arms, trial, motion}, ...parts) {
  if (!validTake(id, direction)) throw RangeError('Choose a valid take')
  if (keyMs !== 0 && (!isBackwardTakeoff(id, direction) || !validKeyTime(keyMs))) {
    throw RangeError('Choose a valid key time')
  }
  if (arms !== undefined && !validTwistArms(id, direction, arms)) throw RangeError('Choose valid twist arms')
  if (!validMotion(id, motion)) throw RangeError('Invalid fold study')
  const params = new URLSearchParams()
  if (keyMs) params.set('key', keyMs)
  if (arms === 'straight') params.set('arms', arms)
  if (motion) params.set('motion', motion)
  if (trial && (id !== 'entry' || direction !== 'visible')) throw RangeError('Choose visible entry')
  const query = trial ? entryQuery(trial) : params.toString()
  return [id, direction, ...parts].join('/') + (query ? '?' + query : '')
}

export function frameLink(href, position) {
  const {frame, rate, camera, athlete} = position
  const url = new URL(href)
  url.searchParams.set('athlete', athlete)
  const parts = [frame, rate]
  if (camera) parts.push([camera.azimuth, camera.polar, camera.zoom].join(','))
  url.hash = takePath(position, ...parts)
  return url.href
}

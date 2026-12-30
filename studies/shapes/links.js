import {defaultPair, defaultRate, isStudy, validTake} from './motion.js'
import {validDraft} from './contact-pose.js'

export const speeds = [.1, .25, .5, 1]

// A blind entry can name a built-in approach before its tick number.
// Links never carry joint angles or timing overrides.
export function readPosition(hash) {
  const [id, mode, ...path] = hash.slice(1).split('/')
  // Old comparisons used the forward timeline. Keep its frame addressable
  // without seeding the backward workspace with the same review settings.
  const direction = mode === 'both' && !isStudy(id) ? 'forward' : mode
  const draft = validDraft(id, direction, path[0]) ? path.shift() : undefined
  const [frame, rate, camera, ...rest] = path
  const fallback = {id: defaultPair, direction: 'forward', rate: 1}
  if (!id && !hash) return fallback
  if (!validTake(id, direction) || rest.length ||
      (frame !== undefined && !/^\d{1,5}$/.test(frame)) || (rate && !speeds.includes(+rate))) {
    return {...fallback, invalid: true}
  }
  const position = {id, direction, rate: rate ? +rate : defaultRate(id), frame: frame === undefined ? undefined : +frame}
  if (draft) position.draft = draft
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

export function takePath({id, direction, draft}) {
  if (!validTake(id, direction)) throw RangeError('Choose a valid take')
  if (draft && !validDraft(id, direction, draft)) throw RangeError('Unknown contact draft')
  return id + '/' + direction + (draft ? '/' + draft : '')
}

export function frameLink(href, position) {
  const {frame, rate, camera, athlete} = position
  const url = new URL(href)
  url.searchParams.set('athlete', athlete)
  const parts = [takePath(position), frame, rate]
  if (camera) parts.push([camera.azimuth, camera.polar, camera.zoom].join(','))
  url.hash = parts.join('/')
  return url.href
}

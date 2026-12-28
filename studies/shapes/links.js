import {defaultPair, directions, pairs} from './motion.js'

export const speeds = [.1, .25, .5, 1]
export const modes = [...directions, 'both']

// Links address a recorded tick. They never carry poses or timing overrides.
export function readPosition(hash) {
  const [id, mode, frame, rate, camera, ...rest] = hash.slice(1).split('/')
  const fallback = {id: defaultPair, mode: 'forward', rate: 1}
  if (!id && !hash) return fallback
  if (!pairs.includes(id) || !modes.includes(mode) || rest.length ||
      (frame !== undefined && !/^\d{1,5}$/.test(frame)) || (rate && !speeds.includes(+rate))) {
    return {...fallback, invalid: true}
  }
  const position = {id, mode, rate: rate ? +rate : 1, frame: frame === undefined ? undefined : +frame}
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

export function frameLink(href, {id, mode, frame, rate, camera, athlete}) {
  const url = new URL(href)
  url.searchParams.set('athlete', athlete)
  const parts = [id, mode, frame, rate]
  if (camera) parts.push([camera.azimuth, camera.polar, camera.zoom].join(','))
  url.hash = parts.join('/')
  return url.href
}

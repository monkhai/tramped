import {clamp, defaultPair, defaultRate, directions, isStudy} from './motion.js'

// Keep review settings in this tab. The recordings themselves remain untouched.
export function workspaces(read) {
  const selected = new Map(directions.map(direction => [direction, defaultPair]))
  const positions = new Map()
  let lastDirection = 'forward'

  function open({id, direction, frame, draft, rate = defaultRate(id), camera}) {
    const take = read(id, direction)
    const last = take.frames.length - 1
    const start = take.lift ?? 0
    // Pause on the fold for inspection. First play starts at frame zero.
    const sample = start && !id.endsWith('-twist') ? .75 : .5
    const initial = isStudy(id) ? take.contact ?? 0 : Math.round(start + (last - start) * sample)
    return {id, direction, rate, camera, draft, loop: false, preset: 0, fresh: frame === undefined,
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
  return {open, remember, resume, get lastDirection() { return lastDirection }}
}

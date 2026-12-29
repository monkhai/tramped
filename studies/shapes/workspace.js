import {clamp, defaultPair, directions} from './motion.js'

// Keep review settings in this tab. The recordings themselves remain untouched.
export function workspaces(read) {
  const libraries = new Map(directions.map(direction => [direction, {
    selected: defaultPair, positions: new Map()
  }]))

  function open({id, direction, frame, rate = 1, camera}) {
    const take = read(id, direction)
    const last = take.frames.length - 1
    const start = take.lift ?? 0
    // Pause on the fold for inspection. First play starts at frame zero.
    const sample = start && !id.endsWith('-twist') ? .75 : .5
    return {id, direction, rate, camera, loop: false, preset: 0, fresh: frame === undefined,
      frame: frame === undefined ? Math.round(start + (last - start) * sample) : clamp(frame, 0, last)}
  }

  function remember(position, camera) {
    const library = libraries.get(position.direction)
    library.selected = position.id
    library.positions.set(position.id, {...position, camera: camera ?? position.camera})
  }

  function resume({direction, id = libraries.get(direction).selected, ...link}) {
    return libraries.get(direction).positions.get(id) ?? open({id, direction, ...link})
  }
  return {open, remember, resume}
}

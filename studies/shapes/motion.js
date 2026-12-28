import {groups, limits} from '../../pose/poses.js'
import {fps, makeClip, sample} from '../../transition/motion.js'
import {keyFrames, maxFrames} from '../../transition/clips.js'
import {Flight, poses} from '../../web/flight.js'
export {fps}
export {maxFrames, minLength as minFrames, retime as changeLength} from '../../transition/clips.js'

// This list is deliberately independent of game inputs and Pose Studio.
export const shapes = ['straight', 'pike', 'tuck', 'twist']
export const pairs = shapes.flatMap(from => shapes.filter(to => to !== from).map(to => from + '-' + to))
export const directions = ['forward', 'backward']
export const title = word => word[0].toUpperCase() + word.slice(1)
export const label = id => id.split('-').map(title).join(' → ')
export const reverse = id => id.split('-').reverse().join('-')
export const slot = ({id, direction}) => id + '/' + direction
export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value))
export const curves = {
  'Linear': [0, 0, 1, 1],
  'Ease in': [.42, 0, 1, 1],
  'Ease out': [0, 0, .58, 1],
  'Ease in-out': [.36, .14, .64, .86]
}

const channels = rows => rows.flatMap(row => row.slice(1, 4))
const tracks = {
  Arms: channels(groups[2][2]),
  Torso: channels(groups[0][2]),
  Hips: channels(groups[1][2].slice(0, 1)),
  Knees: channels(groups[1][2].slice(1))
}

const smooth = t => t * t * (3 - 2 * t)

// The game wraps its arms on top of a straight body. Release the wrap before
// reaching the shins, or finish opening the fold before drawing the arms in.
// Keep the authored paths for the other joints, including wrist clearance.
function twistClip(id) {
  const exit = id.startsWith('twist-')
  const pair = id.replace('twist', 'straight')
  const fold = pair === 'straight-straight' ? null : reference(pair)
  const frames = fold ? fold.frames + 6 : 16
  const keys = {}
  const flight = new Flight({}, () => 1)
  for (let f = 0; f <= frames; f++) {
    const t = exit ? f : frames - f
    const pose = fold ? sample(fold, exit ? f - 6 : f) : {...poses.straight}
    const weight = smooth(clamp(1 - t / (fold ? 12 : frames), 0, 1))
    if (weight) {
      // Use Flight's actual wrap, with opposite head and chest leads on
      // release. Keep the result editable even with a custom starting clip.
      const lead = (exit ? -4 : 4) * weight * (1 - weight)
      flight.wrapArms(weight, lead, undefined, pose)
      for (const joint in pose) pose[joint] = clamp(flight.pose[joint], ...limits[joint])
    }
    keys[f] = pose
  }
  return {id, frames, keys}
}

const references = new Map()
export function reference(id) {
  if (!pairs.includes(id)) throw RangeError('Unknown shape transition')
  if (!references.has(id)) {
    const saved = typeof __CLIPS__ === 'undefined' ? null : __CLIPS__[id]
    references.set(id, id.includes('twist') ? twistClip(id) : saved ?? makeClip(id, poses))
  }
  return references.get(id)
}

export function startingDraft(id = pairs[0], direction = directions[0]) {
  if (!directions.includes(direction)) throw RangeError('Unknown direction')
  const clip = reference(id)
  // Starting points for review. A front leads with the upper body, a back
  // with the legs. Neither recipe changes the running game's animation.
  const forward = direction === 'forward'
  const windows = {}
  for (const [name, fields] of Object.entries(tracks)) {
    const moving = Object.values(clip.keys).some(p => fields.some(k => p[k] !== clip.keys[0][k]))
    if (!moving) continue
    const upper = name === 'Arms' || name === 'Torso'
    windows[name] = upper === forward ? [0, 95] : [5, 100]
  }
  if (id.includes('twist')) {
    windows.Turn = id.startsWith('twist-') ? [0, 60] : [40, 100]
    if (id.includes('straight')) windows.Turn = [0, 100]
  }
  const frames = Math.min(maxFrames, clip.frames)
  return {id, direction, frames, curve: curves['Ease in-out'], windows,
    turn: windows.Turn ? 180 : 0, keys: {0: {}, [frames]: {}}}
}

// The graph is a cubic Bézier in (time, progress). Invert its x component
// before evaluating y, including the vertical tangents at x=0 or x=1.
const cubic = (t, a, b) => 3 * t * (1 - t) * ((1 - t) * a + t * b) + t ** 3
export function progress(t, [x1, y1, x2, y2]) {
  if (t <= 0 || t >= 1 || (x1 === y1 && x2 === y2)) return clamp(t, 0, 1)
  let lo = 0, hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (cubic(mid, x1, x2) < t) lo = mid
    else hi = mid
  }
  return cubic((lo + hi) / 2, y1, y2)
}

function automatic(draft, frame) {
  const clip = reference(draft.id)
  const pose = {...clip.keys[0]}
  const percent = 100 * frame / draft.frames
  let yaw = 0
  for (const [track, [start, end]] of Object.entries(draft.windows)) {
    const u = progress((percent - start) / (end - start), draft.curve)
    if (track === 'Turn') {
      yaw = draft.turn * (draft.id.startsWith('twist-') ? u - 1 : u)
    } else {
      const p = sample(clip, u * clip.frames)
      for (const joint of tracks[track]) pose[joint] = p[joint]
    }
  }
  return {pose, yaw}
}

// An edit pins a joint angle in output time. Interpolate the difference
// from the timed motion, so unedited joints keep following their own tracks.
// Recompute offsets on a timing change to keep the keyed angles exact.
export function motion(draft) {
  const offsets = new Map()
  for (const [f, pins] of Object.entries(draft.keys)) {
    if (!Object.keys(pins).length) continue
    const base = automatic(draft, Number(f)).pose
    for (const [joint, value] of Object.entries(pins)) {
      if (!offsets.has(joint)) offsets.set(joint, [])
      offsets.get(joint).push({frame: Number(f), delta: value - base[joint]})
    }
  }
  // An elbow key must not split the interpolation of a hip adjustment.
  // Integer object keys arrive in ascending order, including the two ends.
  for (const points of offsets.values()) {
    if (points[0].frame !== 0) points.unshift({frame: 0, delta: 0})
    if (points.at(-1).frame !== draft.frames) points.push({frame: draft.frames, delta: 0})
  }
  return frame => {
    frame = clamp(frame, 0, draft.frames)
    const result = automatic(draft, frame)
    for (const [joint, points] of offsets) {
      const i = Math.max(1, points.findIndex(p => p.frame >= frame))
      const a = points[i - 1], b = points[i]
      const t = smooth((frame - a.frame) / (b.frame - a.frame))
      const delta = (1 - t) * a.delta + t * b.delta
      result.pose[joint] = draft.keys[frame]?.[joint] ??
        clamp(result.pose[joint] + delta, ...limits[joint])
    }
    return result
  }
}

export function pin(draft, frame, patch) {
  // Add key captures the entire pose. A direct joint edit pins just that joint.
  const pins = patch ? {...draft.keys[frame], ...patch} : motion(draft)(frame).pose
  return {...draft, keys: {...draft.keys, [frame]: pins}}
}

export function unpin(draft, frame, joint) {
  const pins = {...draft.keys[frame]}
  delete pins[joint]
  return Object.keys(pins).length
    ? {...draft, keys: {...draft.keys, [frame]: pins}}
    : removeKey(draft, frame)
}

export function removeKey(draft, frame) {
  const keys = {...draft.keys}
  if (frame === 0 || frame === draft.frames) keys[frame] = {}
  else delete keys[frame]
  return {...draft, keys}
}

export function moveKey(draft, from, to) {
  const times = keyFrames(draft)
  const i = times.indexOf(from)
  if (!Number.isInteger(to) || to === from || i <= 0 || i === times.length - 1 ||
      to <= times[i - 1] || to >= times[i + 1]) return draft
  return {...draft, keys: {...removeKey(draft, from).keys, [to]: draft.keys[from]}}
}

// Include a sampled clip alongside the editable recipe. The six ordinary
// shape pairs can be opened directly in the existing frame editor.
export function exportDraft(draft) {
  const at = motion(draft)
  const keys = {}, yaw = []
  for (let f = 0; f <= draft.frames; f++) {
    const state = at(f)
    keys[f] = state.pose
    yaw.push(state.yaw)
  }
  return {version: 1, fps, draft, yaw, clips: {[draft.id]: {id: draft.id, frames: draft.frames, keys}}}
}

import {groups, limits} from '../../pose/poses.js'
import {fps, isTakeoff, makeClip, sample} from '../../transition/motion.js'
import {keyFrames, maxFrames, minLength, retime} from '../../transition/clips.js'
import {holdFrames} from '../../transition/takeoff.js'
import {bodyMeter, Flight, poses} from '../../web/flight.js'
import {feetBend} from '../../web/spring-flight.js'
import {armRise} from '../../web/visuals/contact.js'
export {fps, isTakeoff, maxFrames}

// This list is deliberately independent of game inputs and Pose Studio.
export const shapes = ['straight', 'pike', 'tuck', 'twist']
export const sources = ['takeoff', ...shapes]
export const pairs = sources.flatMap(from => shapes.filter(to => to !== from).map(to => from + '-' + to))
export const defaultPair = 'takeoff-tuck'
export const directions = ['forward', 'backward']
export const opposite = direction => direction === 'forward' ? 'backward' : 'forward'
export const title = word => word[0].toUpperCase() + word.slice(1)
export const groupName = from => from === 'takeoff' ? 'Tramp takeoff' : 'From ' + title(from)
export const label = id => id.split('-').map(title).join(' → ')
export const reverse = id => isTakeoff(id) ? null : id.split('-').reverse().join('-')
export const slot = ({id, direction}) => id + '/' + direction
export const entryFrame = draft => draft.launch?.push ?? Math.round(draft.frames / 2)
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

// The game defines takeoff clips from toe-off. In the studio the clock
// starts at full compression, so the drive up from the bed is editable too.
const pushFrames = Math.round(.13 * fps)
export const minFrames = draft => Math.max(minLength(draft), draft.launch ? 4 : 2)

export function changeLength(draft, frames) {
  if (frames < minFrames(draft)) return draft
  const next = retime(draft, frames)
  if (next === draft || !draft.launch) return next
  const scale = n => Math.round(n * frames / draft.frames)
  const push = clamp(scale(draft.launch.push), 2, frames - 2)
  const hold = Math.min(scale(draft.launch.hold), frames - push - 2)
  return {...next, launch: {...draft.launch, push, hold}}
}

// Use the game's measuring rig to redistribute the half turn over the
// airborne frames. At constant angular momentum the compact shape turns
// faster. Normalizing the integral keeps both previews at a half turn.
let meter
const rolls = new WeakMap()
function rotationCurve(draft, lift) {
  meter ??= bodyMeter()
  const at = motion(draft)
  const angles = new Float64Array(draft.frames + 1)
  let previous
  for (let f = lift; f <= draft.frames; f++) {
    const {pose, yaw} = at(f)
    const rate = 1 / meter(pose, yaw * Math.PI / 180)
    if (f > lift) angles[f] = angles[f - 1] + (previous + rate) / 2
    previous = rate
  }
  rolls.set(draft, angles)
  return angles
}

export function rollAt(draft, frame, flip) {
  const lift = draft.launch?.push ?? 0
  if (!flip || frame <= lift) return 0
  const half = draft.direction === 'forward' ? -Math.PI : Math.PI
  if (frame >= draft.frames) return half
  const angles = rolls.get(draft) ?? rotationCurve(draft, lift)
  const i = Math.floor(frame)
  return half * (angles[i] + (frame - i) * (angles[i + 1] - angles[i])) / angles[draft.frames]
}

// The game wraps its arms on top of a straight body. Release the wrap before
// reaching the shins, or finish opening the fold before drawing the arms in.
// Keep the authored paths for the other joints, including wrist clearance.
function twistClip(id) {
  const exit = id.startsWith('twist-')
  const pair = id.replace('twist', 'straight')
  const fold = pair === 'straight-straight' ? null : reference(pair)
  const launch = isTakeoff(id)
  const frames = launch ? fold.frames : fold ? fold.frames + 6 : 16
  const wrap = launch ? frames - holdFrames(fold) : fold ? 12 : frames
  const keys = {}
  const flight = new Flight({}, () => 1)
  for (let f = 0; f <= frames; f++) {
    const t = exit ? f : frames - f
    const pose = fold ? sample(fold, exit ? f - 6 : f) : {...poses.straight}
    const weight = smooth(clamp(1 - t / wrap, 0, 1))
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

export function startingDraft(id = defaultPair, direction = directions[0]) {
  if (!directions.includes(direction)) throw RangeError('Unknown direction')
  const clip = reference(id)
  // Starting points for review. A front leads with the upper body, a back
  // with the legs. Neither recipe changes the running game's animation.
  const forward = direction === 'forward'
  const opening = id.endsWith('-straight') && !isTakeoff(id)
  const timing = forward
    ? {Arms: [0, 86], Torso: [0, 88], Hips: [opening ? 6 : 12, 100], Knees: [opening ? 8 : 15, 100]}
    : {Arms: [opening ? 4 : 14, 100], Torso: [12, 100], Hips: [0, 87], Knees: [0, 92]}
  const windows = {}
  for (const [name, fields] of Object.entries(tracks)) {
    const moving = Object.values(clip.keys).some(p => fields.some(k => p[k] !== clip.keys[0][k]))
    if (!moving) continue
    windows[name] = timing[name]
  }
  if (id.includes('twist')) {
    windows.Turn = id.startsWith('twist-') ? [0, 60] : [40, 100]
    if (id.includes('straight')) windows.Turn = [0, 100]
    if (isTakeoff(id)) windows.Turn = forward ? [18, 100] : [26, 100]
  }
  const frames = Math.min(maxFrames, clip.frames + (isTakeoff(id) ? pushFrames : 0))
  const draft = {id, direction, frames, curve: curves['Ease in-out'], windows,
    turn: windows.Turn ? 180 : 0, keys: {0: {}, [frames]: {}}}
  if (isTakeoff(id)) {
    draft.launch = {push: pushFrames, hold: Math.min(holdFrames(clip), frames - pushFrames - 2),
      arms: forward ? [0, 88] : [12, 100], legs: forward ? [10, 100] : [0, 90]}
  }
  return draft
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

function drivePose(launch, frame, overhead) {
  const percent = frame / launch.push * 100
  const rise = ([start, end]) => armRise(.13 * (percent - start) / (end - start))
  const arms = rise(launch.arms), legs = rise(launch.legs)
  const pose = {}
  for (const joint in feetBend) {
    const weight = tracks.Arms.includes(joint) ? arms : legs
    pose[joint] = weight === 1 ? overhead[joint] : feetBend[joint] + (overhead[joint] - feetBend[joint]) * weight
  }
  return pose
}

function automatic(draft, frame, sourceHold) {
  const clip = reference(draft.id)
  const {launch} = draft
  if (launch && frame < launch.push) return {pose: drivePose(launch, frame, clip.keys[0]), yaw: 0}
  const pose = {...clip.keys[0]}
  const startFrame = launch ? launch.push + launch.hold : 0
  const percent = 100 * (frame - startFrame) / (draft.frames - startFrame)
  let yaw = 0
  for (const [track, [start, end]] of Object.entries(draft.windows)) {
    const u = progress((percent - start) / (end - start), draft.curve)
    if (track === 'Turn') {
      yaw = draft.turn * (draft.id.startsWith('twist-') ? u - 1 : u)
    } else {
      const p = sample(clip, sourceHold + u * (clip.frames - sourceHold))
      for (const joint of tracks[track]) pose[joint] = p[joint]
    }
  }
  return {pose, yaw}
}

// An edit pins a joint angle in output time. Interpolate the difference
// from the timed motion, so unedited joints keep following their own tracks.
// Recompute offsets on a timing change to keep the keyed angles exact.
export function motion(draft) {
  const sourceHold = draft.launch ? holdFrames(reference(draft.id)) : 0
  const offsets = new Map()
  for (const [f, pins] of Object.entries(draft.keys)) {
    if (!Object.keys(pins).length) continue
    const base = automatic(draft, Number(f), sourceHold).pose
    for (const [joint, value] of Object.entries(pins)) {
      if (!offsets.has(joint)) offsets.set(joint, [])
      offsets.get(joint).push({frame: Number(f), delta: value - base[joint]})
    }
  }
  // An elbow key must not split the interpolation of a hip adjustment.
  // Integer object keys arrive in ascending order, including the two ends.
  for (const points of offsets.values()) {
    // A key in flight should not tug the hands out of the takeoff hold
    // or change the contact pose. Explicit pins at those times still win.
    if (draft.launch) {
      const {push, hold} = draft.launch
      const liftPin = points.find(p => p.frame === push)
      for (const f of [push, push + hold]) {
        if (!points.some(p => p.frame === f)) points.push({frame: f, delta: liftPin?.delta ?? 0})
      }
      points.sort((a, b) => a.frame - b.frame)
    }
    if (points[0].frame !== 0) points.unshift({frame: 0, delta: 0})
    if (points.at(-1).frame !== draft.frames) points.push({frame: draft.frames, delta: 0})
  }
  return frame => {
    frame = clamp(frame, 0, draft.frames)
    const result = automatic(draft, frame, sourceHold)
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

// The game and the frame editor expect frame zero at toe-off. Preserve
// the preceding frames separately without replaying the drive in flight.
export function exportDraft(draft) {
  const at = motion(draft)
  const keys = {}, yaw = [], drive = []
  const lift = draft.launch?.push ?? 0
  for (let f = 0; f <= draft.frames; f++) {
    const state = at(f)
    if (f < lift) {
      drive.push(state.pose)
      continue
    }
    keys[f - lift] = state.pose
    yaw.push(state.yaw)
  }
  return {version: 1, fps, draft, yaw, ...(lift ? {drive} : {}),
    clips: {[draft.id]: {id: draft.id, frames: draft.frames - lift, keys}}}
}

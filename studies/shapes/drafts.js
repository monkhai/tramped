import {limits} from '../../pose/poses.js'
import {directions, fps, isTakeoff, maxFrames, pairs, slot, startingDraft} from './motion.js'

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
const prefix = 'tramped.shapes.v1.'
const maxLink = 16000
export const speeds = [.1, .25, .5, 1, 2]
export const minZoom = .55
export const maxZoom = 3.5

const validWindow = range => Array.isArray(range) && range.length === 2 && integer(range[0], 0, 99) &&
  integer(range[1], range[0] + 1, 100)

export function isDraft(value) {
  if (!object(value)) return false
  const {id, direction, frames, curve, windows, turn, keys, launch} = value
  if (!pairs.includes(id) || !directions.includes(direction) || !integer(frames, 2, maxFrames)) return false
  if (Object.keys(value).length !== (isTakeoff(id) ? 8 : 7)) return false
  if (isTakeoff(id) && (!object(launch) || Object.keys(launch).length !== 4 ||
      !integer(launch.push, 2, frames - 2) || !integer(launch.hold, 0, frames - launch.push - 2) ||
      !validWindow(launch.arms) || !validWindow(launch.legs))) return false
  if (!Array.isArray(curve) || curve.length !== 4 || !curve.every(n => inRange(n, 0, 1))) return false
  const names = Object.keys(startingDraft(id, direction).windows)
  if (!object(windows) || Object.keys(windows).length !== names.length) return false
  if (!names.every(name => validWindow(windows[name]))) return false
  if (!integer(turn, 0, windows.Turn ? 720 : 0)) return false
  return object(keys) && Object.hasOwn(keys, 0) && Object.hasOwn(keys, frames) &&
    Object.entries(keys).every(([f, pins]) => String(Number(f)) === f && integer(+f, 0, frames) &&
      object(pins) && Object.entries(pins).every(([k, v]) => Object.hasOwn(limits, k) && inRange(v, ...limits[k])))
}

function checkedDraft(data) {
  if (data?.version !== 1 || data.fps !== fps || !isDraft(data.draft)) throw Error('Invalid draft')
  return data.draft
}

export const parseFile = text => checkedDraft(JSON.parse(text))

export function shareLink(href, draft, view) {
  const url = new URL(href)
  const data = {version: 1, fps, draft, ...view}
  url.hash = 'review=' + btoa(JSON.stringify(data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  if (url.hash.length > maxLink) throw Error('Too many keys for a link. Export JSON instead.')
  return url.href
}

export function readLink(hash) {
  if (!hash.startsWith('#review=')) return null
  if (hash.length > maxLink) throw Error('Invalid link')
  const data = JSON.parse(atob(hash.slice(8).replaceAll('-', '+').replaceAll('_', '/')))
  const draft = checkedDraft(data)
  const {frame, flip, compare = false, speed = .5, camera, partner} = data
  const split = compare === 'directions'
  if (split && (!isDraft(partner) || partner.id !== draft.id || partner.direction === draft.direction)) {
    throw Error('Invalid direction comparison')
  }
  const other = split ? partner : startingDraft(draft.id, draft.direction)
  const last = compare ? Math.max(draft.frames, other.frames) : draft.frames
  if (!integer(frame, 0, last) || typeof flip !== 'boolean' || (!split && typeof compare !== 'boolean') ||
      !speeds.includes(speed)) throw Error('Invalid view')
  if (camera !== undefined && (!object(camera) || !inRange(camera.azimuth, -Math.PI, Math.PI) ||
      !inRange(camera.polar, 0, Math.PI) || !inRange(camera.zoom, minZoom, maxZoom))) {
    throw Error('Invalid camera')
  }
  return {draft, frame, flip, compare, speed, camera, ...(split ? {partner} : {})}
}

// Keep drafts in separate slots. A bad file, storage quota or a shared URL
// must never erase a different pair, direction or the existing project files.
export function loadLibrary() {
  const library = {}
  let available = true
  for (const id of pairs) for (const dir of directions) {
    const original = startingDraft(id, dir)
    const k = slot(original)
    let draft = original
    try {
      const text = localStorage.getItem(prefix + k)
      if (text) {
        const saved = JSON.parse(text)
        if (isDraft(saved) && slot(saved) === k) draft = saved
      }
    } catch (e) {
      if (!(e instanceof SyntaxError)) available = false
    }
    library[k] = {draft, original, past: [], future: []}
  }
  return {library, available}
}

export const changed = item => JSON.stringify(item.draft) !== JSON.stringify(item.original)

export function saveItem(item) {
  const name = prefix + slot(item.draft)
  if (changed(item)) localStorage.setItem(name, JSON.stringify(item.draft))
  else localStorage.removeItem(name)
}

// A pointer gesture may report many intermediate values. Keep one undo
// step, even for drags that move a key through a dozen frames.
export function edit(item, draft, gesture, frame = 0) {
  if (slot(draft) !== slot(item.draft)) throw RangeError('Mismatched transition')
  if (JSON.stringify(draft) === JSON.stringify(item.draft)) return item
  const merge = gesture && gesture === item.gesture
  const past = merge ? item.past : [...item.past.slice(-59), {draft: item.draft, frame: gesture?.frame ?? frame}]
  return {...item, past, draft, future: [], gesture}
}

export function stepHistory(item, redo = false, frame = 0) {
  const from = redo ? 'future' : 'past'
  const to = redo ? 'past' : 'future'
  if (!item[from].length) return item
  return {...item, [from]: item[from].slice(0, -1), [to]: [...item[to], {draft: item.draft, frame}],
    ...item[from].at(-1), gesture: null}
}

import {advanceRun, openRun} from '../../web/run-log.js'
import {releaseTick} from '../../web/release-flight.js'
import {trampolineSettings} from '../../web/spring-flight.js'
import {commands} from '../../web/flight.js'

export const tickMs = releaseTick * 1000
export const realTickMs = tickMs / trampolineSettings.speed
export const screenLimit = 2400
export const markLimit = 256
const keys = [...commands, 'Shift']

// Save only the pose, transform and sheet that reached the screen. A late
// input may replace a tick on the replay clock after it was already drawn.
// Never keep the live game, solver, WebGL resources or a copy of the pixels.
export function filmstrip() {
  const ring = []
  let next = 0, serial = 0, lastDraw, saved = []
  return {
    reset() {
      ring.length = next = serial = 0
      lastDraw = undefined
      saved = []
    },
    pause() { lastDraw = undefined },
    capture(game, frame, pose, center, position, plant, cameraX, now, studio) {
      const at = Math.round(game.total / releaseTick)
      const last = ring[next - 1] ?? ring.at(-1)
      const t = game.fall ? at : at - (game.previousFrame ? 1 - game.fraction : 0)
      // A late input can redraw the same instant with a different pose.
      // Keep both pictures, even if roundoff moves the clock back slightly.
      const time = Math.max(last?.time ?? 0, t)
      const {phase, support, count, fall} = game
      const picture = {
        pose, center: {x: center.x, y: center.y, z: center.z}, height: position.y, placedX: position.x, plant,
        x: cameraX, airY: frame.airY, cameraDrop: frame.cameraDrop, v: frame.v, phase, support,
        yaw: frame.yaw, angle: frame.angle, visualAngle: frame.visualAngle, hullY: frame.hullY,
        supportLevel: frame.supportLevel, supportX: frame.supportX, seatWeight: frame.seatWeight,
        planted: frame.planted, finishing: frame.finishing, liftoffSupport: frame.liftoffSupport
      }
      if (fall) {
        const {x, y, depth, bedX, angle, yaw, t} = fall
        picture.fall = {x, y, depth, bedX, angle, yaw, t}
      } else {
        // A display tick normally owns this interpolated array already.
        const {heights} = frame.surface
        picture.surface = {columns: 10, rows: 6, heights: game.previousFrame ? heights : heights.slice()}
        if (frame.touchPose) {
          const {hip, knee, lumbar} = frame.touchPose
          picture.touchPose = {hip, knee, lumbar}
        }
      }
      const gap = now - lastDraw
      ring[next] = {type: 'screen', at, time, id: ++serial, count, studio, keys: [...game.keys],
        gap: gap > 0 ? Math.round(gap * 10) / 10 : undefined, picture}
      next = (next + 1) % screenLimit
      lastDraw = now
    },
    read() { return ring.slice(next).concat(ring.slice(0, next)) },
    // A player can mark a landing, resume and mark the next one. Keep
    // the selected pictures even after the recent history has wrapped.
    remember(track) {
      saved = track.marks.map(mark => ({mark, screen: mark.mode === 'screen' && track.screens[mark.index]}))
    },
    take() {
      const recent = this.read()
      const older = saved.filter(s => s.screen && s.screen.id < recent[0]?.id)
        .map(s => s.screen).sort((a, b) => a.id - b.id)
      const screens = older.concat(recent)
      const marks = saved.map(({mark, screen}) => screen ? {...mark, index: screens.indexOf(screen)} : {...mark})
      return {screens, marks}
    }
  }
}

// Screen playback holds a picture until the next draw actually arrived.
// The simulation clock can cap a long gap or revisit the same instant.
// Never loop through time spent in the pause menu or expired history.
function screenClock(screens) {
  const elapsed = [0]
  for (let i = 1; i < screens.length; i++) {
    const a = screens[i - 1], b = screens[i]
    const wait = b.id === a.id + 1 ? b.gap ?? (b.time - a.time) * realTickMs : 0
    elapsed.push(elapsed[i - 1] + (wait || 1000 / 60))
  }
  return {
    time(i) { return elapsed[i] },
    frame(ms) {
      let lo = 0, hi = elapsed.length - 1
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (elapsed[mid] <= ms) lo = mid
        else hi = mid - 1
      }
      return lo
    }
  }
}

// Use the same mutable boundaries as the input clock. All the approach,
// takeoff and shape checkpoints themselves are immutable. A fall has its
// own articulated solver, so rewind it from the last pre-impact checkpoint.
function bookmark({game, at, index}) {
  const restore = game.dynamics.checkpoint()
  const copy = source => Object.assign(Object.create(Object.getPrototypeOf(source)), source, {
    keys: new Set(source.keys), turns: source.turns.map(turn => ({...turn})),
    curve: source.curve && {...source.curve}, spentArrows: source.spentArrows.slice()
  })
  const state = copy(game)
  state.dynamics = null
  return () => ({at, index, game: Object.assign(copy(state), {dynamics: restore()})})
}

function check(condition) {
  if (!condition) throw Error('Invalid frame or marker in this review.')
}

const number = v => Number.isFinite(v) && Math.abs(v) < 1e6
function validateScreen({picture: p, keys: held, at, id, time, count, gap, studio}, prior) {
  check(Number.isSafeInteger(id) && id > (prior?.id ?? 0) && Number.isSafeInteger(count) && count >= 0)
  check(number(time) && time >= (prior?.time ?? 0) && at - 1 <= time && time <= at)
  check(typeof studio === 'boolean' && (gap == null || (number(gap) && gap >= 0)))
  check(Array.isArray(held) && held.length <= keys.length && held.every(k => keys.includes(k)))
  check(['air', 'bed', 'miss', 'ready'].includes(p.phase))
  check([p.center.x, p.center.y, p.center.z, p.height, p.placedX, p.x, p.angle, p.yaw,
    p.airY, p.cameraDrop, p.v, p.pose.hip, p.pose.knee, p.pose.shoulder].every(number))
  check(Object.values(p.pose).every(number))
  for (const k of ['visualAngle', 'plant', 'seatWeight', 'supportX', 'supportLevel']) {
    check(p[k] == null || number(p[k]))
  }
  if (p.fall) {
    const {x, y, depth, bedX, angle, yaw, t} = p.fall
    check([x, y, depth, bedX, angle, yaw, t].every(number))
  } else {
    const {columns, rows, heights} = p.surface
    check(columns === 10 && rows === 6 && number(p.hullY) && Array.isArray(heights) &&
      heights.length === 60 && heights.every(number))
  }
}

function contacts(rows, end) {
  const beds = []
  for (const row of rows) {
    if (row.type === 'contact' || row.type === 'miss') {
      check(Number.isSafeInteger(row.jump) && row.jump >= 0)
      const miss = row.type === 'miss'
      beds.push({at: row.at, jump: row.jump, miss, lift: end, x: number(row.xM) ? row.xM : 0})
    }
    if (row.type === 'takeoff' && beds.length) beds.at(-1).lift = row.at
  }
  return beds
}

export function reviewTrack(text, meter, clips, captured) {
  const cursor = openRun(text, meter, clips, {review: true})
  const {header, end} = cursor
  const info = header.review
  const screens = captured ?? []
  // A file is local, but its data still comes from outside the game.
  // Validate before doing any physics work or handing it to the renderer.
  if (end > 180000 || cursor.rows.length > 60000) throw Error('This run is too long to review.')
  for (const row of cursor.rows) {
    if (row.type === 'screen') {
      check(!captured && screens.length < screenLimit + markLimit)
      validateScreen(row, screens.at(-1))
      screens.push(row)
    }
    if (row.type === 'input' && row.twist != null) check([.25, .5, 1].includes(row.twist))
  }
  const rows = cursor.rows = cursor.rows.filter(row => row.type !== 'screen')
  const beds = contacts(rows, end)
  const marks = info?.marks ?? []
  const valid = m => m?.mode === 'screen'
    ? Number.isInteger(m.index) && screens[m.index] && screens[m.index].id === m.id
    : m?.mode === 'tick' && Number.isInteger(m.index) && m.index >= 0 && m.index <= end
  check(!info || (info.version === 1 && valid(info.position)))
  check(Array.isArray(marks) && marks.length <= markLimit && marks.every(m =>
    valid(m) && typeof m.note === 'string' && m.note.length <= 500 &&
    m.time === (m.mode === 'screen' ? screens[m.index].time : m.index) &&
    (!m.point || (number(m.point.x) && number(m.point.y)))))

  const saved = new Map()
  const stride = 100
  // Cache the actual path as replay advances. A backward seek can then
  // show the same samples without re-running the simulation for the trail.
  const positions = new Float64Array(2 * (end + 1))
  let view
  function seek(tick) {
    const start = Math.floor(tick / stride) * stride
    if (tick < cursor.at || (start > cursor.at && saved.has(start))) {
      let key = start
      while (key && !saved.has(key)) key -= stride
      Object.assign(cursor, saved.get(key)())
      view = null
    }
    const game = advanceRun(cursor, tick, (g, at) => {
      positions[2 * at] = g.fall?.x ?? g.x
      positions[2 * at + 1] = g.fall?.y ?? g.airY
      if (!g.fall && at % stride === 0 && !saved.has(at)) saved.set(at, bookmark(cursor))
    })
    // Show the full tick. The live renderer normally interpolates across
    // this interval, while event offsets must stay available to the solver.
    return view ??= Object.create(game, {fraction: {value: 1}, timeScale: {value: 0},
      reviewStudio: {value: Boolean(header.settings?.controlledTravel)}})
  }
  // A screen includes its own interpolated physics position, even when
  // a late input subsequently changed the replay. Never bridge a gap
  // between an old saved mark and the rolling screen history.
  function trail(mode, index) {
    const points = []
    const span = 200 / tickMs
    if (mode === 'screen') {
      const first = screens[index].time - span
      for (let i = index; i >= 0 && screens[i].time >= first; i--) {
        const {picture: p, id} = screens[i]
        if (i < index && screens[i + 1].id !== id + 1) break
        points.push([p.fall?.x ?? p.x, p.fall?.y ?? p.airY])
      }
      points.reverse()
    } else {
      for (let i = Math.max(0, index - span); i <= index; i++) {
        points.push([positions[2 * i], positions[2 * i + 1]])
      }
    }
    return points
  }
  function file(position) {
    const review = {version: 1, position, marks}
    const output = [JSON.stringify({...header, review})]
    let i = 0
    // Keep the original input order and terminal row. Unannotated replay
    // readers skip screen observations just as they skip contact rows.
    for (const row of rows) {
      while (i < screens.length && screens[i].at <= row.at) {
        output.push(JSON.stringify(screens[i++], (_, value) => value instanceof Float64Array ? [...value] : value))
      }
      output.push(JSON.stringify(row))
    }
    return output.join('\n') + '\n'
  }
  function lowerBound(field, tick) {
    let lo = 0, hi = screens.length - 1
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (screens[mid][field] < tick) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  function nearest(time) {
    const lo = lowerBound('time', time)
    return lo && time - screens[lo - 1].time < screens[lo].time - time ? lo - 1 : lo
  }
  // A display can skip over a transition. Rounding to the nearest
  // interpolated time can still show the approach when selecting Contact.
  const firstDraw = tick => lowerBound('at', tick)
  return {screens, clock: screenClock(screens), header, rows, end, marks, beds, seek, trail, file,
    nearest, firstDraw, position: info?.position}
}

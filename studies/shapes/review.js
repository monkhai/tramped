import {Plane, Raycaster, Vector3} from 'three'
import {measure} from '../../web/anatomy.js'
import {RecordedFlight, runLog} from '../../web/run-log.js'
import {saveJSONL} from '../../web/save-jsonl.js'
import {label} from '../../web/keys.js'
import {frameCamera, wideView} from '../../web/film/practice-camera.js'
import {contactRun} from './free-play.js'
import {filmstrip, markLimit, realTickMs, reviewTrack, tickMs} from './review-track.js'
import {mountReview} from './review-ui.js'

const $ = id => document.getElementById(id)
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const press = (id, on) => $(id).setAttribute('aria-pressed', String(on))
const names = {Shift: 'Set', Space: 'Jump', KeyS: 'Tuck', KeyD: 'Pike', KeyF: 'Layout',
  ArrowLeft: 'Flip left', ArrowRight: 'Flip right', ArrowUp: 'Twist'}
const stamp = tick => (tick * tickMs / 1000).toFixed(3) + ' s'
const title = m => m.mode === 'screen' ? 'Screen ' + m.id : 'Frame ' + m.index
const same = (a, b) => a.mode === b.mode && a.index === b.index
const bedName = bed => bed.miss ? 'Miss ' + bed.jump : bed.jump ? 'Landing ' + bed.jump : 'First bounce'
const plane = new Plane(new Vector3(0, 0, 1), 0)

// Project the pointer onto the gymnast's plane. A mark stays on that
// spot when the reviewer zooms, resizes or opens the file on a phone.
function spot(event, camera, canvas) {
  const {left, top, width, height} = canvas.getBoundingClientRect()
  const ray = new Raycaster()
  ray.setFromCamera({x: 2 * (event.clientX - left) / width - 1, y: 1 - 2 * (event.clientY - top) / height}, camera)
  const point = ray.ray.intersectPlane(plane, new Vector3())
  if (point) return {x: point.x, y: point.y}
}

export function installReview({look, canvas, menu, meter, clips, camera, invalidate, openMenu, athlete, current, bindings}) {
  mountReview($)
  const main = canvas.closest('main')
  const film = filmstrip()
  const range = $('reviewRange'), rail = $('reviewRail'), scrub = $('reviewScrub'), note = $('reviewNote')
  const studio = document.querySelectorAll('#contactMode button')[1]
  const flag = $('reviewFlag'), list = $('reviewList')
  const trail = $('reviewTrail')
  const toast = $('reviewMessage')
  const error = $('reviewError')
  let track, paused, previous, recent, lens, timeout
  let mode, index, lo, hi, bed, playing, start, loop = true, close = true
  const screen = () => mode === 'screen'
  const at = i => screen() ? track.screens[i].time : i
  const playTime = i => screen() ? track.clock.time(i) : i * realTickMs
  const locate = t => screen() ? track.nearest(t) : clamp(Math.round(t), 0, track.end)
  const transition = tick => screen() ? track.firstDraw(tick) : tick
  const position = () => ({mode, index, id: screen() ? track.screens[index].id : undefined})
  const selected = () => track.marks.find(m => m.mode === mode && m.index === index)
  const within = (b, tick) => b && tick >= b.at - 44 && tick <= b.lift + 48
  const canShow = t => {
    const a = track.screens
    if (!a.length || t < a[0].time || t > a.at(-1).at) return false
    const i = track.firstDraw(t)
    return a[i].at === t || i === 0 || a[i].id === a[i - 1].id + 1
  }

  look.reviewFrame = (game, frame, pose, center, placed, plant, cameraX, view, rig) => {
    lens = view
    if (track && !trail.hasAttribute('hidden')) drawMass(measure(rig, 'center').center)
    if (track || game !== current() || game.phase === 'ready') return
    film.capture(game, frame, pose, center, placed, plant, cameraX, performance.now(),
      studio.getAttribute('aria-pressed') === 'true')
  }

  // Project every point through the current lens. A zoom, pan or resize
  // must not leave a trail in the old camera's screen coordinates.
  function drawMass(center) {
    const points = track.trail(mode, index)
    const [x, y] = points.at(-1)
    const {clientWidth: width, clientHeight: height} = canvas
    const project = ([x, y, z = 0]) => {
      const p = new Vector3(x, y, z).project(lens)
      return [(1 + p.x) * width / 2, (1 - p.y) * height / 2]
    }
    const line = points.map(project).join(' ')
    for (const stroke of trail.querySelectorAll('polyline')) stroke.setAttribute('points', line)
    function dot(id, vector) {
      const [cx, cy] = project(vector)
      $(id).setAttribute('cx', cx)
      $(id).setAttribute('cy', cy)
    }
    dot('reviewSolver', [x, y])
    dot('reviewCenter', center.toArray())
    const cm = d => (Math.round(1000 * d) / 10).toFixed(1) + ' cm'
    $('reviewDelta').textContent = 'Δx ' + cm(center.x - x) + '\nΔy ' + cm(center.y - y)
  }

  function message(text) {
    clearTimeout(timeout)
    toast.textContent = text
    toast.hidden = false
    timeout = setTimeout(() => { toast.hidden = true }, 3600)
  }
  function showList(on) {
    list.hidden = !on
    $('reviewMarks').setAttribute('aria-expanded', String(on))
    if (on) {
      pause()
      renderMarks()
    }
  }
  function pause() {
    playing = false
    $('reviewPlay').setAttribute('aria-label', 'Play review')
    $('reviewPlay').querySelector('use').setAttribute('href', '#play-icon')
  }
  function play() {
    if (playing) return pause()
    if (index === hi) move(lo)
    if (hi === lo) return
    showList(false)
    playing = true
    start = null
    $('reviewPlay').setAttribute('aria-label', 'Pause review')
    $('reviewPlay').querySelector('use').setAttribute('href', '#pause-icon')
    invalidate()
  }
  function move(i) {
    pause()
    index = clamp(i, lo, hi)
    refresh()
    invalidate()
  }
  function selectInterval(selectedBed, next, target) {
    bed = selectedBed
    if (next === 'screen' && (!track.screens.length || (bed && !canShow(bed.at)))) next = 'tick'
    mode = next
    lo = bed ? locate(bed.at - 44) : 0
    hi = bed ? locate(bed.lift + 48) : screen() ? track.screens.length - 1 : track.end
    range.value = String(track.beds.indexOf(bed))
    const selectedIndex = Number(range.value)
    $('reviewPrevBed').disabled = !track.beds.length || selectedIndex === 0
    $('reviewNextBed').disabled = !track.beds.length || selectedIndex === track.beds.length - 1
    $('reviewScreen').disabled = !track.screens.length || Boolean(bed && !canShow(bed.at))
    press('reviewScreen', screen())
    press('reviewTick', !screen())
    scrub.min = lo
    scrub.max = hi
    scrub.disabled = $('reviewPlay').disabled = lo === hi
    index = clamp(target ?? transition(bed?.at ?? 0), lo, hi)
    renderRail()
    move(index)
  }
  function changeBed(delta) {
    const i = track.beds.indexOf(bed)
    const to = i < 0 && delta < 0 ? track.beds.length - 1 : i + delta
    if (track.beds[to]) selectInterval(track.beds[to], mode)
  }
  function changeMode(next) {
    if (mode === next) return
    const tick = at(index)
    if (next === 'screen' && !canShow(tick)) message('Showing the nearest frame in the recent screen history.')
    selectInterval(bed, next, next === 'screen' ? track.nearest(tick) : Math.round(tick))
  }
  function jumpTo(mark) {
    showList(false)
    const b = track.beds.find(b => within(b, mark.time) && (mark.mode !== 'screen' || canShow(b.at)))
    selectInterval(b, mark.mode, mark.index)
  }
  function percent(i) { return 100 * clamp((i - lo) / (hi - lo || 1), 0, 1) + '%' }
  function renderRail() {
    const bands = $('reviewBeds')
    bands.replaceChildren()
    for (const b of bed ? [bed] : track.beds) {
      if (b.lift < at(lo) - 1 || b.at > at(hi) + 1) continue
      const from = transition(b.at), to = transition(b.lift)
      const strip = document.createElement('i')
      strip.style.left = percent(from)
      strip.style.right = 'calc(100% - ' + percent(to) + ')'
      bands.append(strip)
      if (!bed) continue
      for (const [i, text] of [[from, b.miss ? 'Miss' : 'Contact'], [to, 'Takeoff']]) {
        if (text === 'Takeoff' && (b.lift === track.end || to - from < (hi - lo) * .17)) continue
        const button = document.createElement('button')
        button.style.left = 'clamp(25px,' + percent(i) + ',100% - 25px)'
        button.textContent = text
        button.onclick = () => move(i)
        bands.append(button)
      }
    }
    renderMarks()
  }
  function renderMarks() {
    const pins = $('reviewPins'), items = $('reviewItems')
    pins.replaceChildren()
    items.replaceChildren()
    $('reviewMarks').disabled = !track.marks.length
    $('reviewMarks').querySelector('b').textContent = track.marks.length
    for (const m of track.marks) {
      const name = title(m) + ' · ' + stamp(m.time)
      if (m.time >= at(lo) && m.time <= at(hi)) {
        const pin = document.createElement('button')
        pin.title = name
        pin.setAttribute('aria-label', 'Go to ' + name)
        pin.style.left = percent(m.mode === mode ? m.index : locate(m.time))
        pin.onclick = () => jumpTo(m)
        pins.append(pin)
      }
      if (list.hidden) continue
      const li = document.createElement('li'), button = document.createElement('button')
      button.setAttribute('aria-current', String(same(m, position())))
      button.onclick = () => jumpTo(m)
      const text = document.createElement('span'), detail = document.createElement('small')
      text.textContent = name
      detail.textContent = m.note || 'No note'
      button.append(text, detail)
      li.append(button)
      items.append(li)
    }
  }
  function markPoint() {
    const mark = selected(), pin = $('reviewPoint')
    pin.hidden = !mark?.point || !lens
    if (!pin.hidden) {
      const {x, y} = mark.point
      const p = new Vector3(x, y, 0).project(lens)
      pin.style.left = (1 + p.x) * 50 + '%'
      pin.style.top = (1 - p.y) * 50 + '%'
    }
  }
  function mark(point) {
    pause()
    showList(false)
    let m = selected()
    if (!m) {
      if (track.marks.length >= markLimit) return message('This review has ' + markLimit + ' marks. Remove one to mark another frame.')
      m = {...position(), time: at(index), note: ''}
      track.marks.push(m)
      track.marks.sort((a, b) => a.time - b.time)
    }
    if (point) m.point = point
    renderMarks()
    refresh()
  }
  function unmark() {
    const m = selected()
    if (!m) return
    track.marks.splice(track.marks.indexOf(m), 1)
    showList(false)
    renderMarks()
    refresh()
  }
  function refresh() {
    scrub.value = index
    const m = selected(), time = at(index)
    if (!list.hidden) {
      const current = track.marks.indexOf(m)
      list.querySelectorAll('li button').forEach((item, i) => item.setAttribute('aria-current', String(i === current)))
    }
    const number = title(position())
    $('reviewNumber').textContent = number
    scrub.setAttribute('aria-valuetext', number + ', ' + stamp(time))
    rail.style.setProperty('--played', percent(index))
    $('reviewPrev').disabled = index === lo
    $('reviewNext').disabled = index === hi
    const gap = screen() && track.screens[index].gap
    $('reviewTime').textContent = stamp(time) + (gap ? ' · ' + gap + ' ms gap' : '')
    $('reviewLocation').textContent = screen() ? 'Tick ' + track.screens[index].at + ' · ' +
      (track.screens[index].studio ? 'Studio' : 'Original') :
      (track.header.settings?.controlledTravel ? 'Studio' : 'Original') + ' · 5 ms per frame'
    $('reviewHint').hidden = !!m
    $('reviewEdit').hidden = !m
    press('reviewFlag', !!m)
    flag.querySelector('span').textContent = m ? 'Marked' : 'Mark frame'
    flag.setAttribute('aria-label', m ? 'Edit marked frame' : 'Mark frame')
    if (m) {
      $('reviewEdit').querySelector('label').textContent = 'Mark ' + (track.marks.indexOf(m) + 1)
      if (note.value !== m.note) note.value = m.note
    }
    markPoint()
  }

  function readouts(game, held) {
    const t = at(index)
    $('reviewPhase').textContent = game.phase === 'bed' ? game.v < 0 ? 'Compression' : 'Rebound'
      : game.phase === 'miss' ? 'Miss' : game.v < 0 ? 'Approach' : 'Rise'
    const dt = bed && Math.round((t - bed.at) * tickMs)
    $('reviewOffset').textContent = bed ? (dt > 0 ? '+' : '') + dt + ' ms' : 'Jump ' + game.count
    const keys = $('reviewKeys')
    const chips = [...held].map(key => {
      const b = document.createElement('b')
      const code = label(bindings()[key] ?? key)
      b.textContent = key === 'Space' ? 'Jump' : code + ' ' + names[key]
      return b
    })
    keys.replaceChildren(...(chips.length ? chips : ['No keys held']))
  }
  // Hold a fixed reference on the bed. Follow only when the gymnast
  // leaves the close shot. Keep the player's own camera settings intact.
  function closeUp(camera, state) {
    frameCamera(camera, state, {...wideView, distance: 5, offset: bed?.x ?? 0,
      height: .84, lift: 100, tilt: 0, bottom: 0})
  }
  function draw(world, now, updated) {
    if (playing) {
      start ??= {when: now, time: playTime(index)}
      let target = start.time + (now - start.when) * +$('reviewSpeed').value
      if (target >= playTime(hi)) {
        if (loop && hi > lo) {
          target = playTime(lo) + (target - playTime(lo)) % (playTime(hi) - playTime(lo))
          start = {when: now, time: target}
        } else {
          target = playTime(hi)
          pause()
        }
      }
      const i = clamp(screen() ? track.clock.frame(target) : Math.floor(target / realTickMs + 1e-8), lo, hi)
      if (i !== index) {
        updated = true
        index = i
        refresh()
      }
    }
    if (updated) {
      const frame = screen() && track.screens[index]
      const game = frame ? {...frame.picture, picture: frame.picture, count: frame.count,
        total: frame.time * tickMs / 1000, timeScale: 0} : track.seek(index)
      const wide = canvas.frameCamera
      if (close) canvas.frameCamera = closeUp
      let stats
      try { stats = world.render(game) }
      finally { canvas.frameCamera = wide }
      readouts(game, frame ? frame.keys : game.keys)
      markPoint()
      Object.assign(canvas.dataset, {reviewMode: mode, reviewFrame: index,
        reviewX: stats.x, reviewY: stats.com, reviewFoot: stats.footX})
    }
    return playing
  }

  function example() {
    const game = new RecordedFlight(meter, clips)
    Object.assign(game.settings, {controlledTravel: true, entryTime: 220, entryStart: 62, entryLimit: 25})
    for (let i = 0; i < 1020; i++) {
      contactRun.input(game)
      game.step()
    }
    return reviewTrack(runLog(game.snapshot({athlete})), meter, clips)
  }
  function actions() {
    const run = $('reviewRun')
    run.querySelector('span').textContent = paused ? 'Review run' : previous ? 'Review last run' : 'Review example'
    run.querySelector('kbd').hidden = !current() || Object.values(bindings()).includes('KeyV')
    const last = $('reviewReturn')
    const reopen = recent && recent.source !== (paused ?? previous)
    last.hidden = !reopen && !(paused && previous)
    last.textContent = reopen ? 'Reopen review' + (recent.track.marks.length ? ' · ' + recent.track.marks.length + ' marked' : '') : 'Review last run'
  }
  function remember() {
    if (!track) return
    recent.position = position()
    if (recent.source && recent.source === paused) film.remember(track)
    if (recent.source && recent.source === previous) previous.marks = track.marks
  }
  function enter(next, source, saved = next.position) {
    if (!menu.open && !track) openMenu()
    if (!menu.open && !track) return
    remember()
    track = next
    recent = {track, source}
    error.hidden = toast.hidden = true
    showList(false)
    camera.setOpen(false)
    menu.close()
    main.classList.remove('picture-only')
    main.classList.add('reviewing')
    range.replaceChildren(new Option('Full run', '-1'), ...track.beds.map((b, i) => new Option(bedName(b), i)))
    if (saved) {
      const time = saved.mode === 'screen' ? track.screens[saved.index].time : saved.index
      jumpTo({...saved, time})
    } else {
      const last = track.beds.at(-1)
      selectInterval(last, track.screens.length ? 'screen' : 'tick')
    }
    $('reviewBack').focus({preventScroll: true})
    if (track.header.athlete && track.header.athlete !== athlete) {
      message('This run used the other gymnast. Showing it on your current gymnast.')
    } else if (!track.screens.length && source) {
      message('Input recording · 5 ms replay only')
    }
  }
  function leave() {
    pause()
    showList(false)
    camera.setOpen(false)
    remember()
    track = null
    main.classList.remove('reviewing')
    $('reviewPoint').hidden = toast.hidden = true
    for (const key of Object.keys(canvas.dataset)) if (key.startsWith('review')) delete canvas.dataset[key]
    actions()
    menu.showModal()
    $('resume').focus()
    invalidate()
  }
  function report(e) {
    const reason = e instanceof SyntaxError || e instanceof TypeError ? 'Choose a Trampoline run or review in JSONL format.' : e.message
    if (track) message(reason)
    else {
      error.hidden = false
      error.textContent = reason
    }
  }
  function open(source) {
    if (!menu.open) openMenu()
    if (!menu.open) return
    source ??= paused ?? previous
    try {
      if (recent && recent.source === source) enter(recent.track, source, recent.position)
      else if (!source) {
        const demo = example()
        const mass = new URLSearchParams(location.search).get('mass') === '1'
        enter(demo, undefined, mass ? {mode: 'tick', index: demo.beds.at(-1).lift + 10} : undefined)
        if (mass && trail.hasAttribute('hidden')) $('reviewMass').click()
      } else {
        const {screens, marks} = source === paused ? film.take() : source
        const next = reviewTrack(runLog(source), meter, clips, screens)
        next.marks.push(...marks)
        enter(next, source)
      }
    } catch (e) { report(e) }
  }
  const file = $('reviewFile')
  file.onchange = async () => {
    const item = file.files[0]
    file.value = ''
    if (!item) return
    try {
      if (item.size > 20 * 1024 * 1024) throw Error('Choose a JSONL file smaller than 20 MB.')
      const text = await item.text()
      enter(reviewTrack(text, meter, clips), item.name)
    } catch (e) { report(e) }
  }
  $('reviewImport').onclick = $('reviewOpen').onclick = () => {
    if (track) pause()
    file.click()
  }
  $('reviewRun').onclick = $('reviewMiss').onclick = () => open()
  $('reviewReturn').onclick = () => {
    if (recent && recent.source !== (paused ?? previous)) enter(recent.track, recent.source, recent.position)
    else open(previous)
  }
  $('reviewBack').onclick = leave
  $('reviewFocus').onclick = () => {
    close = !close
    press('reviewFocus', close)
    invalidate()
  }
  $('reviewMass').onclick = () => {
    const on = !trail.toggleAttribute('hidden')
    $('reviewMeasure').hidden = !on
    press('reviewMass', on)
    invalidate()
  }
  $('reviewSave').onclick = async () => {
    pause()
    try {
      const {mode, index, id} = selected() ?? track.marks[0] ?? position()
      await saveJSONL(track.file({mode, index, id}), 'trampoline-review', matchMedia('(pointer: coarse)').matches)
    } catch { message('Could not save the review. Keep it open and try again.') }
  }
  $('reviewCopy').onclick = async () => {
    const text = track.marks.map(m => {
      const tick = m.mode === 'screen' ? ' · tick ' + track.screens[m.index].at : ''
      const b = track.beds.find(b => within(b, m.time))
      return (b ? bedName(b) + ' · ' : '') + title(m) + tick + ' · ' + stamp(m.time) + (m.note ? ' — ' + m.note : '')
    }).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      message('Frame notes copied')
    } catch { window.prompt('Copy frame notes', text) }
  }
  $('reviewPrevBed').onclick = () => changeBed(-1)
  $('reviewNextBed').onclick = () => changeBed(1)
  range.onchange = () => {
    selectInterval(track.beds[+range.value], mode, range.value === '-1' ? index : undefined)
    range.blur()
  }
  $('reviewScreen').onclick = () => changeMode('screen')
  $('reviewTick').onclick = () => changeMode('tick')
  $('reviewPrev').onclick = () => move(index - 1)
  $('reviewNext').onclick = () => move(index + 1)
  $('reviewPlay').onclick = play
  $('reviewLoop').onclick = () => press('reviewLoop', loop = !loop)
  $('reviewSpeed').onchange = e => {
    start = null
    e.target.blur()
  }
  scrub.oninput = () => move(scrub.valueAsNumber)
  flag.onclick = () => {
    if (selected()) note.focus()
    else mark()
  }
  $('reviewRemove').onclick = unmark
  $('reviewMarks').onclick = () => showList(list.hidden)
  $('reviewDismiss').onclick = () => showList(false)
  note.oninput = () => { selected().note = note.value }
  canvas.addEventListener('click', e => {
    if (track && lens && !camera.open) mark(spot(e, lens, canvas))
  })
  canvas.addEventListener('dblclick', e => {
    if (track) e.stopImmediatePropagation()
  }, true)
  window.addEventListener('keydown', e => {
    if (!track) return
    if (e.target === note) {
      e.stopImmediatePropagation()
      if (!e.isComposing && ['Escape', 'Enter'].includes(e.code)) {
        e.preventDefault()
        note.blur()
      }
      return
    }
    if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing || e.target.matches?.('select,#cameraPanel input')) return
    const step = e.shiftKey ? 10 : 1
    const commands = {
      ArrowLeft: () => move(index - step), ArrowRight: () => move(index + step),
      Home: () => move(lo), End: () => move(hi), Space: play, KeyM: () => mark(),
      KeyL: () => $('reviewLoop').click(), KeyB: () => $('reviewFocus').click(), KeyC: () => $('reviewMass').click(),
      BracketLeft: () => changeBed(-1), BracketRight: () => changeBed(1),
      Escape: () => camera.open ? camera.setOpen(false) : !list.hidden ? showList(false) : leave(),
      Backquote: () => {}
    }
    if (!Object.hasOwn(commands, e.code)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!e.repeat || e.code.startsWith('Arrow')) commands[e.code]()
  }, true)

  return {
    open, draw, pause,
    suspend: film.pause,
    get active() { return Boolean(track) },
    paused(snapshot) {
      film.pause()
      paused = snapshot
      error.hidden = true
      actions()
    },
    reset() {
      const snapshot = current()?.snapshot({athlete})
      if (snapshot) {
        previous = {...snapshot, ...film.take()}
        recent = null
      }
      film.reset()
      paused = null
    },
    showAction(visible) { $('reviewMiss').hidden = !visible }
  }
}

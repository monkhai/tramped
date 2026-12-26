import {commands, poses} from '../flight.js'
import {divingMeter} from './twist.js'
import {releaseTick} from '../release-flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {pads, shapes} from '../dmt/pads.js'
import {onPress} from '../dmt/action.js'
import {readAthlete} from '../home/options.js'
import {readLeotard} from '../arenas/wardrobe.js'
import {playSpeed, resultTime} from './dive.js'
import {PracticeDive, example, frame, renderFrame, splashExample} from './replay.js'
import {divingScene} from './scene.js'
import {views} from './camera.js'
import {aiming, approaching, canLift, canTimePress} from './takeoff.js'
import {walkTime} from './hurdle.js'
import {aimMeter, liftMeter, openingMeter, onTarget, showingPlant} from './timing.js'

const $ = id => document.getElementById(id)
const canvas = document.querySelector('canvas')
const buttons = [...document.querySelectorAll('.pads button')]
const starts = [...document.querySelectorAll('[data-height]')]
const params = new URLSearchParams(location.search)
const clips = session(poses,__CLIPS__).clips
const meter = divingMeter()
const physical = new Set()
const shapeKeys = ['KeyA',...shapes]
const pointers = pads(input,shapeKeys)
const clock = inputClock(dt => game.advance(Math.min(.5,dt)), () => game, canTimePress)
let game = new PracticeDive({height:params.get('height'),speed:readSpeed()},meter,clips)
let render, review, previous, camera = 0, dirty = true

const labels = {KeyA:'Puck', KeyS:'Tuck', KeyD:'Pike', KeyF:'Layout', Space:'Lift', ArrowUp:'Twist', ArrowLeft:'Back', ArrowRight:'Front'}
const format = n => Number(n.toFixed(2))
const angle = n => Math.round(Math.abs(n))+'°'
const turns = n => n % 1 === .5 ? (Math.floor(n) || '')+'½' : format(n)
const touch = matchMedia('(pointer: coarse)')
const action = $('dive').querySelector('span')
const timing = $('timing')
const windows = $('windows')
const pace = $('pace')
const steps = [...$('sequence').children]

function readSpeed() {
  try {
    const speed = Number(localStorage.getItem('tramped.diving.speed'))
    if (speed >= .25 && speed <= 1) return speed
  } catch { /* File previews can block storage. */ }
  return playSpeed
}
try { windows.checked = localStorage.getItem('tramped.diving.windows') !== 'off' } catch {}
windows.onchange = () => {
  try { localStorage.setItem('tramped.diving.windows',windows.checked ? 'on' : 'off') } catch {}
  if (game.ended && !review) entryInfo(game)
  dirty = true
}
function setSpeed(percent) {
  game.settings.speed = percent/100
  pace.value = percent
  pace.setAttribute('aria-valuetext',percent+' percent')
  pace.style.setProperty('--value',100*(percent-pace.min)/(pace.max-pace.min)+'%')
  $('paceValue').value = percent+'%'
}
setSpeed(Math.round(100*game.settings.speed))
function changeSpeed(e) {
  // Account for all elapsed time at the old rate before changing it.
  if (!review) clock.at(e.timeStamp,true)
  setSpeed(pace.valueAsNumber)
  try { localStorage.setItem('tramped.diving.speed',String(game.settings.speed)) } catch {}
  dirty = true
}
pace.oninput = changeSpeed
// Return the arrows to the flip controls after dragging with a pointer.
pace.onpointerup = () => pace.blur()
pace.parentElement.addEventListener('wheel',e => {
  if (e.ctrlKey || e.metaKey) return
  const delta = Math.abs(e.deltaX)>Math.abs(e.deltaY) ? e.deltaX : -e.deltaY
  if (!delta) return
  e.preventDefault()
  pace.stepUp(Math.sign(delta)*(Math.abs(delta)>=80 ? 5 : 1))
  changeSpeed(e)
},{passive:false})

function liftResult(s) {
  const label = !s.lift ? 'Standard lift' : s.lift.power === 1 ? 'Perfect lift' :
    s.lift.offset < 0 ? 'Early' : 'Late'
  return s.gain ? label+' · +'+s.gain.toFixed(2)+' m' : label
}
function showSequence(s) {
  const next = s.phase === 'ready' ? 0 : aiming(s) ? 1 : canLift(s) ? 2 : -1
  const done = next >= 0 ? next : s.lift ? 3 : 2
  for (const [i,step] of steps.entries()) {
    step.classList.toggle('done',i < done)
    step.setAttribute('aria-current',i === next ? 'step' : 'false')
  }
  const first = s.start.spring ? 'Walk' : 'Lean'
  const second = s.start.spring ? 'Plant' : 'Lock'
  $('startLabel').textContent = first
  $('lockValue').textContent = s.lockTime == null ? second : angle(s.takeoffAngle)
  return next === 0 ? first : next === 1 ? second : 'Lift'
}
function showMeter(mark,{keys=[], cue, value, left, centre, right, released=false}) {
  const percent = n => 100*n+'%'
  timing.hidden = false
  timing.style.setProperty('--early',percent(mark.left))
  timing.style.setProperty('--late',percent(mark.right))
  timing.style.setProperty('--marker',percent(mark.position))
  timing.classList.toggle('incoming',!!keys.length && !mark.inside && mark.incoming)
  timing.classList.toggle('reverse',!mark.forward)
  timing.classList.toggle('rising',!!mark.rising)
  timing.classList.toggle('perfect',mark.inside)
  timing.classList.toggle('released',released)
  $('cueKey').hidden = !keys.length || !!review || touch.matches
  $('cueKey').textContent = keys.map(key => key === 'Space' ? key : key.slice(-1)).join('+')
  $('cue').textContent = cue
  $('aimValue').textContent = value
  $('leftMark').textContent = left
  $('reference').textContent = centre
  $('rightMark').textContent = right
  return mark.inside ? keys : []
}
function showOpening(s,mark,released) {
  const value = mark.target === 180 ? 'Dive' : turns(mark.target/360)+' flips'
  if (released) {
    const cue = mark.inside ? 'On time' : mark.until > 0 ? 'Opened early' : 'Opened late'
    const right = mark.target%720 === 180
    return showMeter(mark,{cue, value, released, centre:'Release', left:right ? 'Early' : 'Late', right:right ? 'Late' : 'Early'})
  }
  // The first held key in A/S/D/F order sets the pose. During a
  // keyboard overlap the diver only opens when all of them come up.
  const keys = s.liftTuck ? ['Space'] : shapeKeys.filter(key => s.keys.has(key))
  const cue = review && review.kind !== 'lesson' ? 'Opening' : mark.inside ? 'Release now!' :
    mark.approaching ? 'Release at centre' : 'Keep holding'
  return showMeter(mark,{keys, cue, value, left:s.liftTuck ? 'Tuck' : labels[keys[0]],
    centre:'Open', right:mark.another ? 'Next '+turns(mark.target/360+1) : 'Last pass'})
}
function nextTry(s) {
  const {impact,opened} = s
  if (s.start.spring && !impact.ok && s.lockTime === walkTime) {
    return impact.roll ? 'Tap Plant on step 3, then Lift on the bounce.' : 'Charge Front and tap Plant on step 3.'
  }
  if (!windows.checked || s.strike || !impact.roll) return impact.hint
  const pass = opened && openingMeter(opened,true)
  if (impact.ok) {
    if (!pass?.another || pass.target !== impact.target) return impact.hint
    return 'Try '+turns(pass.target/360+1)+' by holding for one more pass.'
  }
  const goal = target => target === 180 ? 'a dive' : turns(target/360)
  if (pass) {
    if (pass.inside) return impact.hint
    return (pass.until > 0 ? 'Hold a little longer' : 'Release earlier')+' for '+goal(pass.target)+'.'
  }
  if (s.lastPass) return 'Release on the last green pass for '+goal(s.lastPass)+'.'
  if (impact.twist) return impact.hint
  if (!opened && impact.shape === 'Straight' && s.takeoffCharge === 1) {
    if (onTarget(s)) return 'Hold Lift to tuck, then let go at 2½.'
    return s.start.spring ? 'Plant on step 3, then hold Lift to tuck.' : 'Lock in green, then hold Lift to tuck.'
  }
  if (impact.shape === 'Tuck' && s.takeoffCharge < 1 && onTarget(s)) {
    return 'For 2½, charge to 100% and hold Lift.'
  }
  return impact.hint
}
function showTiming(s) {
  const flying = s.phase === 'air'
  const locked = angle(s.takeoffAngle)
  const playback = review && review.kind !== 'lesson'
  const speed = game.timeScale * (review?.speed ?? 1)
  if (aiming(s) || showingPlant(s)) {
    const mark = aimMeter(s,speed)
    const near = s.takeoffAngle < mark.target && !mark.inside
    const set = s.lockTime != null
    let cue = playback ? 'Takeoff angle' : 'Lock at centre'
    if (s.start.spring) {
      if (!set) cue = mark.inside ? 'Plant now!' : near ? 'Plant on step 3' : 'Going long'
      else if (s.lockTime === walkTime) cue = 'Missed plant'
      else cue = mark.inside ? 'Good plant' : near ? 'Early plant' : 'Late plant'
    }
    return showMeter(mark,{keys:set ? [] : ['Space'],cue,value:locked,
      left:near ? 'Near edge' : '↑ Higher',centre:angle(mark.target),right:'Farther ↗'})
  }
  if (flying && windows.checked) {
    const released = s.opened && s.t-s.opened.at < .32
    const point = released ? s.opened : s.forecast
    const mark = point && openingMeter(point,released,speed)
    if (mark) return showOpening(s,mark,released)
  }
  if (approaching(s) || flying && s.t < .32 && !s.forecast && !s.opened && !s.twistGoal) {
    const mark = liftMeter(s,speed)
    const done = s.lift || flying
    const charged = !s.shape && (s.armed || s.charge)
    const hold = charged && !playback && !done
    const keep = s.lift && s.keys.has('Space') && (s.liftTuck || charged)
    const cue = done ? liftResult(s) : playback ? 'Lift timing' : mark.inside ? 'Lift now!' :
      mark.rising ? 'Lift on bounce' : hold ? 'Hold for tuck' : 'Tap for lift'
    let centre = mark.rising ? 'Wait' : 'Press here'
    if (done) centre = s.start.spring ? 'Bounce' : 'Knee bend'
    if (keep) centre = 'Keep holding'
    return showMeter(mark,{keys:done ? [] : ['Space'],cue,value:locked,left:'Late',centre,right:'Early'})
  }
  timing.hidden = true
  return []
}
function tuckLabel(s,highlight) {
  if (!windows.checked) return 'Tuck'
  if (highlight.includes('Space') || s.lastPass) return 'Open'
  // A partial charge can leave no reachable pass. Name the shape
  // without telling the player to hold it all the way to the water.
  return timing.hidden ? 'Tuck' : 'Hold'
}
function entryInfo(s) {
  const hit = s.impact
  $('result').classList.toggle('strike',!!s.strike)
  $('verdict').textContent = hit.message
  $('score').textContent = hit.score+' / 10'
  $('learn').hidden = hit.ok || !windows.checked
  $('hint').textContent = nextTry(s)
  $('liftResult').textContent = liftResult(s)
  if (s.strike) {
    const names = {middle:'torso', lumbar:'lower back', toe:'foot'}
    const part = names[s.strike.part] ?? s.strike.part
    $('skill').textContent = $('level').textContent
    $('detail').textContent = angle(s.takeoffAngle)+' takeoff · '+part+' contact'
    return
  }
  const skill = hit.ok ? hit.target === 180 ? 'dive' : turns(hit.target/360) : angle(hit.roll)
  const twist = hit.twist ? ' · '+turns(hit.twist)+' twist' : ''
  $('skill').textContent = (hit.roll ? hit.direction+' '+skill : 'Jump')+' · '+hit.shape+twist
  const error = Math.round(Math.abs(hit.error))
  const tilt = !hit.roll ? 'No rotation' :
    error ? error+'° '+(hit.error < 0 ? 'short of' : 'past')+' vertical' : 'Vertical'
  $('detail').textContent = tilt+' · '+hit.speed.toFixed(1)+' m/s'
}

// The first two taps are instantaneous. Leave their names on the
// replay strip for a beat, including when stepping through the lesson.
function replayInputs(s) {
  if (review.kind === 'lesson') {
    if (s.phase === 'ready') return s.hand ? 'Hold Front' : 'Release Front'
    if (s.phase === 'lean' && s.t < .27) return 'Tap Lean'
    if (s.phase === 'walk' && s.t < .27) return 'Tap Walk'
    if (showingPlant(s)) return 'Tap Plant'
    if (s.phase === 'push' && s.t < .27) return 'Tap Lock'
    if (s.keys.has('Space')) return 'Hold Lift'
    if (s.phase === 'air' && s.opened && s.t-s.opened.at < .32) return 'Release Lift'
  }
  const space = s.liftTuck ? 'Hold Lift' : s.start.spring && !s.lift ? 'Plant' : 'Lift'
  return [...s.keys].map(key => key === 'Space' ? space : labels[key]).filter(Boolean).join(' · ')
}
function display(s) {
  const ready = s.phase === 'ready'
  const result = s.impact && s.t >= resultTime
  const view = review ? 'replay' : ready ? 'ready' : result ? 'result' : 'live'
  if (document.body.dataset.view !== view) {
    document.body.dataset.view = view
    $('starts').hidden = view !== 'ready'
    $('loader').hidden = true
    $('result').hidden = view !== 'result'
    $('transport').hidden = !review
    document.querySelector('.pads').hidden = !!review
    $('watch').disabled = view === 'live' || !!review
    if (view === 'result') entryInfo(s)
  }
  canvas.dataset.phase = s.phase
  document.body.classList.toggle('spring',s.start.spring)
  if (ready) for (const button of starts) {
    button.setAttribute('aria-pressed', String(+button.dataset.height === s.start.height))
  }
  $('level').textContent = s.start.height+' m '+(s.start.spring ? 'springboard' : 'platform')
  const charge = s.armed || s.hand*s.charge
  const chargeTip = touch.matches ? 'Hold Front for full power' : 'Hold → for full power'
  const phase = {ready:chargeTip, lean:chargeTip, push:'Push', walk:'Approach', hurdle:'Hurdle', load:'Rebound'}
  const spin = angle(s.angle*180/Math.PI)+(s.twist ? ' · '+format(s.twist)+' twist' : '')
  $('summary').classList.toggle('strike',!!s.strike)
  $('motion').textContent = s.strike ? s.strike.message : s.impact ? s.impact.message+' · '+angle(s.impact.roll) :
    charge ? (charge > 0 ? 'Back' : 'Front')+' · '+Math.round(100*Math.abs(charge))+'%' :
    phase[s.phase] ?? spin
  $('summary').hidden = view === 'result'
  const step = showSequence(s)
  const highlight = showTiming(s)
  if (review) {
    $('source').textContent = replayTitles[review.kind]
    $('time').textContent = (s.total-review.frames[0].total).toFixed(2)+' s'
    $('inputs').textContent = replayInputs(s)
    $('seek').value = Math.floor(review.index)
    $('speed').textContent = review.speed+'×'
    $('play').textContent = review.play ? 'Ⅱ' : '▶'
    $('play').setAttribute('aria-label',review.play ? 'Pause replay' : 'Play replay')
    return
  }
  action.textContent = result ? 'Ready' : s.liftTuck ? tuckLabel(s,highlight) : step
  for (const button of buttons) {
    const {key, flip} = button.dataset
    const held = s.keys.has(key)
    button.classList.toggle('held',held)
    button.classList.toggle('perfect',highlight.includes(key))
    button.setAttribute('aria-pressed',String(held))
    if (key === 'Space') button.disabled = !(ready || result || canTimePress(s) || held)
    else if (key === 'ArrowUp') button.disabled = s.phase !== 'air'
    else button.disabled = !!s.impact || !!s.strike || !!flip && s.phase === 'air'
    if (flip) {
      const fill = Math.max(0,charge*Number(flip))
      button.style.setProperty('--charge',100*fill+'%')
      button.classList.toggle('full-charge',fill >= 1)
    }
  }
}

function clear() {
  physical.clear()
  pointers.clear()
  game.clearKeys()
  previous = null
  clock.reset()
  dirty = true
}
function reset(height=game.start.height) {
  clear()
  review = null
  game = new PracticeDive({height,speed:game.settings.speed},meter,clips)
}
function launch(time) {
  if (!render || review || $('guide').open) return
  if (game.lastLanding) return reset()
  if (game.lift || game.ended || game.strike) return
  if (game.phase === 'ready') {
    clock.at(time,true)
    game.press('Space')
    game.release('Space')
  } else if (game.phase === 'lean') clock.tap(game,'Space',time)
  else clock.hold(game,'Space',true,time)
  dirty = true
  return game.keys.has('Space')
}
function releaseLift(time) {
  if (game.keys.has('Space') || game.ended) input('Space',false,time)
}
function input(key, down, time, amount) {
  if (!render || review || $('guide').open) return false
  if (game.strike || game.lastLanding || game.ended && down) return false
  if (down && game.keys.has(key)) return false
  if (down && key === 'ArrowUp') {
    clock.twist(game,time,amount)
    if (!game.keys.has(key)) return false
  } else {
    // A late press can precede toe-off even though launch has already
    // cleared the arrow. Keep listening for its matching release.
    clock.hold(game,key,down,time)
  }
  dirty = true
}

onPress($('dive'),launch,releaseLift)
for (const button of buttons) {
  const key = button.dataset.key
  if (key === 'Space') continue
  button.onpointerdown = e => {
    if (e.button !== 0 || button.disabled) return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    pointers.down(e.pointerId,key,e.timeStamp)
  }
  button.onpointermove = e => {
    if (!pointers.owns(e.pointerId)) return
    const next = document.elementFromPoint(e.clientX,e.clientY)?.closest('.pads button')
    if (next) pointers.slide(e.pointerId,next.dataset.key,e.timeStamp)
  }
  button.onpointerup = e => pointers.up(e.pointerId,e.timeStamp)
  button.onpointercancel = button.onlostpointercapture = e => {
    if (pointers.owns(e.pointerId)) clear()
  }
  // Keyboard and accessibility clicks can toggle a hold without a pointer.
  button.onclick = e => {
    if (e.detail) return
    const id = 'assist:'+key
    if (pointers.owns(id)) pointers.up(id,e.timeStamp)
    else {
      pointers.down(id,key,e.timeStamp)
      if (key === 'ArrowUp') pointers.up(id,e.timeStamp)
    }
  }
}

function changeView() {
  camera = (camera+1)%views.length
  $('camera').setAttribute('aria-label','Change camera, current view '+views[camera])
  dirty = true
}
function pause() {
  if ($('guide').open) return $('guide').close()
  // Clear on the way in. The dialog's queued close event can arrive
  // after the player has already started charging the next dive.
  clear()
  $('lesson').hidden = !!review || game.phase !== 'ready' && !game.ended
  $('guide').showModal()
}
const replayTitles = {lesson:'Forward 2½',example:'Example',splash:'Splash',replay:'Your dive'}
function showReplay(kind) {
  const demo = kind !== 'replay'
  if (demo ? game.phase !== 'ready' && !game.ended : !game.ended) return
  clear()
  // The result appears while the splash is still settling. Include the
  // whole entry even when Replay is tapped on the first available frame.
  if (!demo) while (!game.settled) game.step()
  const frames = !demo ? game.replay() : kind === 'splash' ? splashExample(game.start.height,meter,clips)
    : example(game.start.height,meter,clips,kind === 'lesson')
  review = {kind,frames,index:0,speed:1,play:true}
  $('seek').max = frames.length-1
  previous = null
}
function exit() {
  review = null
  clear()
}
function seek(i) {
  review.play = false
  review.index = Math.max(0, Math.min(review.frames.length-1, Math.round(i)))
  dirty = true
}
function toggle() {
  if (review.index >= review.frames.length-1) review.index = 0
  review.play = !review.play
  previous = null
  dirty = true
}
function bind(button, action) {
  button.addEventListener('click',() => {
    button.blur()
    if (render) action()
  })
}
for (const button of starts) bind(button,() => {
  const height = +button.dataset.height
  reset(height)
  const url = new URL(location.href)
  url.searchParams.set('height',height)
  url.searchParams.delete('watch')
  try { history.replaceState(history.state,'',url) }
  catch { /* Selecting a height also works offline. */ }
})
bind($('watch'),() => showReplay('example'))
bind($('learn'),() => showReplay('lesson'))
bind($('lesson'),() => {
  $('guide').close()
  showReplay('lesson')
})
bind($('replay'),() => showReplay('replay'))
bind($('retry'),() => reset())
bind($('reset'),() => reset())
bind($('camera'),changeView)
bind($('help'),pause)
bind($('resume'),pause)
bind($('play'),toggle)
bind($('exit'),exit)
bind($('previous'),() => seek(Math.floor(review.index)-1))
bind($('next'),() => seek(Math.floor(review.index)+1))
bind($('speed'),() => {
  review.speed = review.speed === 1 ? .5 : review.speed === .5 ? .25 : 1
  dirty = true
})
$('seek').oninput = e => seek(+e.target.value)
addEventListener('keydown',e => {
  const key = e.code
  if (!render || e.altKey || e.metaKey || e.ctrlKey) return
  if ($('guide').open) {
    if (!e.repeat && key === 'KeyH') pause()
    return
  }
  if (key === 'Space' && e.target.tagName === 'BUTTON' && e.target !== $('dive')) return
  if (e.target === pace) {
    if (key.startsWith('Arrow')) return
    if (key === 'Space') e.target.blur()
  }
  if (!commands.includes(key) && !['KeyR','KeyC','KeyH','KeyV','KeyP','Escape'].includes(key)) return
  e.preventDefault()
  if (review && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    return seek(Math.floor(review.index)+(key === 'ArrowLeft' ? -1 : 1))
  }
  if (e.repeat) return
  if (key === 'KeyC') return changeView()
  if (key === 'KeyR') return reset()
  if (key === 'KeyH') return pause()
  if (review) {
    if (key === 'Escape' || key === 'KeyP') exit()
    if (key === 'Space') toggle()
    return
  }
  if (key === 'Escape') return pause()
  if (key === 'Space') {
    if (launch(e.timeStamp)) physical.add(key)
    return
  }
  if (key === 'KeyP' || key === 'KeyV') return showReplay(key === 'KeyV' ? 'example' : 'replay')
  if (input(key,true,e.timeStamp,e.shiftKey && key === 'ArrowUp' ? .25 : undefined) !== false) physical.add(key)
})
addEventListener('keyup',e => {
  if (!physical.delete(e.code)) return
  if (e.code === 'Space') releaseLift(e.timeStamp)
  else input(e.code,false,e.timeStamp)
})
addEventListener('blur',() => {
  clear()
  if (review) review.play = false
})
document.addEventListener('visibilitychange',clear)
addEventListener('resize',() => { dirty = true })

function loop(now) {
  requestAnimationFrame(loop)
  if ($('guide').open || document.hidden) return
  let s, visual
  if (review) {
    if (!dirty && !review.play) return
    const elapsed = previous == null ? 0 : Math.min(.25,(now-previous)/1000)
    previous = now
    const end = review.frames.length-1
    if (review.play) review.index = Math.min(end,review.index+elapsed*game.timeScale*review.speed/releaseTick)
    if (review.index === end) review.play = false
    const tick = Math.floor(review.index)
    s = review.frames[tick]
    visual = renderFrame(game,s,(review.index-tick)*releaseTick,review.frames[tick+1])
  } else {
    if (!dirty && (game.settled || game.phase === 'ready' && (!game.hand || game.charge === 1))) return
    clock.at(now)
    s = frame(game)
    // Bracket live motion with the same two ticks a replay uses. Keep
    // button feedback and the timing guide on the current input tick.
    const last = game.tail?.data
    visual = last && !game.settled ? renderFrame(game,last,game.buffer,s) : renderFrame(game,s,0)
  }
  const guide = visual.phase === 'lean' || approaching(visual) && visual.phase !== 'walk'
  render(visual,views[camera],guide ? game.projection(visual) : null)
  display(s)
  dirty = false
}
divingScene(canvas,readAthlete(),readLeotard(location.search)).then(draw => {
  render = draw
  const watch = params.get('watch')
  if (watch != null) showReplay(watch === 'first' ? 'lesson' : watch === 'splash' ? 'splash' : 'example')
  requestAnimationFrame(loop)
}).catch(error => {
  $('loader').textContent = 'Could not load the pool. WebGL 2 required.'
  console.error(error)
})

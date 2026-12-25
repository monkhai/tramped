import {commands, poses} from '../flight.js'
import {divingMeter} from './twist.js'
import {releaseTick} from '../release-flight.js'
import {session} from '../../transition/session.js'
import {inputClock} from '../input-clock.js'
import {pads, shapes} from '../dmt/pads.js'
import {onPress} from '../dmt/action.js'
import {readAthlete} from '../home/options.js'
import {readLeotard} from '../arenas/wardrobe.js'
import {playSpeed} from './dive.js'
import {PracticeDive, example, frame, renderFrame} from './replay.js'
import {divingScene} from './scene.js'
import {views} from './camera.js'
import {walkTime, hurdleTime} from './hurdle.js'
import {approaching, canLift, liftOffset, perfect, maxAngle, normalAngle} from './takeoff.js'

const $ = id => document.getElementById(id)
const canvas = document.querySelector('canvas')
const buttons = [...document.querySelectorAll('.pads button')]
const starts = [...document.querySelectorAll('[data-height]')]
const params = new URLSearchParams(location.search)
const clips = session(poses,__CLIPS__).clips
const meter = divingMeter()
const physical = new Set()
const pointers = pads(input,['KeyA',...shapes])
const clock = inputClock(dt => game.advance(Math.min(.5,dt)), () => game, canLift)
let game = new PracticeDive({height:params.get('height'),speed:readSpeed()},meter,clips)
let render, review, previous, camera = 0, dirty = true

const labels = {KeyA:'Puck', KeyS:'Tuck', KeyD:'Pike', KeyF:'Layout', Space:'Lift', ArrowUp:'Twist', ArrowLeft:'Back', ArrowRight:'Front'}
const format = n => Number(n.toFixed(2))
const angle = n => Math.round(Math.abs(n))+'°'
const turns = n => n % 1 === .5 ? (Math.floor(n) || '')+'½' : format(n)
const touch = matchMedia('(pointer: coarse)')
const action = $('dive').querySelector('span')
const timing = $('timing')
const pace = $('pace'), aim = $('aim')
aim.max = maxAngle

function readSpeed() {
  try {
    const speed = Number(localStorage.getItem('tramped.diving.speed'))
    if (speed >= .25 && speed <= 1) return speed
  } catch { /* File previews can block storage. */ }
  return playSpeed
}
function slider(control,change) {
  control.oninput = e => change(control.valueAsNumber,e.timeStamp)
  // Return the arrows to the flip controls after dragging with a pointer.
  control.onpointerup = () => control.blur()
  control.parentElement.addEventListener('wheel',e => {
    if (control.disabled || e.ctrlKey || e.metaKey) return
    const delta = Math.abs(e.deltaX)>Math.abs(e.deltaY) ? e.deltaX : -e.deltaY
    if (!delta) return
    e.preventDefault()
    control.stepUp(Math.sign(delta)*(Math.abs(delta)>=80 && control===pace ? 5 : 1))
    change(control.valueAsNumber,e.timeStamp)
  },{passive:false})
}
function readout(control,value,unit,label) {
  // A last drag event may arrive on the first airborne frame. Restore
  // the committed angle even if the thumb has already moved visually.
  if (control.valueAsNumber === value && control.getAttribute('aria-valuetext') === label) return
  control.value = value
  control.setAttribute('aria-valuetext',label)
  control.style.setProperty('--value',100*(value-control.min)/(control.max-control.min)+'%')
  $(control.id+'Value').value = value+unit
  if (control === aim) $('vector').setAttribute('transform','rotate('+value+' 6 20)')
}
function showAngle(degrees) {
  readout(aim,degrees,'°',degrees+' degrees from vertical')
}
function setSpeed(percent) {
  game.settings.speed = percent/100
  readout(pace,percent,'%',percent+' percent')
}
setSpeed(Math.round(100*game.settings.speed))
slider(pace,(percent,time) => {
  // Account for all elapsed time at the old rate before changing it.
  if (!review) clock.at(time,true)
  setSpeed(percent)
  try { localStorage.setItem('tramped.diving.speed',String(game.settings.speed)) } catch {}
  dirty = true
})
function aimAt(degrees,time) {
  if (review) return
  clock.at(time,true)
  game.aim(degrees)
  showAngle(game.takeoffAngle)
  dirty = true
}
slider(aim,aimAt)

function liftResult(s) {
  const label = !s.lift ? 'Standard lift' : s.lift.power === 1 ? 'Perfect lift' :
    s.lift.offset < 0 ? 'Early' : 'Late'
  return s.gain ? label+' · +'+s.gain.toFixed(2)+' m' : label
}
function showTiming(s) {
  const flying = s.phase === 'air'
  timing.hidden = !(approaching(s) || flying && s.t < .56)
  if (timing.hidden) return
  // Enlarge the last part of the scale without changing the timing window.
  // Freeze at the actual press, including when seeking through a replay.
  const peak = (s.start.spring ? walkTime+hurdleTime : 0)+s.bottomTime
  const recoil = s.loadTime-s.bottomTime
  const pos = offset => 100*Math.min(1,(peak+offset)/(peak+recoil))**(s.start.spring ? 2 : 1)+'%'
  const offset = s.lift?.offset ?? (flying ? recoil : liftOffset(s))
  const inside = Math.abs(offset) <= perfect
  timing.style.setProperty('--early',pos(-perfect))
  timing.style.setProperty('--late',pos(perfect))
  timing.style.setProperty('--marker',pos(offset))
  timing.classList.toggle('perfect',inside)
  $('cue').textContent = s.lift || flying ? liftResult(s) : review ? 'Lift timing' :
    inside ? 'Lift now!' : touch.matches ? 'Tap Lift in green' : 'Press Space in green'
}
function entryInfo(s) {
  const hit = s.impact
  $('result').classList.toggle('strike',!!s.strike)
  $('verdict').textContent = hit.message
  $('score').textContent = hit.score+' / 10'
  $('hint').textContent = hit.hint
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

function display(s) {
  const ready = s.phase === 'ready'
  const result = s.impact && s.t >= .55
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
  aim.disabled = !!review || !(ready || approaching(s))
  showAngle(s.takeoffAngle)
  if (ready) for (const button of starts) {
    button.setAttribute('aria-pressed', String(+button.dataset.height === s.start.height))
  }
  $('level').textContent = s.start.height+' m '+(s.start.spring ? 'springboard' : 'platform')
  const charge = s.armed || s.hand*s.charge
  const phase = {ready:touch.matches ? 'Hold Back or Front to rotate' : 'Hold ← or → to rotate',
    push:'Push', walk:'Approach', hurdle:'Hurdle', load:'Rebound'}
  const spin = angle(s.angle*180/Math.PI)+(s.twist ? ' · '+format(s.twist)+' twist' : '')
  $('summary').classList.toggle('strike',!!s.strike)
  $('motion').textContent = s.strike ? s.strike.message : s.impact ? s.impact.message+' · '+angle(s.impact.roll) :
    charge ? (charge > 0 ? 'Back' : 'Front')+' · '+Math.round(100*Math.abs(charge))+'%' :
    phase[s.phase] ?? spin
  $('summary').hidden = view === 'result'
  showTiming(s)
  if (review) {
    $('source').textContent = review.demo ? 'Example' : 'Your dive'
    $('time').textContent = (s.total-review.frames[0].total).toFixed(2)+' s'
    $('inputs').textContent = [...s.keys].map(key => labels[key]).filter(Boolean).join(' · ')
    $('seek').value = Math.floor(review.index)
    $('speed').textContent = review.speed+'×'
    $('play').textContent = review.play ? 'Ⅱ' : '▶'
    $('play').setAttribute('aria-label',review.play ? 'Pause replay' : 'Play replay')
    return
  }
  const lift = canLift(s)
  action.textContent = result ? 'Ready' : ready && s.start.spring ? 'Start' : lift ? 'Lift' : 'Dive'
  $('dive').classList.toggle('perfect',lift && Math.abs(liftOffset(s)) <= perfect)
  for (const button of buttons) {
    const {key, flip} = button.dataset
    const held = s.keys.has(key)
    button.classList.toggle('held',held)
    button.setAttribute('aria-pressed',String(held))
    if (key === 'Space') button.disabled = !(ready || result || lift)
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
  const takeoffAngle = height === game.start.height ? game.takeoffAngle : undefined
  game = new PracticeDive({height,speed:game.settings.speed,takeoffAngle},meter,clips)
}
function launch(time) {
  if (!render || review || $('guide').open) return
  if (game.ended && game.t >= .55) return reset()
  if (game.phase === 'ready') {
    clock.at(time,true)
    game.press('Space')
    game.release('Space')
  } else if (game.lift || !clock.tap(game,'Space',time)) return
  dirty = true
}
function input(key, down, time, amount) {
  if (!render || review || game.ended || game.strike || $('guide').open) return false
  if (!down) clock.release(game,key,time)
  else {
    if (game.keys.has(key)) return false
    if (key === 'ArrowUp') clock.twist(game,time,amount)
    else {
      clock.at(time,true)
      game.press(key)
    }
    if (!game.keys.has(key)) return false
  }
  dirty = true
}

onPress($('dive'),launch)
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
  clear()
  $('guide').showModal()
}
function showReplay(demo) {
  if (demo ? game.phase !== 'ready' && !game.ended : !game.ended) return
  clear()
  // The result appears while the splash is still settling. Include the
  // whole entry even when Replay is tapped on the first available frame.
  if (!demo) while (!game.settled) game.step()
  const frames = demo ? example(game.start.height,meter,clips) : game.replay()
  review = {demo,frames,index:0,speed:1,play:true}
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
bind($('watch'),() => showReplay(true))
bind($('replay'),() => showReplay(false))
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
$('guide').onclose = clear
addEventListener('keydown',e => {
  const key = e.code
  if (!render || e.altKey || e.metaKey || e.ctrlKey) return
  if ($('guide').open) {
    if (!e.repeat && key === 'KeyH') pause()
    return
  }
  if (key === 'Space' && e.target.tagName === 'BUTTON') return
  if (e.target === aim || e.target === pace) {
    if (key.startsWith('Arrow')) return
    if (key === 'Space') e.target.blur()
  }
  if (!review && !game.count && (key === 'KeyQ' || key === 'KeyE')) {
    e.preventDefault()
    return aimAt(game.takeoffAngle+(key === 'KeyQ' ? -1 : 1),e.timeStamp)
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
  if (key === 'Space') return launch(e.timeStamp)
  if (key === 'KeyP' || key === 'KeyV') return showReplay(key === 'KeyV')
  if (input(key,true,e.timeStamp,e.shiftKey && key === 'ArrowUp' ? .25 : undefined) !== false) physical.add(key)
})
addEventListener('keyup',e => {
  if (physical.delete(e.code)) input(e.code,false,e.timeStamp)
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
  let s, remainder
  if (review) {
    if (!dirty && !review.play) return
    const elapsed = previous == null ? 0 : Math.min(.25,(now-previous)/1000)
    previous = now
    const end = review.frames.length-1
    if (review.play) review.index = Math.min(end,review.index+elapsed*game.timeScale*review.speed/releaseTick)
    if (review.index === end) review.play = false
    const tick = Math.floor(review.index)
    s = review.frames[tick]
    remainder = (review.index-tick)*releaseTick
  } else {
    if (!dirty && (game.settled || game.phase === 'ready' && (!game.hand || game.charge === 1))) return
    clock.at(now)
    s = frame(game)
    remainder = game.buffer
  }
  const guide = !review && !game.count && game.phase !== 'walk' && game.takeoffAngle !== normalAngle(game.start)
  render(renderFrame(game,s,remainder),views[camera],guide ? game.projection() : null)
  display(s)
  dirty = false
}
divingScene(canvas,readAthlete(),readLeotard(location.search)).then(draw => {
  render = draw
  if (params.has('watch')) showReplay(true)
  requestAnimationFrame(loop)
}).catch(error => {
  $('loader').textContent = 'Could not load the pool. WebGL 2 required.'
  console.error(error)
})

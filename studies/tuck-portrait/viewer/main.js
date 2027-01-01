import {createStage, decode, framing} from './stage.js'
import {drawIcons} from './icons.js'
import {gestures} from './gestures.js'

const byId = id => document.getElementById(id)
const assets = JSON.parse(byId('assets').textContent)
byId('assets').remove()
const {shapes} = assets
const body = document.body
const stage = byId('stage')
const canvas = byId('canvas')
const still = byId('still')
const frames = byId('frames')
const save = byId('save')
const modes = [...byId('modes').querySelectorAll('button')]
const angles = [...byId('views').querySelectorAll('button')]
const touch = matchMedia('(pointer:coarse)')
const local = new Set((body.dataset.scenes || '').split(' '))
const clamp = (n,a,b) => Math.min(b,Math.max(n,a))

for (const pose of shapes) {
  const pick = document.createElement('button')
  pick.innerHTML = `<img alt="" draggable="false"><span>${pose.title}</span>`
  pick.querySelector('img').src = pose.still
  pick.onclick = () => choose(pose, mode)
  byId('shapes').append(pick)
  pose.pick = pick
  const slot = document.createElement('div')
  slot.className = 'slot'
  slot.innerHTML = `<div><img alt="${pose.title}" draggable="false"></div>
    <button title="Inspect ${pose.title}">${pose.title} <i data-icon="expand"></i></button>`
  pose.frame = slot.firstElementChild
  pose.frame.firstChild.src = pose.still
  slot.querySelector('button').onclick = () => choose(pose, 'model', true)
  frames.append(slot)
}
drawIcons()

let viewer, split, generation = 0, current, mode, models = []
const view = {yaw:28, tilt:0, x:0, y:0, zoom:1, anchor:null}
const full = () => mode === 'compare'
const homeAngle = () => full() ? 35 : current.id === 'pike' ? 28 : current.id === 'tuck' ? 45 : 43
const centered = () => view.yaw === homeAngle() && view.tilt === 0
const canZoom = () => !full()
const inactive = () => canvas.hidden || mode === 'studio'

function downloadLinks() {
  const title = current.title
  byId('saveTitle').textContent = title
  const model = byId('file')
  if (!current.link) {
    current.link = URL.createObjectURL(new Blob([decode(current.model)], {type:'model/gltf-binary'}))
  }
  model.href = current.link
  model.download = 'Tramped-' + title + '.glb'
  byId('photo').href = current.still
  byId('photo').download = 'Tramped-' + title + '.webp'
  const file = title + '.blend'
  byId('blend').hidden = !local.has(file)
  if (!byId('blend').hidden) byId('blend').href = file
}

function instructions() {
  const mobile = touch.matches
  const caption = full() ? 'Five flight shapes' : current.title
  const label = full() ? 'Linked views' : mode === 'studio' ? 'Studio render' : split ? 'Detail' : '3D view'
  byId('caption').textContent = caption + '  ·  ' + label
  let hint = mobile ? 'Drag to turn · Pinch to zoom · Two fingers to pan' :
    'Drag to turn · Scroll to zoom · Shift + drag to pan'
  if (split) hint = mobile ? 'Tap the figure to inspect · Drag to turn · Pinch to zoom' :
    'Click the figure to inspect · Drag to turn · Scroll to zoom'
  if (full()) {
    const select = mobile ? 'Tap a figure to inspect' : 'Click a figure to inspect'
    hint = viewer ? 'Drag to turn all five · ' + select : select
  }
  if (mode === 'studio') hint = !viewer ? '3D unavailable · Showing the studio render' :
    mobile ? 'Tap to zoom · Drag to pan' : 'Click to zoom · Drag to pan'
  byId('hint').textContent = hint
  stage.setAttribute('aria-label', caption + '. ' + hint)
}

function fallback() {
  viewer = null
  body.dataset.fallback = ''
  byId('modes').querySelector('[data-view=model]').disabled = true
  choose(current, mode === 'compare' ? 'compare' : 'studio')
}

async function choose(pose, nextMode, keepAngle = false) {
  const ticket = ++generation
  const carry = keepAngle || (mode === 'model' && !centered() && nextMode !== 'studio')
  current = pose
  mode = nextMode === 'model' && !viewer ? 'studio' : nextMode
  body.dataset.mode = mode
  save.open = false
  save.hidden = full()
  for (const button of modes) button.setAttribute('aria-pressed',button.dataset.view === mode)
  for (const item of shapes) item.pick.setAttribute('aria-pressed',item === pose)
  still.src = pose.still
  still.alt = pose.title + ' in flight'
  frames.hidden = !full()
  canvas.hidden = true
  still.hidden = full()
  for (const img of frames.querySelectorAll('img')) img.hidden = false
  split = null
  stage.classList.remove('split')
  models = []
  fit(!carry)
  instructions()
  const hash = full() ? 'all' : pose.id + (mode === 'studio' ? '/studio' : '')
  if (location.hash !== '#' + hash) history.replaceState(null, '', '#' + hash)
  byId('status').textContent = ''
  if (!viewer || mode === 'studio') return
  const loading = setTimeout(() => {
    if (ticket === generation) byId('status').textContent = 'Loading 3D…'
  }, 300)
  try {
    const active = full() ? shapes : [pose]
    const loaded = await Promise.all(active.map(async shape => ({
      model: await viewer.prepare(shape),
      frame: full() ? shape.frame : stage,
    })))
    if (ticket !== generation) return
    models = loaded
    canvas.hidden = false
    still.hidden = true
    for (const img of frames.querySelectorAll('img')) img.hidden = true
    byId('status').textContent = ''
    requestDraw()
  } catch {
    if (ticket === generation) fallback()
  } finally {
    clearTimeout(loading)
  }
}


let scheduled = false, spinning = false, previousTime
function requestDraw() {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(draw)
}

function draw(now) {
  scheduled = false
  if (spinning && !inactive()) {
    view.yaw += Math.min(90, now - (previousTime ?? now)) * .026
    previousTime = now
    requestDraw()
  }
  const angle = (view.yaw % 360 + 360) % 360
  byId('angle').textContent = (Math.round(angle) % 360) + '°'
  byId('scale').textContent = Math.round(view.zoom*100) + '%'
  byId('in').disabled = view.zoom >= 6
  byId('out').disabled = view.zoom <= 1
  stage.classList.toggle('panned', view.zoom > 1)
  for (const button of angles) {
    const aim = button.dataset.angle === 'home' ? homeAngle() : Number(button.dataset.angle)
    const active = !spinning && view.tilt === 0 && (aim + 360) % 360 === angle
    button.setAttribute('aria-pressed', active)
  }
  still.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.zoom})`
  if (!models.length || !viewer) return
  try {
    const area = stage.getBoundingClientRect()
    const items = models.map(({model,frame}) => ({model,rect:frame.getBoundingClientRect()}))
    const hadDetail = Boolean(split)
    split = framing(items,view,area)
    if (Boolean(split) !== hadDetail) {
      stage.classList.toggle('split', Boolean(split))
      view.anchor = null
      view.x = view.y = 0
      instructions()
    }
    if (split) stage.style.setProperty('--line', split.w+'px')
    viewer.draw(items,view,area,split)
  } catch {
    fallback()
  }
}

function stop() {
  if (!spinning) return
  spinning = false
  previousTime = undefined
  byId('turn').setAttribute('aria-pressed',false)
  requestDraw()
}

function fit(home = false) {
  stop()
  view.x = view.y = 0
  view.zoom = 1
  view.anchor = null
  if (home) {
    view.yaw = homeAngle()
    view.tilt = 0
  }
  requestDraw()
}

function limitPan() {
  const extent = (view.zoom-1)/2
  const w = (stage.clientWidth - (split?.w || 0)) * extent
  const h = stage.clientHeight * extent
  view.x = clamp(view.x,-w,w)
  const extra = split ? (split.overview-split.detail)*split.h/split.detail*view.zoom : 0
  view.y = clamp(view.y,-h-extra,view.anchor ? h+extra : h)
}

// Project a hit in the overview onto the inspection camera.
function inspectPoint(x,y) {
  if (!split || x === undefined) return false
  const r = stage.getBoundingClientRect()
  if (x-r.left >= split.w) return false
  const u = 2*(x-r.left)/split.w - 1
  const v = 1 - 2*(y-r.top)/split.h
  view.anchor = viewer.pick(models[0].model,u,v)
  view.x = view.y = 0
  requestDraw()
  return true
}

function zoom(factor,x,y) {
  if (!canZoom()) return
  stop()
  const next = clamp(factor*view.zoom,1,6)
  const scale = next/view.zoom
  const r = stage.getBoundingClientRect()
  if (inspectPoint(x,y)) x = y = undefined
  const u = x === undefined ? 0 : x-r.left-(r.width+(split?.w || 0))/2
  const v = y === undefined ? 0 : y-r.top-r.height/2
  view.x = u+(view.x-u)*scale
  view.y = v+(view.y-v)*scale
  view.zoom = next
  limitPan()
  requestDraw()
}

function move(dx,dy,pan) {
  if (mode === 'studio' || (pan && canZoom())) {
    view.x += dx
    view.y += dy
    limitPan()
  } else {
    const rate = clamp(264/stage.clientWidth,.23,.62)
    view.yaw -= dx * rate
    view.tilt = clamp(view.tilt+dy * rate,-88,88)
  }
  requestDraw()
}

gestures(stage,{
  stop, canZoom, move, zoom,
  tap(double,x,y) {
    if (full()) {
      // Pointer capture lets a drag cross cells. Select on release only
      // when the gesture stayed a tap, preserving the angle just chosen.
      const hit = shapes.find(pose => {
        const r = pose.frame.getBoundingClientRect()
        return x >= r.left && x < r.right && y >= r.top && y < r.bottom
      })
      if (hit) choose(hit, 'model', true)
      return
    }
    if (inspectPoint(x,y) || (mode === 'studio' ? double : !double)) return
    if (view.zoom > 1) fit()
    else zoom(2.4,x,y)
  },
})

for (const button of modes) button.onclick = () => choose(current,button.dataset.view)
for (const button of angles) button.onclick = () => {
  fit(true)
  if (button.dataset.angle !== 'home') view.yaw = Number(button.dataset.angle)
}
byId('turn').onclick = () => {
  if (spinning) return stop()
  if (inactive()) return
  fit()
  spinning = true
  byId('turn').setAttribute('aria-pressed',true)
  requestDraw()
}
byId('scale').onclick = () => fit()
byId('reset').onclick = () => fit(true)
byId('out').onclick = () => zoom(1/1.4)
byId('in').onclick = () => zoom(1.4)
save.addEventListener('toggle', () => {
  if (save.open) downloadLinks()
})
save.addEventListener('click',e => {
  if (e.target.closest('a')) save.open = false
})
document.addEventListener('pointerdown',e => {
  if (!save.contains(e.target)) save.open = false
})
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === 'Escape') {
    if (save.open) save.open = false
    else if (full()) choose(current,'model')
    else fit(true)
    return
  }
  if (save.open) return
  if (/^[1-5]$/.test(e.key)) return choose(shapes[Number(e.key)-1], full()?'model':mode)
  if (e.key === '+' || e.key === '=') zoom(1.4)
  else if (e.key === '-') zoom(1/1.4)
  else if (e.key === '0') fit(true)
  else if (e.key.startsWith('Arrow')) {
    stop()
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
    if (mode === 'studio' || e.shiftKey) move(-dx*36,dy*36,true)
    else {
      view.yaw += dx*15
      if (dy) {
        // Step back onto the 10° grid after a drag or the 88° end stop.
        const angle = view.tilt / 10
        const next = dy > 0 ? Math.floor(angle) + 1 : Math.ceil(angle) - 1
        view.tilt = clamp(10 * next,-88,88)
      }
      requestDraw()
    }
  } else return
  e.preventDefault()
})

function restore() {
  const [id,display] = location.hash.slice(1).split('/')
  const pose = shapes.find(s => s.id === id) || shapes[1]
  choose(pose, !id || id === 'all' ? 'compare' : display === 'studio' ? 'studio' : 'model')
}
try {
  viewer = createStage(canvas, assets)
} catch {
  viewer = null
}
if (!viewer) {
  body.dataset.fallback = ''
  modes[0].disabled = true
}
canvas.addEventListener('webglcontextlost',e => {e.preventDefault(); fallback()})
window.addEventListener('hashchange',restore)
new ResizeObserver(() => {limitPan();requestDraw()}).observe(stage)
restore()

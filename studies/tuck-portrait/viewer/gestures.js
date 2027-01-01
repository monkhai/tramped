// Gestures use CSS pixels so a user's zoom anchor survives a change of DPR.
export function gestures(stage, actions) {
  const pointers = new Map()
  const coords = e => [e.clientX, e.clientY]
  const distance = ([x,y],[u,v]) => Math.hypot(x-u,y-v)
  let start, moved, lastTap
  const centre = (p,q) => [(p[0]+q[0])/2, (p[1]+q[1])/2]
  const current = () => [...pointers.values()]

  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || (e.button !== 0 && e.button !== 2)) return
    if (pointers.size >= 2) return
    stage.setPointerCapture(e.pointerId)
    start = coords(e)
    pointers.set(e.pointerId, start)
    moved = pointers.size > 1 || e.button === 2
    actions.stop()
  })
  stage.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return
    const prev = pointers.get(e.pointerId)
    const next = coords(e)
    const oldPair = current()
    if (!moved && distance(next,start)<3) return
    moved = true
    pointers.set(e.pointerId, next)
    const pair = current()
    if (pair.length === 2) {
      const a = centre(...oldPair)
      const b = centre(...pair)
      const ratio = distance(...pair)/Math.max(2,distance(...oldPair))
      actions.zoom(ratio, ...a)
      actions.move(b[0]-a[0],b[1]-a[1],true)
    } else {
      actions.move(next[0]-prev[0],next[1]-prev[1],e.shiftKey || e.buttons === 2)
    }
  })
  function release(e) {
    if (!pointers.delete(e.pointerId)) return
    if (moved || e.type !== 'pointerup') {
      lastTap = null
      return
    }
    const now = performance.now()
    const double = lastTap && now-lastTap.time < 320 && distance(lastTap.point,start)<30
    actions.tap(double, ...start)
    lastTap = double ? null : {time:now, point:start}
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(type, release)
  stage.addEventListener('wheel', e => {
    if (!actions.canZoom()) return
    e.preventDefault()
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 200 : 1)
    const rate = e.ctrlKey ? .009 : .0022
    actions.zoom(Math.exp(-Math.max(-1,Math.min(1,dy*rate))),e.clientX,e.clientY)
  }, {passive:false})
  stage.addEventListener('contextmenu', e => e.preventDefault())
}

// Moving a window between screens can change the backing scale without
// changing the CSS box. Wake a resting scene and re-arm for the new scale.
// Also check on frames we already requested, in case no event was sent.
export function watchDisplay(canvas,invalidate){
  let ratio,query
  function changed(){
    if(ratio===devicePixelRatio)return false
    ratio=devicePixelRatio
    query?.removeEventListener('change',wake)
    query=matchMedia(`(resolution: ${ratio}dppx)`)
    query.addEventListener('change',wake)
    return true
  }
  function wake(){if(changed())invalidate()}
  changed()
  canvas.addEventListener('webglcontextrestored',invalidate)
  addEventListener('resize',wake)
  addEventListener('focus',wake)
  return changed
}

// A stationary scene needs no display-link callbacks. A change requests one
// frame, then the game returns true while motion or a live clock remains.
// Queue at most one callback even when several inputs arrive in a frame.
export function frameLoop(canvas){
  let draw,queued=false,dirty=true
  const resolutionChanged=canvas?watchDisplay(canvas,invalidate):()=>false
  function invalidate(){dirty=true;request()}
  function request(){
    if(!draw||queued)return
    queued=true
    requestAnimationFrame(frame)
  }
  function frame(now){
    queued=false
    const changed=resolutionChanged()||dirty
    dirty=false
    if(draw(now,changed))request()
  }
  return {
    invalidate,
    start(render,now){
      draw=render
      if(now===undefined)request()
      else frame(now)
    }
  }
}

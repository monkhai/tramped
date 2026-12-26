// A stationary scene needs no display-link callbacks. A change requests one
// frame, then the game returns true while motion or a live clock remains.
// Queue at most one callback even when several inputs arrive in a frame.
export function frameLoop(){
  let draw,queued=false,dirty=true
  function request(){
    if(!draw||queued)return
    queued=true
    requestAnimationFrame(frame)
  }
  function frame(now){
    queued=false
    const changed=dirty
    dirty=false
    if(draw(now,changed))request()
  }
  return {
    invalidate(){dirty=true;request()},
    start(render,now){
      draw=render
      if(now===undefined)request()
      else frame(now)
    }
  }
}

// Web and iOS display a local prediction while the server steps the same
// control stream. No practice rewinds or gameplay settings enter this clock.
export function controlClock(run,{send,progress,checking,landed,abort}) {
  let origin,heartbeat = 0,settled = 0
  function at(time) {
    const a = run.attempt
    if (origin===undefined || !a || run.ending) return false
    const now = time>1e12 ? time-performance.timeOrigin : time
    // Keep exact tick boundaries after converting each event’s clock to wall time.
    const tick = Math.floor((now-origin)/a.tickMs+1e-9)
    if (a.result || run.done) {
      // The verified stream stops at skill ten. Advance only the display,
      // even when the verdict has already arrived and closed the socket.
      const finish = a.game.outBounce
      if (finish && !finish.done) {
        while (!finish.done && a.tick+settled<tick) { a.game.step(); settled++ }
        if (finish.done) landed()
        return true
      }
      if (!a.game.ended && a.game.phase!=='miss') return false
      while (settled<140 && a.tick+settled<tick) { a.game.step(); settled++ }
      return settled<140
    }
    if (tick<=a.tick) return false
    if (tick-a.tick>180) { abort('The game was interrupted. Start a new attempt.'); return false }
    const before = a.count
    a.advance(tick)
    if (a.count!==before) progress(a)
    if (a.result || a.tick-heartbeat>=28) {
      send([a.tick])
      heartbeat = a.tick
    }
    if (a.result) {
      const bounce = a.event==='trampoline' && a.result.state==='verified'
      if (bounce) a.game.startOutBounce()
      checking(bounce)
    }
    return true
  }
  function edge(game,key,down,amount,stamp) {
    const a = run.attempt
    if (run.done || run.ending || !a || a.result || game!==a.game || game.keys.has(key)===!!down) return
    if (origin===undefined) {
      if (key!=='Space' || !down) return
      origin = stamp ?? performance.now()
    }
    const quarter = key==='ArrowUp' && amount===.25
    a.input(key,down,quarter)
    if (game.keys.has(key)!==!!down) return
    send(quarter?[a.tick,key,down,1]:[a.tick,key,down])
  }
  return {
    // A ranked attempt waits for the first jump. Once started it may see
    // display callbacks between ticks or after the socket closes while
    // the last bounce is still moving.
    get running() {
      const a = run.attempt
      if (origin===undefined || !a || run.ending) return false
      if (!a.result && !run.done) return true
      if (a.game.outBounce) return !a.game.outBounce.done
      return (a.game.ended || a.game.phase==='miss') && settled<140
    },
    at,reset(){},
    // Read only after at(). Inputs or the heartbeat may already have
    // advanced past this display timestamp. Never wrap back to a later
    // fraction or put presentation time into the game's input buffer.
    pictureFraction(time) {
      const a = run.attempt
      if (origin===undefined || !a || run.ending || !Number.isFinite(time)) return null
      if (a.result || run.done) {
        const g = a.game
        const moving = g.outBounce ? !g.outBounce.done :
          (g.ended || g.phase==='miss') && settled<140 && !g.fall?.settled
        if (!moving) return null
      }
      const now = time>1e12 ? time-performance.timeOrigin : time
      return Math.max(0,Math.min(1,(now-origin)/a.tickMs-(a.tick+settled)))
    },
    press(game,key,stamp) { edge(game,key,1,undefined,stamp) },
    release(game,key,time) { at(time); edge(game,key,0) },
    twist(game,time,amount) { at(time); if (game.canStartTwist || game.canQueueTwist) edge(game,'ArrowUp',1,amount) }
  }
}

// Input timestamps and animation frames share a clock. Consume time under
// the previous button state, then let the caller apply the input change.
// A frame may have been scheduled before the latest event was dispatched.
const localTime = stamp => stamp > 1e12 ? stamp - performance.timeOrigin : stamp
const snapshot = game => ({
  ...game,keys:new Set(game.keys),turns:game.turns.map(turn=>({...turn})),
  curve:game.curve && {...game.curve}
})

// The iPhone and browser clocks keep the same timestamped holds. Reuse
// expired frames only. At very high refresh rates the live window may
// contain more than 32 frames, and every one must remain replayable.
function copyInto(to,from){
  for(const key in to)if(!Object.hasOwn(from,key))delete to[key]
  return Object.assign(to,from)
}
function remember(frame,game,time,now){
  const f=frame??{state:{},keys:new Set(),turns:[],curve:{},events:[],turnPool:[],bed:{}}
  f.time=time;f.end=now;f.game=game;f.events.length=0
  const state=copyInto(f.state,game)
  f.keys.clear()
  for(const key of game.keys)f.keys.add(key)
  state.keys=f.keys
  f.turns.length=game.turns.length
  for(let i=0;i<game.turns.length;i++)f.turns[i]=copyInto(f.turnPool[i]??={},game.turns[i])
  state.turns=f.turns
  state.curve=game.curve&&copyInto(f.curve,game.curve)
  f.restore=game.dynamics?.checkpoint(f.bed)
  return f
}

export function inputClock(advance, liveGame = () => null, canTap) {
  let previous = null
  let flight = null
  const recent = [],available=[]
  function recycle(frame){if(available.length<32)available.push(frame)}
  function truncate(length){
    while(recent.length>length)recycle(recent.pop())
  }
  // A touch sequence can arrive several frames after the lift it
  // timed. Keep every edge in that sequence on the same clock.
  const historyMs = canTap ? 260 : 100
  function hold(game,key,held){
    if(held)game.press(key)
    else game.release(key)
  }
  function tap(game,key){
    if(!canTap?.(game))return false
    game.press(key)
    game.release(key)
    return true
  }
  function replayInput(game,event){
    const {time,key}=event
    if(!(time<previous&&previous-time<=historyMs)||liveGame()!==game)return false
    const index=recent.findLastIndex(frame=>frame.time<=time&&frame.game===game&&
      (event.tap?canTap(frame.state):event.held!=null||key==='ArrowUp'||frame.state.hand))
    if(index<0)return false
    // Deliver every recorded edge in timestamp order from the same checkpoint.
    const match=recent[index]
    const events=recent.slice(index).flatMap(frame=>frame.events)
    events.push(event)
    events.sort((a,b)=>a.time-b.time)
    const replay=Object.assign(Object.create(Object.getPrototypeOf(game)),snapshot(match.state))
    if(match.restore)replay.dynamics=match.restore()
    let cursor=match.time
    for(const input of events){
      replay.advance((input.time-cursor)/1000)
      if(input.tap){
        if(!tap(replay,input.key))return false
      }else if(input.held!=null){
        hold(replay,input.key,input.held)
      }else if(input.down){
        if(replay.count===input.jump&&replay.canStartTwist)replay.press(input.key,input.amount)
      }else replay.release(input.key)
      cursor=input.time
    }
    replay.advance((previous-cursor)/1000)
    // Only a flip-arrow release can cross a scored touchdown, and only
    // when the replay reproduces that landing. The session clock stays live.
    const {lastLanding}=game
    const sameLanding=match.state.phase==='air'&&events.every(e=>e.key==='ArrowLeft'||e.key==='ArrowRight')&&
      lastLanding&&Object.keys(lastLanding).every(k=>lastLanding[k]===replay.lastLanding?.[k])
    if(replay.lastLanding!==lastLanding&&!sameLanding||event.down&&replay.count!==event.jump)return false
    Object.assign(game,replay,{lastLanding})
    truncate(index+1)
    match.events=events
    match.end=previous
    return true
  }
  return {
    reset() { previous = flight = null; recent.length = available.length = 0 },
    at(timestamp, input = false) {
      if (input) truncate(0)
      if (!Number.isFinite(timestamp)) return false
      const now = localTime(timestamp)
      if (previous !== null && now < previous) return false
      const elapsed = previous === null ? 0 : (now - previous) / 1000
      const game = liveGame()
      // Keep a checkpoint before a frame that can race a flip release or
      // an airborne twist. A frame can straddle the start of the window.
      while (recent.length && recent[0].end < now-historyMs) recycle(recent.shift())
      const twistFlight=game?.canStartTwist||game?.phase==='bed'&&typeof game.requestTwist==='function'
      // Keep the interval after a tap too. A manual shape can start
      // after the lift button comes up but before the feet leave.
      const timing=game&&canTap&&game.phase!=='ready'&&!game.ended
      if (!input && (game?.hand||twistFlight||timing) && !game.fall && elapsed > 0 && elapsed <= 1) {
        recent.push(remember(available.pop(),game,previous,now))
      }
      previous = now
      const result=advance(elapsed)
      const current=liveGame()
      if(!current?.canStartTwist)flight=null
      else if(flight?.game!==current||flight.jump!==current.count)flight={game:current,jump:current.count,time:now}
      return result
    },
    // Both edges matter when a finger slides from one shape to another.
    // Applying just the release on time would insert a spurious opening.
    hold(game,key,held,timestamp){
      if(replayInput(game,{time:localTime(timestamp),key,held}))return
      this.at(timestamp,true)
      if(liveGame()===game)hold(game,key,held)
    },
    tap(game,key,timestamp){
      if(!canTap||liveGame()!==game)return false
      if(replayInput(game,{time:localTime(timestamp),key,tap:true}))return true
      if(!canTap(game))return false
      this.at(timestamp,true)
      return liveGame()===game&&tap(game,key)
    },
    twist(game,timestamp,amount){
      const time=localTime(timestamp)
      if(time<previous){
        if(!game.canStartTwist||liveGame()!==game)return
        if(replayInput(game,{time,key:'ArrowUp',down:true,amount,jump:game.count}))return
        // Another key can clear the checkpoints. A fallback press still
        // needs to belong to the flight observed at its timestamp.
        if(flight?.game!==game||flight.jump!==game.count||time<flight.time)return
      }
      this.at(timestamp,true)
      if(liveGame()===game&&game.canStartTwist)game.press('ArrowUp',amount)
    },
    release(game, key, timestamp) {
      if(replayInput(game,{time:localTime(timestamp),key}))return
      this.at(timestamp,true)
      game.release(key)
    }
  }
}

// Feed the physics engine the whole interval up to an input, even if a
// rendered frame came late. Check for scoring between slices. A machine
// waking from sleep should never simulate minutes of unattended jumps.
export function advanceSession(run, seconds) {
  const {game, board, example} = run
  const dt = Math.min(seconds, board.remaining)
  const slice = .2
  // In slow replay even a late frame must show the 100 ms preparation
  // before a twist. Leave a 20 ms margin for the first and last ticks.
  const demoLimit = game.settings.speed === .5 ? .16 : slice
  const budget = example ? Math.min(demoLimit, dt, (example.seconds - game.total)/game.settings.speed) : Math.min(1, dt)
  for (let elapsed = 0; elapsed < budget && !game.fall?.settled; elapsed += slice) {
    game.advance(Math.min(slice, budget - elapsed), example?.input)
    board.land(game.lastLanding)
  }
  // The session clock counts unpaused wall time, including long stalls.
  if (run.started) {
    board.advance(dt)
    run.elapsed += dt
  }
}

// Input timestamps and animation frames share a clock. Consume time under
// the previous button state, then let the caller apply the input change.
// A frame may have been scheduled before the latest event was dispatched.
const localTime = stamp => stamp > 1e12 ? stamp - performance.timeOrigin : stamp

// Exit keeps its recorded action ID even when bound to A. All four
// postures need both edges of a tap, including one between two draws.
export const postureKey=key=>key==='Shift'||key==='KeyS'||key==='KeyD'||key==='KeyF'

// A tap queued on the bed and one in the following flight belong to
// the same jump. Replay at the original time to keep their distinct starts.
function twistJump(game){
  if(game?.canStartTwist)return game.count
  if(game?.canQueueTwist)return game.count+1
}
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

function applyButton(game,{key,down,allowed}){
  if(!down){game.release(key);return true}
  if(allowed&&!allowed(game,key))return false
  game.press(key)
  return game.keys.has(key)
}

export function inputClock(advance, liveGame = () => null) {
  let previous = null
  let twistWindow = null
  const recent = [],available=[]
  function recycle(frame){if(available.length<32)available.push(frame)}
  function truncate(length){
    while(recent.length>length)recycle(recent.pop())
  }
  const historyMs = 100
  function replayInput(game,event){
    const {time,key}=event
    if(!(time<previous&&previous-time<=historyMs)||liveGame()!==game)return
    // A shape tap can open the body just before contact, long after
    // the flip arrow has been released.
    const index=recent.findLastIndex(frame=>frame.time<=time&&frame.game===game&&
      (game.isDoubleMini||key==='ArrowUp'||postureKey(key)||frame.state.hand))
    if(index<0)return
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
      if(input.jump!==undefined){
        if(twistJump(replay)===input.jump)replay.press(input.key)
      }else if(!applyButton(replay,input)&&input===event)return false
      cursor=input.time
    }
    replay.advance((previous-cursor)/1000)
    // Only a flip-arrow release can cross a scored touchdown, and only
    // when the replay reproduces that landing. The session clock stays live.
    const {lastLanding}=game
    const sameLanding=match.state.phase==='air'&&events.every(e=>e.key==='ArrowLeft'||e.key==='ArrowRight')&&
      lastLanding&&Object.keys(lastLanding).every(k=>lastLanding[k]===replay.lastLanding?.[k])
    if(replay.lastLanding!==lastLanding&&!sameLanding||event.jump!==undefined&&twistJump(replay)!==event.jump)return
    Object.assign(game,replay,{lastLanding})
    truncate(index+1)
    match.events=events
    match.end=previous
    return true
  }
  return {
    reset() { previous = twistWindow = null; recent.length = available.length = 0 },
    at(timestamp, input = false) {
      if (input) truncate(0)
      if (!Number.isFinite(timestamp)) return false
      const now = localTime(timestamp)
      if (previous !== null && now < previous) return false
      const elapsed = previous === null ? 0 : (now - previous) / 1000
      const game = liveGame()
      // Include the initial drop. The first frame on the bed can
      // already be ahead of an Up tap queued just after touchdown.
      while (recent.length && recent[0].end < now-historyMs) recycle(recent.shift())
      const twistFlight=twistJump(game)!==undefined||(game?.phase==='air'&&!game.count)
      const miniPass=game?.isDoubleMini&&game.phase!=='ready'&&!game.ended
      if (!input && (game?.hand||twistFlight||miniPass) && !game.fall && elapsed > 0 && elapsed <= 1) {
        recent.push(remember(available.pop(),game,previous,now))
      }
      previous = now
      const result=advance(elapsed)
      const current=liveGame()
      if(twistJump(current)===undefined)twistWindow=null
      else if(twistWindow?.game!==current||twistWindow.jump!==current.count||twistWindow.phase!==current.phase)
        twistWindow={game:current,jump:current.count,phase:current.phase,time:now}
      return result
    },
    twist(game,timestamp){
      const time=localTime(timestamp)
      if(time<previous){
        const jump=twistJump(game)
        if(jump===undefined||liveGame()!==game)return
        if(replayInput(game,{time,key:'ArrowUp',down:true,jump}))return
        // Another key can clear the checkpoints. A fallback press still
        // needs to belong to the same flight or bed contact.
        if(twistWindow?.game!==game||twistWindow.jump!==game.count||
           twistWindow.phase!==game.phase||time<twistWindow.time)return
      }
      this.at(timestamp,true)
      if(liveGame()===game&&twistJump(game)!==undefined)game.press('ArrowUp')
    },
    release(game,key,timestamp){this.button(game,key,timestamp,false)},
    press(game,key,timestamp,allowed){
      if(key==='ArrowUp'&&!game.isDoubleMini){
        if(allowed&&!allowed(game,key))return false
        this.twist(game,timestamp)
        return game.keys.has(key)
      }
      return this.button(game,key,timestamp,true,allowed)
    },
    button(game,key,timestamp,down,allowed){
      const event={time:localTime(timestamp),key,down,allowed}
      if(!down||postureKey(key)||game.isDoubleMini){
        const replayed=replayInput(game,event)
        if(replayed!==undefined)return replayed
      }
      if(allowed){
        this.at(timestamp)
        if(!allowed(game,key))return false
      }
      this.at(timestamp,true)
      return applyButton(game,{key,down})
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

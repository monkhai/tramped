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

function applyButton(game,{key,down,allowed}){
  if(!down){game.release(key);return true}
  if(allowed&&!allowed(game,key))return false
  game.press(key)
  return game.keys.has(key)
}

export function inputClock(advance, liveGame = () => null) {
  let previous = null
  const recent = [],available=[]
  function recycle(frame){if(available.length<32)available.push(frame)}
  function truncate(length){
    while(recent.length>length)recycle(recent.pop())
  }
  const historyMs = 100
  return {
    reset() { previous = null; recent.length = available.length = 0 },
    at(timestamp, input = false) {
      if (input) truncate(0)
      if (!Number.isFinite(timestamp)) return false
      const now = localTime(timestamp)
      if (previous !== null && now < previous) return false
      const elapsed = previous === null ? 0 : (now - previous) / 1000
      // Worlds also needs the timestamp of Jump, twist and fold presses
      // between holds. Pauses and resets remain hard replay boundaries.
      const game = liveGame()
      // A release can be inside the replay window even when the last
      // frame *before* that release started outside it.
      while (recent.length && recent[0].end < now-historyMs) recycle(recent.shift())
      if (!input && elapsed > 0 && elapsed <= 1 && game && !game.fall &&
          (game.hand || (game.worlds && game.phase!=='ready' && !game.ended))) {
        recent.push(remember(available.pop(),game,previous,now))
      }
      previous = now
      return advance(elapsed)
    },
    release(game,key,timestamp){this.button(game,key,timestamp,false)},
    press(game,key,timestamp,allowed){return this.button(game,key,timestamp,true,allowed)},
    button(game,key,timestamp,down,allowed) {
      const time = localTime(timestamp)
      const input={time,key,down,allowed}
      if ((!down||game.worlds) && time < previous && previous-time <= historyMs && liveGame() === game) {
        const index = recent.findLastIndex(frame => frame.time <= time && frame.game === game)
        if (index >= 0) {
          // A batch can contain both the end of a charge and the start of
          // the fold. Resolve each button at its own timestamp, in order.
          const match = recent[index]
          const events = recent.slice(index).flatMap(frame=>frame.events)
          events.push(input)
          events.sort((a,b)=>a.time-b.time)
          const replay = Object.assign(Object.create(Object.getPrototypeOf(game)),snapshot(match.state))
          if(match.restore)replay.dynamics=match.restore()
          let cursor = match.time
          for (const event of events) {
            replay.advance((event.time-cursor)/1000)
            if(!applyButton(replay,event)&&event===input)return false
            cursor = event.time
          }
          replay.advance((previous-cursor)/1000)
          // Only an arrow may cross an already scored touchdown, and only
          // when it reproduces that landing. Never replay the session clock.
          const {lastLanding} = game
          if (replay.lastLanding === lastLanding || (match.state.phase === 'air' &&
              events.every(e=>!e.down&&(e.key==='ArrowLeft'||e.key==='ArrowRight')) &&
              lastLanding && Object.keys(lastLanding).every(k=>lastLanding[k]===replay.lastLanding?.[k]))) {
            Object.assign(game,replay,{lastLanding})
            truncate(index+1)
            match.events = events
            match.end = previous
            return true
          }
        }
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
    const award = board.land(game.lastLanding)
    if (award?.points) run.awardUntil = game.total + 1.06
  }
  // The session clock counts unpaused wall time, including long stalls.
  if (run.started) {
    board.advance(dt)
    run.elapsed += dt
  }
}

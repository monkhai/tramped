// Input timestamps and animation frames share a clock. Consume time under
// the previous button state, then let the caller apply the input change.
// A frame may have been scheduled before the latest event was dispatched.
const localTime = stamp => stamp > 1e12 ? stamp - performance.timeOrigin : stamp
const snapshot = game => ({
  ...game,keys:new Set(game.keys),turns:game.turns.map(turn=>({...turn})),
  curve:game.curve && {...game.curve}
})

export function inputClock(advance, liveGame = () => null) {
  let previous = null
  const recent = []
  const historyMs = 100
  return {
    reset() { previous = null; recent.length = 0 },
    at(timestamp, input = false) {
      if (input) recent.length = 0
      if (!Number.isFinite(timestamp)) return false
      const now = localTime(timestamp)
      if (previous !== null && now < previous) return false
      const elapsed = previous === null ? 0 : (now - previous) / 1000
      // A keyup may arrive after a frame whose timestamp is already past
      // liftoff. Keep a short history only while an arrow is held. New
      // presses, pauses and resets are hard boundaries for replay.
      const game = liveGame()
      // A release can be inside the replay window even when the last
      // frame *before* that release started outside it.
      while (recent.length && recent[0].end < now-historyMs) recent.shift()
      if (!input && game?.hand && !game.fall && elapsed > 0 && elapsed <= 1) {
        recent.push({time:previous,end:now,game,state:snapshot(game),releases:[],
          restore:game.dynamics?.checkpoint()})
      }
      previous = now
      return advance(elapsed)
    },
    release(game, key, timestamp) {
      const time = localTime(timestamp)
      if (time < previous && previous-time <= historyMs && liveGame() === game) {
        const index = recent.findLastIndex(frame => frame.time <= time && frame.game === game)
        if (index >= 0) {
          // A delayed Space or shape keyup can precede the arrow in the
          // same batch. Replay every release from an immutable checkpoint.
          const match = recent[index]
          const releases = recent.slice(index).flatMap(frame=>frame.releases)
          releases.push({time,key})
          releases.sort((a,b)=>a.time-b.time)
          const replay = Object.assign(Object.create(Object.getPrototypeOf(game)),snapshot(match.state))
          if(match.restore)replay.dynamics=match.restore()
          let cursor = match.time
          for (const event of releases) {
            replay.advance((event.time-cursor)/1000)
            replay.release(event.key)
            cursor = event.time
          }
          replay.advance((previous-cursor)/1000)
          // Only an arrow may cross an already scored touchdown, and only
          // when it reproduces that landing. Never replay the session clock.
          const {lastLanding} = game
          if (replay.lastLanding === lastLanding || (match.state.phase === 'air' &&
              releases.every(e=>e.key==='ArrowLeft'||e.key==='ArrowRight') &&
              lastLanding && Object.keys(lastLanding).every(k=>lastLanding[k]===replay.lastLanding?.[k]))) {
            Object.assign(game,replay,{lastLanding})
            recent.length = index+1
            match.releases = releases
            match.end = previous
            return
          }
        }
      }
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
    const award = board.land(game.lastLanding)
    if (award?.points) run.awardUntil = game.total + 1.06
  }
  // The session clock counts unpaused wall time, including long stalls.
  if (run.started) {
    board.advance(dt)
    run.elapsed += dt
  }
}

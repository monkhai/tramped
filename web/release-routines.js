// Times are simulated seconds from liftoff. Space stays down until the
// last takeoff. The demos play through the same inputs as a live session.
const shapes = [
  {},
  {},
  {shape:'KeyD', open:.61},
  {shape:'KeyS', open:.65},
  {up:[.16]},
  {arrow:'ArrowLeft', shape:'KeyS', open:.660},
  {arrow:'ArrowRight', shape:'KeyD', open:.775},
  {}
]
const twists = [
  {},
  {up:[.25]},
  {shape:'KeyD', open:.61},
  {up:[.10,.29]},
  {shape:'KeyS', open:.75, up:[.29]},
  {shape:'KeyD', open:.80, up:[.44]},
  {arrow:'ArrowLeft', shape:'KeyS', open:.655},
  // The first half twist changes facing. Switch arrows to flip backward again.
  {arrow:'ArrowRight', shape:'KeyS', open:.900, up:[.025]},
  {arrow:'ArrowLeft', shape:'KeyS', open:.805, up:[.050]},
  {shape:'KeyS', open:.76, up:[.50]},
  {shape:'KeyD', open:.90, up:[.64]}
]

function play(game, jumps){
  if(game.phase==='ready'&&!game.count)game.press('Space')
  const next=jumps[game.count]
  // The last quarter-second of descent plus 300 ms on the bed fills
  // the meter. Release during rebound to queue a full-power flip.
  if(game.phase==='bed'){
    if(next?.arrow&&game.t>=.30-1e-9)game.release(next.arrow)
    return
  }
  if(game.phase!=='air')return
  const current=jumps[game.count-1]
  if(!current)return
  if(!next)game.release('Space')
  if(next?.arrow&&game.duration-game.t<.25)game.press(next.arrow)
  const t=game.t+1e-9
  if(current.shape){
    if(t<current.open)game.press(current.shape)
    else game.release(current.shape)
  }
  if(current.up?.some(start=>t>=start&&t<start+.08))game.press('ArrowUp')
  else game.release('ArrowUp')
}

export const releaseShapes=game=>play(game,shapes)
export const releaseTwists=game=>play(game,twists)
// Pause briefly on the final contact before returning to live play.
export const releaseShapeSeconds=12.75
export const releaseTwistSeconds=17.90

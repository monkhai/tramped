// An input recording for jump six. Both examples charge on descent and
// release 50 simulated milliseconds into the rise. No pose or spin edits.
export const releaseTrials=[
  {title:'Straight back',detail:'Release ← and press F on the rise',jump:6,flip:true,
    settings:{},open:1.025,legend:'DEFAULT STATS'},
  {title:'Double straight back',detail:'Same takeoff, later opening',jump:6,flip:true,
    settings:{jump:1,flip:1,twist:1},open:1.265,legend:'MAX STATS'}
]
export function releaseInput(game,trial=releaseTrials[0]){
  if(game.phase==='ready'&&!game.count)game.press('Space')
  if(game.count===trial.jump-1&&game.stage==='fall')game.press('ArrowLeft')
  if(game.count!==trial.jump)return
  if(game.phase==='bed'){game.release('Space');return}
  if(game.t+.000001<.05)return
  game.release('ArrowLeft')
  if(game.t+.000001<trial.open)game.press('KeyF')
  else game.release('KeyF')
}

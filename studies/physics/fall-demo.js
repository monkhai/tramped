// Replay before each ReleaseFlight step. Times are seconds after takeoff.
export const fallTrials=[
  {title:'Straight back',detail:'37° short',jump:6,flip:true,settings:{},
    arrow:'ArrowLeft',shape:'KeyF',open:.890,legend:'DEFAULT STATS'},
  {title:'Back tuck',detail:'45° over',jump:6,flip:true,settings:{},
    arrow:'ArrowLeft',shape:'KeyS',open:.850,legend:'DEFAULT STATS'}
]

export function fallInput(game,trial=fallTrials[0]){
  if(game.phase==='ready'&&!game.count)game.press('Space')
  if(game.count===trial.jump-1&&game.stage==='fall')game.press(trial.arrow)
  if(game.count!==trial.jump||game.phase!=='air')return
  game.release('Space')
  if(game.t+.000001<.05)return
  game.release(trial.arrow)
  if(game.t+.000001<trial.open)game.press(trial.shape)
  else game.release(trial.shape)
}

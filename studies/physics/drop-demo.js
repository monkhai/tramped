// All links use the regular controller. The simple entries use a partial
// charge. The ¾ back uses a full charge and opens out of layout early.
// Times are simulated seconds measured from launch or contact.
export const dropTrials=[
  {title:'Cody',detail:'Front drop · 1¼ back',jump:6,arrow:'ArrowRight',charge:.180,exitCharge:.50,open:.965},
  {title:'Back pullover',detail:'Back drop · ¾ back',jump:6,arrow:'ArrowLeft',charge:.180,exitCharge:.25,open:.670},
  {title:'¾ back to Cody',detail:'¾ back · front drop · 1¼ back',jump:6,arrow:'ArrowLeft',layout:.660,exitCharge:.50,open:.965}
]
export function dropInput(game,trial=dropTrials[0]){
  if(game.phase==='ready'&&!game.count)game.press('Space')
  const {count,phase,t}=game
  if(trial.layout){
    if(count===trial.jump-1&&game.stage==='fall')game.press(trial.arrow)
    if(count===trial.jump&&phase==='air'&&t>=.05-1e-8){
      if(t<trial.layout-1e-8){
        game.release(trial.arrow)
        game.press('KeyF')
      }else game.release('KeyF')
    }
  }else if(count===trial.jump-1&&phase==='bed'){
    if(t<.065-1e-8)return
    if(t<.065+trial.charge-1e-8)game.press(trial.arrow)
    else game.release(trial.arrow)
  }
  if(count===trial.jump){
    if(phase==='air'&&trial.exitCharge>=.5&&game.duration-t<.32)game.press('ArrowLeft')
    if(phase==='bed'&&game.duration-t<trial.exitCharge-.045)game.press('ArrowLeft')
  }
  if(count===trial.jump+1&&phase==='air'){
    game.release('Space')
    if(t<.05-1e-8)return
    game.release('ArrowLeft')
    if(t<trial.open-1e-8)game.press('KeyS')
    else game.release('KeyS')
  }
}

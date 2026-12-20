// Frame source for the two pike cameras and the playback regression.
// All times below are measured on the 200 Hz simulation clock.
export const pikeReview={
  label:'Triple pike',seconds:6.8,
  input(game){
    const {phase,count,keys,t}=game
    if(phase==='ready')game.press('Space')
    if(count===2&&game.stage==='fall'&&!keys.has('ArrowLeft'))game.press('ArrowLeft')
    if(count===2&&phase==='bed'&&game.hand&&t>=.12&&keys.has('ArrowLeft')){
      game.release('ArrowLeft')
      game.press('KeyD')
    }
    if(count===3&&phase==='air'&&t>=1.59-1e-9&&keys.has('KeyD'))game.release('KeyD')
    if(count===3&&phase==='bed'&&keys.has('Space'))game.release('Space')
  }
}

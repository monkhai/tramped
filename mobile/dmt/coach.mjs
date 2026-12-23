import {Pass} from '../../web/dmt/pass.js'
import {activate} from '../../web/dmt/action.js'
import {inputClock} from '../../web/input-clock.js'
import {pads} from './pads.mjs'

// One thumb taps Run, Jump and Lift and holds a pike. The other charges a
// flip and taps a half twist. All events use the same pad and primary action
// as live play. The lesson is already on the target physics tick.
export function lesson(meter,clips,options){
  const game=new Pass(options,meter,clips)
  const chargeAt=game.worlds?285:50,half=game.worlds?1060:600
  const pad=pads((key,down)=>down?game.press(key):game.release(key))
  const currentTick=inputClock(()=>{})
  const tap=()=>activate(game,currentTick,game.total*1000/game.timeScale)
  tap()
  for(let i=0;i<3300&&!game.ended;i++){
    const t=Math.round(game.t*1000)
    if(game.phase==='run'&&game.x>=-3.85)tap()
    if(game.phase==='hurdle'&&t===chargeAt)pad.down(1,'ArrowRight')
    if(game.phase==='bed'&&game.hand&&t===60){
      pad.up(1)
      pad.down(0,'KeyD')
    }
    if(game.phase==='air'&&game.leg==='Mount'){
      if(t===half)pad.down(1,'ArrowUp')
      if(t===half+45)pad.up(0)
      if(t===half+65)pad.up(1)
      if(game.v<0&&!game.keys.has('Space'))tap()
    }
    game.step()
  }
  return game.inputs
}

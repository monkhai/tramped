import {releaseDefaults} from './release-flight.js'
import {label} from './keys.js'

// One input recording for the side-by-side video and the in-game replay.
// All times are simulated milliseconds after the sixth liftoff.
export const layoutTiming={start:50,taps:[175,295],open:650}
export function fullTwistInput(g,twisting=true){
  if(g.phase==='ready'&&!g.count)g.press('Space')
  if(g.count===5&&g.stage==='fall')g.press('ArrowLeft')
  if(g.count!==6||g.phase!=='air')return
  const ms=Math.round(g.t*1000)
  const {start,taps,open}=layoutTiming
  if(ms===start){g.release('ArrowLeft');g.press('KeyF')}
  if(twisting&&taps.includes(ms))g.press('ArrowUp')
  if(twisting&&taps.includes(ms-50))g.release('ArrowUp')
  if(ms===open)g.release('KeyF')
}

export const fastDemo={
  label:'Full twist',fast:true,speed:releaseDefaults.speed,seconds:9.30,input:fullTwistInput,
  // Simulate the first four jumps with normal inputs, then show the
  // approach at the same clock speed as the default Fast trial player.
  warmUp(game){
    while(game.count<5&&game.total<8){
      fullTwistInput(game)
      game.step()
    }
  },
  hint(game,map){
    const left=label(map.ArrowLeft),layout=label(map.KeyF),up=label(map.ArrowUp)
    if(game.count===5){
      if(game.charge===1)return 'At takeoff, release '+left+' and hold '+layout
      return 'Hold '+label(map.Space)+' · charge '+left+' on the way down'
    }
    if(game.phase!=='air')return ''
    if(game.t<layoutTiming.open/1000&&!game.openNow)return 'Hold '+layout+' · tap '+up+' twice'
    return 'Release '+layout+' to open'
  }
}

// Both pikes use the same input pattern and clock. The longer flight and
// stronger push in the triple come from the visible athlete settings.
export const tripleSettings=Object.freeze({jump:1,flip:.55})
function pikeInput(g,open){
  if(g.phase==='ready'&&!g.count)g.press('Space')
  if(g.count===3&&g.stage==='fall')g.press('ArrowLeft')
  if(g.count===3&&g.phase==='bed'&&g.t>=.130-1e-9){
    g.release('ArrowLeft')
    g.press('KeyD')
  }
  if(g.count===4&&g.phase==='air'&&g.t>=open-1e-9)g.release('KeyD')
}
export const triplePikeInput=g=>pikeInput(g,1.120)
export const doublePikeInput=g=>pikeInput(g,.925)

export const doublePikeDemo={
  label:'Double pike',fast:true,speed:releaseDefaults.speed,seconds:6.09,input:doublePikeInput,
  warmUp(game){
    while(game.count<3&&game.total<5){
      this.input(game)
      game.step()
    }
  },
  hint(game,map){
    const jump=label(map.Space),left=label(map.ArrowLeft),pike=label(map.KeyD)
    if(game.count===3){
      if(game.phase==='bed')return 'Hold '+pike+' · release '+left
      return game.stage==='fall'?'Hold '+left+' to charge':'Hold '+jump+' · charge '+left+' on descent'
    }
    if(game.phase!=='air'||!game.heldShape)return ''
    return game.openNow?'Release '+pike+' to open':'Hold '+pike+' for the pike'
  }
}

export const triplePikeDemo={
  ...doublePikeDemo,label:'Triple pike',settings:tripleSettings,seconds:7.04,input:triplePikeInput
}

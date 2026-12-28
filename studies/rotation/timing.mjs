// Build-time comparison only. Replay the same charge and full twist in the
// regular Trampoline game. Never install the study integrator in a playable game.
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter,poses} from '../../web/flight.js'
import {createPracticeFlight} from '../../web/practice-mode.js'

export async function gameRates() {
  const meter=bodyMeter(), clips=session(poses,await savedClips()).clips
  const rates={}
  for(const [name,key] of Object.entries({straight:'KeyF',pike:'KeyD',tuck:'KeyS'})){
    const g=createPracticeFlight(meter,clips)
    rates[name]=[]
    g.press('Space')
    for(let i=0;i<2300&&rates[name].length<3;i++,g.step()){
      if(g.count===4){
        if(g.phase==='air'&&g.v<0&&!g.hand)g.press('ArrowRight')
        if(g.stage==='rebound'&&g.hand){g.release('ArrowRight');g.press(key)}
      }
      if(g.count!==5||g.phase!=='air')continue
      const ms=Math.round(g.t*1000)
      if(ms===600||ms===700)g.press('ArrowUp')
      if(ms===630||ms===730)g.release('ArrowUp')
      if([450,800,1400].includes(ms)){
        if(g.activeShape!==(ms===800?'twist':name))
          throw Error('Trampoline comparison no longer samples the expected pose')
        rates[name].push(Math.abs(g.spin)*180/Math.PI)
      }
    }
    if(rates[name].length!==3)throw Error('Incomplete Trampoline comparison')
  }
  return rates
}

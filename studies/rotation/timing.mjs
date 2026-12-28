// Build-time comparison only. Replay the same charge and full twist in the
// regular Timing lab. Never install the study integrator in a playable game.
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter,poses} from '../../web/flight.js'
import {strongHeightRun} from '../../web/spring-demo.js'
import {LabFlight} from '../../web/bounce-lab.js'

export async function gameRates() {
  const meter=bodyMeter(), clips=session(poses,await savedClips()).clips
  const settings={...strongHeightRun.settings,auto:true}
  const tune={model:'timing',build:75,window:160,carry:4,twist:4}
  const rates={}
  for(const [name,key] of Object.entries({straight:'KeyF',pike:'KeyD',tuck:'KeyS'})){
    const g=new LabFlight(settings,meter,clips,tune)
    rates[name]=[]
    for(let i=0;i<=2028;i++,g.step()){
      if(!i)g.press('Space')
      if(i===1501)g.press('ArrowRight')
      if(i===1721){g.release('ArrowRight');g.press(key)}
      if(i===1870||i===1890)g.press('ArrowUp')
      if(i===1876||i===1896)g.release('ArrowUp')
      if([1838,1908,2028].includes(i)){
        if(g.count!==5 || g.phase!=='air' || g.activeShape!==(i===1908?'twist':name))
          throw Error('Timing comparison no longer samples the expected pose')
        rates[name].push(Math.abs(g.spin)*180/Math.PI)
      }
    }
  }
  return rates
}

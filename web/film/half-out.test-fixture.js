import {Pass} from '../dmt/pass.js'
import {example,replay} from '../dmt/replay.js'

// Run the standard mount, then add a late half-out to the quad tuck.
// 1355 ms and 1400 ms produce two recovery steps in opposite directions.
export function halfOut(ms,meter,clips){
  const g=new Pass({routine:'quad'},meter,clips)
  for(let i=0;i<2400&&!g.ended;i++){
    if(g.phase==='air'&&g.leg==='Dismount'){
      const t=Math.round(g.t*1000)
      if(t===ms)g.press('ArrowUp')
      if(t===ms+45)g.release('KeyS')
      if(t===ms+55)g.release('ArrowUp')
    }else example(g)
    g.step()
  }
  return replay(g.settings,meter,g.inputs,clips)
}

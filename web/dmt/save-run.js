import {saveJSONL} from '../save-jsonl.js'
import {runLog} from './run-log.js'
import {stepFrame} from './replay.js'

export function runSaver(layout,player,venue,details=()=>({})){
  let arena,ignored=[]
  const button=document.getElementById('saveRun')
  const replay=document.getElementById('saveReplay')
  async function download(){
    this.blur()
    const game=player()
    if(!game?.inputs.length)return
    try{
      const text=runLog(game,{layout,arena,ignored,...details()})
      await saveJSONL(text,'double-mini',layout==='touch')
    }catch{
      alert('Could not save the run. Keep this attempt open and try again.')
    }
  }
  button.addEventListener('click',download)
  replay.addEventListener('click',download)
  document.getElementById('savePaused')?.addEventListener('click',download)
  // Keep rejected presses separate from replay inputs. They are observations
  // at the UI tick, and must never turn into commands during reconstruction.
  return function pressed(key,accepted){
    const game=player()
    if(accepted&&key==='Space'&&game.phase==='run'){
      arena=venue()
      ignored=[]
    }else if(!accepted&&!game.ended&&game.phase!=='ready'){
      ignored.push({at:Math.round(game.total/stepFrame),phase:game.phase,key})
    }
    return accepted
  }
}

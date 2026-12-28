import {runLog} from './run-log.js'
import {stepFrame} from './replay.js'

async function save(file,touch){
  // A phone can offer Save to Files directly. Browsers differ on whether
  // .jsonl is shareable, so keep the normal download path available.
  const data={files:[file]}
  if(touch&&navigator.share&&navigator.canShare?.(data)){
    try{
      await navigator.share(data)
      return
    }catch(error){
      if(error.name==='AbortError')return
    }
  }
  const link=document.createElement('a')
  link.href=URL.createObjectURL(file)
  link.download=file.name
  document.body.append(link)
  link.click()
  link.remove()
  // WebKit can start reading the file after the click handler returns.
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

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
      const date=new Date().toISOString().slice(0,19).replaceAll(':','-')
      const file=new File([text],'double-mini-'+date+'.jsonl',{type:'application/x-ndjson'})
      await save(file,layout==='touch')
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

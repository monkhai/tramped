import {ids,makeClip,fps,isTakeoff} from './motion.js'
import {validClip} from './clips.js'
import {initial,valid} from '../pose/poses.js'

const storageKey=id=>'tramped.transition.v1.'+id
const json=JSON.stringify
export const matches=(a,b)=>a===b||json(a)===json(b)
export function session(poses=initial,saved={}){
  const clips={},defaults={},undo={},redo={},times={}
  for(const id of ids){
    defaults[id]=makeClip(id,poses)
    clips[id]=validClip(saved[id],id)?saved[id]:defaults[id]
    times[id]=isTakeoff(id)?0:Math.round(clips[id].frames/2)
    undo[id]=[]
    redo[id]=[]
  }
  const baseline={...clips}
  let current=ids[0],pending=null
  const snapshot=()=>({clip:clips[current],frame:times[current]})
  function begin(){pending??=snapshot()}
  function finish(){
    if(!pending)return false
    const edited=!matches(clips[current],pending.clip)
    if(edited){
      undo[current].push(pending)
      if(undo[current].length>100)undo[current].shift()
      redo[current].length=0
    }else clips[current]=pending.clip
    pending=null
    return edited
  }
  function change(clip,frame=times[current]){
    begin()
    clips[current]=clip
    times[current]=Math.max(0,Math.min(clip.frames,Math.round(frame)))
  }
  function history(from,to){
    finish()
    if(!from[current].length)return
    to[current].push(snapshot())
    const state=from[current].pop()
    clips[current]=state.clip;times[current]=state.frame
  }
  function choose(id){finish();current=id}
  const dirty=id=>!matches(clips[id],baseline[id])
  return {clips,defaults,saved,undo,redo,times,finish,change,choose,dirty,
    get current(){return current},get editing(){return !!pending},
    undoEdit:()=>history(undo,redo),redoEdit:()=>history(redo,undo),
    importClips(data){
      const start=current
      for(const [id,clip] of Object.entries(data)){
        choose(id);change(clip,0);finish()
      }
      choose(Object.hasOwn(data,start)?start:Object.keys(data)[0])
    },
    exportAll:()=>({version:1,fps,clips}),
    markSaved(clip){saved[clip.id]=baseline[clip.id]=clip}
  }
}

export async function loadSession(){
  const poses={...initial},saved={}
  if(location.protocol==='http:'&&location.hostname==='127.0.0.1'){
    try{
      const result=await fetch('/api/transitions',{signal:AbortSignal.timeout(4500)})
      if(!result.ok)throw new Error()
      const data=await result.json()
      for(const k in poses)if(valid(data.poses[k]))poses[k]=data.poses[k]
      for(const id of ids)if(validClip(data.clips[id],id))saved[id]=data.clips[id]
      return {state:session(poses,saved),project:true}
    }catch{/* Standalone fallback. */}
  }
  for(const id of ids){
    try{
      const clip=JSON.parse(localStorage.getItem(storageKey(id)))
      if(validClip(clip,id))saved[id]=clip
    }catch{}
  }
  return {state:session(poses,saved),project:false}
}

export async function writeClip(clip,project){
  if(!validClip(clip,clip.id))throw new Error('Invalid transition')
  if(project){
    const result=await fetch('/api/transitions/'+clip.id,{
      method:'PUT',headers:{'Content-Type':'application/json'},body:json(clip)
    })
    if(!result.ok)throw new Error('Project save failed')
  }else localStorage.setItem(storageKey(clip.id),json(clip))
}

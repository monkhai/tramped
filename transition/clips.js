import {valid} from '../pose/poses.js'
import {ids,sample} from './motion.js'

export const maxFrames=180
export const keyFrames=clip=>Object.keys(clip.keys).map(Number)
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
export function validClip(clip,id){
  if(!plain(clip)||!ids.includes(id)||clip.id!==id||Object.keys(clip).length!==3)return false
  const {frames,keys}=clip
  return Number.isInteger(frames)&&frames>=2&&frames<=maxFrames&&plain(keys)&&
    Object.hasOwn(keys,0)&&Object.hasOwn(keys,frames)&&
    Object.entries(keys).every(([k,p])=>/^(0|[1-9]\d*)$/.test(k)&&Number(k)<=frames&&valid(p))
}
export function place(clip,frame,pose){
  if(!Number.isInteger(frame)||frame<0||frame>clip.frames||!valid(pose))return clip
  return {...clip,keys:{...clip.keys,[frame]:{...pose}}}
}
export function remove(clip,frame){
  if(frame<=0||frame>=clip.frames||!Object.hasOwn(clip.keys,frame))return clip
  const keys={...clip.keys}
  delete keys[frame]
  return {...clip,keys}
}
export function move(clip,from,to){
  if(!Number.isInteger(to)||!Object.hasOwn(clip.keys,from)||to===from)return clip
  const keys=keyFrames(clip)
  const i=keys.indexOf(from)
  if(i<=0||i===keys.length-1||to<=keys[i-1]||to>=keys[i+1])return clip
  return place(remove(clip,from),to,clip.keys[from])
}
export function bake(clip){
  const keys={}
  for(let f=0;f<=clip.frames;f++) keys[f]=sample(clip,f)
  return {...clip,keys}
}
export const minLength=clip=>Math.max(2,keyFrames(clip).length-1)
export function retime(clip,frames){
  if(!Number.isInteger(frames)||frames<minLength(clip)||frames>maxFrames||frames===clip.frames)return clip
  const keys={}
  const times=keyFrames(clip)
  let previous=-1
  // Leave at least one slot for every remaining key, even after shortening.
  times.forEach((f,i)=>{
    const target=Math.round(f*frames/clip.frames)
    previous=Math.min(frames-(times.length-i-1),Math.max(previous+1,target))
    keys[previous]=clip.keys[f]
  })
  return {...clip,frames,keys}
}

// Keep the playhead on the same key when the clip duration changes.
export function retimeFrame(before,after,f){
  const a=keyFrames(before), b=keyFrames(after)
  const i=a.findIndex(x=>x>=f)
  if(i<0)return after.frames
  return a[i]===f?b[i]:Math.round(b[i-1]+(b[i]-b[i-1])*(f-a[i-1])/(a[i]-a[i-1]))
}

export function unpack(data){
  if(validClip(data,data?.id))return {[data.id]:data}
  if(!plain(data)||data.version!==1||data.fps!==60||!plain(data.clips)||
     !Object.keys(data.clips).length||!Object.entries(data.clips).every(([id,c])=>validClip(c,id)))return null
  return data.clips
}

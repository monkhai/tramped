import {limits} from '../pose/poses.js'
import {keyFrames,maxFrames} from './clips.js'
import {isTakeoff} from './motion.js'

// Infer the hold from actual keys so dragging, adding, baking and importing
// work without hidden timing data. Always leave the destination key alone.
export function holdFrames(clip){
  if(!isTakeoff(clip.id))return 0
  const start=clip.keys[0]
  let last=0
  for(const t of keyFrames(clip)){
    if(t===clip.frames||Object.keys(start).some(k=>clip.keys[t][k]!==start[k]))break
    last=t
  }
  return last
}

export function holdRange(clip){
  const moving=clip.frames-holdFrames(clip)
  return [Math.max(0,2-moving),maxFrames-moving]
}

// Adding time overhead moves the sweep intact. A fully keyed clip stays
// fully keyed, so one-frame edits remain isolated after changing the hold.
export function setHold(clip,frames){
  const [min,max]=holdRange(clip)
  const old=holdFrames(clip)
  if(!isTakeoff(clip.id)||!Number.isInteger(frames)||frames<min||frames>max||frames===old)return clip
  const times=keyFrames(clip)
  const keys={0:clip.keys[0]}
  if(frames)keys[frames]={...keys[0]}
  if(times.length===clip.frames+1){
    for(let t=1;t<frames;t++)keys[t]={...keys[0]}
  }
  for(const t of times){
    if(t>old)keys[t+frames-old]=clip.keys[t]
    else if(t<old&&t<frames)keys[t]=clip.keys[t]
  }
  return {...clip,frames:clip.frames+frames-old,keys}
}

// Fade the selected shoulder adjustment out with the existing sweep.
// Sideways and twist have their own arcs to clear the knees, so retain
// those offsets rather than interpolating them directly to the target.
export function setTakeoffAngle(clip,joint,degrees){
  if(!['shoulder','spread','shoulderTwist'].includes(joint))return clip
  const [min,max]=limits[joint]
  const start=clip.keys[0].shoulder,end=clip.keys[clip.frames].shoulder
  const delta=degrees-clip.keys[0][joint]
  if(!isTakeoff(clip.id)||!Number.isFinite(degrees)||degrees<min||degrees>max||delta===0)return clip
  const hold=holdFrames(clip)
  const keys={...clip.keys}
  for(const t of keyFrames(clip)){
    if(t===clip.frames)break
    const remaining=start!==end?(keys[t].shoulder-end)/(start-end):(clip.frames-t)/(clip.frames-hold)
    const angle=t<=hold?degrees:keys[t][joint]+delta*Math.max(0,Math.min(1,remaining))
    keys[t]={...keys[t],[joint]:Math.max(min,Math.min(max,angle))}
  }
  return {...clip,keys}
}

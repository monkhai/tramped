// Includes the runway, a planted recovery, the full range of airborne
// shapes and the contact pose. Used by the geometry checks and benchmarks.
import {stillPose,names} from '../web/visuals/stills.js'
import {stride} from '../web/dmt/stride.js'
import {blend} from '../web/dmt/approach.js'
import {ids,makeClip,sample} from '../transition/motion.js'

export function poseSequence(){
  const result=Object.keys(names).map(name=>({name,pose:stillPose(name),wrap:name==='puck'?1:0}))
  const straight=stillPose('straight'),overhead=stillPose('takeoff')
  for(let i=1;i<=8;i++){
    const t=i/9,legs=stride({phase:'run',t:.3+t,x:-18+14*t})
    result.push({name:'approach '+i,pose:straight,legs})
    if(i===6)result.push({name:'planted',pose:straight,legs:{...legs,hipY:.89}})
    const other=stillPose(i%2?'tuck':'pike')
    result.push({name:'fold '+i,pose:blend(overhead,other,t)})
    result.push({name:'twist '+i,pose:blend(straight,stillPose('puck'),t),wrap:t})
  }
  return result
}

export function* transitions(){
  for(const name of ids){
    const clip=makeClip(name)
    for(let i=0;i<=clip.frames;i++)yield {name:name+' '+i,pose:sample(clip,i)}
  }
}

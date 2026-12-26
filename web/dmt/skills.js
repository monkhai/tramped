import {skillLabel} from '../skills.js'

export function stepLabel(step){
  const named=skillLabel(step)
  if(named)return named
  const flips=Math.round(step.flip),quarters=Math.round(step.twist*4)
  const twist=['','¼ twist','½ twist','¾ twist','full twist'][quarters]??quarters/4+' twists'
  if(!flips)return quarters===4?'Full twist':twist||'Straight jump'
  const direction=step.direction==='back'?'Back':'Front'
  const shape=step.shape==='straight'?'layout':step.shape
  return [flips>1?flips+'×':'',direction,shape,twist].filter(Boolean).join(' ')
}

export function completedSkills(steps){
  return steps.filter(step=>step.leg!=='Entry').map(stepLabel)
}

export function passSkills(steps){
  return completedSkills(steps).join('  /  ')
}

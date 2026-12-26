import {stepLabel} from './skills.js'

// Times in ms from the start of each contact or flight. Like the player,
// these examples only have access to the buttons and the pass clock.
export const routines={
  quad:{title:'Quad tuck',shape:'KeyS',open:1230},
  split:{title:'3× pike · ½ in ½ out',shape:'KeyD',entry:1,out:1175,open:1220},
  full:{title:'3× pike · full in',shape:'KeyD',entry:2,open:1470},
  puck:{title:'3× puck · full in',shape:'KeyS',entry:2,open:1165},
  single:{title:'Full puck · 1×',shape:'KeyS',entry:2,open:1165,chargeAt:1585}
}
const mount={shape:'KeyD',out:1115,open:1160}

export function worldsExample(g){
  const dismount=g.nextLeg==='Dismount'
  const exit=routines[g.settings.routine]??routines.quad
  const skill=dismount?exit:mount
  const t=Math.round(g.t*1000)
  if(g.phase==='ready')g.press('Space')
  else if(g.phase==='run'&&g.x>=-3.85)g.release('Space')
  else if(g.phase==='hurdle'&&t===40)g.press('ArrowRight')
  else if(g.phase==='bed'){
    if(t===60){
      g.release('ArrowRight')
      g.press(skill.shape)
    }
    if(skill.entry&&t===115)g.press('ArrowUp')
    if(skill.entry&&t===165)g.release('ArrowUp')
  }else if(g.phase==='air'){
    if(!dismount&&t===(exit.chargeAt??1195))g.press('ArrowRight')
    if(skill.entry===2&&t===75)g.press('ArrowUp')
    if(skill.entry===2&&t===130)g.release('ArrowUp')
    if(t===skill.out)g.press('ArrowUp')
    if(t===skill.open)g.release(skill.shape)
    if(skill.out&&t===skill.out+55)g.release('ArrowUp')
  }
}

// Position within the somersault matters. Two half turns in the first
// flip and a half on either end have the same total yaw.
export function skillName(s,compact=false){
  if(Math.round(s.twist*4)%2)return stepLabel(s)
  const n=Math.round(s.flip),half=Math.round(2*s.twist)
  const plain=half===1?'½ twist':half?half/2+' twist':''
  if(!n)return plain||(compact?'Straight':'Straight jump')
  let turn=compact?(half===1?'½ out':half?'+ '+plain:''):plain
  if(n===1&&half===2&&s.halves&&s.shape==='puck')turn='full twist'
  if(n>=2&&half&&s.halves?.length===half){
    const entry=s.halves.filter(h=>h.at<1).length
    const exit=s.halves.filter(h=>h.at>=n-1).length
    const count=k=>k===1?'½':k===2?'full':''
    if(entry+exit===half&&entry<=2&&exit<=2)
      turn=[entry&&count(entry)+' in',exit&&count(exit)+' out'].filter(Boolean).join(' ')
  }
  const direction=s.direction==='back'?'Back':'Front'
  const shape=s.shape==='straight'?'layout':s.shape
  return [n>1?n+'×':'',compact?direction.toLowerCase():direction,shape,turn].filter(Boolean).join(' ')
}

// Describe the completed attempt without prescribing the next input.
export function passDetails(s,compact=false){
  if(s.result.ok)return s.steps.filter(k=>k.leg!=='Entry').map(k=>skillName(k,compact)).join('  /  ')
  if(s.reason&&s.reason!==s.result.message)return s.reason
  if(s.result.message.startsWith('Hurdle')&&s.releaseX!=null)
    return (-s.releaseX).toFixed(2)+' m from the bed'
  if(s.result.message==='Twist unfinished')return Math.round(s.twist*360)+'° of twist'
  if(s.result.angle)return Math.round(Math.abs(s.result.angle))+'° of rotation'
  return ''
}

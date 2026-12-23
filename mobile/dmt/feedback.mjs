import {clamp,start} from '../../web/dmt/course.js'

export const position=x=>100*(1-Math.sqrt(clamp((-x-2.7)/(-start-2.7))))
export const stages=s=>s.ready?'Ready':s.run?'Run-up':s.phase==='hurdle'?'Hurdle':s.ended?'Landing':s.leg
export const shapeName={straight:'Layout',pike:'Pike',tuck:'Tuck'}
export const atGreen=s=>s.run&&s.x>=s.window.early&&s.x<=s.window.late
export function available(s,key){
  if(s.ended)return false
  if(s.ready)return key==='Space'
  if(key==='ArrowUp')return s.flight
  if(key.startsWith('Arrow'))return true
  return !s.run
}

export function guide(s){
  const power=s.keys.has('Space')
  const close=key=>'Release '+key
  const press=key=>'Hold '+key
  const shape=shapeName[s.shape]
  const distance=(-s.x).toFixed(1)+' m'
  if(s.ready)return ['Tap Run to start','Tap Jump when the marker reaches green.',distance]
  if(s.run){
    if(atGreen(s))return ['Jump now','Aim for the middle of the green band.',distance,'go']
    if(s.x>s.window.late)return ['Jump now','The green window has passed.',distance,'warn']
    return ['Tap Jump in the green','You can charge a flip during the approach.',distance]
  }
  const turn=Math.round(s.roll)+'°'
  if(s.ended){
    const result=s.result
    return [result.message,result.ok?'Zone '+result.zone+' on the landing mat.':'Replay the pass to check your timing.',result.ok?'Zone '+result.zone:'Miss',result.ok?'go':'warn']
  }
  if(s.halfOut)return ['Tap ½ Twist',s.halfOut+'× '+s.shape+' · open after the tap.',turn,'go']
  if(s.turning&&shape)return [close(shape),'Stay open through the turn.',turn,'go']
  if(s.open&&shape)return [close(shape),'Open out before the bed.',turn,'go']
  if(s.hand){
    const side=s.hand>0?'Back':'Front',level=Math.round(s.charge*100)+'%'
    if(s.canRelease)return [close(side),'Start the flip as the bed loads.',level,'go']
    return [side+' charging','Let go on bed contact.',level]
  }
  if(s.reminder&&!s.flipped&&!s.armed)return ['Wait for contact','Start charging before your feet reach the bed.',turn,'warn']
  if(s.phase==='hurdle')return [press('Front'),'Keep the charge until bed contact.','Flip']
  if(s.worlds&&s.armed&&shape)return [shape+' set','Hold through takeoff.',Math.round(Math.abs(s.armed)*100)+'%','go']
  if(s.armed)return ['Choose a shape','Tuck or pike to rotate faster.','Set','go']
  if(s.phase==='bed')return [s.powered?'Push off':'Tap Lift','Time your flip with the rebound.',s.powered?'Set':'Lift']
  if(s.shape)return [shape,s.leg==='Dismount'?'Open for the mat.':'Tap ½ Twist on the cue.',turn]
  if(s.stage==='fall'&&s.leg!=='Dismount')return [power?'Lift ready':'Tap Lift',power?'Charge the next flip or jump straight.':'Power the next contact.',turn,power?'go':'']
  if(s.leg==='Dismount')return ['Land feet first','Open before touching the mat.',turn]
  if(s.flipped)return ['Open','Stay tall for the landing.',turn]
  return ['Straight jump','Hold a shape to rotate faster.',turn]
}
export function details(s){
  if(!s.result.ok){
    switch(s.result.message){
      case 'Hurdle too early':return 'Wait for the green band before tapping Jump.'
      case 'Hurdle too late':case 'Runway ended':return 'Tap Jump sooner, in the green band.'
      case 'Lost balance':case 'No room to step':return 'Check your angle on landing in the replay.'
      case 'Twist unfinished':return 'Twist earlier to leave room to open.'
      case 'Rotation unfinished':case 'Feet first':return 'Open your shape sooner for a feet-first landing.'
      default:return 'Watch the replay to check your timing.'
    }
  }
  return s.steps.filter(k=>k.leg!=='Entry').map(k=>{
    const n=Math.round(k.flip)
    const flip=n?(n>1?n+'× ':'')+(k.direction==='back'?'back':'front')+' '+(k.shape==='straight'?'layout':k.shape):'Straight'
    return flip+(Math.round(2*k.twist)===1?' ½ out':k.twist?' + '+k.twist+' twist':'')
  }).join('   /   ')
}

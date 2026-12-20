import {label,standard} from './keys.js'

// A retry can keep Jump held. Keep the original source IDs as well, so
// lifting the last finger or key still releases Jump after the reset.
export function clearControls(physical, pointers, keepJump = false) {
  let jumpHeld = false
  for (const inputs of [physical, pointers]) {
    for (const [id, action] of inputs) {
      if (keepJump && action === 'Space') jumpHeld = true
      else inputs.delete(id)
    }
  }
  return jumpHeld
}

const shapeAction={straight:'KeyF',tuck:'KeyS',pike:'KeyD'}

function releaseFeedback({phase,hand,armed,charge,v,spin,openNow,heldShape,activeShape,layoutCarry},map){
  const neutral={title:'Flip charge',hint:''}
  if(phase==='miss')return neutral
  const title=hand?charge>=1?'Full power':'Charge '+Math.min(99,Math.round(charge*100))+'%':
    armed?'Flip queued':neutral.title
  const shape=shapeAction[heldShape]
  if(openNow&&shape)return {title,hint:'Release '+label(map[shape])+' to open',urgent:true}
  if(!hand)return {title,hint:armed?'Flip starts at takeoff':''}
  if(phase==='bed'||(phase==='air'&&v>0&&!spin)){
    if(charge>=1&&heldShape==='straight'){
      const direction=label(map[hand>0?'ArrowLeft':'ArrowRight'])
      const reduced=phase==='air'&&activeShape==='straight'&&layoutCarry<1
      return {title,hint:'Release '+direction+(reduced?' · reduced spin':' · keep '+label(map.KeyF)+' held'),urgent:true}
    }
    if(charge>=1)return {title,hint:'Release now',urgent:true}
    return {title,hint:phase==='bed'?'Release to flip at takeoff':'Release to flip before the peak'}
  }
  return {title,hint:phase==='air'?'Keep charging until the bed':''}
}

export function chargeFeedback(game,map=standard) {
  if(game.releaseTiming)return releaseFeedback(game,map)
  const {phase,hand,armed,charge,keys}=game
  if (armed) return {title:'Flip locked', hint:''}
  if (phase !== 'miss' && !hand && (keys.has('ArrowLeft') || keys.has('ArrowRight')))
    return {title:'Release arrow', hint:'Release and press again for another flip'}
  if (!hand || phase === 'miss') return {title:'Flip charge', hint:''}
  if (phase === 'bed' && charge >= 1) return {title:'Full power', hint:'Hold through takeoff or release now'}
  const percent = charge >= 1 ? 100 : Math.min(99,Math.round(charge*100))
  const title = 'Charge '+percent+'%'
  if (phase === 'bed') return {title, hint:charge ? 'Hold through takeoff or release for less power' : 'Hold through takeoff'}
  return {title, hint:phase === 'air' ? 'Hold through takeoff or release on the bed' : ''}
}

export function missFeedback(landing, fallback) {
  if (landing?.reason !== 'Rotation unfinished' || !Number.isFinite(landing.flip))
    return landing?.reason || fallback
  const angle = Math.round(Math.abs(landing.flip)*360)
  // A rotation starting horizontal first reaches upright after either
  // a quarter or three quarters, depending on the direction of travel.
  const body=landing.from==='front'||landing.from==='back'
  const offset=body?(landing.from===landing.direction?270:90):0
  if (Math.abs(angle-offset)%360===180) return angle+'° · Half a turn from upright'
  const target=offset+360*Math.max(body?0:1,Math.round((angle-offset)/360))
  const gap = Math.abs(target-angle)
  return angle+'° · '+gap+'° '+(angle < target ? 'short of ' : 'past ')+target+'°'
}


// One button, one edge per tap. The game already models Space as a held
// approach and its release as a hurdle. Only the second press releases
// that hold. Use the original input clock for the actual plant.
export function primaryAction(s){
  if(s.ended)return null
  if(s.phase==='ready')return 'Run'
  if(s.phase==='run')return 'Jump'
  if(s.phase==='air'&&s.leg==='Mount'&&!s.keys.has('Space'))return 'Lift'
  if(s.phase==='bed'&&(s.nextLeg??s.leg)==='Dismount'&&s.v<0&&!s.powered&&!s.keys.has('Space'))return 'Lift'
  return null
}

// Space is a tap. The simulation holds it during the run and after Lift.
// Only light it while the upcoming flat bed still has a Lift to use.
export function activeKey(s,key){
  return !s.ended&&s.keys.has(key)&&(key!=='Space'||s.flight&&s.leg==='Mount')
}

// Show the charge on the direction the player actually held. A queued
// release keeps the committed value until toe-off.
export function chargeLabel(s,key){
  const direction=key==='ArrowLeft'?1:key==='ArrowRight'?-1:0
  const charge=s.armed||s.hand*s.charge
  return !s.ended&&direction*charge>0?Math.round(Math.abs(charge)*100)+'%':''
}

const lift=g=>primaryAction(g)==='Lift'
export function activate(game,clock,time){
  const action=primaryAction(game)
  // A tap can arrive on either side of takeoff between display frames.
  if(game.worlds&&(action==='Lift'||game.phase==='bed'&&game.nextLeg==='Mount'))
    return clock.press(game,'Space',time,lift)
  if(!action)return false
  if(action==='Jump')clock.release(game,'Space',time)
  else{
    clock.at(time,true)
    if(primaryAction(game)!==action)return false
    clock.press(game,'Space',time)
  }
  return true
}

// Handle the press timestamp, not the later synthesized click. An
// assistive or keyboard click without a pointer is still a valid tap.
export function onPress(button,activate){
  let owner=null
  button.addEventListener('pointerdown',e=>{
    if(owner!==null||e.button!==0)return
    e.preventDefault()
    owner=e.pointerId
    button.setPointerCapture(owner)
    activate(e.timeStamp)
  })
  for(const name of ['pointerup','pointercancel','lostpointercapture']){
    button.addEventListener(name,e=>{if(e.pointerId===owner)owner=null})
  }
  button.addEventListener('click',e=>{
    if(e.detail===0)activate(e.timeStamp)
    button.blur()
  })
}

// Reproduce the straight-rotation trials with the playable Free Play
// controller. All times after the arrow release are relative to toe-off.
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {bodyMeter,poses} from '../../web/flight.js'
import {strongHeightRun} from '../../web/spring-demo.js'
import {flightTune,LabFlight,straightDefaults} from '../../web/bounce-lab.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const game=()=>new LabFlight(strongHeightRun.settings,meter,clips,null)
const rate=g=>Math.round(Math.abs(g.spin)*180/Math.PI)

// Measure the actual bed reversals before scheduling shorter charges.
const warmup=game(),bottom=[]
warmup.press('Space')
for(let i=0;warmup.count<25&&i<15000;i++,warmup.step()){
  if(warmup.phase==='bed'&&warmup.stage==='rebound')bottom[warmup.count+1]??=i
}

function approach(jump,charge,arrow='ArrowRight'){
  const g=game()
  g.press('Space')
  for(let i=0;i<bottom[jump];i++,g.step()){
    if(i===bottom[jump]-charge-1)g.press(arrow)
  }
  assert.equal(g.stage,'rebound')
  assert.equal(Math.round(100*g.charge),charge)
  // Reuse the identical unflipped contact for every variation.
  const restore=g.dynamics.checkpoint()
  return (speed,{fold,twist,taps=1,open,layout=true}={})=>{
    const nextTune=speed==null?null:flightTune({...straightDefaults,straightSpeed:speed},'straight')
    const f=Object.assign(Object.create(LabFlight.prototype),g,{
      keys:new Set(g.keys),turns:[],spentArrows:g.spentArrows.slice(),dynamics:restore(),nextTune
    })
    f.release(arrow)
    if(layout)f.press('KeyF')
    while(f.phase==='bed'&&f.total-g.total<1)f.step()
    assert.equal(f.count,jump)
    let at95ms,at1s
    for(let ms=0;ms<3000&&f.phase==='air';ms+=5,f.step()){
      if(ms===fold){f.release('KeyF');f.press('KeyD')}
      if(ms===open)f.release(fold?'KeyD':'KeyF')
      if(ms>=twist&&ms<twist+100*taps){
        if((ms-twist)%100===0)f.press('ArrowUp')
        if((ms-twist)%100===40)f.release('ArrowUp')
      }
      // The launch step already includes the first 5 ms of the 100 ms blend.
      if(ms===95)at95ms=rate(f)
      if(ms===1000)at1s=rate(f)
    }
    const r=f.pendingLanding??f.lastLanding
    assert.equal(r.jump,jump)
    return {at95ms,at1s,degrees:+(r.flip*360).toFixed(1),twists:r.twist,landing:r.ok?r.to:r.reason}
  }
}

const charges=[1,25,50,60,100].map(charge=>{
  const run=approach(2,charge)
  return {charge,arrow:run(null,{layout:false}).at95ms,original:run(null).at95ms,trial:run(100).at95ms}
})
const half=approach(2,50),singleInput={open:760}
const single={jump:2,charge:50,openMs:singleInput.open,original:half(null,singleInput),trial:half(100,singleInput)}
const two=approach(2,100,'ArrowLeft'),five=approach(5,95,'ArrowLeft')
const early=approach(5,100),high=approach(10,100),quad=approach(25,100)
const triple=[100,97].map(speed=>({speed,fifth:early(speed,{open:1900}),tenth:high(speed,{open:1985})}))
const sixTwists=[
  {jump:2,speed:100,charge:100,...two(100,{twist:95,taps:12,open:1625})},
  {jump:5,speed:95,charge:95,...five(95,{twist:200,taps:12,open:1720})}
]
const switchToPike=[90,95].map(fold=>({fold,...quad(100,{fold,twist:1870,open:1870})}))
const halfOut=[100,99].map(speed=>{
  let landed=0,attempts=0
  for(let fold=95;fold<=135;fold+=5)for(let twist=1800;twist<=1920;twist+=5){
    const r=quad(speed,{fold,twist,open:twist})
    attempts++
    if(r.twists===.5&&r.landing==='feet'&&Math.round(r.degrees/360)===4)landed++
  }
  return {speed,landed,attempts}
})
console.log(JSON.stringify({charges,single,triple,sixTwists,switchToPike,halfOut},null,2))

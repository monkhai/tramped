import test from 'node:test'
import assert from 'node:assert/strict'
import events from './observations.json' with {type:'json'}
import fit from './response.json' with {type:'json'}
import {Flight,rebound,bodyMeter,tick} from './flight.js'
import {routine} from './routine.js'

test('the browser uses the same continuous peak predictions shown on the phone chart',()=>{
  for(const name of ['build','repeat','rest','mixed']){
    const {first,hits}=events[name]
    const {scale,zero}=fit
    let h=(first[2]-zero)/scale,total=0
    for(const [i,[,,,on,,,observed]] of hits.entries()){
      h=rebound(h,on===1)
      const predicted=zero+h*scale
      total+=Math.abs(predicted-observed)
      assert.ok(Math.abs(predicted-fit.measures[name].height.peaks[i])<.003)
    }
    const mae=total/hits.length
    assert.ok(Math.abs(mae-fit.measures[name].height.rolloutMAE)<.003)
    assert.ok(mae<fit.measures[name].fixed.rolloutMAE)
    assert.ok(mae<fit.measures[name].speed.rolloutMAE)
  }
})
test('example presses lead to two opposite single flips and clean landings at different display rates',()=>{
  const meter=bodyMeter()
  for(const fps of [24,60,144]){
    const s=new Flight({speed:1},meter)
    const landings=[]
    const input=s=>{
      if(s.phase==='bed'&&s.t===0)landings.push(s.lastTurn)
      routine(s)
    }
    for(let i=0;i<16*fps;i++)s.advance(1/fps,input)
    assert.equal(s.phase,'air')
    assert.equal(s.count,10)
    assert.equal(landings.length,9)
    assert.ok(Math.abs(landings[5]-1)<.02)
    assert.ok(Math.abs(landings[6]+1)<.02)
    assert.equal(s.yaw,Math.PI)
    assert.ok(s.peak<1.3)
  }
})
test('requesting a late shape does not snap both arms back overhead',()=>{
  const s=new Flight({speed:1,auto:true},bodyMeter())
  for(let n=0;n<400;n++){
    s.step()
    if(s.phase==='air'&&s.t/s.duration>.85)break
  }
  const shoulder=s.pose.shoulder
  s.press('KeyD')
  s.step(tick)
  assert.ok(Math.abs(s.pose.shoulder-shoulder)<5)
})

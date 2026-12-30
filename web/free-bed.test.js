import test from 'node:test'
import assert from 'node:assert/strict'
import {createBed} from '../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {createPracticeFlight} from './practice-mode.js'
import {contactSheet} from './visuals/contact.js'
import {freeBed} from './visuals/free-bed.js'
import {springFrame} from './visuals/spring-frame.js'

test('a high bounce leaves a small, fast ripple on the woven bed',()=>{
  const game=createPracticeFlight(()=>1)
  const bed=createBed(TRAMPOLINE),fit=contactSheet(bed,TRAMPOLINE.height)
  game.press('Space')
  // The sixth release used to lift the centre 22 cm and ring into the
  // next landing. Sample the actual sheet after support projection.
  for(let i=0;i<2500&&game.count<6;i++)game.step()
  assert.equal(game.count,6)
  const trace=[]
  game.buffer=game.stepSize
  for(let i=0;i<250;i++){
    const raw=game.surface.heights.slice()
    fit(springFrame(game))
    assert.deepEqual(game.surface.heights,raw)
    trace.push(bed.heightAt(0,0))
    game.step()
  }
  const peak=(start,end)=>{
    const y=Math.max(...trace.slice(start,end))
    return {y,t:trace.indexOf(y,start)*game.stepSize}
  }
  const first=peak(0,12),next=peak(22,40)
  assert.ok(first.y>.03&&first.y<.07)
  assert.ok(next.t-first.t>=.12&&next.t-first.t<=.145)
  assert.ok(next.y/first.y>.5&&next.y/first.y<.8)
  assert.ok(Math.min(...trace.slice(6,22))<-.01)
  assert.ok(trace.slice(100).every(y=>Math.abs(y)<.012))
  assert.equal(trace.at(-1),0)
  assert.equal(game.phase,'air')
})

test('recoil follows the release patch, scales with speed and mirrors across the bed',()=>{
  function sample(x,speed,age){
    const surface={columns:10,rows:6,heights:new Float64Array(60).fill(.19)}
    freeBed({surface,hullY:1,phase:'air',t:age},'feet',{time:1,x,speed},1+age)
    return surface.heights
  }
  const left=sample(-.95,9,.025),right=sample(.95,9,.025),soft=sample(.95,3,.025)
  assert.ok(right[26]>right[23]&&right[26]>right[6])
  for(let i=0;i<60;i++){
    assert.ok(Math.abs(right[i]-left[i+9-2*(i%10)])<1e-12)
    assert.ok(Math.abs(right[i]-3*soft[i])<1e-12)
  }
  assert.ok(sample(.95,9,1.25).every(y=>y===0))
})

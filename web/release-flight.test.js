import test from 'node:test'
import assert from 'node:assert/strict'
import {ReleaseFlight,releaseTick,bounceCycle} from './release-flight.js'
import {releaseInput,releaseTrials} from './release-demo.js'
import {bodyMeter} from './flight.js'
import {inputClock} from './input-clock.js'

const meter=bodyMeter(),left='ArrowLeft',right='ArrowRight'
function until(f,fn){
  for(let i=0;i<4500;i++){
    if(fn())return
    assert.notEqual(f.phase,'miss',f.notice)
    f.step()
  }
  assert.fail('Did not reach the expected phase on jump '+f.count)
}
function step(f,n){
  for(let i=0;i<n;i++)f.step()
}
function approach(arrow=left){
  const f=new ReleaseFlight({},meter)
  f.press('Space')
  until(f,()=>f.count===5&&f.stage==='fall')
  f.press(arrow)
  return f
}
function launch({arrow=left,release=false,shape}={}){
  const f=approach(arrow)
  until(f,()=>f.stage==='compression')
  if(release)f.release(arrow)
  if(shape)f.press(shape)
  until(f,()=>f.stage==='rise')
  return f
}
const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)

test('release mode samples every 5 ms, charges over half a simulated second and clears cleanly',()=>{
  const f=new ReleaseFlight({speed:.5},meter)
  f.press(left)
  f.advance(.5)
  close(f.charge,.5)
  f.advance(.5)
  assert.equal(f.charge,1)
  f.clearKeys()
  assert.equal(f.hand,0)
  assert.equal(f.charge,0)
  f.press('Space')
  f.advance(2*releaseTick)
  close(f.t,.005)
})
test('an arrow held through liftoff waits for its release, then gives one impulse during ascent',()=>{
  for(const [arrow,sign] of [[left,1],[right,-1]]){
    const f=launch({arrow})
    step(f,25)
    assert.equal(f.angle,0)
    assert.equal(f.charge,1)
    f.release(arrow)
    close(f.spin,sign*.35*(6.8+7.7*.30))
    f.press(arrow)
    step(f,30)
    const spin=f.spin
    f.release(arrow)
    assert.equal(f.spin,spin)
    assert.equal(f.notice,'')
  }
  const held=launch()
  until(held,()=>held.count===7)
  assert.equal(held.lastLanding.flip,0)
  assert.equal(held.spin,0)
  assert.ok(held.keys.has(left))
})
test('release on descent does nothing, either half of contact can queue or replace a flip',()=>{
  const early=approach()
  step(early,50)
  early.release(left)
  until(early,()=>early.count===6)
  assert.equal(early.spin,0)
  const f=approach()
  until(f,()=>f.stage==='compression')
  f.release(left)
  assert.equal(f.armed,1)
  until(f,()=>f.stage==='rebound')
  f.press(right)
  step(f,12)
  f.release(right)
  close(f.armed,-.12)
  until(f,()=>f.stage==='rise')
  close(f.spin,-.12*f.fullSpin)
})
test('opposing arrows commit the meter once and returning to one starts at zero',()=>{
  const f=launch()
  f.press(right)
  close(f.spin,f.fullSpin)
  assert.equal(f.hand,0)
  f.release(left)
  assert.equal(f.hand,-1)
  assert.equal(f.charge,0)
})
test('a held layout fades smoothly across the first arrow release in both directions',()=>{
  for(const arrow of [left,right]){
    let previous
    for(let n=18;n<=41;n++){
      const f=launch({shape:'KeyF',arrow})
      step(f,n)
      assert.equal(f.spin,0)
      f.release(arrow)
      if(n===20)close(Math.abs(f.spin)/f.fullSpin,1.9)
      if(n===30)close(Math.abs(f.spin)/f.fullSpin,1.45)
      if(n>=40)close(Math.abs(f.spin)/f.fullSpin,1)
      step(f,42-n)
      assert.equal(f.kicks,n<40?1:0)
      assert.equal(Math.sign(f.spin),arrow===left?1:-1)
      step(f,205-42)
      f.release('KeyF')
      until(f,()=>f.phase!=='air')
      const angle=f.lastLanding.flip*360
      if(n===19)close(angle,359.88,.01)
      if(n===20)close(angle,358.18,.01)
      if(n<=23)assert.equal(f.lastLanding.to,'feet')
      if(previous)assert.ok(Math.abs(previous-angle)<22,'no half-turn loss between ticks')
      previous=angle
    }
  }
})
test('a spent, released, twisting or changed layout cannot earn a second burst',()=>{
  for(const change of [f=>f.release('KeyF'),f=>f.press('KeyS'),f=>f.press('ArrowUp')]){
    const f=launch({shape:'KeyF'})
    step(f,21)
    change(f)
    f.release(left)
    close(f.spin,f.fullSpin)
    assert.equal(f.kicks,0)
  }
  const f=launch({shape:'KeyF'})
  step(f,21)
  f.release(left)
  assert.equal(f.kicks,1)
  f.press(left)
  step(f,4)
  const before=f.spin
  f.release(left)
  close(f.spin,before)
  assert.equal(f.kicks,1)
  f.reset()
  assert.equal(f.layoutCarry,0)
})
test('a release one tick before contact stays visible on the bed until recharging',()=>{
  const f=approach()
  while(f.t+releaseTick<f.duration)f.step()
  f.release(left)
  f.step()
  assert.equal(f.phase,'bed')
  assert.equal(f.armed,0)
  assert.match(f.notice,/Early release/)
  f.press(left)
  assert.equal(f.notice,'')
})
test('shape changes have three diminishing boosts, a smaller transition loss, and a strong opening brake',()=>{
  const f=launch({release:true})
  const decay=.9999**20
  for(const [i,key] of ['KeyF','KeyD','KeyS'].entries()){
    const spin=f.spin
    f.press(key)
    step(f,20)
    close(f.spin,spin*decay+f.fullSpin*[.9,1.22,1.5][i]*((3-i)/3)**2*.9999)
  }
  f.release('KeyS')
  let spin=f.spin
  step(f,20)
  close(f.spin,spin*.80*decay)
  f.release('KeyF')
  f.release('KeyD')
  spin=f.spin
  step(f,20)
  close(f.spin,spin*.20*decay)
  f.press('KeyS')
  spin=f.spin
  step(f,20)
  close(f.spin,spin*decay)
})
test('opening is a separate action even when F and neutral look straight',()=>{
  const held=launch({release:true,shape:'KeyF'})
  until(held,()=>held.phase!=='air')
  assert.equal(held.lastLanding.reason,'Release the shape before landing')
  const f=new ReleaseFlight({},meter)
  for(const [angle,accepted] of [[-24,false],[-22,true],[22,true],[24,false],[338,true]]){
    f.angle=angle*Math.PI/180
    assert.equal(!f.landingFault(),accepted)
  }
})
test('the warmup fits measured max-power airtime and contact. Passive jumps stop',()=>{
  const f=new ReleaseFlight({jump:1},meter)
  f.press('Space')
  for(const [peak,air,bed] of [[1.27,1.017,.419],[1.988,1.273,.387],[2.476,1.421,.376]]){
    close(f.duration,bed,.02)
    until(f,()=>f.phase==='air')
    close(f.peak,peak,.07)
    close(f.duration,air,.03)
    until(f,()=>f.phase==='bed')
  }
  f.release('Space')
  until(f,()=>f.phase==='ready')
  assert.equal(f.h,0)
  assert.equal(bounceCycle(0,false,.3).peak,0)
})
test('the two recorded human input sequences land a single and double across render speeds',()=>{
  for(const [i,trial] of releaseTrials.entries()){
    for(const fps of [24,60,144]){
      const f=new ReleaseFlight(trial.settings,meter)
      for(let j=0;j<fps*18&&f.lastLanding?.jump!==trial.jump;j++)
        f.advance(1/fps,s=>releaseInput(s,trial))
      assert.equal(f.lastLanding.jump,trial.jump)
      assert.equal(f.lastLanding.ok,true)
      assert.equal(f.lastLanding.direction,'back')
      assert.equal(f.lastLanding.shape,'straight')
      close(f.lastLanding.flip*360,360*(i+1),1)
    }
  }
})
test('a delayed release timestamp still earns the shape burst before the 100 ms boundary',()=>{
  const f=launch({shape:'KeyF'})
  f.settings.speed=1
  const clock=inputClock(dt=>f.advance(dt),()=>f)
  clock.at(0)
  clock.at(50)
  clock.at(120)
  assert.equal(f.kicks,0)
  clock.release(f,left,80)
  assert.equal(f.kicks,1)
  close(f.t,.12)
  assert.ok(f.spin>f.fullSpin)
})
test('Focus ramps down and back up, leaving the same number of fixed physics ticks per flight',()=>{
  const f=new ReleaseFlight({focus:true},meter)
  f.press('Space')
  f.step()
  assert.ok(f.focusScale<1&&f.focusScale>.9)
  until(f,()=>f.stage==='rise')
  close(f.focusScale,.2)
  step(f,25)
  close(f.focusScale,1)
})

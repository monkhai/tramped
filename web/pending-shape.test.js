import test from 'node:test'
import assert from 'node:assert/strict'
import {ReleaseFlight,releaseTick} from './release-flight.js'

const arrows=['ArrowLeft','ArrowRight']
const shapes=['KeyF','KeyS','KeyD']
const degrees=180/Math.PI
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)

function launch(arrow){
  const f=new ReleaseFlight({},()=>1)
  f.press('Space')
  for(let i=0;i<4000&&f.count<6;i++){
    if(arrow&&f.count===5&&f.stage==='fall')f.press(arrow)
    f.step()
  }
  assert.equal(f.count,6)
  assert.equal(f.phase,'air')
  if(arrow)assert.equal(f.charge,1)
  return f
}
function at(f,ms){
  while(f.phase==='air'&&f.t+releaseTick/2<ms/1000)f.step()
  assert.equal(f.phase,'air')
  close(f.t,ms/1000)
}
function twist(f){
  f.press('ArrowUp')
  f.release('ArrowUp')
}

test('a twist can interrupt any tick of the first layout, tuck or pike without losing a flip',()=>{
  for(const arrow of arrows)for(const key of shapes){
    let previous
    for(let delay=0;delay<=105;delay+=5){
      const f=launch(arrow)
      at(f,100)
      f.release(arrow)
      f.press(key)
      at(f,100+delay)
      twist(f)
      at(f,200+delay)
      assert.equal(f.activeShape,'twist')
      close(f.twist,0)
      assert.equal(f.kicks,key==='KeyF'&&delay>0?2:1)
      const kicks=f.kicks
      at(f,240+delay)
      assert.ok(f.twist>0)
      twist(f)
      at(f,600)
      assert.equal(f.kicks,kicks,'linking another half does not repeat entry')
      at(f,1100)
      close(f.twist,1)
      assert.equal(Math.sign(f.angle),arrow==='ArrowLeft'?1:-1)
      const angle=Math.abs(f.angle)*degrees
      const limit=delay>=100?2:9
      if(previous!==undefined)assert.ok(Math.abs(angle-previous)<limit,
        key+' at '+delay+' ms changed from '+previous+'° to '+angle+'°')
      previous=angle
    }
  }
})

test('interruption keeps the first impulse on its original deadline, including a flip begun during preparation',()=>{
  for(const release of [0,90]){
    const f=launch('ArrowLeft')
    f.press('KeyS')
    if(!release)f.release('ArrowLeft')
    at(f,50)
    twist(f)
    at(f,90)
    if(release)f.release('ArrowLeft')
    at(f,95)
    assert.equal(f.kicks,0)
    const before=f.spin
    at(f,100)
    assert.equal(f.kicks,1)
    close(f.spin,(before+f.fullSpin*1.5*.5)*.9999)
    at(f,145)
    assert.equal(f.activeShape,'tuck')
    at(f,150)
    assert.equal(f.activeShape,'twist')
    close(f.twist,0)
  }
})

test('releasing just after twist entry carries only the unused twist boost, fading to zero',()=>{
  for(const arrow of arrows)for(const key of shapes){
    let previous
    for(let release=90;release<=205;release+=5){
      const f=launch(arrow)
      f.press(key)
      twist(f)
      at(f,release)
      assert.equal(f.spin,0)
      f.release(arrow)
      if(release===100)close(Math.abs(f.spin)/f.fullSpin,1.5)
      if(release===150)close(Math.abs(f.spin)/f.fullSpin,1.25)
      if(release>=200)close(Math.abs(f.spin)/f.fullSpin,1)
      at(f,210)
      twist(f)
      at(f,350)
      assert.equal(f.kicks,release<200?1:0)
      assert.equal(Math.sign(f.spin),arrow==='ArrowLeft'?1:-1)
      // Returning to the held shape must not reintroduce a cliff at
      // the last 5 ms of carry, when the remaining boost is tiny.
      at(f,1100)
      const angle=Math.abs(f.angle)*degrees
      if(previous!==undefined)assert.ok(Math.abs(angle-previous)<8)
      previous=angle
    }
  }
})

test('a linked upright twist never creates flip speed or banks a boost for the next jump',()=>{
  for(const key of shapes){
    const f=launch()
    f.press(key)
    at(f,95)
    twist(f)
    at(f,235)
    twist(f)
    at(f,500)
    f.release(key)
    while(f.phase==='air'){
      assert.equal(f.kicks,0)
      assert.equal(f.spin,0)
      f.step()
    }
    assert.equal(f.lastLanding.ok,true)
    assert.equal(f.lastLanding.twist,1)
    assert.equal(f.lastLanding.flip,0)
    assert.equal(f.interrupted,null)
    assert.equal(f.twistAt,null)
  }
})

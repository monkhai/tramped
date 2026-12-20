import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,highBounceLaunch,maxJumpHeight} from './spring-flight.js'
import {standingPlane} from './spring-bed.js'
import {strongHeightRun,strongTripleTuck,twistDemo} from './spring-demo.js'
import {releaseTick} from './release-flight.js'

const settings=strongHeightRun.settings
function series(count,{open,coastAt=Infinity,jump=1}={}){
  const g=new SpringFlight({...settings,jump},()=>1)
  const peaks=[],extension=[]
  let clearance=Infinity
  g.press('Space')
  for(let i=0;i<700*count&&peaks.length<count&&g.phase!=='miss';i++){
    if(g.count>=coastAt)g.release('Space')
    if(open!=null&&g.count&&g.phase==='air'){
      // Use the same key events as the player. Release as the athlete
      // approaches the neutral standing height on the way down.
      const y=g.bodyHeight-standingPlane
      if(g.stage==='fall'&&y<1.5&&y>open)g.press('KeyS')
      else g.release('KeyS')
    }
    g.step()
    if(g.count>extension.length)extension.push(g.tuckExtension)
    if(g.lastLanding?.jump===peaks.length+1)peaks.push(g.lastLanding.peak)
    clearance=Math.min(clearance,g.dynamics.gap.low)
    assert.ok(g.h<=6,'Passed the height limit at '+g.h)
  }
  assert.notEqual(g.phase,'miss',g.notice)
  assert.equal(peaks.length,count)
  return {peaks,extension,clearance}
}

test('Space alone starts high, builds quickly and settles near five metres',()=>{
  const {peaks,extension}=series(24)
  assert.ok(peaks[0]>2.5&&peaks[0]<2.9)
  assert.ok(peaks[1]>3.5&&peaks[1]<4)
  assert.ok(peaks[2]>4&&peaks[2]<4.6)
  assert.ok(peaks[1]-peaks[0]>peaks[2]-peaks[1])
  assert.ok(peaks[2]-peaks[1]>peaks[4]-peaks[3])
  assert.ok(peaks.slice(7).every(h=>h>4.7&&h<5.4))
  assert.ok(extension.every(e=>e===0))
  assert.ok(series(1,{jump:.1}).peaks[0]<peaks[0]-.5)
})

test('a tuck opening through touchdown rewards timing and keeps deep landings clear of the floor',()=>{
  const early=series(2,{open:1.1})
  const timed=series(10,{open:.1})
  assert.ok(early.extension[1]===0)
  assert.ok(timed.extension[1]>.85)
  assert.ok(timed.peaks[1]>early.peaks[1]+.3)
  assert.ok(timed.peaks.slice(4).every(h=>h>5.95&&h<=6))
  assert.ok(timed.clearance>0)
  const late=series(8,{open:-.3})
  assert.ok(late.clearance>0)
})

test('letting go of jump gives no extra extension work even on a timed tuck',()=>{
  const {peaks,extension}=series(3,{open:.1,coastAt:1})
  assert.ok(extension[1]>.85)
  assert.ok(peaks[2]<peaks[1]&&peaks[1]<peaks[0])
  assert.equal(highBounceLaunch(7,0,4,0,1,9.8),7)
})

test('the six-metre ceiling limits energy at launch, including on passive rebounds',()=>{
  assert.equal(maxJumpHeight,6)
  for(const y of [-.25,0,.12])for(const work of [0,20]){
    let v=highBounceLaunch(17,y,6,work,1,9.8),h=y
    while(v>9.8*releaseTick){
      v-=9.8*releaseTick
      h+=v*releaseTick
    }
    assert.ok(h>5.995&&h<=6)
  }
})

test('longer high-bounce demos finish their landings on the player clock',()=>{
  for(const [demo,turns] of [[strongHeightRun,[0,0,0,0,0,1,2,1]],
    [strongTripleTuck,[0,0,0]],[twistDemo(settings),[1]]]){
    const g=new SpringFlight(demo.settings,()=>1),jumps=[]
    g.advance(demo.seconds/g.timeScale,s=>{
      demo.input(s)
      if(s.lastLanding?.jump===jumps.length+1)jumps.push(s.lastLanding)
    })
    assert.deepEqual(jumps.map(r=>r.twist),turns)
    assert.ok(jumps.every(r=>r.ok&&r.to==='feet'))
    assert.ok(jumps[0].peak>2.5)
    if(demo===strongTripleTuck)assert.ok(Math.abs(jumps[2].flip*360-1080)<5)
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {bodyMeter,Flight,poses,signed} from './flight.js'
import {ReleaseFlight} from './release-flight.js'

const meter=bodyMeter()
const rad=Math.PI/180
const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,a+' versus '+b)
function until(f,done){
  for(let i=0;i<25000;i++){
    if(done())return
    assert.notEqual(f.phase,'miss',f.notice)
    f.step()
  }
  assert.fail('No progress on jump '+f.count)
}
function approach(Controller=ReleaseFlight){
  const f=new Controller({},meter)
  f.press('Space')
  until(f,()=>f.count===6&&f.phase==='air'&&f.t+f.stepSize>=f.duration)
  return f
}
function land(f,x,angle,yaw=0){
  f.vx=0
  f.x=x
  f.angle=angle*rad
  f.yaw=yaw
  f.step()
}

test('the planted sock and center are continuous through a real tilted layout and the next takeoff',()=>{
  for(const [release,tilt] of [[7860,16.86],[7975,-17.08]]){
    const f=new ReleaseFlight({},meter)
    f.press('Space')
    for(let ms=0;ms<9090;ms+=5){
      if(ms===7000)f.press('ArrowLeft')
      if(ms===7450)f.press('KeyF')
      if(ms===release)f.release('ArrowLeft')
      if(ms===8885)f.release('KeyF')
      f.step()
    }
    assert.equal(f.phase,'air')
    const before=f.x,foot=f.x+f.sole.dx
    f.step()
    assert.equal(f.phase,'bed')
    near(f.angle/rad,tilt,.05)
    near(f.x,before,.0001)
    near(f.plantX,foot,.007)
    const hit=f.plantX
    assert.ok(Math.abs(hit)>.31)
    while(f.phase==='bed'){
      const center=f.x
      near(f.x+f.sole.dx,hit)
      f.step()
      near(f.x,center,.009)
    }
    assert.equal(f.phase,'air')
    near(f.x+f.sole.dx,hit)
    near(f.sole.height,f.liftHeight)
    assert.ok(f.vx*tilt<0)
    assert.ok(Math.abs(f.angle/rad)>12)
    const angle=f.angle
    until(f,()=>f.v<=0)
    near(f.angle,angle)
    until(f,()=>f.phase==='bed')
    near(f.lastLanding.flip,0)
    assert.equal(f.lastLanding.direction,'')
  }
})

test('feet decide both sides of the bed boundary, including after changing facing',()=>{
  for(const Controller of [Flight,ReleaseFlight])for(const sign of [-1,1])for(const yaw of [0,Math.PI]){
    const outside=approach(Controller)
    land(outside,sign*1.85,sign*20,yaw)
    assert.equal(outside.phase,'miss')
    assert.equal(outside.lastLanding.reason,'Off center')
    near(outside.fall.x,sign*1.85)
    const inside=approach(Controller)
    land(inside,sign*2.01,-sign*20,yaw)
    assert.equal(inside.phase,'bed')
    near(inside.x,sign*2.01)
    assert.ok(Math.abs(inside.plantX)<1.65)
    near(inside.plantX,inside.x+meter.sole(poses.straight,yaw,inside.angle).dx)
  }
})

test('lean in either direction keeps a continuous support through the entire bed stroke',()=>{
  for(const yaw of [0,Math.PI])for(const degrees of [-22,-12,0,12,22]){
    const f=approach()
    land(f,.42,degrees,yaw)
    const hit=f.plantX
    near(signed(f.angle)/rad,degrees)
    while(f.phase==='bed'){
      const x=f.x
      f.step()
      near(f.x,x,.008)
      near(f.x+f.sole.dx,hit)
    }
  }
})

test('neutral jumps stay on the mark, and stopping and restarting preserve an off-center plant',()=>{
  const f=new ReleaseFlight({},meter)
  f.press('Space')
  until(f,()=>f.count===45&&f.phase==='bed')
  near(f.plantX,0)
  f.release('Space')
  until(f,()=>f.phase==='air'&&f.t+f.stepSize>=f.duration)
  land(f,.58,0)
  until(f,()=>f.phase==='ready')
  const stop=f.plantX
  assert.ok(Math.abs(stop)>.001)
  f.press('Space')
  near(f.plantX,stop)
  until(f,()=>f.phase==='air')
  near(f.x+f.sole.dx,stop)
  f.press('KeyR')
  near(f.plantX,0)
})

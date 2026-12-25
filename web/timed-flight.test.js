import test from 'node:test'
import assert from 'node:assert/strict'
import {TimedFlight} from './timed-flight.js'
import {blendTime,releaseTick} from './release-flight.js'
import {bodyMeter,poses} from './flight.js'
import {sample} from '../transition/motion.js'

const meter=bodyMeter()
const speed=g=>Math.abs(g.rotation)*180/Math.PI
const near=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<=tolerance,a+' vs '+b)
function step(g,ticks){
  for(let i=0;i<ticks;i++)g.step()
  assert.equal(g.phase,'air')
}
function approach(settings={},arrow='ArrowLeft'){
  const g=new TimedFlight(settings,meter)
  g.press('Space')
  for(let i=0;i<3000;i++){
    if(g.count===5&&g.phase==='bed'&&g.duration-g.t<=.2+1e-8){
      g.press(arrow)
      return g
    }
    g.step()
  }
  assert.fail('Missing sixth takeoff')
}
function start(settings={},arrow='ArrowLeft',ticks=101){
  const g=approach(settings,arrow)
  step(g,ticks)
  g.release(arrow)
  return g
}
function tap(g){
  g.press('ArrowUp')
  g.release('ArrowUp')
}

for(const opening of [false,true]){
  test('pike keeps its full fold on every tick while '+(opening?'releasing':'entering')+' layout',()=>{
    const ticks=Math.round(blendTime/releaseTick)
    for(let delay=1;delay<=ticks;delay++){
      const g=start()
      g.press('KeyF')
      if(opening){
        step(g,ticks)
        g.release('KeyF')
      }
      step(g,delay)
      const kicks=g.kicks,clip=g.clips['straight-pike']
      // An unfinished layout contributes its elapsed time to the impulse.
      // A completed layout has already spent its own impulse.
      const kickTick=delay===ticks?ticks:ticks-delay
      g.press('KeyD')
      for(let i=1;i<=ticks;i++){
        const before=g.pose
        step(g,1)
        near(g.pose.hip,sample(clip,clip.frames*i/ticks).hip)
        assert.equal(g.pose.knee,0)
        for(const joint of ['shoulder','elbow','wristTwist'])
          assert.ok(Math.abs(g.pose[joint]-before[joint])<12,joint+' jumped at delay '+delay)
        assert.equal(g.kicks,kicks+Number(i>=kickTick))
      }
      assert.deepEqual(g.pose,poses.pike)
      assert.equal(g.activeShape,'pike')
    }
  })
}

test('an Arabian keeps its pike impulse on the original tick after the half twist',()=>{
  const g=start({flip:1,twist:1})
  g.press('KeyF')
  step(g,23)
  tap(g)
  while(g.turns.length)step(g,1)
  near(g.twist,.5)
  step(g,19)
  assert.equal(g.kicks,2)
  g.release('KeyF')
  g.press('KeyD')
  // The last of three impulses has one ninth of the full pike boost.
  let rate=g.spin+g.fullSpin*.9986*1.22/9,angle=g.angle
  for(let i=0;i<20;i++){
    const hip=g.pose.hip
    step(g,1)
    rate*=Math.exp(-.0003*releaseTick)
    angle+=rate*releaseTick
    near(g.rotation,rate)
    near(g.angle,angle)
    assert.equal(g.kicks,3)
    assert.ok(g.pose.hip>hip&&g.pose.hip-hip<10)
  }
  near(g.pose.hip,poses.pike.hip)
})

test('a brief pike tap brakes on time while the fold finishes animating',()=>{
  const g=start()
  g.press('KeyF')
  step(g,19)
  g.release('KeyF')
  g.press('KeyD')
  step(g,1)
  assert.equal(g.kicks,1)
  const rate=g.spin
  g.release('KeyD')
  step(g,19)
  assert.deepEqual(g.pose,poses.pike)
  near(g.spin,rate*Math.exp(-.0003*19*releaseTick))
  step(g,1)
  near(g.spin,.2*rate*Math.exp(-.0003*20*releaseTick))
  assert.ok(g.pose.hip<poses.pike.hip&&g.pose.hip>90)
})

test('returning to a held layout during the last step of a pike opens from the current pose',()=>{
  const g=start()
  g.press('KeyF')
  step(g,19)
  g.press('KeyD')
  step(g,19)
  assert.ok(g.pose.hip>100)
  assert.equal(g.kicks,1)
  g.release('KeyD')
  for(let i=0;i<20;i++){
    const {hip}=g.pose
    step(g,1)
    assert.ok(g.pose.hip<hip&&hip-g.pose.hip<10)
  }
  assert.deepEqual(g.pose,poses.straight)
  assert.equal(g.kicks,1)
})

// Reproduce the input intervals from two jumps in 12_04 at equal stats.
// Compare angular velocity only. The bed and body contacts are Tramped's.
const half={jump:.5,flip:.5,twist:.5}
test('12_04 frames 139–155, straight entry, linked tap, return to straight',()=>{
  const g=start(half,'ArrowRight',53)
  step(g,2)
  near(speed(g),110.89,.03)
  g.press('KeyF')
  step(g,23)
  near(speed(g),302.83,.03)
  tap(g)
  step(g,19)
  near(speed(g),302.82,.03)
  step(g,1)
  near(g.twist,0)
  assert.equal(g.activeShape,'twist')
  step(g,6)
  near(g.twist*360,26.85)
  near(speed(g),350.21,.03)
  tap(g)
  step(g,76)
  near(g.twist,1)
  near(speed(g),350.16,.03)
  step(g,22)
  near(speed(g),280.12,.03)
  assert.equal(g.kicks,2)
})
test('12_04 frames 104–127, tuck entry then automatic opening',()=>{
  const g=start(half,'ArrowRight',58)
  step(g,2)
  g.press('KeyS')
  step(g,142)
  near(speed(g),441.28,.12)
  tap(g)
  step(g,2)
  g.release('KeyS')
  step(g,22)
  near(speed(g),353.01,.12)
  near(g.twist*360,17.9)
  assert.equal(g.kicks,1)
  step(g,66)
  near(speed(g),70.59,.12)
  assert.equal(g.activeShape,'open')
})
test('19_02 frames 89–93, twist redirects a pike opening with 75 ms left',()=>{
  const g=start({flip:.8,twist:.7},'ArrowRight')
  g.press('KeyD')
  step(g,20)
  near(speed(g),576,.25)
  g.release('KeyD')
  step(g,5)
  tap(g)
  step(g,14)
  assert.equal(g.activeShape,'pike')
  step(g,1)
  near(g.twist,0)
  assert.equal(g.activeShape,'twist')
  step(g,10)
  near(g.twist*360,54.85)
  near(speed(g),460.78,.25)
})
test('higher shapes spend three diminishing boosts, lower ones keep 80%, opening keeps 20%',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=start({},arrow)
    const unit=g.fullSpin*.9986*(arrow==='ArrowLeft'?1:-1)
    const change=(press,release,addition,scale=1)=>{
      if(release)g.release(release)
      if(press)g.press(press)
      const before=g.spin
      step(g,20)
      near(g.spin,before*Math.exp(-.0003*.1)*scale+unit*addition*Math.exp(-.0003*releaseTick))
    }
    step(g,1)
    change('KeyF',null,.9)
    change('KeyD',null,1.22*4/9)
    change(null,'KeyD',0,.8)
    change('KeyS',null,1.5/9)
    change(null,'KeyS',0,.8)
    change('KeyD',null,0)
    g.release('KeyF')
    change(null,'KeyD',0,.2)
    assert.equal(g.kicks,3)
  }
})
test('a coincident shape keeps the requested direction and a finished one cannot bank a boost',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight'])for(const ticks of [18,19,20,21]){
    const g=approach({},arrow)
    step(g,101)
    g.press('KeyF')
    step(g,ticks)
    assert.equal(g.spin,0)
    g.release(arrow)
    step(g,3)
    const sign=arrow==='ArrowLeft'?1:-1
    near(g.spin/g.fullSpin/.9986,sign*(ticks<20?1.9:1),.00002)
    assert.equal(g.kicks,ticks<20?1:0)
  }
})
test('a second tap cannot reverse a committed flip during bed contact',()=>{
  for(const arrow of ['ArrowLeft','ArrowRight']){
    const g=approach({},arrow)
    stepOnBed(g,8)
    g.release(arrow)
    const request=g.armed
    const opposite=arrow==='ArrowLeft'?'ArrowRight':'ArrowLeft'
    g.press(opposite)
    stepOnBed(g,2)
    g.release(opposite)
    assert.equal(g.armed,request)
    while(g.phase==='bed')g.step()
    assert.equal(Math.sign(g.spin),arrow==='ArrowLeft'?1:-1)
  }
  function stepOnBed(g,n){
    for(let i=0;i<n;i++)g.step()
    assert.equal(g.phase,'bed')
  }
})
test('a partial release on the bed queues one flip and contact clears the budget',()=>{
  const g=approach()
  g.step()
  assert.equal(g.charge,0)
  for(let i=0;i<8;i++)g.step()
  g.release('ArrowLeft')
  near(g.armed,.08)
  while(g.phase==='bed')g.step()
  assert.equal(g.flipped,true)
  near(g.spin,.08*g.fullSpin*.9986)
  g.press('ArrowRight')
  step(g,15)
  g.release('ArrowRight')
  assert.ok(g.spin>0)
  while(g.phase==='air')g.step()
  assert.equal(g.phase,'bed')
  assert.equal(g.flipped,false)
  assert.equal(g.kicks,0)
})
test('twists do not start a flip and late taps are accepted even if they cause a miss',()=>{
  const g=approach()
  step(g,48)
  tap(g)
  step(g,110)
  assert.equal(g.spin,0)
  assert.equal(g.twist,.5)
  assert.equal(g.kicks,0)
  while(g.duration-g.t>.15)g.step()
  g.release('ArrowLeft')
  tap(g)
  while(g.phase==='air')g.step()
  assert.equal(g.phase,'miss')
  assert.equal(g.lastLanding.reason,'Twist unfinished')
})

test('a twist still preparing at contact waits for the next takeoff',()=>{
  const g=new TimedFlight({twist:1},meter)
  g.press('Space')
  while(!g.count)g.step()
  while(g.duration-g.t>.04)g.step()
  tap(g)
  assert.ok(g.preparing)
  while(g.phase==='air')g.step()
  assert.equal(g.lastLanding.ok,true)
  assert.equal(g.lastLanding.twist,0)
  assert.equal(g.twistQueued,1)
  while(g.phase==='bed')g.step()
  while(g.phase==='air')g.step()
  assert.equal(g.lastLanding.ok,true)
  assert.equal(g.lastLanding.twist,.5)
  assert.equal(g.twistQueued,0)
})

test('a late mixed twist queue survives the extra approach to a back drop',()=>{
  const g=new TimedFlight({twist:1},meter)
  g.press('Space')
  while(!g.count)g.step()
  while(g.duration-g.t>.04)g.step()
  g.angle=Math.PI/2
  g.press('ArrowUp',.25)
  g.release('ArrowUp')
  tap(g)
  while(g.phase==='air'&&!g.approach)g.step()
  assert.equal(g.approach?.surface,'back')
  assert.deepEqual(g.queuedTwists,[.25,.5])
  while(g.phase==='air')g.step()
  assert.equal(g.lastLanding.ok,true)
  assert.equal(g.lastLanding.to,'back')
  assert.equal(g.lastLanding.twist,0)
  assert.deepEqual(g.queuedTwists,[.25,.5])
})

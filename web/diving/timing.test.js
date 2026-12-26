import assert from 'node:assert/strict'
import test from 'node:test'
import {poses} from '../flight.js'
import {inputClock} from '../input-clock.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {PracticeDive,example,frame} from './replay.js'
import {aiming,canTimePress,leanPeriod,liftOffset,normalAngle,perfect,starts} from './takeoff.js'
import {aimMeter,liftMeter,openingMeter} from './timing.js'
import {plantTime,hurdleTime} from './hurdle.js'
import {divingMeter} from './twist.js'
import {lock} from './test-input.js'

const meter = divingMeter()
const clips = session(poses,await savedClips()).clips

function atLift(height=10, key='ArrowRight') {
  const dive = new PracticeDive({height, speed:1},meter,clips)
  if (key) dive.press(key)
  lock(dive)
  dive.advance(-liftOffset(dive))
  return dive
}

function takeoff() {
  const dive = atLift()
  dive.press('Space')
  dive.release('Space')
  while (!dive.count && dive.t<1) dive.step()
  assert.equal(dive.phase,'air')
  return dive
}

function inBand(mark) {
  assert.ok(mark.position >= -1e-9 && mark.position <= 1+1e-9)
  assert.ok(mark.left < .5 && .5 < mark.right)
  // The target is unlit on the way up from the plant to the apex.
  return !mark.rising && mark.left <= mark.position && mark.position <= mark.right
}

test('one centre line marks the plant or platform angle and the bottom of the dip', () => {
  for (const start of starts) {
    const g = new PracticeDive(start,meter,clips)
    g.press('Space')
    g.release('Space')
    const target = normalAngle(start)
    const duration = start.spring ? plantTime : 2*leanPeriod
    for (let i=0;i<duration/g.stepSize;i++) {
      const mark = aimMeter(g)
      assert.equal(mark.inside,Math.abs(g.takeoffAngle-target)<=3)
      // The lower endpoint rounds in and the upper one rounds out.
      if (Math.abs(mark.position-mark.right)>1e-9) assert.equal(inBand(mark),mark.inside)
      g.step()
    }
    g.press('Space')
    g.release('Space')
    let previous = liftMeter(g), samples = 0
    while (!g.count && g.total<10) {
      const mark = liftMeter(g)
      const movement = mark.position-previous.position
      assert.ok(previous.forward ? movement >= -1e-9 : movement <= 1e-9)
      assert.equal(inBand(mark),mark.inside)
      if (mark.inside) samples++
      previous = mark
      g.step()
    }
    assert.equal(g.phase,'air')
    assert.ok(Math.abs(samples*g.stepSize-2*perfect)<=g.stepSize+1e-9)
  }
})

test('the walk, third footfall and deepest bounce are evenly spaced beats on both springboards', () => {
  for (const height of [1,3]) {
    const g = new PracticeDive({height,speed:1},meter,clips)
    g.press('Space')
    g.release('Space')
    let previous = 0, green = 0
    while (g.t < plantTime-1e-9) {
      const mark = aimMeter(g)
      assert.ok(mark.position >= previous)
      assert.equal(inBand(mark),mark.inside)
      if (mark.inside) green++
      previous = mark.position
      g.step()
    }
    assert.ok(green >= 12)
    assert.ok(Math.abs(aimMeter(g).position-.5)<1e-9)
    g.press('Space')
    g.release('Space')
    assert.ok(Math.abs(liftMeter(g).position-.5)<1e-9)
    assert.ok(Math.abs(liftOffset(g)+plantTime)<g.stepSize)
    g.advance(plantTime)
    assert.ok(liftMeter(g).inside)
    g.press('Space')
    assert.equal(g.lift.power,1)
  }
})

test('the rising pass after an early plant never signals Lift', () => {
  const g = new PracticeDive({height:3,speed:1},meter,clips)
  lock(g,12)
  let passed = false
  while (g.phase === 'walk' || g.phase === 'hurdle' && g.t < hurdleTime/2) {
    const mark = liftMeter(g)
    if (mark.left < mark.position && mark.position < mark.right) passed = true
    assert.ok(mark.rising && !mark.inside && !mark.incoming)
    g.step()
  }
  assert.ok(passed)
  assert.ok(Math.abs(liftMeter(g).position-1)<1e-9)
})

test('amber precedes both swings, lift and opening at practice speed without moving green', () => {
  for (const height of [3,10]) {
    const frames = example(height,meter,clips,true)
    const aim = example(height,meter,clips).filter(aiming)
    const dip = frames.filter(s => s.phase === 'push' || s.phase === 'load')
    const hold = frames.filter(s => s.forecast)
    for (const speed of [1,.75,.5,.25,.25*.25]) {
      function check(samples, read, passes) {
        let amber = 0, green = false, count = 0
        for (const s of samples) {
          const mark = read(s,speed)
          assert.equal(mark.inside,read(s,1).inside)
          if (mark.inside && !green) {
            count++
            // Allow one 5 ms tick for the first visible warning.
            assert.ok(amber*5 >= 90*speed-5, height+' m at '+speed+'×')
          }
          green = mark.inside
          amber = !green && mark.incoming ? amber+1 : 0
        }
        assert.equal(count,passes)
      }
      check(aim,aimMeter,height===3 ? 1 : 2)
      check(dip,liftMeter,1)
      check(hold,(s,rate) => openingMeter(s.forecast,false,rate),1)
    }
  }
})

test('the first full-power hold offers a readable 2½ from every height', () => {
  for (const {height} of starts) {
    const g = atLift(height)
    g.press('Space')
    g.advance(5)
    const passes = []
    let previous
    for (const s of g.replay()) {
      if (!s.forecast) continue
      const mark = openingMeter(s.forecast)
      if (!mark) continue
      assert.equal(inBand(mark),mark.inside)
      if (mark.target === 900 && previous != null) assert.ok(mark.position >= previous)
      previous = mark.position
      if (passes.at(-1)?.target !== mark.target) {
        assert.ok(mark.until >= .14)
        passes.push(mark)
      }
    }
    assert.equal(passes[0].target,900)
    assert.equal(passes.at(-1).another,false)
    assert.equal(g.impact.message,'Still folded')
    if (height===3) assert.deepEqual(passes.map(p=>p.target),[900,1260,1620])
  }
})

test('the introductory replay holds Lift to a real 2½ on all five starts', () => {
  for (const {height} of starts) {
    const frames = example(height,meter,clips,true)
    const last = frames.at(-1)
    assert.equal(last.impact.target,900)
    assert.equal(last.impact.message,'Rip entry')
    assert.equal(last.lift.power,1)
    assert.equal(frames[0].phase,'ready')
    assert.ok(frames[0].keys.has('ArrowRight'))
    const approach = frames.find(aiming)
    assert.equal(approach.armed,-1)
    assert.equal(approach.keys.size,0)
    if (last.start.spring) assert.ok(Math.abs(last.lockTime-plantTime)<1e-9)
    else assert.ok(last.lockTime < leanPeriod/2)
    assert.ok(frames.some(s => s.liftTuck && s.keys.has('Space')))
    assert.ok(frames.every(s => [...s.keys].every(k => k==='Space' || k==='ArrowRight')))
    const marker = openingMeter(last.opened,true)
    assert.equal(marker.target,last.impact.target)
    assert.ok(marker.inside)
  }
})

test('holding too long remembers the last reachable pass until a new shape or twist takes over', () => {
  for (const [height,last] of [[3,1620],[7.5,1260]]) {
    const g = atLift(height)
    g.press('Space')
    g.advance(5)
    assert.equal(g.impact.message,'Still folded')
    assert.equal(g.lastPass,last)
    assert.equal(g.opened,null)
    const air = g.replay().filter(s => s.phase === 'air')
    assert.equal(air[0].lastPass,null)
    assert.ok(air.at(-1).t - air.find(s => s.lastPass).t > .2)
    assert.equal(air.at(-1).lastPass,last)
  }
  const held = atLift(7.5)
  held.press('Space')
  held.advance(held.loadTime-held.bottomTime+1.6)
  assert.equal(held.forecast,undefined)
  held.release('ArrowRight')
  assert.equal(held.lastPass,1260)
  for (const key of ['KeyD','ArrowUp']) {
    const g = atLift(7.5)
    g.press('Space')
    while (!g.lastPass && !g.ended) g.step()
    assert.equal(g.phase,'air')
    g.press(key)
    assert.equal(g.lastPass,null)
  }
})

test('both edges of each 3 m opening lead to the advertised hands-first entry', () => {
  const held = atLift(3)
  held.press('Space')
  held.advance(5)
  const passes = new Map()
  for (const s of held.replay()) {
    const mark = s.forecast && openingMeter(s.forecast)
    if (!mark?.inside) continue
    if (!passes.has(mark.target)) passes.set(mark.target,[])
    passes.get(mark.target).push(s.t)
  }
  assert.deepEqual([...passes.keys()],[900,1260,1620])
  for (const [target,times] of passes) {
    assert.ok(times.length >= 7)
    for (const t of [times[0],times.at(-1)]) {
      const g = atLift(3)
      g.press('Space')
      while (!g.count) g.step()
      g.advance(t)
      const before = openingMeter(frame(g).forecast)
      g.release('Space')
      assert.deepEqual(openingMeter(g.opened,true),before)
      g.advance(3)
      assert.ok(g.impact.ok && g.impact.part==='hand')
      assert.equal(g.impact.target,target)
    }
  }
})

test('the cue waits for a settled shape, drops during a twist and reappears after it', () => {
  const g = takeoff()
  g.press('KeyD')
  g.advance(.1)
  assert.equal(frame(g).forecast,undefined)
  g.advance(.2)
  assert.equal(frame(g).forecast.shape,'pike')
  g.press('ArrowUp')
  g.release('ArrowUp')
  assert.equal(frame(g).forecast,undefined)
  g.advance(.55)
  const s = frame(g)
  assert.equal(s.twist,.5)
  assert.equal(s.forecast.shape,'pike')
  g.release('KeyD')
  assert.ok(g.opened)
  g.press('KeyA')
  assert.equal(g.opened,null)
  assert.equal(frame(g).forecast,undefined)
})

test('early and late openings refer back to the closest pass and leave the miss untouched', () => {
  for (const [t,sign,target] of [[.45,1,900],[.62,-1,900],[.95,1,1260],[1.15,-1,1260]]) {
    const g = takeoff()
    g.press('KeyS')
    g.advance(t)
    g.release('KeyS')
    g.advance(3)
    assert.ok(!g.impact.ok)
    const mark = openingMeter(g.opened,true)
    assert.equal(mark.target,target)
    assert.equal(Math.sign(mark.until),sign)
    assert.equal(mark.inside,false)
    const retry = takeoff()
    retry.press('KeyS')
    retry.advance(t+mark.until)
    retry.release('KeyS')
    retry.advance(3)
    assert.equal(retry.impact.target,target)
    assert.equal(retry.impact.message,'Rip entry')
  }
})

test('holding Lift and releasing to open is the same dive as a tap and a manual tuck', () => {
  for (const [height,at] of [[1,.55],[3,1.435],[5,.695],[7.5,.605],[10,.53]]) {
    const hold = atLift(height), tap = atLift(height)
    for (const g of [hold,tap]) {
      g.press('Space')
      if (g === tap) {
        g.release('Space')
        g.press('KeyS')
      }
      g.advance(g.loadTime-g.bottomTime+at)
      assert.equal(g.liftTuck,g === hold)
      assert.equal(g.heldShape,'tuck')
      g.release(g === hold ? 'Space' : 'KeyS')
      g.advance(3)
      assert.equal(g.impact.message,'Rip entry')
    }
    assert.deepEqual(hold.impact,tap.impact)
  }
})

test('the result retains the actual final charge for coaching, even when held to toe-off', () => {
  for (const release of [true,false]) {
    const g = atLift(5)
    if (release) g.release('ArrowRight')
    g.press('Space')
    g.release('Space')
    g.advance(4)
    assert.equal(frame(g).takeoffCharge,1)
    assert.equal(g.impact.shape,'Straight')
    g.reset()
    assert.equal(frame(g).takeoffCharge,0)
  }
  const g = atLift(5)
  g.release('ArrowRight')
  g.press('ArrowLeft')
  g.advance(.15)
  g.release('ArrowLeft')
  const partial = Math.abs(g.armed)
  assert.ok(partial > 0 && partial < 1)
  g.advance(4)
  assert.equal(frame(g).takeoffCharge,partial)
})

test('a shape takes priority even when the player is still holding Lift', () => {
  for (const before of [true,false]) {
    const g = atLift()
    if (before) g.press('KeyD')
    g.press('Space')
    g.advance(.65)
    if (!before) {
      assert.ok(g.liftTuck)
      g.press('KeyD')
    }
    assert.equal(g.heldShape,'pike')
    assert.equal(g.liftTuck,false)
    g.release('KeyD')
    assert.equal(g.heldShape,undefined)
    g.advance(.24)
    assert.equal(g.action,'straight')
    assert.ok(g.keys.has('Space'))
  }
})

test('a quick late tap, a held Lock and a jump without rotation never supply a tuck', () => {
  const late = atLift()
  late.advance(late.loadTime-late.bottomTime-.03)
  late.press('Space')
  late.advance(.08)
  late.release('Space')
  const locked = new PracticeDive({height:3, speed:1},meter,clips)
  locked.press('ArrowLeft')
  lock(locked,23,true)
  const neutral = atLift(10,null)
  neutral.press('Space')
  for (const g of [late,locked,neutral]) {
    g.advance(7)
    assert.ok(g.replay().every(s => !s.liftTuck))
    assert.equal(g.impact.shape,'Straight')
  }
  assert.equal(locked.lift,null)
  assert.equal(neutral.impact.roll,0)
})

test('a tap up delivered after toe-off still opens before the first airborne tick', () => {
  const g = atLift(3)
  const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
  clock.hold(g,'Space',true,0)
  clock.at(140)
  clock.at(310)
  assert.ok(g.liftTuck)
  clock.hold(g,'Space',false,90)
  assert.equal(g.liftTuck,false)
  assert.ok(g.replay().every(s => !s.liftTuck))
  assert.equal(g.lift.power,1)
})

test('a manual fold between a quick lift tap and toe-off survives delayed delivery', () => {
  const play = delayed => {
    const g = atLift()
    g.release('ArrowRight')
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    clock.hold(g,'Space',true,0)
    clock.hold(g,'Space',false,70)
    clock.at(200)
    if (!delayed) clock.hold(g,'KeyS',true,255)
    clock.at(310)
    clock.at(410)
    if (delayed) clock.hold(g,'KeyS',true,255)
    clock.hold(g,'KeyS',false,825)
    g.advance(3)
    return g
  }
  const original = play(false)
  assert.equal(original.impact.score,10)
  const delayed = play(true)
  assert.equal(delayed.impact.roll,original.impact.roll)
  assert.deepEqual(delayed.replay(),original.replay())
})

test('delayed direction changes use the last grounded charge and a twist still starts on its own tick', () => {
  function play(delay,when) {
    const g = atLift()
    g.release('ArrowRight')
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    clock.hold(g,'Space',true,0)
    clock.hold(g,'Space',false,60)
    let cursor = 64
    function before(at) {
      for (;cursor<at+delay;cursor+=16) clock.at(cursor)
    }
    // Toe-off is at 295 ms. Both sides of the boundary can arrive in air.
    before(when)
    clock.hold(g,'ArrowLeft',true,when)
    before(when+55)
    clock.hold(g,'ArrowLeft',false,when+55)
    before(449)
    clock.twist(g,449,.5)
    clock.hold(g,'ArrowUp',false,490)
    g.advance(4)
    return g
  }
  for (const when of [210,310]) {
    const expected = play(0,when)
    assert.equal(expected.impact.direction,when<295 ? 'Back' : 'Forward')
    assert.equal(expected.impact.twist,.5)
    assert.deepEqual(play(244,when).replay(),expected.replay())
  }
})

test('delivering an opening late gives the same 2½ and replay as releasing on time', () => {
  const play = delay => {
    const g = takeoff()
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    clock.at(0)
    g.press('KeyS')
    for (let t=16;t<530+delay;t+=16) clock.at(t)
    clock.hold(g,'KeyS',false,530)
    clock.at(820)
    g.advance(3)
    return g
  }
  const expected = play(0)
  assert.equal(expected.impact.score,10)
  assert.equal(expected.impact.target,900)
  for (const late of [48,128,240]) {
    const delivered = play(late)
    assert.deepEqual(delivered.impact,expected.impact)
    assert.deepEqual(delivered.replay(),expected.replay())
  }
})

test('a late airborne release can bring the hands to water sooner, before the score is shown', () => {
  function play(key,delay) {
    const g = atLift(5)
    g.advance(.12)
    g.press('Space')
    if (key !== 'Space') {
      g.release('Space')
      g.press(key)
    }
    while (!g.count) g.step()
    g.advance(1.19)
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    clock.at(0)
    clock.at(60)
    if (delay) {
      clock.at(80+delay)
      // The folded body reaches water later than the extended hands.
      assert.equal(g.phase,delay===255 ? 'water' : 'air')
    }
    clock.hold(g,key,false,80)
    clock.at(360)
    assert.ok(g.impact.ok)
    assert.equal(g.impact.target,1260)
    assert.equal(g.lastLanding,null)
    clock.at(1000)
    assert.equal(g.lastLanding,g.impact)
    return g.replay()
  }
  for (const key of ['Space','KeyS']) {
    const frames = play(key,0)
    for (const lag of [205,255]) assert.deepEqual(play(key,lag),frames)
  }
})

test('a release made after water contact cannot change the entry or the displayed score', () => {
  const g = atLift(5)
  g.press('Space')
  while (!g.count) g.step()
  g.advance(1.4)
  const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
  clock.at(0)
  clock.at(350)
  assert.equal(g.impact.message,'Still folded')
  const original = g.impact
  clock.hold(g,'Space',false,330)
  assert.deepEqual(g.impact,original)
  clock.at(1000)
  const published = g.lastLanding
  assert.deepEqual(published,original)
  clock.hold(g,'Space',false,140)
  assert.equal(g.lastLanding,published)
  assert.equal(g.impact,published)
})

test('a delayed slide and a twist retain their order without a gap between holds', () => {
  function play(late) {
    const g = takeoff()
    const clock = inputClock(dt => g.advance(dt),() => g,canTimePress)
    clock.hold(g,'KeyS',true,0)
    clock.at(300)
    if (late) clock.at(520)
    clock.hold(g,'KeyS',false,350)
    clock.hold(g,'KeyD',true,350)
    clock.twist(g,465,.5)
    clock.at(550)
    clock.release(g,'ArrowUp',560)
    clock.hold(g,'KeyD',false,915)
    g.advance(3)
    return g.replay()
  }
  const expected = play(false)
  assert.ok(expected.some(s => s.twist === .5))
  assert.deepEqual(play(true),expected)
})

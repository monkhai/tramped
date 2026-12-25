import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {poses} from '../flight.js'
import {walkTime, hurdleTime} from './hurdle.js'
import {divingMeter} from './twist.js'
import {PracticeDive} from './replay.js'
import {lock} from './test-input.js'

const meter = divingMeter()
const clips = session(poses, await savedClips()).clips

function launch(arrow) {
  const g = new PracticeDive({height:3, speed:1}, meter, clips)
  lock(g)
  if (arrow) g.press(arrow)
  g.advance(walkTime+hurdleTime+g.bottomTime)
  if (arrow) {
    assert.equal(g.charge, 1)
    g.release(arrow)
  }
  g.press('Space')
  g.release('Space')
  assert.equal(g.lift?.power, 1)
  while (g.phase !== 'air' && g.total-g.lockTime < 3) g.step()
  assert.equal(g.phase, 'air')
  return g
}

function finish(g) {
  while (!g.impact && g.t < 4) g.step()
  assert.ok(g.impact, 'The diver should reach the water')
  return g.impact
}

test('a fully charged 3 m tuck has a playable opening window for a forward 4½', () => {
  for (const ms of [1425,1430,1435,1440,1445]) {
    const g = launch('ArrowRight')
    g.press('KeyS')
    g.advance(ms/1000)
    const speed = Math.abs(g.rotation)*180/Math.PI
    assert.ok(speed > 1000 && speed < 1140)
    g.release('KeyS')
    const hit = finish(g)
    assert.ok(hit.ok && hit.part === 'hand', ms+' ms: '+hit.message)
    assert.equal(hit.direction,'Forward')
    assert.equal(hit.target,4.5*360)
    assert.ok(g.pose.shoulder >= 170 && g.pose.hip < 10 && g.pose.knee < 10)
  }
})

test('a 3 m back 2½ with 1½ twists can open at 1.08 s and reach the water hands first', () => {
  const g = launch('ArrowLeft')
  g.press('KeyD')
  g.step()
  for (let tap=0; tap<3; tap++) {
    g.press('ArrowUp')
    g.advance(.03)
    g.release('ArrowUp')
    g.advance(.07)
  }
  g.advance(.73-g.t)
  assert.equal(g.twist,1.5)
  assert.ok(g.pose.hip > 95 && g.pose.knee < 10)
  g.advance(1.08-g.t)
  g.release('KeyD')
  const hit = finish(g)
  assert.equal(hit.direction,'Back')
  assert.equal(hit.shape,'Pike')
  assert.ok(hit.ok && hit.part === 'hand' && Math.abs(hit.roll-900) < 5)
})

test('an uncharged straight jump with a perfect 3 m lift never rotates', () => {
  const g = launch()
  const hit = finish(g)
  assert.ok(g.replay().every(f => f.angle === 0))
  assert.equal(hit.roll, 0)
  assert.equal(hit.message, 'Feet first')
})

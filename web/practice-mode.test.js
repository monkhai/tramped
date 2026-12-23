import assert from 'node:assert/strict'
import test from 'node:test'
import {createPracticeFlight} from './practice-mode.js'
import {springDefaults} from './spring-flight.js'

test('every Free Play run starts with the existing High Bounce settings',()=>{
  const expected={
    ...springDefaults,jump:1,flip:1,twist:1,unload:true,recover:true,progressive:true
  }
  const game=createPracticeFlight(()=>1)
  assert.equal(game.releaseTiming,true)
  assert.deepEqual(game.settings,expected)

  game.settings.speed*=.5
  assert.deepEqual(createPracticeFlight(()=>1).settings,expected)
})

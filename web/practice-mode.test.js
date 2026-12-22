import assert from 'node:assert/strict'
import test from 'node:test'
import {practiceMode} from './practice-mode.js'
import {releaseDefaults} from './release-flight.js'
import {springDefaults,maxStats} from './spring-flight.js'

const mode=search=>practiceMode(new URLSearchParams(search))

test('Free Play starts with the tuned High Bounce preset and restores all three powers',()=>{
  const tuned=mode('?start=1&feel=spring&bed=return&stats=max')
  assert.deepEqual(tuned.settings,{...springDefaults,...maxStats})
  assert.ok(tuned.spring&&tuned.unload&&tuned.recover&&tuned.progressive)
  for(const query of ['', '?start=1', '?utm_source=share']){
    const game=mode(query)
    assert.deepEqual(game,tuned)
    game.settings.jump=.25
    assert.deepEqual(game.defaults,tuned.settings)
  }
})

test('explicit practice links still select their own bed and athlete settings',()=>{
  const release=mode('?start=1&feel=release')
  assert.equal(release.spring,false)
  assert.deepEqual(release.settings,releaseDefaults)
  assert.equal(mode('?feel=fast').trial,true)
  assert.equal(mode('?feel=timed').timed,true)
  const spring=mode('?feel=spring')
  assert.equal(spring.unload,false)
  assert.deepEqual(spring.settings,springDefaults)
  const early=mode('?feel=spring&bed=unload&stats=max')
  assert.ok(early.unload&&!early.recover)
  assert.deepEqual(early.settings,{...springDefaults,...maxStats})
  const previous=mode('?feel=spring&bed=return&stats=max&lift=previous')
  assert.ok(previous.recover&&!previous.progressive)
  assert.deepEqual(mode('?feel=spring&bed=return').settings,springDefaults)
})

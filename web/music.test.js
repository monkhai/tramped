import assert from 'node:assert/strict'
import test from 'node:test'
import {compose} from './music/score.js'
import {arrangement} from './music/player.js'
import {Score} from './score.js'
import {SpringFlight} from './spring-flight.js'
import {strongHeightRun} from './spring-demo.js'

test('music parts loop on whole bars with headroom even when all peaks coincide',()=>{
  for(const seed of [0,148,0xffffffff]){
    const {rate,beat,parts}=compose(seed)
    assert.equal(parts.length,4)
    assert.ok(parts.reduce((total,p)=>total+p.byteLength,0)<8*1024*1024)
    let fullScale=0
    for(const part of parts){
      assert.equal(part.length%(rate*beat*4),0)
      assert.ok(Math.abs(part[0]-part.at(-1))<.01,'discontinuity across the loop')
      let peak=0,power=0
      for(const sample of part){
        peak=Math.max(peak,Math.abs(sample))
        power+=sample*sample
      }
      assert.ok(Math.sqrt(power/part.length)>.01,'silent or invalid part')
      fullScale+=peak
    }
    assert.ok(fullScale<1,'summed peak '+fullScale)
  }
})

test('a seed reproduces a performance and a new seed varies the melody',()=>{
  const {parts}=compose(148)
  assert.deepEqual(parts,compose(148).parts)
  assert.notDeepEqual(parts[3],compose(149).parts[3])
})

test('the Height run adds bass, drums and melody on confirmed landings, including linked twists',()=>{
  const game=new SpringFlight(strongHeightRun.settings,()=>1)
  const board=new Score({demo:true,storage:null})
  const run={game,board,example:strongHeightRun}
  const changes=[arrangement(run)]
  game.advance(strongHeightRun.seconds/game.timeScale,s=>{
    strongHeightRun.input(s)
    if(board.land(s.lastLanding))changes.push(arrangement(run))
    if(s.pendingLanding)assert.deepEqual(arrangement(run),changes.at(-1))
  })
  assert.deepEqual(changes,[
    [1,0,0,0],[1,1,0,0],[1,1,.55,0],[1,1,1,0],[1,1,1,0],[1,1,1,0],
    [1,1,1,.72],[1,1,1,1],[1,1,1,1]
  ])
})

test('waiting, coasting to rest, missing and running out of time are quiet',()=>{
  const game=new SpringFlight(strongHeightRun.settings,()=>1)
  const board=new Score({minutes:1,storage:null})
  const run={game,board}
  assert.equal(arrangement(run),null)
  game.press('Space')
  assert.deepEqual(arrangement(run),[1,0,0,0])
  game.release('Space')
  game.advance(18/game.timeScale)
  assert.ok(game.lastLanding.peak<.35)
  assert.equal(arrangement(run),null)
  game.press('Space')
  assert.deepEqual(arrangement(run),[1,0,0,0])
  game.phase='miss'
  assert.equal(arrangement(run),null)
  game.reset()
  game.press('Space')
  board.advance(60)
  assert.equal(arrangement(run),null)
})

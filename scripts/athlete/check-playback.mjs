// Run both builds on their own measuring rigs, outside the renderer.
import {pikeReview} from './pike-review.js'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {gameRoot} from './game-root.mjs'
import {pathToFileURL} from 'node:url'

const before=process.argv[2]
if(!before)throw Error('Pass the root of the earlier Tramped checkout')

async function runs(root){
  const dir=gameRoot(root)
  const load=file=>import(pathToFileURL(resolve(dir,file)))
  const {SpringFlight,springDefaults,maxStats}=await load('spring-flight.js')
  const {bodyMeter}=await load('flight.js')
  const {strongTripleTuck,strongHeightRun,seatDrop,twistDemo}=await load('spring-demo.js')
  const twist=twistDemo({...springDefaults,...maxStats,progressive:true,recover:true,unload:true})
  const measure=bodyMeter()
  const pike={...pikeReview,settings:strongTripleTuck.settings}
  return [strongTripleTuck,twist,seatDrop,strongHeightRun,pike].map(d=>[new SpringFlight(d.settings,measure),d])
}

const fields=['phase','stage','support','count','t','total','x','h','airY','vx','v','takeoffSpeed',
  'angle','twist','yaw','contactX','peak','lastTurn','puckWeight','flipped','openNow']
const earlier=await runs(before),current=await runs('.')
let total=0
for(const [k,[game,demo]] of current.entries()){
  const [old,reference]=earlier[k]
  assert.equal(demo.seconds,reference.seconds)
  const ticks=Math.round(200*demo.seconds)
  let peak=0,contacts=0
  for(let i=0;i<ticks;i++){
    reference.input(old)
    demo.input(game)
    const prev=game.phase
    old.step()
    game.step()
    const at=demo.label+' at tick '+i
    for(const key of fields)assert.equal(old[key],game[key],at+' / '+key)
    assert.deepEqual(old.pose,game.pose,at+' / pose')
    assert.deepEqual(old.lastLanding,game.lastLanding,at+' / landing')
    assert.deepEqual(old.surface.heights,game.surface.heights,at+' / bed')
    if(prev!=='bed'&&game.phase==='bed')contacts++
    peak=Math.max(peak,game.h)
  }
  console.log(demo.label,ticks,'matching steps,',contacts,'contacts, peak',peak.toFixed(3),'m')
  total+=ticks
}
console.log(total,'matching steps at 200 Hz')

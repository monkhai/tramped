// Headless inputs for the Release controller. Times in simulated ms.
// Nothing in Free Play imports this diagnostic or its saved output.
import {ReleaseFlight,releaseTick} from './release-flight.js'
import {Score} from './score.js'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const round=n=>+n.toFixed(4)
const ms=t=>Math.round(t*1000)
function until(f,test){
  for(let i=0;i<12000;i++){
    if(test(f))return
    assert.notEqual(f.phase,'miss',f.notice)
    f.step()
  }
  throw Error('No progress')
}
const tap=f=>{f.press('ArrowUp');f.release('ArrowUp')}
function launch(n,settings){
  const f=new ReleaseFlight(settings,()=>1)
  f.press('Space')
  until(f,s=>s.phase==='air'&&s.count===n)
  return f
}
// Start with the same athlete at takeoff every time. Move the first
// twist tap one tick at a time. For a full, add the second after 100 ms.
function probe(n,settings,shape,halves){
  const f=launch(n,settings)
  const plain=launch(n,settings)
  until(plain,s=>s.phase==='bed')
  if(shape==='puck')f.press('KeyS')
  const peaks=[],failed=[],gaps=[]
  let firstRejected=false,accepted=0,taps=0,latest=null
  for(let i=0;f.phase==='air';i++){
    const g=Object.assign(Object.create(ReleaseFlight.prototype),f,
      {keys:new Set(f.keys),turns:[],curve:f.curve&&{...f.curve}})
    taps++
    tap(g)
    g.release('KeyS')
    if(halves===2&&g.turns.length){
      for(let j=0;j<20;j++)g.step()
      tap(g)
    }
    if(g.twistGoal!==halves/2){firstRejected=true;f.step();continue}
    if(firstRejected)gaps.push(i*5)
    latest=i*5
    accepted++
    until(g,s=>s.phase!=='air')
    if(!g.lastLanding.ok)failed.push([latest,g.lastLanding.reason])
    else{
      assert.equal(g.lastLanding.twist,halves/2)
      assert.equal(g.lastLanding.twistShape,shape)
      peaks.push(g.peak)
    }
    f.step()
  }
  return {jump:n,twist:settings.twist??.2,shape,halves,taps,accepted,latest,failed,gaps,
    nextHeightError:peaks.length?round(Math.max(...peaks.map(h=>Math.abs(h-plain.peak)))):null}
}
export function sequence(skip=false,plain=false){
  const f=launch(1,{}),board=new Score({storage:null}),rows=[]
  for(let n=1;n<=9;n++){
    const row={n,peak:round(f.peak),flightMs:ms(f.duration),taps:[]}
    while(f.phase==='air'){
      const t=ms(f.t)
      if(!plain&&n>=5&&n<=7&&(t===75||n===6&&t===245)){
        tap(f)
        row.taps.push(t)
      }
      if(skip&&n===5&&f.duration-f.t<=.25)f.release('Space')
      if(skip&&n===6&&t===185)f.press('Space')
      f.step()
    }
    const l=f.lastLanding
    assert.ok(l.ok,l.reason)
    const {difficulty}=board.land(l)
    rows.push({...row,turned:360*l.twist,nextContactPowered:f.powered,
      contactMs:ms(f.duration),difficulty,linked:board.chain,score:board.score})
    until(f,s=>s.phase==='air')
  }
  return rows
}
function twistRate(twist,shape){
  const f=launch(6,{twist})
  if(shape==='puck')f.press('KeyS')
  tap(f)
  f.release('KeyS')
  const prep=f.turns[0].start,half=f.turns[0].cruise
  until(f,s=>s.t>=.1-1e-9)
  tap(f)
  const h=[],speed=f.timeScale
  while(f.phase==='air'){
    if(f.twist>1e-8&&f.twist<1)h.push([ms(f.t),round(f.twist*360)])
    f.step()
  }
  assert.ok(f.lastLanding.ok&&f.lastLanding.twist===1)
  return {twist,shape,rate:round(180/half),prepMs:ms(prep),firstPositiveMs:h[0][0],
    halfMs:ms(prep+half),fullMs:ms(prep+half*2),halfWallMs:ms((prep+half)/speed),
    fullWallMs:ms((prep+half*2)/speed)}
}
export function study(){
  const checks=[],rates=[]
  for(const twist of [.1,.2,.5,1]){
    for(const shape of ['straight','puck']){
      rates.push(twistRate(twist,shape))
      for(const n of [1,3,6,10])for(const halves of [1,2])
        checks.push(probe(n,{twist},shape,halves))
    }
  }
  return {tickMs:ms(releaseTick),rates,plain:sequence(false,true),linked:sequence(),skip:sequence(true),
    scope:'Each potential first tap from launch until touching the bed. Second tap after 100 ms for full. S is held before puck, released on the first tap. Launches from feet, Space down. No flips. Times in simulated ms except wall times at default speed.',
    totals:{tested:checks.reduce((s,r)=>s+r.taps,0),accepted:checks.reduce((s,r)=>s+r.accepted,0),
      missed:checks.reduce((s,r)=>s+r.failed.length,0),gaps:checks.reduce((s,r)=>s+r.gaps.length,0)},checks}
}
if(fileURLToPath(import.meta.url)===process.argv[1])console.log(JSON.stringify(study(),null,2))

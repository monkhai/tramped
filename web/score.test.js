import test from 'node:test'
import assert from 'node:assert/strict'
import {Score,formatDifficulty} from './score.js'
import {Flight,tick} from './flight.js'

const landing=(jump,data={})=>Object.freeze({
  jump,ok:true,reason:'',flip:0,twist:0,direction:'',shape:'straight',facing:'right',...data
})
function memory(){
  const entries=new Map()
  return {getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value)}
}

test('landings earn FIG difficulty in tenths from their actual rotation and shape',()=>{
  const cases=[
    [{},'Plain bounce',0],
    [{shape:'tuck'},'Tuck jump',1],
    [{shape:'pike'},'Pike jump',1],
    [{shape:'straddle'},'Straddle jump',1],
    [{to:'seat',shape:'pike'},'Feet to seat (pike)',1],
    [{from:'seat',shape:'tuck'},'Seat to feet (tuck)',0],
    [{twist:.25},'Quarter twist',0],
    [{twist:.5},'Half twist',1],
    [{twist:.75},'¾ twist',1],
    [{twist:.5,shape:'puck'},'Puck + half twist',1],
    [{direction:'back',flip:1,twist:.5,shape:'puck'},'Back puck + half twist',6],
    [{twist:1},'Full twist',2],
    [{twist:1.5},'1½ twists',3],
    [{direction:'front',flip:.995,shape:'tuck'},'Front tuck',5],
    [{direction:'back',flip:1.012,twist:.5},'Back layout + half twist',6],
    [{direction:'front',flip:2,twist:1,shape:'pike'},'Double front pike + full twist',14],
    [{ok:false,direction:'back',flip:1,shape:'tuck',twist:.5},'Missed landing',0]
  ]
  for(const [data,label,difficulty] of cases){
    const game=new Score({storage:null})
    assert.deepEqual(game.land(landing(1,data)),{label,difficulty})
    assert.equal(game.score,difficulty)
  }
})

test('difficulty matches examples from the FIG tables and applies strict twist thresholds',()=>{
  const cases=[
    [.25,0,0], [.25+Number.EPSILON,0,1], [.75,0,1], [.75+Number.EPSILON,0,2],
    [0,1,6,'pike'], [.5,1,6,'pike'], [0,2,11], [0,2,13,'straight'],
    [.5,2,11,'tuck','front'], [.5,2,13,'pike','front'],
    [2,2,15], [2,2,17,'straight'], [2.5,2,17],
    [3,3,32], [3,3,35,'straight'], [1,4,31], [1,4,35,'pike'],
    [.5,2.75,15,'tuck','back','back'], [0,3.75,21,'tuck','back','back'],
    [0,4.25,23,'tuck','back','front'], [0,5,0],
  ]
  for(const [twist,flip,expected,shape='tuck',direction='back',to='feet'] of cases){
    const event=landing(1,{twist,flip,shape:flip?shape:'straight',direction,to})
    const result=new Score({storage:null}).land(event)
    assert.equal(result.difficulty,expected,JSON.stringify(event))
  }
  assert.equal(formatDifficulty(0),'0.0')
  assert.equal(formatDifficulty(15),'1.5')
})

test('linked skill difficulty is counted once with no link bonus',()=>{
  const s=new Score({storage:null})
  const tuck=n=>landing(n,{shape:'tuck'})
  assert.equal(s.land(null),null)
  assert.equal(s.land(tuck(1)).difficulty,1)
  assert.equal(s.land(tuck(1)),null)
  assert.equal(s.land(tuck(2)).difficulty,1)
  assert.equal(s.land(landing(1)),null)
  assert.equal(s.land(tuck(3)).difficulty,1)
  assert.equal(s.chain,3)
  s.land(landing(4))
  assert.equal(s.chain,0)
  assert.equal(s.land(tuck(5)).difficulty,1)
  s.land(landing(6,{ok:false}))
  assert.equal(s.chain,0)
  assert.equal(s.score,4)
})

test('the live tally keeps ten skills and the session history keeps every landed skill',()=>{
  const s=new Score({storage:null})
  for(let jump=1;jump<=12;jump++)s.land(landing(jump,{twist:jump/2}))
  assert.deepEqual(s.recentSkills.map(item=>item.number),[3,4,5,6,7,8,9,10,11,12])
  assert.equal(s.recentSkills.at(-1).difficulty,12)
  const recent=s.recentSkills
  s.land(landing(13))
  s.land(landing(14,{ok:false}))
  assert.equal(s.recentSkills,recent)
  assert.equal(s.skillHistory.length,12)
  s.land(landing(15,{twist:.25}))
  assert.deepEqual(s.recentSkills.map(item=>item.number),[4,5,6,7,8,9,10,11,12,13])
  assert.deepEqual(s.recentSkills.at(-1),{label:'Quarter twist',difficulty:0,number:13})
  assert.deepEqual(s.skillHistory.map(item=>item.number),Array.from({length:13},(_,i)=>i+1))
  s.recenter()
  assert.deepEqual(s.recentSkills,[])
  s.land(landing(1,{shape:'pike'}))
  assert.deepEqual(s.recentSkills,[{label:'Pike jump',difficulty:1,number:1}])
  s.land(landing(2,{twist:.5}))
  assert.deepEqual(s.recentSkills.map(item=>item.number),[1,2])
  assert.equal(s.skillHistory.length,15)
  assert.deepEqual(s.skillHistory.slice(-3).map(item=>item.number),[13,1,2])
  s.reset()
  assert.deepEqual(s.recentSkills,[])
  assert.deepEqual(s.skillHistory,[])
})

test('a live half twist scores once at touchdown, followed by a plain bounce',()=>{
  const flight=new Flight({},()=>1)
  const s=new Score({storage:null})
  const awards=[]
  flight.press('Space')
  for(let i=0;i<1/tick&&!flight.count;i++)flight.step()
  assert.equal(flight.phase,'air')
  flight.press('ArrowUp')
  flight.release('ArrowUp')
  for(let i=0;i<4/tick&&awards.length<2;i++){
    flight.step()
    const event=s.land(flight.lastLanding)
    if(event)awards.push(event)
  }
  assert.deepEqual(awards,[{label:'Half twist',difficulty:1},{label:'Plain bounce',difficulty:0}])
  assert.equal(s.score,1)
})

test('recenter breaks a chain and accepts new jump numbers without extending the clock',()=>{
  const s=new Score({minutes:1,storage:null})
  s.advance(12.5)
  s.land(landing(6,{twist:.5}))
  s.recenter()
  assert.equal(s.last,null)
  assert.equal(s.chain,0)
  assert.equal(s.score,1)
  assert.equal(s.best,1)
  assert.equal(s.remaining,47.5)
  assert.equal(s.land(landing(1,{twist:.5})).difficulty,1)
  s.reset()
  assert.equal(s.remaining,60)
  assert.equal(s.best,2)
  assert.equal(s.score,0)
})

test('timed sessions stop at zero, including on the last fractional frame',()=>{
  for(const minutes of [1,3,5]){
    const s=new Score({minutes,storage:null})
    for(let i=0;i<minutes*60*120;i++)s.advance(1/120)
    assert.equal(s.ended,true)
    assert.equal(s.remaining,0)
    s.recenter()
    assert.equal(s.land(landing(1,{shape:'pike'})),null)
    s.advance(12)
    assert.equal(s.score,0)
    assert.equal(s.remaining,0)
  }
  const s=new Score({storage:null})
  s.advance(3600)
  assert.equal(s.ended,false)
  assert.equal(s.remaining,Infinity)
  assert.throws(()=>s.advance(-1),RangeError)
  assert.throws(()=>s.advance(NaN),RangeError)
  assert.throws(()=>s.reset({minutes:2}),RangeError)
})

test('each session length saves its own best and a demonstration can never overwrite it',()=>{
  const storage=memory()
  storage.setItem('tramped.free-play.best.v1.0','500')
  const s=new Score({storage})
  for(const minutes of [0,1,3,5]){
    s.reset({minutes})
    assert.equal(s.best,0)
    s.land(landing(1,{twist:minutes/2+.5}))
  }
  s.reset({demo:true})
  const prior=s.best
  for(let jump=1;jump<=8;jump++)s.land(landing(jump,{twist:1}))
  assert(s.score>prior)
  assert.equal(s.best,prior)
  s.recenter()
  s.reset()
  assert.equal(s.demo,true)
  for(const minutes of [0,1,3,5]){
    assert.equal(new Score({storage,minutes}).best,minutes+1)
  }
})

test('blocked or invalid storage falls back to in-memory records across session resets',()=>{
  const blocked=()=>{throw new Error('Storage denied')}
  for(const storage of [null,{getItem:blocked,setItem:blocked},{getItem:()=>'-1',setItem:blocked}]){
    const s=new Score({storage})
    assert.equal(s.best,0)
    s.land(landing(1,{shape:'pike'}))
    s.reset({minutes:5})
    assert.equal(s.best,0)
    s.reset({minutes:0})
    assert.equal(s.best,1)
  }
})

test('a lower score from an older tab leaves a newer record intact',()=>{
  const storage=memory()
  const old=new Score({storage})
  new Score({storage}).land(landing(1,{twist:1}))
  old.land(landing(1,{twist:.5}))
  assert.equal(old.best,2)
  assert.equal(new Score({storage}).best,2)
})

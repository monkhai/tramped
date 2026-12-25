import test from 'node:test'
import assert from 'node:assert/strict'
import {Score} from './score.js'
import {Flight,tick} from './flight.js'

const landing=(jump,data={})=>Object.freeze({
  jump,ok:true,reason:'',flip:0,twist:0,direction:'',shape:'straight',facing:'right',...data
})
function memory(){
  const entries=new Map()
  return {getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value)}
}

test('only completed landings earn points, based on their actual rotation and shape',()=>{
  const cases=[
    [{},'Plain bounce',0],
    [{shape:'tuck'},'Tuck jump',25],
    [{shape:'pike'},'Pike jump',25],
    [{twist:.25},'Quarter twist',25],
    [{twist:.5},'Half twist',50],
    [{twist:.75},'¾ twist',75],
    [{twist:.5,shape:'puck'},'Puck + half twist',50],
    [{direction:'back',flip:1,twist:.5,shape:'puck'},'Back puck + half twist',200],
    [{twist:1},'Full twist',100],
    [{twist:1.5},'1½ twists',150],
    [{direction:'front',flip:.995,shape:'tuck'},'Front tuck',125],
    [{direction:'back',flip:1.012,twist:.5},'Back layout + half twist',200],
    [{direction:'front',flip:2,twist:1,shape:'pike'},'Double front pike + full twist',375],
    [{ok:false,direction:'back',flip:1,shape:'tuck',twist:.5},'Missed landing',0]
  ]
  for(const [data,label,points] of cases){
    const game=new Score({storage:null})
    assert.deepEqual(game.land(landing(1,data)),{label,points})
    assert.equal(game.score,points)
  }
})

test('each linked trick gets ten points once, even with repeated render updates',()=>{
  const s=new Score({storage:null})
  const tuck=n=>landing(n,{shape:'tuck'})
  assert.equal(s.land(null),null)
  assert.equal(s.land(tuck(1)).points,25)
  assert.equal(s.land(tuck(1)),null)
  assert.equal(s.land(tuck(2)).points,35)
  assert.equal(s.land(landing(1)),null)
  assert.equal(s.land(tuck(3)).points,35)
  assert.equal(s.chain,3)
  s.land(landing(4))
  assert.equal(s.chain,0)
  assert.equal(s.land(tuck(5)).points,25)
  s.land(landing(6,{ok:false}))
  assert.equal(s.chain,0)
  assert.equal(s.score,120)
})

test('the skill tally keeps the ten most recent scores until the turn restarts',()=>{
  const s=new Score({storage:null})
  for(let jump=1;jump<=12;jump++)s.land(landing(jump,{twist:jump/2}))
  assert.deepEqual(s.recentSkills.map(item=>item.chain),[12,11,10,9,8,7,6,5,4,3])
  assert.equal(s.recentSkills[0].points,610)
  const recent=s.recentSkills
  s.land(landing(13))
  s.land(landing(14,{ok:false}))
  assert.equal(s.recentSkills,recent)
  s.recenter()
  assert.deepEqual(s.recentSkills,[])
  s.land(landing(1,{shape:'pike'}))
  assert.deepEqual(s.recentSkills[0],{label:'Pike jump',points:25,chain:1})
  assert.equal(s.recentSkills.length,1)
  s.reset()
  assert.deepEqual(s.recentSkills,[])
})

test('a live half twist scores once at touchdown, followed by a plain bounce',()=>{
  const flight=new Flight({},()=>1)
  const s=new Score({storage:null})
  const awards=[]
  flight.press('Space')
  flight.press('ArrowUp')
  flight.release('ArrowUp')
  for(let i=0;i<4/tick&&awards.length<2;i++){
    flight.step()
    const event=s.land(flight.lastLanding)
    if(event)awards.push(event)
  }
  assert.deepEqual(awards,[{label:'Half twist',points:50},{label:'Plain bounce',points:0}])
  assert.equal(s.score,50)
})

test('recenter breaks a chain and accepts new jump numbers without extending the clock',()=>{
  const s=new Score({minutes:1,storage:null})
  s.advance(12.5)
  s.land(landing(6,{twist:.5}))
  s.recenter()
  assert.equal(s.last,null)
  assert.equal(s.chain,0)
  assert.equal(s.score,50)
  assert.equal(s.best,50)
  assert.equal(s.remaining,47.5)
  assert.equal(s.land(landing(1,{twist:.5})).points,50)
  s.reset()
  assert.equal(s.remaining,60)
  assert.equal(s.best,100)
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
    assert.equal(new Score({storage,minutes}).best,50*(minutes+1))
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
    assert.equal(s.best,25)
  }
})

test('a lower score from an older tab leaves a newer record intact',()=>{
  const storage=memory()
  const old=new Score({storage})
  new Score({storage}).land(landing(1,{twist:1}))
  old.land(landing(1,{twist:.5}))
  assert.equal(old.best,100)
  assert.equal(new Score({storage}).best,100)
})

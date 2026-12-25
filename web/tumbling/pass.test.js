import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter,signed} from '../flight.js'
import {Pass,windowX} from './pass.js'
import {geometry,foot,seconds,pace,surface,trackEnd,matEnd} from './motion.js'
import {isLink,snapAt,snaps} from './connection.js'
import {openingCue} from './salto.js'
import {frame,example,compareApproach} from './replay.js'
import {contact} from './sound.js'

const meter=bodyMeter()
const hold=example('hold',meter),tap=example('tap',meter)
const left='ArrowLeft',right='ArrowRight',space='Space',up='ArrowUp'
const down=(g,key)=>g.input(key,true)
const lift=(g,key)=>g.input(key,false)
const press=(g,key)=>{down(g,key);lift(g,key)}
const close=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)
function play(g,until,action=()=>{}){
  while(!until(g)&&!g.done&&g.tick<3600){
    action(g)
    g.step()
  }
  assert.ok(until(g),JSON.stringify(g.outcome))
  return g
}
function approach(mode='hold',mark=-1.95){
  const g=new Pass(mode,meter)
  down(g,space)
  play(g,g=>g.x>=mark)
  lift(g,space)
  return g
}
function finish({mode='hold',key=left,driving=false,fold,index=8,offset=0,halves=0,mark}={}){
  const g=approach(mode,mark)
  let last=0,twisted=false
  return play(g,g=>g.done,g=>{
    if((g.phase==='link'||g.phase==='salto')&&last<g.count&&g.remaining<.071&&g.count<8){
      const next=g.count+1===index&&fold?fold:key
      if(next===key)press(g,key)
      else down(g,next)
      if(driving&&mode==='hold')press(g,space)
      last=g.count
    }
    if(g.phase==='salto'&&g.count===index){
      if(!twisted&&g.t>=.125){
        for(let i=0;i<halves;i++)press(g,up)
        twisted=true
      }
      const cue=openingCue(g)
      if(cue&&cue.delay<=offset)lift(g,fold)
    }
  })
}

test('Hold repeats a single arrow and an eighth arrow sets up a layout',()=>{
  for(const key of [left,right]){
    const g=approach()
    down(g,key)
    play(g,g=>g.done)
    assert.ok(g.outcome.ok)
    assert.equal(g.history.length,8)
    assert.equal(g.history[0].type,'roundoff')
    assert.ok(g.history.slice(1,7).every(h=>h.type===(key===left?'flic':'whip')))
    assert.equal(g.history[7].name,'Layout')
    assert.equal(g.inputs.length,3)
    assert.ok(g.history[6].plant<trackEnd)
    assert.ok(g.history[7].plant>trackEnd&&g.history[7].plant<matEnd)
    close(g.vx,0)
  }
})
test('Tap consumes each press once and a keyboard repeat cannot queue the following skill',()=>{
  const g=approach('tap')
  down(g,left)
  play(g,g=>g.done,g=>down(g,left))
  assert.equal(g.outcome.message,'No connection')
  assert.equal(g.inputs.length,3)
  assert.deepEqual(g.history.map(h=>h.type),['roundoff','flic'])
  assert.ok(g.fall&&Number.isFinite(g.fall.y))
})
test('early releases and missing the run-up band are recoverable misses',()=>{
  const early=approach('hold',windowX.early-.6)
  assert.equal(early.outcome.message,'Early release')
  const late=new Pass('tap',meter)
  down(late,space)
  play(late,g=>g.done)
  assert.equal(late.outcome.message,'Late release')
  assert.ok(Number.isFinite(late.fall.x))
  assert.equal(late.history.length,0)
})
test('a key on the first part of the punch can rescue a late connection',()=>{
  const g=approach('tap')
  play(g,g=>g.phase==='punch'&&g.t>=.035)
  press(g,right)
  play(g,g=>g.count===2)
  assert.equal(g.type,'whip')
  assert.equal(g.history[0].timing,-.035)
  assert.ok(g.history[0].snap<.03)
})
test('same timed snap in both modes produces the same continuous eight skills',()=>{
  const a=hold.frames.at(-1),b=tap.frames.at(-1)
  assert.equal(a.outcome.message,'Stuck it')
  assert.deepEqual(a.history,b.history)
  assert.deepEqual(a.history.map(h=>h.name),['Round-off','Flic','Whip','Full','Whip','Flic','Whip','Double back tuck'])
  assert.ok(a.history.slice(0,-1).every(h=>h.snap>.98))
  assert.equal(hold.inputs.filter(e=>e.key===space&&e.down).length,8)
  assert.equal(tap.inputs.filter(e=>e.key===space&&e.down).length,1)
  assert.ok(a.history.every((h,i,list)=>!i||h.plant>list[i-1].plant))
  assert.equal(hold.frames[0].history.length,0)
  assert.equal(a.footfalls,0)
})
test('round-off turns to face backwards and both hand-supported skills are fixed to the track',()=>{
  const sequence=hold.frames.filter(f=>f.phase==='link')
  close(sequence[0].yaw,0)
  close(sequence.findLast(f=>f.type==='roundoff').yaw,Math.PI)
  for(const k of ['roundoff','flic','whip']){
    const rows=sequence.filter(f=>f.type===k)
    const hands=rows.filter(f=>f.support==='hands')
    if(k==='whip')assert.equal(hands.length,0)
    else{
      assert.ok(hands.length>=15)
      assert.ok(Math.max(...hands.map(f=>f.dent))>.02)
    }
    let last
    for(const f of rows){
      const b=geometry(meter,f.pose,f.yaw,f.angle,f.legs)
      const h=f.airY-surface+f.dent
      assert.ok(h>=b.low-1e-8)
      assert.ok(h-b.skull>(k==='whip'?.40:.10))
      if(f.support==='hands'){
        close(f.x+b.handX,f.contactX)
        close(h,Math.max(b.palm,b.finger))
        if(last?.count===f.count)close(f.contactX,last.contactX)
        last=f
      }
    }
  }
})
test('punch holds the same sole through compression, with no frame jumps',()=>{
  const profile=new Pass('hold',meter).profile
  for(const [i,f] of hold.frames.entries()){
    if(f.phase==='punch'){
      const a=foot(meter,profile,f.pose,-f.angle*180/Math.PI)
      close(a.dx+f.x,f.contactX)
      close(a.body.height+surface-f.dent,f.airY)
    }
    if(i){
      const last=hold.frames[i-1]
      assert.ok(Math.abs(f.x-last.x)<.067)
      assert.ok(Math.abs(f.airY-last.airY)<.068)
      assert.ok(Math.abs(signed(f.angle-last.angle))<.108)
    }
  }
})
test('a better timed closing action makes a faster pass with more lift',()=>{
  close(snapAt(snaps.ideal),1)
  close(snapAt(.31),0)
  const free=finish(),driven=finish({driving:true})
  assert.ok(driven.history[5].vx>free.history[5].vx+.4)
  assert.ok(driven.origin.vy>free.origin.vy+.25)
  assert.ok(driven.history[7].plant>free.history[7].plant+.55)
  const a=finish({mark:-2.48}),b=finish({mark:-1.11})
  assert.ok(b.history[7].plant-a.history[7].plant>1.25)
})
test('a tight fold in flight with a centered opening can finish or transition',()=>{
  for(const mode of ['hold','tap'])for(const fold of ['KeyS','KeyD'])for(const index of [4,8]){
    const g=finish({mode,fold,index})
    assert.ok(g.outcome.ok,mode+' '+fold+' '+index+' '+g.outcome.message)
    assert.equal(g.history[index-1].name,fold==='KeyS'?'Double back tuck':'Double back pike')
    assert.equal(g.history.length,8)
    if(index===4)assert.equal(g.history[4].type,'flic')
  }
})
test('opening marker is stable during the set and can be missed in either direction',()=>{
  const folded=hold.frames.filter(f=>f.cue)
  assert.ok(folded.every(f=>f.cue.turns===2&&f.cue.shape==='tuck'))
  for(const f of folded)close(f.t+f.cue.delay,folded[0].cue.delay,.0051)
  const early=finish({fold:'KeyS',offset:.075}),late=finish({fold:'KeyS',offset:-.075})
  assert.equal(early.outcome.message,'Under-rotated')
  assert.equal(late.outcome.message,'Over-rotated')
  assert.ok(Number.isFinite(early.fall.y)&&Number.isFinite(late.fall.y))
  const step=finish({fold:'KeyS',offset:-.016})
  assert.ok(step.outcome.ok)
  assert.ok(step.footfalls>0)
})
test('half turns are legal at the finish, but only a full turn faces the next backward connection',()=>{
  const half=finish({halves:1})
  assert.ok(half.outcome.ok)
  close(Math.cos(half.yaw),1)
  const odd=finish({fold:'KeyF',index:4,halves:1})
  assert.equal(odd.outcome.message,'Finish a full twist to connect')
  const full=finish({fold:'KeyF',index:4,halves:2})
  assert.ok(full.outcome.ok)
  assert.equal(full.history[3].turns,2)
  assert.equal(full.history[4].turns,0)
  const slow=finish({halves:8})
  assert.equal(slow.outcome.message,'Twist earlier')
})
test('high skills cannot take off from the mat or auto-steer their touchdown',()=>{
  const g=finish({mode:'tap',key:right,mark:-1.10,index:6,fold:'KeyF'})
  assert.equal(g.outcome.message,'Out of track')
  assert.ok(g.history.length<8)
  for(const f of hold.frames.filter(f=>f.phase==='salto')){
    const launch=hold.frames[f.tick-Math.round(f.t/seconds)]
    close(launch.x+launch.vx*f.t,f.x)
    close(launch.airY+launch.v*f.t-4.905*f.t*f.t,f.airY)
  }
})
test('a recorded pass produces identical contacts at different display rates',()=>{
  for(const framesPerSecond of [30,60,120]){
    const g=new Pass('tap',meter)
    for(const e of tap.inputs){
      let time=(e.tick-g.tick)*seconds
      while(time>1e-9){
        const slice=Math.min(time,pace/framesPerSecond)
        g.advance(slice/pace)
        time-=slice
      }
      assert.equal(g.tick,e.tick)
      g.input(e.key,e.down)
    }
    while(!g.done)g.advance(1/framesPerSecond)
    assert.deepEqual(g.history,tap.frames.at(-1).history)
    assert.deepEqual(frame(g).outcome,tap.frames.at(-1).outcome)
    assert.equal(g.tick,tap.frames.length-1)
  }
})
test('audio uses real support changes and stays silent on a scrub',()=>{
  const f=hold.frames
  const events=f.flatMap((s,i)=>contact(f[i-1],s)?[[s,contact(f[i-1],s)]]:[])
  assert.equal(events.filter(([,sound])=>sound[0]==='plant').length,7)
  assert.equal(events.filter(([s])=>s.support==='hands').length,3)
  assert.equal(events.filter(([,sound])=>sound[0]==='foam').length,1)
  assert.equal(contact(f[560],f[10]),undefined)
  assert.equal(contact(f[50],f[470]),undefined)
  assert.ok(events.filter(([s])=>isLink(s.type)).length)
})

test('comparison keeps the exact hurdle and starts with no skill selected',()=>{
  const g=approach('hold',-1.38)
  const entry=frame(g)
  assert.equal(compareApproach(g),null)
  down(g,left)
  play(g,g=>g.done)
  const {game:t,frames}=compareApproach(g)
  assert.equal(t.mode,'tap')
  assert.equal(t.next,null)
  assert.deepEqual(frame(t),{...entry,mode:'tap'})
  assert.equal(frames.length,g.releaseTick+1)
  assert.equal(frames.at(-1).phase,'hurdle')
  press(t,right)
  play(t,t=>t.done)
  assert.equal(t.history[0].plant,g.history[0].plant)
  assert.equal(t.history.length,2)
  assert.equal(t.history[1].type,'whip')
  const second=compareApproach(t)
  assert.deepEqual(frame(second.game),entry)
  assert.equal(compareApproach(approach('hold',-3.4)),null)
})

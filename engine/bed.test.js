import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createKernel} from './wasm.js'
import {setBedKernel} from './bed.js'
import {checkBedParity,compareBeds} from './bed-check.js'
import {SpringBed,loadFit} from '../web/spring-bed.js'
import {SpringFlight} from '../web/spring-flight.js'
import {MiniBed} from '../web/dmt/rebound.js'
import {Pass} from '../web/dmt/pass.js'
import {inputClock} from '../web/input-clock.js'

const bytes=readFileSync(new URL('./tramped.wasm',import.meta.url))
const {step,bindBed}=createKernel(bytes)
const progressive={...loadFit,progressive:true}
test.beforeEach(()=>setBedKernel(null))
test.afterEach(()=>setBedKernel(null))

test('standard, unloading, high bounce, Mount and Spotter match the reference at each tick',t=>{
  const {fullTicks,miniTicks,values}=checkBedParity(step)
  assert.ok(fullTicks>9000&&miniTicks>3000)
  t.diagnostic(`${values} identical body values over ${fullTicks} Free Play and ${miniTicks} Double Mini ticks`)
})

test('each spring step uses host Math.hypot for vector and quaternion lengths',()=>{
  const calls=[0,0,0,0,0]
  const host=Object.create(Math)
  host.hypot=(...values)=>{
    calls[values.length]++
    return Math.sqrt(values.reduce((sum,x)=>sum+x*x,0))
  }
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(bytes),{Math:host}).exports
  setBedKernel(step)
  const bed=new SpringBed(progressive),initial=bed.solver.packet
  const start=wasm.__heap_base.value
  wasm.memory.grow(Math.ceil(initial.byteLength/65536))
  const data=new Float64Array(wasm.memory.buffer,start,initial.length)
  data.set(initial)
  data[0]=.005
  wasm.arenaStep(start,data.length)
  calls.fill(0)
  wasm.arenaStep(start,data.length)
  assert.ok(calls[3]>=bed.grid.springs.length)
  assert.equal(calls[4],bed.grid.nodes.length+1)
})

test('a second impact on a moving bed preserves angular velocity at a rounding boundary',()=>{
  // Two synthetic off-axis hits exercise a near-halfway round on node 12
  // at tick 209. sqrt(x*x + y*y + z*z) can disagree with Math.hypot here.
  const hits=[
    [-.8942850762605666,3.109364572225604,.545443042460829,-8.400323148351163,.05361328627914191,-1.0414573439629748],
    [-.7639458400011062,2.560459000861738,-.11746991788968443,-3.8290796144865453,-.16584204286336898,-1.415295057487674]
  ]
  const poses=[['open',1],['open',-1],['pike',-1],['front',-1],['tuck',1],['front',-1]]
  const ref=new SpringBed(progressive)
  setBedKernel(step)
  const fast=new SpringBed(progressive)
  let angle,rate
  for(let i=0;i<220;i++){
    if(i%170===0){
      const [x,y,vx,vy,tilt,spin]=hits[i/170]
      angle=tilt;rate=spin
      for(const a of [ref.athlete,fast.athlete]){
        a.pos[0]=x;a.pos[1]=y;a.vel[0]=vx;a.vel[1]=vy
      }
    }
    if(i%37===0)for(const b of [ref,fast])b.morph(...poses[i/37],1)
    angle+=rate/200
    const locked=i%170>20,returning=locked&&ref.athlete.vel[1]>0
    assert.equal(ref.advance(.005,angle,rate,locked,returning),fast.advance(.005,angle,rate,locked,returning))
    compareBeds(ref,fast,i)
  }
})

test('the rotation axis retains signed zero through clockwise and counterclockwise turns',()=>{
  const ref=new SpringBed(progressive)
  setBedKernel(step)
  const fast=new SpringBed(progressive)
  for(let i=0;i<=128;i++){
    const angle=(i-64)*Math.PI/8
    for(const b of [ref,fast])b.advance(.005,angle,i%2?-1:1,i%3===0)
    compareBeds(ref,fast,i)
  }
})

test('a late release can use the oldest live frame beyond 32 reserved checkpoints',()=>{
  function play(late){
    const g=new SpringFlight({speed:1},()=>1)
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    clock.at(0);g.press('Space')
    clock.at(310,true);g.press('ArrowLeft');g.press('KeyF')
    for(let t=311;t<=540;t++){
      if(!late&&t===450)clock.release(g,'ArrowLeft',450)
      else if(!late&&t===456)clock.release(g,'KeyF',456)
      else clock.at(t)
    }
    if(late){
      clock.release(g,'KeyF',456)
      clock.release(g,'ArrowLeft',450)
    }
    clock.at(670);clock.at(920)
    return g
  }
  const ref=play(false)
  setBedKernel(step,{historySlots:32,bindBed})
  const fast=play(true)
  assert.ok(ref.spin>0)
  for(const key of ['phase','count','angle','spin','v','x','keys','pose'])assert.deepEqual(fast[key],ref[key],key)
  compareBeds(ref.dynamics,fast.dynamics,184)
})

test('the leading edge strikes the floor, sleeps, and receives a second plant independently',()=>{
  const ref=new MiniBed()
  setBedKernel(()=>assert.fail('a bound solver must step in place'),{bindBed})
  const mini=new MiniBed(),full=new SpringBed(progressive)
  assert.notEqual(mini.solver.packet.buffer,full.solver.packet.buffer)
  const springs=mini.solver.packet.slice(840)
  let pad=0
  for(const x of [0,1.8]){
    ref.plant(x,-8.2);mini.plant(x,-8.2)
    for(let i=0;i<73;i++){
      const rising=ref.athlete.vel[1]>0
      assert.equal(ref.load(.005,rising),mini.load(.005,rising))
      compareBeds(ref,mini,i)
      if(ref.world.contacts.some(hit=>!hit.b))pad++
      full.advance(.005,0,0,false)
    }
    ref.relax(.005,.005);mini.relax(.005,.005)
    compareBeds(ref,mini,73)
    assert.ok(mini.surface.heights.every(y=>y===0))
  }
  assert.ok(pad>0,'the short hurdle must exercise pad impulses')
  assert.deepEqual(mini.solver.packet.subarray(840),springs)
})

test('browser checkpoints outlive later frames and restore their own engine and momentum',()=>{
  setBedKernel(step,{bindBed})
  const bed=new SpringBed(progressive)
  for(let i=0;i<70;i++)bed.advance(.005,0,0,false)
  bed.morph('pike',-1,1)
  bed.athlete.vel[1]=3
  const restore=bed.checkpoint()
  const original=restore()
  for(let i=0;i<45;i++){
    bed.checkpoint()
    bed.advance(.005,0,0,true)
  }
  setBedKernel(null)
  const other=restore()
  assert.ok(other.solver&&original.solver)
  assert.notEqual(other.solver.packet.buffer,original.solver.packet.buffer)
  assert.equal(other.athlete.vel[1],3)
  assert.deepEqual(other.form,original.form)
  assert.deepEqual(other.athlete.inertia,original.athlete.inertia)
  compareBeds(original,other,70)
  original.advance(.005,.16,2,false)
  compareBeds(other,restore(),70)
})

test('a delayed release and native restart preserve takeoff and the initial state',()=>{
  function play(late){
    const g=new SpringFlight({speed:1},()=>1)
    const clock=inputClock(dt=>g.advance(dt),()=>g)
    clock.at(0);g.press('Space')
    clock.at(310,true);g.press('ArrowLeft')
    clock.at(430)
    if(late)clock.at(480)
    clock.release(g,'ArrowLeft',450)
    clock.at(670);clock.at(920)
    return g
  }
  const ref=play(false)
  setBedKernel(step,{historySlots:32})
  const live=play(true),b=live.dynamics
  assert.ok(live.spin>0)
  for(const key of ['count','angle','spin','v','x'])assert.equal(live[key],ref[key])
  compareBeds(ref.dynamics,b,184)
  const packet=b.solver.packet
  assert.equal(b.solver.restart(progressive),null)
  assert.equal(b.solver.restart({}),b)
  assert.equal(b.solver.packet,packet)
  compareBeds(new SpringBed({},null),b,0)
})

test('interleaved live releases rewind each game with its original engine',()=>{
  const calls={40:0,60:0}
  function counted(nodes){
    return packet=>{
      assert.equal(packet[25],nodes)
      calls[nodes]++
      step(packet)
    }
  }
  setBedKernel(counted(60),{historySlots:32})
  const full=new SpringFlight({speed:1},()=>1)
  setBedKernel(counted(40))
  const mini=new Pass()
  setBedKernel(()=>assert.fail('replay switched engines'))
  const clock=g=>inputClock(t=>g.advance(t),()=>g)
  const a=clock(full),b=clock(mini)
  a.at(0);full.press('Space');a.at(310,true);full.press('ArrowLeft');a.at(430)
  mini.press('Space')
  for(let i=0;i<1500&&mini.x< -3.85;i++)mini.step()
  mini.release('Space');mini.press('ArrowLeft')
  for(let i=0;i<500&&mini.phase!=='bed';i++)mini.step()
  assert.equal(mini.phase,'bed')
  mini.press('KeyD');b.at(0);b.at(180)
  const oldFull=full.dynamics,oldMini=mini.dynamics
  a.at(480);b.at(255)
  a.release(full,'ArrowLeft',450);b.release(mini,'ArrowLeft',215)
  for(const [g,old] of [[full,oldFull],[mini,oldMini]]){
    assert.notEqual(g.dynamics,old)
    assert.equal(g.dynamics.solver.kernel,old.solver.kernel)
  }
  const previous={...calls}
  b.at(445);a.at(670)
  assert.ok(calls[40]>previous[40]&&calls[60]>previous[60])
})

test('custom contact, damping and fabric options stay on the reference solver',()=>{
  const before=new SpringBed()
  setBedKernel(()=>assert.fail('unsupported configuration used Wasm'))
  for(const b of [before,new SpringBed({tilted:true}),new SpringBed({implicitDamping:.001}),
    new SpringBed({fabric:{numZ:8}}),new SpringBed({contactFriction:.1})]){
    assert.equal(b.solver,null)
    b.advance(.005,0,0,false)
    assert.equal(b.checkpoint()().solver,null)
  }
})

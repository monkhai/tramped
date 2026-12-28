import assert from 'node:assert/strict'
import test from 'node:test'
import {ReleaseFlight,releaseDefaults} from './release-flight.js'
import {FastFlight} from './fast-flight.js'
import {bodyMeter,poses} from './flight.js'
import {fastDemo,doublePikeDemo,triplePikeDemo,tripleSettings} from './fast-demo.js'
import {advanceSession} from './input-clock.js'
import {Score} from './score.js'

const meter=bodyMeter()
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' versus '+b)

test('the Fast trial demo reproduces the video at normal and half playback speed',()=>{
  for(const [fps,rate] of [[24,1],[60,.5],[144,1]]){
    const game=new FastFlight({speed:fastDemo.speed*rate},meter)
    fastDemo.warmUp(game)
    assert.equal(game.count,5)
    const board=new Score({demo:true,storage:null})
    const run={game,board,example:fastDemo,started:true,elapsed:0}
    for(let i=0;i<fps*10&&game.total<fastDemo.seconds-1e-8;i++)advanceSession(run,1/fps)
    near(game.total,fastDemo.seconds)
    assert.equal(game.phase,'bed')
    const {jump,flip,twist,ok}=game.lastLanding
    assert.ok(ok)
    assert.equal(jump,6)
    assert.equal(twist,1)
    near(flip*360,360.62,.01)
    assert.equal(board.score,7)
  }
})

test('a layout can take two airborne twist taps after the bed inputs are discarded',()=>{
  const game=new FastFlight({},meter)
  fastDemo.warmUp(game)
  let cue
  for(let i=0;i<900&&game.lastLanding?.jump!==6;i++){
    if(game.count===5&&game.stage==='fall')game.press('ArrowLeft')
    const tick=Math.round(game.t/game.stepSize)
    if(game.count===5&&game.phase==='bed'){
      if(tick===0)game.press('KeyF')
      if(tick===12)game.release('ArrowLeft')
      if(tick===20||tick===55)game.press('ArrowUp')
      if(tick===30||tick===65)game.release('ArrowUp')
    }
    if(game.count===6){
      if(tick===0){
        assert.equal(game.twistGoal,0)
        for(let n=0;n<2;n++){
          game.press('ArrowUp')
          game.release('ArrowUp')
        }
        assert.equal(game.twistGoal,1)
      }
      if(game.openNow)cue??=game.t
      if(tick===117)game.release('KeyF')
    }
    game.step()
  }
  near(cue,.495)
  assert.equal(game.lastLanding.twist,1)
  near(game.lastLanding.flip*360,359.81,.01)
  assert.ok(game.lastLanding.ok)
})
function jump(Type,{direction='ArrowLeft',shape='KeyF',open=650,taps=2,settings={}}={}){
  const f=new Type({...settings,legacyPuck:true},meter)
  f.press('Space')
  for(let i=0;i<3000&&f.count<6;i++){
    if(direction&&f.count===5&&f.stage==='fall')f.press(direction)
    f.step()
  }
  assert.equal(f.count,6)
  const rows=[],peak=f.peak,duration=f.duration
  let finish,cue
  for(let ms=0;ms<2500&&f.phase==='air';ms+=5){
    if(ms===50){
      if(direction)f.release(direction)
      if(shape)f.press(shape)
    }
    if(shape&&ms===open)f.release(shape)
    if(ms===175&&taps>=1||ms===295&&taps>=2){
      f.press('ArrowUp')
      f.release('ArrowUp')
    }
    if(f.openNow)cue??=ms
    rows.push({ms,angle:f.angle,spin:f.spin,yaw:f.twist*360,rotation:f.rotation,shape:f.twistShape})
    if(f.twisting&&f.twistShape==='puck')assert.deepEqual(f.pose,poses.puck)
    if(f.twist===1)finish??=ms
    f.step()
  }
  assert.equal(f.lastLanding.jump,6)
  return {rows,peak,duration,finish,cue,landing:f.lastLanding}
}

test('the faster trial retains default stats, preparation and flight time',()=>{
  const normal=new ReleaseFlight({},meter),fast=new FastFlight({},meter)
  assert.deepEqual(normal.settings,releaseDefaults)
  assert.deepEqual(fast.settings,normal.settings)
  near(normal.fullSpin,3.1885)
  near(fast.fullSpin,normal.fullSpin*1.25)
  near(180/normal.twistTiming().cruise,592)
  near(180/fast.twistTiming().cruise,799.2)
  const a=jump(ReleaseFlight),b=jump(FastFlight)
  near(a.duration,b.duration)
  near(a.peak,b.peak)
  assert.equal(a.finish-175,710)
  assert.equal(b.finish-175,555)
  assert.equal(a.landing.ok,true)
  assert.equal(b.landing.ok,true)
  near(b.landing.flip*360,360.62,.02)
  assert.ok(b.cue>=500&&b.cue<=650,'give an opening cue while twisting')
})

test('actual yaw adds flip in either direction and only during the turn',()=>{
  for(const direction of ['ArrowLeft','ArrowRight']){
    const play=taps=>jump(FastFlight,{taps,direction})
    const plain=play(0),half=play(1),full=play(2)
    for(const {ms,angle,spin,rotation,yaw,shape} of full.rows){
      if(ms>=full.duration*1000)break
      const ref=plain.rows[ms/5]
      near(spin,ref.spin)
      if(ms<=275)near(angle,ref.angle)
      if(yaw>1e-7&&yaw<360){
        near(rotation,ref.rotation*1.2)
        assert.equal(shape,'straight')
      }
      if(ms>full.finish)near(rotation,ref.rotation)
    }
    const flip=f=>Math.abs(f.rows[210].angle)
    assert.ok(flip(full)>flip(half)&&flip(half)>flip(plain))
    near((flip(full)-flip(plain))*180/Math.PI,38.78,.1)
  }
})

test('same body and turn have the same rate, even when D stays held through a twist',()=>{
  for(const direction of ['ArrowLeft','ArrowRight']){
    const play=shape=>jump(FastFlight,{shape,direction,open:1000})
    const layout=play('KeyF'),pike=play('KeyD'),puck=play('KeyA')
    for(let i=56;i<146;i++){
      const a=layout.rows[i],b=pike.rows[i],c=puck.rows[i]
      assert.equal(b.shape,'straight')
      assert.equal(c.shape,'puck')
      near(a.spin,b.spin)
      near(a.spin,c.spin)
      near(a.yaw,b.yaw)
      near(a.rotation,b.rotation)
      assert.ok(Math.abs(c.rotation)>Math.abs(a.rotation))
    }
    assert.ok(Math.abs(pike.rows[190].rotation)>Math.abs(layout.rows[190].rotation))
  }
})

test('changing shape in flight cannot manufacture a second push',()=>{
  const f=new FastFlight({},meter)
  fastDemo.warmUp(f)
  while(f.count<6){
    if(f.stage==='fall')f.press('ArrowLeft')
    f.step()
  }
  f.release('ArrowLeft')
  f.press('KeyF')
  for(let i=0;i<32;i++)f.step()
  let before=f.spin
  for(const [from,to] of [['KeyF','KeyD'],['KeyD','KeyS'],['KeyS','KeyF']]){
    f.press(to)
    f.release(from)
    for(let i=0;i<58;i++)f.step()
    assert.equal(f.kicks,1)
    near(f.spin,before*.9999**58)
    before=f.spin
  }
})

test('twist power changes instantaneous contribution while the gymnast is turning',()=>{
  const sample=twist=>jump(FastFlight,{settings:{twist},open:1000}).rows[65]
  const slow=sample(.1),normal=sample(.2),fast=sample(.7)
  assert.ok(slow.yaw<normal.yaw&&normal.yaw<fast.yaw)
  near(slow.spin,fast.spin)
  assert.ok(slow.rotation<normal.rotation&&normal.rotation<fast.rotation)
  near((slow.rotation-slow.spin)/slow.yaw,(fast.rotation-fast.spin)/fast.yaw)
})

test('a twist alone never starts a flip or changes height at default or maximum power',()=>{
  for(const settings of [{},{jump:1,flip:1,twist:1}])for(const shape of [null,'KeyS','KeyD']){
    const run=jump(FastFlight,{direction:null,shape,open:400,settings})
    assert.equal(run.landing.ok,true)
    assert.equal(run.landing.twist,1)
    assert.equal(run.landing.flip,0)
    assert.ok(run.rows.every(r=>r.angle===0))
    near(run.peak,jump(ReleaseFlight,{direction:null,taps:0,settings}).peak)
  }
})

for(const [example,turns] of [[doublePikeDemo,2],[triplePikeDemo,3]]){
  test(example.label+' uses the advertised powers at normal and half speed',()=>{
    for(const [fps,rate] of [[24,1],[60,.5],[144,1]]){
      const game=new FastFlight({...example.settings,speed:example.speed*rate},meter)
      example.warmUp(game)
      assert.equal(game.count,3)
      assert.equal(game.settings.jump,turns===2?.30:1)
      assert.equal(game.settings.flip,turns===2?.30:.55)
      const board=new Score({demo:true,storage:null})
      const run={game,board,example,started:true,elapsed:0}
      for(let i=0;i<fps*14&&game.total<example.seconds-1e-8;i++)advanceSession(run,1/fps)
      near(game.total,example.seconds)
      assert.equal(game.phase,'bed')
      const {jump,flip,twist,to}=game.lastLanding
      assert.equal(jump,4)
      near(flip*360,turns*360,1)
      assert.equal(twist,0)
      assert.equal(to,'feet')
      assert.equal(board.last.label,turns===2?'Double back pike':'Triple back pike')
      assert.equal(board.score,turns===2?13:21)
    }
  })
}

function fourthJump({direction='ArrowLeft',open=925,delay=0,strictness=.1,settings={}}={}){
  const f=new FastFlight({...settings,strictness},meter)
  f.press('Space')
  let cue,opening,kicks,airtime,ended=false
  for(let i=0;i<1500&&f.lastLanding?.jump!==4;i++){
    const ms=Math.round(f.t*1000)
    if(f.count===3){
      if(f.stage==='fall')f.press(direction)
      if(f.phase==='bed'&&ms===130){
        if(!delay)f.release(direction)
        f.press('KeyD')
      }
    }
    if(f.count===4){
      airtime??=f.duration
      if(ms===delay)f.release(direction)
      if(f.openNow){assert.equal(ended,false,'cue flashed early');cue??=ms}
      else if(cue)ended=true
      if(ms===open)f.release('KeyD')
      if(f.opening)opening??=f.opening
      kicks=f.kicks
    }
    f.step()
  }
  return {cue,opening,kicks,airtime,...f.lastLanding}
}

test('a double is available on the fourth bounce without timing assistance',()=>{
  const baseline=fourthJump({strictness:1})
  near(baseline.opening,.23)
  near(baseline.flip*360,720.79,.01)
  assert.equal(baseline.cue,765)
  for(const direction of ['ArrowLeft','ArrowRight'])for(let open=890;open<=990;open+=5){
    const run=fourthJump({direction,open})
    assert.ok(run.ok&&run.to==='feet'&&run.shape==='pike')
    assert.equal(run.direction,direction==='ArrowLeft'?'back':'front')
    assert.ok(Math.abs(run.flip*360-720)<=23)
    assert.equal(run.kicks,1)
    near(run.airtime,baseline.airtime)
    near(run.peak,baseline.peak)
    near(run.opening,.23)
  }
  assert.equal(fourthJump({open:850}).ok,false)
  assert.equal(fourthJump({open:Infinity}).reason,'Release the shape before landing')
  assert.ok(fourthJump({open:Infinity}).flip<2.2)
  const high=fourthJump({open:1120,settings:tripleSettings})
  assert.ok(high.airtime>baseline.airtime)
  near(high.flip*360,1080,.01)
})

test('a preheld pike earns one boost across the 100 ms arrow release boundary',()=>{
  const flips=[95,100,105].map(delay=>{
    const run=fourthJump({delay,open:990})
    assert.ok(run.ok&&run.to==='feet')
    assert.equal(run.kicks,1)
    return run.flip*360
  })
  assert.ok(Math.max(...flips)-Math.min(...flips)<8)
})

test('earlier openings still allow a single pike with the same launch',()=>{
  for(const [turns,options] of [[1,{open:385}],[2,{open:925}]]){
    const run=fourthJump(options)
    assert.ok(run.ok&&run.to==='feet'&&run.shape==='pike')
    near(run.flip,turns,.06)
  }
})

test('the opening cue keeps working as consecutive doubles build height',()=>{
  const f=new FastFlight({},meter)
  f.press('Space')
  let open,landed=0
  for(let tick=0;tick<8000&&landed<12;tick++){
    if(f.count>=3&&f.stage==='fall')f.press('ArrowLeft')
    if(f.count>=3&&f.phase==='bed'&&f.t>=.13){
      f.release('ArrowLeft')
      f.press('KeyD')
      open=null
    }
    if(f.count>=4&&f.phase==='air'){
      if(f.openNow)open??=tick+29 // 145 ms in the simulation, 198 ms on the default clock
      if(tick===open)f.release('KeyD')
    }
    f.step()
    const hit=f.lastLanding
    if(!hit||hit.jump<=landed)continue
    landed=hit.jump
    assert.ok(hit.ok&&hit.to==='feet',hit.reason+' at jump '+landed)
    if(landed>=4){
      assert.equal(hit.shape,'pike')
      near(hit.flip,2,.065)
    }
  }
  assert.equal(landed,12)
})

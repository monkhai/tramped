import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../flight.js'
import {Pass} from './pass.js'
import {example,frame,replay,visitPass} from './replay.js'
import {passDetails,skillName} from './routines.js'
import {available} from '../../mobile/dmt/feedback.mjs'

const meter=bodyMeter(),worlds={flatBed:'worlds'}
function play(routine){
  const legacyPuck=routine==='puck'||routine==='single'
  const g=new Pass({...worlds,routine,legacyPuck},meter)
  for(let i=0;!g.ended&&i<1800;i++){example(g);g.step()}
  assert.equal(g.outcome?.ok,true,g.notice)
  return g
}
test('saved quarter twists keep the same amount as the skill tally',()=>{
  assert.equal(skillName({flip:0,twist:.25}),'¼ twist')
  assert.equal(skillName({flip:1,direction:'front',shape:'pike',twist:.75}),'Front pike ¾ twist')
})

const passes={
  quad:'4× Back tuck',full:'3× Back pike full in',
  split:'3× Back pike ½ in ½ out',puck:'3× Back puck full in',single:'Back puck full twist'
}

test('a triple pike half-out connects to a quad by feel across both bed strokes at 1×',()=>{
  // Start, middle and end of the green run-up stripe. The hands can
  // release Pike on either side of the twist tap. No example inputs.
  for(const [jump,release,offset] of [[541,.04,0],[556,.08,-.025],[573,.12,.05]]){
    const g=new Pass(worlds,meter)
    const wait=condition=>{
      for(let i=0;i<450&&!g.ended;i++,g.step()){
        const s=frame(g,false)
        if(condition(s))return s
      }
      assert.fail(g.notice||'Missing contact or rotation on '+g.leg)
    }
    g.press('Space')
    g.advance(2)
    g.press('ArrowRight')
    g.advance(jump*.005-2)
    g.release('Space')
    g.advance(.22)
    g.press('KeyD')
    wait(s=>s.phase==='bed')
    g.advance(release)
    g.release('ArrowRight')
    // Unfold after two somersaults, before the feet reach vertical.
    wait(s=>s.flight&&s.roll>=793)
    if(offset<0){g.release('KeyD');g.advance(-offset)}
    g.press('ArrowUp')
    if(offset>=0){g.advance(offset);g.release('KeyD')}
    g.release('ArrowUp')
    g.advance(.075)
    g.press('ArrowRight')
    wait(s=>s.phase==='bed')
    g.advance(release)
    g.release('ArrowRight')
    g.press('KeyS')
    wait(s=>s.flight&&s.roll>=1080)
    g.release('KeyS')
    g.advance(1)
    assert.equal(g.outcome?.zone,'A',g.notice)
    assert.deepEqual(g.steps.map(s=>skillName(s)),['3× Front pike ½ out',passes.quad])
    const frames=replay(worlds,meter,g.inputs)
    assert.deepEqual(frames.at(-1).result,g.outcome)
    for(const [leg,roll] of [['Mount',900],['Dismount',1260]]){
      const f=frames.find(s=>s.flight&&s.leg===leg&&s.roll>=roll)
      assert.ok(f.pose.hip<8&&f.pose.knee<8,leg+' still folded at 12 o’clock')
    }
  }
})

for(const [name,title] of Object.entries(passes)){
  test('a triple pike half-out connects to '+title+' through ordinary inputs',()=>{
    const g=play(name)
    assert.equal(g.outcome.message,'Stuck it')
    assert.equal(g.outcome.zone,'A')
    assert.ok(g.contacts.every(c=>c.power))
    assert.equal(g.inputs.filter(e=>e.key==='Space').length,2)
    const [mount,exit]=g.steps
    assert.equal(skillName(mount),'3× Front pike ½ out')
    assert.equal(skillName(exit),title)
    assert.ok(mount.halves[0].at>2&&mount.halves[0].at<3)
    assert.ok(Math.abs(mount.flip-3)<.02)
    assert.ok(Math.abs(exit.flip-(name==='quad'?4:name==='single'?1:3))<.02)
    assert.equal(exit.twist,name==='quad'?0:1)
    if(exit.twist){
      const [first,last]=exit.halves
      assert.ok(first.at<1)
      assert.ok(name==='split'?last.at>=2:last.at<1)
      assert.equal(first.shape,name==='puck'||name==='single'?'puck':'straight')
    }
    // The routine selection isn't present when replaying a player's inputs.
    const frames=replay(g.settings,meter,g.inputs),end=frames.at(-1)
    assert.deepEqual(end.steps,g.steps)
    assert.deepEqual(end.result,g.outcome)
    assert.ok(passDetails(end,true).endsWith(title.toLowerCase()))
    const bed=frames.find(f=>f.leg==='Dismount')
    assert.ok(available(bed,'ArrowUp'))
    assert.ok(bed.reversed)
    const rise=frames.find(f=>f.flight&&f.leg==='Mount')
    assert.equal(rise.shape,'pike')
    assert.ok(!frames.some(f=>f.leg==='Dismount'&&(f.armed||f.flipped)&&available(f,'ArrowLeft')))
    if(name==='quad'){
      const last=frames.find(f=>f.leg==='Dismount'&&f.flight&&f.roll>=1260)
      assert.ok(last.pose.hip<8&&last.pose.knee<8)
    }
    if(exit.twist){
      const early=frames.filter(f=>f.leg==='Dismount'&&f.turning&&f.t<.8)
      assert.ok(early.length>0)
      for(const f of early)assert.equal(f.shape,exit.shape==='puck'?'tuck':'pike')
    }
  })
}

test('the same full twist in puck gives a single, double or triple by charge alone',()=>{
  const triple=play('puck')
  const start=triple.inputs.findLast(e=>e.key==='ArrowRight'&&e.down)
  for(const [delay,n] of [[78,1],[53,2],[0,3]]){
    const inputs=triple.inputs.map(e=>e===start?{...e,at:e.at+delay}:e)
    const end=replay(triple.settings,meter,inputs).at(-1)
    assert.equal(end.result.zone,'A')
    assert.ok(end.result.ok&&end.result.count<=1)
    const skill=end.steps[1]
    assert.equal(skill.twist,1)
    assert.equal(skill.shape,'puck')
    assert.ok(Math.abs(skill.flip-n)<.02)
  }
})

test('stray keys cannot arm a flip before Run or start a second dismount charge',()=>{
  const g=new Pass(worlds,meter)
  for(const key of ['ArrowRight','ArrowUp','KeyD'])g.press(key)
  assert.equal(g.keys.size,0)
  for(let i=0;!g.ended&&i<1800;i++){
    example(g)
    if(g.phase==='run')g.press('KeyS')
    if(g.nextLeg==='Dismount'&&g.armed||g.leg==='Dismount'&&g.flipped){
      g.press('ArrowLeft')
      assert.equal(g.hand,0)
    }
    g.step()
  }
  assert.equal(g.outcome.message,'Stuck it')
  assert.equal(skillName(g.steps[1]),passes.quad)
})

test('both beds buffer a charged release and the arriving skill is judged before the next setup',()=>{
  const demo=play('full')
  const [first,flat]=demo.contacts.map(c=>Math.round(c.time/.005))
  const [charge,exit]=demo.inputs.filter(e=>e.key==='ArrowRight'&&!e.down)
  const twists=demo.inputs.filter(e=>e.key==='ArrowUp'&&e.at>flat)
  // Charge the dismount a little earlier so both releases are at 100%.
  function shift(offset){
    const events=demo.inputs.map(e=>{
      let at=e.at
      if(e.key==='ArrowRight'&&e.down&&at>first)at=flat-130
      if(at===charge.at)at=first+offset
      if(at===exit.at)at=flat+offset
      if(twists.includes(e))at=flat+offset+twists.indexOf(e)*3
      return {...e,at}
    }).sort((a,b)=>a.at-b.at)
    return replay(worlds,meter,events)
  }
  const exact=shift(0)
  for(const n of [-1,-12]){
    const buffered=shift(n)
    assert.ok(buffered[flat+n].settingUp)
    assert.equal(buffered[flat+n].shape,undefined)
    assert.equal(buffered[flat+n].queued,1)
    assert.equal(buffered[flat].armed,-1)
    assert.equal(buffered[flat].shape,'pike')
    assert.deepEqual(buffered.at(-1).steps,exact.at(-1).steps)
    assert.deepEqual(buffered.at(-1).result,exact.at(-1).result)
  }
  assert.equal(exact.at(-1).result.message,'Stuck it')
  assert.equal(exact.at(-1).steps[1].twist,1)
  assert.equal(shift(-25).at(-1).result.ok,false)
})

test('automatic rebound still requires the player to release the charge and open the tuck',()=>{
  const g=play('quad'),flat=Math.round(g.contacts[1].time/.005)
  const folded=g.inputs.filter(e=>!(e.key==='KeyS'&&!e.down))
  assert.equal(replay(worlds,meter,folded).at(-1).result.ok,false)
  // Waiting until well past toe-off still costs the fourth flip.
  const late=g.inputs.map(e=>e.at>flat&&e.key==='ArrowRight'?{...e,at:flat+50}:e)
  const end=replay(worlds,meter,late.sort((a,b)=>a.at-b.at)).at(-1)
  assert.ok(!end.result.ok||end.steps[1].flip<3.9)
})

test('a second twist tap during and just after braking never rewrites yaw',()=>{
  const endings=[]
  for(const offset of [-9,-1,0,1]){
    const g=new Pass(worlds,meter)
    let second,previous=0
    const tap=()=>{g.press('ArrowUp');g.release('ArrowUp')}
    for(let i=0;i<900;i++,g.step()){
      if(!i)g.press('Space')
      if(i===556)g.release('Space')
      if(i===680)tap()
      if(g.phase!=='air')continue
      if(second==null)second=i+Math.ceil((g.turns[0].end-g.t)/.005)+offset
      if(i===second)tap()
      assert.ok(g.twist>=previous&&360*(g.twist-previous)<5)
      previous=g.twist
      if(g.twist===1){endings.push(i);break}
    }
    assert.equal(g.twist,1)
    assert.equal(g.halves.length,2)
  }
  assert.ok(Math.max(...endings)-Math.min(...endings)<=4)
})

test('the mount has a triple ceiling and a lost charge never leaks through the hurdle',()=>{
  for(const key of ['KeyS','KeyD']){
    const g=new Pass(worlds,meter)
    for(let i=0;i<1200&&!g.ended;i++,g.step()){
      if(!i)g.press('Space')
      if(i===556){g.release('Space');g.press('ArrowRight')}
      if(i===675){
        assert.ok(g.settingUp)
        g.release('ArrowRight')
        g.press(key)
      }
      if(i===678)assert.equal(g.armed,-1)
      if(g.leg==='Mount'&&g.phase==='air')assert.ok(frame(g,false).roll<4*360)
    }
    assert.equal(g.outcome.ok,false)
  }
  const g=new Pass(worlds,meter)
  for(let i=0;i<720;i++,g.step()){
    if(!i)g.press('Space')
    if(i===556){g.release('Space');g.press('ArrowLeft')}
    if(i===675){g.release('ArrowLeft');g.press('ArrowUp');g.clearKeys()}
  }
  assert.equal(g.phase,'air')
  assert.equal(g.spin,0)
  assert.equal(g.twistGoal,0)
})

test('old Double Mini inputs still replay puck with no compatibility field in the header',()=>{
  const original=play('puck')
  const rows=original.inputs.map(input=>({...input,type:'input'}))
  const settings={...original.settings}
  delete settings.legacyPuck
  let ended=false
  visitPass(settings,meter,rows,undefined,game=>{
    if(!game.ended)return
    ended=true
    assert.deepEqual(game.steps,original.steps)
    assert.deepEqual(game.outcome,original.outcome)
    return false
  })
  assert.ok(ended)
})

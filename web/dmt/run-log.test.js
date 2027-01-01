import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {Pass} from './pass.js'
import {example,replay,stepFrame,visitPass} from './replay.js'
import {runLog} from './run-log.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
function play(settings,drive=example){
  const g=new Pass(settings,meter,clips)
  for(let i=0;i<2400&&!g.ended;i++){
    drive(g,i)
    g.step()
  }
  assert.ok(g.ended)
  return g
}

function saved(g,options){
  const file=runLog(g,options)
  assert.ok(file.endsWith('\n'))
  const rows=file.trimEnd().split('\n').map(JSON.parse)
  const header=rows[0],result=rows.at(-1)
  assert.equal(header.format,'tramped.dmt')
  assert.equal(header.version,1)
  assert.equal(header.tickMs,5)
  for(let i=1;i<rows.length;i++){
    assert.ok(rows[i].at>=(rows[i-1].at??0))
    assert.equal(rows[i].ms,rows[i].at*header.tickMs)
  }
  assert.equal(result.type,'result')
  assert.equal(result.message,g.outcome.message)
  const events=rows.filter(row=>row.type==='input')
  const inputs=events.map(({at,key,down,cancel,twist})=>{
    if(cancel)return {at,cancel}
    return twist===undefined?{at,key,down}:{at,key,down,twist}
  })
  assert.deepEqual(inputs,g.inputs)
  const frames=replay(header.settings,meter,events,clips)
  assert.equal(frames.findIndex(f=>f.ended),result.at)
  assert.deepEqual(frames.at(-1).result,g.outcome)
  assert.deepEqual(frames.at(-1).steps,g.steps)
  return rows
}

test('the saved quad records the two charges, both reversals and the shape at each inversion',()=>{
  const g=play({routine:'quad',unrelated:'private'})
  const options={layout:'touch',arena:'pamplona-2025'}
  const rows=saved(g,options)
  assert.equal(rows[0].arena,options.arena)
  assert.equal(rows[0].layout,options.layout)
  assert.equal(rows[0].settings.unrelated,undefined)
  assert.equal(rows[0].settings.routine,undefined)
  assert.equal(rows[0].settings.auto,true)
  assert.equal(rows[0].settings.rotationVersion,12)
  assert.deepEqual(rows.filter(r=>r.type==='input'&&r.key==='Space').map(r=>r.control),['Run','Jump'])
  assert.deepEqual(rows.filter(r=>r.chargePct!==undefined).map(r=>[r.control,r.chargePct,r.effectiveChargePct,r.canRelease]),
    [['Front',100,100,true],['Back',100,100,true]])
  assert.equal(rows.find(r=>r.control==='Jump').inGreen,true)
  assert.equal(rows.filter(r=>r.type==='contact').length,2)
  const flat=rows.filter(r=>r.type==='takeoff').at(-1)
  assert.equal(flat.powered,true)
  assert.ok(flat.dipCm>50&&flat.bedMs>150)
  assert.ok(!rows.some(r=>r.type==='cue'))
  for(const [leg,turn] of [['Mount',3],['Dismount',4]]){
    const [contact,rebound,takeoff]=rows.filter(r=>r.leg===leg&&['contact','rebound','takeoff'].includes(r.type))
    assert.equal(rebound.type,'rebound')
    assert.ok(contact.ms<rebound.ms&&rebound.ms<takeoff.ms)
    assert.ok(rebound.dipCm>25)
    const top=rows.find(r=>r.type==='inversion'&&r.leg===leg&&r.turn===turn)
    assert.ok(Math.abs(top.rollDeg-(360*turn-180))<5)
    if(leg==='Mount')assert.ok(Math.abs(top.hipDeg)<8&&Math.abs(top.kneeDeg)<8)
    else assert.ok(top.hipDeg>120&&top.kneeDeg>130)
  }
  assert.deepEqual(rows.at(-1).skills.map(s=>s.name),['3× Front pike ½ out','4× Back tuck'])
  g.advance(.8)
  assert.equal(runLog(g,options),rows.map(r=>JSON.stringify(r)+'\n').join(''))
})

test('a paused mount stops at the live tick with both layout and pike still held',()=>{
  const g=new Pass({},meter,clips)
  for(let i=0;i<1200&&!g.keys.has('KeyD');i++){
    if(g.phase==='bed'&&Math.round(g.t*1000)===60){
      g.release('ArrowRight')
      g.press('KeyF')
    }else if(g.phase==='air'&&g.t>=.11)g.press('KeyD')
    else example(g)
    g.step()
  }
  assert.equal(g.leg,'Mount')
  const inputs=g.inputs,at=Math.round(g.total/stepFrame),angle=g.angle
  const mountFrames=[
    {shownMs:at*5-9.7,hipMm:[257,1210],hipPx:[285,410]},
    {shownMs:at*5-4.2,hipMm:[259,1217],hipPx:[286,409]}
  ]
  g.clearKeys()
  assert.ok(g.inputs.at(-1).cancel)
  const rows=runLog(g,{inputs,athlete:'female',mountFrames}).trim().split('\n').map(JSON.parse)
  const paused=rows.at(-1)
  assert.equal(rows[0].athlete,'female')
  assert.equal(paused.type,'paused')
  assert.equal(paused.at,at)
  assert.deepEqual(paused.keys,['KeyF','KeyD'])
  assert.ok(rows.every((r,i)=>!i||r.at>=(rows[i-1].at??0)&&r.at<=at&&r.ms===r.at*5))
  assert.ok(!rows.some(r=>r.type==='result'||r.cancel))
  assert.deepEqual(rows.filter(r=>r.type==='mountFrame').map(r=>r.hipPx),mountFrames.map(r=>r.hipPx))
  const events=rows.filter(r=>r.type==='input')
  assert.equal(events.length,inputs.length)
  let last
  visitPass(rows[0].settings,meter,events,clips,(pass,i)=>{
    last=pass
    return i<paused.at
  })
  assert.equal(last.total,g.total)
  assert.equal(last.angle,angle)
  assert.deepEqual([...last.keys],paused.keys)
})

test('a pause during the run does not invent a jump or a runway miss',()=>{
  const g=new Pass({},meter,clips)
  g.press('Space')
  const rows=runLog(g).trim().split('\n').map(JSON.parse)
  assert.deepEqual(rows.map(r=>r.type),['run','input','paused'])
  assert.equal(rows.at(-1).at,0)
  assert.equal(rows.at(-1).phase,'run')
})

test('a missed hurdle exports the rejected button and focus cancellation without replaying the rejection',()=>{
  const g=new Pass({},meter,clips)
  assert.throws(()=>runLog(g),/Start a run/)
  g.press('Space')
  g.advance(.3)
  g.release('Space')
  g.press('ArrowRight')
  g.clearKeys()
  g.advance(2)
  const rows=saved(g,{ignored:[{at:20,key:'KeyD',phase:'run'}]})
  assert.equal(rows.find(r=>r.type==='ignored').key,'KeyD')
  assert.equal(rows.find(r=>r.control==='Jump').inGreen,false)
  assert.equal(rows.filter(r=>r.cancel).length,1)
  assert.equal(rows.at(-1).message,'Hurdle too early')
})

test('a missed mount retains the completed twist and the landing verdict',()=>{
  const shifted=play({}).inputs.map(e=>{
    if(e.key==='ArrowUp')return {...e,at:e.down?965:975}
    if(e.key==='KeyD'&&!e.down)return {...e,at:970}
    if(e.key==='ArrowRight'&&e.down&&e.at>900)return {...e,at:978}
    return e
  })
  const g=play({},(g,i)=>{
    for(const e of shifted)if(e.at===i)e.down?g.press(e.key):g.release(e.key)
  })
  const rows=saved(g)
  const tap=rows.find(r=>r.key==='ArrowUp'&&r.down)
  assert.equal(tap.heldShape,'pike')
  assert.ok(tap.rollDeg>850)
  assert.equal(rows.at(-1).message,'Rotation unfinished')
  assert.equal(rows.at(-1).twistDeg,180)
})

test('a saved late release distinguishes the held charge from the impulse used on the rise',()=>{
  let strength
  const g=play({},(g,i)=>{
    if(i===0)g.press('Space')
    if(i===400)g.press('ArrowRight')
    if(i===556)g.release('Space')
    if(g.hand&&g.phase==='air'&&g.total-g.turnaround>=.15){
      g.release('ArrowRight')
      strength=g.blockCharge
    }
  })
  const rows=saved(g),release=rows.find(r=>r.chargePct!==undefined)
  assert.equal(release.chargePct,100)
  assert.ok(release.ms>rows.find(r=>r.type==='takeoff').ms)
  assert.ok(release.effectiveChargePct>80&&release.effectiveChargePct<90)
  assert.equal(release.effectiveChargePct,Math.round(strength*10000)/100)
})

test('a saved midair release past grace records zero effective charge and canRelease false',()=>{
  const g=play({},(g,i)=>{
    if(i===0)g.press('Space')
    if(i===400)g.press('ArrowRight')
    if(i===556)g.release('Space')
    if(g.hand&&g.phase==='air'&&g.t>=.20)g.release('ArrowRight')
  })
  const rows=saved(g),release=rows.find(r=>r.chargePct!==undefined)
  assert.equal(release.chargePct,100)
  assert.equal(release.canRelease,false)
  assert.equal(release.effectiveChargePct,0)
  assert.equal(g.steps[0].flip,0)
})

test('recordings made with other physics require the original build',()=>{
  const [header,...rows]=saved(play({}))
  const inputs=rows.filter(r=>r.type==='input')
  for(const rotationVersion of [undefined,1,2,4,9,10,11]){
    const settings={...header.settings,rotationVersion}
    assert.throws(()=>replay(settings,meter,inputs,clips),/original build/)
  }
})

test('input rows alone reproduce a spotter entry and both halves of a split twist',()=>{
  for(const options of [{spotter:true},{routine:'split'}]){
    const rows=saved(play(options))
    assert.equal(rows[0].settings.flatBed,'worlds')
    assert.equal(rows[0].settings.rotationVersion,12)
    assert.deepEqual(rows.filter(r=>r.type==='input'&&r.key==='Space').map(r=>r.control),['Run','Jump'])
    assert.equal(rows.filter(r=>r.type==='takeoff').length,options.spotter?3:2)
    if(options.routine==='split')assert.equal(rows.at(-1).skills[1].name,'3× Back pike ½ in ½ out')
  }
})

test('Worlds records and replays quarter taps queued on the bed alongside a half twist',()=>{
  const g=play({routine:'split'},game=>{
    const t=Math.round(game.t*1000)
    if(game.phase==='bed'&&game.nextLeg==='Dismount'){
      if(t===115||t===140)game.press('ArrowUp',.25)
      if(t===130||t===155)game.release('ArrowUp')
      if(t===115||t===165)return
    }
    example(game)
  })
  const rows=saved(g)
  const turns=rows.filter(row=>row.type==='input'&&row.key==='ArrowUp'&&row.down)
  assert.deepEqual(turns.map(row=>row.control),['Half twist','Quarter twist','Quarter twist','Half twist'])
  assert.equal(rows.at(-1).skills.at(-1).twistDeg,360)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter,poses} from '../flight.js'
import {session} from '../../transition/session.js'
import {savedClips} from '../../transition/saved-clips.mjs'
import {Pass} from './pass.js'
import {example,replay} from './replay.js'
import {runLog} from './run-log.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const worlds={flatBed:'worlds'}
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
  assert.deepEqual(events.map(({at,key,down,cancel})=>cancel?{at,cancel}:{at,key,down}),g.inputs)
  const frames=replay(header.settings,meter,events,clips)
  assert.equal(frames.findIndex(f=>f.ended),result.at)
  assert.deepEqual(frames.at(-1).result,g.outcome)
  assert.deepEqual(frames.at(-1).steps,g.steps)
  return rows
}

test('the saved quad records the two charges, both green windows and each kick-out at 12 o’clock',()=>{
  const g=play({...worlds,routine:'quad',unrelated:'private'})
  const options={layout:'touch',arena:'pamplona-2025'}
  const rows=saved(g,options)
  assert.equal(rows[0].arena,options.arena)
  assert.equal(rows[0].layout,options.layout)
  assert.equal(rows[0].settings.unrelated,undefined)
  assert.equal(rows[0].settings.routine,undefined)
  assert.deepEqual(rows.filter(r=>r.chargePct!==undefined).map(r=>[r.control,r.chargePct,r.canRelease]),
    [['Front',100,true],['Back',100,true]])
  assert.equal(rows.find(r=>r.control==='Jump').inGreen,true)
  assert.equal(rows.filter(r=>r.type==='contact').length,2)
  const flat=rows.filter(r=>r.type==='takeoff').at(-1)
  assert.equal(flat.powered,true)
  assert.ok(flat.dipCm>50&&flat.bedMs>150)
  for(const [leg,turn,action] of [['Mount',3,'half-out'],['Dismount',4,'open']]){
    const cue=rows.find(r=>r.leg===leg&&r.action===action)
    assert.equal(cue.flips,turn)
    assert.ok(cue.ms<cue.kickWindowMs[0]&&cue.kickWindowMs[0]<cue.kickWindowMs[1])
    const top=rows.find(r=>r.type==='inversion'&&r.leg===leg&&r.turn===turn)
    assert.ok(Math.abs(top.rollDeg-(360*turn-180))<5)
    assert.ok(Math.abs(top.hipDeg)<8&&Math.abs(top.kneeDeg)<8)
  }
  assert.deepEqual(rows.at(-1).skills.map(s=>s.name),['3× Front pike ½ out','4× Back tuck'])
  g.advance(.8)
  assert.equal(runLog(g,options),rows.map(r=>JSON.stringify(r)+'\n').join(''))
})

test('a missed hurdle exports the rejected button and focus cancellation without replaying the rejection',()=>{
  const g=new Pass(worlds,meter,clips)
  assert.throws(()=>runLog(g),/Finish a run/)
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

test('a missed mount retains the completed twist even if touchdown cleared the counter',()=>{
  const shifted=play(worlds).inputs.map(e=>{
    if(e.key==='ArrowUp')return {...e,at:e.down?952:962}
    if(e.key==='KeyD'&&!e.down)return {...e,at:957}
    if(e.key==='ArrowRight'&&e.down&&e.at>900)return {...e,at:970}
    return e
  })
  const g=play(worlds,(g,i)=>{
    for(const e of shifted)if(e.at===i)e.down?g.press(e.key):g.release(e.key)
  })
  const rows=saved(g)
  const tap=rows.find(r=>r.key==='ArrowUp'&&r.down)
  assert.equal(tap.heldShape,'pike')
  assert.ok(tap.ms>rows.find(r=>r.action==='half-out').kickWindowMs[1])
  assert.equal(rows.at(-1).message,'Feet first')
  assert.equal(rows.at(-1).twistDeg,180)
})

test('missing Lift shows an unpowered second takeoff and an unfinished dismount',()=>{
  const g=play(worlds,g=>{
    if(g.phase!=='air'||g.leg!=='Mount'||Math.round(g.t*1000)!==400)example(g)
  })
  const rows=saved(g)
  assert.equal(rows.filter(r=>r.type==='takeoff').at(-1).powered,false)
  assert.equal(rows.at(-1).leg,'Dismount')
  assert.equal(rows.at(-1).message,'Rotation unfinished')
  assert.equal(rows.at(-1).twistDeg,0)
})

test('input rows alone reproduce other bed settings, a spotter entry and both halves of a split twist',()=>{
  for(const options of [{flatBed:'current'},{flatBed:'deep'},{...worlds,spotter:true},{...worlds,routine:'split'}]){
    const rows=saved(play(options))
    assert.equal(rows[0].settings.flatBed,options.flatBed)
    assert.equal(rows.filter(r=>r.type==='takeoff').length,options.spotter?3:2)
    if(options.routine==='split')assert.equal(rows.at(-1).skills[1].name,'3× Back pike ½ in ½ out')
  }
})

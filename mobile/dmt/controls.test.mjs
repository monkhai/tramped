import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../../web/flight.js'
import {replay} from '../../web/dmt/replay.js'
import {primaryAction,chargeLabel} from '../../web/dmt/action.js'
import {passDetails} from '../../web/dmt/routines.js'
import {missFeedback} from '../../web/practice-controls.js'
import {passSkills} from '../../web/dmt/skills.js'
import {pads} from '../../web/dmt/pads.js'
import {lesson} from './coach.mjs'
import {available} from './feedback.mjs'

test('one thumb can slide shapes while another charges exactly one flip',()=>{
  const events=[]
  const pad=pads((...event)=>events.push(event))
  pad.down(4,'ArrowRight',10)
  pad.down(5,'ArrowLeft',11)
  pad.up(5,12)
  pad.down(2,'KeyS',14)
  pad.down(3,'KeyD',15)
  pad.slide(2,'KeyD',16)
  pad.slide(4,'ArrowLeft',17)
  pad.up(4,18)
  pad.down(4,'ArrowUp',19)
  pad.up(2,20)
  pad.up(4,21)
  assert.deepEqual(events,[
    ['ArrowRight',true,10],['KeyS',true,14],['KeyS',false,16],['KeyD',true,16],
    ['ArrowRight',false,18],['ArrowUp',true,19],['KeyD',false,20],['ArrowUp',false,21]
  ])
})

test('cancelling a charge cannot commit a flip and rejected touches never own a pad',()=>{
  const events=[]
  const pad=pads((key,down)=>key==='KeyD'?false:events.push([key,down]))
  pad.down(1,'KeyD')
  assert.equal(pad.owns(1),false)
  pad.down(1,'ArrowRight')
  pad.clear()
  pad.up(1)
  assert.deepEqual(events,[['ArrowRight',true]])
})

test('the two-thumb lesson replays real inputs and lands a double front pike half-out',()=>{
  const meter=bodyMeter()
  const events=lesson(meter)
  const frames=replay({},meter,events)
  assert.deepEqual(events.filter(e=>e.key==='Space').map(e=>[e.at,e.down]),[[0,true],[556,false]])
  const green=frames[555]
  assert.ok(green.x>green.window.early&&green.x<green.window.late)
  assert.equal(primaryAction(green),'Jump')
  assert.equal(available(green,'ArrowUp'),false)
  assert.equal(available(green,'KeyD'),false)
  assert.equal(available(green,'ArrowRight'),true)
  assert.equal(chargeLabel(frames[689],'ArrowRight'),'100%')
  assert.equal(chargeLabel(frames[832],'ArrowRight'),'')
  const last=frames.at(-1)
  assert.equal(last.result.message,'Stuck it')
  assert.equal(last.result.zone,'A')
  assert.match(passDetails(last,true),/^2× front pike ½ out\s+\/\s+Straight$/)
  assert.equal(passSkills(last.steps),'Half out pike  /  Straight jump')
  assert.equal(last.steps[0].twist,.5)
  assert.ok(Math.abs(last.steps[0].flip-2)<.05)
})

test('Worlds confirms the selected pike and partial charge through the push',()=>{
  const meter=bodyMeter(),options={flatBed:'worlds'}
  const frames=replay(options,meter,lesson(meter,undefined,options))
  const push=frames.filter(f=>f.armed&&f.phase==='bed')
  assert.ok(push.length>10)
  for(const f of push){
    assert.equal(f.shape,'pike')
    assert.equal(chargeLabel(f,'ArrowRight'),'76%')
    assert.equal(chargeLabel(f,'ArrowLeft'),'')
  }
  assert.equal(chargeLabel(frames.find(f=>f.flight),'ArrowRight'),'')
  assert.equal(frames.at(-1).result.message,'Stuck it')
})

test('a miss reports the angle in either direction without prescribing a button press',()=>{
  for(const sign of [-1,1]){
    const message='Rotation unfinished'
    const miss=angle=>passDetails({result:{ok:false,message},
      reason:missFeedback({reason:message,flip:sign*angle/360})},true)
    assert.equal(miss(1048),'1048° · 32° short of 1080°')
    assert.equal(miss(1470),'1470° · 30° past 1440°')
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyMeter} from '../../web/flight.js'
import {replay} from '../../web/dmt/replay.js'
import {primaryAction} from '../../web/dmt/action.js'
import {pads} from './pads.mjs'
import {lesson} from './coach.mjs'
import {atGreen,available,details,guide,position} from './feedback.mjs'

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
  assert.deepEqual(events.filter(e=>e.key==='Space').map(e=>[e.at,e.down]),[[0,true],[556,false],[859,true]])
  const green=frames[555]
  assert.ok(atGreen(green))
  assert.ok(position(green.x)>position(green.window.early))
  assert.ok(position(green.x)<position(green.window.late))
  assert.equal(guide(green)[0],'Jump now')
  assert.equal(primaryAction(green),'Jump')
  assert.equal(available(green,'ArrowUp'),false)
  assert.equal(available(green,'KeyD'),false)
  assert.equal(available(green,'ArrowRight'),true)
  assert.equal(guide(frames[689])[0],'Release Front')
  assert.equal(guide(frames[832])[0],'Tap ½ Twist')
  const last=frames.at(-1)
  assert.equal(last.result.message,'Stuck it')
  assert.equal(last.result.zone,'A')
  assert.match(details(last),/^2× front pike ½ out\s+\/\s+Straight$/)
  assert.equal(last.steps[0].twist,.5)
  assert.ok(Math.abs(last.steps[0].flip-2)<.05)
})

test('Worlds confirms the selected pike and partial charge through the push',()=>{
  const meter=bodyMeter(),options={flatBed:'worlds'}
  const frames=replay(options,meter,lesson(meter,undefined,options))
  const push=frames.filter(f=>f.armed&&f.phase==='bed')
  assert.ok(push.length>10)
  for(const f of push){
    const [cue,,power]=guide(f)
    assert.equal(cue,'Pike set')
    assert.equal(power,'76%')
  }
  const half=frames.find(f=>f.halfOut===2)
  assert.equal(guide(half)[0],'Tap ½ Twist')
  assert.equal(frames.at(-1).result.message,'Stuck it')
})

test('a miss tells the player which way to adjust the opening in either direction',()=>{
  for(const sign of [-1,1]){
    const miss=angle=>details({worlds:true,result:{ok:false,message:'Rotation unfinished',angle:sign*angle}})
    assert.match(miss(1048),/32° short · Hold your shape longer/)
    assert.match(miss(1470),/30° past upright · Open sooner/)
  }
})

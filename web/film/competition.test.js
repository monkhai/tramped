import assert from 'node:assert/strict'
import test from 'node:test'
import {championships,arenaById,gym} from '../arenas/catalog.js'
import {platformPad} from '../arenas/platforms.js'
import {mat,matLength,runway} from '../dmt/course.js'
import {championship} from './format.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {eventFloor,layout,matEdges,rowSpacing} from './competition.js'

const sports=['trampoline','dmt']
const plan=(id,sport='trampoline')=>layout(eventFloor(arenaById(id)),sport)

test('the web competition survey covers the catalogue without repainting the shared kits',()=>{
  const shared=structuredClone(championships),styles=new Set()
  assert.equal(eventFloor(gym),gym)
  assert.equal(eventFloor(null),null)
  for(const raw of championships){
    const event=eventFloor(raw)
    assert.notEqual(raw,event,raw.id)
    assert.ok(event.stand&&!styles.has(event.stand),raw.id)
    styles.add(event.stand)
    for(const key of ['id','city','venue','year','edition','series','winner','colors','art']){
      assert.deepEqual(event[key],raw[key],raw.id+' '+key)
    }
    for(const key of ['floor','desk','pad','mat','runway']){
      assert.match(event[key],/^#[0-9a-f]{6}$/i,raw.id+' '+key)
    }
    for(const sport of sports)layout(event,sport)
  }
  assert.deepEqual(championships,shared)
})

test('each pair has its own end decks and continuous foam between adjacent beds',()=>{
  for(const {id} of championships)for(const sport of sports){
    const p=plan(id,sport)
    const beds=p.mini?p.beds:[{x:0,z:0},...p.beds]
    const key=id+' '+sport
    assert.equal(beds.length,id==='st-petersburg-2012'?2:4,key)
    assert.equal(beds.length,p.columns.length*2,key)
    assert.ok(Math.abs(rowSpacing-TRAMPOLINE.width-2)<.06)
    const mats=p.columns.map((x,i)=>{
      assert.deepEqual(beds.filter(b=>b.x===x).map(b=>b.z),[p.z,p.z-rowSpacing],key)
      const [l,r]=matEdges(p,i)
      const end=platformPad.x+platformPad.length/2
      assert.ok(-l>end&&r>end,key)
      if(!p.mini&&!i)assert.deepEqual([l,r],[-5.84,5.84],key)
      return [x+l,x+r]
    }).sort(([a],[b])=>a-b)
    if(mats.length===2){
      const aisle=mats[1][0]-mats[0][1]
      assert.ok(Math.abs(aisle-Math.max(0,Math.abs(p.columns[0]-p.columns[1])-11.68))<1e-6,key)
    }
  }
})

test('the track, Double Mini, mats and full-size beds occupy separate strips of carpet',()=>{
  for(const {id} of championships)for(const sport of sports){
    const {mini,z,strip,secondary,track,judges}=plan(id,sport)
    // Include the wider 3 m tumbling landing mat at the end of the strip,
    // and the one-metre foam on both sides of the 1.9 m Double Mini.
    const zones=[[z-rowSpacing-3.19,z+(mini?2.93:3.55),'beds']]
    if(mini)zones.push([-1.95,1.95,'active DMT'])
    if(judges)zones.push(mini?[-4.85,-2.98,'judges']:[4.54,6.41,'judges'])
    if(strip!==null)zones.push([strip-1.5,strip+1.5,'tumbling'])
    if(secondary!==null)zones.push([secondary-1.95,secondary+1.95,'spare DMT'])
    assert.equal(Boolean(track),strip!==null,id)
    zones.sort(([a],[b])=>a-b)
    let end=mini?-16.78:-15.72
    for(const [a,b,what] of zones){
      assert.ok(a>end,id+' '+sport+' clearance at '+what)
      end=b
    }
  }
})

test('lane order and the direction of the run follow the selected event and viewpoint',()=>{
  for(const id of ['nanjing-2026','pamplona-2025','tokyo-2019']){
    const a=plan(id),b=plan(id,'dmt')
    assert.ok(a.secondary<a.strip&&a.strip<0,id)
    assert.equal(a.finish,1)
    assert.equal(b.finish,-1)
    assert.ok(b.strip>b.z&&b.strip<0,id)
    assert.equal(b.secondary,null)
  }
  for(const id of ['baku-2021','guimaraes-2024','baku-2018']){
    const a=plan(id)
    assert.ok(a.strip<a.secondary&&a.secondary<0,id)
    assert.ok(plan(id,'dmt').strip>0)
  }
  assert.equal(plan('sofia-2017','dmt').judges,true)
  assert.equal(plan('st-petersburg-2012').track,'green')
  assert.equal(plan('pamplona-2025').track,'red')
})

test('the camera-side passes leave space for the active bed and judging table',()=>{
  for(const id of ['birmingham-2011','odense-2015','sofia-2017','st-petersburg-2018','portimao-2026']){
    const a=plan(id),b=plan(id,'dmt'),event=eventFloor(arenaById(id))
    assert.ok(a.secondary>5.5,id)
    const dir=event.leftLanding?-1:1
    assert.ok(Math.abs(event.offset-dir*(runway+mat))<championship.half,id)
    assert.ok(Math.abs(event.offset+dir*(matLength+2))<championship.half,id)
    if(id==='st-petersburg-2018'){
      assert.ok(a.strip>0&&a.strip<a.secondary&&b.strip<0)
    }else if(a.track){
      assert.ok(a.strip>a.secondary&&b.strip>0,id)
    }
  }
  assert.equal(plan('odense-2015').finish,1)
  assert.equal(plan('sofia-2017').finish,-1)
  assert.equal(plan('sofia-2017','dmt').finish,1)
})

test('historic red beds and landing covers do not follow the modern blue presets',()=>{
  for(const [then,now] of [['birmingham-2011','birmingham-2023'],['guimaraes-2014','guimaraes-2024']]){
    const old=eventFloor(arenaById(then)),modern=eventFloor(arenaById(now))
    assert.notEqual(old.pad,modern.pad)
    assert.notEqual(old.runway,modern.runway)
    assert.ok(old.landing&&old.zoneB)
    assert.equal(modern.zoneB,undefined)
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {championships,arenaById,gym} from '../arenas/catalog.js'
import {platformPad} from '../arenas/platforms.js'
import {mat,matLength,runway} from '../dmt/course.js'
import {championship} from './format.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {eventFloor,layout,halfDeck,rowSpacing} from './competition.js'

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
    assert.equal(beds.length,4,key)
    assert.equal(beds.length,p.columns.length*2,key)
    assert.ok(Math.abs(rowSpacing-TRAMPOLINE.width-2)<.06)
    assert.ok(halfDeck>platformPad.x+platformPad.length/2,key)
    for(const x of p.columns){
      assert.deepEqual(beds.filter(b=>b.x===x).map(b=>b.z),[p.z,p.z-rowSpacing],key)
      assert.ok(Math.abs(x-p.mid)+8.5<p.half,key+' outer wings')
    }
    if(p.columns.length===2){
      const gap=Math.abs(p.columns[1]-p.columns[0])-2*halfDeck
      assert.ok(gap>.3&&gap<3.3,key+' enough room for the infill')
    }
  }
})

test('the track, Double Mini, mats and full-size beds occupy separate strips of carpet',()=>{
  for(const {id} of championships)for(const sport of sports){
    const event=eventFloor(arenaById(id))
    const {mini,z,strip,secondary,track,jury,apronHalf:radius,rear,near,trackEnd,finish,mid,half}=plan(id,sport)
    const key=id+' '+sport
    const zones=[[z-rowSpacing-3.55,z+3.55,'beds']]
    if(mini)zones.push([-radius,radius,'active DMT'])
    if(jury){
      const distance=Math.min(...plan(id,sport).columns.map(x=>Math.abs(jury.x-x)))-jury.width/2
      if(distance>halfDeck+2.66)assert.ok(Math.abs(jury.x-mid)+jury.width/2<half-1.5,key)
      else zones.push([jury.z-1.48,jury.z+.39,'judges'])
    }
    if(strip!==null){
      zones.push([strip-1.5,strip+1.5,'tumbling'])
      for(const u of [-36,8])assert.ok(Math.abs(trackEnd+finish*u-mid)<half-2.7,key+' tumbling end')
    }
    if(secondary!==null){
      zones.push([secondary-radius,secondary+radius,'spare DMT'])
      const dir=event.leftLanding?-1:1
      for(const u of [-runway-mat,matLength+2]){
        assert.ok(Math.abs(event.course[0]+dir*u-mid)<half-2.7,key+' Double Mini end')
      }
    }
    assert.equal(Boolean(track),strip!==null,key)
    zones.sort(([a],[b])=>a-b)
    let end=1.72-rear
    for(const [a,b,what] of zones){
      assert.ok(a>end,key+' clearance at '+what+' '+a+' after '+end)
      end=b
    }
    assert.ok(end<near,key)
    assert.ok(near>=championship.near&&rear>=championship.rear,key)
  }
})

test('every judging platform fits between the walls and clears all apparatus and other tiers',()=>{
  for(const {id} of championships)for(const sport of sports){
    const p=plan(id,sport),key=id+' '+sport
    const clear=p.columns.map(x=>[x-8.5,x+8.5,p.z-rowSpacing-3.55,p.z+3.55,'beds'])
    function lane(z,w,name){
      if(z!==null)clear.push([-Infinity,Infinity,z-w,z+w,name])
    }
    lane(p.mini?0:p.secondary,p.apronHalf,'Double Mini')
    lane(p.strip,1.5,'tumbling')
    for(const {x,z,width,back} of p.desks){
      const l=x-width/2-.135,r=x+width/2+.135
      const b=z-(back?.4:1.48),f=z+(back?1.48:.4)
      assert.ok(l>p.mid-p.half+2.7&&r<p.mid+p.half-2.7,key+' end aisle')
      assert.ok(b>1.35-p.rear&&f<p.near,key+' back aisle')
      for(const [left,right,back,front,name] of clear){
        assert.ok(l>right||r<left||b>front||f<back,key+' judging platform at '+name)
      }
      clear.push([l,r,b,f,'other tier'])
    }
  }
})

test('both games use the same distances from the landing to every bed and lane',()=>{
  for(const raw of championships){
    const event=eventFloor(raw)
    if(!event.course)continue
    const a=plan(raw.id),b=plan(raw.id,'dmt')
    const [landing,across]=event.course
    const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,raw.id+' '+a+' vs '+b)
    assert.equal(a.secondary,across)
    assert.equal(b.secondary,null)
    assert.equal(b.endSide,a.endSide*(event.leftLanding?-1:1),raw.id)
    near(b.endZ,(a.endZ-across)*Math.sign(across))
    const sign=event.leftLanding?-1:1
    for(const {x,z} of [{x:0,z:0},...a.beds]){
      assert.ok(b.beds.some(bed=>Math.abs(bed.x-mat-(x-landing)*sign)<1e-6&&
        Math.abs(bed.z-(z-across)*Math.sign(across))<1e-6),raw.id)
    }
    if(a.track){
      near(b.strip,(a.strip-across)*Math.sign(across))
      near(b.trackEnd,mat+(a.trackEnd-landing)*sign)
      assert.equal(b.finish,a.finish*sign)
    }
  }
})

test('Tokyo 2019 keeps both pairs, the white track and the opposing run on Appendix 4a marks',()=>{
  const a=plan('tokyo-2019'),b=plan('tokyo-2019','dmt')
  assert.deepEqual(a.columns,[0,13])
  assert.equal(a.secondary,-21.65)
  assert.equal(a.strip,-14.85)
  assert.equal(a.trackEnd,19.5)
  assert.equal(a.finish,1)
  assert.equal(b.finish,-1)
  assert.ok(Math.abs(b.strip+6.8)<1e-6)
  assert.ok(Math.abs(b.z+16.55)<1e-6)
  assert.ok(Math.abs(b.columns[0]+4-mat)<1e-6)
  assert.ok(a.rear>29&&b.rear>30)
})

test('event drawings determine the inside lane and the end of the two runs',()=>{
  for(const id of ['tokyo-2019','pamplona-2025','nanjing-2026','sofia-2022','st-petersburg-2018','sochi-2021']){
    assert.ok(plan(id,'dmt').strip<0,id)
  }
  for(const id of ['birmingham-2023','daytona-beach-2014','odense-2015','baku-2018','baku-2021','guimaraes-2024']){
    assert.ok(plan(id,'dmt').strip>0,id)
  }
  for(const id of ['odense-2015','daytona-beach-2014','sofia-2017']){
    assert.equal(plan(id,'dmt').finish,1,id)
  }
  assert.ok(Math.abs(plan('sofia-2017','dmt').jury.z+4.18)<1e-6)
  for(const id of ['sofia-2017','birmingham-2011','odense-2015','daytona-beach-2014']){
    const {course:[x,z],leftLanding}=eventFloor(arenaById(id))
    const a=plan(id).jury,b=plan(id,'dmt').jury
    assert.equal(b.x,mat+(a.x-x)*(leftLanding?-1:1),id)
    assert.equal(b.z,a.z-z,id)
    assert.equal(b.width,a.width,id)
    assert.ok(b.z<-4,id)
  }
  for(const id of ['st-petersburg-2012','sofia-2013']){
    const a=plan(id),b=plan(id,'dmt')
    assert.equal(a.track,'ice')
    assert.equal(a.finish,1)
    assert.ok(a.secondary>0?a.strip>a.secondary:a.strip<a.secondary,id)
    assert.ok(b.strip>0,id)
  }
  assert.equal(plan('birmingham-2011').track,'claret')
  assert.equal(plan('birmingham-2011').finish,-1)
  assert.equal(plan('pamplona-2025').track,'red')
})

test('Portuguese floor plans put the two approaches at opposite ends of the two halls',()=>{
  const a=plan('guimaraes-2024'),b=plan('portimao-2026')
  assert.deepEqual(a.columns,[0,13])
  assert.deepEqual(b.columns,[0,-13])
  assert.equal(a.finish,1)
  assert.equal(b.finish,-1)
  assert.equal(a.secondary,12.85)
  assert.equal(b.secondary,7.04)
  for(const [p,w] of [[a,30],[b,31.72]]){
    assert.deepEqual(p.desks.map(d=>d.width),[w,w])
    assert.deepEqual(p.desks.map(d=>d.height),[1.2,1.7])
  }
})

test('historic red beds and landing covers do not follow the modern blue presets',()=>{
  for(const [then,now] of [['birmingham-2011','birmingham-2023'],['guimaraes-2014','guimaraes-2024']]){
    const old=eventFloor(arenaById(then)),modern=eventFloor(arenaById(now))
    assert.notEqual(old.pad,modern.pad)
    assert.notEqual(old.runway,modern.runway)
    assert.ok(old.landing&&old.zoneB)
    assert.notEqual(modern.zoneB,old.zoneB)
  }
})

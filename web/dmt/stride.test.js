import test from 'node:test'
import assert from 'node:assert/strict'
import {createAthlete} from '../../pose/athlete.js'
import {bodyMeter} from '../flight.js'
import {displayRig} from '../visuals/rig.js'
import {measure} from '../anatomy.js'
import {Pass,TrialPass} from './pass.js'
import {frame,replay,stepFrame} from './replay.js'
import {between} from './presentation.js'
import {impact} from './sound.js'
import {footProfile} from './landing-motion.js'
import {stepIndex,strikeX,runPhase} from './approach.js'
import {stride} from './stride.js'
import {entryAnchor} from './entry-contact.js'
import {along,bed} from './course.js'
import {offsetAt} from './apparatus.js'

const meter=bodyMeter(),profile=footProfile(meter)
const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,a+' ≠ '+b)
const deg=180/Math.PI

test('a planted foot changes sides on the same tick as the existing step sound',()=>{
  for(let i=1;i<=12;i++){
    const x=strikeX(i)
    near(2*(runPhase(x)+.005),i)
    assert.equal(stepIndex(x-.000001),i-1)
    assert.equal(stepIndex(x+.000001),i)
    const state={phase:'run',run:true,vx:7}
    const event=impact({...state,total:0,x:x-.000001},{...state,total:stepFrame,x:x+.000001})
    assert.equal(event[0],'step')
  }
})

test('the fitted runner rolls through support with under 5 mm of slip and no knee pop',()=>{
  const rig=displayRig(),plants=[]
  let previous
  for(const f of replay({},meter)){
    if(!f.run)break
    const legs=stride(f)
    rig.applyPose(legs.pose,false,0,legs)
    const y=Math.max(legs.hipHeight,-measure(rig).minY)
    near(y,legs.hipHeight,.0005)
    const knees=rig.sides.map(side=>-side.knee.rotation.z*deg)
    if(previous)knees.forEach((a,i)=>near(a,previous[i],7))
    previous=knees
    // Measure the fitted ankle in world space. Subtract the distance
    // travelled by rolling over the curved sock, which is not slippage.
    const i=stepIndex(f.x),side=rig.sides[i%2],m=side.ankle.matrixWorld.elements
    const pitch=(side.thigh.rotation.z+side.knee.rotation.z+side.ankle.rotation.z)*deg-legs.pose.lean
    const sole=profile(pitch)
    if(Math.abs(m[13]+y-sole.h)<.006)(plants[i]??=[]).push(f.x+m[12]-sole.dx)
  }
  assert.equal(plants.length,10)
  for(const samples of plants){
    assert.ok(samples.length>=20)
    assert.ok(Math.max(...samples)-Math.min(...samples)<.005)
  }
})

test('all 33 jump timings preserve the last stride, knee drive, gather and overhead block',()=>{
  for(const flatBed of ['current','worlds'])checkEntry(flatBed)
})
function checkEntry(flatBed){
  const rig=createAthlete({contactsOnly:true})
  const runner=new Pass({},meter)
  runner.press('Space')
  let count=0
  for(let tick=0;runner.phase==='run'&&runner.x<=runner.window.late;tick++,runner.step()){
    if(runner.x<runner.window.early)continue
    const g=new Pass({flatBed},meter)
    g.press('Space')
    for(let j=0;j<tick;j++)g.step()
    const running=stride(g)
    g.release('Space')
    const release=stride(g)
    near(running.hipHeight,release.hipHeight)
    for(const part of ['near','far','pose']){
      for(const key in running[part])near(running[part][key],release[part][key])
    }
    let previous,drive=false,wide=false,block=false,reach=false
    for(let n=0;n<200&&g.phase!=='air';n++,g.step()){
      const s=frame(g,false),legs=stride(s)
      const paired=legs?.placement?.contact
      rig.applyPose(legs?.pose??g.pose,true,0,paired?null:legs)
      const angles=rig.sides.flatMap(side=>
        ['thigh','knee','ankle','shoulder','elbow'].map(j=>side[j].rotation.z*deg))
      // Even during the roll from a flat foot to fully pointed toes,
      // no joint needs a one-tick correction to the takeoff pose.
      if(previous)angles.forEach((a,i)=>near(a,previous[i],i%5===2?9:7))
      previous=angles
      if(s.phase==='hurdle'){
        assert.ok(legs?.placement)
        if(legs.near.hip>85&&legs.far.hip<20&&legs.near.shoulder>135)drive=true
        if(drive&&legs.pose.spread>55&&legs.far.knee>105)wide=true
      }else if(paired){
        if(!s.t){
          for(const {ankle} of rig.sides){
            const m=ankle.matrixWorld.elements
            assert.ok(m[12]>.4&&m[12]<.46)
            assert.ok(Math.abs(m[14])>.10)
          }
          reach=true
        }
        if(s.depth>.24&&legs.pose.shoulder>160)block=true
      }
    }
    assert.deepEqual([drive,wide,reach,block],[true,true,true,true])
    assert.equal(g.phase,'air')
    assert.equal(stride(frame(g,false)),null)
    count++
  }
  assert.equal(count,33)
}

test('the running grip opens during the hurdle and cannot leak into the next pose on a seek',()=>{
  const rig=displayRig(),frames=replay({},meter)
  const mesh=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  function surface(pose,legs){
    rig.applyPose(pose,false,0,legs)
    return mesh.geometry.attributes.position.array.slice()
  }
  const bed=frames.find(f=>f.phase==='bed')
  const contact=stride(bed)
  const entry=surface(contact.pose,null)
  const arms=stride(frames.find(f=>f.run&&f.vx>7))
  const open=surface(arms.pose,{...arms,grip:0})
  const curled=surface(arms.pose,arms)
  assert.ok(curled.some((v,i)=>Math.abs(v-open[i])>.025))
  assert.deepEqual(surface(stride(bed).pose,null),entry)
  const launch=frames.findIndex(f=>f.phase==='hurdle')
  let last=arms.grip
  for(const f of frames.slice(launch,launch+26)){
    const legs=stride(f)
    assert.ok(legs.grip>=0&&legs.grip<=last)
    last=legs.grip
  }
  assert.equal(last,0)
})

test('both fitted soles load the incline together through compression and extension',()=>{
  const rig=displayRig(),socks=[]
  for(const {ankle} of rig.sides)ankle.traverse(m=>{
    if(m.material?.name==='Rib knit socks')socks.push(m)
  })
  assert.equal(socks.length,2)
  for(const [flatBed,arrow] of [['current'],['worlds'],['worlds','ArrowRight'],['worlds','ArrowLeft']])
  for(const tick of [541,556,573]){
    const g=new Pass({flatBed},meter)
    g.press('Space')
    let loaded=0
    for(let i=0;i<tick+180&&g.phase!=='air';i++,g.step()){
      if(i===tick){
        g.release('Space')
        if(arrow)g.press(arrow)
      }
      if(g.phase!=='bed')continue
      if(arrow&&g.hand&&g.t>=.055)g.release(arrow)
      const f=frame(g),legs=stride(f)
      if(f.hullY>0)continue
      assert.ok(legs.placement.contact)
      rig.applyPose(legs.pose)
      const {center}=measure(rig,'center')
      const at=entryAnchor(f,rig,center,legs.placement)
      const cos=Math.cos(f.angle),sin=Math.sin(f.angle)
      for(const sock of socks){
        const m=sock.matrixWorld.elements,p=sock.geometry.attributes.position.array
        let gap=Infinity
        for(let k=0;k<p.length;k+=3){
          const a=p[k],b=p[k+1],c=p[k+2]
          const x=m[12]+m[0]*a+m[4]*b+m[8]*c-center.x
          const y=m[13]+m[1]*a+m[5]*b+m[9]*c-center.y
          const u=at.x+cos*x-sin*y
          const h=at.y+sin*x+cos*y
          const z=m[14]+m[2]*a+m[6]*b+m[10]*c
          const v=z/(1-.10*Math.abs(at.patch.level))
          gap=Math.min(gap,h-bed(u)-offsetAt(f,along(u),u,v,at.patch))
        }
        near(gap,0,.001)
      }
      assert.deepEqual(f.surface.heights,g.surface.heights)
      loaded++
    }
    assert.ok(loaded>=(flatBed==='worlds'?25:28))
    if(arrow)assert.ok(Math.abs(g.angle)>.24)
  }
})

test('a jump outside the green band keeps both feet planted as the mount loads',()=>{
  const rig=displayRig()
  function position(f){
    const legs=stride(f)
    assert.ok(legs?.placement)
    rig.applyPose(legs.pose,true,0,legs.placement.contact?null:legs)
    const {center}=measure(rig,'center')
    const at=entryAnchor(f,rig,center,legs.placement)
    const x=joint=>{
      const m=joint.matrixWorld.elements
      return at.x+Math.cos(f.angle)*(m[12]-center.x)-Math.sin(f.angle)*(m[13]-center.y)
    }
    return {ankles:rig.sides.map(side=>x(side.ankle)),hip:x(rig.joints.hip)}
  }
  // In the recorded jump (tick 577) the pike started 115 ms before
  // contact, with the front charge released 40 ms into compression.
  for(const jump of [529,538,576,577,580,590,595]){
    const g=new TrialPass({},meter)
    let last,first,prev,bottom
    for(let i=0;i<800&&g.phase!=='air'&&!g.ended;i++,g.step()){
      if(i===0)g.press('Space')
      if(i===286)g.press('ArrowRight')
      if(i===jump)g.release('Space')
      if(i===jump+88)g.press('KeyD')
      if(g.phase==='bed'&&Math.round(g.t*1000)===40)g.release('ArrowRight')
      if(g.phase==='hurdle')last=frame(g)
      if(g.phase!=='bed')continue
      const f=frame(g),here=position(f)
      if(!first){
        assert.ok(g.releaseX<g.window.early||g.releaseX>g.window.late)
        if(jump===577)assert.equal(i,688)
        prev=position(between(last,f,.95))
        here.ankles.forEach((x,j)=>near(x,prev.ankles[j],.003))
        first=here
      }
      for(const [j,x] of here.ankles.entries()){
        // The ankle can travel forward as the heel lifts.
        if(g.t<=.055)near(x,first.ankles[j],.002)
        assert.ok(x>=prev.ankles[j]-.003&&x>=first.ankles[j]-.002)
      }
      assert.ok(here.hip>prev.hip)
      prev=here
      if(g.stage==='rebound'){
        bottom=i
        break
      }
    }
    assert.ok(bottom,'missing rebound at '+jump)
    if(jump===577)assert.equal(bottom,704)
  }
})

// The entry has no yaw yet. Use the actual fitted sock geometry and
// the same pivot as the renderer, including fractional replay ticks.
function mountPosition(rig,f){
  const legs=stride(f),pose=legs?.pose??f.pose
  assert.ok(Object.values(pose).every(Number.isFinite),'invalid pose at '+f.total)
  rig.applyPose(pose,false,f.puckWeight??0,legs?.placement?.contact?null:legs)
  const {center}=measure(rig,'center')
  const at=legs?.placement?entryAnchor(f,rig,center,legs.placement):{x:f.x,y:f.airY}
  const sin=Math.sin(f.angle),cos=Math.cos(f.angle)
  const point=joint=>{
    const m=joint.matrixWorld.elements,x=m[12]-center.x,y=m[13]-center.y
    return {x:at.x+cos*x-sin*y,y:at.y+sin*x+cos*y}
  }
  return {ankle:point(rig.sides[0].ankle),head:point(rig.joints.head),hip:point(rig.joints.hip)}
}

test('Worlds fitted ankles descend and rise continuously at all 67 accepted jump ticks',()=>{
  const rig=displayRig()
  const ankleY=f=>mountPosition(rig,f).ankle.y
  for(let tick=529;tick<=595;tick++){
    const g=new Pass({flatBed:'worlds'},meter)
    g.press('Space')
    for(let i=0;i<tick;i++)g.step()
    g.release('Space')
    let last
    while(g.phase==='hurdle'){
      last=frame(g,false)
      g.step()
    }
    assert.equal(g.phase,'bed')
    const contact=frame(g,false),at=ankleY(contact)
    near(ankleY(between(last,contact,.99999)),at,.0025)
    const drop=ankleY(last)-at
    assert.ok(drop>.015&&drop<.030,`release ${tick}, contact drop ${drop}`)
    let previous
    while(g.phase==='bed'){
      const f=frame(g,false)
      if(f.extension>.95){
        const y=ankleY(f)
        if(previous!=null)near(y-previous,.036,.014)
        previous=y
      }
      g.step()
    }
    assert.equal(g.phase,'air')
    near(ankleY(frame(g,false))-previous,.041,.018)
  }
})

test('the free edge supports a charged mount through the whole stroke, including a queued puck twist',()=>{
  const rig=displayRig()
  for(const [tick,arrow,release,twist] of [
    [529,'ArrowRight',40,false],[529,'ArrowLeft',110,true],
    [532,'ArrowRight',65,true],[555,'ArrowLeft',65,true],[592,'ArrowRight',40,false]
  ]){
    const g=new TrialPass({legacyPuck:true},meter)
    g.press('Space')
    g.press(arrow)
    for(let i=0;i<tick;i++)g.step()
    g.release('Space')
    g.press(twist?'KeyA':'KeyD')
    while(g.phase==='hurdle')g.step()
    assert.equal(g.phase,'bed')
    let previous,last
    while(g.phase==='bed'){
      const ms=Math.round(g.t*1000)
      if(ms===release)g.release(arrow)
      if(twist&&ms===50)g.press('ArrowUp')
      last=frame(g)
      const here=mountPosition(rig,last)
      if(last.extension>0&&previous)assert.ok(here.ankle.y>=previous.ankle.y-.002,
        'second dip at jump '+tick+', '+ms+' ms')
      previous=here
      g.step()
    }
    const air=frame(g)
    assert.ok(air.flight&&air.flipped)
    assert.equal(air.turning,twist)
    if(twist)assert.equal(g.turns[0].shape,'puck')
    const first=mountPosition(rig,air)
    assert.ok(Math.abs(first.head.x-previous.head.x)<.055,'head snapped at '+tick)
    const limit=mountPosition(rig,between(last,air,.99999))
    for(const joint of ['ankle','hip','head']){
      near(limit[joint].x,first[joint].x,.001)
      near(limit[joint].y,first[joint].y,.001)
    }
  }
})

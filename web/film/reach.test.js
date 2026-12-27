import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {sockSupport} from '../anatomy.js'
import {poses} from '../flight.js'
import {createPracticeFlight} from '../practice-mode.js'
import {standingPlane} from '../spring-bed.js'
import {seatDrop,strongHeightRun,strongTripleTuck} from '../spring-demo.js'
import {fittedPose} from '../visuals/positions.js'
import {displayRig} from '../visuals/rig.js'
import {seatView} from '../visuals/seat.js'
import {springFrame} from '../visuals/spring-frame.js'
import {reach} from './reach.js'

const clips=session(poses,await savedClips()).clips
const flight=()=>createPracticeFlight(undefined,clips)
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`)
const channels=['shoulder','spread','elbow','wrist','neck']

// Both endpoints of the interpolation interval are useful at a phase
// boundary. Sample them without advancing or rewinding the live clock.
function sample(game,u=1){
  const g=Object.assign(Object.create(game),{buffer:game.stepSize*u})
  const frame=Object.freeze({...springFrame(g),count:g.count,stroke:g.stroke,
    time:g.total-(g.previousFrame?g.stepSize*(1-g.fraction):0),incomingSpin:g.incomingSpin,
    firstDrop:g.phase==='ready'||g.starting,finishing:!!g.outBounce?.pose,
    depth:g.depth,clearance:g.clearance})
  const pose=Object.freeze({...seatView(frame,()=>0)})
  const draw=reach(pose,frame)
  return {frame,pose,draw,aim:draw.neck-pose.neck}
}

function match(a,b){
  for(const key of channels)near(a.draw[key],b.draw[key])
}

const position=joint=>new Vector3().setFromMatrixPosition(joint.matrixWorld)
function hands(rig,pose){
  rig.applyPose(pose,true)
  return rig.sides.map(({hand,shoulder})=>position(hand).sub(position(shoulder)))
}

test('the fitted hand slows through the rebound without a pause or reversal at shoulder height',()=>{
  const g=flight(),rig=displayRig()
  const hand=pose=>hands(rig,pose)[0]
  g.press('Space')
  let prev,rawPeak=0,drawPeak=0,middle=0
  for(let i=0;i<550&&g.count<2;i++){
    g.step()
    if(g.phase!=='bed'||g.count!==1)continue
    const {frame,pose,draw}=sample(g)
    const age=frame.time-frame.stroke.time
    const raw=hand(pose),shown=hand(draw)
    for(const key in pose)if(!channels.includes(key))assert.equal(draw[key],pose[key],key)
    if(prev){
      const speed=shown.distanceTo(prev.shown)/g.stepSize
      rawPeak=Math.max(rawPeak,raw.distanceTo(prev.raw)/g.stepSize)
      drawPeak=Math.max(drawPeak,speed)
      if(age>.026&&age<.126){
        middle++
        assert.ok(speed>22&&speed<24.5,`${speed} m/s at ${age}`)
        assert.ok(prev.shown.x*shown.y-prev.shown.y*shown.x>0)
        const mid=sample(g,.5),half=hand(mid.draw)
        assert.ok(half.distanceTo(shown.clone().lerp(prev.shown,.5))<.003)
      }
    }
    if(Math.abs(age-.075)<1e-8){
      near(draw.wrist,-10)
      near(draw.elbow,15.5)
      hand(pose)
      const feet=sockSupport(rig)
      hand(draw)
      assert.deepEqual(sockSupport(rig),feet)
    }
    prev={raw,shown}
  }
  assert.equal(middle,20)
  near(rawPeak,34.42,.05)
  near(drawPeak,24.22,.05)
})

test('the rise holds overhead and descent adjusts only the gaze and the arm circle',()=>{
  const g=flight()
  let last=0
  for(const [time,tilt,width] of [[1.55,0,0],[5.375,8,-3.47],[5.9,8,0],[14.14,6.62,0]]){
    g.advance(time-last,strongHeightRun.input)
    last=time
    const {pose,draw,aim}=sample(g,g.fraction)
    near(aim,tilt,.01)
    near(draw.spread-pose.spread,width,.01)
    if(!tilt)assert.equal(draw,pose)
    else if(!width)assert.deepEqual(draw,{...pose,neck:draw.neck})
    else assert.deepEqual(draw,{...pose,neck:draw.neck,spread:draw.spread})
  }
})

test('the paired hands make a single forward arc on an open descent',()=>{
  const g=flight(),rig=displayRig(),raw=[],shown=[]
  g.advance(4.7,strongHeightRun.input)
  let prev=sample(g)
  for(let i=0;i<200&&g.phase==='air';i++){
    g.step()
    match(prev,sample(g,0))
    const s=sample(g)
    if(s.frame.phase!=='air')break
    const {pose,draw}=s
    const [right,left]=hands(rig,draw)
    near(right.x,left.x)
    near(right.y,left.y)
    near(right.z,-left.z)
    assert.ok(Math.abs(pose.spread-draw.spread)<5.1)
    assert.deepEqual(draw,{...pose,neck:draw.neck,spread:draw.spread})
    raw.push(hands(rig,pose)[0].x)
    shown.push(right.x)
    prev=s
  }
  assert.equal(g.phase,'bed')
  assert.ok(shown.length>150)
  // Measure backwards travel on the way out and forwards travel on
  // the way back. The unadjusted path doubles back about 49 mm.
  function reversal(x){
    const peak=x.indexOf(Math.max(...x))
    let wrong=0
    for(let i=1;i<x.length;i++)wrong+=Math.max(0,(i<=peak?-1:1)*(x[i]-x[i-1]))
    return wrong
  }
  near(reversal(raw),.049,.002)
  assert.ok(reversal(shown)<.001)
  near(Math.max(...shown),Math.max(...raw),.01)
  near(shown[0],raw[0])
  near(shown.at(-1),raw.at(-1))
})

test('a late layout closes both arms through the whole clip including its last display interval',()=>{
  const rig=displayRig('female')
  // The higher entry still has about 136° to travel in the same 100 ms.
  const entries=[[5.1,29,.006],[5.30,24.5,.004],[5.375,24.5,.004],[5.5,24.5,.004]]
  for(const [time,maxSpeed,maxError] of entries){
    const g=flight()
    g.advance(time,strongHeightRun.input)
    let prev=sample(g),raw=hands(rig,prev.pose),shown=hands(rig,prev.draw)
    assert.ok(prev.pose.spread>40)
    g.press('KeyF')
    let rawPeak=0,peak=0
    for(let i=0;i<20;i++){
      g.step()
      match(prev,sample(g,0))
      const s=sample(g),mid=sample(g,.5)
      const next=hands(rig,s.draw),unfitted=hands(rig,s.pose),half=hands(rig,mid.draw)
      assert.ok(prev.draw.spread>=mid.draw.spread&&mid.draw.spread>=s.draw.spread)
      for(let arm=0;arm<2;arm++){
        rawPeak=Math.max(rawPeak,raw[arm].distanceTo(unfitted[arm])/g.stepSize)
        peak=Math.max(peak,shown[arm].distanceTo(next[arm])/g.stepSize)
        assert.ok(half[arm].distanceTo(shown[arm].lerp(next[arm],.5))<maxError)
      }
      prev=s;raw=unfitted;shown=next
    }
    assert.ok(rawPeak>50&&peak<maxSpeed,`${time} s, ${rawPeak} to ${peak} m/s`)
    assert.equal(prev.frame.activeShape,'straight')
    assert.equal(prev.draw,prev.pose)
  }
})

test('a mid-circle input releases the correction before the turn or grip',()=>{
  for(const key of ['KeyA','KeyD','KeyS','ArrowUp']){
    const g=flight()
    g.advance(5.3,strongHeightRun.input)
    let prev=sample(g)
    assert.ok(prev.draw.spread<prev.pose.spread-4)
    g.press(key)
    for(let i=0;i<25;i++){
      g.step()
      match(prev,sample(g,0))
      const s=sample(g)
      const fit=fittedPose(s.pose,s.frame.puckWeight)
      if(fit.hold||fit.grab||fit.cradle||fit.sit||g.twisting)assert.equal(s.draw,s.pose)
      prev=s
    }
    assert.equal(prev.draw,prev.pose)
  }
})

test('a pike interrupting a layout inherits the remaining gaze without restarting it',()=>{
  for(const ticks of [1,5,8,10,11,17,19]){
    const g=flight()
    g.advance(5.3,strongHeightRun.input)
    g.press('KeyF')
    for(let i=0;i<ticks;i++)g.step()
    let prev=sample(g)
    if(ticks>=11)near(prev.aim,0)
    else assert.ok(prev.aim>0&&prev.aim<8)
    g.release('KeyF')
    g.press('KeyD')
    for(let i=0;i<20;i++){
      g.step()
      match(prev,sample(g,0))
      const mid=sample(g,.5),end=sample(g)
      assert.ok(prev.aim+1e-8>=mid.aim&&mid.aim+1e-8>=end.aim)
      assert.ok(prev.aim-end.aim<2)
      prev=end
    }
    near(prev.aim,0)
  }
})

test('interrupting a late layout keeps the last free-arm sample and yields to the next grip',()=>{
  for(const [ticks,key] of [[17,'KeyD'],[18,'KeyA'],[19,'KeyS'],[17,'ArrowUp']]){
    const g=flight()
    g.advance(5.3,strongHeightRun.input)
    g.press('KeyF')
    for(let i=0;i<ticks;i++)g.step()
    let prev=sample(g)
    assert.ok(prev.pose.spread-prev.draw.spread>30)
    g.release('KeyF')
    g.press(key)
    for(let i=0;i<25;i++){
      g.step()
      near(sample(g,0).draw.spread,prev.draw.spread)
      for(const u of [.5,1]){
        prev=sample(g,u)
        const {pose,draw,frame}=prev
        const fit=fittedPose(pose,frame.puckWeight)
        const turning=frame.turns[0]&&frame.t>=frame.turns[0].start
        if(fit.hold||fit.grab||fit.cradle||fit.sit||turning)assert.equal(draw.spread,pose.spread)
        // The last two ticks of a layout can become an entire puck.
        // Its extended arms should never swing wider than the final pose.
        if(key==='KeyA')assert.ok(draw.spread<=poses.puck.spread)
      }
    }
    assert.equal(prev.draw.spread,prev.pose.spread)
  }
})

test('a layout or seat approach begun just above the bed keeps its contact path',()=>{
  for(const [time,key,support] of [[2.85,'KeyF','feet'],[5.75,'KeyF','feet'],[2.78,'KeyD','seat']]){
    const g=flight()
    g.advance(time,strongHeightRun.input)
    let prev=sample(g)
    assert.ok(prev.pose.spread>5)
    g.press(key)
    for(let i=0;i<80&&g.phase==='air';i++){
      g.step()
      near(prev.draw.spread,sample(g,0).draw.spread)
      const s=sample(g)
      assert.equal(s.draw.spread,s.pose.spread)
      prev=s
    }
    assert.equal(g.phase,'bed')
    assert.equal(g.support,support)
  }
})

test('a seat approach interrupting a layout blends from the last drawn arm width',()=>{
  const g=flight()
  g.advance(2.65,strongHeightRun.input)
  g.press('KeyF')
  for(let i=0;i<18;i++)g.step()
  const prev=sample(g)
  assert.ok(prev.pose.spread-prev.draw.spread>50)
  g.release('KeyF')
  g.press('KeyD')
  g.step()
  const mid=sample(g,.5),end=sample(g)
  assert.ok(mid.frame.seatWeight>0)
  match(prev,sample(g,0))
  near(mid.aim,0)
  assert.ok(prev.draw.spread<mid.draw.spread&&mid.draw.spread<end.draw.spread)
  assert.ok(end.draw.spread-prev.draw.spread<2)
  for(let i=0;i<80&&g.phase==='air';i++){
    g.step()
    const {pose,draw,frame}=sample(g)
    if(pose.elbow>=24||frame.seatWeight>=.1||frame.phase==='bed')assert.equal(draw.spread,pose.spread)
  }
  assert.equal(g.phase,'bed')
  assert.equal(g.support,'seat')
})

test('height run keeps the gaze through impact, then clears it smoothly on extension',()=>{
  const g=flight()
  let prev,entries=0,exits=0,impulse=false
  for(let i=0;i<3300&&g.count<8;i++){
    strongHeightRun.input(g)
    g.step()
    const s=sample(g),{frame:f,pose,draw,aim}=s
    if(prev&&prev.frame.phase!==f.phase){
      match(prev,sample(g,0))
      if(f.phase==='bed'){
        if(g.count>0&&g.count<=5)near(aim,8)
        entries++
      }else{
        assert.equal(draw,pose)
        exits++
      }
    }
    if(prev)assert.ok(Math.abs(aim-prev.aim)<1.3,`neck jump at ${f.time}`)
    if(f.firstDrop||g.turns.length)assert.equal(draw,pose)
    if(g.count<=5&&f.phase==='air'&&Math.abs(f.spin)>.55&&f.v<-4){
      near(aim,8)
      impulse=true
    }
    prev=s
  }
  assert.ok(impulse)
  assert.equal(entries,8)
  assert.equal(exits,8)
})

test('late twist preparation releases the gaze and short rebounds finish across liftoff',()=>{
  const g=flight()
  g.press('Space')
  let prev,twisting=0,short=0
  for(let i=0;i<1000&&g.count<3;i++){
    if(g.count===1&&g.phase==='air'&&g.t>1.01)g.press('ArrowUp')
    if(g.count===2)g.release('ArrowUp')
    g.step()
    const s=sample(g),{frame:f,pose,draw}=s
    if(prev){
      match(prev,sample(g,0))
      assert.ok(Math.abs(s.aim-prev.aim)<1.3)
    }
    if(g.twisting){
      assert.equal(draw,pose)
      twisting++
    }
    if(prev?.frame.phase==='bed'&&f.phase==='air'&&prev.draw.shoulder<179.9){
      short++
      const mid=sample(g,.5)
      assert.ok(prev.draw.shoulder<mid.draw.shoulder&&mid.draw.shoulder<draw.shoulder)
    }
    prev=s
  }
  assert.ok(twisting>0&&short>0)
  // The third launch still has ten milliseconds of arm travel. A new
  // tap must not discard that travel on the shared interpolation edge.
  assert.ok(prev.draw.shoulder<179)
  g.press('ArrowUp')
  for(let i=0;i<4;i++){
    g.step()
    match(prev,sample(g,0))
    prev=sample(g)
  }
  assert.equal(prev.draw,prev.pose)
})

test('a late tuck yields to the grip and stays excluded throughout the folded contact',()=>{
  const g=flight()
  g.press('Space')
  let prev,loaded=0
  for(let i=0;i<560&&g.count<2;i++){
    if(g.count===1&&g.phase==='air'){
      const height=g.bodyHeight-standingPlane
      if(g.stage==='fall'&&height<1.5&&height>.1)g.press('KeyS')
      else g.release('KeyS')
    }
    g.step()
    const s=sample(g)
    if(prev)match(prev,sample(g,0))
    if(g.count===1&&g.phase==='bed'){
      assert.ok(g.stroke.touch.knee>20)
      assert.equal(s.draw,s.pose)
      loaded++
    }
    prev=s
  }
  assert.ok(loaded>40)
})

test('a shape tapped on descent inherits the current gaze and releases it before the hold',()=>{
  for(const key of ['KeyA','KeyD','KeyS','KeyF']){
    const g=flight()
    g.press('Space')
    for(let i=0;i<440&&!(g.count===1&&g.t>1.34);i++)g.step()
    let prev=sample(g)
    near(prev.aim,8)
    g.press(key)
    for(let i=0;i<25;i++){
      g.step()
      match(prev,sample(g,0))
      const s=sample(g)
      assert.ok(Math.abs(s.aim-prev.aim)<2,key+' neck jump')
      prev=s
    }
    assert.equal(prev.draw,prev.pose)
  }
})

test('late forward and backward releases keep the authored head through the last upright degrees',()=>{
  for(const key of ['ArrowLeft','ArrowRight']){
    const g=flight()
    g.press('Space')
    let seen=false,prev
    for(let i=0;i<540&&g.count<2;i++){
      if(!g.count&&g.phase==='bed')g.press(key)
      if(g.count===1&&g.t>.099)g.release(key)
      g.step()
      const s=sample(g)
      if(prev&&s.frame.phase!==prev.frame.phase)match(prev,sample(g,0))
      if(g.count===1){
        near(s.aim,0)
        if(g.phase==='air'&&Math.abs(g.angle)>6.2){
          assert.equal(s.draw,s.pose)
          seen=true
        }
      }
      prev=s
    }
    assert.ok(seen)
    assert.equal(g.count,2)
  }
})

test('seat support and recovery keep the entire seatView pose',()=>{
  const g=flight()
  seatDrop.warmUp(g)
  let seated=0,recovery=0
  for(let i=0;i<700&&recovery<30;i++){
    seatDrop.input(g)
    g.step()
    const s=sample(g)
    if(!s.frame.seatWeight&&g.support!=='seat')continue
    if(g.phase==='bed')seated++
    if(g.liftoffSupport==='seat')recovery++
    assert.equal(s.draw,s.pose)
  }
  assert.ok(seated>30&&recovery===30)
})

test('a charged triple keeps the tucked, inverted and opening poses',()=>{
  const g=flight()
  let checked=0
  for(let i=0;i<1350&&g.count<4;i++){
    strongTripleTuck.input(g)
    g.step()
    if(g.count!==3||g.phase!=='air')continue
    const s=sample(g)
    assert.equal(s.draw,s.pose)
    checked++
  }
  assert.ok(checked>300)
})

test('the final out-bounce keeps the authored landing through the planted stand',()=>{
  const g=flight()
  g.press('Space')
  let prev,planted=false
  for(let i=0;i<1250&&!g.outBounce?.done;i++){
    if(g.lastLanding&&!g.outBounce)g.startOutBounce()
    g.step()
    const s=sample(g)
    if(prev&&s.frame.phase!==prev.frame.phase)match(prev,sample(g,0))
    if(s.frame.finishing)assert.equal(s.draw,s.pose)
    if(s.frame.planted)planted=true
    prev=s
  }
  assert.ok(planted&&g.outBounce.done)
})

test('unsupported and finishing shots reuse the input pose and replay needs no mutable history',()=>{
  const g=flight()
  g.advance(.785,strongHeightRun.input)
  const {frame,pose,draw}=sample(g,g.fraction)
  assert.notEqual(draw,pose)
  for(const change of [{surface:null},{time:undefined},{stroke:null},{phase:'ready'},
    {firstDrop:true},{fall:{}},{phase:'miss'},{support:'front'},{support:'back'},{support:'seat'},
    {planted:true},{finishing:true},{seatWeight:.1},{puckWeight:1},{turns:[{}]},
    {liftoffSupport:'seat'},{angle:Math.PI},{stroke:{...frame.stroke,low:frame.stroke.entry-.5}}]){
    assert.equal(reach(pose,{...frame,...change}),pose)
  }
  g.advance(.85,strongHeightRun.input)
  assert.equal(sample(g).draw.shoulder,180)
  assert.deepEqual(reach(pose,frame),draw)
})

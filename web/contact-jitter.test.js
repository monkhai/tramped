import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Raycaster,Vector3} from 'three'
import {createBed} from '../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../studies/trampoline/model.js'
import {inputClock} from './input-clock.js'
import {strongHeightRun} from './spring-demo.js'
import {SpringFlight} from './spring-flight.js'
import {PlayableSpring,springFrame} from './visuals/spring-frame.js'
import {contactLevel,contactSheet,projectNode,releaseHeight,sheetWeight,soleSupport} from './visuals/contact.js'

const near=(x,y,e=1e-9)=>assert.ok(Math.abs(x-y)<e,x+' vs '+y)
function jump(Flight=PlayableSpring){
  const game=new Flight(strongHeightRun.settings,()=>1)
  game.press('Space')
  return game
}

test('the cloth follows the hull through the recorded node kick, without touching the solver',()=>{
  const game=jump(SpringFlight)
  const bed=createBed(TRAMPOLINE),fit=contactSheet(bed,TRAMPOLINE.height)
  let last,largest=0,steps=0
  for(let tick=1;tick<=2710;tick++){
    game.step()
    if(tick<880||tick>900&&tick<2690)continue
    const raw=game.surface.heights.slice()
    const frame=springFrame(game)
    const {clearance}=fit(frame)
    const cloth=bed.heightAt(frame.x,0)
    assert.equal(game.phase,'bed')
    assert.ok(cloth<-.6)
    near(cloth,contactLevel(game.hullY))
    near(clearance,0)
    assert.deepEqual(game.surface.heights,raw)
    if(last&&tick===last.tick+1){
      largest=Math.max(largest,...raw.map((h,j)=>Math.abs(h-last.raw[j])))
      assert.ok(Math.abs(cloth-last.cloth)<.035)
      if(tick===890){
        near(raw[35]-last.raw[35],.4712999,1e-6)
        near(game.airY-last.center,.001278,1e-6)
        assert.ok(game.dynamics.grid.nodes[35].vel[1]>94)
        assert.ok(cloth-last.cloth>0&&cloth-last.cloth<.001)
      }
      steps++
    }
    last={tick,raw,cloth,center:game.airY}
  }
  assert.equal(steps,40)
  assert.ok(largest>.66)
})

test('support stays on the woven sheet between columns, at either edge of the playing area',()=>{
  const bed=createBed(TRAMPOLINE),fit=contactSheet(bed,TRAMPOLINE.height)
  const heights=Float64Array.from({length:60},(_,i)=>i%3===0?-.98:.18)
  const surface={columns:10,rows:6,heights}
  for(const x of [-1.87,-1.47,-.85,-.21,-.01,0,.01,.21,.84,1.26,1.88]){
    for(const hullY of [-.23,-.8,-1.3525]){
      const level=contactLevel(hullY),{clearance}=fit({x,hullY,surface})
      for(const z of [-.10,0,.10])near(bed.heightAt(x,z),level)
      near(clearance,0)
      assert.ok(level> -TRAMPOLINE.height+.04)
    }
  }
})

test('binary64 projection stays bounded through the smoothing thresholds',()=>{
  const thresholds=[-1.11,-.9,-.76,-.20,-.18,0,.35,.60,1.5]
  for(const h of thresholds)for(const eps of [-1e-12,0,1e-12]){
    const level=h+eps
    for(const r of [0,1e-13,.4,1.99,2,2.01,17,92]){
      const w=sheetWeight(level,r)
      assert.ok(w>=0&&w<=1)
      for(const a of [-1.11,-.9,-.20,0,.2]){
        const b=a+.137,u=projectNode(a,level,r),v=projectNode(b,level,r)
        assert.ok(v-u>=-1e-14&&v-u<=b-a+1e-14)
        if(level<=-.76||r===0&&level<=-.20)near(u,level/(1+r))
        if(level>=.60)near(u,a)
      }
    }
    near(releaseHeight(h,4,0),h)
    near(releaseHeight(h+1,4,1),4)
    assert.ok(releaseHeight(h+.15,h-.5,.15)>=h-1e-14)
  }
})

test('sole support matches ray hits on both halves of the real bed triangles',()=>{
  const {bed,setSurface}=createBed(TRAMPOLINE)
  setSurface({columns:10,rows:6,heights:Float64Array.from({length:60},(_,i)=>.32*Math.sin(i))})
  const feet=[-.1,.1].map(z=>({
    isMesh:true,material:{name:'Rib knit socks'},
    matrixWorld:new Matrix4().makeTranslation(-.03,0,z),
    geometry:{attributes:{position:{array:new Float32Array([-.1,-1,0,.1,-.99,.02])}}}
  }))
  const sides=feet.map(f=>({ankle:{traverse:visit=>visit(f)}}))
  const support=soleSupport({sides},bed)
  const ray=new Raycaster(),down=new Vector3(0,-1,0)
  for(const x of [-1.32,-.371,-.123,.09,.32,1.236]){
    let expected=-Infinity
    for(const foot of feet)for(const k of [0,3]){
      const p=new Vector3().fromArray(foot.geometry.attributes.position.array,k).applyMatrix4(foot.matrixWorld)
      ray.set(new Vector3(x+p.x,2,p.z),down)
      const hit=ray.intersectObject(bed)[0].point.y
      expected=Math.max(expected,hit-p.y)
    }
    near(support(x,-10),expected,2e-6)
    near(support(x,3),3)
  }
})

test('rendering a fractional step is repeatable, uses the short turn and resets cleanly',()=>{
  const game=jump()
  game.advance(5.5*game.stepSize/game.timeScale)
  near(game.fraction,.5)
  const prev=game.previousFrame
  game.yaw=-Math.PI+.02
  prev.yaw=Math.PI-.02
  const f=springFrame(game)
  near(f.yaw,Math.PI)
  near(f.airY,(prev.airY+game.airY)/2)
  near(game.displayHeight,f.h)
  assert.deepEqual(f,springFrame(game))
  assert.notEqual(f.surface.heights,game.surface.heights)
  const copy=prev.surface.heights.slice()
  for(let i=0;i<200;i++)game.step()
  assert.deepEqual(prev.surface.heights,copy)
  game.reset()
  assert.equal(game.previousFrame,null)
  assert.equal(game.stroke,null)
  near(springFrame(game).airY,game.airY)
})

test('a delayed release restores cloth, stroke and interpolated pose on the same input clock',()=>{
  const run=late=>{
    const game=jump(),clock=inputClock(dt=>game.advance(dt),()=>game)
    const at=t=>clock.at(t/game.timeScale)
    at(0)
    clock.at(310/game.timeScale,true)
    game.press('ArrowLeft')
    at(430)
    if(late)at(480)
    clock.release(game,'ArrowLeft',450/game.timeScale)
    at(587)
    const contact=springFrame(game)
    assert.equal(contact.phase,'bed')
    at(913)
    assert.ok(game.spin>0)
    return [contact,game.stroke,springFrame(game)]
  }
  const a=run(false),b=run(true)
  for(const i of [0,2]){
    near(a[i].angle,b[i].angle)
    near(a[i].airY,b[i].airY)
    near(a[i].pose.shoulder,b[i].pose.shoulder)
    a[i].surface.heights.forEach((h,j)=>near(h,b[i].surface.heights[j]))
  }
  assert.deepEqual(a[1],b[1])
})

test('a coasting athlete never performs a full arm swing on a momentary separation',()=>{
  const game=jump()
  let prev,short=0
  for(let i=0;i<4200;i++){
    if(game.count)game.release('Space')
    game.step()
    const {pose}=springFrame(game)
    if(game.phase==='bed'&&game.stroke.entry-game.stroke.low<.23)short++
    if(prev)assert.ok(Math.abs(pose.shoulder-prev.shoulder)<14,'arm pop at step '+i)
    prev=pose
  }
  assert.ok(short>100&&game.count>10)
})

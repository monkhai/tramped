import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight,poses} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {SpringFlight,trampolineSettings} from './spring-flight.js'
import {drops,flatAngle} from './drops.js'
import {matTop} from './spring-bed.js'
import {fallInput,fallTrials} from './fall-demo.js'
import {Fall} from './fall.js'
import {platformPad} from './arenas/platforms.js'
import {advanceSession} from './input-clock.js'
import {Score} from './score.js'
import {createAthlete} from '../pose/athlete.js'
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {measure} from './anatomy.js'
import {fittedPose} from './visuals/positions.js'

const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,`${a} should be within ${eps} of ${b}`)
function miss(trial=fallTrials[0]){
  const game=new ReleaseFlight({},()=>1)
  for(let i=0;i<2400&&game.phase!=='miss';i++){
    fallInput(game,trial)
    game.step()
  }
  assert.equal(game.phase,'miss')
  return game
}

test('323° continues from the exact visual pose, linear velocity and scoring angle',()=>{
  const game=miss(),fall=game.fall
  const rig=createAthlete()
  rig.applyPose(poses.straight,true)
  const body=measure(rig)
  close(fall.y,body.center.y-body.minY,1e-6)
  close(fall.x,game.x)
  close(fall.body.vy,game.v)
  close(fall.body.vx,game.vx)
  close(fall.angle,game.angle)
  for(const key in game.pose)close(fall.pose[key],game.pose[key])
  assert.equal(Math.round(game.lastLanding.flip*360),323)
  const landing=game.lastLanding
  game.step()
  assert.ok(fall.y<body.center.y-body.minY)
  assert.ok(fall.angle>game.angle)
  close(fall.depth,0) // Toes are initially still clear of the bed.
  for(let i=1;i<40;i++)game.step()
  assert.ok(fall.pose.knee>50&&fall.pose.shoulder>75)
  assert.ok(fall.depth>.2)
  const low=fall.y
  for(let i=0;i<80;i++)game.step()
  assert.ok(fall.y>low&&fall.depth<.05,'bed has returned upward')
  assert.equal(game.lastLanding,landing)
  close(game.angle,landing.flip*2*Math.PI)
  assert.equal(game.phase,'miss')
})

test('an oblique miss rolls onto the back, compresses the sheet and comes to rest',()=>{
  const game=miss(fallTrials[1]),f=game.fall
  assert.equal(Math.round(game.lastLanding.flip*360),405)
  const board=new Score({storage:null})
  const run={game,board,started:true,elapsed:0}
  const advance=seconds=>advanceSession(run,seconds/game.settings.speed)
  advance(.30)
  assert.ok(f.depth>.45&&f.y<-.24)
  advance(.50)
  assert.ok(f.y>.4&&f.depth<.05)
  for(let i=0;i<10;i++)advance(.5)
  assert.ok(f.settled)
  assert.ok(f.depth>.025&&f.depth<.18)
  const rest=[f.x,f.y,f.t,f.pose]
  advance(.4)
  assert.deepEqual([f.x,f.y,f.t,f.pose],rest)
  assert.equal(board.jump,6)
  assert.equal(board.score,0)
  assert.equal(board.chain,0)
  close(run.elapsed,6.2/game.settings.speed)
  game.press('KeyR')
  assert.equal(game.fall,null)
  assert.equal(game.phase,'ready')
})

test('simulation is independent of rendering frequency and mirrors after a half twist',()=>{
  const game=miss()
  const mirror=new Fall({angle:-game.angle,pose:game.pose,rotation:-game.rotation,
    gravity:game.gravity,yaw:Math.PI,x:-game.x,vx:-game.vx,v:game.v})
  const f=game.fall
  for(let i=0;i<12;i++)f.advance(1/24)
  for(let i=0;i<72;i++)mirror.advance(1/144)
  close(mirror.x,-f.x);close(mirror.angle,-f.angle)
  close(mirror.y,f.y);close(mirror.depth,f.depth)
  assert.deepEqual(f.pose,mirror.pose)
})

test('both controllers keep clean bounces live and allow an immediate retry mid-fall',()=>{
  for(const Controller of [Flight,ReleaseFlight]){
    const game=new Controller({},()=>1)
    game.press('Space')
    for(let n=0;n<1200&&game.count<2;n++)game.step()
    assert.equal(game.lastLanding.ok,true)
    assert.equal(game.fall,null)
    game.press('KeyS')
    for(let n=0;n<800&&game.phase!=='miss';n++)game.step()
    const f=game.fall
    assert.ok(f)
    game.advance(.25)
    assert.ok(f.t>0&&!f.settled)
    game.press('KeyR')
    game.press('Space')
    game.advance(1)
    assert.equal(game.fall,null)
    assert.equal(game.phase,'air')
    assert.equal(game.count,1)
  }
})

test('inverted, folded and off-center crashes stay finite and settle on the bed, pad or floor',()=>{
  for(const [pose,angle,x,rotation] of [[poses.straight,180,0,0],[poses.pike,270,1.76,-1],
      [poses.tuck,90,1.76,6],[poses.straight,40,2.3,2],[poses.pike,-135,-.7,-5],[poses.straight,0,4,0]]){
    const f=new Fall({pose,angle:angle*Math.PI/180,rotation,x,yaw:0,gravity:9.8,vx:.2,v:-7})
    for(let i=0;i<240&&!f.settled;i++){
      f.advance(1/24)
      assert.ok([f.x,f.y,f.depth,...Object.values(f.pose)].every(Number.isFinite))
      assert.ok(f.pose.knee>-2&&f.pose.knee<155)
      assert.ok(f.pose.elbow>-2&&f.pose.elbow<155)
      assert.ok(f.depth>=-.13&&f.depth<=1.04)
    }
    assert.ok(f.settled,'did not settle at '+x+' m')
    if(x===4)assert.ok(f.y<-.6&&f.y>-1.15)
  }
})

const wingTop=platformPad.y+platformPad.thickness/2-TRAMPOLINE.height

test('championship wings catch falls on both ends and release the athlete when removed',()=>{
  for(const side of [-1,1]){
    const f=new Fall({pose:poses.straight,angle:side*Math.PI/2,rotation:0,x:side*platformPad.x,
      yaw:side<0?Math.PI:0,gravity:9.8,vx:0,v:-8,airY:.8,safetyPlatforms:true})
    assert.equal(f.pose.hipSide,0)
    for(let i=0;i<120&&!f.settled;i++){
      f.advance(1/24)
      assert.ok(f.y>wingTop+.05,'athlete fell through a championship wing')
    }
    assert.ok(f.settled&&f.y<wingTop+.25)
    assert.ok(Math.abs(f.x-side*platformPad.x)<platformPad.length/2)
    assert.equal(f.pose.ragdoll,1)
    assert.ok(f.pose.spread>20&&f.pose.hipSide>8)
    close(f.depth,0)

    f.setSafetyPlatforms(false)
    for(let i=0;i<120&&!f.settled;i++)f.advance(1/24)
    assert.ok(f.settled&&f.y<-.8,'athlete did not fall to the training gym floor')
  }
})

test('a bent arm on a wing follows the ragdoll through the twist grip range',()=>{
  const pose={...poses.straight,shoulder:-6,spread:32,elbow:150,wrist:29}
  assert.equal(fittedPose(pose).hold,1)
  assert.equal(fittedPose({...pose,ragdoll:.5}).hold,.5)
  const loose=fittedPose({...pose,ragdoll:1})
  assert.equal(loose.hold,0)
  for(const key of ['shoulder','spread','elbow','wrist'])close(loose[key],pose[key])
})

test('an off-center spring landing enters the fall solver above the wing',()=>{
  const game=new SpringFlight({},()=>1)
  game.setSafetyPlatforms(true)
  game.press('Space')
  const {athlete,gap}=game.dynamics
  athlete.pos[0]=platformPad.x
  athlete.pos[1]+=matTop+wingTop+.075-gap.low
  athlete.vel[1]=-8
  for(let i=0;i<5&&game.phase==='air';i++)game.step()
  assert.equal(game.phase,'miss')
  assert.equal(game.lastLanding.reason,'Off center')
  assert.ok(game.hullY>=wingTop)
})

// Approach the same part of the bed with either the head or the feet
// leading. Begin high enough for the collision hull to complete its blend.
function flatDrop(side,x,yaw,platforms,tilt=0){
  const g=new SpringFlight(trampolineSettings,()=>1)
  g.setSafetyPlatforms(platforms)
  g.press('Space')
  const angle=flatAngle(side,yaw)+tilt*Math.PI/180
  Object.assign(g,{count:2,x,angle,yaw,pose:drops[side].touch,basePose:drops[side].touch,
    action:'drop',v:-9,airY:1.5})
  const b=g.dynamics.athlete
  b.pos[0]=x
  b.pos[1]=matTop+g.airY
  b.vel[1]=g.v
  for(let i=0;i<160&&!g.fall&&g.count===2;i++)g.step()
  return g
}

test('a flat drop spanning the edge reaches the end pad or wing before the sheet compresses',()=>{
  for(const side of ['front','back'])for(const direction of [-1,1]){
    for(const platforms of [false,true])for(const yaw of [0,Math.PI]){
      const g=flatDrop(side,direction*1.8,yaw,platforms,yaw?12:0)
      assert.equal(g.phase,'miss')
      assert.equal(g.lastLanding.reason,'Off center')
      assert.equal(g.pendingLanding,null)
      assert.ok(Math.abs(g.dynamics.gap.x)<TRAMPOLINE.bedLength/2)
      assert.ok(g.hullY>(platforms?.12:.05))
      assert.ok(g.fall.y>.4)
      for(let i=0;i<120;i++){
        g.step()
        for(const point of g.fall.body.centers){
          if(!point||Math.abs(point.x)<TRAMPOLINE.bedLength/2||Math.abs(point.x)>TRAMPOLINE.length/2)continue
          assert.ok(point.y>0,'a limb passed through the end pad')
        }
      }
    }
  }
})

test('allow room for the back push while retaining in-bounds front and back rebounds',()=>{
  for(const sign of [-1,1]){
    const edge=flatDrop('back',sign*1.2,sign<0?Math.PI:0,false)
    assert.equal(edge.lastLanding.reason,'Off center')
    assert.ok(edge.hullY>0,'the handoff must precede compression')
    for(const side of ['front','back']){
      const inside=flatDrop(side,sign,0,true)
      assert.equal(inside.count,3)
      assert.equal(inside.lastLanding.to,side)
      assert.equal(inside.fall,null)
    }
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {Flight,poses} from './flight.js'
import {ReleaseFlight} from './release-flight.js'
import {advanceSession} from './input-clock.js'
import {Score} from './score.js'
import {dropInput,dropTrials} from './drop-demo.js'
import {fallInput,fallTrials} from './fall-demo.js'
import {drops,feetHeight} from './drops.js'
import {missFeedback} from './practice-controls.js'

const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)
function until(f,done,input=()=>{}){
  for(let i=0;i<5000;i++){
    if(done(f))return
    input(f)
    f.step()
  }
  assert.fail('Unreached state at '+f.total+' · '+f.phase+' '+f.notice)
}
function enter(angle,Controller=ReleaseFlight,yaw=0,x=0){
  const f=new Controller({},()=>1)
  f.press('Space')
  until(f,g=>g.phase==='air'&&g.count===4&&g.t+g.stepSize>=g.duration)
  f.angle=angle*Math.PI/180
  f.yaw=yaw
  f.x=x
  f.step()
  return f
}

for(const [i,trial] of dropTrials.entries()){
  test(trial.title+' links a body landing to feet at different display and simulation speeds',()=>{
    for(const [fps,speed] of [[24,.5],[60,.732026],[144,1]]){
      const game=new ReleaseFlight({speed},()=>1)
      const board=new Score({storage:null})
      const landed=[]
      const run={game,board,started:true,elapsed:0,example:{seconds:11.2,input:g=>{
        if(g.phase==='bed'&&g.t===0&&g.count>=6)landed.push(g.lastLanding)
        dropInput(g,trial)
      }}}
      for(let n=0;n<Math.ceil(11.2*fps/speed);n++)advanceSession(run,1/fps)
      assert.equal(landed.length,2)
      const [entry,exit]=landed
      assert.ok(entry.ok&&exit.ok)
      near(entry.flip*360,trial.layout?270:90,1)
      assert.equal(entry.to,i===1?'back':'front')
      assert.equal(exit.from,entry.to)
      assert.equal(exit.to,'feet')
      near(exit.flip*360,i===1?270:450,.5)
      assert.equal(exit.direction,'back')
      assert.equal(exit.shape,'tuck')
      assert.equal(game.fall,null)
      assert.equal(board.chain,2)
      assert.equal(board.score,[185,135,235][i])
      assert.equal(board.last.label,i===1?'Back pullover (tuck)':'Cody (tuck)')
    }
  })
}

test('the earlier 450° open miss now continues into a playable back drop',()=>{
  const f=new ReleaseFlight({},()=>1)
  const trial={...fallTrials[1],open:.975}
  until(f,g=>g.lastLanding?.jump===6,g=>fallInput(g,trial))
  assert.equal(f.lastLanding.to,'back')
  assert.equal(f.lastLanding.ok,true)
  assert.equal(f.fall,null)
  assert.equal(f.phase,'bed')
  f.press('Space')
  until(f,g=>g.count===7)
  assert.equal(f.support,'back')
  near(f.angle,Math.PI/2)
})

test('body contacts follow the lower trajectory, compress and relaunch from the same surface',()=>{
  for(const Controller of [Flight,ReleaseFlight])for(const [degrees,surface] of [[-90,'front'],[90,'back'],[270,'front'],[-270,'back']]){
    const f=enter(degrees,Controller)
    assert.equal(f.phase,'air')
    assert.equal(f.approach.surface,surface)
    near(f.airY,feetHeight)
    const {v:velocity,approach:{time}}=f
    near(feetHeight+velocity*time-.5*f.gravity*time*time,drops[surface].height)
    until(f,g=>g.phase==='bed')
    assert.equal(f.support,surface)
    assert.equal(f.lastLanding.from,'feet')
    assert.equal(f.lastLanding.to,surface)
    assert.ok(f.bottom>.4&&f.duration>.3)
    assert.deepEqual(f.pose,drops[surface].touch)
    until(f,g=>g.t>=g.duration*.5)
    assert.ok(f.depth>.4)
    until(f,g=>g.phase==='air')
    assert.equal(f.depth,0)
    near(f.airY,drops[surface].height)
    assert.deepEqual(f.pose,drops[surface].touch)
    near(f.angle,f.startAngle)
    assert.ok(f.v>0)
    until(f,g=>g.lastLanding.jump===5)
    assert.equal(f.lastLanding.to,surface)
    assert.equal(f.lastLanding.flip,0)
  }
})

test('half twists change which side contacts the bed and reverse the next flip direction',()=>{
  for(const [degrees,surface] of [[90,'front'],[-90,'back']]){
    const f=enter(degrees,ReleaseFlight,Math.PI)
    until(f,g=>g.phase==='bed')
    assert.equal(f.support,surface)
    assert.equal(f.facing,'left')
    f.press(surface==='front'?'ArrowRight':'ArrowLeft')
    until(f,g=>g.t>=.195)
    f.release(surface==='front'?'ArrowRight':'ArrowLeft')
    until(f,g=>g.lastLanding?.jump===5)
    assert.ok(f.lastLanding.ok)
    assert.equal(f.lastLanding.direction,surface==='front'?'back':'front')
    assert.equal(f.lastLanding.to,'feet')
  }
})

test('Space sustains a drop, releasing coasts to rest, Space resumes, R recenters',()=>{
  for(const angle of [90,-90]){
    const f=enter(angle)
    until(f,g=>g.count===7)
    f.release('Space')
    until(f,g=>g.phase==='ready')
    assert.equal(f.support,angle===90?'back':'front')
    f.press('Space')
    until(f,g=>g.phase==='air')
    near(f.startAngle,angle*Math.PI/180)
    f.press('KeyR')
    assert.equal(f.support,'feet')
    assert.equal(f.approach,null)
    near(f.startAngle,0)
    assert.equal(f.fall,null)
  }
})

test('closed, inverted, oblique and edge-first landings still fall',()=>{
  for(const f of [enter(180),enter(45),enter(-90,ReleaseFlight,0,1.6),enter(135)]){
    assert.equal(f.phase,'miss')
    assert.ok(f.fall)
  }
  const f=new ReleaseFlight({},()=>1)
  f.press('Space')
  until(f,g=>g.count===3)
  f.press('KeyS')
  until(f,g=>g.t+g.stepSize>=g.duration)
  f.angle=Math.PI/2
  assert.deepEqual(f.pose,poses.tuck)
  f.step()
  assert.ok(f.fall)
})

test('miss feedback accounts for a horizontal takeoff',()=>{
  const miss=(from,direction,angle)=>missFeedback({from,direction,reason:'Rotation unfinished',flip:angle/360})
  assert.equal(miss('front','back',408),'408° · 42° short of 450°')
  assert.equal(miss('back','back',309),'309° · 39° past 270°')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {SpringFlight,landingVelocity,maxStats,springDefaults} from './spring-flight.js'

const level=springDefaults.strictness
const trial=()=>new SpringFlight({...maxStats,unload:true,recover:true},()=>1)
const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b)
function until(g,predicate){
  for(let n=0;n<5000;n++){
    if(predicate())return
    if(g.phase==='miss')break
    g.step()
  }
  assert.fail('Stopped at jump '+g.count+' '+g.stage+' '+g.notice)
}

test('landing travel is symmetric and a higher strictness favors lean over bed slope',()=>{
  for(const support of ['feet','seat','back','front']){
    for(const s of [0,level,.5,1]){
      const launch=(tilt,x,v=0,w=0)=>landingVelocity(tilt,x,s,support,v,w)
      near(launch(0,0),0)
      near(launch(8,.75),-launch(-8,-.75))
      near(launch(8,.75,.38,-2),-launch(-8,-.75,-.38,2))
      assert.ok(launch(8,0)<0)
      assert.ok(launch(0,.75)<=0)
    }
  }
  near(landingVelocity(10,0,level),-.28,.002)
  near(landingVelocity(0,-.75,level),.18,.002)
  assert.ok(landingVelocity(10,0,.8)<landingVelocity(10,0,level))
  assert.ok(landingVelocity(0,.75,.8)>landingVelocity(0,.75,level))
})

test('right-facing landings in run 10_03 alternate direction despite three right leans',()=>{
  // Incoming m/s, rad/s and measured outgoing m/s use the same world axes.
  for(const [tilt,x,v,w,observed] of [
    [-8.77,-.022,-.002,1.45,.346],
    [-4.54,.426,.338,1.17,-.073],
    [-20.06,.239,-.071,1.11,.623]
  ]){
    const speed=landingVelocity(tilt,x,level,'feet',v,w)
    assert.equal(Math.sign(speed),Math.sign(observed))
    near(speed,observed,.05)
  }
  // Same angle and offset, but no outward travel to absorb.
  assert.ok(landingVelocity(-4.54,.426,level,'feet',0,1.17)>0)
  // An almost upright landing can travel with the sweep of the feet.
  assert.ok(landingVelocity(2.1,.05,level,'feet',.08,1.99)>0)
  assert.ok(landingVelocity(2.1,.05,level,'feet',.08,0)<0)
})

test('upright travel uses the deepest position, never a position reset or an extra kick',()=>{
  for(const facing of [0,Math.PI]){
    for(const x of [-.75,.75]){
      const g=trial()
      g.press('Space')
      until(g,()=>g.count===1&&g.stage==='fall')
      // Test the same upright touchdown from both sides of a half twist.
      // An outward incoming velocity moves the bottom away from the entry.
      g.yaw=g.startYaw=facing
      g.x=g.dynamics.athlete.pos[0]=x
      g.vx=g.dynamics.athlete.vel[0]=Math.sign(x)*.18
      until(g,()=>g.phase==='bed')
      const start=g.x
      let bottom=g.bodyHeight,position=g.x,reversed=false
      while(g.phase==='bed'&&g.total<4){
        const prev=g.x,v=g.vx
        g.step()
        assert.ok(Math.abs(g.x-prev)<.005)
        assert.ok(Math.abs(g.vx-v)<.06)
        if(g.phase==='bed'&&g.vx*x<0)reversed=true
        if(g.bodyHeight<bottom){bottom=g.bodyHeight;position=g.x}
      }
      assert.equal(g.count,2)
      assert.ok(reversed)
      near(g.incomingVX,Math.sign(x)*.18,.001)
      near(g.incomingSpin,0)
      near(g.contactX,position)
      assert.ok(Math.abs(position-start)>.01)
      assert.ok(g.x*x>0&&g.vx*x<0)
      near(g.vx,landingVelocity(0,position,level,'feet',g.incomingVX,0),.00001)
    }
  }
})

test('mirrored short triples travel toward the lean and settle on subsequent plain jumps',()=>{
  for(const key of ['ArrowLeft','ArrowRight']){
    const g=trial()
    g.press('Space')
    until(g,()=>g.count===2&&g.stage==='fall')
    g.press(key)
    until(g,()=>g.phase==='bed'&&g.t>=.12)
    g.release(key)
    g.press('KeyS')
    until(g,()=>g.count===3&&g.t>=1.44-1e-9)
    g.release('KeyS')
    until(g,()=>g.count===4)
    const outward=g.vx
    assert.ok(g.lastLanding.ok&&g.lastLanding.to==='feet')
    assert.ok(Math.abs(g.contactTilt)>10&&Math.abs(g.contactTilt)<20)
    assert.equal(Math.sign(outward),key==='ArrowLeft'?1:-1)
    assert.ok(g.incomingSpin*outward>0&&Math.abs(g.incomingSpin)>12)
    near(outward,landingVelocity(g.contactTilt,g.contactX,level,'feet',g.incomingVX,g.incomingSpin),.00001)
    until(g,()=>g.count===5)
    assert.ok(g.x*outward>0&&Math.abs(g.x)>.4)
    assert.ok(g.vx*outward<0&&Math.abs(g.vx)<Math.abs(outward)/2)
    const edge=Math.abs(g.x)
    until(g,()=>g.count===9)
    assert.ok(Math.abs(g.x)<edge/2)
    until(g,()=>g.count===16)
    assert.ok(Math.abs(g.x)<.1&&Math.abs(g.vx)<.05)
  }
})

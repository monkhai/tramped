import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {bodyMeter} from '../flight.js'
import {measure} from '../anatomy.js'
import {displayRig} from '../visuals/rig.js'
import {replay,stepFrame,frame,example} from './replay.js'
import {between,LivePass,picture} from './presentation.js'
import {stride} from './stride.js'

const rig=displayRig(),meter=bodyMeter()

// Flight and bed frames pivot about the mass centre. On the mat the
// recovery stride supplies a world-space hip position instead.
function geometry(f){
  rig.root.rotation.set(0,f.yaw,f.angle,'ZYX')
  rig.applyPose(f.pose,false,f.puckWeight,stride(f))
  const {center,minY}=measure(rig)
  const hip=f.stance?new Vector3(f.stance.hipX,f.stance.hipY,0):
    new Vector3(f.x,f.airY,0).sub(center)
  const hands=rig.sides.map(s=>new Vector3().setFromMatrixPosition(s.hand.matrixWorld).add(hip))
  return {hip,hands,sole:hip.y+minY}
}

// Include the incoming sample and the first sample of the next phase.
function transition(frames,i){
  let end=i
  while(frames[end].phase===frames[i].phase)end++
  const points=frames.slice(i-1,end+1).map(geometry)
  for(let j=1;j<points.length;j++){
    const travel=points[j].hip.distanceTo(points[j-1].hip)
    assert.ok(travel<15*stepFrame,`hip jumped ${travel} m at ${frames[i+j-1].total} s`)
  }
  return points
}

for(const spotter of [false,true]){
  const frames=replay({flatBed:'worlds',spotter},meter)
  const route=spotter?'spotter':'mount'
  test('Worlds '+route+' unwinds both hands continuously into the next contact',()=>{
    let recoveries=0
    for(const [i,f] of frames.entries()){
      if(!f.flight||f.turning||!frames[i-1]?.turning)continue
      recoveries++
      const points=transition(frames,i)
      for(let j=1;j<points.length;j++)for(const [k,hand] of points[j].hands.entries()){
        const travel=hand.distanceTo(points[j-1].hands[k])
        assert.ok(travel<50*stepFrame,`hand jumped ${travel} m at ${frames[i+j-1].total} s`)
      }
    }
    assert.ok(recoveries>0)
  })

  test('Worlds '+route+' rolls through each flat contact without a second dip',()=>{
    let contacts=0
    for(const [i,f] of frames.entries()){
      if(f.phase!=='bed'||!frames[i-1]?.flight)continue
      contacts++
      const soles=transition(frames,i).map(p=>p.sole)
      // Distance beyond a single descent and ascent counts each reversal twice.
      const path=soles.slice(1).reduce((sum,y,k)=>sum+Math.abs(y-soles[k]),0)
      const extra=(path-soles[0]-soles.at(-1))/2+Math.min(...soles)
      assert.ok(extra<.008,`sole reversed ${extra} m on contact ${contacts}`)
    }
    assert.equal(contacts,spotter?2:1)
  })
}

test('the final inversion puts the ankles above the hips and head on both kick-outs',()=>{
  const frames=replay({flatBed:'worlds'},meter)
  for(const [leg,roll] of [['Mount',900],['Dismount',1260]]){
    const i=frames.findIndex(f=>f.flight&&f.leg===leg&&f.roll>=roll)
    const a=frames[i-1],b=frames[i]
    geometry(between(a,b,(roll-a.roll)/(b.roll-a.roll)))
    const point=name=>new Vector3().setFromMatrixPosition(rig.joints[name].matrixWorld)
    const ankle=point('ankle'),hip=point('hip'),head=point('head')
    assert.ok(ankle.y>hip.y&&hip.y>head.y)
    for(const pivot of [hip,head]){
      const angle=ankle.clone().sub(pivot).angleTo(new Vector3(0,1,0))
      assert.ok(angle<5*Math.PI/180,leg+' bent through vertical')
    }
  }
})

test('Worlds presents the same contact, yaw and landing between ticks live and in replay',()=>{
  const options={flatBed:'worlds',routine:'full'}
  const frames=replay(options,meter),game=new LivePass(options,meter)
  for(let i=0;i<frames.length-1;i++){
    example(game)
    game.advance(stepFrame*(i?1:1.5))
    const live=picture(game,frame(game,false))
    const review=picture(game,frames[i],{frames,i:i+.5})
    for(const key of ['x','airY','angle','yaw','hullY','depth','v','t']){
      assert.ok(Math.abs(live[key]-review[key])<1e-7,key+' at '+i)
    }
    const mesh=live.surface?.heights,recorded=review.surface?.heights
    assert.equal(mesh?.length,recorded?.length)
    if(mesh)assert.ok(mesh.every((h,j)=>Math.abs(h-recorded[j])<1e-12),'sheet at '+i)
    const delta=live.yaw-frames[i].yaw
    assert.ok(Math.abs(Math.sin(delta/2))<.023,'yaw jumped at '+i)
  }
  assert.deepEqual(game.outcome,frames.at(-1).result)
})

test('a short final flight tick shares the descent and the rising net never stops at toe-off',()=>{
  for(const routine of ['quad','split','full','puck']){
    const frames=replay({flatBed:'worlds',routine},meter)
    const shown=frames.map((f,i)=>between(f,frames[i+1],0))
    const travel=i=>shown[i].airY-shown[i-1].airY
    for(const [i,f] of shown.entries()){
      if(!i)continue
      if(!f.flight&&shown[i-1].flight){
        assert.equal(f.airY,frames[i].airY)
        for(const j of [i-1,i,i+1])assert.ok(travel(j)<-.015,routine+' stalled on arrival at '+j)
      }
      if(f.flight&&shown[i-1].phase==='bed'){
        for(const j of [i-1,i,i+1])assert.ok(travel(j)>.015,routine+' stalled on release at '+j)
      }
    }
  }
})

test('quarter speed and high refresh rates advance inside a single physics tick',()=>{
  const frames=replay({flatBed:'worlds'},meter)
  const i=frames.findIndex(f=>f.flight&&f.leg==='Mount'&&f.t>.31)
  for(const hz of [60,90,120,144,240]){
    const advance=.25/hz/stepFrame
    const a=frames[i],b=frames[i+1]
    let last=a
    for(let u=advance;u<1;u+=advance){
      const part=between(a,b,u)
      assert.ok(part.airY>last.airY&&part.airY<b.airY)
      assert.ok(part.angle<last.angle&&part.angle>b.angle)
      assert.ok(Math.abs(part.x-last.x-(b.x-a.x)*advance)<1e-8)
      last=part
    }
  }
})

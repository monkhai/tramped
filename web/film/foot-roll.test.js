import assert from 'node:assert/strict'
import test from 'node:test'
import {Group,Matrix4,Vector3} from 'three'
import {createBed} from '../../studies/trampoline/bed.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {measure,sockSupport} from '../anatomy.js'
import {poses} from '../flight.js'
import {createPracticeFlight} from '../practice-mode.js'
import {standingPlane} from '../spring-bed.js'
import {seatDrop,strongHeightRun} from '../spring-demo.js'
import {feetBend} from '../spring-flight.js'
import {contactSheet,soleSupport,springPlacement} from '../visuals/contact.js'
import {displayRig} from '../visuals/rig.js'
import {seatView} from '../visuals/seat.js'
import {springFrame} from '../visuals/spring-frame.js'
import {createFootRoll} from './foot-roll.js'

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`)
const position=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const vertex=(m,i)=>new Vector3().fromBufferAttribute(m.geometry.attributes.position,i).applyMatrix4(m.matrixWorld)

function athlete(sex){
  const rig=displayRig(sex),person=new Group(),bed=createBed(TRAMPOLINE)
  person.add(rig.root)
  const roll=createFootRoll(rig,bed)
  const fit=contactSheet(bed,TRAMPOLINE.height),support=soleSupport(rig,bed.bed)
  const socks=[],legs=[]
  rig.root.traverse(m=>{
    if(m.material?.name==='Rib knit socks')socks.push(m)
    if(m.geometry?.attributes.cutPoint)legs.push(m)
  })
  // Track one thread on the underside of the toe, never a changing
  // lowest vertex. Keep the two sides separate on a banked landing.
  const uv=socks[0].geometry.attributes.uv
  let index=0
  const score=i=>Math.abs(uv.getY(i)-.204)+.01*Math.abs(uv.getX(i)-.967)
  for(let i=1;i<uv.count;i++)if(score(i)<score(index))index=i
  const toes=()=>socks.map(m=>vertex(m,index))
  function place(frame){
    roll.restore()
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    Object.assign(frame,fit(frame))
    const fitted=rig.applyPose(seatView(frame,bed.heightAt))
    rig.root.position.copy(measure(rig,'center').center).negate()
    person.rotation.set(0,-frame.yaw,frame.angle,'ZYX')
    person.updateMatrixWorld(true)
    const contact={height:support(frame.x,-Infinity),extent:-sockSupport(rig).minY}
    const {height}=springPlacement(frame,rig.joints,bed.heightAt,fitted.sit,contact)
    person.position.set(frame.x,height,0)
    person.updateMatrixWorld(true)
    return fitted
  }
  return {rig,person,roll,place,toes,legs,socks,gap:()=>-support(0,-Infinity)}
}

function loaded(weight,yaw=0,angle=0){
  const pose={}
  for(const key in feetBend)pose[key]=poses.straight[key]+weight*(feetBend[key]-poses.straight[key])
  return {phase:'bed',support:'feet',x:.1,airY:.25,hullY:-.75,angle,yaw,pose,
    surface:{columns:10,rows:6,heights:new Float64Array(60)}}
}

// Rows lying together at the back of the knee used to invert on a lean.
// Check oriented areas as well as the thread and pigment references.
function checkSurface(source,draw){
  assert.equal(draw.index,source.index)
  for(const [name,value] of Object.entries(source.attributes)){
    if(name==='position'||name==='normal')assert.notEqual(draw.attributes[name],value)
    else assert.equal(draw.attributes[name],value)
  }
  const indices=source.index.array
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),base=new Vector3(),fit=new Vector3()
  function area(g,k,n){
    const p=g.attributes.position
    a.fromBufferAttribute(p,indices[k])
    b.fromBufferAttribute(p,indices[k+1])
    c.fromBufferAttribute(p,indices[k+2])
    return n.crossVectors(b.sub(a),c.sub(a))
  }
  let min=1,max=1
  for(let k=0;k<indices.length;k+=3){
    const lengthSq=area(source,k,base).lengthSq()
    if(lengthSq<1e-16)continue
    area(draw,k,fit)
    min=Math.min(min,base.dot(fit)/lengthSq)
    max=Math.max(max,fit.lengthSq()/lengthSq)
  }
  assert.ok(min>.3&&max<4,`oriented area min ${min}, area max ${Math.sqrt(max)}`)
}

function checkPoint(sock,side,source){
  checkSurface(source,sock.geometry)
  const local=new Matrix4().copy(side.knee.matrixWorld).invert().multiply(sock.matrixWorld)
  const a=new Vector3(),b=new Vector3()
  const {position,uv}=sock.geometry.attributes
  let heel=0,tip=Infinity,front=-Infinity,back=Infinity,drift=0
  for(let i=0;i<position.count;i++){
    a.fromBufferAttribute(source.attributes.position,i).applyMatrix4(local)
    b.fromBufferAttribute(position,i).applyMatrix4(local)
    const t=uv.getY(i),x=b.x-side.ankle.position.x
    heel=Math.min(heel,x)
    if(t>.2089)tip=Math.min(tip,x)
    if(Math.abs(t-.166)<.001){
      front=Math.max(front,x)
      back=Math.min(back,x)
    }
    // No shortening of the point, lateral spread or motion under the cuff.
    drift=Math.max(drift,Math.abs(b.y-a.y),Math.abs(b.z-a.z),t<-.022?Math.abs(b.x-a.x):0)
  }
  near(drift,0)
  assert.ok(heel>-.061&&heel<-.054)
  assert.ok(tip>.039&&tip<.043)
  const reach=tip-.5*(front+back)
  assert.ok(reach>.003&&reach<.005,'point continues just past the centre of the ball')
  assert.ok(front-back>.050&&front-back<.060)
}

for(const sex of ['male','female']){
  test(sex+' · rolled waist matches a full pass and the same pose can expose the original legs',()=>{
    const {roll,place,legs}=athlete(sex),source=legs.map(m=>m.geometry)
    const reference=displayRig(sex),plain=[]
    reference.root.traverse(m=>{if(m.geometry?.attributes.cutPoint)plain.push(m.geometry)})
    for(const load of [.75,.2]){
      const frame=loaded(load),pose=place(frame)
      reference.applyPose(frame.pose)
      const versions=source.map(g=>g.attributes.normal.version)
      source.forEach((g,i)=>assert.deepEqual(g.attributes.normal.array,plain[i].attributes.normal.array))
      assert.ok(roll.apply(frame,pose))
      const rolled=legs.map((m,i)=>{
        assert.equal(source[i].attributes.normal.version,versions[i])
        return m.geometry.attributes.normal.array.slice()
      })
      roll.restore()
      // Neither exit bends the legs again. A sock-only correction still
      // returns true even though it needs the complete source leg.
      const air=load===.2
      const exit=air?{phase:'air',clearance:1}:{planted:true}
      assert.equal(roll.apply({...frame,...exit},pose),air)
      legs.forEach((m,i)=>{
        assert.equal(m.geometry,source[i])
        for(const key of ['position','normal'])
          assert.deepEqual(m.geometry.attributes[key].array,plain[i].attributes[key].array)
      })
      // Redraw the same pose without another bend.
      assert.ok(roll.apply(frame,pose))
      legs.forEach((m,i)=>assert.deepEqual(m.geometry.attributes.normal.array,rolled[i]))
      roll.restore()
    }
  })

  test(sex+' · pointed socks keep their reach and spacing through a turn, then restore before contact',()=>{
    const {rig,roll,place,toes,socks,legs}=athlete(sex)
    const frame={...loaded(0,1.25,.39),phase:'air',hullY:1.6,airY:2.77}
    const pose=place(frame),raw=toes(),original=measure(rig)
    const source=socks.map(m=>m.geometry),trousers=legs.map(m=>m.geometry)
    const matrices=socks.map(m=>m.matrixWorld.clone())
    assert.ok(roll.apply(Object.freeze(frame),Object.freeze(pose)))
    socks.forEach((m,i)=>{
      checkPoint(m,rig.sides[i],source[i])
      assert.deepEqual(m.matrixWorld,matrices[i])
      assert.equal(legs[i].geometry,trousers[i])
    })
    assert.deepEqual(measure(rig,'center').center,original.center)
    const full=toes()
    assert.ok(roll.apply(frame,pose))
    assert.deepEqual(toes(),full)
    let previous=Infinity
    for(const clearance of [.86,.67,.45,.22,.055,0]){
      const applied=roll.apply({...frame,clearance},pose)
      assert.equal(applied,clearance>.055)
      const shift=toes()[0].distanceTo(raw[0])
      assert.ok(shift<=previous&&(!applied||shift>0))
      previous=shift
    }
    for(const folded of [poses.pike,poses.tuck,poses.puck,{...pose,ankle:30}]){
      assert.ok(roll.apply(frame,pose))
      assert.equal(roll.apply(frame,folded),false)
      assert.deepEqual(toes(),raw)
    }
    assert.ok(roll.apply(frame,pose))
    roll.restore()
    socks.forEach((m,i)=>assert.equal(m.geometry,source[i]))
    assert.deepEqual(measure(rig),original)
  })

  test(sex+' · one material point stays planted on the first powered rebound',()=>{
    const {rig,person,roll,place,toes,gap,legs,socks}=athlete(sex)
    const game=createPracticeFlight(()=>1)
    game.press('Space')
    const original=[],corrected=[]
    for(let tick=1;tick<=486;tick++){
      game.step()
      if(tick<480)continue
      // Sample exactly 2.400–2.430 game seconds, including every 5 ms tick.
      game.buffer=game.stepSize
      const frame={...springFrame(game),touchPose:game.stroke.touch},pose=place(frame)
      assert.equal(frame.phase,'bed')
      const before=measure(rig),body=person.matrixWorld.clone()
      const joints=rig.sides.flatMap(s=>[s.thigh,s.knee,s.ankle,s.toe])
      const matrices=joints.map(j=>j.matrixWorld.clone())
      const attributes=legs.map(m=>({...m.geometry.attributes}))
      const transforms=socks.map(m=>m.matrixWorld.clone())
      original.push(toes())
      near(gap(),0)
      assert.ok(roll.apply(Object.freeze(frame),Object.freeze(pose)))
      corrected.push(toes())
      near(gap(),0)
      assert.deepEqual(measure(rig,'center').center,before.center)
      assert.deepEqual(person.matrixWorld,body)
      joints.forEach((j,i)=>assert.deepEqual(j.matrixWorld,matrices[i]))
      // Redrawing or scrubbing the same frame never compounds a shift.
      roll.apply(frame,pose)
      assert.deepEqual(toes(),corrected.at(-1))
      roll.restore()
      roll.restore()
      assert.deepEqual(measure(rig),before)
      legs.forEach((m,i)=>{
        for(const [key,value] of Object.entries(attributes[i]))
          assert.equal(m.geometry.attributes[key],value)
      })
      socks.forEach((m,i)=>assert.deepEqual(m.matrixWorld,transforms[i]))
    }
    for(let i=0;i<2;i++){
      const travel=trace=>Math.max(...trace.map(pair=>pair[i].x))-Math.min(...trace.map(pair=>pair[i].x))
      assert.ok(travel(original)>.08)
      assert.ok(travel(corrected)<.002)
    }
  })

  test(sex+' · both cuffs track partial loads, turns and sloped cloth without moving the pelvis',()=>{
    const {rig,roll,place,toes,gap,legs}=athlete(sex)
    for(const [load,yaw,angle] of [[.2,0,0],[.55,Math.PI,.08],[1,Math.PI/2,0],
      [.8,1.5*Math.PI,0],[.6,7.2,2*Math.PI],[1,Math.PI/2,.2]]){
      const frame=loaded(load,yaw,angle),pose=place(frame)
      const raw=toes(),clearance=gap()
      const samples=legs.map(leg=>{
        const {cutPoint}=leg.geometry.attributes
        const indices=[-.03,.28,.65,.875].map(d=>{
          let best=0
          for(let i=0;i<cutPoint.count;i++)
            if(Math.abs(cutPoint.getX(i)-d)<Math.abs(cutPoint.getX(best)-d))best=i
          return best
        })
        const read=()=>indices.map(i=>vertex(leg,i))
        return {read,source:read()}
      })
      assert.ok(roll.apply(frame,pose))
      near(gap(),clearance)
      const shifts=toes().map((v,i)=>v.sub(raw[i]))
      near(shifts[0].x,shifts[1].x)
      near(shifts[0].z,shifts[1].z)
      for(const [i,delta] of shifts.entries()){
        assert.ok(delta.x*Math.cos(yaw)+delta.z*Math.sin(yaw)<-.02)
        near(delta.x*Math.sin(yaw)-delta.z*Math.cos(yaw),0,1e-5)
        const {read,source}=samples[i],drawn=read()
        const hip=position(rig.sides[i].thigh),ankle=position(rig.sides[i].ankle)
        near(drawn[0].distanceTo(source[0]),0)
        near(drawn[1].distanceTo(hip),source[1].distanceTo(hip))
        near(drawn[2].distanceTo(ankle.clone().add(delta)),source[2].distanceTo(ankle))
        near(drawn[3].sub(source[3]).distanceTo(delta),0)
      }
      roll.restore()
      assert.deepEqual(toes(),raw)
    }
    const original=legs.map(m=>m.geometry)
    for(const lean of [.2,-.2]){
      const frame={...loaded(1,0,lean),x:.32},pose=place(frame)
      assert.ok(roll.apply(frame,pose))
      legs.forEach((m,i)=>checkSurface(original[i],m.geometry))
      roll.restore()
    }
  })
}

test('tilted feet landings follow the changing bed slope without a sideways step',()=>{
  const {rig,roll,place,toes,gap,legs}=athlete('male')
  const original=legs.map(m=>m.geometry)
  // Two successful flips land at 10.85° and 13.83°. The bed under the
  // rolled heel drops more than 12 mm and 25 mm respectively. The legs
  // still have room to follow it through both compression and rebound.
  for(const [release,minDrop] of [[.075,.018],[.070,.025]]){
    const game=createPracticeFlight(()=>1)
    // Read the end of each 5 ms interval without advancing the input clock.
    const end=Object.assign(Object.create(game),{buffer:game.stepSize})
    game.press('Space')
    let previous,drop=0
    for(let tick=1;tick<=488;tick++){
      if(!game.count&&game.phase==='bed')game.press('ArrowRight')
      if(game.count===1&&game.t>=release-1e-9)game.release('ArrowRight')
      game.step()
      if(tick<451)continue
      const frame={...springFrame(end),touchPose:game.stroke.touch}
      assert.equal(frame.phase,'bed')
      assert.equal(frame.support,'feet')
      const pose=place(frame),raw=toes(),before=measure(rig)
      near(gap(),0)
      assert.ok(roll.apply(frame,pose))
      near(gap(),0)
      const shown=toes()
      for(const [i,point] of shown.entries()){
        if(previous)near(point.x,previous[i].x,.005)
        const shift=point.clone().sub(raw[i])
        const {thigh,knee,ankle}=rig.sides[i]
        const a=position(thigh),b=position(knee),c=position(ankle)
        const length=a.distanceTo(b)+b.distanceTo(c)
        assert.ok(a.distanceTo(c.add(shift))<length)
        drop=Math.max(drop,-shift.y)
      }
      if(tick===480)legs.forEach((leg,i)=>checkSurface(original[i],leg.geometry))
      previous=shown
      roll.restore()
      assert.deepEqual(measure(rig),before)
    }
    assert.ok(game.lastLanding.ok)
    assert.ok(drop>minDrop)
  }
})

test('Height Run switches from planted legs to pointed socks and restores the support readings',()=>{
  const {rig,roll,place,gap,socks,legs}=athlete('male')
  const meshes=[...legs,...socks],original=meshes.map(m=>m.geometry)
  const game=createPracticeFlight(()=>1)
  let elapsed=0
  for(const [time,phase] of [[.610,'bed'],[2.450,'air']]){
    game.advance(time-elapsed,strongHeightRun.input)
    elapsed=time
    const frame={...springFrame(game),touchPose:game.stroke?.touch}
    assert.equal(frame.phase,phase)
    const pose=place(frame),before=gap()
    assert.ok(roll.apply(frame,pose))
    if(phase==='bed'){
      near(before,0)
      near(gap(),before)
    }else{
      // In free flight the forward point is over a different patch of
      // sloping bed. Measure reach relative to the shin instead.
      assert.ok(gap()>1)
      socks.forEach((m,i)=>checkPoint(m,rig.sides[i],original[legs.length+i]))
    }
    meshes.forEach((m,i)=>assert.equal(m.geometry!==original[i],i<2?phase==='bed':phase==='air'))
    roll.restore()
    near(gap(),before)
    meshes.forEach((m,i)=>assert.equal(m.geometry,original[i]))
  }
})

test('a seat, body drop, airborne unpointed twist, miss or planted finish clears the correction immediately',()=>{
  const {roll,place,toes,person}=athlete('male')
  const frame=loaded(.75),pose=place(frame),original=toes()
  for(const change of [{phase:'air',turns:[{}]},{phase:'miss'},{fall:{}},{support:'front'},
    {support:'back'},{support:'seat'},{seatWeight:.1},{planted:true},{finishing:true},{surface:null}]){
    assert.ok(roll.apply(frame,pose))
    assert.equal(roll.apply({...frame,...change},pose),false)
    assert.deepEqual(toes(),original)
  }
  assert.equal(roll.apply(frame,{...pose,sit:.1}),false)
  assert.equal(roll.apply(frame,{...pose,ankle:-8,spread:15}),false)
  person.position.y+=.04
  person.updateMatrixWorld(true)
  assert.equal(roll.apply(frame,pose),false)
})

test('the end pads keep their original contact and the fit fades inboard',()=>{
  const {roll,place,toes}=athlete('female')
  for(const sign of [-1,1]){
    let last=0
    for(const x of [1.94,1.75,1.65,1.6,1.55,1.5,1.45]){
      const frame={...loaded(1,sign<0?0:Math.PI),x:x*sign}
      const pose=place(frame),raw=toes()
      assert.equal(roll.apply(frame,pose),x<1.68)
      const offset=toes()[0].sub(raw[0])
      assert.ok(Math.abs(offset.y)<.012)
      const shift=offset.x*sign
      assert.ok(shift>=last&&shift-last<.075)
      last=shift
    }
    assert.ok(last>.18)
    roll.restore()
  }
})

test('a seat drop leaves the heels free, then the next feet landing rolls normally',()=>{
  const {roll,place,toes,gap}=athlete('female')
  const game=createPracticeFlight(()=>1)
  seatDrop.warmUp(game)
  const seen=[]
  for(let i=0;i<800;i++){
    seatDrop.input(game)
    game.step()
    if(game.phase!=='bed'||Math.round(game.t*1000)!==100)continue
    const frame={...springFrame(game),touchPose:game.stroke.touch}
    const pose=place(frame),raw=toes()
    seen.push(frame.support)
    if(frame.support==='seat'){
      assert.equal(roll.apply(frame,pose),false)
      assert.deepEqual(toes(),raw)
      continue
    }
    assert.equal(frame.liftoffSupport,'seat')
    assert.ok(frame.touchPose.hip>80&&pose.hip<33)
    near(gap(),0)
    assert.ok(roll.apply(frame,pose))
    near(gap(),0)
    roll.restore()
    assert.deepEqual(toes(),raw)
    break
  }
  assert.deepEqual(seen,['seat','feet'])
})

test('a tuck still opening at impact never receives a second, opposing foot motion',()=>{
  const {roll,place,toes}=athlete('male')
  const game=createPracticeFlight(()=>1)
  game.press('Space')
  let checked=0
  for(let tick=1;tick<=520;tick++){
    if(game.count===1&&game.phase==='air'){
      const y=game.bodyHeight-standingPlane
      if(game.stage==='fall'&&y<1.5&&y>.1)game.press('KeyS')
      else game.release('KeyS')
    }
    game.step()
    if(game.count!==1||game.phase!=='bed'||tick%6)continue
    const frame={...springFrame(game),touchPose:game.stroke.touch}
    assert.equal(frame.support,'feet')
    assert.ok(frame.touchPose.knee>20)
    const pose=place(frame),raw=toes()
    assert.equal(roll.apply(frame,pose),false)
    assert.deepEqual(toes(),raw)
    checked++
  }
  assert.ok(checked>7)
})

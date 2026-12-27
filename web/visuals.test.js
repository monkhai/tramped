import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Group,Vector3,Triangle,Raycaster} from 'three'
import {PNG} from 'pngjs'
import {bodyMeter,poses} from './flight.js'
import {seatPose,SpringFlight} from './spring-flight.js'
import {seatDrop} from './spring-demo.js'
import {stride} from './dmt/stride.js'
import {measure} from './anatomy.js'
import {displayRig} from './visuals/rig.js'
import {seatSupport,seatView} from './visuals/seat.js'
import {contactSheet,springPlacement} from './visuals/contact.js'
import {springFrame} from './visuals/spring-frame.js'
import {stillPose,setStill,angles,names,degrees} from './visuals/stills.js'
import {makeClip,sample} from '../transition/motion.js'
import {shadeAthlete,weights,openLight} from './visuals/shading.js'
import {preparePanel} from './visuals/panel-fields.js'
import {pelvis} from './visuals/pelvis.js'
import {cutPattern} from './visuals/drape.js'
import {selectDetails} from './visuals/surface.js'
import {resolution} from './visuals/charts.js'
import {createTrampoline,TRAMPOLINE} from '../studies/trampoline/model.js'
import {legStudy} from '../scripts/athlete/leg-study.mjs'
import files from './visuals/registration.json' with {type:'json'}
import schema from './visuals/shading.json' with {type:'json'}

const near=(a,b,d=.00001)=>assert.ok(Math.abs(a-b)<=d,a+' expected '+b+' ± '+d)
const point=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const palm=({s,wrist})=>new Vector3(0,0,-s).transformDirection(wrist.matrixWorld)

test('Transferred clothing and the synchronous fit produce identical legs across pose changes',()=>{
  for(const athlete of ['male','female']){
    const cut=athlete==='female'?pelvis:null
    const panels={}
    for(const side of [-1,1]){
      const data=preparePanel(side,cut)
      const buffers=[...Object.values(data),...Object.values(data.fields)]
        .filter(ArrayBuffer.isView).map(a=>a.buffer)
      panels[side]=structuredClone(data,{transfer:buffers})
    }
    const warmed=displayRig(athlete,{panels}),direct=displayRig(athlete)
    const legs=rig=>rig.sides[0].thigh.parent.children.filter(m=>m.geometry?.attributes.cutPoint)
    const a=legs(warmed),b=legs(direct)
    assert.equal(a.length,2)
    assert.equal(b.length,2)
    for(const pose of ['standing','pike','tuck','straight']){
      for(const rig of [direct,warmed])rig.applyPose(stillPose(pose))
      for(let i=0;i<2;i++){
        for(const key of ['cutPoint','cutHeight','color','position','normal']){
          const array=m=>m.geometry.attributes[key].array
          const left=array(a[i]),right=array(b[i])
          assert.equal(left.length,right.length)
          assert.ok(left.every((v,j)=>Object.is(v,right[j])),[athlete,pose,i,key].join(' '))
        }
      }
    }
  }
})

test('Seated wrists extend behind the hips with down-facing palms and fingers along the legs',()=>{
  const r=displayRig()
  r.applyPose(seatPose)
  for(const side of r.sides){
    near(palm(side).y,-1)
    const wrist=point(side.wrist),hand=point(side.hand)
    assert.ok(wrist.x<0&&wrist.x>-.10)
    assert.ok(wrist.z*side.s>.174)
    near(hand.y,wrist.y);near(hand.x-wrist.x,.179)
  }
  r.applyPose(poses.takeoff)
  for(const side of r.sides)near(palm(side).x,1,.002)
})

test('The overhead forearm stays over the elbow when the palms turn forward',()=>{
  const r=displayRig()
  r.applyPose(stillPose('takeoff'))
  const upper=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position:p,bindPoint:b}=upper.geometry.attributes
  for(const side of r.sides){
    // Compare the actual silhouette, not the centre of the bone. Skinning
    // used to move the muscle to the outside of the forearm by 16 mm.
    const around=y=>{
      let lo=Infinity,hi=-Infinity
      for(let i=0;i<b.count;i++){
        if(b.getW(i)<.6||Math.abs(p.getY(i)-y)>.011)continue
        const z=p.getZ(i)*side.s
        if(z<=0)continue
        lo=Math.min(lo,z);hi=Math.max(hi,z)
      }
      assert.ok(hi-lo>.074&&hi-lo<.102)
      return (lo+hi)/2
    }
    const y=point(side.elbow).y
    near(around(y),around(y+.074),.008)
    near(palm(side).x,1,.002)
  }
})

test('The two twist shapes finish at the right shoulder without crossed forearms',()=>{
  const r=displayRig(),g=new Group()
  g.add(r.root)
  for(const name of ['twist','puck']){
    setStill(g,r,name)
    const [a,b]=r.sides
    const right=point(a.wrist),left=point(b.wrist)
    assert.ok(right.z>left.z&&left.z>.045)
    near(right.y,left.y,.015)
    assert.ok(right.distanceTo(left)<.13)
    assert.ok(point(a.elbow).z-point(b.elbow).z>.15)
    assert.ok(Math.abs(point(a.elbow).z-point(a.shoulder).z)<.035)
    assert.ok(point(a.shoulder).distanceTo(right)<.215)

    // The wrist centres alone can look fine even when two knuckles
    // occupy the same space. Bound *every* vertex on its own side of a
    // separating plane, expressed in the rotating chest's frame.
    const upper=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
    const {position,bindPoint:bind}=upper.geometry.attributes
    const chest=r.joints.chest.matrixWorld.clone().invert().multiply(upper.matrixWorld)
    const normal=new Vector3(-.11,-.07,1).normalize()
    const v=new Vector3()
    let innerRight=Infinity,innerLeft=-Infinity
    for(let i=0;i<position.count;i++){
      if(bind.getY(i)>=-.015||bind.getW(i)<=.9)continue
      const d=v.fromBufferAttribute(position,i).applyMatrix4(chest).dot(normal)
      if(bind.getZ(i)>0)innerRight=Math.min(innerRight,d)
      else innerLeft=Math.max(innerLeft,d)
    }
    const clearance=innerRight-innerLeft
    assert.ok(clearance>0&&clearance<.002,name+' fist clearance '+clearance)
  }
})

test('The biceps shorten and rise on both arms, then relax without drift',()=>{
  const r=displayRig(),v=new Vector3()
  const m=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {bindPoint:b,position:p}=m.geometry.attributes
  function peaks(elbow){
    r.applyPose({elbow,spread:9})
    return r.sides.map(part=>{
      // Isolate the muscle belly on the rest mesh. Measure in the arm's
      // local coordinates so a shoulder turn cannot masquerade as flex.
      const frame=part.shoulder.matrixWorld.clone().invert().multiply(m.matrixWorld)
      let peak=-Infinity
      const profile=[]
      for(let i=0;i<b.count;i++){
        if(b.getY(i)<.295||b.getY(i)>.363||part.s*b.getZ(i)<.082||b.getW(i)<.85)continue
        v.fromBufferAttribute(p,i).applyMatrix4(frame)
        peak=Math.max(peak,v.x)
        profile.push([v.x,-v.y])
      }
      // The highest point can straddle two rings. Include its immediate
      // neighbours when locating the centre of the contraction.
      let total=0,center=0
      for(const [x,d] of profile){
        const w=Math.exp((x-peak)/.0017)
        center+=w*d;total+=w
      }
      return {peak,along:center/total}
    })
  }
  const straight=peaks(0),mid=peaks(45),flexed=peaks(90)
  for(const [i,arm] of flexed.entries()){
    const gain=arm.peak-straight[i].peak,shift=straight[i].along-arm.along
    assert.ok(gain>.003&&gain<.014,'biceps protrusion '+gain)
    assert.ok(arm.along<mid[i].along&&mid[i].along<straight[i].along)
    assert.ok(shift>.027&&shift<.080,'shoulderward shift '+shift)
  }
  near(flexed[0].peak,flexed[1].peak,.002)
  near(flexed[0].along,flexed[1].along,.002)
  assert.deepEqual(peaks(0),straight)
})

test('Hip, knee and ankle select independent cloth folds and fully release on opening',()=>{
  const r=displayRig()
  const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  const shapes=()=>panels.map(m=>m.geometry.attributes.position.array.slice())
  const matches=copy=>panels.every((m,i)=>m.geometry.attributes.position.array.every((x,j)=>x===copy[i][j]))
  function check(source,hip,knee){
    r.applyPose(typeof source==='string'?stillPose(source):source,false,Number(source==='puck'))
    for(const m of panels){
      const {hipMix,kneeMix}=m.material.userData
      for(const [weights,dominant] of [[hipMix,hip],[kneeMix,knee]]){
        const a=weights.toArray()
        assert.ok(a.every(x=>x>=0))
        near(a.reduce((x,y)=>x+y),1)
        assert.ok(a[dominant]>.9)
      }
    }
  }
  check({},0,0)
  const relaxed=shapes()
  check({ankle:73},1,1)
  assert.ok(!matches(relaxed))
  check('pike',3,1)
  check('puck',2,2)
  check('tuck',3,3)
  check({},0,0)
  assert.ok(matches(relaxed))
})

test('Each trouser panel wraps around the leg with four bounded, distinct relief patterns',()=>{
  for(const side of [-1,1]){
    const {map,offset}=cutPattern(side)
    const {width,height,data}=map.image
    assert.equal(data.length,width*height*4)
    const samples=new Set()
    for(let channel=0;channel<4;channel++){
      const values=[]
      for(let row=-8;row<=83;row++){
        const d=row/100
        near(offset(0,d,channel),offset(1,d,channel),1e-8)
        for(let j=0;j<16;j++)values.push(offset(j/16,d,channel))
      }
      assert.ok(values.every(x=>Math.abs(x)<.008))
      assert.ok(values.some(x=>Math.abs(x)>.001))
      samples.add(values.join(','))
    }
    assert.equal(samples.size,4)
  }
})

test('The leotard pulls taut overhead and keeps its cut when changing the print',async()=>{
  const r=displayRig()
  shadeAthlete(r,await readFile(new URL('visuals/shading.bin',import.meta.url)))
  const m=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {jersey,shirtTension:t}=m.material.userData
  const {bindingDistance,raisedPoint}=m.geometry.attributes
  assert.equal(bindingDistance.count,m.geometry.attributes.position.count)
  assert.ok(bindingDistance.array.some(d=>d<0)&&bindingDistance.array.some(d=>d>0))
  r.applyPose(stillPose('standing'))
  near(t.y,1)
  r.applyPose(stillPose('straight'))
  const airborne=t.y
  assert.ok(airborne>.1&&airborne<.3)
  r.applyPose(stillPose('takeoff'))
  assert.ok(t.y>0&&t.y<airborne)
  r.dress({pattern:'classic',body:'#792234',accent:'#f1d5a1',binding:'#5a0827'})
  r.applyPose(stillPose('tuck'))
  near(t.x,1);near(t.y,1)
  assert.equal(m.material.userData.jersey,jersey)
  assert.equal(m.geometry.attributes.bindingDistance,bindingDistance)
  assert.equal(m.geometry.attributes.raisedPoint,raisedPoint)
})

test('The packed normal update matches Three.js on every posed upper-body vertex',()=>{
  const r=displayRig()
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  for(const name of ['standing','tuck','pike','twist']){
    r.applyPose(stillPose(name))
    const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
    for(const m of [mesh,...panels]){
      const g=m.geometry,bounds=g.boundingSphere.clone()
      g.computeBoundingSphere()
      assert.ok(bounds.equals(g.boundingSphere),name+' '+m.material.name+' bounds differ')
    }
    const copy=mesh.geometry.clone()
    copy.computeVertexNormals()
    // The normal view can share its Wasm allocation with positions and indices.
    const equal=Buffer.copyBytesFrom(copy.attributes.normal.array)
      .equals(Buffer.copyBytesFrom(mesh.geometry.attributes.normal.array))
    assert.ok(equal,name+' normal data changed')
    copy.dispose()
  }
})

test('An arm change reuses both trouser panels while a hip change rebuilds them',()=>{
  const r=displayRig(),pose={hip:130,knee:132,elbow:45}
  const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  const versions=()=>panels.map(m=>m.geometry.attributes.position.version)
  r.applyPose(pose)
  const start=versions()
  r.applyPose({...pose,elbow:70})
  assert.deepEqual(versions(),start)
  // Both of these angles are past the last fold-control threshold.
  // The hip rotation itself still changes the shape in pelvis space.
  r.applyPose({...pose,hip:133,elbow:70})
  assert.ok(versions().every((v,i)=>v>start[i]))
})

test('From the front and both diagonals the folded thigh stays behind the shin below the kneecap',()=>{
  const r=displayRig()
  r.applyPose(stillPose('tuck'))
  const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  // Scan down the outside of each shin from a 45° view. A second
  // intersection with the thigh used to leave a sharp triangle here.
  for(const [i,{s,knee}] of r.sides.entries()){
    const out=new Vector3(1,0,s).normalize(),right=new Vector3(1,0,-s).normalize()
    const ray=new Raycaster()
    for(const x of [-.037,-.024,-.01])for(let y=-.015;y>=-.07;y-=.005){
      const origin=point(knee).addScaledVector(out,.45).addScaledVector(right,x)
      origin.y+=y
      ray.set(origin,out.clone().negate())
      const hit=ray.intersectObject(panels[i],false)[0]
      assert.ok(hit&&hit.uv.y>.445,'Knee '+s+' at '+x+', '+y+' on '+hit?.uv.y)
    }
    for(const x of [-.03,0,.03])for(let y=-.04;y>=-.095;y-=.005){
      ray.set(point(knee).add(new Vector3(.45,y,x*s)),new Vector3(-1,0,0))
      const hit=ray.intersectObject(panels[i],false)[0]
      assert.ok(hit&&hit.uv.y>.445,'Front knee '+s+' at '+x+', '+y+' on '+hit?.uv.y)
    }
  }
})

test('Tuck draws the ankles together and tapers the toes, then releases the feet and grip completely',()=>{
  const r=displayRig(),v=new Vector3()
  const socks=r.root.getObjectsByProperty('isMesh',true).filter(m=>m.material.name.startsWith('Rib'))
  const upper=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  assert.equal(socks.length,2)
  const surfaces=[upper,...socks].map(m=>m.geometry.attributes.position.array)
  r.applyPose(stillPose('straight'))
  const open=surfaces.map(a=>a.slice())
  for(const pose of ['straight','tuck']){
    r.applyPose(stillPose(pose))
    for(const [i,sock] of socks.entries()){
      const {position,uv}=sock.geometry.attributes
      let ankle=Infinity,ball=0,toe=0
      for(let k=0;k<position.count;k++){
        const z=v.fromBufferAttribute(position,k).applyMatrix4(sock.matrixWorld).z*r.sides[i].s
        assert.ok(z>.0004,'Crossed sock at '+k)
        const d=uv.getY(k)
        if(Math.abs(d-.05)<.0025)ankle=Math.min(ankle,z)
        if(Math.abs(d-.145)<.0025)ball=Math.max(ball,z)
        if(Math.abs(d-.20)<.0025)toe=Math.max(toe,z)
      }
      near(ankle,pose==='tuck'?.001:.008,.0015)
      assert.ok(toe>.03&&toe<.68*ball)
    }
    const {position,bindPoint:b}=upper.geometry.attributes
    for(let i=0;i<b.count;i++){
      if(b.getY(i)<-.07&&b.getW(i)>.8)assert.ok(position.getZ(i)*Math.sign(b.getZ(i))>0)
    }
  }
  r.applyPose(stillPose('straight'))
  assert.ok(surfaces.every((a,i)=>a.every((v,k)=>v===open[i][k])))
})

test('The tighter pike keeps leg lengths, the tuck lowers the chin, scoring poses stay untouched',()=>{
  const r=displayRig(),raw=structuredClone(poses)
  const tuck=r.applyPose(poses.tuck)
  assert.ok(tuck.neck>poses.tuck.neck)
  const pike=r.applyPose(poses.pike)
  assert.equal(pike.knee,0)
  assert.equal(pike.cradle,1)
  for(const side of r.sides){
    near(point(side.knee).distanceTo(point(side.thigh)),Math.hypot(.445,.021))
    near(point(side.ankle).distanceTo(point(side.knee)),Math.hypot(.43,.016))
    const ratio=point(side.hand).sub(point(side.knee)).dot(point(side.ankle).sub(point(side.knee)))/(.43**2)
    assert.ok(ratio>.32&&ratio<.87)
    assert.ok(palm(side).y>.90)
  }
  assert.deepEqual(poses,raw)
})

// Index the rendered triangles in 25 mm cells. The nearest surface point
// can be inside a triangle, even if none of its three vertices are close.
function surfaceDistance(mesh,include){
  const {attributes:{position},index}=mesh.geometry
  const points=Array.from({length:position.count},(_,i)=>include&&!include(i)?null:
    new Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld))
  const cells=new Map(),q=new Vector3(),n=new Vector3()
  const key=(x,y,z)=>x+256*(y+256*z)
  const cell=v=>key(Math.round(v.x*40),Math.round(v.y*40),Math.round(v.z*40))
  for(let k=0;k<index.count;k+=3){
    const a=points[index.getX(k)],b=points[index.getX(k+1)],c=points[index.getX(k+2)]
    if(!a||!b||!c)continue
    const triangle=new Triangle(a,b,c)
    const id=cell(triangle.getMidpoint(q))
    if(!cells.has(id))cells.set(id,[])
    cells.get(id).push(triangle)
  }
  const offsets=[]
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)offsets.push(key(i,j,k))
  return v=>{
    const id=cell(v)
    let distanceSq=Infinity,side=1
    for(const offset of offsets){
      const nearby=cells.get(id+offset)
      if(!nearby)continue
      for(const tri of nearby){
        tri.closestPointToPoint(v,q)
        const d=q.distanceToSquared(v)
        if(d>=distanceSq)continue
        distanceSq=d
        tri.getNormal(n)
        side=v.dot(n)>=q.dot(n)?1:-1
      }
    }
    return 1000*Math.sqrt(distanceSq)*side
  }
}

test('Closed fists put the thumb outside the curled fingers and the finger pads against the palm',()=>{
  const rig=displayRig(),v=new Vector3()
  const hand=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position,bindPoint:b}=hand.geometry.attributes
  for(const name of ['twist','puck']){
    rig.applyPose(stillPose(name),false,Number(name==='puck'))
    for(const {s} of rig.sides){
      // Identify the pads in the open hand. The signed distances are
      // measured on the final triangles after the wrist turns inward.
      const part=check=>i=>b.getZ(i)*s>.096&&b.getW(i)>.9&&check(b.getX(i),-b.getY(i),b.getZ(i)*s)
      const palm=part((x,d)=>d>.025&&d<.12)
      const tips=part((x,d)=>x<.035&&(d>.189||(x<-.024&&d>.171)))
      const fingers=part((x,d)=>x>-.026&&x<.0345&&d>.142)
      const thumb=part((x,d,z)=>d>.122&&x>.035&&z<.165)
      for(const [label,pad,opposite] of [['fingertips',tips,palm],['thumb',thumb,fingers]]){
        const mm=surfaceDistance(hand,opposite)
        let minimum=Infinity
        for(let i=0;i<b.count;i++)if(pad(i))
          minimum=Math.min(minimum,mm(v.fromBufferAttribute(position,i).applyMatrix4(hand.matrixWorld)))
        assert.ok(minimum>0&&minimum<1.5,name+' '+s+' '+label+' clearance '+minimum+' mm')
      }
    }
  }
})

for(const athlete of ['male','female'])test(athlete+' — Both hands touch the legs without cutting through either held grip',()=>{
  const rig=displayRig(athlete),v=new Vector3()
  const upper=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position,bindPoint:bind}=upper.geometry.attributes
  const panels=rig.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  for(const pose of ['tuck','pike']){
    rig.applyPose(stillPose(pose))
    for(const [side,panel] of panels.entries()){
      const signedMM=surfaceDistance(panel)
      let fingers=0,palm=0,minimum=Infinity,thumb=Infinity
      const sign=rig.sides[side].s
      const index=pose==='tuck'?surfaceDistance(upper,i=>
        bind.getZ(i)*sign>.096&&bind.getW(i)>.9&&bind.getY(i)<-.143&&bind.getX(i)<.034):null
      let gap=Infinity
      for(let i=0;i<position.count;i++){
        const h=bind.getY(i)
        if(h>.215||bind.getW(i)<.9||bind.getZ(i)*rig.sides[side].s<.08)continue
        const d=signedMM(v.fromBufferAttribute(position,i).applyMatrix4(upper.matrixWorld))
        minimum=Math.min(d,minimum)
        if(h<-.143&&bind.getX(i)>.035&&bind.getZ(i)*sign<.165){
          thumb=Math.min(thumb,d)
          if(index)gap=Math.min(gap,index(v))
        }
        if(d<1.8){
          if(h<-.166)fingers++
          else if(h<-.038)palm++
        }
      }
      const label=pose+' hand '+side+' '
      assert.ok(minimum>=0&&minimum<=1.2,label+minimum+' mm clearance')
      assert.ok(fingers>30&&palm>60,label+'requires both fingers and palm')
      assert.ok(thumb>0&&thumb<2,label+'thumb clearance '+thumb+' mm')
      if(index)assert.ok(gap>0&&gap<2,label+'thumb to index '+gap+' mm')
    }
  }
})

for(const athlete of ['male','female'])test(athlete+' — Hands sweep around the shin when entering or leaving a tuck',()=>{
  const rig=displayRig(athlete),v=new Vector3()
  const upper=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position:p,bindPoint:b}=upper.geometry.attributes
  const panels=rig.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  const moments={
    'straight-tuck':[16,16.5,17,17.5,18,18.5],
    'tuck-straight':[3,3.5,4,4.5,5,5.5],
    'takeoff-tuck':[24,24.5,25]
  }
  for(const [id,frames] of Object.entries(moments)){
    const clip=makeClip(id,poses)
    for(const frame of frames){
      const pose=rig.applyPose(sample(clip,frame))
      const weight=weights(pose)[schema.order.indexOf('tuck')]
      if(pose.grab<.5)near(openLight(weight,pose.grab),weight)
      if(pose.grab>.94)assert.ok(openLight(weight,pose.grab)<.05)
      for(const [i,panel] of panels.entries()){
        const mm=surfaceDistance(panel)
        let closest=Infinity
        for(let k=0;k<b.count;k++){
          if(b.getY(k)>-.035||b.getZ(k)*rig.sides[i].s<.08||b.getW(k)<.9)continue
          const d=mm(v.fromBufferAttribute(p,k).applyMatrix4(upper.matrixWorld))
          closest=Math.min(closest,d)
        }
        assert.ok(closest>=0,id+' frame '+frame+' hand '+i+' inside shin by '+(-closest)+' mm')
        if(pose.grab>.94)assert.ok(closest<6,id+' missed the shin at '+frame)
      }
    }
  }
})

test('The grip pulls the fabric over both calves and releases without changing the leg pose',()=>{
  const rig=displayRig()
  const panels=rig.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  const pose=stillPose('pike'),loose={...pose,elbow:25}
  const copy=()=>panels.map(m=>m.geometry.attributes.position.array.slice())
  near(rig.applyPose(loose).cradle,0)
  const before=copy()
  near(rig.applyPose(pose).cradle,1)
  const held=copy()
  for(const [i,panel] of panels.entries()){
    const {cutPoint}=panel.geometry.attributes
    let peak=0
    for(let k=0;k<held[i].length;k++){
      const change=Math.abs(before[i][k]-held[i][k])
      if(cutPoint.getX(Math.floor(k/3))<.39)assert.equal(change,0)
      peak=Math.max(peak,change)
    }
    assert.ok(peak>.002&&peak<.005,'pike pressure '+peak)
  }
  rig.applyPose(loose)
  assert.deepEqual(copy(),before)
  rig.applyPose(stillPose('tuck'))
  rig.applyPose(pose)
  assert.deepEqual(copy(),held)
})

for(const athlete of ['male','female'])test(athlete+' — Pike reaches around the calves without hand intersections or a wrist snap',()=>{
  const rig=displayRig(athlete),v=new Vector3()
  const upper=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position,bindPoint:b}=upper.geometry.attributes
  const panels=rig.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  const moments={
    'straight-pike':[19.5,20,20.5,21,22],
    'pike-straight':[3,4,4.5,4.75,5,5.25,5.5,6],
    'tuck-pike':[11.5,12,12.25,12.5,13],
    'pike-tuck':[4,4.5,5,5.5,6],
    'takeoff-pike':[26,27,27.5,28]
  }
  for(const [id,frames] of Object.entries(moments)){
    const clip=makeClip(id,poses)
    const prev=[]
    for(const frame of frames){
      rig.applyPose(sample(clip,frame))
      for(const [i,panel] of panels.entries()){
        const {s,shoulder,elbow,wrist}=rig.sides[i]
        const label=id+' frame '+frame+' hand '+i
        const hand=point(wrist)
        near(hand.distanceTo(point(elbow)),.255)
        near(point(shoulder).distanceTo(point(elbow)),.30)
        if(prev[i]&&id!=='takeoff-pike'){
          const travel=hand.distanceTo(prev[i].hand)/(frame-prev[i].frame)
          assert.ok(travel<.105,label+' wrist moved '+travel+' m/frame')
        }
        prev[i]={hand,frame}
        const cloth=panel.geometry.attributes.cutPoint
        const mm=surfaceDistance(panel,k=>cloth.getX(k)>.32)
        let closest=Infinity
        for(let k=0;k<b.count;k++){
          if(b.getY(k)>-.035||b.getZ(k)*s<.08||b.getW(k)<.9)continue
          closest=Math.min(closest,mm(v.fromBufferAttribute(position,k).applyMatrix4(upper.matrixWorld)))
        }
        assert.ok(closest>=0,label+' inside calf by '+(-closest)+' mm')
      }
    }
  }
})

test('The female leotard stays joined at the waist as the spine bends',()=>{
  const rig=displayRig('female')
  const upper=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {bindPoint,position}=upper.geometry.attributes
  const pelvis=rig.sides[0].thigh.parent
  const current=new Vector3(),rest=new Vector3()
  // The upper and lower meshes overlap here. Both sets of vertices
  // should move with the pelvis, including in the deepest folds.
  const waist=[]
  for(let i=0;i<bindPoint.count;i++){
    const h=bindPoint.getY(i)
    if(!bindPoint.getW(i)&&h>=.078&&h<=.1)waist.push(i)
  }
  assert.ok(waist.length>0)
  for(const name of ['standing','tuck','pike','puck','seat']){
    rig.applyPose(stillPose(name))
    const toPelvis=pelvis.matrixWorld.clone().invert().multiply(upper.matrixWorld)
    for(const i of waist){
      current.fromBufferAttribute(position,i).applyMatrix4(toPelvis)
      rest.fromBufferAttribute(bindPoint,i)
      assert.ok(current.distanceTo(rest)<.00001,name+' pulled the waist away from the hip')
    }
  }
})

test('The female gymnast has fitted legs and a sock cuff without the trouser folds',()=>{
  const rig=displayRig('female')
  rig.applyPose(stillPose('standing'))
  const legs=rig.root.getObjectsByProperty('isMesh',true).filter(m=>m.material.userData.leotard)
  assert.equal(legs.length,2)
  for(const mesh of legs){
    const {cutPoint,cutHeight,position}=mesh.geometry.attributes
    assert.equal(mesh.material.userData.drape,undefined)
    assert.ok(cutHeight.array.every(v=>v===0))
    function breadth(depth){
      let lo=Infinity,hi=-Infinity
      for(let i=0;i<position.count;i++)if(Math.abs(cutPoint.getX(i)-depth)<.0025){
        lo=Math.min(lo,position.getZ(i))
        hi=Math.max(hi,position.getZ(i))
      }
      assert.ok(hi>lo,'missing section at '+depth)
      return hi-lo
    }
    const thigh=breadth(.218),calf=breadth(.576),ankle=breadth(.797),cuff=breadth(.842)
    assert.ok(thigh>calf&&calf>cuff&&cuff>ankle)
    // The panel follows the hip inward and lies flat across the centre.
    function front(depth,width=Infinity){
      let x=-Infinity
      for(let i=0;i<position.count;i++){
        if(Math.abs(cutPoint.getX(i)-depth)>.0025||Math.abs(position.getZ(i))>width)continue
        x=Math.max(x,position.getX(i))
      }
      assert.ok(x>0,'missing front at '+depth)
      return x
    }
    assert.ok(front(.031)<front(.135)-.008,'loose fabric in front of the thigh')
    near(front(.071,.005),front(.071,.024),.004)
  }
})

test('The female pelvis shares the upper thigh edges and stays closed when either hip moves',()=>{
  const rig=displayRig('female')
  rig.applyPose({})
  const legs=rig.root.getObjectsByProperty('isMesh',true).filter(m=>m.material.userData.leotard)
  const [a,b]=legs.map(m=>m.geometry.attributes.position)
  for(const {geometry:g} of legs){
    const {count,stride}=g.userData.rings,indices=g.index.array
    // Each edge on the upper leg ring belongs to a pelvis triangle with
    // the opposite winding. The last ring vertex repeats the first UV.
    const edges=new Set()
    for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
      const u=indices[i+j],v=indices[i+(j+1)%3],w=indices[i+(j+2)%3]
      if(w>=count&&u<stride&&v<stride){
        assert.equal(u,(v+1)%(stride-1))
        edges.add(v)
      }
    }
    assert.equal(edges.size,stride-1)
  }
  const centre=[]
  for(let i=legs[0].geometry.userData.rings.count;i<a.count;i++)if(a.getZ(i)===0)centre.push(i)
  assert.ok(centre.some(i=>a.getY(i)>.1)&&centre.some(i=>a.getY(i)<-.08))
  function joined(){
    for(const i of centre){
      near(a.getX(i),b.getX(i),1e-7)
      near(a.getY(i),b.getY(i),1e-7)
      near(a.getZ(i),b.getZ(i),1e-7)
    }
  }
  for(const name of ['tuck','pike','seat']){
    rig.applyPose(stillPose(name))
    joined()
  }
  for(const hipTwist of [-18,0,18]){
    rig.applyPose({hip:65,hipSide:14,hipTwist,knee:50})
    joined()
  }
  for(let i=0;i<24;i++){
    const step=stride({phase:'run',x:-15+i*.32,t:1+i*.04})
    rig.applyPose(step.pose,false,0,step)
    joined()
  }
  // A cached leg must follow its neighbour even when its own pose holds.
  const limb=hip=>({hip,knee:30,ankle:30,shoulder:0,elbow:0})
  const drive=hip=>rig.applyPose({},false,0,{weight:1,near:limb(12),far:limb(hip)})
  drive(0)
  const held=centre.map(i=>a.getX(i))
  drive(80)
  joined()
  assert.ok(centre.some((i,k)=>Math.abs(a.getX(i)-held[k])>.008))
  const version=a.version
  drive(80)
  assert.equal(a.version,version)
})

test('Deferring the editor stance produces the same fitted surface and both hand grips',async()=>{
  for(const athlete of ['male','female']){
    const data=await readFile(new URL('visuals/'+(athlete==='female'?'female-':'')+'shading.bin',import.meta.url))
    const original=displayRig(athlete),live=displayRig(athlete,{deferStudy:true})
    for(const rig of [original,live])shadeAthlete(rig,data)
    const meshes=rig=>rig.root.getObjectsByProperty('isMesh',true).map(mesh=>mesh.geometry)
    const a=meshes(original),b=meshes(live)
    assert.equal(b.length,a.length)
    for(const pose of ['study','pike','tuck']){
      if(pose!=='study')for(const rig of [original,live])rig.applyPose(stillPose(pose))
      for(const [i,g] of a.entries()){
        const expected=g.attributes,actual=b[i].attributes
        const keys=pose==='study'?Object.keys(expected):['position','normal']
        for(const key of keys){
          const x=expected[key].array,y=actual[key].array
          assert.ok(Buffer.from(x.buffer,x.byteOffset,x.byteLength).equals(
            Buffer.from(y.buffer,y.byteOffset,y.byteLength)),[athlete,pose,i,key].join(' '))
        }
      }
    }
  }
})

test('Both gymnasts keep the same skeleton and grounded soles across all ten light studies',async()=>{
  const male=displayRig(),female=displayRig('female')
  assert.ok(male.root.getObjectByName('Curls'))
  assert.ok(female.root.getObjectByName('Competition bun'))
  assert.equal(displayRig('unknown').female,false)
  shadeAthlete(female,await readFile(new URL('visuals/female-shading.bin',import.meta.url)))
  for(const name of schema.order){
    const pose=stillPose(name),wrap=Number(name==='puck')
    for(const rig of [male,female])rig.applyPose(pose,false,wrap)
    for(const key of Object.keys(male.joints))
      assert.deepEqual(point(female.joints[key]),point(male.joints[key]),name+' '+key)
    const a=measure(male),b=measure(female)
    near(a.minY,b.minY)
    near(a.center.distanceTo(b.center),0)
    for(const mesh of female.root.getObjectsByProperty('isMesh',true)){
      const {position,normal,shadeA}=mesh.geometry.attributes
      assert.equal(shadeA.count,position.count)
      assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite),name+' '+mesh.name)
    }
  }
})

test('Every angle is unique and every painted view has valid registration and matching mesh data',async()=>{
  assert.equal(new Set(Array.from({length:360},(_,i)=>degrees(i))).size,360)
  assert.equal(degrees(-1),359)
  assert.equal(degrees(360),0)
  const r=displayRig()
  const data=await readFile(new URL('visuals/shading.bin',import.meta.url))
  assert.equal(schema.samples,112)
  assert.deepEqual(schema.grips,['tuck','pike'])
  shadeAthlete(r,data)
  const panels=r.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  for(const m of panels){
    const light=m.geometry.attributes.shadeC
    assert.equal(light.itemSize,4)
    for(const channel of ['getZ','getW']){
      let affected=0
      for(let i=0;i<light.count;i++)if(light[channel](i)>.1)affected++
      assert.ok(affected>500&&affected<light.count/3,'Expected a local shadow under the palm')
    }
  }
  r.applyPose({})
  const body=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  assert.equal(body.geometry.attributes.raisedPoint.count,body.geometry.attributes.position.count)
  for(const m of r.root.getObjectsByProperty('isMesh',true)){
    for(const [name,a] of Object.entries(m.geometry.attributes))
      assert.ok(a.array.every(Number.isFinite),m.name+' invalid neutral '+name)
  }
  for(const name in names){
    const p=r.applyPose(stillPose(name),false,Number(name==='puck'))
    const mix=weights(p)
    near(mix.reduce((a,b)=>a+b),1)
    assert.ok(mix[schema.order.indexOf(name)]>.89,name)
    const {size:[w,h],rects}=files[name]
    assert.equal(rects.length,angles.length)
    for(const [x,y,a,b] of rects)assert.ok(x>=0&&y>=0&&a>0&&b>0&&a+x<=w&&b+y<=h)
  }
})

test('The rear tuck drawings face the matching camera directions',async()=>{
  const source=await readFile(new URL('../design/reference-turns/tuck.png',import.meta.url))
  const {width,data}=PNG.sync.read(source)
  // In a rear three-quarter view the bowed head leads the trunk. The
  // painting puts the two diagonals on opposite ends of its lower row.
  for(const angle of [225,315]){
    const [left,top,w,h]=files.tuck.rects[angle/45]
    let count=0,sum=0
    for(let row=0;row<.21*h;row++)for(let col=0;col<w;col++){
      const i=((top+row)*width+left+col)*4
      if(data[i]<115&&data[i+1]<96&&data[i+2]<83){
        sum+=col;count++
      }
    }
    assert.ok(count>100)
    assert.ok((sum/count/w-.5)*Math.cos(angle*Math.PI/180)>.035,'Tuck '+angle+'°')
  }
})

test('Every pose and relief tile has surface data at the resolution used by the shader',async()=>{
  const read=async name=>PNG.sync.read(await readFile(new URL('visuals/'+name+'.png',import.meta.url)))
  const image=await read('weave')
  assert.equal(image.width,4*resolution)
  assert.equal(image.height,3*resolution)
  assert.equal(schema.order.length,10)
  const labels=[...schema.order,'arm relief','tendon shading']
  for(const [i,name] of labels.entries()){
    const left=i%4*resolution,top=Math.floor(i/4)*resolution
    let count=0
    for(let y=top;y<top+resolution;y+=4)for(let x=left;x<left+resolution;x+=4){
      if(Math.abs(image.data[(y*image.width+x)*4]-128)>2)count++
    }
    assert.ok(count>450,name+' texture missing')
  }
  const detail=await read('fiber')
  assert.deepEqual([detail.width,detail.height],[1792,1920])
  const split=924*detail.width*4
  for(const part of [detail.data.subarray(128*detail.width*4,split),detail.data.subarray(split)])
    assert.ok(part.some((x,i)=>i%4===0&&x<100),'missing material detail')
  const fitted=await read('female-fiber')
  for(let y=0;y<128;y++){
    const row=atlas=>atlas.data.subarray(4*y*atlas.width,4*(y*atlas.width+128))
    assert.deepEqual(row(detail),row(fitted),'Both Tramped kits should carry the same crest')
  }
})

test('The female material atlas covers the uniform, crest and a seamless pair of leg maps',async()=>{
  const map=PNG.sync.read(await readFile(new URL('visuals/female-fiber.png',import.meta.url)))
  assert.deepEqual([map.width,map.height],[1536,2048])
  const sample=(x,y)=>map.data[(y*map.width+x)*4]
  function variation(left,top,width,height){
    let lo=255,hi=0,count=0
    for(let y=top;y<top+height;y+=4)for(let x=left;x<left+width;x+=4){
      const value=sample(x,y)
      lo=Math.min(lo,value)
      hi=Math.max(hi,value)
      if(Math.abs(value-128)>6)count++
    }
    assert.ok(count>450&&hi-lo>45,'missing contrast at '+left+', '+top)
  }
  variation(0,0,128,128)
  for(const x of [0,512,1024])variation(x,290,512,453)
  // The front meridian appears twice so both sides interpolate through
  // the same height and colour at the duplicated vertex of each ring.
  for(const x of [0,768]){
    for(const y of [1170,1440,1710])variation(x,y,768,155)
    for(let y=1024;y<2048;y++)assert.equal(sample(x+8,y),sample(x+759,y))
  }
  // A change to the hip contour can move the leg projection without
  // changing the atlas size or the UV seam. Allow one grey level of rounding.
  const photo=PNG.sync.read(await readFile(new URL('../design/materials/legs.png',import.meta.url)))
  const projected=new Uint8Array(map.width*map.height)
  legStudy(photo,projected)
  const start=map.width*1024
  assert.ok(projected.subarray(start).every((v,i)=>Math.abs(v-map.data[4*(start+i)])<=1),
    'Leg maps no longer match the fit. Run node scripts/athlete/fiber.mjs --female')
})

test('A change of the third closest pose fades its relief out before the maps swap',()=>{
  const samples=[new Vector3(),new Vector3(),new Vector3()]
  const mix=d=>{
    selectDetails([.47,.33,.1-d,.1+d,0,0,0,0,0,0],samples)
    const out=[0,0,0,0]
    for(const {x,y,z} of samples){
      assert.ok(z>=0&&z<=1)
      out[Math.round(4*x+12*y)]=z
    }
    return out
  }
  const a=mix(-.000001),b=mix(0),c=mix(.000001)
  assert.ok(a[2]>0&&c[3]>0)
  assert.equal(b[2]+b[3],0)
  for(let i=0;i<4;i++)near(a[i],c[i])
})

for(const athlete of ['male','female'])for(const mode of ['raw','projected'])
test(athlete+' — Seat drop plants both palms on the '+mode+' bed and returns to feet',()=>{
  const meter=bodyMeter()
  const g=new SpringFlight(seatDrop.settings,meter)
  const control=new SpringFlight(seatDrop.settings,meter)
  const r=displayRig(athlete),world=new Group(),bed=createTrampoline()
  const fit=contactSheet(bed,TRAMPOLINE.height)
  world.add(r.root)
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position:p,bindPoint:b}=mesh.geometry.attributes
  const v=new Vector3()
  let tested=0,opened=false,feet=false
  seatDrop.warmUp(g);seatDrop.warmUp(control)
  while(g.total<seatDrop.seconds){
    seatDrop.input(g);seatDrop.input(control)
    const frame=mode==='projected'?springFrame(g):g
    if(mode==='projected')Object.assign(frame,fit(frame))
    else bed.setSurface(g.surface)
    const pose=seatView(frame,bed.heightAt)
    if(g.phase==='bed'&&g.support==='seat'&&frame.clearance<=0&&Math.round(g.t*200)%6===0){
      world.position.set(0,0,0);world.rotation.set(0,0,0);r.root.position.set(0,0,0)
      world.updateMatrixWorld(true)
      const f=r.applyPose(pose)
      assert.equal(f.sit,1)
      const body=measure(r)
      r.root.position.copy(body.center).negate()
      world.rotation.set(0,-g.yaw,g.angle,'ZYX')
      world.updateMatrixWorld(true)
      const {plant,height}=mode==='projected'?
        springPlacement(frame,r.joints,bed.heightAt,f.sit,{height:g.airY,extent:body.center.y-body.minY}):
        seatSupport(g,r.joints,bed.heightAt,f.sit,g.airY)
      world.position.set(g.x,height,0)
      world.updateMatrixWorld(true)
      r.plantHands(bed.heightAt,plant)
      const pads=[0,0]
      for(let i=0;i<p.count;i++){
        if(b.getW(i)<.75||b.getY(i)>-.055)continue
        v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
        const delta=v.y-bed.heightAt(v.x,v.z)
        assert.ok(delta>=-.00001,'finger through webbing')
        if(delta<.003)pads[Number(v.z>0)]++
      }
      assert.ok(pads.every(n=>n>90))
      for(const m of r.root.getObjectsByProperty('isMesh',true)){
        if(!m.material.name.startsWith('Rib'))continue
        const a=m.geometry.attributes.position
        for(let i=0;i<a.count;i+=5){
          v.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld)
          assert.ok(v.y>bed.heightAt(v.x,v.z)-.007,'sock through webbing')
        }
      }
      tested++
    }
    if(g.count===4&&g.phase==='air'&&g.t>.4){
      assert.ok(pose.hip<2)
      opened=true
    }
    if(g.phase==='bed'&&g.count===4&&g.support==='feet')feet=true
    g.step();control.step()
  }
  assert.ok(tested>=8&&opened&&feet)
  for(const k of ['v','airY','x','angle','yaw','spin','peak','count','total','phase','support'])
    assert.equal(g[k],control[k],k)
  assert.deepEqual(g.lastLanding,control.lastLanding)
  bed.dispose()
})

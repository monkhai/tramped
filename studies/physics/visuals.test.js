import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Group,Vector3,Triangle,Raycaster} from 'three'
import {PNG} from 'pngjs'
import {bodyMeter,poses} from './flight.js'
import {seatPose,SpringFlight} from './spring-flight.js'
import {seatDrop} from './spring-demo.js'
import {measure} from './anatomy.js'
import {displayRig} from './visuals/rig.js'
import {seatSupport,seatView} from './visuals/seat.js'
import {stillPose,setStill,angles,names,degrees} from './visuals/stills.js'
import {shadeAthlete,weights} from './visuals/shading.js'
import {selectDetails} from './visuals/surface.js'
import {resolution} from './visuals/charts.js'
import {createTrampoline} from '../trampoline/model.js'
import files from './visuals/registration.json' with {type:'json'}
import schema from './visuals/shading.json' with {type:'json'}

const near=(a,b,d=.00001)=>assert.ok(Math.abs(a-b)<=d,a+' expected '+b+' ± '+d)
const point=node=>new Vector3().setFromMatrixPosition(node.matrixWorld)
const palm=({s,wrist})=>new Vector3(0,0,-s).transformDirection(wrist.matrixWorld)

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

test('The packed normal update matches Three.js on every posed upper-body vertex',()=>{
  const r=displayRig()
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  for(const name of ['standing','tuck','pike','twist']){
    r.applyPose(stillPose(name))
    const copy=mesh.geometry.clone()
    copy.computeVertexNormals()
    const equal=Buffer.from(copy.attributes.normal.array.buffer)
      .equals(Buffer.from(mesh.geometry.attributes.normal.array.buffer))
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

test('Both hands touch the trousers without cutting through either held grip',()=>{
  const rig=displayRig(),v=new Vector3()
  const upper=rig.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position,bindPoint:bind}=upper.geometry.attributes
  const panels=rig.sides[0].thigh.parent.children.filter(m=>m.material?.name.startsWith('Silver'))
  assert.equal(panels.length,2)
  for(const pose of ['tuck','pike']){
    rig.applyPose(stillPose(pose))
    for(const [side,panel] of panels.entries()){
      const signedMM=surfaceDistance(panel)
      let fingers=0,palm=0,minimum=Infinity
      for(let i=0;i<position.count;i++){
        const h=bind.getY(i)
        if(h>.215||bind.getW(i)<.9||bind.getZ(i)*rig.sides[side].s<.08)continue
        const d=signedMM(v.fromBufferAttribute(position,i).applyMatrix4(upper.matrixWorld))
        minimum=Math.min(d,minimum)
        if(d<1.8){
          if(h<-.166)fingers++
          else if(h<-.038)palm++
        }
      }
      const label=pose+' hand '+side+' '
      assert.ok(minimum>=0&&minimum<=1.2,label+minimum+' mm clearance')
      assert.ok(fingers>30&&palm>60,label+'requires both fingers and palm')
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
  shadeAthlete(r,data)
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
  const source=await readFile(new URL('../../design/reference-turns/tuck.png',import.meta.url))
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
  for(const part of [detail.data.subarray(0,split),detail.data.subarray(split)])
    assert.ok(part.some((x,i)=>i%4===0&&x<100),'missing material detail')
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

test('Pike to seat drop plants both hands on the moving bed and returns upright to feet',()=>{
  const meter=bodyMeter()
  const g=new SpringFlight(seatDrop.settings,meter)
  const control=new SpringFlight(seatDrop.settings,meter)
  const r=displayRig(),world=new Group(),bed=createTrampoline()
  world.add(r.root)
  const mesh=r.root.children.find(m=>m.geometry?.attributes.bindPoint)
  const {position:p,bindPoint:b}=mesh.geometry.attributes
  const v=new Vector3()
  let tested=0,opened=false,feet=false
  seatDrop.warmUp(g);seatDrop.warmUp(control)
  while(g.total<seatDrop.seconds){
    seatDrop.input(g);seatDrop.input(control)
    bed.setSurface(g.surface)
    const pose=seatView(g,bed.heightAt)
    if(g.phase==='bed'&&g.support==='seat'&&g.clearance<=0&&Math.round(g.t*200)%6===0){
      world.position.set(0,0,0);world.rotation.set(0,0,0);r.root.position.set(0,0,0)
      world.updateMatrixWorld(true)
      const f=r.applyPose(pose)
      assert.equal(f.sit,1)
      r.root.position.copy(measure(r).center).negate()
      world.rotation.set(0,-g.yaw,g.angle,'ZYX')
      world.updateMatrixWorld(true)
      const {plant,height}=seatSupport(g,r.joints,bed.heightAt,f.sit,g.airY)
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

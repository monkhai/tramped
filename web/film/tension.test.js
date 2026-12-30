import assert from 'node:assert/strict'
import test from 'node:test'
import {Group,Matrix4,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {measure,sockSupport} from '../anatomy.js'
import {createPracticeFlight} from '../practice-mode.js'
import {feetBend} from '../spring-flight.js'
import {contactSheet,soleSupport,springPlacement,triangleHeight} from '../visuals/contact.js'
import {displayRig} from '../visuals/rig.js'
import {springFrame} from '../visuals/spring-frame.js'
import {createFootRoll} from './foot-roll.js'
import {dressHardware} from './hardware.js'
import {createTension} from './tension.js'

const close=(a,b,e=2e-7)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`)

function apparatus(t,athlete){
  const rig=createTrampoline()
  dressHardware(rig)
  const {bed,suspension}=rig,coils=suspension.children.find(m=>m.isInstancedMesh)
  const sheet=contactSheet(rig,TRAMPOLINE.height),tension=createTension(rig,athlete)
  const source=bed.geometry,wire=coils.geometry,hardware=coils.instanceMatrix
  const {widthSegments:nx,heightSegments:nz}=source.parameters
  t.after(()=>{tension.restore();rig.dispose()})
  function load(x,d){
    const surface={columns:10,rows:6,heights:new Float64Array(60)}
    const state=Object.freeze({phase:'bed',support:'feet',x,hullY:-d/(1-.2*d),surface})
    sheet(state)
    return state
  }
  return {rig,bed,coils,source,wire,hardware,nx,nz,row:nx+1,load,sheet,...tension}
}

test('The loaded transverse strips shorten outside the fixed soles, with the original weave and smooth normals',t=>{
  const {rig,bed,source,apply,restore,nx,nz,row,load}=apparatus(t)
  const state=load(0,.80),{position,normal,uv}=source.attributes
  const xyz=position.array.slice(),norm=normal.array.slice(),revision=position.version
  const centre=(nz/2)*row+nx/2
  function length(p){
    let arc=0
    for(let k=centre;k<centre+nz/2*row;k+=row){
      arc+=Math.hypot(p.getZ(k+row)-p.getZ(k),p.getY(k+row)-p.getY(k))
    }
    return arc
  }
  assert.ok(apply(state))
  const draw=bed.geometry,{position:p,normal:n}=draw.attributes
  assert.equal(draw.index,source.index)
  assert.equal(draw.attributes.uv,uv)
  assert.equal(draw.parameters,source.parameters)
  assert.notEqual(position,p)
  assert.notEqual(normal,n)
  close(length(position),1.35013,.0001)
  assert.ok(length(position)-length(p)>.10)
  const shift=position.getZ(centre+nz/2*row)-p.getZ(centre+nz/2*row)
  assert.ok(shift>.15&&shift<.26)
  close(p.getZ(nx/2),-p.getZ(nz*row+nx/2))
  const a=new Vector3(),dx=new Vector3(),dz=new Vector3(),N=new Vector3()
  for(let j=0,k=0;j<=nz;j++)for(let i=0;i<=nx;i++,k++){
    assert.equal(p.getX(k),position.getX(k))
    // The taut profile can lift slack between nodes as well as lower
    // the hem. Keep the full sheet between the load and the rest plane.
    assert.ok(p.getY(k)>=position.getY(centre)&&p.getY(k)<=0)
    if(!i||!j||i===nx||j===nz)assert.ok(p.getY(k)<position.getY(k))
    if(Math.abs(position.getZ(k))<=.40)assert.equal(p.getZ(k),position.getZ(k))
    if(Math.hypot(position.getX(k),position.getZ(k))<=.31){
      assert.equal(p.getY(k),position.getY(k))
      assert.ok(N.fromBufferAttribute(n,k).distanceTo(a.fromBufferAttribute(normal,k))<2e-6)
    }
    if(j)assert.ok(p.getZ(k)-p.getZ(k-row)>.399*TRAMPOLINE.bedWidth/nz)
    dx.fromBufferAttribute(p,i<nx?k+1:k).sub(a.fromBufferAttribute(p,i?k-1:k))
    dz.fromBufferAttribute(p,j<nz?k+row:k).sub(a.fromBufferAttribute(p,j?k-row:k))
    N.fromBufferAttribute(n,k)
    assert.ok(N.y>0&&N.distanceTo(dz.cross(dx).normalize())<2e-6)
  }
  close(rig.heightAt(0,.1),-.8)
  assert.deepEqual(position.array,xyz)
  assert.deepEqual(normal.array,norm)
  assert.equal(position.version,revision)
  assert.deepEqual(state.surface.heights,new Float64Array(60))
  const previous=p.version
  assert.ok(apply(state))
  assert.equal(bed.geometry,draw)
  assert.equal(p.version,previous)
  restore()
  assert.equal(bed.geometry,source)
})

test('The long edges and red tapes curve smoothly towards the landing',t=>{
  const {bed,source,apply,restore,nx,nz,row,load}=apparatus(t)
  for(const x of [0,-.84,.84])for(const depth of [.3,.4,.8,.95]){
    apply(load(x,depth))
    const p=bed.geometry.attributes.position
    const hit=Math.round(nx*(.5+x/source.parameters.width))
    for(const j of [0,nz/4,3*nz/4,nz]){
      const start=j*row
      // The near pad obscures the bottom in the training footage.
      // Compare the outer 60% of each half of the binding, allowing
      // for camera angle and grid spacing. See visuals/free-bed.md.
      if(j===0||j===nz)for(const end of [0,nx]){
        const corner=start+end
        const drop=f=>p.getY(corner)-p.getY(corner+Math.round((hit-end)*f))
        close(drop(.30)/drop(.60),.41,.06)
      }
      for(let i=1,k=start+1;i<nx;i++,k++){
        if(i!==hit)assert.ok(p.getY(k+Math.sign(hit-i))<p.getY(k),'the tape keeps descending')
        const bend=p.getY(k-1)-2*p.getY(k)+p.getY(k+1)
        const pull=p.getZ(k-1)-2*p.getZ(k)+p.getZ(k+1)
        assert.ok(Math.abs(bend)<.003&&Math.abs(pull)<.001,'no kink at a grid line')
      }
    }
    restore()
  }
})

test('A centred landing pulls the middle springs down on all four rails, then releases them',t=>{
  const {coils,load,apply,restore}=apparatus(t)
  const m=new Matrix4(),hook=new Vector3(),rail=new Vector3()
  function drops(depth){
    restore()
    apply(load(0,depth))
    const sides=[],ends=[]
    for(let i=0;i<coils.count;i++){
      coils.getMatrixAt(i,m)
      hook.setFromMatrixPosition(m)
      rail.set(.2,0,0).applyMatrix4(m)
      if(Math.abs(rail.x)<.01)sides.push(rail.y-hook.y)
      if(Math.abs(rail.z)<.06)ends.push(rail.y-hook.y)
    }
    assert.equal(sides.length,2)
    assert.equal(ends.length,4)
    return [...sides,...ends]
  }
  const rest=drops(0),light=drops(.4),deep=drops(.8)
  for(let i=0;i<deep.length;i++){
    assert.ok(deep[i]>(i<2?.18:.07),`spring ${i} dropped ${deep[i]} m below its rail`)
    assert.ok(deep[i]>light[i]&&light[i]>rest[i])
  }
  assert.deepEqual(drops(.4),light)
  assert.deepEqual(drops(0),rest)
})

test('Every dressed spring follows the moving triangle and keeps its rail eye, radial gauge and winding geometry',t=>{
  const {bed,source,coils,hardware,wire,apply,restore,nx,nz,row,load}=apparatus(t)
  const state=load(.84,.95)
  const original=hardware.array.slice(),revision=hardware.version
  coils.computeBoundingSphere()
  coils.computeBoundingBox()
  const {boundingSphere,boundingBox,count,material}=coils
  const m=new Matrix4(),old=new Matrix4(),a=new Vector3(),b=new Vector3(),c=new Vector3()
  const {width,height}=source.parameters
  try{
    assert.ok(apply(state))
    assert.notEqual(coils.instanceMatrix,hardware)
    assert.equal(coils.count,count)
    assert.equal(coils.material,material)
    assert.equal(coils.geometry.attributes.position,wire.attributes.position)
    assert.equal(coils.geometry.index,wire.index)
    const p=bed.geometry.attributes.position
    let near=0,far=0,ends=0
    for(let h=0;h<count;h++){
      old.fromArray(original,16*h)
      coils.getMatrixAt(h,m)
      const [x,,z]=a.setFromMatrixPosition(old).toArray()
      const u=x*nx/width+nx/2,v=z*nz/height+nz/2
      const i=Math.floor(u),j=Math.floor(v),k=j*row+i
      const hit=axis=>triangleHeight(p.getComponent(k,axis),p.getComponent(k+1,axis),
        p.getComponent(k+row,axis),p.getComponent(k+row+1,axis),u-i,v-j)
      b.setFromMatrixPosition(m)
      close(b.x,x)
      close(b.y,hit(1))
      close(b.z,hit(2))
      const travel=Math.abs(z-b.z)
      // The closest long-rail eye is within half the 108 mm pitch.
      if(Math.abs(x-state.x)<.054)near=Math.max(near,travel)
      if(Math.abs(x+state.x)<.054)far=Math.max(far,travel)
      if(Math.abs(x)>2.12)ends=Math.max(ends,travel)
      a.set(.2,0,0).applyMatrix4(old)
      b.set(.2,0,0).applyMatrix4(m)
      assert.ok(a.distanceTo(b)<2e-7)
      m.extractBasis(a,b,c)
      close(a.dot(b),0,1e-6)
      close(a.dot(c),0,1e-6)
      close(b.dot(c),0)
      close(b.length(),c.length())
      close(b.length(),a.setFromMatrixColumn(old,1).length())
      assert.ok(m.determinant()>0)
    }
    assert.ok(near>.15,`loaded side moved ${near} m`)
    assert.ok(far<near*.15,`opposite side moved ${far} m vs ${near} m`)
    assert.ok(ends>.0001,`end hooks moved ${ends} m`)
    assert.deepEqual(hardware.array,original)
    assert.equal(hardware.version,revision)
  }finally{
    restore()
    restore()
  }
  assert.equal(coils.geometry,wire)
  assert.equal(coils.instanceMatrix,hardware)
  assert.equal(coils.boundingSphere,boundingSphere)
  assert.equal(coils.boundingBox,boundingBox)
  assert.equal(bed.geometry,source)
})

test('The hem follows either sign of recoil without history, then yields the original buffers at rest',t=>{
  const {rig,bed,coils,hardware,source,apply,restore,nx,nz,row}=apparatus(t)
  const air=Object.freeze({phase:'air',depth:0})
  const k=nz*row+nx/2
  const edge=source.attributes.position.getZ(k)
  function travel(d){
    rig.setDeflection(d)
    assert.equal(apply(air),d!==0)
    const delta=edge-bed.geometry.attributes.position.getZ(k)
    restore()
    assert.equal(bed.geometry,source)
    assert.equal(coils.instanceMatrix,hardware)
    return delta
  }
  assert.equal(travel(0),0)
  const held=travel(.82),shallow=travel(.2)
  assert.ok(held>shallow&&shallow>0)
  assert.equal(travel(-.2),shallow)
  assert.equal(travel(.82),held)
  assert.equal(travel(0),0)
})

function planted(t,sex){
  const athlete=displayRig(sex),person=new Group(),app=apparatus(t,athlete)
  const {rig,bed,sheet}=app,roll=createFootRoll(athlete,rig)
  const support=soleSupport(athlete,bed),socks=[]
  person.add(athlete.root)
  person.traverse(m=>{if(m.material?.name==='Rib knit socks')socks.push(m)})
  t.after(roll.restore)
  function place(input){
    app.restore()
    roll.restore()
    const frame=Object.freeze({...input,...sheet(input)})
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    athlete.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    const fitted=athlete.applyPose(frame.pose)
    athlete.root.position.copy(measure(athlete,'center').center).negate()
    person.rotation.set(0,-frame.yaw,frame.angle,'ZYX')
    person.updateMatrixWorld(true)
    const contact={height:support(frame.x,-Infinity),extent:-sockSupport(athlete).minY}
    const {height}=springPlacement(frame,athlete.joints,rig.heightAt,0,contact)
    person.position.set(frame.x,height,0)
    person.updateMatrixWorld(true)
    roll.apply(frame,fitted)
    return frame
  }
  return {...app,place,socks,roll,person}
}

// The check deliberately measures the complete fitted socks. The draw
// pass only has the sparse samples, even on a tilted or turned landing.
function checkSoles({source,bed,socks,nx,nz,row}){
  const {width,height}=source.parameters
  const p=source.attributes.position.array,q=bed.geometry.attributes.position.array
  let touching=0
  for(const sock of socks){
    const m=sock.matrixWorld.elements,a=sock.geometry.attributes.position.array
    for(let k=0;k<a.length;k+=3){
      const x=a[k],y=a[k+1],z=a[k+2]
      const u=(m[0]*x+m[4]*y+m[8]*z+m[12])*nx/width+nx/2
      const v=(m[2]*x+m[6]*y+m[10]*z+m[14])*nz/height+nz/2
      const level=m[1]*x+m[5]*y+m[9]*z+m[13]
      const i=Math.floor(u),j=Math.floor(v),l=3*(j*row+i)+1,r=l+3*row
      const gap=level-triangleHeight(p[l],p[l+3],p[r],p[r+3],u-i,v-j)
      const drawn=level-triangleHeight(q[l],q[l+3],q[r],q[r+3],u-i,v-j)
      assert.ok(drawn>=Math.min(0,gap)-1e-7)
      if(gap>.002)continue
      touching++
      for(const index of [l+3,r,u-i+v-j<=1?l:r+3]){
        for(let d=-1;d<=1;d++)assert.equal(q[index+d],p[index+d])
      }
    }
  }
  assert.ok(touching>0)
}

test('The 80 cm cavity narrows around the rolled soles without changing the rig, support or springs',t=>{
  const app=planted(t,'male')
  const {bed,coils,source,rig,row,nx,nz,socks,person,roll,place,apply,restore}=app
  const state={phase:'bed',support:'feet',pose:feetBend,x:0,yaw:0,angle:0,v:0,
    hullY:-.8/.84,airY:.2,surface:{columns:10,rows:6,heights:new Float64Array(60)}}
  const frame=place(state),revisions=source.attributes.position.version
  const before=[person,...socks].map(m=>m.matrixWorld.clone())
  const measured=source.attributes.position.array.slice()
  assert.ok(apply())
  const hem=bed.geometry.attributes.position.array.slice(),anchors=coils.instanceMatrix.array.slice()
  assert.ok(apply(frame))
  const {position,normal}=bed.geometry.attributes,p=position.array.slice()
  const mid=row*nz/2+nx/2
  close(position.getY(mid),-.8)
  close(position.getY(mid+6*row),-.744,.002)
  close(position.getY(mid+12*row),-.559,.002)
  close(position.getY(mid+6),-.751,.002)
  close(position.getY(mid-6),-.8)
  let base=0,arc=0
  for(let j=1,k=3*(nx/2+row);j<=nz;j++,k+=3*row){
    const l=k-3*row,dz=p[k+2]-p[l+2]
    base+=Math.hypot(dz,hem[k+1]-hem[l+1])
    arc+=Math.hypot(dz,p[k+1]-p[l+1])
    close(p[k+1],p[3*((nz-j)*row+nx/2)+1])
    if(j>nz/2)assert.ok(p[k+1]>=p[l+1],'no dip between the soles and the hook')
  }
  // With the hooks lowered the unfitted span is already nearly taut.
  assert.ok(arc<base)
  close(arc,TRAMPOLINE.bedWidth,.02)
  assert.ok(normal.getZ(mid+6*row)<-.50)
  for(let j=0,k=0;j<=nz;j++)for(let i=0;i<=nx;i++,k+=3){
    assert.equal(p[k],hem[k])
    assert.equal(p[k+2],hem[k+2])
    if(i<2||i>nx-2||j<2||j>nz-2)assert.equal(p[k+1],hem[k+1])
  }
  checkSoles(app)
  assert.deepEqual(coils.instanceMatrix.array,anchors)
  assert.deepEqual([person,...socks].map(m=>m.matrixWorld),before)
  const version=position.version
  apply(frame)
  assert.equal(position.version,version)
  restore()
  // Scrub between two toe corrections on a frozen spring field.
  roll.restore()
  apply(frame)
  assert.notEqual(position.version,version)
  assert.ok(position.array.some((v,i)=>v!==p[i]))
  checkSoles(app)
  apply(place(state))
  assert.deepEqual(position.array,p)
  assert.equal(source.attributes.position.version,revisions)
  for(const change of [{phase:'air'},{fall:{}},{support:'seat'},{support:'front'},{support:'back'},
      {planted:true},{finishing:true},{seatWeight:.1},{angle:.55},{x:1.2}]){
    apply({...frame,...change})
    assert.deepEqual(position.array,hem)
  }
  restore()
  assert.deepEqual(source.attributes.position.array,measured)
  close(rig.heightAt(0,0),-.80)
  assert.deepEqual(frame.surface.heights,new Float64Array(60))
  for(const [x,yaw,angle] of [[.1,Math.PI,0],[.38,Math.PI/2,0],[.25,Math.PI/4,.12],[.84,0,.07],
      [-.84,Math.PI/2,-.12],[.84,-Math.PI/4,.14]]){
    apply(place({...state,x,yaw,angle}))
    checkSoles(app)
  }
})

test('The first powered rebound follows fractional poses and replays identically after a seek',t=>{
  const app=planted(t,'female'),game=createPracticeFlight(()=>1)
  const {place,apply,restore,bed,source,row,nx,nz}=app
  game.press('Space')
  const frames=[]
  for(let tick=1;tick<=505;tick++){
    game.step()
    if(tick!==480&&tick!==505)continue
    for(const fraction of tick===480?[0,.5,1]:[1]){
      game.buffer=game.stepSize*fraction
      frames.push({...springFrame(game),touchPose:game.stroke.touch})
    }
  }
  const heights=game.surface.heights.slice()
  function draw(frame){
    apply(place(frame))
    checkSoles(app)
    const copy=bed.geometry.attributes.position.array.slice()
    restore()
    return copy
  }
  const [a,b,c]=frames.slice(0,3).map(draw)
  const k=3*((nz/2+12)*row+nx/2)+1
  assert.ok(a[k]<b[k]&&b[k]<c[k])
  close(c[k],-.564,.003)
  close(b[k],(a[k]+c[k])/2,.001)
  const released=draw(frames[3])
  for(let i=1;i<released.length;i+=3)assert.equal(released[i],source.attributes.position.array[i])
  assert.deepEqual(draw(frames[1]),b)
  assert.deepEqual(game.surface.heights,heights)
})

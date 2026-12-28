import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Raycaster,Vector3} from 'three'
import {start} from '../dmt/course.js'
import {championship as room,training,chart,hallAtlas} from './format.js'
import {shell} from './hall.js'
import {track} from './camera.js'

const eye=new Vector3(1.8,3.85,11)
const bowl=shell(room,null,true,false),drape=shell(room,null,true,true)
const {half,rear,near,top}=room

test('Wide angled shots stay inside the last corner of the room',()=>{
  const gym=shell(training,null,false,false)
  for(const mesh of [gym,bowl,drape])for(const angle of [.55,-.55]){
    const camera=new PerspectiveCamera(36,2560/284,.1,115)
    track(camera,{airY:1.6475,x:0},angle,1,mesh!==gym)
    camera.position.y+=1.15
    camera.updateMatrixWorld()
    const ray=new Raycaster()
    for(const x of [-.999,.999])for(const y of [-.25,-.20,0,.23]){
      ray.setFromCamera({x,y},camera)
      const hits=ray.intersectObject(mesh)
      const floor=-ray.ray.origin.y/ray.ray.direction.y
      const {half,near,rear}=mesh===gym?training:room
      if(floor>=0){
        const p=ray.ray.at(floor,new Vector3())
        if(Math.abs(p.x)<=half&&p.z>=-rear&&p.z<=near)continue
      }
      assert.ok(hits.length>0,JSON.stringify({room:mesh.name,angle,x,y}))
    }
  }
  gym.geometry.dispose()
  gym.material.dispose()
})

test('The returns and vault follow the same bake rays as the rear bank',()=>{
  for(const mesh of [bowl,drape]){
    const {uv,position}=mesh.geometry.attributes
    const roof=mesh===drape?14.45:eye.y+(top-eye.y)*(1+17/(rear+eye.z))
    const corners=[[],[],[],[]]
    let count=0
    for(const face of ['front','left','right','vault']){
      const [u,v,w,h]=chart(hallAtlas,face)
      for(let i=0;i<uv.count;i++){
        const a=(uv.getX(i)-u)/w,b=(uv.getY(i)-v)/h
        if(a< -1e-6||b< -1e-6||a>1.000001||b>1.000001)continue
        count++
        const p=new Vector3().fromBufferAttribute(position,i)
        const x=(2*a-1)*half,y=b*top,z=a*(near+rear)
        const reverse=face==='front'&&p.z>0
        const plane=reverse?new Vector3(-x,y,near):face==='front'?new Vector3(x,y,-rear):
          face==='left'?new Vector3(-half,y,near-z):
          face==='right'?new Vector3(half,y,z-rear):
          new Vector3(x,top,b*(near+rear)-rear)
        if(face==='vault'||b>.999999)assert.ok(Math.abs(p.y-roof)<1e-5)
        else if(b<1e-6)assert.equal(p.y,0)
        if(!reverse&&face==='front'&&a<1e-6)corners[0].push(p.toArray())
        if(face==='left'&&a>.999999)corners[1].push(p.toArray())
        if(!reverse&&face==='front'&&a>.999999)corners[2].push(p.toArray())
        if(face==='right'&&a<1e-6)corners[3].push(p.toArray())
        const ray=plane.sub(eye)
        p.sub(eye)
        assert.ok(ray.multiplyScalar(p.dot(ray)/ray.lengthSq()).distanceTo(p)<1e-5)
      }
    }
    assert.equal(count,position.count)
    assert.ok(corners[0].length>2&&corners[2].length>2)
    assert.deepEqual(corners[0],corners[1])
    assert.deepEqual(corners[2],corners[3])
  }
})

// The run and recovery endpoints of the tracking view in dmt/camera.js.
function chase(run){
  const span=run?4.32:4.84,angle=run?.31:.025,x=run?start+1.44:8.26
  const camera=new PerspectiveCamera(360/Math.PI*Math.atan(span/20.8),16/9,.1,115)
  camera.position.set(x+10.4*Math.sin(angle),run?2.91:3.87,10.4*Math.cos(angle))
  camera.lookAt(x,run?1.23:1.33,0)
  camera.updateMatrixWorld()
  return camera
}
const run=chase(true),landing=chase(false)

test('Geometry and texture winding stay positive at the DMT camera extremes',()=>{
  const eyes=[eye,run.position,landing.position,new Vector3(start+1.44,2.08,10.4),
    new Vector3(start+.1,9.01,6.62),new Vector3(6.92,9.01,6.62)]
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3()
  for(const mesh of [bowl,drape]){
    const {index,attributes:{position,normal,uv}}=mesh.geometry
    for(let i=0;i<index.count;i+=3){
      const u=index.getX(i),v=index.getX(i+1),w=index.getX(i+2)
      const x=uv.getX(u),y=uv.getY(u)
      assert.ok((uv.getX(v)-x)*(uv.getY(w)-y)>(uv.getX(w)-x)*(uv.getY(v)-y))
      a.fromBufferAttribute(position,u)
      b.fromBufferAttribute(position,v)
      c.fromBufferAttribute(position,w)
      n.crossVectors(b.sub(a),c.sub(a)).normalize()
      for(const p of eyes)assert.ok(n.dot(b.subVectors(p,a))>0)
      for(let j=0;j<3;j++){
        b.fromBufferAttribute(normal,index.getX(i+j))
        assert.ok(Math.abs(b.lengthSq()-1)<1e-5&&n.dot(b)>.4)
      }
    }
  }
})

function projected(mesh,point){
  const ray=new Raycaster(eye,point.clone().sub(eye).normalize())
  return ray.intersectObject(mesh)[0].point
}

test('Lower terrace and radial aisle stay registered through DMT approach and landing',()=>{
  function check(camera,point){
    const hit=projected(bowl,point).project(camera)
    const target=point.project(camera)
    assert.ok(Math.abs(target.x)<1&&Math.abs(target.y)<1)
    const pixels=Math.hypot((hit.x-target.x)*960,(hit.y-target.y)*540)
    assert.ok(pixels<1,'Step displaced by '+pixels+' px at 1080p')
  }
  for(let row=1;row<=10;row++){
    const r=.82*row,y=.62+.345*row,d=r*Math.SQRT1_2
    check(run,new Vector3(-29.4-d,y,-17.5-d))
    if(y<3.5)check(landing,new Vector3(10,y,-17.5-r))
  }
})

test('Each seating row meets both returns at its Blender radius, including the balcony',()=>{
  const {position}=bowl.geometry.attributes
  const heights=new Map()
  for(let j=0;j<=10;j++)heights.set(Math.round(1000*(.62+.345*j)),.82*j)
  for(let j=0;j<=11;j++)heights.set(Math.round(1000*(7.48+.416*j)),8.25+.80*j)
  const found=new Set()
  for(let i=0;i<position.count;i++){
    const h=Math.round(position.getY(i)*1000)
    if(!heights.has(h))continue
    const x=Math.max(0,Math.abs(position.getX(i))-29.4)
    const z=Math.max(0,-position.getZ(i)-17.5)
    assert.ok(Math.abs(Math.hypot(x,z)-heights.get(h))<1e-5)
    found.add(h)
  }
  assert.equal(found.size,heights.size)
})

test('The portable banks leave the central drop, wings and side masking at their own depths',()=>{
  const points=[[0,2,-20.31],[0,6,-20.31],[-8,1.1,-20.31],[8,1.1,-20.31]]
  for(const s of [-1,1]){
    points.push([s*20,6,-23.37],[s*20,2.96,-23.37],[s*35.33,6,0],[s*35.33,2.96,0])
    for(let j=0;j<=6;j++){
      const h=.48+j*.305,r=j*.82
      points.push([s*20,h,-17.5-r],[s*(29.4+r),h,-2])
    }
  }
  for(const xyz of points){
    const p=new Vector3(...xyz)
    assert.ok(projected(drape,p).distanceTo(p)<.001,xyz.join(','))
  }
})

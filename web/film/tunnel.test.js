import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Raycaster,Vector3} from 'three'
import {courseView} from '../dmt/camera.js'
import {championship as room,chart,hallAtlas,training} from './format.js'
import {shell} from './hall.js'
import {openTunnels} from './tunnel.js'

function hall(type){
  const mesh=shell(room,null,true,false)
  openTunnels(mesh.geometry,type)
  return mesh
}
const bowl=hall('bowl'),timber=hall('timber')

function hit(mesh,origin,target){
  const ray=new Raycaster(origin,target.clone().sub(origin).normalize())
  const first=ray.intersectObject(mesh)[0]
  assert.ok(first,'Open seam towards '+target.toArray())
  return first
}

function reaches(mesh,origin,target){
  const first=hit(mesh,origin,target)
  assert.ok(first.point.distanceTo(target)<1e-5,'Expected '+target.toArray()+' got '+first.point.toArray())
  return first
}

test('Both rear openings and both returns reach the masking, with a deeper gap on its right',()=>{
  for(const mesh of [bowl,timber]){
    const rear=mesh===bowl?[-8.4,16.8]:[-16.8,8.4]
    const bays=rear.map(x=>(s,y,d)=>new Vector3(x+s,y,-17.5-d))
    bays.push((s,y,d)=>new Vector3(-29.4-d,y,11.9-s),(s,y,d)=>new Vector3(29.4+d,y,-4.9+s))
    for(const point of bays){
      for(const [s,d] of [[-.9,9.39],[.9,11.0565]]){
        reaches(mesh,point(s,1.2,-8),point(s,1.2,d))
      }
      // The bridge and both adjacent seating sections must still occlude.
      for(const [x,h] of [[-1.91,1.31],[1.91,1.31],[0,3.12]]){
        assert.ok(hit(mesh,point(x,h,-8),point(x,h,12)).distance<15)
      }
      reaches(mesh,point(0,1,7),point(0,3.035,7))
      reaches(mesh,point(0,1,7),point(0,0,7))
    }
  }
})

test('Approach and dismount see the actual floor and side lining beneath the raked rail',()=>{
  const camera=new PerspectiveCamera(36,1580/854,.1,115)
  for(const [x,y,bay,side] of [[-11.1,1,-16.8,-1],[5.7,3.8,8.4,1]]){
    courseView(camera,{phase:'run'},0,x,y,true,room)
    camera.updateMatrixWorld()
    // The flat plate displaced these floor points 66 and 31 px respectively.
    const floor=new Vector3(bay+.7*side,0,-21.5)
    const wall=new Vector3(bay+1.89*side,.9,-21.6)
    for(const point of [floor,wall]){
      const p=point.clone().project(camera)
      assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1)
      reaches(timber,camera.position,point)
    }
    const back=new Vector3(bay,1,-26.89)
    const first=hit(timber,camera.position,back)
    // At the oblique approach the near bank hides the curtain.
    if(side<0)assert.ok(first.point.z>-20)
    else assert.ok(first.point.distanceTo(back)<1e-5)
  }
})

test('The tunnel lights use the measured depths and the correct off-axis plate',()=>{
  const [u,v,w,h]=chart(hallAtlas,'left')
  for(const mesh of [bowl,timber]){
    const bay=mesh===bowl?-8.4:-16.8
    const point=(x,y,d)=>new Vector3(bay+x,y,-17.5-d)
    const from=point(-1.34,2.916,-8)
    if(mesh===bowl){
      const {uv}=reaches(mesh,from,point(-1.34,2.916,6.24))
      // The left return is the only view looking straight down the tunnel.
      const t=(room.half+1.8)/(29.4+6.24+1.8)
      const z=11+(11.9+1.34-11)*t
      assert.ok(Math.abs(uv.x-u-w*(room.near-z)/(room.near+room.rear))<1e-6)
      assert.ok(Math.abs(uv.y-v-h*(3.85+(2.916-3.85)*t)/room.top)<1e-6)
    }else reaches(mesh,from,point(-1.34,2.916,9.39))
    reaches(mesh,point(0,2.925,8.584),point(1.581,2.925,8.584))
    reaches(mesh,point(1.63,2.925,-8),point(1.63,2.925,7.9605))
  }
})

test('Clipping keeps one indexed draw and does not touch the gym or portable stands',()=>{
  for(const mesh of [bowl,timber]){
    const {attributes:{position,uv,normal},index,groups}=mesh.geometry
    assert.equal(position.count,uv.count)
    assert.equal(position.count,normal.count)
    assert.equal(groups.length,0)
    assert.equal(mesh.children.length,0)
    assert.ok(index.array instanceof Uint16Array)
    for(const i of new Set(index.array)){
      assert.ok(i<position.count)
      assert.ok(uv.getX(i)>0&&uv.getX(i)<1&&uv.getY(i)>0&&uv.getY(i)<1)
      assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal,i).lengthSq()-1)<1e-5)
    }
  }
  for(const [type,mesh] of [['gym',shell(training,null,false,false)],['drape',shell(room,null,true,true)]]){
    const {index,attributes:{position,uv}}=mesh.geometry
    openTunnels(mesh.geometry,type)
    assert.equal(mesh.geometry.index,index)
    assert.equal(mesh.geometry.attributes.position,position)
    assert.equal(mesh.geometry.attributes.uv,uv)
  }
})

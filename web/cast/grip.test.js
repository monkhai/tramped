import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Triangle,Vector3} from 'three'
import {castRig} from '../visuals/rig.js'
import {stillPose} from '../visuals/stills.js'
import {createPalette} from './palette.js'
import {unpackAthlete} from './unpack.js'

// Index nearby surface triangles. A vertex-to-vertex measurement can miss
// a finger passing through the middle of a large trouser panel.
function nearSurface(mesh,point,include){
  const index=mesh.index.array,grid=new Map()
  const cell=x=>Math.floor(x/.012)
  const key=(x,y,z)=>x*65536+y*256+z
  for(let i=0;i<index.length;i+=3){
    if(!include(index[i]))continue
    const a=point(index[i]),b=point(index[i+1]),c=point(index[i+2])
    const face=new Triangle(a,b,c)
    const x0=cell(Math.min(a.x,b.x,c.x)-.005),x1=cell(Math.max(a.x,b.x,c.x)+.005)
    const y0=cell(Math.min(a.y,b.y,c.y)-.005),y1=cell(Math.max(a.y,b.y,c.y)+.005)
    const z0=cell(Math.min(a.z,b.z,c.z)-.005),z1=cell(Math.max(a.z,b.z,c.z)+.005)
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
      const id=key(x,y,z)
      if(!grid.has(id))grid.set(id,[])
      grid.get(id).push(face)
    }
  }
  const q=new Vector3(),normal=new Vector3()
  return p=>{
    const faces=grid.get(key(cell(p.x),cell(p.y),cell(p.z)))
    let best=Infinity
    if(faces)for(const f of faces){
      f.closestPointToPoint(p,q)
      const d=q.distanceTo(p)
      if(d<Math.abs(best)){
        const sign=q.sub(p).dot(f.getNormal(normal))>0?-1:1
        best=d*sign
      }
    }
    return best
  }
}

for(const athlete of ['male','female']){
  const rig=castRig(athlete),palette=createPalette(rig)
  const mesh=unpackAthlete(readFileSync(new URL(athlete+'.bin',import.meta.url)),rig.female)
  const {castIndex,position,cut}=mesh.attributes
  const bone=i=>castIndex.getX(i)
  const point=i=>palette.point(mesh,i,new Vector3())

  for(const pose of ['tuck','pike']){
    test(athlete+' '+pose+' fits all five digits to each dressed shin',()=>{
      const fit=rig.applyPose(stillPose(pose))
      const before=rig.sides.map(s=>s.wrist.matrixWorld.clone())
      palette.update(null,null,fit)
      for(const {s} of rig.sides){
        const distance=nearSurface(mesh,point,i=>cut.getW(i)>.92&&position.getZ(i)*s>0&&position.getY(i)<-.29)
        const pads=Array(5).fill(Infinity)
        const first=s===1?17:32,palm=s===1?7:13
        let deepest=0
        for(let i=0;i<position.count;i++){
          const k=bone(i)-first
          if(bone(i)!==palm&&(k<0||k>=15))continue
          const gap=distance(point(i))
          if(gap<0)deepest=Math.min(deepest,gap)
          if(k>=0&&k%3===2)pads[(k-2)/3]=Math.min(pads[(k-2)/3],Math.abs(gap))
        }
        assert.ok(pads.every(g=>g<.002),pads.join(', '))
        assert.ok(deepest>-.0006,'embedded hand '+deepest)
      }
      rig.root.updateMatrixWorld(true)
      assert.deepEqual(rig.sides.map(s=>s.wrist.matrixWorld),before)
    })
  }

  test(athlete+' grips preserve open hands and the underlying joint controls on seek',()=>{
    const fit=rig.applyPose(stillPose('twist'))
    const {value:paletteData}=palette.uniform
    palette.update()
    const open=paletteData.slice()
    palette.update(null,null,fit)
    const closed=paletteData.slice()
    const arm=7*8,opposite=13*8
    assert.deepEqual(closed.subarray(0,arm),open.subarray(0,arm))
    assert.deepEqual(closed.subarray(arm+8,opposite),open.subarray(arm+8,opposite))
    assert.deepEqual(closed.subarray(opposite+8,17*8),open.subarray(opposite+8,17*8))
    for(const first of [17,32]){
      const distance=nearSurface(mesh,point,i=>bone(i)===(first===17?7:13))
      const pads=[Infinity,Infinity,Infinity,Infinity]
      for(let i=0;i<position.count;i++){
        const k=bone(i)-first
        if(k<0||k>=12||k%3!==2)continue
        const j=(k-2)/3
        pads[j]=Math.min(pads[j],Math.abs(distance(point(i))))
      }
      assert.ok(pads.every(g=>g<.004),pads.join(', '))
    }
    palette.update(null,null,{hold:.34})
    assert.notDeepEqual(paletteData,closed)
    palette.update()
    assert.deepEqual(paletteData,open)
    palette.update(null,null,fit)
    assert.deepEqual(paletteData,closed)
  })
}

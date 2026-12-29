import assert from 'node:assert/strict'
import test from 'node:test'
import {Group,MeshBasicMaterial,Ray,Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {bodyMeter,poses} from '../flight.js'
import {measure} from '../anatomy.js'
import {displayRig} from '../visuals/rig.js'
import {doubleMini} from '../dmt/apparatus.js'
import {along,bedLength,bedWidth,bed} from '../dmt/course.js'
import {replay} from '../dmt/replay.js'
import {dismountContact} from './dismount-contact.js'
import {between} from '../dmt/presentation.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const demo=replay({},meter,null,clips)
const straight=replay({},meter,[
  {at:0,key:'Space',down:true},{at:573,key:'Space',down:false},{at:574,key:'Space',down:true}
],clips)
const quarter=replay({},meter,[
  {at:0,key:'Space',down:true},{at:556,key:'Space',down:false},
  {at:740,key:'ArrowUp',down:true,twist:.25},{at:741,key:'ArrowUp',down:false}
],clips)

// Use the production sheet and its actual triangle indices. The lateral
// draw under load can move a sock vertex into the next row of triangles.
function webbing(){
  const root=new Group(),materials={label:null}
  for(const key of ['aluminium','steel','rubber','cord','pad','piping','webbing'])
    materials[key]=new MeshBasicMaterial()
  const update=doubleMini(root,materials,true)
  const {attributes,index,parameters}=root.getObjectByName('Continuous open-ended 6 mm webbing').geometry
  const {widthSegments:nx,heightSegments:nz}=parameters,p=attributes.position
  const ray=new Ray(new Vector3(),new Vector3(0,-1,0))
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),hit=new Vector3(),point=new Vector3()
  function height(x,z){
    const i=1+Math.floor(along(x)*(nx-2)/bedLength)
    const j=Math.floor((z/bedWidth+.5)*nz)
    ray.origin.set(x,2,z)
    // A projected toe can be on either side of a float32 column boundary.
    for(const col of [i,i-1,i+1])for(const row of [j,j-1,j+1,j-2,j+2]){
      const first=6*(col+row*nx)
      for(let k=first;k<first+6;k+=3){
        a.fromBufferAttribute(p,index.getX(k))
        b.fromBufferAttribute(p,index.getX(k+1))
        c.fromBufferAttribute(p,index.getX(k+2))
        if(ray.intersectTriangle(a,b,c,false,hit))return hit.y
      }
    }
    assert.fail('Missing webbing under sock')
  }
  function gap(sock){
    const positions=sock.geometry.attributes.position
    let clearance=Infinity
    for(let i=0;i<positions.count;i++){
      point.fromBufferAttribute(positions,i).applyMatrix4(sock.matrixWorld)
      clearance=Math.min(clearance,point.y-height(point.x,point.z))
    }
    return clearance
  }
  return {update,gap,p,nx,nz}
}

test('Only a flat bed stroke uses the rolling sole contact patch',()=>{
  for(const f of demo){
    const patch=dismountContact(f)
    if(f.phase==='bed'&&f.flatStroke){
      assert.equal(patch.level,f.footLevel-.0005)
      assert.ok(patch.strength>=0&&patch.strength<=1)
    }else assert.equal(patch,null)
  }
})

for(const athlete of ['male','female']){
  test(athlete+' — both heels clear the loaded sheet for a straight, quarter and half turn',()=>{
    const rig=displayRig(athlete),person=new Group().add(rig.root),socks=[]
    for(const {ankle} of rig.sides)ankle.traverse(mesh=>{
      if(mesh.material?.name==='Rib knit socks')socks.push(mesh)
    })
    assert.equal(socks.length,2)
    const {update,gap,p,nx,nz}=webbing()
    for(const [frames,yaw] of [[straight,0],[quarter,Math.PI/2],[demo,Math.PI]]){
      const start=frames.findIndex(f=>f.phase==='bed'&&f.leg==='Dismount')
      assert.equal(frames[start].yaw,yaw)
      // Compression, fractional playback, rebound and a reverse seek.
      for(const offset of [11,13.5,14,16,18,12]){
        const tick=start+Math.floor(offset)
        const f=between(frames[tick],frames[tick+1],offset%1)
        const heights=f.surface.heights.slice()
        person.position.set(0,0,0)
        person.rotation.set(0,0,0)
        rig.root.position.set(0,0,0)
        person.updateMatrixWorld(true)
        rig.applyPose(f.pose)
        const {center}=measure(rig,'center')
        const patch=dismountContact(f)
        rig.root.position.copy(center).negate()
        person.rotation.set(0,f.yaw,f.angle,'ZYX')
        person.position.set(f.x,f.airY,0)
        person.updateMatrixWorld(true)
        update(f)
        const raw=p.array.slice()
        if(frames===quarter&&offset===14)assert.ok(socks.every(sock=>gap(sock)<-.01))
        update(f,patch)
        for(const sock of socks){
          const d=gap(sock)
          assert.ok(Math.abs(d)<.001,JSON.stringify({athlete,yaw,offset,d}))
        }
        // The patch follows the foot level in either direction and
        // blends back into the untouched net before the side springs.
        for(let i=0;i<p.count;i++){
          const z=(Math.floor(i/(nx+1))/nz-.5)*bedWidth
          const dx=Math.abs(p.getX(i)-f.plant)
          if(Math.abs(z)>=.45||dx>=.5){
            assert.equal(p.getY(i),raw[3*i+1])
            assert.equal(p.getZ(i),raw[3*i+2])
          }else if(dx<=.18&&Math.abs(z)<=.20){
            assert.ok(Math.abs(p.getY(i)-bed(p.getX(i))-patch.level)<1e-7)
          }
        }
        assert.deepEqual(f.surface.heights,heights)
      }
    }
  })
}

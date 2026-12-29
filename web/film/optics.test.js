import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Raycaster,ShaderLib,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {displayRig} from '../visuals/rig.js'
import {springFrame} from '../visuals/spring-frame.js'
import {createPracticeFlight} from '../practice-mode.js'
import {measure,sockSupport} from '../anatomy.js'
import {firstDrop,track} from './camera.js'
import {castOnCourt,receiver} from './transmission.js'
import {eventLights} from './banks.js'
import {training,championship} from './format.js'
import {courseView,sideMode} from '../dmt/camera.js'
import {start} from '../dmt/course.js'
import {weaveBed} from './webbing.js'
import {dressPads} from './padding.js'
import {bedShadow} from './bed-shadow.js'

test('The opening arm swing clears the face and preserves support throughout the first drop',()=>{
  for(const athlete of ['male','female']){
    const rig=displayRig(athlete),game=createPracticeFlight(()=>1)
    const camera=new PerspectiveCamera(35,16/9,.1,115)
    const screen=joint=>new Vector3().setFromMatrixPosition(joint.matrixWorld).project(camera)
    const original=Object.freeze({...springFrame(game).pose})
    assert.equal(firstDrop(original,.307),original)
    assert.equal(firstDrop(original,1),original)
    for(const t of [0,.065,.155,.267,.308]){
      rig.root.position.set(0,0,0)
      rig.applyPose(original)
      const centre=measure(rig,'center').center
      rig.root.position.copy(centre).negate()
      rig.root.updateMatrixWorld(true)
      const support=sockSupport(rig)
      const pose=firstDrop(original,t)
      rig.applyPose(pose)
      assert.deepEqual(sockSupport(rig),support)
      if(t===0){
        rig.root.position.y+=game.airY
        rig.root.updateMatrixWorld(true)
        for(const event of [false,true]){
          track(camera,game,0,1,event)
          camera.updateMatrixWorld()
          const chin=screen(rig.joints.head).y-.034
          // Both feet must be visibly suspended, including the far sock.
          const edge=x=>new Vector3(x,TRAMPOLINE.padTop,-TRAMPOLINE.width/2).project(camera)
          const a=edge(-1),b=edge(1),p=new Vector3()
          let gap=Infinity
          for(const {ankle} of rig.sides)ankle.traverse(mesh=>{
            if(mesh.material?.name!=='Rib knit socks')return
            const points=mesh.geometry.attributes.position
            for(let i=0;i<points.count;i++){
              p.fromBufferAttribute(points,i).applyMatrix4(mesh.matrixWorld).project(camera)
              const lip=a.y+(b.y-a.y)*(p.x-a.x)/(b.x-a.x)
              gap=Math.min(gap,p.y-lip)
            }
          })
          assert.ok(Number.isFinite(gap)&&gap*540>=14,'Toe against rear pad at 1080p')
          for(const {wrist,elbow,hand} of rig.sides)for(const joint of [wrist,elbow,hand]){
            assert.ok(screen(joint).y<chin,'Opening reach obscures the profile')
          }
        }
      }
    }
  }
})

test('The gallery shot settles on the apparatus before the feet reach maximum compression',()=>{
  const camera=new PerspectiveCamera(37,1580/854,.1,110)
  function marks(airY){
    track(camera,{x:0,airY},0,1,false)
    camera.updateMatrixWorld()
    const row=(x,y,z)=>427*(1-new Vector3(x,y,z).project(camera).y)
    return {clock:row(-9.86,2.53,-12.95),foot:row(1.78,-TRAMPOLINE.height,1.22)}
  }
  const open=marks(createPracticeFlight(()=>1).airY)
  const settled=marks(.38)
  assert.deepEqual(marks(.16),settled)
  for(const key of ['clock','foot']){
    const travel=open[key]-settled[key]
    assert.ok(travel>0&&travel<34,key+' travelled '+travel+' px')
  }
  assert.ok(open.foot<854,'The front frame foot needs to stay in shot')
})

test('Gallery camera pans about a fixed head with room for a full reach and pointed toes',()=>{
  const p=new Vector3()
  for(const angle of [0,.55,-.55,.49])for(const aspect of [2,16/9,4/3,1]){
    const camera=new PerspectiveCamera(36,aspect,.1,115)
    const zoom=angle===.49?1.92:1
    const frame=state=>{
      track(camera,state,angle,zoom,true)
      camera.updateMatrixWorld()
    }
    frame({airY:1.2,x:0})
    const eye=camera.position.clone(),fov=camera.fov
    for(const x of [-2,0,2])for(const y of [1.2,1.6,1.89,2.01,2.4,3.1,5.6,7.17]){
      frame({airY:y,x})
      assert.ok(eye.equals(camera.position))
      assert.equal(camera.fov,fov)
      for(const z of [-.13,.13])for(const h of [1.24,-1.07]){
        p.set(x,y+h,z).project(camera)
        assert.ok(Math.abs(p.x)<1&&p.y>-.93&&p.y<(zoom>1?.94:.83),JSON.stringify({angle,x,y,h,p}))
      }
      if(y>=2.25){
        const tilt=camera.quaternion.clone()
        frame({airY:y,x,cameraDrop:.78})
        assert.ok(tilt.angleTo(camera.quaternion)<1e-6,'Drop prediction changed the high track')
      }
    }
    frame({airY:4,x:2,fall:{x:-1,y:.28}})
    const fallen=camera.quaternion.clone()
    frame({airY:.28,x:-1})
    assert.ok(fallen.equals(camera.quaternion),'Track the actual fall, even after the jump clock stops')
  }
})

test('Both oblique cameras can see the loaded forefoot over the nearest pad',t=>{
  const trampoline=createTrampoline(),camera=new PerspectiveCamera(36,16/9,.1,115)
  t.after(()=>trampoline.dispose())
  dressPads(trampoline)
  trampoline.root.updateMatrixWorld(true)
  const ray=new Raycaster()
  for(const angle of [-.55,.55])for(const x of [-.8,0,.8]){
    track(camera,{airY:.16,x},angle,1,true)
    camera.updateMatrixWorld()
    for(const z of [-.09,.09]){
      const toe=new Vector3(x,-.70,z)
      const screen=toe.clone().project(camera)
      assert.ok(Math.abs(screen.x)<1&&Math.abs(screen.y)<1)
      ray.setFromCamera(screen,camera)
      ray.far=toe.distanceTo(camera.position)
      assert.equal(ray.intersectObject(trampoline.pads).length,0,JSON.stringify({angle,x,z}))
    }
  }
})

test('A narrow Double Mini window keeps the whole opening shot inside the room',()=>{
  const point=new Vector3()
  for(const room of [training,championship])for(const mode of [0,1,2]){
    const competing=room===championship
    for(const aspect of [.2,.31,.4,.46,.75,1,1.85,3]){
      const camera=new PerspectiveCamera(36,aspect,.1,115)
      const reference=camera.clone()
      const side=mode===sideMode
      courseView(camera,{phase:'ready'},mode,start,1,competing,room)
      courseView(reference,{phase:side?'run':'ready'},mode,start,1,competing)
      camera.updateMatrixWorld()
      const eye=camera.position
      assert.ok(eye.z<room.near&&eye.y<room.top&&Math.abs(eye.x)<room.half)
      const width=c=>Math.tan(Math.PI*c.fov/360)*c.position.z
      assert.ok(Math.abs(width(camera)-width(reference))<1.e-8)
      // Any rays pointing back toward the operator must meet the roof,
      // floor or side before leaving the open end of the shooting set.
      for(const u of [-1,0,1])for(const v of [-1,0,1]){
        const d=point.set(u,v,.5).unproject(camera).sub(eye).normalize()
        if(d.z<=0)continue
        const t=Math.min(((d.y>0?room.top:0)-eye.y)/d.y,((d.x>0?room.half:-room.half)-eye.x)/d.x)
        assert.ok(eye.z+t*d.z<room.near,JSON.stringify({mode,competing,aspect,u,v}))
      }
    }
  }
})

test('The local shadow grid covers the whole floor without moving the baked court markings',()=>{
  for(const space of [training,championship]){
    const geo=receiver(space)
    const {half,near,rear}=space
    const {position,uv}=geo.attributes
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),z=position.getZ(i)+(near-rear)*.5
      assert.ok(Math.abs(.5+x/(2*half)-uv.getX(i))<1e-6)
      assert.ok(Math.abs((near-z)/(rear+near)-uv.getY(i))<1.e-6)
      assert.equal(position.getY(i),0)
    }
    for(let i=0;i<geo.index.count;i+=3){
      const a=geo.index.getX(i),b=geo.index.getX(i+1),c=geo.index.getX(i+2)
      const x=j=>position.getX(j)-position.getX(a),z=j=>position.getZ(j)-position.getZ(a)
      assert.ok(z(b)*x(c)>x(b)*z(c))
    }
    geo.dispose()
  }
})

test('The projected web follows the active binding and its area at equal buffer versions',t=>{
  const trampoline=createTrampoline(),{bed}=trampoline,source=bed.geometry
  const compact=source.clone(),p=compact.attributes.position
  t.after(()=>{bed.geometry=source;compact.dispose();trampoline.dispose()})
  for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)*.8)
  p.needsUpdate=true
  assert.equal(p.version,source.attributes.position.version)
  const cast=castOnCourt(bed,new Vector3(0,1,0),new Vector3(1,1,0))
  const shader={...ShaderLib.basic,uniforms:{}}
  cast.bind([])
  cast.install(shader)
  function projection(g){
    bed.geometry=g
    cast.update()
    return shader.uniforms.webKey.value.map(v=>v.clone())
  }
  const flat=projection(source),narrow=projection(compact)
  for(let i=0;i<flat.length;i++){
    assert.ok(Math.abs(narrow[i].y-.8*flat[i].y)<1e-6)
    assert.ok(Math.abs(narrow[i].w-.8*flat[i].w)<1e-6)
  }
  assert.deepEqual(projection(source),flat)
})

test('The woven bed screens a fraction of each bank, following compression and changes of venue',()=>{
  const rig=displayRig('male'),trampoline=createTrampoline()
  const {bed}=trampoline
  const key=new Vector3(...eventLights.key.offset),rim=new Vector3(...eventLights.rim.offset)
  weaveBed(trampoline)
  const cast=castOnCourt(bed,key,rim)
  const update=bedShadow(trampoline,rig,{value:1},cast)
  const floor={...ShaderLib.basic,uniforms:{}},fabric={...ShaderLib.standard,uniforms:{}}
  cast.install(floor)
  bed.material.onBeforeCompile(fabric)
  for(const name of ['bedKey','bedFill'])assert.equal(fabric.uniforms[name],floor.uniforms[name])
  const {webKey,webRim,bodyPoints}=floor.uniforms
  function sample(){
    const before=bed.geometry.attributes.position.version
    update()
    assert.equal(bed.geometry.attributes.position.version,before)
    assert.ok(bodyPoints.value.every(p=>p.toArray().every(Number.isFinite)&&p.w>0))
    return webKey.value[Math.floor(webKey.value.length*.42)].clone()
  }
  const original=sample()
  // The integral of a normalized circular Gaussian is its projected area.
  for(const bank of [webKey,webRim]){
    const area=bank.value.reduce((a,p)=>a-Math.PI*p.w/p.z,0)
    const ratio=area/(TRAMPOLINE.bedWidth*TRAMPOLINE.bedLength)
    assert.ok(ratio>.36&&ratio<.5)
  }
  trampoline.setDeflection(.82,.14)
  const loaded=sample()
  assert.ok(loaded.x>original.x&&loaded.y>original.y&&loaded.w>original.w)
  trampoline.setDeflection(0)
  assert.ok(original.equals(sample()))
  key.x*=-1
  const other=sample()
  // Mirroring the key moves the flat bed's projection twice its horizontal offset.
  const travel=-2*TRAMPOLINE.height*key.x/key.y
  assert.ok(Math.abs(other.x-original.x-travel)<1e-6,`expected ${travel} m, got ${other.x-original.x}`)
  assert.equal(other.y,original.y)
  trampoline.dispose()
})

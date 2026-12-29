import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Group,Mesh,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {measure,sockSupport} from '../anatomy.js'
import {poses} from '../flight.js'
import {createPracticeFlight} from '../practice-mode.js'
import {seatDrop} from '../spring-demo.js'
import {contactSheet,soleSupport,springPlacement,triangleHeight} from '../visuals/contact.js'
import {castRig} from '../visuals/rig.js'
import {seatView} from '../visuals/seat.js'
import {springFrame} from '../visuals/spring-frame.js'
import {dressHardware} from '../film/hardware.js'
import {createTension} from '../film/tension.js'
import {createPalette} from './palette.js'
import {unpackAthlete} from './unpack.js'

function dressed(who,t){
  const rig=castRig(who),palette=createPalette(rig)
  const data=readFileSync(new URL(who+'.bin',import.meta.url))
  const geom=unpackAthlete(data,rig.female)
  const mesh=rig.castSurface=new Mesh(geom)
  mesh.userData.cast=palette
  rig.root.add(mesh)
  t.after(()=>{geom.dispose();mesh.material.dispose()})
  return {rig,palette,geom}
}

// Compare the complete support curves. Matching just a flat sole and the
// full toe point can still leave a visible lump halfway through a landing.
for(const who of ['male','female']){
  test(who+' cotton sole follows both measuring socks throughout ankle flexion',t=>{
    const {rig,palette,geom}=dressed(who,t)
    const p=new Vector3(),{position,cut}=geom.attributes
    const feet=rig.sides.map(({ankle,s})=>{
      const sock=ankle.getObjectsByProperty('isMesh',true)[0]
      const loaded=[]
      for(let i=0;i<position.count;i++)if(cut.getY(i)>0&&position.getZ(i)*s>0)loaded.push(i)
      assert.ok(loaded.length>1000)
      return {sock,loaded}
    })
    for(let angle=-30;angle<=73;angle+=angle===72?1:3){
      const fit=rig.applyPose({...poses.straight,ankle:angle})
      rig.root.updateMatrixWorld(true)
      palette.update(null,null,fit)
      for(const {sock,loaded} of feet){
        const {position:patch}=sock.geometry.attributes
        let target=Infinity,actual=Infinity
        for(let k=0;k<patch.count;k++){
          target=Math.min(target,p.fromBufferAttribute(patch,k).applyMatrix4(sock.matrixWorld).y)
        }
        for(const k of loaded)actual=Math.min(actual,palette.point(geom,k,p).y)
        assert.ok(Math.abs(target-actual)<.0006,'ankle '+angle+' discrepancy '+(target-actual))
      }
    }
  })

  test(who+' seated hands and garments settle on the rendered sheet without changing support',t=>{
    const {rig,palette,geom}=dressed(who,t)
    const person=new Group().add(rig.root),bed=createTrampoline()
    dressHardware(bed)
    const tension=createTension(bed,rig),source=bed.bed.geometry
    const fit=contactSheet(bed,TRAMPOLINE.height),support=soleSupport(rig,bed.bed)
    const {width,height,widthSegments:n,heightSegments:m}=source.parameters
    const {castIndex,position}=geom.attributes,p=new Vector3()
    t.after(()=>{tension.restore();bed.dispose()})
    const game=createPracticeFlight(()=>1)
    seatDrop.warmUp(game)
    let checked=0
    for(let tick=0;tick<600;tick++){
      seatDrop.input(game)
      game.step()
      if(game.phase!=='bed'||game.support!=='seat'||![35,140,210,280,315].includes(Math.round(game.t*1000)))continue
      const frame=springFrame(game)
      person.position.set(0,0,0)
      rig.root.position.set(0,0,0)
      person.rotation.set(0,0,0)
      person.updateMatrixWorld(true)
      Object.assign(frame,fit(frame))
      const fitted=rig.applyPose(seatView(frame,bed.heightAt))
      rig.root.position.copy(measure(rig,'center').center).negate()
      person.rotation.set(0,-frame.yaw,frame.angle,'ZYX')
      person.updateMatrixWorld(true)
      const patch={height:support(frame.x,-Infinity),extent:-sockSupport(rig).minY}
      const placement=springPlacement(frame,rig.joints,bed.heightAt,fitted.sit,patch)
      assert.ok(placement.plant>.98)
      person.position.set(frame.x,placement.height,0)
      person.updateMatrixWorld(true)
      palette.update(null,null,fitted)
      const before=source.attributes.position.array.slice()
      const plane=support(0,-Infinity)
      assert.ok(tension.apply(frame))
      const surface=bed.bed.geometry.attributes.position
      const fingers=[Infinity,Infinity]
      let lowest=Infinity,hips=Infinity
      for(let i=0;i<position.count;i++){
        palette.point(geom,i,p).applyMatrix4(rig.root.matrixWorld)
        const s=(.5+p.x/width)*n,z=(.5+p.z/height)*m
        const col=Math.floor(s),row=Math.floor(z),k=row*(n+1)+col
        const level=triangleHeight(surface.getY(k),surface.getY(k+1),surface.getY(k+n+1),
          surface.getY(k+n+2),s-col,z-row)
        const gap=p.y-level,id=castIndex.getX(i)
        lowest=Math.min(lowest,gap)
        if(id===0||id===8||id===14)hips=Math.min(hips,gap)
        if(id>=17){
          const side=id>=32?1:0
          fingers[side]=Math.min(fingers[side],gap)
        }
      }
      assert.ok(lowest>-.002,'surface overlap '+lowest)
      assert.ok(hips<.004&&fingers.every(x=>x<.002),'contact '+[hips,...fingers])
      tension.restore()
      assert.equal(bed.bed.geometry,source)
      assert.deepEqual(source.attributes.position.array,before)
      assert.equal(support(0,-Infinity),plane)
      checked++
    }
    assert.equal(checked,5)
  })
}

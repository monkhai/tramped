import test from 'node:test'
import assert from 'node:assert/strict'
import {savedClips} from '../../transition/saved-clips.mjs'
import {recordings} from '../shapes/motion.js'
import {displayRig} from '../../web/visuals/rig.js'
import {stillPose,names} from '../../web/visuals/stills.js'
import {shape} from '../../scripts/athlete/project.mjs'
import {motions,tracks,timeline,sequences} from './motion.js'
import {anchors,bindSculpt,influences,precision} from './field.js'
import {bake} from './fit/bake.mjs'
import {handCheck} from './grip-check.mjs'

// Exercise the same pairing as the offline page. Author on the CPU,
// then drive the stored displacements with the WebAssembly renderer.
const data=bake()
await import('../../engine/enable.mjs')
const saved=await savedClips(),read=recordings(saved),get=motions(saved)
const rig=displayRig('male'),apply=bindSculpt(rig,data)
const hands=handCheck(rig)
const originalRig=displayRig('male')
const transforms=athlete=>[...new Set([...Object.values(athlete.joints),
  ...athlete.sides.flatMap(side=>Object.values(side).filter(v=>v.isObject3D))])]
  .flatMap(node=>node.matrixWorld.elements)
const points=()=>shape(rig.root).xyz
const average=a=>a.reduce((x,y)=>x+y,0)/a.length
const diagonals=a=>a.filter((_,i)=>i%2)
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b+' ± '+e)
const panels=rig.root.getObjectsByProperty('isMesh',true).map(m=>m.geometry)
  .filter(g=>g.userData.rings)

// The UV seam has two sets of vertices. A smooth normal alone can hide
// a split from some cameras. Measure the gap on the actual moving mesh.
function seamGap(){
  let gap=0
  for(const g of panels){
    const {stride,count}=g.userData.rings
    const p=g.attributes.position.array
    for(let i=0;i<count;i+=stride){
      const a=3*i,b=3*(i+stride-1)
      gap=Math.max(gap,Math.hypot(p[a]-p[b],p[a+1]-p[b+1],p[a+2]-p[b+2]))
    }
  }
  return gap
}

test('every recorded display tick and playback period match Free Play',()=>{
  for(const id of tracks){
    const clip=get(id),raw=read(id,'forward')
    const frames=raw.frames.slice(raw.lift??0)
    assert.equal(clip.last,frames.length-1)
    near(clip.seconds,clip.last*raw.step/raw.speed)
    frames.forEach((frame,i)=>assert.deepEqual(clip.pose(i),frame.displayPose??frame.pose))
  }
  for(const id of Object.keys(sequences)){
    const take=timeline(get,id)
    for(const {name,at} of take.stops){
      const p=take.sample(at).pose
      for(const [key,v] of Object.entries(stillPose(name)))near(p[key],v,.001)
    }
  }
})

test('saved sculpts reproduce the fitted surface within one quantization step',()=>{
  assert.deepEqual([...anchors].sort(),Object.keys(names).sort())
  assert.equal(panels.length,4)
  for(const [k,name] of anchors.entries()){
    const p=stillPose(name)
    assert.deepEqual(influences(p)[k],[1,1,1])
    apply(p,false)
    const base=points()
    apply(p)
    const actual=points()
    let error=0
    for(let i=0;i<actual.length;i++){
      const d=actual[i]-base[i]
      error=Math.max(error,Math.abs(d-data.fields[k][i]/precision))
      if(i%3===1&&((name==='standing'&&base[i]<-.925)||(name==='seat'&&base[i]<-.092)))near(d,0)
    }
    assert.ok(error<1/precision,name+' maximum error '+error)
    assert.ok(seamGap()<.00005,name+' UV seam')
    const {before,axial,after}=data.report[name]
    assert.equal(after.length,8)
    assert.ok(average(after)>average(before),name)
    assert.ok(average(diagonals(after))>average(diagonals(before)),name+' diagonals')
    if(name==='tuck'){
      assert.ok(average(diagonals(axial))>average(diagonals(before)),'unfitted tuck diagonals')
      assert.ok(after.every((v,i)=>v>before[i]),'tuck outline at all eight angles')
    }
  }
})

test('both palms, thumbs and fingertips reach their own calf',()=>{
  for(const name of ['tuck','pike']){
    apply(stillPose(name))
    for(const hand of hands){
      const {min,fingers,palm,thumb}=hand.gap()
      const message=name+' '+JSON.stringify({min,fingers,palm,thumb})
      assert.ok(min>=0&&min<=1.4,message)
      assert.ok(thumb<2&&fingers>30&&palm>50,message)
    }
  }
})

test('scrubbing and switching base mesh cannot accumulate displacement',()=>{
  const p=get('takeoff-tuck').pose(15.625)
  apply(p,false)
  const original=points()
  apply(p)
  const fitted=points()
  for(const name of ['pike','tuck','standing','takeoff'])apply(stillPose(name))
  apply(p)
  apply({...p})
  assert.deepEqual(points(),fitted)
  apply(p,false)
  assert.deepEqual(points(),original)
})

test('quarter ticks preserve the skeleton, wrist reach and moving shin clearance',t=>{
  let count=0,checks=0,small=Infinity,large=0,gap=Infinity,bend=0,arc=0
  for(const id of tracks){
    const clip=get(id)
    const wrists=hands.map(()=>[])
    for(let frame=0;frame<=clip.last;frame+=.25){
      const p=clip.pose(frame)
      const label=id+' '+frame
      const weights=influences(p)
      for(let region=0;region<3;region++)near(weights.reduce((v,w)=>v+w[region],0),1)
      assert.ok(weights.slice(4).flat().every(w=>w===0),label)
      originalRig.applyPose(p,true)
      apply(p)
      assert.deepEqual(transforms(rig),transforms(originalRig),label)
      assert.ok(seamGap()<.00005,label+' UV seam')
      count++
      for(const [index,hand] of hands.entries()){
        const {wrist,radius,deviation}=hand.arm()
        small=Math.min(small,radius);large=Math.max(large,radius)
        bend=Math.max(bend,deviation)
        assert.ok(radius>.238&&radius<.264,label+' reach '+radius)
        assert.ok(deviation<.023,label+' curved forearm '+deviation)
        // Within one game tick, a sharp switch between free motion
        // and tracking the knee shows up as a kink in the wrist path.
        if(id==='takeoff-tuck'){
          const path=wrists[index]
          path.push(wrist)
          if(path.length===3){
            const midpoint=path.shift().lerp(wrist,.5)
            const offset=midpoint.distanceTo(path[0])
            arc=Math.max(arc,offset)
            assert.ok(offset<.008,label+' wrist kink '+offset)
          }
          if(Number.isInteger(frame))path.splice(0,path.length-1)
        }
        if(p.hip<64||p.elbow<37)continue
        const {min}=hand.gap()
        checks++
        gap=Math.min(min,gap)
        assert.ok(min>=0,label+' shin clearance '+min+' mm')
      }
    }
  }
  t.diagnostic(count+' samples, '+checks+' hand checks, minimum clearance '+gap.toFixed(2)+' mm')
  t.diagnostic('Elbow to wrist '+Math.round(small*1000)+'–'+Math.round(large*1000)+
    ' mm, peak midpoint deviation '+Math.round(bend*1000)+' mm')
  t.diagnostic('Takeoff to tuck · maximum within-tick wrist deviation '+(arc*1000).toFixed(2)+' mm')
})

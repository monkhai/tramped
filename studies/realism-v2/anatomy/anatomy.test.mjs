import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Vector3} from 'three'
import {createPalette} from '../../../web/cast/palette.js'
import {castRig} from '../../../web/visuals/rig.js'
import {stillPose} from '../../../web/visuals/stills.js'
import {buildDeflatedMaleBody,buildUnwrinkledGeometry,unpackCastGeometry} from './deflate.js'
import {BONE_COUNT_V2,createDisplayRigV2,rebindTwistWeights} from './skeleton-v2.js'
import {createMuscleSystem,MUSCLE_UNIFORM_COUNT} from './muscles.js'
import {v2Varyings,v2VertexDeformPars} from './deform-gl.js'

const mesh = female => unpackCastGeometry(
  readFileSync(new URL('../../../web/cast/'+(female ? 'female' : 'male')+'.bin',import.meta.url)),female)
const male=mesh(false)
const deflated=buildDeflatedMaleBody(male)
const female=mesh(true)

test('deflation inverts the fitted trousers, retains sock coverage, and preserves winding',()=>{
  const {deflatedGeometry,smoothTrouserSurface,waistPlaneMask,stats}=deflated
  assert.ok(stats.p50Mm<.020,JSON.stringify(stats))
  assert.ok(stats.p95Mm<.267,JSON.stringify(stats))
  assert.equal(stats.flippedTris,0)
  assert.equal(stats.legVerts,19706)
  assert.equal(stats.overlapSockVerts,1025)
  const a=male.attributes, b=deflatedGeometry.attributes, c=smoothTrouserSurface.attributes
  let ankle=0
  for (let i=0;i<a.position.count;i++) {
    if (waistPlaneMask[i]) assert.ok(b.cut.getX(i)<=0)
    assert.equal(b.cut.getY(i),a.cut.getY(i))
    assert.equal(c.cut.getX(i),a.cut.getX(i))
    if (Math.abs(a.position.getY(i)+.780)<.006 && a.cut.getX(i)>0) {
      ankle=Math.max(ankle,Math.abs(a.position.getX(i)-b.position.getX(i)))
    }
  }
  assert.ok(ankle>.010,ankle)
  assert.equal(deflatedGeometry.userData.shoulders,male.userData.shoulders)
  assert.deepEqual(deflatedGeometry.index.array,male.index.array)
  assert.equal(smoothTrouserSurface.index.count,male.index.count)
  const under=deflatedGeometry.userData.underTrouserIndex
  assert.ok(under.isBufferAttribute)
  assert.equal(under.itemSize,1)
  assert.ok(under.count>0 && under.count<deflatedGeometry.index.count)
  const triangles=deflatedGeometry.index.array
  let drawn=0
  for (let i=0; i<triangles.length; i+=3) {
    const a=triangles[i], d=triangles[i+1], c=triangles[i+2]
    if (waistPlaneMask[a] && waistPlaneMask[d] && waistPlaneMask[c] &&
        b.position.getY(a)>-.73 && b.position.getY(d)>-.73 && b.position.getY(c)>-.73) continue
    assert.equal(under.getX(drawn++),a)
    assert.equal(under.getX(drawn++),d)
    assert.equal(under.getX(drawn++),c)
  }
  assert.equal(drawn,under.count)
})

test('skin data and non-self capsule neighbors are finite on both bodies and garment variants',()=>{
  const variants=[male,female,deflated.deflatedGeometry,buildUnwrinkledGeometry(female,true),
    buildUnwrinkledGeometry(male,false,deflated)]
  for (const g of variants) {
    const {position,aSkinGeom,aCapNeighbors,aAnatMask}=g.attributes
    assert.equal(aSkinGeom.count,position.count)
    assert.equal(aCapNeighbors.count,position.count)
    let thin=0
    for (let i=0;i<position.count;i++) {
      const k=aSkinGeom.getX(i), t=aSkinGeom.getY(i)
      assert.ok(Number.isFinite(k) && k>=0)
      assert.ok(t>=0 && t<=1)
      if (t>.8) thin++
      for (let c=0;c<4;c++) {
        const id=aCapNeighbors.getComponent(i,c)
        assert.ok(Number.isInteger(id) && id>=0 && id<24)
        assert.notEqual(id,aAnatMask.getZ(i))
        for (let d=0;d<c;d++) assert.notEqual(id,aCapNeighbors.getComponent(i,d))
      }
    }
    assert.ok(thin>100)
  }
})

function taperedDistance(point,{a,b,r0,r1},segment,offset) {
  segment.subVectors(b,a)
  offset.subVectors(point,a)
  const lengthSq=segment.lengthSq(), along=offset.dot(segment)/lengthSq
  const radial=Math.sqrt(Math.max(0,offset.lengthSq()-along*along*lengthSq))
  const taper=r1-r0
  const t=Math.max(0,Math.min(1,along+radial*taper/Math.sqrt(lengthSq*(lengthSq-taper*taper))))
  return offset.addScaledVector(segment,-t).length()-(r0+t*taper)
}

for (const [athlete,geometry] of [['male',male],['female',female]]) {
  test(athlete+' 63-bone display palette, grip capsule frames and immutable measuring rig',()=>{
    const rig=castRig(athlete), display=createDisplayRigV2(rig), stock=createPalette(rig)
    assert.equal(BONE_COUNT_V2,63)
    assert.equal(display.uniform.value.length,126*4)
    assert.equal(display.boneFrames.length,63)
    assert.equal(display.capsulesUniform.value.length,48*4)
    assert.equal(display.capsules.length,24)
    assert.equal(display.handCapsules.length,32)
    const fitted=rig.applyPose(stillPose('tuck'))
    const before=[rig.joints.hip,...rig.sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist,s.thigh,s.knee,s.ankle])]
      .map(joint=>[joint,joint.matrixWorld.toArray(),joint.quaternion.toArray()])
    const deltas=new Float32Array(24).fill(.002)
    display.update(null,fitted,{phase:'air',clearance:1},deltas)
    stock.update(null,null,fitted,{phase:'air',clearance:1})
    const b=display.uniform.value
    for (let i=0;i<63;i++) {
      const row=b.subarray(i*8,i*8+8)
      assert.ok(row.every(Number.isFinite))
      assert.ok(Math.abs(Math.hypot(...row.subarray(0,4))-1)<2e-7)
      if (i<47) {
        const legacy=stock.uniform.value.subarray(i*8,i*8+8)
        const sign=legacy.slice(0,4).reduce((sum,v,k)=>sum+v*row[k],0)<0 ? -1 : 1
        for (let k=0;k<8;k++) assert.ok(Math.abs(legacy[k]-sign*row[k])<6e-7)
      }
    }
    for (const [joint,matrix,q] of before) {
      assert.deepEqual(joint.matrixWorld.toArray(),matrix)
      assert.deepEqual(joint.quaternion.toArray(),q)
    }
    for (let side=0;side<2;side++) for (let k=0;k<15;k++) {
      const slot=16*side+1+k, bone=17+15*side+k
      const capsule=display.handCapsules[slot]
      assert.deepEqual(capsule.a.toArray(),display.boneFrames[bone].pos.toArray())
      if (k%3!==2) assert.deepEqual(capsule.b.toArray(),display.boneFrames[bone+1].pos.toArray())
      assert.ok(capsule.a.distanceTo(capsule.b)>.012)
    }
    for (const capsule of display.capsules) {
      const j=8*capsule.id, packed=display.capsulesUniform.value
      assert.ok(capsule.r0>0 && capsule.r1>0)
      assert.ok(Math.abs(packed[j+3]-capsule.r0)<1e-8)
      assert.ok(Math.abs(packed[j+7]-capsule.r1)<1e-8)
    }
    const originalIds=geometry.attributes.castIndex.array.slice()
    const originalWeights=geometry.attributes.castWeight.array.slice()
    const rigged=rebindTwistWeights(geometry,athlete==='female')
    const {castIndex,castWeight,castRow,position}=rigged.attributes
    let helpers=0, upperTwist=0, lowerTwist=0
    for (let i=0;i<position.count;i++) {
      let sum=0
      const sculpted=castRow.getX(i)>0
      const ay=.53+Math.cos(Math.PI/5)*(position.getY(i)-.53)
        -Math.sin(Math.PI/5)*(Math.abs(position.getZ(i))-.188)
      for (let k=0;k<4;k++) {
        const id=castIndex.array[4*i+k], w=castWeight.array[4*i+k]
        assert.ok(id>=0 && id<63)
        if (sculpted) {
          assert.equal(id,originalIds[4*i+k])
          assert.equal(w,originalWeights[4*i+k])
        }
        if (w && (id===49 || id===50)) {
          assert.ok(ay<.293)
          upperTwist++
        }
        if (w && (id===51 || id===52)) {
          assert.ok(ay<.202)
          lowerTwist++
        }
        helpers+=id>=47 && w>0 ? 1 : 0
        sum+=w
      }
      assert.equal(sum,65535)
      if ((i&127)===0) {
        const p=display.samplePoint(rigged,i,new Vector3())
        assert.ok(p.toArray().every(Number.isFinite))
      }
    }
    assert.ok(helpers>8000)
    assert.ok(upperTwist>0 && lowerTwist>0)

    const a=new Vector3(), bPoint=new Vector3()
    for (const pose of [{shoulder:180,elbow:0,spread:0},stillPose('takeoff')]) {
      const fit=rig.applyPose(pose)
      stock.update(null,null,fit)
      display.update(null,fit)
      for (let i=0;i<position.count;i++) if (castRow.getX(i)>0) {
        assert.ok(stock.point(rigged,i,a).distanceTo(display.samplePoint(rigged,i,bPoint))<1e-6)
      }
    }

    if (athlete==='male') {
      const inner=rebindTwistWeights(deflated.deflatedGeometry,false)
      const fit=rig.applyPose(stillPose('tuck'))
      display.update(null,fit,{phase:'air',clearance:2})
      const pos=inner.attributes.position, segment=new Vector3(), offset=new Vector3()
      let witnessCount=0, minimum=Infinity
      for (let i=0;i<pos.count;i++) {
        const z=pos.getZ(i)
        const depth=-.992546*pos.getY(i)+.121869*(Math.abs(z)-.078)
        if (depth<.38 || depth>=.495 || !deflated.waistPlaneMask[i]) continue
        const side=Number(z<0)
        display.samplePoint(inner,i,a)
        const gap=Math.min(
          taperedDistance(a,display.capsules[13+side],segment,offset),
          taperedDistance(a,display.capsules[15+side],segment,offset))
        minimum=Math.min(minimum,-gap)
        witnessCount++
      }
      assert.ok(witnessCount>2000)
      assert.ok(minimum>=.004,`Tuck knee clearance: ${1000*minimum} mm`)
    }
  })
}

test('200 Hz tissue stays bounded at 52.68 G and 24.43 rad/s, with rigid bones',()=>{
  assert.equal(MUSCLE_UNIFORM_COUNT,24)
  for (const female of [false,true]) {
    const system=createMuscleSystem(female)
    const snapshot={pose:{elbow:132,knee:150,hip:140,neckTwist:42,grab:1,ankle:73},
      rootQuat:[0,0,0,1],angVel:[4,24.43,13],contactG:52.68}
    system.reset({pose:{},contactG:0})
    const {uMuscleAct,uTissueShift}=system.uniforms
    for (let i=0;i<420;i++) {
      system.step200Hz({...snapshot,contactG:i%60<12 ? 52.68 : 0,launchImpulse:i%60===13},.005)
      assert.ok(uMuscleAct.value.every(x=>x>=0 && x<=1))
      for (let j=0;j<24;j++) {
        const x=uTissueShift.value.subarray(4*j,4*j+3)
        assert.ok(x.every(Number.isFinite))
        assert.ok(Math.hypot(...x)<=.008000001)
        if ([4,17,18].includes(j)) assert.equal(Math.hypot(...x),0)
      }
      assert.equal(system.getCapsuleRadiusDeltas()[15],0)
      assert.equal(system.getCapsuleRadiusDeltas()[16],0)
    }
    assert.ok(uMuscleAct.value[22]>uMuscleAct.value[21])
    assert.equal(system.getTelemetry().maxLoadG,52.68)
    assert.ok(system.getTelemetry().maxTissueMm>1)
    system.reset(snapshot)
    const first=uTissueShift.value.slice()
    system.step200Hz(snapshot,.005)
    for (let i=0;i<first.length;i++) assert.ok(Math.abs(first[i]-uTissueShift.value[i])<1e-8)
    system.reset(snapshot)
    assert.deepEqual(uTissueShift.value,first)
  }
})

test('GLSL exports have consistent delimiters, feature branches, and palette declarations',()=>{
  const all=v2VertexDeformPars({useContactFolding:true,useSkinSliding:true})
  const baseline=v2VertexDeformPars({useMuscles:false,usePsd:false})
  assert.match(all,/uniform vec4 uBonesV2\[126\]/)
  assert.match(all,/uniform vec4 uAnatCapsules\[48\]/)
  assert.match(all,/void poseSurfaceV2\(inout vec3 p,inout vec3 n,out vec4 skinDrive,out float dKappa\)/)
  assert.match(all,/#define V2_CONTACT 1/)
  assert.match(all,/#define V2_SLIDE 1/)
  assert.match(baseline,/#define V2_MUSCLE 0/)
  assert.match(baseline,/#define V2_PSD 0/)
  for (const shader of [baseline,all,v2Varyings]) {
    const tokens=shader.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g,'').match(/[{}()[\]]/g) ?? []
    const stack=[]
    const pairs={'}':'{',')':'(',']':'['}
    for (const token of tokens) {
      if (token in pairs) assert.equal(stack.pop(),pairs[token])
      else stack.push(token)
    }
    assert.equal(stack.length,0)
    assert.equal([...shader.matchAll(/^\s*#if/gm)].length,[...shader.matchAll(/^\s*#endif/gm)].length)
  }
})

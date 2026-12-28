import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {unpackAthlete} from './unpack.js'
import {createPalette} from './palette.js'
import {castRig} from '../visuals/rig.js'
import {stillPose} from '../visuals/stills.js'

// Inspect the same edges of both sleeves through the full shoulder range.
// Tightly spaced binding triangles at the armhole are the first to stretch.
function patch(mesh){
  const {position:p,castRow}=mesh.attributes
  const ids=mesh.index.array
  const points=[],active=[],edges=[]
  for(let i=0;i<p.count;i++){
    if(castRow.getX(i)<=0)continue
    assert.ok(p.getY(i)>.278&&p.getY(i)<.647)
    points[i]=new Vector3().fromBufferAttribute(p,i)
    active.push(i)
  }
  for(let i=0;i<ids.length;i++){
    const a=ids[i],b=ids[i%3===2?i-2:i+1]
    if(a<b&&points[a]&&points[b])edges.push({a,b,rest:points[a].distanceTo(points[b])})
  }
  return {active,points,edges}
}

for(const who of ['male','female']){
  const source=readFileSync(new URL(who+'.bin',import.meta.url))
  test(who+' upper arm keeps its centre and the armhole follows the raised humerus',()=>{
    const mesh=unpackAthlete(source,who==='female')
    const rig=castRig(who),palette=createPalette(rig)
    const {active,points,edges}=patch(mesh)
    function check(pose){
      const fitted=rig.applyPose(pose)
      palette.update(null,null,fitted)
      for(const i of active)palette.point(mesh,i,points[i])
      let worst=0,large=0
      for(const {a,b,rest} of edges){
        const strain=points[a].distanceTo(points[b])/rest
        worst=Math.max(worst,strain)
        if(strain>3)large++
      }
      // The uncorrected armhole stretched by more than 16×. A tiny
      // number of triangles on the folded tape can still triple in size.
      assert.ok(worst<4.65,'edge stretch '+worst)
      assert.ok(large<.007*edges.length,'widespread strain')
      if(pose.shoulder!==180)return
      // In the overhead pose each biceps should line up above the shoulder.
      // The original blend pushed both arms 50 mm towards the chest.
      for(const s of [1,-1]){
        let lo=Infinity,hi=-lo
        for(const i of active){
          const {x,y,z}=points[i]
          if(z*s>.105&&y>.676&&y<.704){
            lo=Math.min(lo,x)
            hi=Math.max(hi,x)
          }
        }
        assert.ok(hi-lo>.066&&Math.abs(hi+lo)<.030,`arm at ${(hi+lo)/2} m`)
      }
    }
    for(const [shoulder,spread] of [[-42,8],[0,6],[47,6],[86,8],[90,60],[119,49],[127,6],[152,3],[166,14]])check({shoulder,spread})
    check(stillPose('takeoff'))
    mesh.dispose()
  })
}

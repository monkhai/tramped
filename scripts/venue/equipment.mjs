// Export the stationary apparatus to Blender in floor metres, with Z up.
// The webbing, athlete and spring instances are projected during play.
import {writeFile} from 'node:fs/promises'
import {Group,Matrix4,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {dressHardware} from '../../web/film/hardware.js'
import {dressPads} from '../../web/film/padding.js'
import {decks} from '../../web/film/decks.js'

const stream=[],v=new Vector3()
function batch(geometry,transform,lift,padded,skipMats=false){
  const {index,attributes:{position}}=geometry
  const n=index?.count??position.count
  const start=stream.length
  stream.push(padded?1:0,0)
  for(let i=0;i<n;i++){
    const point=index?index.getX(i):i
    // The floor blocks have their own receiver strips. They are disjoint
    // from the much higher foam on both folding platforms.
    if(skipMats&&position.getY(point)<.5)continue
    v.fromBufferAttribute(position,point).applyMatrix4(transform)
    stream.push(v.x,-v.z,v.y+lift)
  }
  const count=(stream.length-start-2)/3
  if(!count||count%3)throw Error('Expected complete apparatus triangles')
  stream[start+1]=count
}

const trampoline=createTrampoline()
dressHardware(trampoline)
dressPads(trampoline)
trampoline.root.updateMatrixWorld(true)
trampoline.root.traverseVisible(part=>{
  if(!part.isMesh||part.isInstancedMesh||part===trampoline.bed||part.material.transparent)return
  batch(part.geometry,part.matrixWorld,TRAMPOLINE.height,part===trampoline.pads)
})
trampoline.dispose()
await writeFile(process.argv[2]??'frame.f32',new Float32Array(stream))

// The event field has an additional 1.87 m of raised padding on each
// end. Trace the rails, shared trestle and both wedges together with
// the frame so their overlapping penumbrae only occlude the light once.
const room=new Group(),matrix=new Matrix4()
decks(room,{pad:'#15478f',mat:'#f4f4f4'})
room.updateMatrixWorld(true)
room.traverseVisible(part=>{
  if(!part.isMesh||part.material.transparent)return
  if(part.isInstancedMesh){
    for(let i=0;i<part.count;i++){
      part.getMatrixAt(i,matrix)
      batch(part.geometry,matrix.premultiply(part.matrixWorld),0,false)
    }
  }else batch(part.geometry,part.matrixWorld,0,true,true)
})
await writeFile(process.argv[3]??'event.f32',new Float32Array(stream))

// node scripts/athlete/cycles/apparatus.mjs DIR [arenaId]
// The bed is a separate surface. Export just the physical parts at rest,
// leaving bounce light, contact shadows and reflections to Cycles.
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Group,Matrix3,Matrix4,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../../studies/trampoline/model.js'
import {setPadColor} from '../../../studies/trampoline/pads.js'
import {arenaById,gym} from '../../../web/arenas/catalog.js'
import {decks} from '../../../web/film/decks.js'
import {dressHardware} from '../../../web/film/hardware.js'
import {dressPads} from '../../../web/film/padding.js'

// One indexed mesh per game batch, including the rest instance transforms.
// Each row holds position, normal, linear RGB, roughness, metal/print, UV.
function batch(mesh,lift,buffers){
  const {attributes,index}=mesh.geometry
  const {position,normal,color,stockFinish,deckFinish,uv,sew}=attributes
  if(!index||index.count%3||!normal||!color||!(stockFinish||deckFinish||sew))
    throw Error('Unsupported apparatus surface '+mesh.name)
  const copies=mesh.isInstancedMesh?mesh.count:1
  const kind=sew?'pads':deckFinish&&uv?'mats':stockFinish&&mesh.isInstancedMesh?'springs':'steel'
  const count=position.count*copies,faces=index.count*copies/3
  const data=new Float32Array(count*13),indices=new Uint32Array(faces*3)
  const matrix=new Matrix4(),normals=new Matrix3(),p=new Vector3(),n=new Vector3()
  for(let k=0;k<copies;k++){
    if(mesh.isInstancedMesh){
      mesh.getMatrixAt(k,matrix)
      matrix.premultiply(mesh.matrixWorld)
    }else matrix.copy(mesh.matrixWorld)
    normals.getNormalMatrix(matrix)
    const offset=k*position.count
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i)
      let rough,mask=0,u=0,v=0
      if(stockFinish){
        rough=stockFinish.getX(i)
        mask=stockFinish.getY(i)
        // Preserve cylindrical coordinates before each spring is stretched,
        // tilted and scaled up at the eight reinforced corner attachments.
        if(kind==='springs'){
          u=p.x
          v=Math.atan2(p.z,p.y)/(2*Math.PI)
        }
      }else if(sew){
        const panel=sew.getY(i),label=panel===0,x=uv.getX(i),y=uv.getY(i)
        rough=mesh.material.roughness+(label?.102:panel===2?.156:0)
        // The two gold sleeves already have upright UVs. Only the stencil
        // uses the narrow strip through the alpha channel of the coating.
        mask=Number(label)
        u=label?x:.88*x+.13*y
        v=label?.5+(y-.5)*.232:1.14*y-.071*x
      }else{
        rough=deckFinish.getY(i)
        if(uv){
          const x=uv.getX(i),y=uv.getY(i),foam=deckFinish.getW(i)<.38
          u=x*(foam?.62:1.09)+.14*y
          v=y*(foam?.78:1.38)-.09*x
        }else mask=deckFinish.getZ(i)
      }
      p.applyMatrix4(matrix)
      n.fromBufferAttribute(normal,i).applyNormalMatrix(normals)
      data.set([p.x,-p.z,p.y+lift,n.x,-n.z,n.y,
        color.getX(i),color.getY(i),color.getZ(i),rough,mask,u,v],13*(offset+i))
    }
    for(let i=0;i<index.count;i++)indices[k*index.count+i]=offset+index.getX(i)
  }
  buffers.push(Buffer.from(data.buffer),Buffer.from(indices.buffer))
  const tile=mesh.material.bumpMap?.image
  if(tile)buffers.push(Buffer.from(tile.data))
  return {name:mesh.name,kind,copies,count,faces,tile:tile&&[tile.width,tile.height]}
}

export function apparatus(arenaId='gym'){
  const entry=arenaById(arenaId)
  if(entry.id!==arenaId)throw Error('Unknown arena '+arenaId)
  const rig=createTrampoline(),room=new Group(),parts=[],buffers=[]
  dressHardware(rig)
  dressPads(rig)
  setPadColor(rig.pads,entry.pad)
  if(entry!==gym)decks(room,entry)
  // Only the folding trampoline uses a bed-relative origin. The platform
  // feet and competition mats are already measured from the court.
  for(const [root,lift] of [[rig.root,TRAMPOLINE.height],[room,0]]){
    root.updateMatrixWorld(true)
    root.traverseVisible(mesh=>{
      if(!mesh.isMesh||mesh===rig.bed||mesh.material.transparent)return
      parts.push(batch(mesh,lift,buffers))
    })
  }
  rig.dispose()
  return {manifest:{version:1,arenaId,parts},data:Buffer.concat(buffers)}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [folder,id,...extra]=process.argv.slice(2)
  if(!folder||extra.length)throw Error('Usage: node scripts/athlete/cycles/apparatus.mjs DIR [arenaId]')
  const {manifest,data}=apparatus(id)
  await mkdir(folder,{recursive:true})
  await writeFile(join(folder,'apparatus.bin'),data)
  await writeFile(join(folder,'apparatus.json'),JSON.stringify(manifest,null,2)+'\n')
}

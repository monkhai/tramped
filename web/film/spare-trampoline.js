import {Color,DoubleSide,Frustum,InstancedMesh,Matrix4,MeshStandardMaterial,PlaneGeometry} from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad} from '../arenas/platforms.js'
import {framePads} from './padding.js'
import {restingFrame} from './hardware.js'
import {restingShadow} from './bed-shadow.js'
import {weaveBed} from './webbing.js'

const {height,footX,bedLength,bedWidth}=TRAMPOLINE

// One unloaded pattern per material, shared across every spare in this
// room. Nothing in the live rig or the solver owns these meshes. The two
// triangles of a flat bed carry exactly the live bed's rest coordinates.
export function spareTrampolines(group,entry,{beds}){
  const matrix=new Matrix4()
  function repeat({geometry,material},name){
    const mesh=new InstancedMesh(geometry,material,beds.length)
    mesh.name=name
    mesh.receiveShadow=true
    beds.forEach(({x,z},i)=>mesh.setMatrixAt(i,matrix.makeTranslation(x,height,z)))
    group.add(mesh)
    return mesh
  }
  repeat(restingFrame(),'Spare folding frames')
  repeat(framePads(new Color(entry.pad),true),'Spare frame covers')
  const bed=repeat({
    geometry:new PlaneGeometry(bedLength,bedWidth).rotateX(-Math.PI/2),
    material:new MeshStandardMaterial({transparent:true,side:DoubleSide,forceSinglePass:true})
  },'Spare landing beds')
  weaveBed({bed})
  restingShadow(bed)
}

// Three culls an instanced mesh as one object. The side and front cameras
// often see just one of the two pairs. Keep the original bounding sphere
// for sorting, and upload a new prefix only when a part enters or leaves.
export function equipmentView(room){
  const clip=new Matrix4(),view=new Frustum()
  const groups=room.children.filter(mesh=>mesh.isInstancedMesh).map(mesh=>{
    mesh.computeBoundingSphere()
    mesh.geometry.computeBoundingBox()
    const parts=Array.from({length:mesh.count},(_,i)=>{
      const matrix=new Matrix4()
      mesh.getMatrixAt(i,matrix)
      return {matrix,box:mesh.geometry.boundingBox.clone().applyMatrix4(matrix)}
    })
    return {mesh,parts,mask:(1<<parts.length)-1}
  })
  return camera=>{
    camera.updateWorldMatrix(true,false)
    room.updateWorldMatrix(true,false)
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(room.matrixWorld)
    view.setFromProjectionMatrix(clip)
    for(const group of groups){
      const {mesh,parts}=group
      let mask=0
      for(let i=0;i<parts.length;i++)if(view.intersectsBox(parts[i].box))mask|=1<<i
      if(mask===group.mask)continue
      group.mask=mask
      mesh.count=0
      for(let i=0;i<parts.length;i++)if(mask&(1<<i))mesh.setMatrixAt(mesh.count++,parts[i].matrix)
      mesh.instanceMatrix.needsUpdate=true
    }
  }
}

// Ground contact is part of the venue's carpet pass, outside the shadow
// camera that follows the player. Keep the void between each pair of legs.
export function frameShadows({shadow},x,z){
  shadow(x,0,z,8.24,2.36,.32,.52)
  shadow(x,0,z,4.57,2.06,.25,.45)
  for(const s of [-1,1]){
    shadow(x,0,z+s*.85,4.76,.28,.28,.23)
    shadow(x+s*footX,0,z,.077,2.55,.37,.085)
    const cx=x+s*platformPad.x
    shadow(cx,0,z,1.7,2.32,.26,.39)
    for(const side of [-1,1])shadow(cx+side*.85,0,z,.071,2.56,.39,.115)
  }
}

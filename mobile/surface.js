import source from './athlete.metal'

// Metal keeps the registered light studies in three packed uchar4s per
// vertex. Only their twelve blend weights change with the athlete's shape.
globalThis.artRevision=__ART_REV__
if(!__PACKED__)globalThis.arenaSource=source
export const lighting=globalThis.metalLight=new Float32Array(32+30*4)
export function writeLight({shapeA,shapeB,shapeC},detail){
  shapeA.value.toArray(lighting,0)
  shapeB.value.toArray(lighting,4)
  shapeC.value.toArray(lighting,8)
  lighting[12]=detail.overheadReach.value
  detail.jointFold.value.toArray(lighting,13)
  lighting[15]=detail.elbowBend.value
  detail.studyA.value.toArray(lighting,16)
  detail.studyB.value.toArray(lighting,20)
  detail.studyC.value.toArray(lighting,24)
}
export function surface(mesh){
  const a=mesh.geometry.attributes,mat=mesh.material
  const n=a.position.count
  const bed=mesh.name==='Jumping bed'
  const leg=mat.name?.startsWith('Silver')
  const sock=mat.name==='Rib knit socks'
  const mode=bed?2:a.bindPoint?3:leg?4:a.sew?5:a.shadeA?6:
    mesh.name==='Maple court'?7:mesh.name==='Seats, mats, doors and joinery'?8:mat.isMeshBasicMaterial?1:0
  const extra=new Float32Array((a.shadeA||a.sew)?12*n:12)
  const raw=new Uint8Array(extra.buffer)
  if(a.shadeA){
    for(let i=0;i<n;i++){
      const j=i*12
      for(let k=0;k<4;k++){
        raw[j*4+k]=a.shadeA.array[4*i+k]
        raw[j*4+4+k]=a.shadeB.array[4*i+k]
        raw[j*4+8+k]=a.shadeC.array[4*i+k]
      }
      if(a.bindPoint){
        for(let k=0;k<4;k++)extra[j+4+k]=a.bindPoint.array[4*i+k]
        if(mat.userData.competition){
          // Fitted sleeves use the standing study in place of armholes.
          extra[j+8]=a.study.getX(i)
          extra[j+9]=a.study.getY(i)
          extra[j+10]=a.study.getZ(i)
          extra[j+11]=a.studyNormal.getZ(i)
        }else{
          extra[j+8]=a.bindingDistance.getX(i)
          extra[j+9]=a.raisedPoint.getW(i)
          extra[j+10]=a.raisedPoint.getY(i)
          extra[j+11]=a.raisedPoint.getZ(i)
        }
      }else if(leg){
        extra[j+4]=a.sewnUV.getX(i)
        extra[j+5]=a.sewnUV.getY(i)
        extra[j+6]=a.cutHeight.getX(i)
        extra[j+7]=a.sewnUV.getX(i)>220?-1:1
        extra[j+8]=a.study.getX(i)
        extra[j+9]=a.study.getY(i)
        extra[j+10]=a.study.getZ(i)
      }else if(mesh.name==='Competition bun'){
        extra[j+8]=a.position.getX(i)
        extra[j+9]=a.position.getY(i)
        extra[j+10]=a.position.getZ(i)
        extra[j+11]=-1
      }else{
        extra[j+10]=Number(sock)
        extra[j+11]=Number(mesh.name==='Featureless study head'||mesh.name==='Ear')
      }
    }
  }else if(a.sew){
    for(let i=0;i<n;i++){
      extra[i*12+4]=a.sew.getX(i)
      extra[i*12+5]=a.sew.getY(i)
      extra[i*12+6]=a.sew.getZ(i)
    }
  }
  const image=mat.map?.image
  const map=image?.data?.length===image?.width*image?.height*4?image:null
  return {mode,extra,dynamic:!!(bed||leg||sock||a.bindPoint),
    texture:map?.data??new Uint8Array([255,255,255,255]),width:map?.width??1,height:map?.height??1}
}

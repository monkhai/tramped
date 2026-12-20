import * as T from 'three'

// Recreate the six camera positions on the original 1774 × 887 sheet.
// Only the WebGL scene is drawn into these frames. The fixed material maps
// follow the mesh. Neither the comparison panel nor its opacity affect export.
export const angles=[
  ['Front',90,193,0,351],['Front three-quarter',58.2,494.2,351,655],
  ['Right profile',0,752,655,875],['Rear three-quarter',-46.6,1021.4,875,1157],
  ['Back',-90,1330.3,1157,1501],['Left profile',180,1612.3,1501,1774]
]
export const shot={scale:838/1.84, pitch:.058, center:444, height:887, width:1774, targetY:-.032}

export function renderSheet(renderer,scene,rig){
  const {scale,pitch,center,height,width,targetY}=shot
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false})
  const bg=ctx.createLinearGradient(0,0,0,height)
  bg.addColorStop(0,'#fcede2')
  bg.addColorStop(.7,'#fcede3')
  bg.addColorStop(1,'#fbece0')
  ctx.fillStyle=bg
  ctx.fillRect(0,0,width,height)
  ctx.imageSmoothingEnabled=true
  ctx.imageSmoothingQuality='high'
  const v=new T.Vector3()
  const size=renderer.getSize(new T.Vector2())
  const pixelRatio=renderer.getPixelRatio()
  const lookAt=new T.Vector3(0,targetY,0)
  function softness(x,y,w,h,opacity){
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(w,h)
    const g=ctx.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,'rgba(69,44,30,'+opacity+')')
    g.addColorStop(.46,'rgba(69,44,30,'+(opacity*.47)+')')
    g.addColorStop(1,'rgba(69,44,30,0)')
    ctx.fillStyle=g
    ctx.fillRect(-1,-1,2,2)
    ctx.restore()
  }
  try{
    renderer.setPixelRatio(2)
    for(const [,degrees,cx,left,right] of angles){
      const yaw=degrees*Math.PI/180
      const camera=new T.OrthographicCamera((left-cx)/scale,(right-cx)/scale,center/scale,(center-height)/scale,.1,20)
      camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
        .multiplyScalar(5).add(lookAt)
      camera.lookAt(lookAt)
      camera.updateMatrixWorld()
      renderer.setSize(right-left,height,false)
      renderer.render(scene,camera)
      softness(cx,853,165,14,.23)
      for(const {ankle} of rig.sides){
        v.set(.075,-.074,0).applyMatrix4(ankle.matrixWorld).project(camera)
        softness(left+(v.x+1)*(right-left)*.5,(1-v.y)*height*.5-1,57+36*Math.abs(Math.cos(yaw)),9,.36)
        for(let i=0;i<=6;i++){
          v.set(-.028+i*.035,-.073,0).applyMatrix4(ankle.matrixWorld).project(camera)
          softness(left+(v.x+1)*(right-left)*.5,(1-v.y)*height*.5,26,4.9,.18)
        }
      }
      ctx.drawImage(renderer.domElement,left,0,right-left,height)
    }
  } finally {
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(size.x,size.y,false)
  }
  return canvas
}

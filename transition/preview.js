import {OrthographicCamera,Vector3} from 'three'
import {sample,isTakeoff} from './motion.js'

// Approximate an airborne center using segment midpoints. Only the camera
// follows it. The rig, saved joint angles and lighting stay in model space.
const center=new Vector3(), temp=new Vector3()
function balance(rig){
  const j=rig.joints
  center.set(0,0,0)
  const add=(joint,weight)=>center.addScaledVector(temp.setFromMatrixPosition(joint.matrixWorld),weight)
  add(j.hip,.14);add(j.middle,.17);add(j.chest,.14);add(j.neck,.08);add(j.head,.04)
  for(const side of rig.sides){
    add(side.shoulder,.014);add(side.elbow,.022);add(side.wrist,.011);add(side.hand,.003)
    add(side.thigh,.059);add(side.knee,.101);add(side.ankle,.046);add(side.toe,.009)
  }
  return center
}

// Use the live renderer for the filmstrip and neighboring frames. Render
// small scissored previews only while paused, then restore the active frame.
export function motionView({clip,time,pause,busy,ghost,strip}){
  const canvas=ghost.getContext('2d')
  const side=new OrthographicCamera(-1,1,1,-1,.1,20)
  const pending=[]
  let showGhost=false
  const tall=()=>clip().id.includes('straight')
  const overhead=()=>isTakeoff(clip().id)
  function track(rig,camera,target){
    const focus=balance(rig).add(target)
    focus.y-=overhead() ? .015 : tall() ? .126 : .057
    camera.position.set(0,0,5).applyQuaternion(camera.quaternion).add(focus)
    camera.updateMatrixWorld()
  }
  function span(width,height){
    if(overhead())return Math.max(2.76,2.1*height/width)
    return Math.max(tall()?2.24:1.40,(clip().id.includes('pike')?1.82:1.43)*height/width)
  }
  function filmstrip(count){
    pending.length=0
    if(strip.hidden)return
    const cells=[]
    for(let i=0;i<count;i++){
      const tile=document.createElement('canvas')
      tile.width=tile.height=140
      const frame=Math.round(clip().frames*i/(count-1))
      tile.dataset.frame=frame
      tile.setAttribute('aria-hidden','true')
      cells.push(tile)
      pending.push({tile,frame})
    }
    // Keep the previous strip visible while rendering its replacement.
    pending.at(-1).ready=()=>strip.replaceChildren(...cells)
  }
  function previews({renderer,scene,camera,rig,target,schedule}){
    const source=renderer.domElement
    const onion=showGhost&&!busy()
    ghost.hidden=!onion
    if(busy()||(!pending.length&&!onion))return false
    if(pending.length){
      const ratio=renderer.getPixelRatio()
      const pixels=Math.min(140,source.width,source.height)
      const size=pixels/ratio
      renderer.setScissorTest(true)
      renderer.setViewport(0,0,size,size)
      renderer.setScissor(0,0,size,size)
      const extent=overhead()?1.33:tall()?1.035:.79
      Object.assign(side,{left:-extent,right:extent,bottom:-extent,top:extent})
      side.updateProjectionMatrix()
      const origin=new Vector3()
      try {
        for(let n=0;n<2&&pending.length;n++){
          const {tile,frame,ready}=pending.shift()
          rig.applyPose(sample(clip(),frame))
          track(rig,side,origin)
          renderer.render(scene,side)
          tile.getContext('2d').drawImage(source,0,source.height-pixels,pixels,pixels,0,0,140,140)
          ready?.()
        }
      }finally{
        renderer.setScissorTest(false)
        renderer.setViewport(0,0,source.width/ratio,source.height/ratio)
      }
      if(pending.length)schedule()
    }
    if(onion){
      if(ghost.width!==source.width||ghost.height!==source.height){
        ghost.width=source.width;ghost.height=source.height
      }
      canvas.clearRect(0,0,ghost.width,ghost.height)
      canvas.globalAlpha=.22
      for(const frame of [time()-2,time()+2]){
        if(frame<0||frame>clip().frames)continue
        rig.applyPose(sample(clip(),frame))
        track(rig,camera,target)
        renderer.render(scene,camera)
        canvas.drawImage(source,0,0)
      }
    }
    return true
  }
  return {track,span,previews,pause,filmstrip,setGhost(value){showGhost=value}}
}

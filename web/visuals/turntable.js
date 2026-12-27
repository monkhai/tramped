import * as T from 'three'
import {performanceAthlete,lighting} from './athlete.js'
import {angles,names,setStill,stillPose} from './stills.js'
import {releaseGraphics} from '../arenas/field.js'
import {fitLeotard} from '../arenas/fabric.js'
import {visibleBounds} from '../cast/framing.js'
import {gym} from '../arenas/catalog.js'
import {interiors} from '../film/format.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
export {names}

const deg=Math.PI/180
// The interactive study uses the gameplay surfaces. Earlier registration
// tools retain their original mesh and UV layout.
export async function turntable(canvas,exporting=false,athlete,appearance){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting})
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,20)
  scene.background=new T.Color(0xfcf3ea)
  const pivot=new T.Group()
  scene.add(pivot)
  const models=new Map()
  const key=appearance?new T.Vector3():undefined
  const aim=lighting(scene,renderer,exporting,key)
  renderer.shadowMap.autoUpdate=false
  const bounds=new T.Box3(),center=new T.Vector3(),size=new T.Vector3(),look=new T.Vector3()
  let current,diameter,rig,fit,frame,kit

  // Keep a single renderer, even when comparing both gymnasts. The
  // inactive rig must be outside the pivot used to frame the model.
  async function select(who){
    if(!models.has(who)){
      const [model,body]=await Promise.all([performanceAthlete(who),appearance?.(who)])
      const item={rig:model,body}
      if(body){
        // Fixed event light, independent of the selected print.
        body.roomOrigin.set(interiors.indexOf('bowl'),TRAMPOLINE.height)
        body.competition.value=1
        body.balance(scene)
        key.copy(body.keyPosition)
        item.kit=fitLeotard(model)
        item.fit=body.fit(model,()=>frame)
        item.kit(gym)
      }
      models.set(who,item)
    }
    if(rig)pivot.remove(rig.root)
    const next=models.get(who)
    rig=next.rig
    fit=next.fit
    kit=next.kit
    pivot.add(rig.root)
    current=undefined
  }
  if(appearance){
    canvas.addEventListener('webglcontextlost',()=>{
      for(const item of models.values()){
        item.body.dispose()
        if(item.rig!==rig)releaseGraphics(item.rig.root)
      }
      releaseGraphics(scene)
    })
    canvas.addEventListener('webglcontextrestored',()=>{renderer.shadowMap.needsUpdate=true})
  }
  await select(athlete)
  function pose(name){
    if(name===current)return
    setStill(pivot,rig,name)
    if(fit)frame={state:{pose:stillPose(name),stance:name==='standing',puckWeight:Number(name==='puck')}}
    const rim=[]
    fit?.apply()
    try{
      visibleBounds(pivot,bounds,rim)
    }finally{
      fit?.restore()
    }
    bounds.getCenter(center)
    bounds.getSize(size)
    diameter=0
    for(let i=0;i<rim.length;i+=2){
      diameter=Math.max(diameter,(rim[i]-center.x)**2+(rim[i+1]-center.z)**2)
    }
    diameter=2*Math.sqrt(diameter)
    aim(center)
    renderer.shadowMap.needsUpdate=true
    current=name
  }
  function draw(name,angle,w,h,{pitch=0,zoom=1,offset=0}={}){
    pose(name)
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    const aspect=w/h
    const span=Math.max(size.y,diameter/aspect)*.554/zoom
    Object.assign(camera,{left:-span*aspect,right:span*aspect,top:span,bottom:-span})
    look.copy(center);look.y+=offset*size.y
    const x=deg*angle,y=deg*pitch
    camera.position.set(Math.sin(x)*Math.cos(y),Math.sin(y),Math.cos(x)*Math.cos(y))
      .multiplyScalar(4).add(look)
    camera.lookAt(look)
    camera.updateProjectionMatrix()
    try{
      fit?.apply()
      renderer.render(scene,camera)
    }finally{
      fit?.restore()
    }
    return canvas
  }
  function dress(entry){
    kit?.(entry)
    // The collar, shoulder opening and cuff can move with the selection.
    // Update their shadows while preserving the held framing and pose.
    if(rig?.female)renderer.shadowMap.needsUpdate=true
  }
  return {draw,select,dress,relativeHeight:aspect=>size.y/(Math.max(size.y,diameter/aspect)*1.108)}
}

export function sheet(view,name){
  const canvas=document.createElement('canvas')
  const wide=['pike','back','front'].includes(name)
  const tall=['straight','standing','takeoff','twist'].includes(name)
  const w=tall?324:wide?692:496,h=tall?936:wide?459:664,columns=tall?8:4
  canvas.width=w*columns;canvas.height=h*8/columns
  const c=canvas.getContext('2d',{alpha:false})
  for(const [i,angle] of angles.entries())
    c.drawImage(view.draw(name,angle,w,h),i%columns*w,Math.floor(i/columns)*h)
  return canvas
}

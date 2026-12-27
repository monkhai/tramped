import * as T from 'three'
import {performanceAthlete,lighting} from './athlete.js'
import {angles,names,setStill} from './stills.js'
export {names}

const deg=Math.PI/180
export async function turntable(canvas,exporting=false,athlete){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting})
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,20)
  scene.background=new T.Color(0xfcf3ea)
  const aim=lighting(scene,renderer,exporting)
  const rig=await performanceAthlete(athlete,{renderer,camera,scene})
  renderer.shadowMap.autoUpdate=false
  const pivot=new T.Group()
  scene.add(pivot)
  pivot.add(rig.root)
  const bounds=new T.Box3(),center=new T.Vector3(),size=new T.Vector3(),look=new T.Vector3()
  let current,diameter
  function pose(name){
    if(name===current)return
    setStill(pivot,rig,name)
    bounds.setFromObject(pivot,true)
    bounds.getCenter(center)
    bounds.getSize(size)
    diameter=0
    const v=new T.Vector3()
    pivot.traverse(m=>{
      if(!m.isMesh)return
      const p=m.geometry.attributes.position
      for(let i=0;i<p.count;i++){
        v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).sub(center)
        diameter=Math.max(diameter,v.x*v.x+v.z*v.z)
      }
    })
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
    renderer.render(scene,camera)
    return canvas
  }
  return {draw,relativeHeight:aspect=>size.y/(Math.max(size.y,diameter/aspect)*1.108)}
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

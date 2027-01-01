import {MathUtils} from 'three'
import {nearest} from './artwork.js'

export function cameraControls(area,update){
  const view={angle:45,tilt:0,zoom:1,panX:0,panY:0}
  const points=new Map()
  const clamp=MathUtils.clamp
  function zoom(value){
    view.zoom=clamp(value,.55,4)
    update()
  }
  function snap(angle=nearest(view.angle)){
    view.angle=(angle+360)%360
    view.tilt=0
    update()
  }
  function reset(){
    Object.assign(view,{zoom:1,panX:0,panY:0})
    snap()
  }
  area.addEventListener('dblclick',e=>{
    if(e.target===area||e.target.tagName==='CANVAS')reset()
  })
  area.addEventListener('wheel',e=>{
    if(e.target.tagName!=='CANVAS')return
    e.preventDefault()
    zoom(view.zoom*Math.exp(-clamp(e.deltaY,-100,100)*.0028))
  },{passive:false})

  area.addEventListener('pointerdown',e=>{
    if(e.target.tagName!=='CANVAS'||e.button!==0)return
    area.setPointerCapture(e.pointerId)
    area.classList.add('active')
    points.set(e.pointerId,e)
  })
  area.addEventListener('pointermove',e=>{
    const last=points.get(e.pointerId)
    if(!last)return
    const other=[...points.values()].find(p=>p.pointerId!==e.pointerId)
    const width=area.firstElementChild.clientWidth,height=area.firstElementChild.clientHeight
    const dx=(e.clientX-last.clientX)/width,dy=(e.clientY-last.clientY)/height
    if(other||e.shiftKey){
      const gain=other ? .5 : 1
      view.panX=clamp(view.panX+gain*dx,-1,1)
      view.panY=clamp(view.panY+gain*dy,-1,1)
      if(other){
        const distance=p=>Math.max(1,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY))
        view.zoom=clamp(view.zoom*distance(e)/distance(last),.55,4)
      }
    }else{
      view.angle=(view.angle-260*dx+360)%360
      view.tilt=clamp(view.tilt+135*dy,-72,72)
    }
    points.set(e.pointerId,e)
    update()
  })
  area.addEventListener('lostpointercapture',e=>{
    points.delete(e.pointerId)
    if(!points.size)area.classList.remove('active')
  })
  return {view,zoom,reset,snap}
}

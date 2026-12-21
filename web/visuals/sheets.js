import {turntable,sheet,names} from './turntable.js'
let view
window.renderStudy={
  async start(){
    view=await turntable(document.createElement('canvas'),true)
    return Object.keys(names)
  },
  bearing(name,angle,w,h){
    const frame=view.draw(name,angle,w,h)
    return frame.toDataURL('image/png').split(',')[1]
  },
  draw(name){
    const c=sheet(view,name)
    return {info:[c.width,c.height],pixels:c.toDataURL('image/png').split(',')[1]}
  }
}

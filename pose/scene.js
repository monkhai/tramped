import {renderSheet, shot} from './turnaround.js'
import {stance} from './stance.js'
import {attachFace} from './face.js'
import * as T from 'three'
import {createAthlete} from './athlete.js'
import {createDrag} from './drag.js'
import {limits,groups} from './poses.js'

const viewAngles = {side:0, three:Math.PI/4, front:Math.PI/2}
const labels = {
  lumbar:'Pelvis', middle:'Lower back', chest:'Mid back', shoulder:'Upper back', head:'Head',
  elbow:'Shoulders', wrist:'Elbows', hand:'Wrists', knee:'Hips', ankle:'Knees', toe:'Ankles'
}
export const angles = {lumbar:'lean',middle:'lumbar',chest:'middle',shoulder:'chest',head:'neck',elbow:'shoulder',wrist:'elbow',hand:'wrist',knee:'hip',ankle:'knee',toe:'ankle'}
const fields=Object.fromEntries(groups.flatMap(([, ,rows])=>rows.map(row=>[row[1],row])))
const clamp = T.MathUtils.clamp

export function studio({getPose, change, finish, highlight, message, chooseMode, motion}) {
  const viewport = document.querySelector('#viewport'), layer=document.querySelector('#handles')
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1,1,1,-1,.1,20)
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'})
  renderer.setPixelRatio(motion?Math.min(1.6,window.devicePixelRatio||1):Math.min(2,Math.max(1.5,window.devicePixelRatio||1)))
  viewport.appendChild(renderer.domElement)
  const rig = createAthlete()
  scene.add(rig.root)
  attachFace(rig.joints.neck)
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const sky=new T.HemisphereLight(0xfffbf6,0xffe9e3,2.31)
  const key=new T.DirectionalLight(0xfff8f3,1.31)
  key.position.set(3.6,5,4)
  key.castShadow=true
  key.shadow.mapSize.setScalar(motion?1024:2048)
  Object.assign(key.shadow.camera,{left:-1.45,right:1.45,top:1.45,bottom:-1.45,near:.1,far:12})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias=.003
  key.shadow.bias=-.00016
  key.shadow.intensity=.51
  const rim=new T.DirectionalLight(0xfff8ed,1.24)
  rim.position.set(-3,3.7,-2.7)
  const fill=new T.DirectionalLight(0xf4f5ff,.41)
  fill.position.set(3,1,-3)
  scene.add(sky,key,rim,fill)
  // Shadow at the lowest point is a visual scale cue, not a contact solver.
  const shadow=document.createElement('div')
  shadow.className='shadow'
  viewport.prepend(shadow)

  // Per-foot diffuse contact shadows for the standing turntable only.
  const contacts=rig.sides.map(({ankle})=>{
    const el=document.createElement('div')
    el.className='shadow'
    viewport.prepend(el)
    return {el,ankle}
  })
  let width=0,height=0,yaw=0,pitch=0,span=2,zoom=1,active=null,queued=0
  let modelView=null, applied=null
  function apply(){
    const p=modelView?stance:getPose()
    if(p!==applied){rig.applyPose(p);applied=p;motion?.track(rig,camera,target)}
  }
  const target=new T.Vector3(), v=new T.Vector3()
  const canvas=renderer.domElement
  const handles={}
  let mode=1
  function field(k){return fields[angles[k]][mode]}
  const guide = document.createElementNS('http://www.w3.org/2000/svg','svg')
  guide.classList.add('spine-guide')
  guide.innerHTML = '<polyline fill="none" stroke="#131f30" stroke-width="3" opacity=".24"/><polyline fill="none" stroke="#fff9" stroke-width="1.5"/><circle r="4.5" fill="#182131" stroke="white" stroke-width="1.8"/>'
  const [line,trace,anchor]=guide.children
  layer.append(guide)
  const joints=Object.entries(rig.joints)
  function project(p) {
    if(p){rig.applyPose(p,true);applied=null;motion?.track(rig,camera,target)}
    const points={}
    for(const [id,joint] of joints) {
      v.setFromMatrixPosition(joint.matrixWorld).project(camera)
      points[id]={x:(v.x+1)*width/2,y:(1-v.y)*height/2}
    }
    return points
  }
  function updateCamera() {
    if(!height)return
    const h=span/(2*zoom), w=h*width/height
    Object.assign(camera,{left:-w,right:w,top:h,bottom:-h})
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
      .multiplyScalar(5).add(target)
    camera.lookAt(target)
    motion?.track(rig,camera,target)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    modelView?.match(zoom*height/span,height)
    for (const btn of document.querySelectorAll('[data-view]')) {
      const angle = viewAngles[btn.dataset.view]
      btn.setAttribute('aria-pressed', Math.abs(Math.cos(yaw-angle)-1)<.0001 && Math.abs(pitch)<.01)
    }
    schedule()
  }
  function fit() {
    if(!height)return
    apply()
    if(motion){
      target.set(0,0,0)
      span=motion.span(width,height)
      zoom=1
      updateCamera()
      return
    }
    if(modelView){
      const {frame}=modelView
      target.set(frame.x,frame.y,0)
      const margin=Math.min(142,height*.225)
      span=Math.max(frame.height*height/(height-margin),frame.width*height/(.93*width))
      zoom=1
      updateCamera()
      return
    }
    const box = new T.Box3().setFromObject(rig.root,true)
    const size=box.getSize(v)
    box.getCenter(target)
    const usableY=Math.max(.4,1-(height<420?118:178)/height)
    const usableX=Math.max(.5,1-100/width)
    const horizontal=Math.hypot(size.x,size.z)
    span=Math.max(size.y/Math.min(.76,usableY),horizontal*height/(width*usableX),1.08)
    zoom=1
    updateCamera()
  }
  function draw() {
    queued=0
    if(!width||!height)return
    if(motion?.previews({renderer,scene,camera,rig,target,schedule}))applied=null
    apply()
    const positions=project()
    for(const [k,button] of Object.entries(handles)) {
      const {x,y}=positions[k]
      button.style.transform='translate('+x+'px,'+y+'px)'
    }
    const points=['hip','lumbar','middle','chest','neck'].map(k=>positions[k].x+','+positions[k].y).join(' ')
    line.setAttribute('points',points)
    trace.setAttribute('points',points)
    anchor.setAttribute('cx',positions.hip.x)
    anchor.setAttribute('cy',positions.hip.y)
    const ps=Object.values(positions)
    const bottom=Math.max(...ps.map(a=>a.y))
    const x=(Math.min(...ps.map(a=>a.x))+Math.max(...ps.map(a=>a.x)))/2
    const sw=clamp(height*zoom/span*.78,90,width*.55)
    shadow.style.cssText='left:'+x+'px;top:'+(bottom+18)+'px;width:'+sw+'px'
    for(const {el,ankle} of contacts){
      el.hidden=!modelView||pitch<-.16
      if(el.hidden)continue
      const unit=height*zoom/span
      v.set(.078,-.073,0).applyMatrix4(ankle.matrixWorld).project(camera)
      const px=(1+v.x)*width/2, py=(1-v.y)*height/2
      const radius=.2+.16*Math.abs(Math.cos(yaw))
      el.style.cssText='left:'+px+'px;top:'+py+'px;width:'+unit*radius+'px;height:'+unit*.044+'px;background:radial-gradient(ellipse,#4a2d1d9e,transparent 69%)'
    }
    if(modelView){
      const unit=height*zoom/span
      v.set(0,-.95,0).project(camera)
      const floor=(1-v.y)*height/2
      shadow.style.cssText='left:'+(1+v.x)*width/2+'px;top:'+floor+'px;width:'+unit*.78+'px;height:'+unit*.099+'px;background:radial-gradient(ellipse,#67453072,transparent 70%)'
    }
    renderer.render(scene,camera)
  }
  function schedule(){
    if(!queued)queued=requestAnimationFrame(draw)
  }
  function stopDrag() {
    if(!active)return
    active.button.classList.remove('dragging')
    layer.classList.remove('moving')
    highlight('')
    finish()
    active=null
  }
  for(const [k,label] of Object.entries(labels)){
    if(!rig.joints[k])continue
    const b=document.createElement('button')
    b.setAttribute('aria-label',label)
    b.dataset.joint=k
    b.className='handle'
    b.tabIndex=-1
    handles[k]=b
    layer.append(b)
    b.onpointerenter=()=>{if(!active)highlight(field(k))}
    b.onpointerleave=()=>{if(!active)highlight('')}
    b.onpointerdown=e=>{
      if(active||e.button!==0)return
      motion?.pause()
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      const center=b.getBoundingClientRect(), box=viewport.getBoundingClientRect()
      const frontal=Math.abs(Math.sin(yaw))>.94
      const limb=['elbow','wrist','hand','knee','ankle','toe'].includes(k)
      if(mode===1&&frontal&&limb)chooseMode(2)
      const pose=getPose(), param=field(k)
      const direct=(x,y)=>{
        const sign=limb?-1:1
        const dx=x-(center.x+center.width/2-box.x)
        const dy=y-(center.y+center.height/2-box.y)
        const delta=mode===3?dx*.55:sign*(dx-dy*.22)*.35
        return {...pose,[param]:clamp(pose[param]+delta,...limits[param])}
      }
      const solve=mode===3||mode===2&&(!limb||Math.abs(Math.sin(yaw))<.2)
        ? direct
        : createDrag({key:k,pose,project,limits,frontal:mode===2})
      active={button:b,solve,dx:center.x+center.width/2-e.clientX-box.x,dy:center.y+center.height/2-e.clientY-box.y}
      layer.classList.add('moving')
      b.classList.add('dragging')
      highlight(field(k))
    }
    b.onpointermove=e=>{
      if(!active||active.button!==b||!b.hasPointerCapture(e.pointerId))return
      const next=active.solve(e.clientX+active.dx,e.clientY+active.dy)
      for(const a in next)next[a]=Math.round(next[a]*10)/10
      change(next)
      schedule()
    }
    b.onlostpointercapture=b.onpointercancel=b.onpointerup=stopDrag
  }

  function turn(name) {
    if(name==='side'&&mode===2)chooseMode(1)
    yaw=viewAngles[name]
    pitch=0
    fit()
  }
  function scale(factor) {
    zoom=clamp(zoom*factor,.28,4)
    updateCamera()
  }
  function pan(dx,dy) {
    const unit=span/zoom/height
    target.addScaledVector(v.setFromMatrixColumn(camera.matrixWorld,0),-dx*unit)
    target.addScaledVector(v.setFromMatrixColumn(camera.matrixWorld,1),dy*unit)
    updateCamera()
  }
  const pointers=new Map()
  const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
  viewport.onpointerdown=e=>{
    if(active)return
    viewport.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
  }
  viewport.oncontextmenu=e=>e.preventDefault()
  viewport.onpointermove=e=>{
    const p=pointers.get(e.pointerId)
    if(!p||active)return
    const dx=e.clientX-p.x,dy=e.clientY-p.y
    const pinch=pointers.size===2&&distance()
    p.x=e.clientX;p.y=e.clientY
    if(pinch){scale(distance()/pinch);pan(dx/2,dy/2)}
    else if(e.shiftKey||(e.buttons&6)){pan(dx,dy)}
    else{
      yaw-=dx*.009
      pitch=clamp(pitch+dy*.009,-1.42,1.42)
      updateCamera()
    }
  }
  viewport.onpointerup=viewport.onpointercancel=viewport.onlostpointercapture=e=>pointers.delete(e.pointerId)
  viewport.addEventListener('wheel',e=>{
    e.preventDefault()
    if(!active)scale(Math.exp(-clamp(e.deltaY*(e.deltaMode?14:1),-100,100)*(e.ctrlKey?.014:.0025)))
  },{passive:false})
  canvas.ondblclick=fit
  const toggle=()=>{
    layer.hidden=!layer.hidden
    document.querySelector('#joints').setAttribute('aria-pressed',!layer.hidden)
  }
  document.querySelector('#joints').onclick=toggle
  document.querySelector('#fit').onclick=fit
  document.querySelector('#plus').onclick=()=>scale(1.18)
  document.querySelector('#minus').onclick=()=>scale(1/1.18)
  for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>turn(b.dataset.view)
  const resize=()=>{
    width=viewport.clientWidth;height=viewport.clientHeight
    renderer.setSize(width,height,false)
    fit()
  }
  new ResizeObserver(resize).observe(viewport)
  canvas.addEventListener('webglcontextlost',()=>message('3D paused. Waiting for graphics to recover.'))
  canvas.addEventListener('webglcontextrestored',schedule)
  resize()
  return {schedule,fit,toggle,stopDrag,
    renderCard(){
      apply()
      try {return renderSheet(renderer,scene,rig)}
      finally {draw()}
    },
    dress(kit){rig.dress(kit);schedule()},
    preview(opts){
      stopDrag()
      modelView=opts
      viewport.setAttribute('aria-label',opts?'Live 3D model. Drag to orbit. Scroll to zoom.':'Drag a joint to pose. Drag empty space to turn. Scroll to zoom.')
      yaw=opts?.yaw??0
      pitch=opts?shot.pitch:0
      resize()
    },
    setMode(n){
      mode=n
      if(n===2&&Math.abs(Math.sin(yaw))<.2)turn('front')
      if(n===1&&Math.abs(Math.sin(yaw))>.94)turn('side')
      if(n===3&&Math.abs(Math.sin(yaw))<.2)turn('three')
    },
    mark(k){for(const [id,b] of Object.entries(handles))b.classList.toggle('highlight',field(id)===k)}
  }
}

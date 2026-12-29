import * as T from 'three'
import {createAthlete} from '../../pose/athlete.js'
import {attachFace} from '../../pose/face.js'
import {moveArms,rad} from './body.js'
import {phase} from './experiments.js'

const ring=109
const cameraAngle=Math.atan2(4,9)
const screenX=(p,view)=>view==='side'?p.x:p.x*Math.cos(cameraAngle)-p.z*Math.sin(cameraAngle)
function dial(){
  const ticks=[]
  for(let i=0;i<60;i++){
    ticks.push('<line x1="0" y1="-109" x2="0" y2="'+(i%5?-106:-102)+'" transform="rotate('+6*i+')"/>')
  }
  return `<svg class="dial" viewBox="-120 -120 240 240" aria-hidden="true">
    <path class="axis" d="M-109 0H109M0 -109V109"/>
    <circle class="orbit" r="109"/>${ticks.join('')}
    <circle class="sweep" transform="rotate(-90)" r="109" pathLength="360"/>
    <circle class="dot" r="3.3" cy="-109"/>
  </svg>`
}

function webgl(canvas,context){
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true})
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,30)
  const scene=new T.Scene()
  scene.add(new T.HemisphereLight(0xfffdf8,0xc1d3e2,1.85))
  function sun(x,y,z,color,intensity){
    const light=new T.DirectionalLight(color,intensity)
    light.position.set(x,y,z)
    scene.add(light)
  }
  sun(4,6,4,0xfff4e1,2.05)
  sun(-3,1,4,0xe1efff,.8)
  sun(2,2,-4,0xe4f3ff,2.55)
  const actors=[0,1].map(i=>{
    const rig=createAthlete({arms:moveArms})
    attachFace(rig.joints.neck)
    rig.dress({pattern:'sweep',body:'#172f45',accent:i?'#ed6528':'#069296',binding:i?'#c54412':'#006f72'})
    const pivot=new T.Group()
    pivot.add(rig.root)
    scene.add(pivot)
    return {rig,pivot}
  })
  return (samples,view,w,h,cy,scale,dpr)=>{
    if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){
      renderer.setPixelRatio(dpr)
      renderer.setSize(w,h,false)
    }
    camera.position.set(view==='side'?0:4,0,9)
    camera.lookAt(0,0,0)
    camera.left=-w/(4*scale)
    camera.right=-camera.left
    camera.top=cy/scale
    camera.bottom=(cy-h)/scale
    camera.updateProjectionMatrix()
    renderer.setScissorTest(false)
    renderer.clear()
    renderer.setScissorTest(true)
    samples.forEach(({q,shape},i)=>{
      actors.forEach(({pivot},j)=>{pivot.visible=i===j})
      const {rig,pivot}=actors[i]
      // Skinning gets the same local pose as the mass calculation. Put the
      // measured centre, rather than the hip hinge, on the dial origin.
      const key=JSON.stringify(shape.pose)
      if(actors[i].key!==key){
        pivot.quaternion.identity()
        pivot.updateMatrixWorld()
        rig.root.position.set(0,0,0)
        rig.applyPose(shape.pose)
        rig.root.position.copy(shape.center).negate()
        actors[i].key=key
      }
      pivot.quaternion.copy(q)
      renderer.setScissor(i*w/2,0,w/2,h)
      renderer.setViewport(i*w/2,0,w/2,h)
      renderer.render(scene,camera)
    })
  }
}

// A projected joint view for browsers without WebGL. The model and traces
// are identical, including the position of each arm in the twist.
function skeleton(canvas) {
  const ctx=canvas.getContext('2d')
  const rig=createAthlete({contactsOnly:true,arms:moveArms})
  return (samples,view,w,h,cy,scale,dpr)=>{
    canvas.width=w*dpr
    canvas.height=h*dpr
    ctx.scale(dpr,dpr)
    samples.forEach(({q,shape},i)=>{
      rig.applyPose(shape.pose,true)
      const toView=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),view==='side'?0:-cameraAngle)
      const joint=n=>new T.Vector3().setFromMatrixPosition(n.matrixWorld)
        .sub(shape.center).applyQuaternion(q).applyQuaternion(toView)
      ctx.save()
      ctx.translate(w*(.25+.5*i),cy)
      ctx.scale(scale,-scale)
      const parts=[]
      const line=(a,b,width,colour)=>{
        const u=joint(a),v=joint(b)
        parts.push({u,v,width,colour,z:(u.z+v.z)/2})
      }
      const {hip,lumbar,middle,chest,neck,head}=rig.joints
      const kit=i?'#bf481d':'#047779'
      line(hip,lumbar,.24,kit);line(lumbar,middle,.22,kit)
      line(middle,chest,.235,kit);line(chest,neck,.26,kit)
      line(neck,head,.14,'#ab6a4d')
      for(const s of rig.sides){
        line(s.thigh,s.knee,.16,'#263d50');line(s.knee,s.ankle,.1,'#344d60')
        line(s.ankle,s.toe,.07,'#7892a0');line(s.shoulder,s.elbow,.093,'#ab6a4d')
        line(s.elbow,s.wrist,.079,'#c88461');line(s.wrist,s.hand,.062,'#d99571')
      }
      ctx.lineCap='round'
      for(const {u,v,width,colour} of parts.sort((a,b)=>a.z-b.z)){
        ctx.beginPath()
        ctx.moveTo(u.x,u.y)
        ctx.lineTo(v.x,v.y)
        ctx.lineWidth=width
        ctx.strokeStyle=colour
        ctx.stroke()
      }
      ctx.restore()
    })
  }
}

function readout(element,sample){
  const num=(x,n=0)=>Number(x.toFixed(n))===0?(0).toFixed(n):x.toFixed(n)
  const values=[num(sample.rate)+'°/s', num(sample.flip/360,2), num(sample.twist,2)]
  element.querySelectorAll('strong').forEach((el,j)=>el.textContent=values[j])
}

export function viewer(stage,actors,readings,canvas) {
  for(const id of ['A','B']){
    actors.insertAdjacentHTML('beforeend',`<div class="actor">
      <div class="caption"><span class="tag ${id.toLowerCase()}">${id}</span>
      <span class="label"></span><span class="current"></span></div>
      ${dial()}<span class="trunk" hidden aria-hidden="true"></span>
      <span class="centre" title="Centre of mass" aria-hidden="true"></span><canvas class="ground" aria-hidden="true"></canvas></div>`)
    readings.insertAdjacentHTML('beforeend',`<div class="reading" aria-label="Attempt ${id}">
      <div><small>Flip speed</small><strong></strong></div><div><small>Flips</small><strong></strong></div>
      <div><small>Twists</small><strong></strong></div></div>`)
  }
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true})
  const render=context?webgl(canvas,context):skeleton(canvas)
  const panels=[...actors.children].map(el=>({
    arc:el.querySelector('.sweep'),dot:el.querySelector('.dot'),
    current:el.querySelector('.current'),ground:el.querySelector('.ground'),trunk:el.querySelector('.trunk')
  }))
  return (runs,samples,time,view,showTrunk)=>{
    const w=stage.clientWidth,h=stage.clientHeight
    const dpr=Math.min(2,window.devicePixelRatio||1)
    const padding=parseFloat(getComputedStyle(actors.firstElementChild).paddingTop)
    const cy=(h+padding)/2
    const scale=Math.min((h-padding)*.94,w*.475)/2.65
    samples.forEach((sample,i)=>{
      const {arc,dot,current,ground,trunk}=panels[i]
      const deg=sample.flip%360
      dot.setAttribute('cx',ring*Math.sin(deg*rad))
      dot.setAttribute('cy',-ring*Math.cos(deg*rad))
      arc.setAttribute('stroke-dasharray',Math.abs(deg)+' 360')
      arc.setAttribute('transform','rotate(-90) scale(1 '+Math.sign(deg||1)+')')
      current.textContent=phase(runs[i],time)
      readout(readings.children[i],sample)
      trunk.hidden=!showTrunk
      if(showTrunk){
        const hip=sample.shape.hip.clone().applyQuaternion(sample.q)
        const dx=screenX(sample.torso,view),dy=-sample.torso.y
        trunk.style.left=w/4+screenX(hip,view)*scale+'px'
        trunk.style.top=cy-hip.y*scale+'px'
        trunk.style.width=Math.hypot(dx,dy)*scale+'px'
        trunk.style.transform='rotate('+Math.atan2(dy,dx)+'rad)'
      }
      ground.width=w/2*dpr
      ground.height=h*dpr
      const y=cy+sample.center.y*scale
      if(y>h+6)return
      const ctx=ground.getContext('2d')
      ctx.scale(dpr,dpr)
      const foot=w/4+(sample.arm?screenX(sample.arm,view):0)*scale
      const d=sample.depth*scale
      ctx.fillStyle='#d4dfe699'
      ctx.beginPath()
      ctx.moveTo(0,y);ctx.quadraticCurveTo(foot*.7,y+d,foot,y+d)
      ctx.quadraticCurveTo(.3*w/2+foot*.7,y+d,w/2,y)
      ctx.strokeStyle='#7b909c';ctx.lineWidth=2.5;ctx.stroke()
      ctx.lineTo(w/2,h);ctx.lineTo(0,h);ctx.fill()
    })
    render(samples,view,w,h,cy,scale,dpr)
  }
}

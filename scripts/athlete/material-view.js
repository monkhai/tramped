// One lens and one camera path in metres for both versions. Each half
// renders its own geometry and surface shaders, including during a move.
import * as T from 'three'
import {performanceAthlete as earlier} from 'earlier-athlete'
import {performanceAthlete as current,lighting} from '../../studies/physics/visuals/athlete.js'
import {names,setStill} from '../../studies/physics/visuals/stills.js'
import {fittedPose} from '../../studies/physics/visuals/positions.js'
import {poses,Flight} from '../../studies/physics/flight.js'
import {makeClip,sample} from '../../transition/motion.js'

const shots=[
  // pose, focus, start and end bearing, frame height, centre X and Y
  ['standing','Shoulders and jersey',28,110,.608,.010,.331],
  ['twist','Arm pull',84,5,.664,.041,.331],
  ['standing','Trouser drape',24,104,.695,.010,-.136,-.639],
  ['puck','Bent knees',-24,57,.819,.189,-.067],
  ['pike','Hip folds',44,-9,.895,.481,.089],
  ['pike-tuck','Knee flexion',-9,6,.895,.481,.089],
  ['tuck','Shin grip',6,86,.657,.058,.256],
  ['tuck-straight','Grip release',86,32,.657,.058,.256]
]
const length=90
const width=1080,height=748,header=112
const canvas=()=>document.createElement('canvas')
const out=canvas()
out.width=width;out.height=header+2*height
const c=out.getContext('2d',{alpha:false})
const ink='#172941',pale='#fcf3ea',clay='#ef792e'
let views

function label(text,x,y,size,colour,align='left',weight=600){
  c.fillStyle=colour
  c.font=weight+' '+size+'px Arial, sans-serif'
  c.textAlign=align
  c.fillText(text,x,y)
}
async function studio(create){
  const target=canvas(),rig=await create()
  const renderer=new T.WebGLRenderer({canvas:target,antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(width,height,false)
  const scene=new T.Scene(),pivot=new T.Group()
  scene.add(pivot);pivot.add(rig.root)
  scene.background=new T.Color(pale)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,20)
  const aim=lighting(scene,renderer,true)
  renderer.shadowMap.autoUpdate=false
  let last
  return (name,pose,tilt,angle,span,look)=>{
    if(pose||last!==name){
      if(pose){
        pivot.rotation.z=0
        pivot.updateMatrixWorld(true)
        rig.applyPose(pose)
        pivot.rotation.z=tilt
        pivot.updateMatrixWorld(true)
      }else setStill(pivot,rig,name)
      renderer.shadowMap.needsUpdate=true
      aim(look)
      last=name
    }
    const a=angle*Math.PI/180,top=span*.5,right=top*width/height
    Object.assign(camera,{left:-right,right,top,bottom:-top})
    camera.position.set(4*Math.sin(a),0,4*Math.cos(a)).add(look)
    camera.lookAt(look)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    return target
  }
}

// Slow the game's own arm pull and the editor's pike-to-tuck clip for
// inspection. Follow the athlete toward the hips as the knees draw in.
const fold=makeClip('pike-tuck',poses),open=makeClip('tuck-straight',poses)
const tilt=(90-fittedPose(poses.pike).hip)*Math.PI/180
const flight=new Flight({},()=>1)
const {smoothstep:ease}=T.MathUtils

function frame(index){
  const shot=Math.floor(index/length),t=(index%length)/(length-1)
  const [name,focus,start,end,span,x,high,low=high]=shots[shot]
  const pan=.5-.5*Math.cos(t*Math.PI)
  const angle=start+(end-start)*pan
  const look=new T.Vector3(x,high+(low-high)*pan,0)
  let pose,roll=0,viewHeight=span
  if(name==='twist'){
    flight.basePose=flight.pose=poses.straight
    flight.wrapArms(ease(t,0,.65),0)
    pose=flight.pose
  }
  if(name==='pike-tuck'){
    const q=ease(t,0,1)
    pose=sample(fold,fold.frames*q)
    roll=tilt*(1-q)
    look.x-=.423*ease(q,.2,.935)
    look.y+=.122*ease(q,.53,.925)
    viewHeight+=.248*ease(q,.18,.57)-.085*ease(q,.73,1)
  }
  if(name==='tuck-straight'){
    // Give the fingers time to clear the shins before pulling back.
    const q=.42*ease(t,0,.96)+.58*ease(t,.47,1)
    pose=sample(open,open.frames*q)
    look.x+=.13*ease(q,.04,.37)-.183*ease(q,.42,.86)
    look.y-=.353*ease(q,.14,.72)
    viewHeight+=1.548*ease(q,.13,.74)
  }
  c.fillStyle=ink;c.fillRect(0,0,width,header)
  label(focus,42,69,45,pale)
  label(names[name]??(name==='pike-tuck'?'Pike to tuck':'Tuck to straight'),width-42,68,34,'#f7c19f','right')
  const step=(width-42*2+10)/shots.length
  for(let i=0;i<shots.length;i++){
    const x=42+i*step
    c.fillStyle='#506079';c.fillRect(x,94,step-10,5)
    if(i<=shot){
      c.fillStyle=clay;c.fillRect(x,94,(step-10)*(i===shot?t:1),5)
    }
  }
  for(const [k,view] of views.entries()){
    const y=header+k*height
    c.drawImage(view(name,pose,roll,angle,viewHeight,look),0,y)
    c.fillStyle=k?clay:'#a0968d';c.fillRect(42,y+41,6,32)
    label(k?'Now':'Before',63,y+69,34,k?ink:'#746961')
  }
  c.fillStyle='#decec0';c.fillRect(0,header+height-1,width,2)
  return out.toDataURL().split(',')[1]
}

window.renderStudy={
  async start(){
    views=await Promise.all([studio(earlier),studio(current)])
    return {shots:shots.length,length}
  },
  frame
}

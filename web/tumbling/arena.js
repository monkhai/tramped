import * as T from 'three'
import {createGym,bayWidth} from '../gym.js'
import {performanceAthlete,lighting} from '../visuals/athlete.js'
import {measure} from '../anatomy.js'
import {materials,shadowMap,decal} from '../dmt/materials.js'
import {smooth} from '../dmt/course.js'
import {track} from './track.js'
import {mix,plane,start} from './motion.js'

function training(){
  const scene=new T.Group()
  const gym=createGym({lane:true})
  gym.position.y=1.15
  scene.add(gym)
  for(const x of [-bayWidth,bayWidth]){
    const bay=gym.clone()
    bay.position.x=x
    scene.add(bay)
  }
  const back=gym.clone()
  back.remove(back.getObjectByName('Maple court'))
  back.rotation.y=-Math.PI/2
  back.position.set(29.1,1.15,-.8)
  scene.add(back)
  return scene
}

// All view parameters depend only on the sampled pose and runway
// position, so stepping a replay backwards gives the same shot.
function view(camera,g,mode,competing){
  const x=g.landingX??g.x
  const side=mode===1,high=mode===2,portrait=camera.aspect<.9
  const launch=smooth((x-start)/5.1)
  const finish=smooth((x-23)/4.5)
  const flight=smooth((g.airY-1.65)/1.89)
  const lead=(portrait?.45:1.01)*(1-.86*finish)
  const aim=x+(side?.22:mix(portrait?.9:2.37,lead,launch))
  // Include more of the championship floor at the start of the approach.
  const opening=competing&&!side&&!high?1-launch:0
  const azimuth=side?0:high?-.24:mix(-1.228,-.14,launch)+.31*finish+(portrait?.19:.106)*opening
  const focus=mix(.90,1.32,launch)+flight*.97-.14*finish+.32*opening
  const span=Math.max((side?4.49:mix(4.12,4.65,launch)+1.11*opening)+.95*flight-.1*finish,4.3/camera.aspect)
  const distance=side?12:high?9:mix(7.7,10.6,launch)
  const elevation=high?.86:side?.048:mix(.185,.146,launch)+.076*finish-.036*opening
  const radius=distance*Math.cos(elevation)
  camera.position.set(aim+radius*Math.sin(azimuth),focus+distance*Math.sin(elevation),radius*Math.cos(azimuth))
  camera.fov=2*Math.atan(span*(high?.64:.5)/distance)*180/Math.PI
  camera.lookAt(aim,focus,0)
  camera.updateProjectionMatrix()
}

export async function arena(canvas,arenas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,95)
  scene.background=new T.Color(0xf3e8d9)
  const athlete=performanceAthlete()
  const light=lighting(scene,renderer,false)
  let update
  function install(group,entry){
    update=track(group,materials(entry),entry)
  }
  scene.add(arenas.mount(training,install))
  const person=new T.Group(),rig=await athlete
  person.add(rig.root)
  scene.add(person)
  const shadow=decal(scene,shadowMap(),1.24,.54,0,0,0)
  function resize(){
    camera.aspect=innerWidth/innerHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(3000000/(innerWidth*innerHeight))))
    renderer.setSize(innerWidth,innerHeight,false)
  }
  resize()
  let prevW=innerWidth,prevH=innerHeight,lastPose,lastLegs,lastWrap,body
  return (g,mode=0)=>{
    if(innerWidth!==prevW||innerHeight!==prevH){
      resize()
      prevW=innerWidth
      prevH=innerHeight
    }
    const {x,pose,yaw,angle,airY:y,puckWeight:wrap}=g
    const legs=g.stance??g.legs
    if(legs!==lastLegs||pose!==lastPose||wrap!==lastWrap){
      person.position.set(0,0,0)
      person.rotation.set(0,0,0)
      rig.root.position.set(0,0,0)
      person.updateMatrixWorld(true)
      // The standing overhead preset pronates both arms. Undo that
      // display-only adjustment while the wrists are supporting weight,
      // so the fingers lie along the lane instead of rolling sideways.
      const weight=g.phase==='link'&&g.type!=='whip'&&!legs?
        smooth((g.t/g.duration-.17)/.17)*(1-smooth((g.t/g.duration-.65)/.14)):0
      const visible=weight?{...pose,shoulderTwist:pose.shoulderTwist+16*weight,
        elbowTwist:pose.elbowTwist+62*weight,wristTwist:pose.wristTwist+12*weight}:pose
      rig.applyPose(visible,false,wrap,legs)
      body=measure(rig,'center')
      lastPose=pose
      lastLegs=legs
      lastWrap=wrap
    }
    if(!g.stance)rig.root.position.copy(body.center).negate()
    person.rotation.set(0,yaw,angle,'ZYX')
    person.position.set(g.stance?.hipX??x,g.stance?.hipY??y,0)
    update(g)
    const sx=g.phase==='landed'?g.matX:g.support?g.contactX:x
    const height=plane(sx)-(g.matDent||g.dent)
    shadow.position.set(sx,height+.007,0)
    const lift=Math.max(0,y-height-1)
    shadow.material.opacity=(g.support?.64:.41)/(1+lift*2)
    shadow.scale.setScalar(.87+.52*lift)
    light(person.position)
    view(camera,g,mode,arenas.competing)
    renderer.render(scene,camera)
  }
}

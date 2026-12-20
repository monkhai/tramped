import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {createGym} from '../gym.js'
import {createAthlete} from '../../pose/athlete.js'
import {attachFace} from '../../pose/face.js'
import {loadDetail} from '../../pose/textile.js'
import card from '../../design/concepts/character-card.png'
import {measure} from '../anatomy.js'
import {poses,standing} from '../flight.js'
import {start,lip,joint,end,bed,clamp} from './pass.js'

export async function arena(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,50)
  const gym=createGym()
  gym.position.y=1.15
  const sun=new T.DirectionalLight(0xfff5e7,1.65)
  sun.position.set(2,10,3)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,1024)
  Object.assign(sun.shadow.camera,{left:-10,right:10,top:7,bottom:-7,near:.5,far:26})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.006
  sun.shadow.intensity=.55
  scene.background=new T.Color(0xf3e8d9)
  const person=new T.Group(),rig=createAthlete()
  attachFace(rig.joints.neck)
  person.add(rig.root)
  scene.add(gym,sun,new T.HemisphereLight(0xfffbf7,0xffe6d7,2.35),person)
  await loadDetail(card,()=>{})
  const blue=0x235aa4,red=0xeb483b,navy=0x1a3766,mint=0x33d7ab,white=0xfff6e3
  function mesh(geo,color){
    const obj=new T.Mesh(geo,new T.MeshStandardMaterial({color,roughness:.76}))
    obj.receiveShadow=true
    scene.add(obj)
    return obj
  }
  function box(x,y,z,w,h,d,c,r=0){
    const obj=mesh(r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),c)
    obj.position.set(x,y,z)
    return obj
  }
  function rail(a,b,z,h,d,c,r=.01){
    const [x,y]=a,[u,v]=b
    const obj=box((x+u)/2,(y+v)/2,z,Math.hypot(u-x,v-y),h,d,c,r)
    obj.rotation.z=Math.atan2(v-y,u-x)
  }
  box(-6.5,.012,0,8,.024,1.42,blue)
  box(-3.70,.027,0,2.0,.005,1.4,mint)
  for(const z of [-.64,.64])box(-6.5,.032,z,8,.005,.026,white)
  for(let i=0;i<12;i++)box(-8.6+i*.5,.034,0,.026,.004,.24,white)
  // Two layers of foam and a color-blocked landing target.
  box(4.38,.095,0,6,.19,3.3,navy,.045)
  box(4.38,.24,0,6,.14,3.3,blue,.043)
  box(4.38,.312,0,3.9,.006,2.6,white)
  box(4.38,.316,0,3.82,.006,2.52,red)
  box(4.38,.32,0,1.44,.006,1.34,0xffbc42)
  for(const z of [-.87,.87]){
    for(const [a,b] of [[lip,joint],[joint,end]]){
      rail([a,bed(a)-.06],[b,bed(b)-.06],z,.13,.29,red,.033)
      rail([a,bed(a)-.158],[b,bed(b)-.158],z,.062,.084,0x9ba6af)
      for(const x of [a+.13,b-.13]){
        const f=x+Math.sign((a+b)/2-x)*.31
        rail([x,bed(x)-.16],[f,.04],z,.048,.055,0x8996a1)
        box(f,.029,z,.26,.058,.11,navy,.015)
      }
    }
    for(let i=0;i<48;i++){
      const x=lip+.04+i*.078
      box(x,bed(x)-.026,z*.8,.028,.032,.18,0xbfc4c4)
    }
  }
  for(const x of [lip,end])box(x,bed(x)-.044,0,.13,.123,1.55,red,.026)
  const fabric=mesh(new T.PlaneGeometry(end-lip,1.26,96,18),white)
  fabric.material.side=T.DoubleSide
  const pos=fabric.geometry.attributes.position
  const colors=[]
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)+(lip+end)/2,z=pos.getY(i)
    pos.setXYZ(i,x,bed(x),z)
    const stripe=Math.abs(x-joint)<.104||Math.abs(x-lip)<.18||Math.abs(x-end)<.18
    const mark=Math.abs(z)<.025||Math.abs(z)>.54
    colors.push(...new T.Color(stripe?red:mark?navy:white).toArray())
  }
  fabric.geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  fabric.material.vertexColors=true
  function resize(){
    camera.aspect=innerWidth/innerHeight
    renderer.setSize(innerWidth,innerHeight,false)
    camera.updateProjectionMatrix()
  }
  resize()
  addEventListener('resize',resize)
  const pose={...standing}
  let cx=-5.55,cy=1.74
  return (g,dt)=>{
    const {x,y,t,phase}=g
    const running=phase==='run',fail=phase==='result'&&!g.ok
    const cycle=(x-start)*2.92
    const w=running?Math.min(1,t*4):phase==='hurdle'?Math.max(0,1-t*3):0
    const stride={swing:Math.sin(cycle),recover:-Math.cos(cycle),weight:w}
    const squash=phase==='bed'?g.depth/.32:phase==='result'&&g.ok?.4+.6*Math.exp(-t*6):0
    let target=standing
    if(running)target={...standing,hip:23,knee:31,lean:11,elbow:77,shoulder:-12,ankle:17}
    if(phase==='hurdle')target={...poses.takeoff,hip:18,knee:20}
    if(phase==='flight')target=poses[g.shape]
    if(phase==='bed'||phase==='result')target={...standing,hip:37*squash,knee:62*squash,shoulder:phase==='bed'?155-76*squash:68}
    if(fail)target={...standing,knee:34,hip:20,elbow:30,shoulder:44}
    for(const key in pose)pose[key]+=((target[key]??0)-pose[key])*(phase==='ready'?1:1-Math.exp(-dt*21))
    person.position.set(0,0,0)
    person.rotation.set(0,0,0)
    rig.root.position.set(0,0,0)
    person.updateMatrixWorld(true)
    rig.applyPose(pose,false,g.yaw<g.twist?.8:0,stride)
    const body=measure(rig)
    rig.root.position.copy(body.center).negate()
    const fall=fail?clamp(t*3,0,1):0
    const angle=g.angle+(Math.round((g.angle+90)/180)*180-90-g.angle)*fall
    person.rotation.set(0,g.yaw*Math.PI/180,angle*Math.PI/180,'ZYX')
    const air=phase==='flight'?clamp((y-(g.leg==='Dismount'?.31:.82))*2,0,1):0
    const height=T.MathUtils.lerp(body.center.y-body.minY,1,air)
    person.position.set(x,y+.024+height*(1-fall)+fall*.185,0)
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i),z=pos.getZ(i)
      pos.setY(i,bed(u)-g.depth*Math.exp(-((u-x)**2)*3)*(1-(z/.63)**2))
    }
    pos.needsUpdate=true
    fabric.geometry.computeVertexNormals()
    const follow=phase==='ready'?1:1-Math.exp(-dt*6)
    cx+=(clamp(x+1.35,-5.55,4.15)-cx)*follow
    cy+=(1.74+clamp((y-.3)*.83,0,2.55)-cy)*follow
    camera.position.set(cx,cy+2.05,Math.max(10.8,12/camera.aspect))
    camera.lookAt(cx,cy,0)
    renderer.render(scene,camera)
  }
}

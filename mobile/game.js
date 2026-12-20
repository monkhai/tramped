import {useNativeBed} from './native-bed.js'
if(globalThis.arenaStep)useNativeBed()
import {stage} from '../studies/physics/scene'
import {bodyMeter,poses} from '../studies/physics/flight'
import {SpringFlight,springDefaults,maxStats} from '../studies/physics/spring-flight'
import {session} from '../transition/session'
import {Score} from '../studies/physics/score'
import {advanceSession,inputClock} from '../studies/physics/input-clock'
import {Matrix4} from 'three'

const game=new SpringFlight({...springDefaults,...maxStats,unload:true,recover:true,progressive:true},bodyMeter(),session(poses,__CLIPS__).clips)
const run={game,board:new Score({minutes:0,storage:null}),started:true,elapsed:0}
const clock=inputClock(dt=>advanceSession(run,dt),()=>game)
game.press('Space')
const codes=['ArrowLeft','ArrowRight','ArrowUp','KeyD','KeyS','KeyF',null,'reset','pause','resume']
const inputs=globalThis.inputs=new Float64Array(1+128*2)
function control(code,on,time){
  if(code==='pause'){game.clearKeys();clock.reset();return}
  if(code==='resume'){clock.reset();game.press('Space');return}
  if(!code)return
  if(code==='reset'){
    if(on&&game.phase==='miss'){
      game.reset();run.board.recenter();clock.reset()
      game.press('Space')
    }
    return
  }
  if(game.phase==='miss')return
  if(!on){clock.release(game,code,time);return}
  clock.at(time,true)
  if(game.phase!=='miss')game.press(code)
}

const meshes=[],vp=new Matrix4(),unit=new Float32Array(new Matrix4().elements)
function collect(m){
  if(!m.isMesh)return
  const a=m.geometry.attributes,mat=m.material,n=a.position.count
  const rgb=new Float32Array(n*3),color=mat.color
  for(let i=0;i<n;i++){
    const c=a.color
    rgb[3*i]=color.r*(c&&mat.vertexColors?c.getX(i):1)
    rgb[3*i+1]=color.g*(c&&mat.vertexColors?c.getY(i):1)
    rgb[3*i+2]=color.b*(c&&mat.vertexColors?c.getZ(i):1)
  }
  if(!a.normal)m.geometry.computeVertexNormals()
  if(a.bindPoint){
    const rest=a.bindPoint
    for(let i=0;i<n;i++){
      const x=rest.getX(i),h=rest.getY(i),z=rest.getZ(i),side=Math.abs(z)
      const cut=Math.min((x>0?.495:.54)+.06*(z/.088)**2-h,(h>.37?.128:.149)-side,(.36-rest.getW(i))*.18)
      const stripe=Math.atan2(z,x-.01)+Math.max(0,Math.min(1,(h-.145)/.34))*2.22
      const color=cut<0?[.61,.291,.147]:cut<.012||(stripe>.66&&stripe<1.29)?[.84,.14,.006]:[.014,.026,.08]
      for(let c=0;c<3;c++)rgb[3*i+c]*=color[c]
    }
  }
  const bed=mat.name?.startsWith('Cotton tape')
  const map=bed||mat.isMeshBasicMaterial?mat.map?.image:null
  const index=m.geometry.index?new Uint32Array(m.geometry.index.array):Uint32Array.from({length:n},(_,i)=>i)
  meshes.push({m,dynamic:bed||!!a.bindPoint||mat.name.includes("trousers"),pos:a.position.array,norm:a.normal.array,rgb,uv:a.uv?.array??new Float32Array(n*2),index,
    instances:m.instanceMatrix?.array??unit,world:new Float32Array(16),texture:map?.data??new Uint8Array([255,255,255,255]),
    width:map?.width??1,height:map?.height??1,mode:bed?2:mat.isMeshBasicMaterial?1:0})
}
const camera=new Float32Array(16)
const canvas={magnification:1,width:844,height:390,renderer:{render(scene,cam){
  scene.updateMatrixWorld();cam.updateMatrixWorld()
  camera.set(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).elements)
  if(!meshes.length)scene.traverseVisible(collect)
  for(const item of meshes)item.world.set(item.m.matrixWorld.elements)
}}}
const world=stage(canvas)
const hud=new Float64Array(5)
const portraitShot={span:9.5,focus:2.75,lift:1.5}
globalThis.tick=(now,aspect,magnification=1)=>{
  canvas.magnification=Math.max(1,Math.min(2,magnification))
  for(let i=0;i<inputs[0];i++){
    const command=inputs[1+2*i]
    control(codes[Math.abs(command)-1],command>0,inputs[2+2*i])
  }
  inputs[0]=0
  canvas.width=aspect*390
  clock.at(now)
  if(aspect<1){
    // Frame the full bed, leaving headroom at the apex.
    const span=Math.max(8.8,6.18/aspect)
    const rise=game.h-(span*.8-5)
    const lift=rise>.55?rise:Math.max(0,rise+.55)**2/2.2
    portraitShot.span=span
    portraitShot.focus=span*.5-1.98+lift
    world.render(game,0,1,portraitShot)
  }else world.render(game)
  const p=game.releaseTiming&&game.hand?game.charge*game.hand:game.armed||game.charge*game.hand
  const result=game.phase==='bed'?(game.pendingLanding??game.lastLanding):null
  hud[0]=game.phase==='bed'?-game.depth:game.h
  hud[1]=p;hud[2]=result?.flip??(game.angle-game.startAngle)/(2*Math.PI)
  hud[3]=result?.twist??game.twist;hud[4]=Number(game.phase==='miss')
  return hud
}
globalThis.drawList=meshes
globalThis.viewProjection=camera

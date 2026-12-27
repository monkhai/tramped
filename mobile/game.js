import {surface,lighting} from './surface.js'
import {useEngine} from '../engine/runtime.js'
import {createView,mountGym,playStage} from '../web/play-stage.js'
import {createAthlete} from '../pose/athlete.js'
import {performanceAthlete,createTrampoline,createArenaRoom} from 'arena-scene'
import {bodyMeter,poses} from '../web/flight'
import {Attempt,trampolineSettings} from '../web/ranked/rules.js'
import {controlClock} from '../web/ranked/clock.js'
import {PlayableSpring} from '../web/visuals/spring-frame'
import {session} from '../transition/session'
import {Score} from '../web/score'
import {advanceSession,inputClock} from '../web/input-clock'
import {Color,Group,Matrix4} from 'three'
import {arenaById,gym} from '../web/arenas/catalog.js'

// On restart reuse the native buffers. The comparison build runs the web bed.
if(globalThis.arenaStep)useEngine({
  step:__PACKED__?globalThis.arenaStep:null,
  bindSupport(length){
    const data=new Float64Array(length)
    return {data,run:()=>globalThis.arenaSupport(data)}
  },
  mass:__PACKED__?globalThis.arenaMass:null,
  mesh:__PACKED__?globalThis.arenaMesh:null,
  bindSoles:true
},{historySlots:32})
class MobileFlight extends PlayableSpring {
  createDynamics(options){
    return this.dynamics?.solver?.restart(options)??super.createDynamics(options)
  }
}
const meterRig=createAthlete({contactsOnly:true})
if(!__PACKED__)arenaBake.meter=meterRig
const game=new MobileFlight(trampolineSettings,bodyMeter(meterRig),session(poses,__CLIPS__).clips)
const run={game,board:new Score({minutes:0,storage:null}),started:true,elapsed:0}
let selectedArena=gym,directedBounce=false
const practiceClock=inputClock(dt=>{
  const count=game.count
  advanceSession(run,dt)
  if(directedBounce&&count<game.count&&game.powered){
    directedBounce=false
    if(selectedArena!==gym)globalThis.arenaEarn?.(selectedArena.id)
  }
},()=>game)
let clock=practiceClock,ranked
game.press('Space')
const codes=['ArrowLeft','ArrowRight','ArrowUp','KeyD','KeyS','KeyF',null,'reset','pause','resume']
const inputs=globalThis.inputs=new Float64Array(1+128*2)
// Inputs can rewrite a recent tick, even when total time hasn't advanced.
let needsPose=true,lastStep=-1,lastBuffer=0,lastAspect=0,lastZoom=0
// Only the native owner of the authenticated socket calls this, on the
// simulation worker. The JS context never sees a device key or access token.
globalThis.rankedRun=(active,now)=>{
  if(ranked)ranked.done=true
  ranked=null
  directedBounce=false
  needsPose=true
  inputs[0]=0
  game.reset()
  game.setSafetyPlatforms(!active&&selectedArena!==gym)
  practiceClock.reset()
  clock=practiceClock
  if(active){
    benchmark=false
    ranked={attempt:new Attempt('trampoline',game)}
    clock=controlClock(ranked,{
      send:frame=>globalThis.arenaRanked(JSON.stringify(frame),-1),
      progress:a=>globalThis.arenaRanked('',a.count),
      // 11 closes scoring. Only the offline practice card can display
      // this prediction. -3 signals the end of the unscored out-bounce.
      checking:()=>globalThis.arenaRanked(JSON.stringify(ranked.attempt.result),11),
      landed:()=>globalThis.arenaRanked('',-3),
      abort:()=>{ranked.done=true;globalThis.arenaRanked('',-2)}
    })
  }
  clock.press(game,'Space',now)
}
function control(code,on,time){
  needsPose=true
  if(ranked&&(ranked.attempt.result||code==='pause'||code==='resume'||code==='reset'))return
  if(code==='pause'){directedBounce=false;game.clearKeys();clock.reset();return}
  if(code==='resume'){clock.reset();game.press('Space');return}
  if(!code)return
  if(code==='reset'){
    directedBounce=false
    if(on&&game.phase==='miss'){
      game.reset();run.board.recenter();clock.reset()
      game.press('Space')
    }
    return
  }
  if(game.phase==='miss')return
  if(!on){clock.release(game,code,time);return}
  if(code==='ArrowUp'){clock.twist(game,time);return}
  clock.at(time,true)
  if(game.phase!=='miss')clock.press(game,code)
}

const meshes=[],vp=new Matrix4(),unit=new Float32Array(new Matrix4().elements)
function collect(m,items){
  if(!m.isMesh)return
  if(m.readyMesh){
    // The bed and athlete bind their final position views after creation.
    // Metal copies from those views into the next free page on each change.
    if(m.readyMesh.dynamic)m.readyMesh.pos=m.geometry.attributes.position.array
    items.push(m.readyMesh)
    return
  }
  // Keep the original triangle stream for the gym's procedural finish.
  // Drawing it indexed changes Metal's interpolated seams and grain by
  // a few channel values. Expand once when baking, never during play.
  if(!__PACKED__&&m.name==='Seats, mats, doors and joinery'&&m.geometry.index)
    m.geometry=m.geometry.toNonIndexed()
  const a=m.geometry.attributes,mat=m.material,n=a.position.count
  const rgb=new Float32Array(n*3),color=mat.color
  for(let i=0;i<n;i++){
    const c=a.color
    rgb[3*i]=color.r*(c&&mat.vertexColors?c.getX(i):1)
    rgb[3*i+1]=color.g*(c&&mat.vertexColors?c.getY(i):1)
    rgb[3*i+2]=color.b*(c&&mat.vertexColors?c.getZ(i):1)
  }
  if(!a.normal)m.geometry.computeVertexNormals()
  const index=m.geometry.index?new Uint32Array(m.geometry.index.array):Uint32Array.from({length:n},(_,i)=>i)
  items.push({m,...surface(m),pos:a.position.array,norm:a.normal.array,rgb,
    uv:a.uv?.array??new Float32Array(n*2),index,
    instances:m.instanceMatrix?.array??unit,world:new Float32Array(17)})
}
const arenaRoom=new Group()
let training,roomDirty=false,roomCount=0
const padColor=new Color(),arenaPad=globalThis.arenaPad=new Float32Array(4)
const venues={
  get competing(){return selectedArena!==gym},
  mount(createGym){
    training=createGym
    if(!arenaRoom.children.length){
      const initial=arenaById(globalThis.initialArena)
      if(initial===gym)arenaRoom.add(training())
      else globalThis.selectArena(initial.id)
    }
    return arenaRoom
  }
}
globalThis.selectArena=id=>{
  const entry=arenaById(id)
  if(!__PACKED__||entry===selectedArena)return false
  const room=entry===gym?training():createArenaRoom(entry.id)
  arenaRoom.clear().add(room)
  selectedArena=entry
  game.setSafetyPlatforms(entry!==gym)
  arenaPad[3]=Number(entry!==gym)
  if(entry!==gym)padColor.set(entry.pad).toArray(arenaPad)
  roomDirty=true
  needsPose=true
  directedBounce=false
  return true
}
const camera=new Float32Array(16)
const canvas={magnification:1,width:844,height:390,renderer:{render(scene,cam){
  // stage.render has already updated the person after the landing pass.
  // The room and trampoline frame stay fixed after their first traversal.
  const first=!meshes.length
  if(first||!__PACKED__)scene.updateMatrixWorld()
  cam.updateMatrixWorld()
  camera.set(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).elements)
  if(!__PACKED__){
    if(first)scene.traverseVisible(m=>collect(m,meshes))
  }else if(first||roomDirty){
    const room=[]
    arenaRoom.updateMatrixWorld(true)
    arenaRoom.traverseVisible(m=>collect(m,room))
    for(const item of room)item.world.set(item.m.matrixWorld.elements)
    if(first){
      meshes.push(...room)
      for(const child of scene.children)if(child!==arenaRoom)child.traverseVisible(m=>collect(m,meshes))
    }else meshes.splice(0,roomCount,...room)
    roomCount=room.length
    globalThis.roomCount=roomCount
    roomDirty=false
  }
  cam.position.toArray(lighting,28)
  for(const item of meshes){
    if(__PACKED__&&!first&&!item.dynamic&&item.mode!==6)continue
    item.world.set(item.m.matrixWorld.elements)
    item.world[16]=item.dynamic?item.m.geometry.attributes.position.version:0
  }
}}}
let athlete=globalThis.athlete==='female'?'female':'male'
lighting[31]=Number(athlete==='female')
function stage(id){
  const arenas=__PACKED__?venues:undefined
  const view=createView(canvas,canvas.renderer,arenas)
  const rig=performanceAthlete(id)
  const trampoline=createTrampoline()
  const room=mountGym(trampoline,arenas)
  if(!__PACKED__){
    arenaBake.rig=rig
    arenaBake.gym=room
    arenaBake.frame=trampoline.root
    arenaBake.flatBed=trampoline.bed.geometry.attributes.position.array.slice()
    arenaBake.flat=rig.sides.map(s=>s.ankle.getObjectsByProperty('isMesh',true)[0].geometry.attributes.position.array.slice())
  }
  return playStage(view,trampoline,room,rig)
}
let world=stage(athlete)
// Rebuild only the display scene. Keep the current venue, solver, score
// and input clock alive when resuming a paused run in a different kit.
globalThis.selectAthlete=id=>{
  if(!__PACKED__||id===athlete||(id!=='male'&&id!=='female'))return false
  athlete=id
  lighting[31]=Number(id==='female')
  meshes.length=0
  world=stage(id)
  needsPose=true
  return true
}
globalThis.metalReady=true
const hud=new Float64Array(5)
// Reproducible real-time stress run for a diagnostic launch. The very first
// physical input cancels it. Ordinary launches never schedule any commands.
let benchmark=!!globalThis.profileMotion,testStart=-1,held=0,twisting=false,rotating=false
function stress(now){
  if(testStart<0)testStart=now
  if(game.phase==='miss'){
    held=0;twisting=rotating=false
    control('reset',true,now)
    return
  }
  const t=now-testStart
  if(t>90000){
    game.reset();run.board.recenter();clock.reset();game.press('Space')
    needsPose=true
    benchmark=false
    return
  }
  if(t<1500)return
  const k=3+Math.floor((t-1500)/280)%3
  const twist=(t-1500)%810<150
  const flip=(t-1500)%1300<460
  if(held!==k){
    if(held)control(codes[held],false,now)
    control(codes[k],true,now)
    held=k
  }
  if(twisting!==twist){control(codes[2],twist,now);twisting=twist}
  if(rotating!==flip){control(codes[0],flip,now);rotating=flip}
}
const costs=globalThis.traceCosts?globalThis.frameCosts=new Float64Array(7):null
globalThis.tick=(now,aspect,magnification=1)=>{
  if(costs)costs[0]=Date.now()
  if(benchmark){
    for(let i=0;i<inputs[0];i++)if(Math.abs(inputs[1+i*2])<9){
      game.clearKeys();game.press('Space')
      benchmark=false
      break
    }
    if(benchmark)stress(now)
  }
  if(costs)costs[1]=Date.now()
  canvas.magnification=Math.max(1,Math.min(2,magnification))
  for(let i=0;i<inputs[0];i++){
    const command=inputs[1+2*i]
    control(codes[Math.abs(command)-1],command>0,inputs[2+2*i])
    if(!ranked&&command>=1&&command<=6&&game.phase!=='miss')directedBounce=true
  }
  inputs[0]=0
  canvas.width=aspect*390
  clock.at(now)
  if(costs)costs[2]=Date.now()
  // The same fixed step can have different sub-frame positions. Redraw
  // those, but still reuse the geometry of an identical camera and time.
  if(!__PACKED__||needsPose||lastStep!==game.total||lastBuffer!==game.buffer||
    lastAspect!==aspect||lastZoom!==canvas.magnification){
    needsPose=false;lastStep=game.total;lastBuffer=game.buffer
    lastAspect=aspect;lastZoom=canvas.magnification
    world.render(game)
  }
  const p=game.releaseTiming&&game.hand?game.charge*game.hand:game.armed||game.charge*game.hand
  const result=game.phase==='bed'?(game.pendingLanding??game.lastLanding):null
  hud[0]=game.phase==='bed'?-game.depth:game.h
  hud[1]=p;hud[2]=result?.flip??(game.angle-game.startAngle)/(2*Math.PI)
  hud[3]=result?.twist??game.twist
  // Keep drawing the fall through its final pose, then sleep until Restart.
  hud[4]=game.phase!=='miss'?0:game.fall?.settled&&!benchmark&&!ranked?2:1
  if(costs){
    costs[3]=Date.now()
    costs[4]=game.phase==='miss'?-1:game.phase==='bed'?1:0
    costs[5]=game.fall?.t??0
    costs[6]=game.total
  }
  return hud
}
globalThis.drawList=meshes
globalThis.viewProjection=camera

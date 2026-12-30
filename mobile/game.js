import {bindMesh} from './bed-fit.js'
import {venueItems,stage} from './native-rig.js'
import {useEngine} from '../engine/runtime.js'
import {createAthlete} from '../pose/athlete.js'
import {bodyMeter,poses} from '../web/flight'
import {Attempt,trampolineSettings} from '../web/ranked/rules.js'
import {controlClock} from '../web/ranked/clock.js'
import {PlayableSpring} from '../web/visuals/spring-frame'
import {session} from '../transition/session'
import {Score} from '../web/score'
import {advanceSession,inputClock} from '../web/input-clock'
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
  bindMesh:__PACKED__?bindMesh:null,
  bedNormals:true,
  bindSoles:true
},{historySlots:32})
class MobileFlight extends PlayableSpring {
  createDynamics(options){
    return this.dynamics?.solver?.restart(options)??super.createDynamics(options)
  }
}
const meterRig=createAthlete({contactsOnly:true})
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

const camera=new Float32Array(16)
const canvas={magnification:1,width:844,height:390}
const venues={get competing(){return selectedArena!==gym}}
let athlete=globalThis.athlete==='female'?'female':'male'
let kit=arenaById(globalThis.initialLeotard)
let world=stage(canvas,camera,venues,athlete,kit.id)
const meshes=[...world.items]
globalThis.roomCount=0
globalThis.selectArena=id=>{
  const entry=arenaById(id)
  if(entry===selectedArena&&globalThis.roomCount)return false
  const items=venueItems(entry.id)
  meshes.splice(0,globalThis.roomCount,...items)
  globalThis.roomCount=items.length
  selectedArena=entry
  game.setSafetyPlatforms(entry!==gym)
  needsPose=true
  directedBounce=false
  return true
}
globalThis.selectArena(globalThis.initialArena)
// Changes to the costume, gymnast or venue never restart the solver.
globalThis.selectLeotard=id=>{
  kit=arenaById(id)
  needsPose=true
  return world.dress(kit.id)
}
globalThis.selectAthlete=id=>{
  if(id===athlete||(id!=='male'&&id!=='female'))return false
  athlete=id
  world=stage(canvas,camera,venues,id,kit.id)
  meshes.splice(globalThis.roomCount,meshes.length,...world.items)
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
globalThis.tick=(now,aspect,magnification=1,height=390)=>{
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
  if(canvas.pixels!==height)needsPose=true
  canvas.pixels=height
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

import {Pass} from './pass.js'
import {openingCue} from './salto.js'
import {seconds} from './motion.js'

// The live scene, inspector and demo all read these exact 5 ms samples.
// Copy the few mutable structures. Poses and stance results are replaced
// at each step, so a replay needn't duplicate the rig or simulate a pass.
export function frame(g){
  const a=g.fall??g
  return {
    tick:g.tick,total:g.total,t:g.t,duration:g.duration??0,phase:g.phase,
    x:a.x,airY:a.y??g.airY,angle:a.angle,yaw:a.yaw,pose:a.pose,legs:g.legs,
    stance:g.stance,puckWeight:g.puckWeight,v:g.v,vx:g.vx,
    type:g.type,count:g.count,shape:g.shape,halves:g.halves,
    next:g.next,mode:g.mode,quality:g.quality,press:g.lastPress,lastSnap:g.lastSnap,
    cue:openingCue(g),support:g.support,contactX:g.contactX,dent:g.dent,
    matX:g.matX,matDent:g.matDent,landingX:g.landingX,footfalls:g.footfalls,
    landingLoad:g.landing?.load,keys:Array.from(g.keys),outcome:g.outcome,
    history:g.history.map(h=>({...h})),remaining:g.remaining,done:g.done
  }
}

// A repeatable pass driven exclusively through normal game inputs. A full
// twisting layout in slot four is followed by a whip and a double tuck out.
const left='ArrowLeft',right='ArrowRight',space='Space',up='ArrowUp'
const passage=[left,right,'KeyF',right,left,right,'KeyS']
export function perform(g){
  const hold=g.mode==='hold'
  const down=k=>g.input(k,true),lift=k=>g.input(k,false)
  if(g.phase==='ready')down(space)
  if(g.phase==='run'&&g.x>=-2.04)lift(space)
  if(g.phase==='salto'&&g.count===4){
    if(g.t>=.19&&g.t<.195||g.t>=.34&&g.t<.345)down(up)
    if(g.t>=.26&&g.t<.265||g.t>=.41&&g.t<.415)lift(up)
  }
  if(g.phase==='salto'&&g.count===8&&g.t>=.895-1e-8)lift('KeyS')
  if(g.phase==='punch'&&g.t>=.025){
    lift(space)
    if(!hold){lift(left);lift(right)}
    lift('KeyF')
  }
  if(!['salto','link'].includes(g.phase)||g.count===8)return
  const k=passage[g.count-1]
  if(hold&&g.remaining<=.23001&&g.remaining>.22501){
    lift(left)
    lift(right)
    down(k)
  }
  if(g.remaining<=.07001&&g.remaining>.06501)down(hold?space:k)
}
export function example(mode,meter){
  const g=new Pass(mode,meter),frames=[]
  while(!g.done&&g.tick<15/seconds){
    perform(g)
    frames.push(frame(g))
    g.step()
  }
  frames.push(frame(g))
  return {frames,inputs:g.inputs}
}

// Copy only the timing of the approach, never the first queued skill.
// Running these inputs again preserves a complete replay and identical
// entry conditions even if an arrow was held throughout the first run.
export function compareApproach(previous){
  if(!previous.releaseTick||!previous.outcome)return null
  const g=new Pass(previous.mode==='hold'?'tap':'hold',previous.inertia)
  g.input('Space',true)
  const frames=[frame(g)]
  for(let i=1;i<previous.releaseTick;i++){
    g.step()
    frames.push(frame(g))
  }
  g.step()
  g.input('Space',false)
  frames.push(frame(g))
  return {game:g,frames}
}

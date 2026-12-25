import {Vault,chargeTime} from './pass.js'
import {tablePose} from './entry.js'
import {backward,entryFor} from './course.js'
import {stepIndex} from '../dmt/approach.js'
import {start} from '../dmt/course.js'

export const stage={ready:'Vault',run:'Run-up',hurdle:'Hurdle',roundoff:'Round-off',board:'Springboard',
  preflight:'First flight',table:'Block',air:'Second flight',landed:'Landing',miss:'Fall',stop:'Run-up'}

const amount=['','½','1','1½','2','2½','3','3½']
export const twistText=n=>amount[Math.round(n*2)]+(n<=1?' twist':' twists')
export function skill(g){
  if(!g.result||!g.outcome.ok)return g.entry.name
  const {flips,shape,twists}=g.result
  const direction=backward(g.entry)?'back':'front'
  const salto=[flips>1?'Double':'',direction,shape].filter(Boolean).join(' ')
  const yamashita=!flips&&g.entry.id==='handspring'&&shape==='pike'
  const name=g.entry.kas&&twists<1?'Tsukahara':g.entry.name
  return [yamashita?'Yamashita':name,flips?salto:yamashita?'':'No salto',
    twists?twistText(twists):''].filter(Boolean).join(' · ')
}

export function frame(g){
  const m=g.fall??g
  return {tick:g.tick,total:g.total,phase:g.phase,t:g.t,scale:g.timeScale,plan:g.plan,
    entry:g.entry,tableHeight:g.tableHeight,approaching:g.approaching,canRound:g.canRound,
    x:m.x,airY:m.y??g.airY,pose:m.pose,yaw:m.yaw,angle:m.angle,legs:g.legs,stance:g.stance,
    depth:g.depth,flex:g.flex,puckWeight:g.puckWeight,matDent:g.matDent,matX:g.matX,landingX:g.landingX,
    contactX:g.contactX,support:g.support,footfalls:g.footfalls,step:stepIndex(start+g.x-g.plan.origin),
    vx:g.vx,twist:g.twist,goal:g.twistGoal,notice:g.notice,
    charge:g.charge,timing:g.timing,opening:g.opening,held:g.heldShape,keys:[...g.keys],
    hurdle:g.hurdleQuality,block:g.blockQuality,outcome:g.outcome,done:g.done}
}

export function preview(game,entry=entryFor()){
  const g=Object.create(game)
  g.mount(entry)
  tablePose(g,.26)
  return frame(g)
}

// Feed the same edge events to the live controller and the examples.
// Keep all 200 Hz samples for frame stepping, independently of display FPS.
function demonstrate(g,{entry,flight}){
  const tap=k=>{g.input(k);g.input(k,false)}
  if(g.phase==='ready')tap('Space')
  if(g.approaching){
    if(g.tick===130&&entry.round)tap('ArrowLeft')
    if(g.tick>=200&&g.tick%50===0&&g.entry!==entry)tap('ArrowUp')
    if(g.timing.error>=0){
      g.input('Space')
      if(flight.charge!=null)g.input('Space',false)
    }
    return
  }
  const shape=flight.fold==='tuck'?'KeyS':flight.fold==='pike'?'KeyD':null
  const cue=g.timing
  if(cue){
    if(shape&&cue.error>=-.32)g.input(shape)
    if(flight.charge!=null&&cue.error>=-flight.charge*chargeTime-1e-9)g.input('Space')
    if(cue.error>=-1e-9)g.input('Space',false)
  }
  if(g.phase!=='air')return
  if(shape&&g.opening!=null&&g.opening<=0)g.input(shape,false)
  if(flight.id!=='layout'&&!entry.kas)return
  const halves={yurchenko:5,'roundoff-half':3,handspring:3,tsukahara:4}
  if(g.twistGoal*2<(halves[entry.id]??2)&&g.t>=.02+g.twistGoal*.18)tap('ArrowUp')
}
export function replay(game,example){
  const g=new Vault({athlete:game.athlete},game.inertia,game.clips)
  const frames=[]
  let i=0
  do{
    if(example)demonstrate(g,example)
    else while(game.inputs[i]?.tick===g.tick){
      const e=game.inputs[i++]
      g.input(e.key,e.down,e.cancel)
    }
    frames.push(frame(g))
    if(g.done||g.phase==='ready')break
    g.step()
  }while(g.tick<2400)
  const marks=g.inputs.filter(e=>e.action)
  return {game:g,frames,marks}
}

// Keep both held controls visible between the recorded edges. A quick
// tap may have no held sample at all, so flash its instruction instead.
export function instruction(s,mark){
  if(s.outcome)return ''
  if(mark&&s.tick-mark.tick<45){
    if(mark.key==='ArrowLeft')return '← Round-off'
    if(mark.key==='ArrowRight')return '→ Forward'
    if(mark.key==='ArrowUp')return mark.action==='½ twist'?s.notice||twistText(s.goal):'↑ Turn'
    if(mark.action==='Block')return 'Release Block'
    if(mark.action==='Hurdle')return 'Hold Hurdle'
    if(mark.action==='Reset power')return 'Tap Hurdle'
    if(mark.action?.startsWith('Release'))return mark.action
    if(mark.action==='Run')return 'Run'
  }
  const shape={tuck:'Tuck',pike:'Pike',straight:'Layout'}[s.held]
  const held=[s.keys.includes('Space')&&s.hurdle!=null?'Block':'',shape].filter(Boolean)
  return held.length?'Hold '+held.join(' + '):''
}

export function impact(previous,s){
  if(!previous||s.total<=previous.total||s.total-previous.total>.15)return
  if(s.phase==='run'&&previous.phase==='run'&&s.step!==previous.step)
    return ['step',.22+.03*s.vx,s.step%2?.98:1.06]
  if(previous.phase!==s.phase){
    if(s.phase==='hurdle')return ['step',.58,.9]
    if(s.phase==='board')return ['plant',.72,1.08]
    if(s.phase==='preflight')return ['spring',.27,1.22]
    if(s.phase==='table')return ['foam',.45,1.25]
    if(s.phase==='landed')return ['foam',.9,1]
    if(s.phase==='miss')return ['fall',.7,.93]
  }
  if(s.support==='runway'&&previous.support!=='runway')return ['step',.4,1.17]
  if(s.footfalls>previous.footfalls)return ['step',.32,.98]
}

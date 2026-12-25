import {Vault} from './pass.js'
import {tablePose} from './entry.js'
import {backward} from './course.js'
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
  return [yamashita?'Yamashita':g.entry.name,flips?salto:yamashita?'':'No salto',
    twists?twistText(twists):''].filter(Boolean).join(' · ')
}

export function frame(g){
  const m=g.fall??g
  return {tick:g.tick,total:g.total,phase:g.phase,t:g.t,scale:g.timeScale,plan:g.plan,
    entry:g.entry,flight:g.flight,tableHeight:g.tableHeight,
    x:m.x,airY:m.y??g.airY,pose:m.pose,yaw:m.yaw,angle:m.angle,legs:g.legs,stance:g.stance,
    depth:g.depth,flex:g.flex,puckWeight:g.puckWeight,matDent:g.matDent,matX:g.matX,landingX:g.landingX,
    contactX:g.contactX,support:g.support,footfalls:g.footfalls,step:stepIndex(start+g.x-g.plan.origin),
    vx:g.vx,twist:g.twist,goal:g.twistGoal,notice:g.notice,
    primary:g.primary,timing:g.timing,opening:g.opening,held:g.heldShape,keys:[...g.keys],
    hurdle:g.hurdleQuality,block:g.blockQuality,outcome:g.outcome,done:g.done}
}

export function preview(game){
  const g=Object.create(game)
  tablePose(g,.26)
  return frame(g)
}

// Feed the same edge events to the live controller and the examples.
// Keep all 200 Hz samples for frame stepping, independently of display FPS.
function demonstrate(g){
  const tap=k=>{g.input(k);g.input(k,false)}
  if(g.phase==='ready')tap('Space')
  if(g.timing?.error>=0)tap('Space')
  if(g.phase!=='air')return
  if(g.opening!=null&&g.opening<=0)tap('Space')
  if(g.flight.id!=='layout'||g.entry.kas)return
  const halves={yurchenko:5,'roundoff-half':3,handspring:3,tsukahara:4}
  if(g.twistGoal*2<(halves[g.entry.id]??2)&&g.t>=.02+g.twistGoal*.18)tap('ArrowUp')
}
export function replay(game,demo=false){
  const g=new Vault({entry:game.entry.id,flight:game.flight.id,athlete:game.athlete},game.inertia,game.clips)
  const frames=[]
  let i=0
  do{
    if(demo)demonstrate(g)
    else while(game.inputs[i]?.tick===g.tick){
      const e=game.inputs[i++]
      g.input(e.key,e.down)
    }
    frames.push(frame(g))
    if(g.done||g.phase==='ready')break
    g.step()
  }while(g.tick<2400)
  const marks=g.inputs.filter(e=>e.down&&e.action)
  return {game:g,frames,demo,marks}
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

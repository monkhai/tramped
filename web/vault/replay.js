import {Vault,chargeTime} from './pass.js'
import {tablePose} from './entry.js'
import {backward,entryFor} from './course.js'
import {stepIndex} from '../dmt/approach.js'
import {start} from '../dmt/course.js'

export const stage={ready:'Vault',run:'Run-up',hurdle:'Hurdle',roundoff:'Round-off',board:'Springboard',
  preflight:'First flight',table:'Block',air:'Second flight',landed:'Landing',miss:'Fall',stop:'Run-up'}

const fraction=['','¼','½','¾']
export const twistText=n=>(Math.floor(n)||'')+fraction[Math.round(n*4)%4]+(n<=1?' twist':' twists')
export const shapeKeys={puck:'KeyA',tuck:'KeyS',pike:'KeyD',straight:'KeyF'}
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
  return {tick:g.tick,total:g.total,phase:g.phase,t:g.t,plan:g.plan,
    entry:g.entry,tableHeight:g.tableHeight,approaching:g.approaching,canTurn:g.canTurn,canLift:g.canLift,
    canBack:g.canCharge('ArrowLeft'),canFront:g.canCharge('ArrowRight'),
    x:m.x,airY:m.y??g.airY,pose:m.pose,yaw:m.yaw,angle:m.angle,legs:g.legs,stance:g.stance,
    depth:g.depth,flex:g.flex,puckWeight:g.puckWeight,matDent:g.matDent,matX:g.matX,landingX:g.landingX,
    contactX:g.contactX,support:g.support,footfalls:g.footfalls,step:stepIndex(start+g.x-g.plan.origin),
    vx:g.vx,twist:g.twist,goal:g.twistGoal,notice:g.notice,
    hand:g.hand,charge:g.charge,held:g.heldShape,keys:[...g.keys],opening:g.opening,opened:g.opened,
    jumpError:g.jumpError,boardError:g.boardError,board:g.boardQuality,powered:g.powered,
    missedRelease:g.missedRelease,pending:g.pendingTurns.reduce((a,b)=>a+b,0),outcome:g.outcome,done:g.done}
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
  const arrow=entry.round?'ArrowLeft':'ArrowRight'
  const shape=shapeKeys[flight.fold]
  const charge=flight.charge??1
  if(g.phase==='ready')tap('Space')
  if(g.approaching){
    if(g.tick===135){
      if(charge===1)g.input(arrow)
      else if(entry.round)tap(arrow)
    }
    if(g.tick>=200&&g.tick%55===0&&g.entry!==entry)tap('ArrowUp')
    if(g.jumpError>=0)tap('Space')
    return
  }
  if(g.canTurn&&charge&&g.boardQuality==null){
    if(!g.hand&&g.boardError>=-charge*chargeTime-1e-9)g.input(arrow)
    if(g.boardError>=-1e-9)g.input(arrow,false)
  }
  if(g.phase==='preflight'&&shape)g.input(shape)
  if(g.phase==='table'&&g.t>=.025&&g.canLift&&flight.id!=='yamashita')tap('Space')
  if(g.phase!=='air')return
  if(shape&&g.opening!=null&&g.opening<=0)g.input(shape,false)
  if(g.twistGoal<flight.twists&&g.t>=.02+g.twistGoal*.22)tap('ArrowUp')
}
function fresh(game){
  return new Vault({athlete:game.athlete},game.inertia,game.clips)
}
function recording(inputs,approachOnly=false){
  let i=0
  return g=>{
    while(inputs[i]?.tick===g.tick){
      const e=inputs[i++]
      if(approachOnly&&e.down&&(e.key.startsWith('Key')||
        e.key==='Space'&&g.canLift||e.key==='ArrowUp'&&!g.canTurn))continue
      g.input(e.key,e.down,e.cancel,e.amount)
    }
  }
}

// Practice only the flight from a board release the player actually
// made. Keep the jump, direction and hand turn, including timing errors.
// Leave out Lift, held shapes and twists queued for the second flight.
export function fromBoard(game){
  if(!game.done||game.boardQuality==null||!game.charge)return null
  const g=fresh(game)
  const play=recording(game.inputs,true)
  while(g.tick<game.tick&&!g.done){
    play(g)
    if(g.phase==='preflight'&&g.boardQuality!=null){
      g.clearKeys()
      return g
    }
    g.step()
  }
  return null
}

export function replay(game,example){
  const g=fresh(game)
  const frames=[],times=[]
  let seconds=0
  const play=example?()=>demonstrate(g,example):recording(game.inputs)
  do{
    play(g)
    frames.push(frame(g))
    times.push(seconds)
    if(g.done||g.phase==='ready')break
    seconds+=g.stepSize/g.timeScale
    g.step()
  }while(g.tick<2400)
  const marks=g.inputs.filter(e=>e.action)
  return {game:g,frames,marks,times}
}

// A player copying the example should get the same time to Jump, Lift
// and open as in a live run. Keep the clock on the same timeline as the
// controls, even in slow motion. Real uses fixed 5 ms physical intervals.
export function advanceReplay(review,seconds,speed){
  const {frames,game,times}=review
  let i=review.index
  while(i<frames.length-1&&seconds>0){
    const tick=Math.floor(i)
    const cost=speed==='real'?game.stepSize:(times[tick+1]-times[tick])/Number(speed)
    const remaining=(tick+1-i)*cost
    if(seconds<remaining-1e-10)return i+seconds/cost
    i=tick+1
    seconds-=remaining
  }
  return i
}

// The same pads light up during replays. Give short taps a readable
// caption even when press and release occurred in the same 5 ms tick.
export function instruction(s,mark){
  if(s.outcome)return ''
  if(mark&&s.tick-mark.tick<40){
    if(mark.action==='Cancel')return 'Cancel'
    if(mark.key==='ArrowLeft'||mark.key==='ArrowRight'){
      const action=mark.down?s.hand?'Hold ':'Tap ':'Release '
      return action+(mark.key==='ArrowLeft'?'Back':'Front')
    }
    if(mark.key==='ArrowUp'&&s.notice)return s.notice
    if(mark.key==='ArrowUp'&&s.goal)return twistText(s.goal)
    return mark.action
  }
  if(s.held)return 'Hold '+(s.held==='straight'?'layout':s.held)
  if(s.hand)return 'Hold '+(s.hand===1?'Back':'Front')
  return ''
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

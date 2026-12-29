import assert from 'node:assert/strict'
import test from 'node:test'
import {savedClips} from '../../transition/saved-clips.mjs'
import {session} from '../../transition/session.js'
import {bodyMeter,poses} from '../flight.js'
import {Attempt,trampolineSettings} from '../ranked/rules.js'
import {controlClock} from '../ranked/clock.js'
import {PlayableSpring,springFrame} from '../visuals/spring-frame.js'
import {Pass} from '../dmt/pass.js'
import {example,frame} from '../dmt/replay.js'
import {impact} from '../dmt/sound.js'
import {rankedSpring} from './ranked-picture.js'
import {RankedPass} from './ranked-pass.js'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const origin=417.125
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' expected '+b)

function attempt(event,draw){
  const mini=event==='dmt',Mini=draw?RankedPass:Pass
  const game=mini?new Mini({},meter,clips):new PlayableSpring(trampolineSettings,meter,clips)
  const a=new Attempt(event,game),run={attempt:a}
  const packets=[],events=[]
  const clock=controlClock(run,{
    send:f=>packets.push(JSON.stringify(f)),progress:a=>events.push(a.count),
    checking:bounce=>events.push(bounce?'bounce':'check'),landed:()=>events.push('landed'),
    abort:assert.fail
  })
  const picture=draw&&(mini?(u,dirty)=>game.picture(frame(game,false),u,dirty):rankedSpring(game))
  return {game,a,run,clock,packets,events,picture,tickMs:a.tickMs}
}

test('the picture clock is observational, including stale animation callbacks and epoch stamps',()=>{
  const {game,a,clock,run,packets,picture,tickMs}=attempt('dmt',true)
  assert.equal(clock.pictureFraction(origin),null)
  clock.press(game,'Space',origin)
  const t=origin+3.25*tickMs
  clock.at(t)
  const before=frame(game),messages=packets.slice()
  near(clock.pictureFraction(t),.25)
  near(clock.pictureFraction(performance.timeOrigin+t),.25,.0001)
  assert.equal(clock.pictureFraction(t-tickMs),0)
  assert.equal(clock.pictureFraction(t+tickMs),1)
  assert.equal(clock.pictureFraction(NaN),null)
  const p=picture(clock.pictureFraction(t))
  assert.equal(clock.at(t+.5*tickMs),false)
  const q=picture(clock.pictureFraction(t+.5*tickMs))
  near(q.total-p.total,game.stepSize*.5)
  assert.ok(q.x>p.x)
  assert.equal(a.tick,3)
  assert.equal(game.buffer,0)
  assert.deepEqual(frame(game),before)
  assert.deepEqual(packets,messages)
  run.ending='cancelled'
  assert.equal(clock.pictureFraction(t),null)
  assert.equal(picture(null),null)
  assert.deepEqual(picture(null,true),q)
})

test('one cached trampoline view advances between ticks and redraws the frozen instant',()=>{
  const {game,clock,picture,tickMs}=attempt('trampoline',true)
  clock.press(game,'Space',origin)
  const t=origin+10.25*tickMs
  clock.at(t)
  const view=picture(clock.pictureFraction(t)),first=springFrame(view)
  assert.equal(Object.getPrototypeOf(view),game)
  assert.ok(Object.hasOwn(view,'fraction'))
  assert.equal(clock.at(t+.5*tickMs),false)
  const next=picture(clock.pictureFraction(t+.5*tickMs))
  assert.equal(next,view)
  const second=springFrame(next)
  near(second.airY-first.airY,(game.airY-game.previousFrame.airY)/2)
  assert.notEqual(second.airY,first.airY)
  assert.equal(game.buffer,0)
  assert.equal(game.fraction,0)
  assert.equal(picture(next.fraction),null)
  assert.equal(picture(null,true),view)
  near(view.fraction,.75)
})

test('display fractions on opposite sides of the linked twist threshold never enter the tap clock',()=>{
  function taps(draw){
    const {game,clock,a,packets,picture,tickMs}=attempt('trampoline',draw)
    clock.press(game,'Space',origin)
    for(let i=1;i<25&&!game.count;i++)clock.at(origin+i*15*tickMs)
    assert.equal(game.count,1)
    const first=a.tick+4
    for(const at of [first+.03,first+25.97]){
      const now=origin+at*tickMs
      clock.at(now)
      if(draw)springFrame(picture(clock.pictureFraction(now)))
      clock.twist(game,now,.25)
      clock.release(game,'ArrowUp',now)
      assert.equal(game.turns[0].tap,game.t)
    }
    assert.equal(game.twistGoal,.5)
    return {packets,turns:game.turns}
  }
  assert.deepEqual(taps(true),taps(false))
})

// Drive the real ranked control clock with timestamped inputs. Interleave
// the 120 ms socket pulse with 120 Hz draws, including after the verdict.
function play(event,draw,keys=[]){
  const {game:g,a,run,clock,packets,events,picture,tickMs}=attempt(event,draw)
  const mini=event==='dmt',states=[],sounds=[],controls=[]
  let index=0,twisted=0,pulse=origin+120,previous,last,quiet=0
  function edge(key,down,at){
    controls.push([at,key,down])
    if(!down)clock.release(g,key,at)
    else if(key==='ArrowUp')clock.twist(g,at)
    else{clock.at(at,true);clock.press(g,key,at)}
  }
  edge('Space',true,origin)
  for(let i=1;i<6500;i++){
    const now=origin+i*1000/120
    while(!a.result){
      const e=keys[index],at=e?origin+(e.at+.35)*tickMs:Infinity
      if(Math.min(at,pulse)>now)break
      if(pulse<at){clock.at(pulse);pulse+=120}
      else{edge(e.key,e.down,at);index++}
    }
    const advanced=clock.at(now)
    if(!mini&&g.phase==='air'&&g.count>twisted&&g.count<=10&&g.t>.12){
      twisted=g.count
      edge('ArrowUp',true,now)
      edge('ArrowUp',false,now)
    }
    if(a.result)run.done=true // the server can finish before the out-bounce
    if(mini){
      const s=frame(g,false),sound=impact(previous,s)
      if(sound)sounds.push([s.total,...sound])
      previous=s
    }
    const done=mini?g.t>=.70&&g.ended:g.outBounce?.done
    if(draw){
      const u=clock.pictureFraction(now),p=picture(u)
      assert.equal(g.buffer,0)
      if(done){
        assert.equal(u,null)
        assert.ok(p)
        assert.equal(picture(null),null)
        assert.deepEqual(picture(null,true),p)
        if(mini)near(p.total,g.total)
        else near(springFrame(p).airY,g.airY)
      }else{
        assert.ok(u!==null&&p)
        if(!advanced)quiet++
        const t=mini?p.total:p.total-p.stepSize*(1-p.fraction)
        near(t,g.total-g.stepSize*(1-u))
        if(last!==undefined&&!a.result)near(t-last,g.timeScale/120)
        last=t
        if(!mini){
          const f=springFrame(p)
          near(f.airY,g.previousFrame.airY+u*(g.airY-g.previousFrame.airY))
          near(f.cameraDrop,g.lastDrop+u*(g.dropView-g.lastDrop))
        }
      }
    }
    states.push([a.tick,g.total,g.t,g.phase,g.x,g.airY,g.angle,g.yaw,g.v,g.spin,
      g.charge,g.armed,g.twist,[...g.keys]])
    if(done)break
  }
  if(draw)assert.ok(quiet>0,'a pulse should occasionally consume the tick before a draw')
  assert.equal(index,keys.length)
  assert.equal(a.result?.state,'verified')
  assert.equal(a.count,mini?2:10)
  if(mini)near(g.total,(a.tick+140)*g.stepSize)
  else assert.equal(events.at(-1),'landed')
  return {packets,events,controls,states,sounds,inputs:g.inputs,contacts:g.contacts,
    steps:g.steps,landing:g.lastLanding,landings:a.landings,result:a.result}
}

test('ranked Double Mini preserves every packet, input, impact, judged step and result through recovery',()=>{
  const g=new Pass({},meter,clips)
  for(let i=0;i<2000&&!g.ended;i++){example(g);g.step()}
  assert.ok(g.outcome?.ok)
  const keys=g.inputs.slice(1) // the opening Space starts the clock
  const baseline=play('dmt',false,keys)
  assert.deepEqual(baseline.inputs,g.inputs)
  assert.deepEqual(play('dmt',true,keys),baseline)
})

test('ranked trampoline preserves every packet, twist and judged landing through the out-bounce',()=>{
  const baseline=play('trampoline',false)
  assert.equal(baseline.result.points,2951)
  assert.deepEqual(play('trampoline',true),baseline)
})

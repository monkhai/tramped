// Offline diagnostic, using the same ReleaseFlight controller and authored
// clips as Free Play. Run from the root with node studies/physics/rotation-sweep.mjs
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {ids} from '../../transition/motion.js'
import {session} from '../../transition/session.js'
import {poses} from './flight.js'
import {ReleaseFlight,releaseTick} from './release-flight.js'
import {approachDrop} from './drops.js'

const saved={}
for(const id of ids){
  try{saved[id]=JSON.parse(readFileSync(new URL('../../design/transitions/'+id+'.json',import.meta.url)))}
  catch(error){if(error.code!=='ENOENT')throw error}
}
const clips=session(poses,saved).clips
const ms=releaseTick*1000,deg=180/Math.PI
const round=x=>Number(x.toFixed(2))
const make=settings=>new ReleaseFlight(settings,()=>1,clips)
const fork=g=>Object.assign(Object.create(ReleaseFlight.prototype),g,{
  keys:new Set(g.keys),turns:[],curve:g.curve&&{...g.curve}
})
function until(g,done){
  for(let i=0;i<4000;i++){
    if(done(g))return i
    g.step()
  }
  throw Error('Unexpected flight duration')
}

// All event indices mean "after this many physics ticks from takeoff".
// Negative indices are on the bed or on the preceding descent. F/S/D
// pressed on the bed and still held at takeoff are equivalent to tick 0.
export function warm(settings={}){
  const g=make(settings)
  g.press('Space')
  until(g,s=>s.count===5&&s.stage==='fall')
  const initial=fork(g),descent=until(g,s=>s.phase==='bed')
  const bed=until(g,s=>s.phase==='air')
  assert.equal(g.count,6)
  const launch=fork(g),dt=[],stages=[]
  while(g.phase==='air'){
    stages.push(g.stage)
    dt.push(Math.min(g.duration-g.t,releaseTick))
    g.step()
  }
  const rise=stages.indexOf('fall'),N=dt.length
  return {initial,descent,bed,launch,dt,rise,N}
}

// Independent, ordinary controller replay, including the approach to a
// horizontal landing. The sweep compares its cached branches with these.
export function replay(w,{release,down,up,key='KeyF',charge=100,arrow='ArrowLeft'}){
  const g=fork(w.initial)
  const from=-w.descent-w.bed,at={}
  const start=Number.isFinite(release)?release-charge:from
  assert.ok(start>=from)
  let firstMotionMs=null,boostMs=null
  for(let i=from;i<w.N+150;i++){
    if(i===start)g.press(arrow)
    if(i===release)g.release(arrow)
    if(i===down)g.press(key)
    if(i===up&&up<w.N)g.release(key)
    if(i>=0&&g.kicks)boostMs??=i*ms
    if([20,60,100].includes(i))at[i*ms]={angle:round(g.angle*deg),speed:round(g.spin*deg)}
    g.step()
    if(i>=0&&g.angle!==0)firstMotionMs??=(i+1)*ms
    if(i>=0&&g.kicks)boostMs??=(i+1)*ms
    if(g.lastLanding?.jump===6){
      const l=g.lastLanding
      return {at,firstMotionMs,boostMs,angle:l.flip*360,land:l.ok?l.to:'miss',reason:l.reason}
    }
  }
  throw Error('No landing')
}

function posture(g,dt){
  g.t+=dt
  g.posture(dt)
}

// With no twists the Release controller updates the pose independently
// from angular speed. Follow every press and opening through its real
// transition, including taps released before entry finishes. All fully
// entered poses have an identical opening when released on the same tick.
function opening(w,held,key,u){
  const g=fork(held)
  let brake=w.N
  if(u<w.N){
    g.release(key)
    for(let i=u;i<w.N;i++){
      const prev=g.activeShape
      posture(g,w.dt[i])
      if(prev!=='open'&&g.activeShape==='open')brake=i
      if(!g.curve&&g.activeShape==='open'&&g.nextShape==='open')break
    }
  }
  g.t=g.duration
  g.v=-w.launch.v
  return {brake,g}
}

function* shapes(w,key){
  const before=fork(w.launch),settled=[]
  for(let d=0;d<w.N;d++){
    const held=fork(before),openings=[]
    held.press(key)
    let kick=w.N
    for(let u=d+1;u<=w.N;u++){
      posture(held,w.dt[u-1])
      if(held.activeShape!=='open')kick=Math.min(kick,u-1)
      const same=!held.curve&&held.activeShape!=='open'
      const end=same&&settled[u]||opening(w,held,key,u)
      if(same)settled[u]=end
      openings[u]=end
    }
    yield {d,key,kick,shape:held.activeShape,openings}
    posture(before,w.dt[d])
  }
}

// Spin is multiplied by the same factor on each tick in every shape.
// Measure the opening factor from the controller and reuse the part of
// a held trajectory after the opening event. No input after that event
// can change the speed except a yet-to-be-released arrow.
// A completed layout can still contribute on arrow release. Simulate two
// paths in this case, distinguishing F held at release from F already up.
// For the latter the opening brake is applied separately in result().
function trajectory(w,{d,key,kick,shape},r,charge,heldAtRelease=true){
  const g=fork(w.launch)
  const angles=new Float64Array(w.N+1)
  g.press('ArrowLeft')
  for(let i=0;i<w.N;i++){
    if(i===r){
      if(!heldAtRelease)g.release(key)
      g.charge=charge/100
      g.release('ArrowLeft')
    }
    if(i===d)g.press(key)
    g.t+=w.dt[i]
    g.v=w.launch.v-g.gravity*g.t
    if(i===kick){
      g.nextShape=shape
      g.finishShape()
    }
    angles[i+1]=angles[i]+g.rotationStep(w.dt[i])*w.dt[i]
  }
  const end=angles[w.N],spin=g.spin
  g.spin=1
  g.nextShape='open'
  g.finishShape()
  return {angles,end,spin,retained:g.spin}
}
function result(path,r,{brake,g}){
  const {angles,end,spin,retained}=path
  const ratio=brake>=r&&brake<angles.length-1?retained:1
  g.angle=ratio===1?end:angles[brake]+ratio*(end-angles[brake])
  g.rotation=spin*ratio
  const drop=approachDrop(g)
  if(drop)return {land:drop.surface,angle:(g.angle+g.rotation*drop.time)*deg}
  const reason=g.landingFault()
  return {land:reason?'miss':'feet',angle:g.angle*deg,reason}
}

const observed=[0,5,10,15,18,19,20,21,25,30,40,50,60,80,100,120]
function bins(){
  return {schedules:0,single:0,multiple:0,uprightNoFlip:0,front:0,back:0,miss:0,
    earliestDownMs:null,latestDownMs:null,latestArrowMs:null,preheldLatestArrowMs:null,windows:[]}
}
function record(stats,land,angle,d,r){
  stats.schedules++
  if(land!=='feet'){stats[land]++;return false}
  const flips=Math.round(angle/360)
  if(flips!==1){
    if(flips>1)stats.multiple++
    else stats.uprightNoFlip++
    return false
  }
  stats.single++
  stats.earliestDownMs??=d*ms
  stats.latestDownMs=d*ms
  stats.latestArrowMs=Math.max(stats.latestArrowMs,r*ms)
  if(d===0)stats.preheldLatestArrowMs=r*ms
  return true
}

export function sweepShape(w,key,charges=[100,50],verifyOnly=false){
  const rows=charges.map(charge=>({charge,...bins()}))
  let verified=0,maxError=0
  for(const profile of shapes(w,key)){
    const {d,openings}=profile
    for(const row of rows){
      const {charge}=row
      for(let r=0;r<w.rise;r++){
        const boundary=key==='KeyF'&&[0,3,24].includes(d)&&
          [19,20,21,25,30,38,39,40,41,42].includes(r-d)
        const check=boundary||(d===0&&[0,19,20,21,w.rise-1].includes(r))||
          ((d*31+r*17+charge)%997===0)
        if(verifyOnly&&!check)continue
        const path=trajectory(w,profile,r,charge)
        const unheld=key==='KeyF'&&r>profile.kick?trajectory(w,profile,r,charge,false):path
        const checks=check&&new Set([d+1,d+19,Math.min(w.N,d+41),w.N-5,w.N,205,
          ...(boundary?[d+2,d+20,d+21,d+39,d+40,r-1,r,r+1]:[])])
        const windows=[]
        let first=null
        for(let u=d+1;u<=w.N;u++){
          // On the same tick replay() releases the arrow first, then F.
          const {angle,land,reason}=result(u<r?unheld:path,r,openings[u])
          const single=record(row,land,angle,d,r)
          if(single&&first===null)first=u
          if(first!==null&&(!single||u===w.N)){
            windows.push([first*ms,(u-Number(!single))*ms])
            first=null
          }
          if(check&&checks.has(u)){
            const spec={key,release:r,charge,down:d,up:u}
            const actual=replay(w,spec)
            maxError=Math.max(maxError,Math.abs(actual.angle-angle))
            assert.ok(Math.abs(actual.angle-angle)<1e-7&&actual.land===land&&(!reason||actual.reason===reason),
              JSON.stringify({spec,actual,angle,land,reason}))
            verified++
          }
        }
        if(((d===0||d===r)&&observed.includes(r))||(d===0&&windows.length))
          row.windows.push({arrowMs:r*ms,downMs:d*ms,singleOpenMs:windows})
      }
    }
    if(verifyOnly&&d>=25)break
  }
  assert.ok(verified>0)
  return {key,verified,maxErrorDegrees:+maxError.toPrecision(3),rows}
}

// Separate onset experiment. Direct inputs for every timing, with no
// cached motion after the warm-up. A saturated charge has the same effect
// regardless of how long the player kept holding after reaching 100%.
export function onset(w,charges=Array.from({length:100},(_,i)=>i+1)){
  const down=-w.bed,up=205
  const stages=[],samples=[]
  let schedules=0
  for(let r=down-1;r<w.N;r++){
    const bands={started:0,boosted:0,single:0,minSingle:null,maxSingle:null}
    for(const charge of charges){
      schedules++
      const m=replay(w,{release:r,charge,down,up})
      if(m.firstMotionMs!==null)bands.started++
      if(m.boostMs!==null)bands.boosted++
      if(m.land==='feet'&&Math.round(m.angle/360)===1){
        bands.single++
        bands.minSingle??=charge
        bands.maxSingle=charge
      }
      if([25,50,75,100].includes(charge)&&[down-1,down,-1,0,10,19,20,21,23,24,25,30,39,40,w.rise-1,w.rise].includes(r))
        samples.push([r*ms,charge,m.firstMotionMs,m.boostMs,m.at[300].angle,m.at[500].angle,round(m.angle),m.land])
    }
    const prev=stages.at(-1)
    if(prev&&Object.keys(bands).every(k=>prev[k]===bands[k]))prev.throughMs=r*ms
    else stages.push({fromMs:r*ms,throughMs:r*ms,...bands})
  }
  return {schedules,firstReleaseMs:(down-1)*ms,lastReleaseMs:(w.N-1)*ms,
    downMs:down*ms,upMs:up*ms,chargeCount:charges.length,
    description:'Direct replays with F held from bed contact. Each band reports the number of charge levels per release tick. First motion is measured at the end of the first tick with nonzero rotation.',
    stages,heldArrow:replay(w,{release:Infinity,down,up}),
    columns:['arrowUpMs','chargePercent','firstMotionMs','boostMs','degreesAt300','degreesAt500','finalDegrees','land'],samples}
}

function examples(w,key,up){
  const times=[-w.bed-1,-w.bed,-1,...observed.filter(i=>i<w.rise),w.rise-1,w.rise]
  return times.map(release=>{
    const events={key,release,down:-1,up}
    const early=replay(w,events)
    const same=replay(w,{...events,down:release})
    const right=replay(w,{...events,arrow:'ArrowRight'})
    assert.ok(Math.abs(right.at[500].angle+early.at[500].angle)<.011)
    return [release*ms,early.at[100].speed,early.at[300].angle,early.at[500].angle,
      round(early.angle),early.land,round(same.angle),same.land]
  })
}
function study(settings,keys,charges,up){
  const w=warm(settings)
  const results=keys.map(key=>sweepShape(w,key,charges))
  const schedules=results.reduce((s,r)=>s+r.rows.reduce((n,x)=>n+x.schedules,0),0)
  assert.equal(schedules,keys.length*charges.length*w.rise*w.N*(w.N+1)/2)
  return {settings:w.launch.settings,flightMs:round(w.launch.duration*1000),bedTicks:w.bed,riseTicks:w.rise,
    airTicks:w.N,schedules,examplesOpenMs:up*ms,examples:examples(w,'KeyF',up),results}
}
export function studyAll(){
  const standard=study({},['KeyF','KeyD','KeyS'],[100,50],205)
  const maximum=study({jump:1,flip:1,twist:1},['KeyF'],[100],253)
  return {
    controller:'Tramped ReleaseFlight',jump:6,tickMs:ms,
    scope:'No twist. Hold Space. One arrow charge and one shape. Every rising arrow-up tick, every shape-down tick in flight, every subsequent shape-up tick to the feet plane or held through contact. All timings in simulated milliseconds from liftoff.',
    equivalences:'Bed releases use takeoff tick zero at equal power. Shape held on bed starts at tick zero. Arrow-up precedes any same-tick shape event. Late and cancelled releases yield zero spin and are checked separately.',
    examplesColumns:['arrowUpMs','earlyFSpeedAt100DegPerSec','earlyFDegAt300','earlyFDegAt500','earlyFFinalDeg','earlyFContact','withArrowFinalDeg','withArrowContact'],
    counts:'One schedule per distinct effective tick triple per shape and charge. These are parameter counts, not probabilities. Single requires a full flip to the feet. Body drops include the remaining descent.',
    schedules:standard.schedules+maximum.schedules,standard,maximum,
    onset:onset(warm())
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=studyAll()
  writeFileSync(new URL('rotation-sweep.json',import.meta.url),JSON.stringify(result)+'\n')
  console.log(result.schedules,'cached schedules and',result.onset.schedules,'direct onset replays (overlapping)')
}

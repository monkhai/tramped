// Offline only. Run from the root with node web/jump-runs.mjs
// Numeric gameplay samples are the only reference input to this experiment.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {ReleaseFlight,releaseTick,releaseDefaults,bounceCycle} from './release-flight.js'

const root=new URL('../studies/decomp/traces/',import.meta.url)
const files=()=>readdirSync(root).filter(n=>/^\d\d_\d\d\.json$/.test(n)).sort()
const g=9.8,ms=1000
const read=url=>JSON.parse(readFileSync(url,'utf8'))
const group=(rows,key)=>Object.entries(Object.groupBy(rows,key))
const by=(rows,key,describe)=>Object.fromEntries(group(rows,key).map(([k,v])=>[k,describe(v)]))
const peak=(s,y)=>s.pos[1]-y+s.vel[1]**2/(2*g)
const avg=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null
const med=xs=>{
  const a=xs.toSorted((a,b)=>a-b)
  return a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null
}
const span=xs=>xs.length?[Math.min(...xs),med(xs),Math.max(...xs)]:null
function crossing(a,b,from,to,target){
  return a.t+(b.t-a.t)*(target-from)/(to-from)
}
function jumpKeys(frames){
  const pairs=[]
  for(const f of frames.filter(f=>f.key==='JUMP')){
    if(f.down){
      assert.ok(!pairs.length||pairs.at(-1).up)
      pairs.push({down:f})
    }else{
      assert.ok(pairs.length&&!pairs.at(-1).up)
      pairs.at(-1).up=f
    }
  }
  assert.ok(pairs.every(p=>p.up))
  return pairs
}

// Compare only uninterrupted feet-to-feet intervals. Classify by commands
// in the preceding bounce, then cross-check against measured angular motion.
function preceding(F,previous,enter){
  const bounce=F.filter(s=>s.t>=previous.enter&&s.t<enter)
  const flip=bounce.some(s=>['LEFT','RIGHT'].includes(s.key)&&!s.down)
  const twist=bounce.some(s=>s.key==='TWIST'&&s.down)
  const air=bounce.filter(s=>s.t>=previous.launch)
  const degrees=Math.abs(air.slice(1).reduce((sum,b,i)=>{
    const a=air[i]
    return sum+(b.t-a.t)*(a.omega[2]+b.omega[2])/2
  },0))*180/Math.PI
  const yaw=Math.abs(air.at(-1).twist-air[0].twist)
  assert.equal(flip,degrees>180)
  assert.equal(twist,yaw>90)
  return {trick:flip?twist?'flipTwist':'flip':twist?'twist':'plain',degrees,yaw}
}

// Use the same bed groups, standing levels, sampled pose tags and apex
// convention as rebound-study.mjs. These crossings estimate bed contact.
export function measure(file){
  const {frames:F,jumpPower:power}=read(new URL(file,root))
  const pairs=jumpKeys(F)
  const set=Number(file.slice(0,2))
  const bed=set<=8?'backyard':[17,18,19,20,22,24].includes(set)?'school':'gym'
  const y=bed==='backyard'?2.410:2.518
  let incoming=peak(F[0],y),begin=0,enter,prev,jump=0
  const rows=[]
  for(let i=1;i<F.length;i++){
    const a=F[i-1],b=F[i]
    if(a.pos[1]>=y&&b.pos[1]<y){
      const t=crossing(a,b,a.pos[1],b.pos[1],y)
      if(prev)prev.air=t-prev.launch
      enter={t,i}
    }
    if(!enter||a.pos[1]>=y||b.pos[1]<y)continue
    const launch=crossing(a,b,a.pos[1],b.pos[1],y)
    const contact=launch-enter.t
    const samples=F.slice(enter.i,i)
    const low=samples.reduce((a,b)=>a.pos[1]<b.pos[1]?a:b)
    const feet=[1,2,5].includes(low.pose)&&samples.every(s=>s.pose<6||s.pose>=19)
    let j=i
    while(j<F.length&&F[j].vel[1]>=0)j++
    const h=j>i&&j<F.length?peak(F[j-1],y):null
    const last=prev
    prev=null
    jump++
    if(feet&&h>0&&incoming>0&&contact>.2&&contact<.65){
      const k=F.findIndex((s,n)=>n>=enter.i&&s.vel[1]>=0)
      const bottom=crossing(F[k-1],F[k],F[k-1].vel[1],F[k].vel[1],0)
      const phase=t=>t<enter.t?'descent':t<bottom?'compression':t<launch?'rebound':'ascent'
      // Assign a tap to its own descent and rebound, including any tap
      // that finished in the air before the estimated contact.
      const taps=pairs.filter(p=>p.down.t>=begin&&p.down.t<F[j].t)
      assert.ok(taps.length<=1)
      const tap=taps[0]
      const powered=samples.some(s=>s.pose===5)
      const prior=last?preceding(F,last,enter.t):{}
      const edges=tap?{
        down:(tap.down.t-enter.t)*ms,up:(tap.up.t-enter.t)*ms,
        length:(tap.up.t-tap.down.t)*ms,untilLaunch:(launch-tap.up.t)*ms,
        press:phase(tap.down.t),release:phase(tap.up.t),
        throughContact:tap.down.t<launch&&tap.up.t>=enter.t
      }:{press:'none',release:'none',throughContact:false}
      prev={id:file.slice(0,-5),jump,bed,power,incoming,h,contact,launch,enter:enter.t,
        bottom,powered,...prior,...edges}
      rows.push(prev)
    }
    incoming=h
    begin=F[j]?.t
    enter=null
  }
  return {rows,pairs}
}
export const traces=()=>files().map(measure)

// Start once at the measured incoming height. During each flight,
// schedule the next Space edges relative to OUR next contact. Do not
// reset height or velocity between contacts. No flips, assists or drops.
const tickMs=releaseTick*ms
const ticks=dt=>Math.round(dt/tickMs)
export function simulate(h,power,events){
  const game=new ReleaseFlight({jump:power},()=>1)
  const out=[]
  const space=on=>on?game.press('Space'):game.release('Space')
  game.phase='air'
  game.peak=h
  for(const [index,e] of events.entries()){
    if(index&&game.phase==='ready')break
    const down=ticks(e.down),up=ticks(e.up)
    const edge=t=>{
      if(t===down)space(true)
      if(t===up)space(false)
    }
    if(index===0){
      // No previous flight to simulate for the initial drop.
      space(down<0&&!(up<0))
      game.contact()
    }else{
      const left=Math.ceil((game.duration-1e-9)/releaseTick)
      // A hold lasts until the next contact asking for a different input.
      if(!e.hold)space(false)
      for(let i=-left;i<0;i++){
        edge(i)
        game.step()
      }
      assert.equal(game.phase,'bed')
    }
    let bedTicks=0
    while(game.phase==='bed'){
      assert.ok(bedTicks<400)
      edge(bedTicks++)
      game.step()
    }
    out.push({height:game.peak,bedMs:bedTicks*tickMs,powered:game.powered,
      airMs:game.phase==='ready'?0:Math.ceil((game.duration-1e-9)/releaseTick)*tickMs})
  }
  return out
}
const held=on=>on?{down:-tickMs,hold:true}:{}
function compareRun(run){
  const {incoming,power}=run[0]
  const replay=simulate(incoming,power,run)
  const hold=simulate(incoming,power,run.map(r=>held(r.powered)))
  for(const [i,r] of run.entries()){
    r.replay=replay[i]
    r.hold=hold[i]
    r.isolated=simulate(r.incoming,power,[r])[0]
  }
}
function runs(rows,key){
  const sets=[]
  for(const row of rows){
    const prev=sets.at(-1)?.at(-1)
    if(!prev||prev.id!==row.id||prev.jump+1!==row.jump||key&&prev[key]!==row[key])sets.push([])
    sets.at(-1).push(row)
  }
  return sets
}

// Deliberately remove per-contact alignment. Start clocks together on the
// first estimated impact and play only the recorded Space edges. Stop at
// the first missed power request, before one error can snowball.
export function fixedClock(run,retime=false){
  const {incoming,power,enter,id}=run[0]
  const game=new ReleaseFlight({jump:power},()=>1)
  game.phase='air'
  game.peak=incoming
  const pulses=run.map(r=>({
    down:ticks((r.enter-enter)*ms+r.down),up:ticks((r.enter-enter)*ms+r.up)
  }))
  const edges=new Map()
  for(const {down,up} of pulses){
    edges.set(down,true)
    edges.set(up,false)
  }
  assert.equal(edges.size,pulses.length*2)
  if(pulses[0].down<0)game.press('Space')
  game.contact()
  let start=0,index=0
  for(let t=0;t<run.length*1000;t++){
    if(edges.has(t)){
      if(edges.get(t)){
        const asleep=game.phase==='bed'&&!game.powered
        game.press('Space')
        // Optional offline timing comparison. Never imported in game.
        // This does not attempt to preserve the interpolated bed path.
        if(retime&&asleep&&game.powered)
          game.duration=bounceCycle(game.incoming,true,power).duration
      }else game.release('Space')
    }
    const was=game.phase
    game.step()
    if(was===game.phase)continue
    if(was==='air'){
      start=t+1
      continue
    }
    const r=run[index],p=pulses[index]
    if(!game.powered){
      assert.ok(p.up<start||p.down>t)
      return {
        id,power,jump:r.jump,previous:r.trick,
        arrivalErrorMs:start*tickMs-(r.enter-enter)*ms,
        keyDownFromArrivalMs:(p.down-start)*tickMs,
        keyUpFromArrivalMs:(p.up-start)*tickMs,
        cause:p.up<start?'alreadyReleased':'notYetPressed'
      }
    }
    if(++index===run.length)return null
  }
  throw Error('Unexpected playback time')
}
function fixedSummary(starts){
  const records=starts.filter(s=>s.length>=2).map(s=>({bed:s[0].bed,power:s[0].power,
    miss:fixedClock(s),retimed:fixedClock(s,true)}))
  const totals=rs=>({runs:rs.length,missed:rs.filter(r=>r.miss).length,
    missedRetimed:rs.filter(r=>r.retimed).length})
  const misses=records.flatMap(r=>r.miss?[r.miss]:[])
  return {
    basis:'Unbroken powered feet runs beginning on jump 1, at least two contacts. Align only first impact and replay Space at fixed recorded times. Stop on first passive launch. This is a sensitivity test, not a player success rate. No other keys, landing errors or adaptation.',
    missedRetimedBasis:'Offline comparison only. Switch to the powered total contact time when Space first powers a passive compression or rebound. Other quantities unchanged. This tests timing, without validating motion continuity.',
    ...totals(records),byBed:by(records,r=>r.bed,totals),byPower:by(records,r=>r.power,totals),
    byFirstMiss:by(misses,r=>r.jump,rs=>rs.length),byCause:by(misses,r=>r.cause,rs=>rs.length),
    byPreviousTrick:by(misses,r=>r.previous,rs=>rs.length),
    arrivalErrorMs:span(misses.map(m=>m.arrivalErrorMs)),
    keyUpFromArrivalMs:span(misses.map(m=>m.keyUpFromArrivalMs)),
    examples:group(records.filter(r=>r.miss),r=>r.bed).map(([,rs])=>rs[0].miss)
  }
}

function summarize(rows){
  const ref=r=>r.h-r.incoming
  const diff=r=>r.isolated.height-r.h
  const complete=rows.filter(r=>r.air)
  return {
    n:rows.length,clips:new Set(rows.map(r=>r.id)).size,
    power:span(rows.map(r=>r.power)),incomingM:med(rows.map(r=>r.incoming)),
    measuredGainM:med(rows.map(ref)),releaseGainM:med(rows.map(r=>r.isolated.height-r.incoming)),
    measuredHigher:rows.filter(r=>ref(r)>0).length,measuredLossOver10cm:rows.filter(r=>ref(r)<-.10).length,
    releaseHigher:rows.filter(r=>r.isolated.height>r.incoming).length,
    medianHeightErrorM:med(rows.map(diff)),heightMAE:avg(rows.map(r=>Math.abs(diff(r)))),
    medianBedErrorMs:med(rows.map(r=>r.isolated.bedMs-r.contact*ms)),
    airN:complete.length,medianAirErrorMs:med(complete.map(r=>r.isolated.airMs-r.air*ms))
  }
}
function jumpTiming(rows){
  const taps=rows.filter(r=>r.powered)
  const show=r=>({id:r.id,jump:r.jump,pressedMs:r.down,releasedMs:r.up,
    bottomMs:(r.bottom-r.enter)*ms,powered:r.powered,previousM:r.incoming,nextM:r.h})
  return {
    basis:'Space edges from estimated downward crossing. Bottom by zero vertical speed. Triples are min, median and max.',
    byPhase:by(rows,r=>r.press+' to '+r.release,rs=>({
      total:rs.length,jumpPose:rs.filter(r=>r.powered).length,releasePowered:rs.filter(r=>r.isolated.powered).length
    })),
    overlappingBed:rows.filter(r=>r.throughContact).length,
    powered:taps.length,releaseAgreement:rows.filter(r=>r.isolated.powered===r.powered).length,
    pressedMs:span(taps.map(r=>r.down)),heldMs:span(taps.map(r=>r.length)),
    releasedMs:span(taps.map(r=>r.up)),releasedBeforeLaunchMs:span(taps.map(r=>r.untilLaunch)),
    latestPress:show(taps.toSorted((a,b)=>b.down-a.down)[0]),
    missedTaps:rows.filter(r=>r.press!=='none'&&!r.powered).map(show),
    byPoweredPressPhase:by(taps,r=>r.press,summarize),
    caution:'No qualifying press starts on the way up. The successful range is a sample, not an acceptance limit. Crossing times are interpolated and the contacts are not randomized.'
  }
}

function example(rows){
  let drift=0,heldDrift=0
  return {
    id:rows[0].id,power:rows[0].power,incomingM:rows[0].incoming,
    data:rows.map(r=>{
      drift+=r.replay.bedMs-r.contact*ms
      heldDrift+=r.hold.bedMs-r.contact*ms
      const row=[r.jump,r.trick??null,r.powered,r.down??null,r.h,r.replay.height,
        r.contact*ms,r.replay.bedMs,r.hold.bedMs,r.air*ms||null,r.replay.airMs,drift,heldDrift]
      drift+=r.replay.airMs-r.air*ms
      heldDrift+=r.hold.airMs-r.air*ms
      return row
    })
  }
}
function linkStudy(rows){
  const paired=rows.filter(r=>r.trick)
  const linked=paired.filter(r=>r.trick!=='plain')
  const powered=linked.filter(r=>r.powered)
  const mode=r=>r.powered?'powered':'passive'
  const streaks=runs(rows,'powered')
  const hold=streaks.filter(s=>s[0].powered)
  const starts=hold.filter(s=>s[0].jump===1)
  function progression(subset){
    return Array.from({length:Math.max(...subset.map(s=>s.length))},(_,i)=>{
      const rs=subset.map(s=>s[i]).filter(Boolean)
      const complete=rs.filter(r=>r.air)
      return [i+1,rs.length,med(rs.map(r=>r.h)),med(rs.map(r=>r.replay.height)),
        med(rs.map(r=>r.contact*ms)),med(rs.map(r=>r.replay.bedMs)),med(rs.map(r=>r.hold.bedMs)),
        complete.length,med(complete.map(r=>r.air*ms)),med(complete.map(r=>r.replay.airMs))]
    })
  }
  return {
    basis:'Two consecutive measured feet contacts. A flip is a released direction, a twist is a TWIST press. Both verified against sampled angular motion. Gain is the new apex minus the prior apex. One-contact Release comparisons start from the same measured incoming apex on each row. Errors are Release minus measured.',
    pairs:paired.length,tricks:linked.length,
    flipDegreesApprox:span(linked.filter(r=>r.trick!=='twist').map(r=>r.degrees)),
    twistDegrees:span(linked.filter(r=>r.trick!=='flip').map(r=>r.yaw)),
    byTrick:by(paired,r=>r.trick,subset=>by(subset,mode,summarize)),
    afterAnyTrick:by(linked,mode,summarize),
    afterTrickByBed:by(powered,r=>r.bed,summarize),
    afterTrickByPower:by(powered,r=>r.power,summarize),
    fixedClock:fixedSummary(starts),
    streaks:by(streaks,s=>mode(s[0]),sets=>by(sets,s=>s.length,set=>set.length)),
    progressionBasis:'Only unbroken powered feet runs starting on jump 1. Every simulated run is seeded once. Repeated taps use measured offsets from each estimated contact and holds start before contact. Later jumps have fewer recordings.',
    progressionColumns:['jump','n','measuredM','releaseM','measuredBedMs','releaseTapBedMs','releaseHoldBedMs','airN','measuredAirMs','releaseAirMs'],
    progression:{
      gymHalf:progression(starts.filter(s=>s[0].power===.5&&s[0].bed==='gym')),
      bothGymsMax:progression(starts.filter(s=>s[0].power===1))
    },
    exampleColumns:['jump','previousTrick','powered','spaceDownMs','measuredM','releaseM','measuredBedMs','releaseTapBedMs','releaseHoldBedMs','measuredAirMs','releaseAirMs','tapLiftoffDriftMs','holdLiftoffDriftMs'],
    examples:['13_02','19_02','10_04','16_02','12_01'].map(id=>example(rows.filter(r=>r.id===id))),
    limits:'Comparisons do not identify a causal trick penalty. Incoming heights, jump power, timing and beds vary. No paired powered twist-only repeat exists beyond one backyard contact. Tramped has a single bed model. Simulations isolate vertical response for a successful feet landing and do not attempt the skill.'
  }
}

function markerStudy(){
  // Earlier checkouts kept this private fixture next to the old web app.
  // Read it in place when only the game sources have moved to web/.
  const timing=new URL('timing.json',import.meta.url)
  const {assumptions,runs}=read(existsSync(timing)?timing:new URL('../studies/physics/timing.json',import.meta.url))
  const height=px=>(px-assumptions.levelPx)/assumptions.pixelsPerMetre
  const trials=[]
  for(const {name,clock,contacts,flights,spaceScheduledS} of runs){
    if(!['build','repeat'].includes(name))continue
    assert.ok(contacts.every(c=>c.clearBoth&&!c.switched))
    const scale=clock.physicsPerDisplayS*ms
    const powered=contacts.filter(c=>c.mode==='powered')
    const coast=contacts.slice(powered.length)
    assert.ok(coast.every(c=>c.mode==='passive'))
    const incoming=height(contacts[0].fromPx)
    const events=contacts.map(c=>held(c.mode==='powered'))
    const replay=simulate(incoming,releaseDefaults.jump,events)
    // Reseed again at the last measured high point to remove the effect
    // of a different run-up when comparing passive height retention.
    const fromPeak=simulate(height(coast[0].fromPx),releaseDefaults.jump,coast.map(()=>({})))
    trials.push({name,spaceScheduledS,powered:powered.length,passive:coast.length,incoming,
      sourcePhysicsPerDisplayS:clock.physicsPerDisplayS,
      data:contacts.map((c,i)=>{
        const sim=replay[i],decay=fromPeak[i-powered.length]
        return [c.mode,height(c.toPx),sim?.height??null,decay?.height??null,
          c.belowS*scale,sim?.bedMs??null,flights[i+1].aboveS*scale,sim?.airMs??null]
      })})
  }
  return {
    basis:'Independent Space-only runs from timing.json with uninterrupted scheduled holds followed by full release. Marker height and converted times are estimates from display samples. The original power is unknown. Release uses its default, with one extra coast comparison starting at the measured peak before release. Zero means stopped and later nulls mean no more flights.',
    releaseJump:releaseDefaults.jump,levelPx:assumptions.levelPx,pixelsPerMetre:assumptions.pixelsPerMetre,
    columns:['mode','estimatedM','releaseM','releaseCoastFromMeasuredM','estimatedBedMs','releaseBedMs','estimatedAirMs','releaseAirMs'],trials
  }
}
function probe(){
  const h=2,power=.5
  const run=e=>simulate(h,power,[e])[0]
  const until=run({}).bedMs
  const tests=[{},held(true),{down:-95,up:-5},{down:-95,up:5},{down:5,up:10},
    {down:200,up:260},{down:300,up:350},{down:until-5},{down:until}]
  return {basis:'Tramped-only probes, input times relative to entry. The last two compare the final bed tick with no press before launch. No equivalent reference edge trials exist.',
    incomingM:h,power,cases:tests.map(e=>({...e,...run(e)}))}
}
export function study(){
  const raw=traces(),rows=raw.flatMap(t=>t.rows)
  for(const run of runs(rows))compareRun(run)
  return {
    source:'Numeric gameplay traces and timing.json. Heights in metres above estimated standing contact. All times simulated unless marked display. Triples are min, median, max.',
    traces:raw.length,taps:raw.reduce((s,t)=>s+t.pairs.length,0),measuredFeet:rows.length,
    method:'Interpolate contact crossings at 2.410 m for backyard and 2.518 m for gym beds, require a feet pose near the low point and a subsequent apex. Pose 5 indicates jump effort. Integrate airborne angular velocity around the camera axis, and measure change of twist. ReleaseFlight uses nearest 5 ms input ticks at recorded power.',
    timing:jumpTiming(rows),links:linkStudy(rows),held:markerStudy(),trampedOnly:probe()
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=study()
  writeFileSync(new URL('jump-runs.json',import.meta.url),
    JSON.stringify(result,(_,v)=>typeof v==='number'?Number(v.toFixed(4)):v)+'\n')
  console.log(result.traces,'recordings,',result.measuredFeet,'measured feet contacts,',result.links.tricks,'after tricks')
}

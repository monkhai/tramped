// Replay once and feed the very same solver samples to two scene graphs.
// Isolate placement from scheduling. check:frames covers browser wall time.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import './enable.mjs'
import {root,withRelease} from './release.mjs'
import {bodyMeter,poses} from '../web/flight.js'
import {SpringFlight} from '../web/spring-flight.js'
import {PlayableSpring,springFrame} from '../web/visuals/spring-frame.js'
import {strongHeightRun,strongTripleTuck,springDemo,seatDrop} from '../web/spring-demo.js'
import {session} from '../transition/session.js'
import {savedClips} from '../transition/saved-clips.mjs'

const meter=bodyMeter(),clips=session(poses,await savedClips()).clips
const high=strongHeightRun.settings
const game=(settings=high,Flight=SpringFlight)=>new Flight(settings,meter,clips)
const mm=m=>(1000*m).toFixed(2)

// Keep the full posed rig, sole support, fabric and measured centre of
// mass. Omit GPU submission, texture decoding and static gym furnishings.
// Only scene.js and its seat fitting differ in the control experiment.
async function scene(tmp,archived){
  const target=join(tmp,archived?'before.mjs':'after.mjs')
  await build({
    absWorkingDir:root,entryPoints:['web/scene.js'],bundle:true,outfile:target,
    platform:'node',format:'esm',loader:{'.bin':'binary','.png':'binary'},
    plugins:[{name:'contact-probe',setup(b){
      // Import the same solver and pose constants as the replay. The
      // archived seat-release animation identifies its origin by identity.
      b.onResolve({filter:/\/(spring-flight|flight|runtime)\.js$/},({path,resolveDir})=>
        ({path:join(resolveDir,path),external:true}))
      if(archived)b.onLoad({filter:/web\/(scene|visuals\/seat)\.js$/},({path})=>({
        contents:readFileSync(join(tmp,relative(root,path)),'utf8')
      }))
      b.onLoad({filter:/web\/gym\.js$/},()=>({contents:
        'import {Group} from "three";export function createGym(){return new Group()}'}))
      b.onResolve({filter:/^three$/},({namespace})=>namespace==='headless'?undefined:
        {path:'three',namespace:'headless'})
      b.onLoad({filter:/.*/,namespace:'headless'},()=>({resolveDir:root,contents:`
        export * from 'three'
        export class WebGLRenderer {shadowMap={};render(){}}
        export class TextureLoader {async loadAsync(){return {}}}
      `}))
    }}]
  })
  const {stage}=await import(pathToFileURL(target))
  return stage({width:1920,height:1080})
}

function run(before,after,name,settings,controls,end,first=0){
  const g=game(settings),supports=new Set(),bad=[new Set(),new Set()]
  let previous,compared=0,oldPeak=0,newPeak=0,oldReverse=0,newReverse=0
  const peak=(d,p)=>Math.max(Math.abs(d),p)
  for(let i=1;i<=40000;i++){
    controls(g)
    g.step()
    assert.ok(!g.fall,name+' missed at '+i)
    if(g.phase==='bed')supports.add(g.support)
    if(g.count>=first&&(g.phase==='bed'||g.hullY<.2||previous?.bed)){
      const a=before.render(g).com,b=after.render(g).com
      assert.ok(Number.isFinite(a)&&Number.isFinite(b))
      if(previous&&i===previous.i+1){
        const dy=g.airY-previous.y,da=a-previous.a,db=b-previous.b
        oldPeak=peak(da,oldPeak)
        newPeak=peak(db,newPeak)
        // A wrong-way step travels over 10 mm while the simulated body
        // travels in the opposite direction. Count each landing once.
        const landing=g.count-(g.phase==='air'&&g.v>0?1:0)
        if(da*dy<0&&Math.abs(da)>.010){oldReverse++;bad[0].add(landing)}
        if(db*dy<0&&Math.abs(db)>.010){newReverse++;bad[1].add(landing)}
        compared++
      }
      previous={i,y:g.airY,a,b,bed:g.phase==='bed'}
    }
    if(g.count>end)break
  }
  assert.equal(g.count,end+1)
  assert.ok(compared>40&&newPeak<.095,name+' peak '+mm(newPeak)+' mm')
  assert.equal(newReverse,0,name+' moved against the body by more than 10 mm')
  console.log(name,Array.from(supports).join('/'),compared+' intervals',
    'peak mm',mm(oldPeak),'→',mm(newPeak),'wrong-way steps',oldReverse,'→',newReverse,
    'affected contacts',bad[0].size,'→',bad[1].size)
  return {supports,bad,oldPeak,newPeak,newReverse,oldReverse}
}

const straight=g=>{if(g.phase==='ready')g.press('Space')}
function front(g){
  straight(g)
  if(g.phase==='bed'&&g.count===2){
    if(Math.round(g.t*1000)===20)g.press('ArrowRight')
    if(Math.round(g.t*1000)===210)g.release('ArrowRight')
  }
}
function bonus(g){
  straight(g)
  if(g.count&&g.stage==='fall'&&g.h<1.5&&g.h>.1)g.press('KeyS')
  else g.release('KeyS')
}
function coast(g){
  straight(g)
  if(g.count)g.release('Space')
}

// Hold a flip arrow 20 ms into contact number two, release on every
// possible tick from 5 to 750 ms later. Measure all valid outcomes. A
// missed landing goes to the separate fall controller and is counted too.
async function sweep(world,tmp){
  const {SpringFlight:Reference}=await import(pathToFileURL(join(tmp,'web/spring-flight.js')))
  const rows={feet:[],front:[],back:[]}
  let missed=0,ticks=0
  for(const settings of [{},high])for(const arrow of ['ArrowLeft','ArrowRight']){
    for(let hold=1;hold<=150;hold++){
      const g=game(settings),reference=game(settings,Reference)
      straight(g);straight(reference)
      let start,last,previous,awarded,travel=0,reverse=0,joint=0,peakAt
      for(let i=1;i<=2200;i++){
        if(!start&&g.count===2&&g.phase==='bed'&&Math.round(g.t*1000)===20){
          start=i
          g.press(arrow);reference.press(arrow)
        }
        if(i-start===hold){g.release(arrow);reference.release(arrow)}
        g.step();reference.step();ticks++
        for(const key of ['phase','stage','count','support','x','airY','v','angle','spin','peak']){
          if(g[key]!==reference[key])assert.fail(key+' changed at '+arrow+' hold '+hold+', tick '+i)
        }
        if(g.lastLanding!==awarded){
          assert.deepEqual(g.lastLanding,reference.lastLanding)
          awarded=g.lastLanding
        }
        if(g.fall){missed++;break}
        if(g.count<3||g.count===3&&g.v>=0&&g.phase==='air')continue
        const pose=springFrame(g).pose
        if(last)for(const k of ['shoulder','spread','elbow','knee']){
          joint=Math.max(joint,Math.abs(pose[k]-last[k]))
        }
        last=pose
        if(g.hullY<.25||g.phase==='bed'||g.count===4){
          const y=world.render(g).com
          if(previous&&previous.i+1===i){
            const step=y-previous.y
            assert.ok(Number.isFinite(step))
            if(Math.abs(step)>travel){travel=Math.abs(step);peakAt=i}
            if(step*(g.airY-previous.center)<0)reverse=Math.max(reverse,Math.abs(step))
          }
          previous={i,y,center:g.airY}
        }
        if(g.count===4&&g.t>.05){
          rows[g.liftoffSupport].push({travel,reverse,joint,hold,arrow,high:settings===high,peakAt})
          break
        }
      }
    }
  }
  let total=missed
  for(const [kind,group] of Object.entries(rows)){
    const worst=k=>group.reduce((a,b)=>a[k]>=b[k]?a:b)
    total+=group.length
    console.log(kind,group.length,'landings, peak mm',mm(worst('travel').travel),
      'reverse mm',mm(worst('reverse').reverse),'joint degrees',worst('joint').joint.toFixed(2))
    assert.ok(worst('joint').joint<14,JSON.stringify(worst('joint')))
    assert.ok(worst('travel').travel<.095,JSON.stringify(worst('travel')))
    assert.ok(worst('reverse').reverse<.010,JSON.stringify(worst('reverse')))
  }
  console.log(missed,'misses of',total,'attempts,',ticks,'ticks matched the archived controller')
  assert.equal(total,600)
  assert.equal(missed,365)
  assert.deepEqual([rows.feet.length,rows.front.length,rows.back.length],[52,92,91])
}

await withRelease(async tmp=>{
  const before=await scene(tmp,true),after=await scene(tmp,false)
  if(process.argv.includes('--sweep'))await sweep(after,tmp)
  const check=(...args)=>run(before,after,...args)
  const plain=check('High Bounce',high,straight,30,1)
  assert.equal(plain.bad[0].size,30)
  assert.equal(plain.newReverse,0)
  assert.ok(plain.oldPeak>.38&&plain.newPeak<.060)
  assert.ok(check('Seat',high,seatDrop.input,4).supports.has('seat'))
  assert.ok(check('Pullover',{},springDemo.input,4).supports.has('back'))
  assert.ok(check('Stomach',{},front,3).supports.has('front'))
  check('Triple tuck',high,strongTripleTuck.input,3)
  check('Twists',high,strongHeightRun.input,8)
  check('Tuck boost',high,bonus,8)
  check('Coasting',high,coast,16)
})

// Clear flight only. Compare each travelled distance with its own smooth
// gravity parabola. Symplectic Euler puts instantaneous velocity a half
// step below the stored velocity. Shift the buffered reference by one tick.
const jitter=[8,12,9,17,23,8.3,9,33,47,5,11,9,17]
for(const hz of [25,30,50,59.94,60,90,120,144,165,240,360,480,0]){
  const g=game(high,PlayableSpring)
  straight(g)
  let t=0,last,n=0,oldErr=0,newErr=0,oldHeld=0,newHeld=0
  for(let i=0;t<30;i++){
    const dt=hz?1/hz:jitter[i%jitter.length]/1000
    g.advance(dt)
    t+=dt
    const f=springFrame(g)
    if(last&&last.count===g.count&&Math.min(last.h,g.h)>1&&Math.abs(g.v)>3){
      const elapsed=dt*g.timeScale
      const speed=last.v-g.gravity*(g.stepSize/2+last.buffer)
      const ideal=(speed-g.gravity*elapsed/2)*elapsed
      const buffered=ideal+g.gravity*g.stepSize*elapsed
      oldErr+=(g.airY-last.y-ideal)**2
      newErr+=(f.airY-last.drawn-buffered)**2
      if(g.airY===last.y)oldHeld++
      if(f.airY===last.drawn)newHeld++
      n++
    }
    last={h:g.h,count:g.count,v:g.v,buffer:g.buffer,y:g.airY,drawn:f.airY}
  }
  const rms=sum=>Math.sqrt(sum/n)
  console.log(hz||'mixed',n+' intervals, flight RMS mm',mm(rms(oldErr)),'→',mm(rms(newErr)),
    'repeats',oldHeld,'→',newHeld)
  assert.ok(n>250&&rms(newErr)<.00005&&newHeld===0)
}

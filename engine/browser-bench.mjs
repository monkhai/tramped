// Optional local Chromium benchmark. Both builds run inside one page.
// Omit startup, asset decoding and GPU drawing from all measurements.
import {build} from 'esbuild'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {withRelease,root,release} from './release.mjs'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const baseline=process.env.BASELINE_ROOT&&resolve(process.env.BASELINE_ROOT)

function workload(directory,name){
  const modules={flight:'flight',spring:'spring-flight',demo:'spring-demo',
    dmt:'dmt/pass',dReplay:'dmt/replay',tReplay:'tumbling/replay',
    visuals:'visuals/rig',anatomy:'anatomy'}
  const imports=Object.entries(modules).map(([key,file])=>
    'import * as '+name+key+' from '+JSON.stringify(join(directory,'web',file+'.js')))
  const entries=Object.keys(modules).map(key=>key+':'+name+key)
  if(baseline){
    // Each checkout needs its own runtime, solver and mesh packet format.
    imports.push('import '+JSON.stringify(join(directory,'engine/browser.js')),
      'import * as '+name+'frame from '+JSON.stringify(join(directory,'studies/trampoline/model.js')))
    entries.push('frame:'+name+'frame')
  }
  return [...imports,'globalThis.'+name+'={'+entries.join(',')+'}'].join('\n')
}

async function bundle(path){
  const contents=[
    'import "./engine/browser.js"',
    'import {poseSequence} from "./engine/poses.js"',
    'globalThis.samples=poseSequence()',
    workload(path,'original'),workload(root,'current')
  ].join('\n')
  const result=await build({stdin:{contents,resolveDir:root},
    bundle:true,write:false,format:'iife',minify:true,target:'es2021',
    loader:{'.bin':'binary','.png':'dataurl','.wasm':'binary'}})
  return result.outputFiles[0].text
}

function benchmark(){
  const {original,current,samples}=globalThis
  const games=[original,current]
  for(const m of games){
    m.meter=m.flight.bodyMeter()
    m.rig=m.visuals.displayRig()
  }
  function run(name,prepare,repeats=1){
    const times=[[],[]]
    for(let trial=0;trial<9;trial++){
      const result=[]
      for(const index of trial%2?[1,0]:[0,1]){
        const job=prepare(games[index])
        const start=performance.now()
        for(let t=0;t<repeats;t++)result[index]=job()
        const ms=performance.now()-start
        if(trial>=2)times[index].push(ms)
      }
      if(JSON.stringify(result[0])!==JSON.stringify(result[1]))throw Error('Different results for '+name)
    }
    const [x,y]=times.map(values=>values.sort((a,b)=>a-b)[3])
    console.log(name+' · '+x.toFixed(2)+' → '+y.toFixed(2)+' ms · '+(x/y).toFixed(2)+'×')
  }
  run('High Bounce, 3648 steps',m=>{
    const demo=m.demo.strongHeightRun
    const game=new m.spring.SpringFlight(demo.settings,m.meter)
    if(!!game.dynamics.solver!==(m===current||!!m.frame))throw Error('Unexpected spring backend')
    return ()=>{
      for(let t=0;t<3648;t++){demo.input(game);game.step()}
      return [game.count,game.h,game.angle,game.t]
    }
  })
  for(const spotter of [false,true])run(spotter?'Spotter':'Mount',m=>{
    const game=new m.dmt.Pass({spotter},m.meter)
    return ()=>{
      for(let t=0;t<3500&&!game.ended;t++){m.dReplay.example(game);game.step()}
      return [game.outcome,game.total]
    }
  })
  for(const mode of ['hold','tap'])run('Tumbling '+mode+', three passes',m=>()=>{
    const result=m.tReplay.example(mode,m.meter)
    return [result.frames.at(-1).outcome,result.inputs.length]
  },3)
  run('Inertia, '+samples.length*20+' queries',m=>()=>{
    let value=0
    for(const {pose} of samples)value+=m.meter(pose,.617)
    return value
  },20)
  run('Foot contact, '+samples.length*20+' queries',m=>()=>{
    let value=0
    for(const {pose} of samples)value+=m.meter.sole(pose,.48,1.5).dx
    return value
  },20)
  for(const athlete of original.frame?['male','female']:['male']){
    if(athlete==='female')for(const m of games)m.rig=m.visuals.displayRig(athlete)
    run(athlete+' mesh, '+samples.length+' poses',m=>()=>{
      let value=0
      for(const {pose,legs,name} of samples){
        m.rig.applyPose(pose,false,legs)
        if(name==='seat')m.rig.plantHands((x,z)=>-.18+.05*Math.sin(x*2+z),.84)
        value+=m.anatomy.measure(m.rig,'center').center.y
      }
      return value
    })
  }
  // The desktop kit is skinned on the GPU. Measure the CPU work it still
  // needs on every frame, including the rotated sole contact calculation.
  if(original.visuals.castRig)for(const athlete of ['male','female']){
    for(const m of games)m.cast=m.visuals.castRig(athlete)
    run(athlete+' desktop pose and contact, '+samples.length*10+' poses',m=>()=>{
      let value=0
      for(const [i,{pose,legs}] of samples.entries()){
        m.cast.applyPose(pose,false,legs)
        m.cast.root.rotation.z=i*.31
        m.cast.root.updateMatrixWorld(true)
        const {footX,minY}=m.anatomy.sockSupport(m.cast)
        value+=m.anatomy.measure(m.cast,'center').center.y+footX+minY
      }
      return value
    },10)
  }
  if(original.frame){
    const grids=samples.map((_,i)=>({columns:10,rows:6,
      heights:Float64Array.from({length:60},(_,j)=>Math.sin(j*.32+i*.27)*(.64-i*.002))}))
    for(const m of games)m.bed=m.frame.createTrampoline()
    run('Bed and springs, '+grids.length*10+' updates',m=>()=>{
      let value=0
      const p=m.bed.bed.geometry.attributes.position
      for(const grid of grids){
        m.bed.setSurface(grid)
        value+=p.getY(p.count>>1)
      }
      return value
    },10)
  }
}

async function compare(path){
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
  try{
    console.log('Chromium '+browser.version()+' · '+(baseline||release.slice(0,7))+' → current · median of seven runs')
    const page=await browser.newPage()
    page.on('console',msg=>console.log(msg.text()))
    await page.addScriptTag({content:await bundle(path)})
    await page.evaluate(benchmark)
  }finally{await browser.close()}
}

if(baseline){
  for(const dir of [baseline,root]){
    const {verifyWasm}=await import(pathToFileURL(join(dir,'engine/source.mjs')))
    verifyWasm()
  }
  await compare(baseline)
}else await withRelease(compare)

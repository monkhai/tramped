// Optional local Chromium benchmark. Both builds run inside one page.
// Omit startup, asset decoding and GPU drawing from all measurements.
import {build} from 'esbuild'
import {join} from 'node:path'
import {withRelease,root,release} from './release.mjs'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')

function workload(directory,name){
  const modules={flight:'flight',spring:'spring-flight',demo:'spring-demo',
    dmt:'dmt/pass',dReplay:'dmt/replay',tReplay:'tumbling/replay',
    visuals:'visuals/rig',anatomy:'anatomy'}
  const imports=Object.entries(modules).map(([key,file])=>
    'import * as '+name+key+' from '+JSON.stringify(join(directory,'web',file+'.js')))
  const entries=Object.keys(modules).map(key=>key+':'+name+key)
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
    if(!!game.dynamics.solver!==(m===current))throw Error('Unexpected spring backend')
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
  run('Athlete mesh, '+samples.length+' poses',m=>()=>{
    let value=0
    for(const {pose,wrap,legs,name} of samples){
      m.rig.applyPose(pose,false,wrap,legs)
      if(name==='seat')m.rig.plantHands((x,z)=>-.18+.05*Math.sin(x*2+z),.84)
      value+=m.anatomy.measure(m.rig,'center').center.y
    }
    return value
  })
}

await withRelease(async path=>{
  const browser=await chromium.launch({headless:true})
  try{
    console.log('Chromium '+browser.version()+' · '+release.slice(0,7)+' → current · median of seven runs')
    const page=await browser.newPage()
    page.on('console',msg=>console.log(msg.text()))
    await page.addScriptTag({content:await bundle(path)})
    await page.evaluate(benchmark)
  }finally{await browser.close()}
})

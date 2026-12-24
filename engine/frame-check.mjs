// Compare the actual offline WebGL canvases, both rendered by the same
// software GPU. No recorded video, reference PNG files or local server.
import {execFileSync} from 'node:child_process'
import {appendFileSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import png from 'pngjs'
import {withRelease,root} from './release.mjs'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const frames={
  trampoline:[.12,.42,1,1.6,2,2.36,2.60,3.11,4,4.7],
  release:[.12,.42,1,1.6,2,2.36,2.60,3.11,4,4.7],
  dmt:[713,715,725,808,964,1192,1378,1585],
  tumbling:[150,350,536,795,880,1125,1429,1554,1694]
}

function clock(){
  let time=300,issued=0
  const pending=new Map()
  window.requestAnimationFrame=fn=>{pending.set(++issued,fn);return issued}
  window.cancelAnimationFrame=id=>pending.delete(id)
  Object.defineProperty(performance,'now',{value:()=>time})
  window.readyToDraw=()=>pending.size>0
  window.draw=ms=>{
    const callbacks=Array.from(pending.values())
    pending.clear()
    time+=ms
    for(const fn of callbacks)fn(time)
  }
}

async function capture(browser,directory,game,samples,fallback=false,{query='',athlete='male'}={}){
  const page=await browser.newPage({viewport:{width:900,height:550},deviceScaleFactor:1})
  const errors=[],images=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(clock)
    // Compare the new spring contact poses with the JS physics fallback
    // in the same renderer. The archive still has the old contact pop.
    if(fallback)await page.addInitScript(()=>{window.WebAssembly=undefined})
    const free=game==='trampoline'||game==='release'
    const path=join(directory,'web',free?'':game,'index.html')
    if(free)query=game==='release'?'?start=1&feel=release':'?start=1&feel=spring&bed=return&stats=max&demo=seat'
    const url=pathToFileURL(path)
    url.search=query
    if(athlete==='female')url.searchParams.set('athlete',athlete)
    await page.goto(url.href)
    if(game==='release'&&directory===root){
      // The archive predates the taller arena picker. Match its canvas
      // size and wait for the renderer to pick up the layout change.
      await page.addStyleTag({content:'.arena-controls{display:none!important}'})
      await page.waitForFunction(()=>{
        const canvas=document.querySelector('canvas')
        return canvas.height===canvas.clientHeight
      },null,{polling:80})
    }
    await page.waitForFunction(()=>window.readyToDraw(),null,{timeout:45000,polling:80})
    await page.evaluate(([free,game])=>{
      window.draw(0)
      if(game==='release'){
        const e=new KeyboardEvent('keydown',{code:'Space',bubbles:true})
        Object.defineProperty(e,'timeStamp',{value:performance.now()})
        document.body.dispatchEvent(e)
      }
      if(!free){document.querySelector('#watch').click();window.draw(5)}
    },[free,game])
    let previous=0
    for(const sample of samples){
      const raw=await page.evaluate(([game,from,to])=>{
        if(game==='trampoline'||game==='release'){
          // The demo advances at most 200 ms on each animation frame.
          while(to-from>.201){window.draw(200);from+=.2}
          window.draw((to-from)*1000)
        }else{
          const slider=document.querySelector(game==='dmt'?'#seek':'#timeline')
          slider.value=to
          slider.dispatchEvent(new Event('input',{bubbles:true}))
          window.draw(17)
        }
        // Read before the WebGL drawing buffer is presented and cleared.
        return document.querySelector('canvas').toDataURL()
      },[game,previous,sample])
      previous=sample
      const data=Buffer.from(raw.split(',')[1],'base64')
      assert.ok(data.length>50000,game+' produced an empty image')
      images.push(png.PNG.sync.read(data))
    }
    assert.deepEqual(errors,[])
    return images
  }finally{await page.close()}
}

// Same wall timestamps and input for the archived High Bounce link and
// current Free Play. The old canvas really did show the opposite motion
// even when both controllers returned the same landing and bounce.
async function contactSamples(browser,directory,mode='bed'){
  const page=await browser.newPage({viewport:{width:900,height:550}})
  try{
    await page.addInitScript(clock)
    if(mode==='camera')await page.addInitScript(trackCamera)
    const url=pathToFileURL(join(directory,'web/index.html')).href
    await page.goto(url+(directory===root?'':'?start=1&feel=spring&bed=return&stats=max'))
    await page.waitForFunction(()=>window.readyToDraw()&&document.querySelector('canvas')?.dataset.phase==='ready',
      null,{timeout:45000,polling:80})
    const values=await page.evaluate(mode=>{
      function key(code,down=true){
        const e=new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true})
        Object.defineProperty(e,'timeStamp',{value:performance.now()})
        document.body.dispatchEvent(e)
      }
      const canvas=document.querySelector('canvas')
      let previous=0
      function sample(tick){
        const ms=tick*5/.732026+.0001
        while(ms-previous>650){window.draw(650);previous+=650}
        window.draw(ms-previous)
        previous=ms
        const {bounce,phase,feel,support,centerX,centerY}=canvas.dataset
        return {bounce,phase,feel,support,y:Number(centerY),...window.projectCentre?.(+centerX,+centerY)}
      }
      window.draw(0)
      key('Space')
      if(mode==='camera')return Array.from({length:40},(_,i)=>sample(2740+i*10))
      if(mode==='bed')return [2700,2700.5,2701,2702].map(sample)
      sample(965)
      key('KeyD')
      const landing=sample(1312)
      key('KeyD',false)
      return [landing,...[1697.999,1698,1698.25,1698.5,1698.75,1699].map(sample)]
    },mode)
    if(mode==='camera'){
      let rising=0,falling=0
      for(const [i,{bounce,phase,y,screen,lens}] of values.entries()){
        assert.equal(bounce,'7')
        assert.equal(phase,'air')
        assert.ok(Number.isFinite(screen)&&Math.abs(screen)<1)
        assert.equal(lens,values[0].lens,'Zoom changed during an ordinary bounce')
        if(!i)continue
        const prev=values[i-1],dy=y-prev.y
        if(Math.abs(dy)<.001)continue
        assert.ok((screen-prev.screen)*dy>0,'Camera overtook the body near step '+(2740+10*i))
        if(dy>0)rising++
        else falling++
      }
      assert.ok(rising>=18&&falling>=18)
      return
    }
    if(mode==='seat'){
      assert.equal(values.shift().support,'seat')
      assert.equal(values[0].phase,'air')
      assert.ok(values[0].y>.85)
      values.slice(1).forEach(({y,support,phase,bounce},i)=>{
        assert.equal(bounce,'4')
        assert.equal(phase,'bed')
        assert.equal(support,'feet')
        assert.ok(Math.abs(y-values[i].y)<.02,'Seat pose reappeared at foot contact')
      })
      return
    }
    for(const {bounce,phase,feel,y} of values){
      assert.equal(feel,'spring')
      assert.equal(phase,'bed')
      assert.equal(bounce,'6')
      assert.ok(Number.isFinite(y))
    }
    return values.map(row=>row.y)
  }finally{await page.close()}
}

// Read the matrices actually submitted by the offline game. Shadow passes
// use an orthographic projection. Three caches uniforms by shader program.
function trackCamera(){
  const gl=WebGL2RenderingContext.prototype
  const locate=gl.getUniformLocation,upload=gl.uniformMatrix4fv
  const uniforms=new WeakMap(),lenses=new WeakMap()
  let v,p
  gl.getUniformLocation=function(program,name){
    const loc=locate.apply(this,arguments)
    if(loc&&(name==='viewMatrix'||name==='projectionMatrix'))uniforms.set(loc,{program,name})
    return loc
  }
  gl.uniformMatrix4fv=function(loc,transpose,data){
    const u=uniforms.get(loc)
    if(u?.name==='projectionMatrix')lenses.set(u.program,data.slice())
    if(u?.name==='viewMatrix'&&lenses.get(u.program)?.[11]===-1){
      v=data.slice()
      p=lenses.get(u.program)
    }
    return upload.apply(this,arguments)
  }
  window.projectCentre=(x,y)=>{
    const height=v[1]*x+v[5]*y+v[13],depth=v[2]*x+v[6]*y+v[14]
    return {screen:-p[5]*height/depth-p[9],lens:p[5]}
  }
}

// The archived Release controller, pose and camera still provide the pixel
// reference. Give its temporary scene the same apparatus and floor shadows
// after the original prebuilt page has reproduced the High Bounce bug.
function rebuildReleaseScene(directory){
  const path=join(directory,'web/scene.js')
  const scene=readFileSync(path,'utf8')
    .replace("'../studies/trampoline/model.js'",JSON.stringify(join(root,'studies/trampoline/model.js')))
    .replace("'./gym.js'",JSON.stringify(join(root,'web/gym.js')))
  writeFileSync(path,scene)
  execFileSync(process.execPath,['web/build.mjs'],{cwd:directory,stdio:'inherit'})
}

await withRelease(async directory=>{
  // The archive always wears its default singlet. Give just that material
  // today's print and crest, keeping the original cut, shading and rig.
  for(const file of ['team-kit.js','fiber.png'])
    copyFileSync(join(root,'web/visuals',file),join(directory,'web/visuals',file))
  appendFileSync(join(directory,'web/visuals/skin.js'),`
    import {teamFabric,singletPrint} from './team-kit.js'
    skinSurface.parameters+=teamFabric
    skinSurface.waist=singletPrint('true')
  `)
  // Keep the archived Double Mini controller, solver, course, pose and camera.
  // Only give its temporary build the same equipment artwork as the current
  // renderer. The geometry and suspension have independent dimension tests.
  for(const name of ['apparatus','dimensions','frame','materials']){
    const path='web/dmt/'+name+'.js'
    copyFileSync(join(root,path),join(directory,path))
  }
  // Trampoline ships prebuilt. Compile the other two offline pages using
  // their original scripts and the same Three.js version as the new game.
  for(const game of ['dmt','tumbling'])
    execFileSync(process.execPath,['web/'+game+'/build.mjs'],{cwd:directory,stdio:'inherit'})
  const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
  try{
    const a=await contactSamples(browser,directory),b=await contactSamples(browser,root)
    assert.equal(a[0],a[1],'Expected the archive to repeat a frame at a half step')
    assert.ok(a[2]-a[0]>.35,'The old contact discontinuity was not reproduced')
    assert.ok(b[0]<b[1]&&b[1]<b[2]&&b[2]<b[3],'Contact reversed or froze between draws')
    assert.ok(b[2]-b[0]<.025&&b[3]-b[2]<.025,'Contact moved too far in one step')
    const cm=ys=>((ys[2]-ys[0])*100).toFixed(2)
    console.log('High Bounce · contact step 2701 · '+cm(a)+' cm archived, '+cm(b)+' cm fixed')
    await contactSamples(browser,root,'seat')
    console.log('Seat drop · continuous return to feet across step 1698')
    await contactSamples(browser,root,'camera')
    console.log('Side camera · one lens, matching world and screen motion through jump 7')
    // The new run, hurdle and first block use the same replay in both
    // renderers. Compare with the archive again as the bed unloads.
    const run=[120,284,354,520,567,596,620,650,674,678,680,692,704,709]
    const wasmRun=await capture(browser,root,'dmt',run)
    const fallbackRun=await capture(browser,root,'dmt',run,true)
    run.forEach((tick,i)=>assert.ok(wasmRun[i].data.equals(fallbackRun[i].data),
      'Double Mini approach differs between Wasm and JS at '+tick))
    console.log('dmt approach · '+run.length+' identical frames vs JS fallback')
    // Both contacts, their releases, the two peaks and the final landing.
    const worlds=[678,693,710,874,1040,1058,1071,1079,1248,1431]
    const powered=await capture(browser,root,'dmt',worlds,false,{query:'?bed=worlds'})
    const fallback=await capture(browser,root,'dmt',worlds,true,{query:'?bed=worlds'})
    worlds.forEach((tick,i)=>assert.ok(powered[i].data.equals(fallback[i].data),
      'Worlds rebound differs between Wasm and JS at '+tick))
    console.log('dmt Worlds · '+worlds.length+' identical frames vs JS fallback')
    rebuildReleaseScene(directory)
    for(const [game,samples] of Object.entries(frames)){
      const spring=game==='trampoline'
      const a=await capture(browser,spring?root:directory,game,samples,spring)
      const b=await capture(browser,root,game,samples)
      for(let i=0;i<samples.length;i++){
        assert.equal(a[i].width,b[i].width)
        assert.equal(a[i].height,b[i].height)
        assert.ok(a[i].data.equals(b[i].data),game+' image changed at '+samples[i])
      }
      console.log(game+' · '+samples.length+' identical frames vs '+(spring?'JS fallback':'archived game'))
      if(spring||game==='dmt'){
        // Sample the new mesh at the same instants, including a landing.
        const ticks=samples.filter((_,i)=>i%3===0)
        const wasm=await capture(browser,root,game,ticks,false,{athlete:'female'})
        const js=await capture(browser,root,game,ticks,true,{athlete:'female'})
        ticks.forEach((t,i)=>{
          assert.ok(wasm[i].data.equals(js[i].data),game+' female differs between Wasm and JS at '+t)
          assert.ok(!wasm[i].data.equals(b[samples.indexOf(t)].data),game+' ignored the female gymnast at '+t)
        })
        console.log(game+' · '+ticks.length+' female frames match JS fallback and differ from the default')
      }
    }
  }finally{await browser.close()}
},['web/index.html','web/build.mjs','web/template.html','web/hud.css',
  'web/visuals/viewer.html','web/visuals/viewer.css','design/reference-turns/*.png',
  'web/*/build.mjs','web/*/template.html','web/*/game.css',
  'web/visuals/*.png','web/visuals/*.bin','transition/saved-clips.mjs','design/transitions/*.json'])

// Compare the actual offline WebGL canvases, both rendered by the same
// software GPU. No recorded video, reference PNG files or local server.
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import png from 'pngjs'
import {withRelease,root} from './release.mjs'

const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const frames={
  trampoline:[.12,.42,1,1.6,2,2.36,2.60,3.11,4,4.7],
  dmt:[120,520,650,808,964,1192,1378,1585],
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

async function capture(browser,directory,game,samples){
  const page=await browser.newPage({viewport:{width:900,height:550},deviceScaleFactor:1})
  const errors=[],images=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(clock)
    const free=game==='trampoline'
    const path=join(directory,'web',free?'':game,'index.html')
    const query=free?'?start=1&feel=spring&bed=return&stats=max&demo=seat':''
    await page.goto(pathToFileURL(path).href+query)
    await page.waitForFunction(()=>window.readyToDraw(),null,{timeout:45000,polling:80})
    await page.evaluate(free=>{
      window.draw(0)
      if(!free){document.querySelector('#watch').click();window.draw(5)}
    },free)
    let previous=0
    for(const sample of samples){
      const raw=await page.evaluate(([game,from,to])=>{
        if(game==='trampoline'){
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

await withRelease(async directory=>{
  // Trampoline ships prebuilt. Compile the other two offline pages using
  // their original scripts and the same Three.js version as the new game.
  for(const game of ['dmt','tumbling'])
    execFileSync(process.execPath,['web/'+game+'/build.mjs'],{cwd:directory,stdio:'inherit'})
  const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
  try{
    for(const [game,samples] of Object.entries(frames)){
      const a=await capture(browser,directory,game,samples)
      const b=await capture(browser,root,game,samples)
      for(let i=0;i<samples.length;i++){
        assert.equal(a[i].width,b[i].width)
        assert.equal(a[i].height,b[i].height)
        assert.ok(a[i].data.equals(b[i].data),game+' image changed at '+samples[i])
      }
      console.log(game+' · '+samples.length+' identical frames')
    }
  }finally{await browser.close()}
},['web/index.html','web/*/build.mjs','web/*/template.html','web/*/game.css',
  'web/visuals/*.png','web/visuals/*.bin','transition/saved-clips.mjs','design/transitions/*.json'])

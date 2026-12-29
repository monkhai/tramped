// Optional hardware check. Run with CHROMIUM_PATH and playwright-core.
// Sample the actual baked panoramas in the player's WebGPU and CPU paths.
// A direct hemisphere integral gives a reference on each grid. Comparing
// downsampled images instead would mistake subpixel lights for GPU errors.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {DataUtils} from 'three'
import {splitLighting} from '../../web/film/irradiance.js'
import {build} from 'esbuild'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')

const web=new URL('../../web/',import.meta.url)
const {probes:images}=splitLighting(await readFile(new URL('film/assets/lighting.bin',web)))
const bundle=await build({
  entryPoints:[fileURLToPath(new URL('visuals/radiance.js',web))],
  bundle:true,write:false,format:'iife',globalName:'study'
})

// Evaluate all pixels, without pairing antipodes or using shader code.
function rays(image){
  assert.equal(image.length,128*64*4)
  return Array.from({length:128*64},(_,k)=>{
    const lat=Math.PI*(.5-(Math.floor(k/128)+.5)/64)
    const long=2*Math.PI*((k%128+.5)/128-.5)
    const w=Math.cos(lat),e=image[k*4+3]
    return {x:w*Math.sin(long),y:Math.sin(lat),z:-w*Math.cos(long),w,
      rgb:[0,1,2].map(c=>e?image[4*k+c]*2**(e-136):0)}
  })
}

function integral(sky,u,v,roughness4){
  let x=2*u-1,y=2*v-1,z=1-Math.abs(x)-Math.abs(y)
  if(z<0)[x,y]=[Math.sign(x)*(1-Math.abs(y)),Math.sign(y)*(1-Math.abs(x))]
  const length=Math.hypot(x,y,z),rgb=[0,0,0]
  let total=0
  for(const ray of sky){
    const c=(x*ray.x+y*ray.y+z*ray.z)/length
    if(c<=0)continue
    const halfCos2=(1+c)*.5
    const weight=ray.w*c/(1+(roughness4-1)*halfCos2)**2
    total+=weight
    for(let i=0;i<3;i++)rgb[i]+=weight*ray.rgb[i]
  }
  return rgb.map(n=>n/total)
}

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-gpu',...process.platform==='darwin'?['--use-angle=metal']:[]]})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text())})
  // Give WebGPU a secure context. Serve the entire page in memory.
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Light</title>'}))
  await page.goto('https://localhost/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const results=await page.evaluate(async inputs=>{
    const panoramas=inputs.map(image=>Uint8Array.from(atob(image),c=>c.charCodeAt(0)))
    async function sample(gpu){
      const start=performance.now()
      const {size,pixels}=await study.radiance(gpu,panoramas)
      const ms=performance.now()-start
      const points=[],side=size+2
      const indices=[1,2,Math.round(.23*size),size/2,size/2+1,Math.round(.84*size),size-1,size]
      for(let room=0;room<panoramas.length;room++)for(let lobe=0;lobe<3;lobe++){
        for(const y of indices)for(const x of indices){
          const i=4*((room*side+y)*3*side+lobe*side+x)
          points.push({room,lobe,u:(x-.5)/size,v:(y-.5)/size,rgba:Array.from(pixels.subarray(i,i+4))})
        }
      }
      return {ms,size,points}
    }
    return [await sample(navigator.gpu),await sample(null)]
  },images.map(bytes=>bytes.toString('base64')))
  assert.deepEqual(errors,[])
  assert.deepEqual(results.map(r=>r.size),[128,64],'WebGPU and portable filters must both run')
  const skies=images.map(rays)
  for(const {size,ms,points} of results){
    let worst=0
    for(const {room,lobe,u,v,rgba} of points){
      const exact=integral(skies[room],u,v,[.008,.06,1][lobe])
      assert.equal(rgba[3],0x3c00)
      exact.forEach((value,i)=>{
        const computed=DataUtils.fromHalfFloat(rgba[i])
        const error=Math.abs(computed-value)/Math.max(value,.001)
        assert.ok(error<.002,JSON.stringify({room,lobe,u,v,computed,value}))
        worst=Math.max(worst,error)
      })
    }
    console.log(size,'px',ms.toFixed(1),'ms',points.length,'RGB samples, maximum relative error',worst.toPrecision(3))
  }
}finally{
  await browser.close()
}

// Export the home and Settings illustrations together so the athlete stays
// registered across the transition. iOS supplies the interactive controls.
import {mkdir,writeFile} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const folder=new URL('../web/home/',import.meta.url)
const output=new URL('./modules/arena/ios/HomePosters/',import.meta.url)
await mkdir(output,{recursive:true})
const read=(file,encoding)=>readFileSync(new URL(file,folder),encoding)
const css=read('home.css','utf8')
const variants=process.argv.includes('--male')?['']:process.argv.includes('--female')?['-female']:['','-female']
const poster=variant=>read('index.html','utf8').split('<body>')[1].split('</body>')[0]
  .replace(/data-pose="(tuck|entry)"/g,(_,pose)=>'src="/assets/'+pose+variant+'.webp"')
  .replace(/src="\/assets\/([^"]+\.(webp|svg))"/g,(_,file,type)=>
    'src="data:image/'+(type==='svg'?'svg+xml':'webp')+';base64,'+read('assets/'+file).toString('base64')+'"')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try{
  for(const [shape,w,h] of [['tall',402,874],['compact',375,667]]){
    for(const wide of [false,true]){
      const width=wide?h:w,height=wide?w:h
      const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:2.5,reducedMotion:'reduce'})
      for(const variant of variants){
        await page.setContent(`<!doctype html>
        <style>${css}
          .go,header button,.preferences-panel{visibility:hidden}
          .done{outline:none!important}
          /* Native Settings has its own controls. Keep the Home crop. */
          body:has(#preferences[open]){--poster-height:100dvh}
          :root{--top:7.8dvh}
          @media(orientation:landscape){:root{--top:6dvh;--left:8vw;--right:8vw}}
        </style><body>${poster(variant)}</body>`)
        await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('img[src]'),img=>img.decode())))
        const suffix=variant+'-'+shape+'-'+(wide?'landscape':'portrait')+'.jpg'
        const save=async screen=>writeFile(new URL(screen+suffix,output),
          await page.screenshot({type:'jpeg',quality:90,animations:'disabled'}))
        await save('home')
        await page.evaluate(()=>document.querySelector('#preferences').showModal())
        await save('settings')
      }
      await page.close()
    }
  }
}finally{await browser.close()}

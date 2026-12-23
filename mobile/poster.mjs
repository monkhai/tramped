// Export the home illustrations and lettering. UIKit supplies the buttons.
import {mkdir,writeFile} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright-core')
const folder=new URL('../web/home/',import.meta.url)
const output=new URL('./modules/arena/ios/HomePosters/',import.meta.url)
await mkdir(output,{recursive:true})
const read=(file,encoding)=>readFileSync(new URL(file,folder),encoding)
const css=read('home.css','utf8')
const body=read('index.html','utf8').split('<body>')[1].split('<dialog')[0]
  .replace(/src="\/assets\/([^"]+\.(webp|svg))"/g,(_,file,type)=>
    'src="data:image/'+(type==='svg'?'svg+xml':'webp')+';base64,'+read('assets/'+file).toString('base64')+'"')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try{
  for(const [shape,w,h] of [['tall',402,874],['compact',375,667]]){
    for(const wide of [false,true]){
      const width=wide?h:w,height=wide?w:h
      const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:2.5,reducedMotion:'reduce'})
      await page.setContent(`<!doctype html>
        <style>${css}
          .go,header button{visibility:hidden}
          :root{--top:7.8dvh}
          @media(orientation:landscape){:root{--top:6dvh;--left:8vw;--right:8vw}}
        </style><body>${body}</body>`)
      await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
      const file='home-'+shape+'-'+(wide?'landscape':'portrait')+'.jpg'
      await writeFile(new URL(file,output),await page.screenshot({type:'jpeg',quality:90,animations:'disabled'}))
      await page.close()
    }
  }
}finally{await browser.close()}

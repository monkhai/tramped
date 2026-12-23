import {readFileSync} from 'node:fs'

// Use the same split-poster composition as the website. Keep every asset
// inside the bundled page so the launch menu works fully offline.
const folder=new URL('../web/home/',import.meta.url)
const read=(file,encoding)=>readFileSync(new URL(file,folder),encoding)

export function nativePoster(){
  return read('index.html','utf8')
    .replace(/  <link rel="icon"[^>]+>\s*/,'')
    .replace(/<script>[\s\S]*?<\/script>/,'')
    .replace('<script type="module" src="/home.js"></script>','')
    .replace('<link rel="stylesheet" href="/home.css">',()=>`<style>${read('home.css','utf8')}
      .poster[aria-disabled] .go{opacity:.55}
      .poster[aria-disabled]{cursor:default;pointer-events:none}
    </style>`)
    .replace(/    <button id="sound"[\s\S]*?<\/button>\s*/,'')
    .replace(' aria-haspopup="dialog" aria-controls="preferences"','')
    .replace(/  <dialog id="preferences"[\s\S]*?<\/dialog>/,'')
    .replace('href="/trampoline.html"','href="tramped-home://play"')
    .replace(/<a class="poster mini"[\s\S]*?<\/a>/,panel=>panel
      .replace('href="/dmt/" aria-label="Play Double Mini"','role="button" aria-disabled="true" aria-label="Double Mini, unavailable"')
      .replace('href="#play"','href="#locked"'))
    .replace('<symbol id="play"',`<symbol id="locked" viewBox="0 0 24 24"><rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></symbol>
    <symbol id="play"`)
    .replace(/src="\/assets\/([^"]+\.(webp|svg))"/g,(_,file,type)=>
      'src="data:image/'+(type==='svg'?'svg+xml':'webp')+';base64,'+read('assets/'+file).toString('base64')+'"')
    .replace('</body>',`<script>
      document.querySelector('#settings').addEventListener('click',()=>location.href='tramped-home://settings')
    </script></body>`)
}

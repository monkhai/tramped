import {mkdir, writeFile} from 'node:fs/promises'
import {standalonePage} from '../../web/home/pages.mjs'

// Use the file edition of the game. The study should be playable offline
// and must never participate in a ranked attempt.
const page = await standalonePage('trampoline', {__CONTACT_REVIEW__: 'true'})
const mode = `<div id="contactMode" role="group" aria-label="Free Play motion">
  <button aria-pressed="false">Original</button>
  <button aria-pressed="true" title="Use Shape Studio entries, takeoffs and twists">Studio</button>
</div>`
const demos = `<div id="shapeDemos" role="group" aria-label="Free Play demos">
<button id="watchShapes" aria-label="Watch shapes" title="Pike, tuck, straight and twist">
  <svg aria-hidden="true"><use href="#play-icon"/></svg>
</button>
<button id="watchTwists" aria-label="Watch twists" title="Bent and straight arms">
  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M17 5l4 3-4 3M21 8H10a6 6 0 0 0 0 12h3a4 4 0 0 0 0-8H9"/></svg>
  Twists
</button>
<button id="watchTriff" aria-label="Watch triff" title="Hold Shift, half twist in, tuck, half twist out">Triff</button>
</div>`
const hold = `<button data-key="Shift" title="Hold the takeoff posture at 90% of layout rotation. Keep holding through landing."><kbd>Shift</kbd><span>Exit</span></button>`
const editor = `<a id="entryEditor" target="_blank" rel="noopener">Tune entry timing and angles ↗</a>`
const style = `<style>
#entryEditor{display:inline-block;font-size:14px;color:var(--mint);padding:10px 0}
.pads{max-width:945px}
@media(max-width:850px){.pads button{flex-direction:column;gap:3px}.pads span{font-size:12px}}
@media(max-width:670px){.pads{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.pads button{min-height:42px;flex-direction:row}.pads span{font-size:12px}}
@media(max-width:375px){.pads button{gap:2px}.pads span{font-size:11px}}
@media(max-height:540px) and (orientation:landscape){.pads{display:flex}.pads button{flex-direction:column;gap:1px}.pads span{font-size:11px}}
#contactMode{display:flex;flex:none;border:1px solid #3a506e;border-radius:999px;padding:3px;background:#0c192e;color:var(--fog)}
#contactMode button{min-height:36px;font-size:14px;padding:7px 14px;border:none;white-space:nowrap;background:transparent}
#contactMode button:hover{color:white}
#contactMode [aria-pressed=true]{background:var(--mint);color:var(--ink)}
#contactMode [aria-pressed=true]:first-child{background:var(--paper)}
#shapeDemos{display:flex;flex:none;gap:6px}
#shapeDemos button,#demo{width:auto;padding:0 14px;color:var(--sun);background:#1a2d48;white-space:nowrap}
#watchShapes svg{width:17px;height:17px}
#watchShapes::after,#demo::after{content:attr(aria-label)}
@media(max-width:1590px){.brand span{display:none}}
@media(max-width:1470px){.arena-controls .arena-label{display:none}.arena-controls button[aria-haspopup]{padding:0 3px}}
@media(max-width:1320px){.brand{display:none}#contactMode button{padding-inline:9px}header{padding-inline:10px}}
@media(max-width:1200px){#demo::after{display:none}#shapeDemos button,#demo{padding:0 10px}}
@media(max-width:990px){#watchShapes::after{content:"Shapes"}#shapeDemos button{gap:4px}}
@media(max-width:920px){
  header{display:grid;grid-template-columns:1fr auto;gap:5px}
  header nav{grid-column:1/-1;grid-row:1;justify-content:space-between;width:100%;margin:0}
  #contactMode{justify-self:start}
  #shapeDemos button{font-size:14px}
  #mode{display:inline;white-space:normal}
  #playback{padding-left:10px}
}
@media(max-width:430px){
  #shapeDemos svg{display:none}
  #shapeDemos button{padding-inline:8px}
}
@media(max-width:375px){
  #contactMode button{font-size:13px;padding-inline:6px}
  #shapeDemos{gap:4px}
  #shapeDemos button{font-size:13px;padding:0 6px}
}
</style>`
const html = page.replace('</head>', style + '</head>')
  .replace('<button data-key="Space">', hold + '<button data-key="Space">')
  .replace('<div class="panel" id="play">', '<div class="panel" id="play">' + editor)
  .replace('<title>Tramped · Free Play</title>', '<title>Free Play · Shape Studio</title>')
  .replace('<nav aria-label="Game">', mode + demos + '<nav aria-label="Game">')
  .replaceAll('Watch height run', 'Watch sequence')
const out = new URL('../../dist/', import.meta.url)
await mkdir(out, {recursive: true})
await writeFile(new URL('contact.html', out), html)
console.log('Built the playable contact preview in dist/contact.html')

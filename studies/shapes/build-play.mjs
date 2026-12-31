import {mkdir, writeFile} from 'node:fs/promises'
import {standalonePage} from '../../web/home/pages.mjs'

// Use the file edition of the game. The study should be playable offline
// and must never participate in a ranked attempt.
const page = await standalonePage('trampoline', {__CONTACT_REVIEW__: 'true'})
const mode = `<div id="contactMode" role="group" aria-label="Free Play motion">
  <button aria-pressed="false">Original</button>
  <button aria-pressed="true" title="Preview both entries, backward exits and twists">New contacts</button>
</div>`
const twists = `<button id="watchTwists" aria-label="Watch twists" title="Watch twists">
  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M17 5l4 3-4 3M21 8H10a6 6 0 0 0 0 12h3a4 4 0 0 0 0-8H9"/></svg>
</button>`
const style = `<style>
#contactMode{display:flex;flex:none;border:1px solid #3a506e;border-radius:999px;padding:3px;background:#0c192e;color:var(--fog)}
#contactMode button{min-height:36px;font-size:14px;padding:7px 14px;border:none;white-space:nowrap;background:transparent}
#contactMode button:hover{color:white}
#contactMode [aria-pressed=true]{background:var(--mint);color:var(--ink)}
#contactMode [aria-pressed=true]:first-child{background:var(--paper)}
#watchTwists{color:var(--sun);background:#1a2d48;flex:none}
#demo,#watchTwists{width:auto;padding:0 14px}
#demo::after,#watchTwists::after{content:attr(aria-label);white-space:nowrap}
@media(max-width:1420px){.brand span{display:none}}
@media(max-width:1300px){.arena-controls .arena-label{display:none}.arena-controls button[aria-haspopup]{padding:0 3px}}
@media(max-width:1090px){.brand{display:none}#contactMode button{padding-inline:9px}header{padding-inline:10px}}
@media(max-width:955px){#demo::after{display:none}#demo,#watchTwists{padding:0 10px}}
@media(min-width:671px) and (max-width:845px){#watchTwists::after{display:none}}
@media(max-width:700px){
  header{display:grid;grid-template-columns:1fr auto;gap:5px}
  header nav{grid-column:1/-1;grid-row:1;justify-content:space-between;width:100%;margin:0}
  #contactMode{justify-self:start}
  #watchTwists{font-size:14px}
  #watchTwists::after{display:inline}
  #mode{white-space:normal}
}
@media(max-width:370px){
  #contactMode button{font-size:13px;padding-inline:7px}
  #watchTwists svg{display:none}
}
</style>`
const html = page.replace('</head>', style + '</head>')
  .replace('<title>Tramped · Free Play</title>', '<title>Free Play · Contact preview</title>')
  .replace('<nav aria-label="Game">', mode + twists + '<nav aria-label="Game">')
  .replaceAll('Watch height run', 'Watch sequence')
const out = new URL('../../dist/', import.meta.url)
await mkdir(out, {recursive: true})
await writeFile(new URL('contact.html', out), html)
console.log('Built the playable contact preview in dist/contact.html')

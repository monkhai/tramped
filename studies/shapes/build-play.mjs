import {mkdir, writeFile} from 'node:fs/promises'
import {standalonePage} from '../../web/home/pages.mjs'

// Use the file edition of the game. The study should be playable offline
// and must never participate in a ranked attempt.
const page = await standalonePage('trampoline', {__CONTACT_REVIEW__: 'true'})
const mode = `<div id="contactMode" role="group" aria-label="Free Play motion">
  <button aria-pressed="false">Original</button>
  <button aria-pressed="true" title="Preview both entries and backward exits">New contacts</button>
</div>`
const style = `<style>
#contactMode{display:flex;flex:none;border:1px solid #3a506e;border-radius:999px;padding:3px;background:#0c192e;color:var(--fog)}
#contactMode button{min-height:36px;font-size:14px;padding:7px 14px;border:none;white-space:nowrap;background:transparent}
#contactMode button:hover{color:white}
#contactMode [aria-pressed=true]{background:var(--mint);color:var(--ink)}
#contactMode [aria-pressed=true]:first-child{background:var(--paper)}
#demo{width:auto;padding:0 15px}
#demo::after{content:attr(aria-label);white-space:nowrap}
@media(max-width:1120px){.brand span{display:none}}
@media(max-width:980px){.arena-controls .arena-label{display:none}.arena-controls button[aria-haspopup]{padding:0 3px}}
@media(max-width:840px){.brand{display:none}#contactMode button{padding-inline:9px}header{padding-inline:10px}}
@media(max-width:740px){#demo::after{display:none}#demo{padding:0 10px}}
@media(max-width:620px){#contactMode{position:absolute;left:12px;top:calc(100% + 12px)}}
</style>`
const html = page.replace('</head>', style + '</head>')
  .replace('<title>Tramped · Free Play</title>', '<title>Free Play · Contact preview</title>')
  .replace('<nav aria-label="Game">', mode + '<nav aria-label="Game">')
  .replaceAll('Watch height run', 'Watch sequence')
const out = new URL('../../dist/', import.meta.url)
await mkdir(out, {recursive: true})
await writeFile(new URL('contact.html', out), html)
console.log('Built the playable contact preview in dist/contact.html')

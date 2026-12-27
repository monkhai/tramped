import {arenas,arenaById,gym} from './catalog.js'
import {leotardArt} from './leotards.js'
import {kitCredit} from './finals.js'

// An event identifies the inspiration for a print, independently of the room.
export const leotardKey='tramped.leotard.v1'
export const leotardName=entry=>entry===gym?'Tramped':entry.city+' '+entry.year
export function readLeotard(search,storage){
  const requested=new URLSearchParams(search).get('leotard')
  if(requested!==null)return arenaById(requested)
  try{return arenaById((storage??localStorage).getItem(leotardKey))}
  catch{return gym}
}
export function saveLeotard(entry,storage){
  try{(storage??localStorage).setItem(leotardKey,entry.id)}
  catch{/* Links also carry the selected print. */}
}
export function leotardUrl(url,entry){
  const next=new URL(url)
  if(entry===gym)next.searchParams.delete('leotard')
  else next.searchParams.set('leotard',entry.id)
  return next
}

const arrow=forward=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+(forward?'M9 5l7 7-7 7':'M15 5l-7 7 7 7')+'"/></svg>'

export function wardrobe(button,equip){
  let equipped,female
  button.classList.add('kit-choice')
  button.setAttribute('aria-haspopup','dialog')
  button.innerHTML='<canvas aria-hidden="true" width="80" height="100"></canvas>'+
    '<span><small>Choose leotard</small><strong></strong></span>'+arrow(true)
  button.onclick=()=>browse(equipped,equip,female)
  return (entry,athlete)=>{
    const fitted=athlete==='female'
    if(equipped===entry&&female===fitted)return
    female=fitted
    equipped=entry
    leotardArt(button.querySelector('canvas'),entry,true,female)
    button.querySelector('strong').textContent=leotardName(entry)
    button.setAttribute('aria-label','Choose leotard, current leotard '+leotardName(entry))
  }
}

function browse(equipped,equip,female){
  const dialog=document.createElement('dialog')
  dialog.id='wardrobe'
  dialog.setAttribute('aria-label','Choose leotard')
  dialog.innerHTML=`
    <div class="kit-toolbar">
      <button aria-label="Back" autofocus>${arrow(false)}</button>
      <h2>Leotards</h2>
      <button class="kit-use">Use</button>
    </div>
    <div class="kit-stage">
      <button aria-label="Previous leotard">${arrow(false)}</button>
      <canvas width="480" height="600" aria-hidden="true"></canvas>
      <button aria-label="Next leotard">${arrow(true)}</button>
    </div>
    <div class="kit-caption" aria-live="polite" aria-atomic="true">
      <small></small><strong></strong><span></span>
    </div>
    <div class="kit-strip" role="group" aria-label="Leotards"></div>`
  const [back,,use]=dialog.querySelector('.kit-toolbar').children
  const stage=dialog.querySelector('.kit-stage')
  const [previous,hero,next]=stage.children
  const [series,title,credit]=dialog.querySelector('.kit-caption').children
  const strip=dialog.querySelector('.kit-strip')
  let index=arenas.indexOf(equipped)
  const buttons=arenas.map((entry,i)=>{
    const item=document.createElement('button')
    item.setAttribute('aria-label',leotardName(entry)+(entry===gym?'':', '+kitCredit(entry,female)))
    item.title=item.getAttribute('aria-label')
    item.innerHTML='<canvas width="96" height="120" aria-hidden="true"></canvas>'+(entry.year??'Home')
    leotardArt(item.firstChild,entry,true,female)
    if(entry===equipped)item.setAttribute('aria-current','true')
    item.onclick=()=>preview(i)
    strip.append(item)
    return item
  })
  const reveal=()=>buttons[index].scrollIntoView({block:'nearest',inline:'center'})
  function preview(i){
    index=(i+arenas.length)%arenas.length
    const entry=arenas[index]
    leotardArt(hero,entry,true,female)
    series.textContent=entry.series??'Training'
    title.textContent=leotardName(entry)
    credit.textContent=kitCredit(entry,female)
    use.setAttribute('aria-label','Use '+leotardName(entry)+' leotard')
    buttons.forEach((b,j)=>{
      b.setAttribute('aria-pressed',j===index)
      b.tabIndex=j===index?0:-1
    })
    if(strip.contains(document.activeElement))buttons[index].focus({preventScroll:true})
    reveal()
  }
  back.onclick=()=>dialog.close()
  use.onclick=()=>{
    dialog.close()
    equip(arenas[index])
  }
  previous.onclick=()=>preview(index-1)
  next.onclick=()=>preview(index+1)
  dialog.onkeydown=e=>{
    if(e.altKey||e.metaKey||e.ctrlKey)return
    const keys={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:arenas.length-1}
    if(!Object.hasOwn(keys,e.key))return
    e.preventDefault()
    preview(keys[e.key])
  }
  let start
  stage.onpointerdown=e=>{
    if(e.isPrimary&&e.button===0&&!e.target.closest('button')){
      stage.setPointerCapture(e.pointerId)
      start=e.clientX
    }
  }
  stage.onpointerup=e=>{
    if(!stage.hasPointerCapture(e.pointerId))return
    const dx=e.clientX-start
    if(Math.abs(dx)>42)preview(index-Math.sign(dx))
  }
  const resize=new ResizeObserver(reveal)
  resize.observe(strip)
  dialog.onclose=()=>{
    resize.disconnect()
    dialog.remove()
  }
  document.body.append(dialog)
  dialog.showModal()
  preview(index)
}

import * as T from 'three'
import {doubleMiniPath} from '../home/options.js'
import {arenas,arenaById,arenaUrl,gym,worlds,europeans} from './catalog.js'
import {ticket} from './art.js'
import {championship,disposeRoom} from './field.js'

const name=entry=>entry===gym?entry.city:entry.city+' '+entry.year
const sports={trampoline:'Trampoline',dmt:'Double Mini',tumbling:'Power Tumbling'}

export function arenaPicker(sport,refresh){
  const home=document.querySelector('.games-link')
  const controls=document.createElement('div')
  controls.className='arena-controls'
  controls.setAttribute('role','group')
  controls.setAttribute('aria-label','Arenas')
  controls.innerHTML=`
    <button aria-label="Previous arena" title="Previous arena"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
    <button aria-haspopup="dialog" aria-controls="arenas">
      <svg viewBox="0 0 24 24"><ellipse cx="12" cy="9" rx="10" ry="4"/><path d="m2 9 2 8q8 5 16 0l2-8M7 13l1 5m9-5-1 5M12 13v6"/></svg>
      <strong aria-live="polite"></strong>
      <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <button aria-label="Next arena" title="Next arena"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>`
  const [prev,choose,next]=controls.children
  const dialog=document.createElement('dialog')
  dialog.id='arenas'
  dialog.setAttribute('aria-labelledby','arenas-title')
  dialog.innerHTML=`
    <div class="arena-top"><h2 id="arenas-title">Choose arena</h2>
      <button aria-label="Close arenas"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg></button>
    </div>
    <div class="arena-grid"></div>
    <div class="arena-sports" role="group" aria-label="Practice in this arena"></div>`
  const grid=dialog.querySelector('.arena-grid'),links=dialog.querySelector('.arena-sports')
  document.body.append(dialog)

  const room=new T.Group()
  let selected=arenaById(new URLSearchParams(location.search).get('arena')),replace
  const options=new Map()
  function option(entry){
    const b=document.createElement('button')
    b.className='arena-option'
    b.innerHTML='<canvas width="104" height="80" aria-hidden="true"></canvas><span><b></b><small></small></span><svg viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg>'
    if(entry===gym)b.querySelector('canvas').remove()
    else ticket(b.querySelector('canvas'),entry)
    b.querySelector('b').textContent=name(entry)
    b.querySelector('small').textContent=entry.venue
    b.title=entry===gym?name(entry):entry.venue+' · '+entry.country
    b.onclick=()=>{select(entry);dialog.close()}
    options.set(entry,b)
    return b
  }
  for(const series of [worlds,europeans]){
    const column=document.createElement('div')
    const title=document.createElement('h3')
    title.textContent=series
    column.append(title,...arenas.filter(e=>e.series===series).map(option))
    grid.append(column)
  }
  grid.append(option(gym))
  for(const [id,label] of Object.entries(sports)){
    const link=document.createElement('a')
    link.textContent=label
    link.dataset.sport=id
    if(sport===id)link.setAttribute('aria-current','page')
    links.append(link)
  }
  function reflect(){
    const url=arenaUrl(location.href,selected)
    if(url.href!==location.href){
      try{history.replaceState(history.state,'',url)}catch{/* Local files can restrict history. */}
    }
    choose.querySelector('strong').textContent=selected===gym?'Arenas':name(selected)
    choose.title='Choose arena · '+name(selected)
    choose.setAttribute('aria-label','Choose arena, current arena '+name(selected))
    for(const [entry,button] of options)button.setAttribute('aria-pressed',entry===selected)
    // Hosted pages return to the poster. Standalone builds keep using
    // relative URLs so a downloaded set of games also works offline.
    const base=new URL(sport==='trampoline'?'./':'../',url)
    const paths=home?{trampoline:'/trampoline.html',dmt:doubleMiniPath(),tumbling:'/tumbling/'}:
      {trampoline:'',dmt:'dmt/',tumbling:'tumbling/'}
    if(home)home.href=arenaUrl(new URL('/',url),selected)
    for(const link of links.children){
      const id=link.dataset.sport
      if(id===sport)continue
      const file=url.protocol==='file:'?'index.html':''
      link.href=arenaUrl(new URL(paths[id]+file,base),selected)
    }
  }
  function select(entry){
    if(entry===selected)return
    replace(entry)
    selected=entry
    reflect()
    refresh()
  }
  function cycle(step,e){
    if(e.detail)e.currentTarget.blur()
    select(arenas[(arenas.indexOf(selected)+step+arenas.length)%arenas.length])
  }
  prev.onclick=e=>cycle(-1,e)
  next.onclick=e=>cycle(1,e)
  choose.onclick=e=>{
    if(e.detail)choose.blur()
    refresh()
    dialog.showModal()
    if(selected===gym)dialog.scrollTop=0
    else options.get(selected).focus()
  }
  dialog.querySelector('.arena-top button').onclick=()=>dialog.close()
  dialog.onclose=refresh
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
  })
  return {
    get open(){return dialog.open},
    get competing(){return selected!==gym},
    mount(training,install){
      replace=entry=>{
        const competition=entry!==gym
        const group=competition?championship(entry,sport):training()
        install(group,competition?entry:null)
        if(room.children.length)disposeRoom(room.children[0])
        room.add(group)
      }
      replace(selected)
      reflect()
      document.querySelector('header nav, header .tools').prepend(controls)
      return room
    }
  }
}

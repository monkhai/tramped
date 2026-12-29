import * as T from 'three'
import {arenaKey,saveArena,readAthlete,athleteUrl} from '../home/options.js'
import {arenas,arenaById,arenaUrl,championships,gym,worlds,europeans} from './catalog.js'
import {badge,ticket} from './art.js'
import {badgeBook} from './badges.js'
import {championship,disposeRoom} from './field.js'
import {fitLeotard} from './fabric.js'
import {wardrobe,readLeotard,saveLeotard,leotardUrl} from './wardrobe.js'

const name=entry=>entry===gym?entry.city:entry.city+' '+entry.year
const svg=body=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+body+'</svg>'
const stadium=svg('<ellipse cx="12" cy="9" rx="10" ry="4"/><path d="m2 9 2 8q8 5 16 0l2-8M7 13l1 5m9-5-1 5M12 13v6"/>')
const star=svg('<path fill="currentColor" d="m12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1Z"/>')
const check=svg('<path d="m4 12 5 5L20 6"/>')
const sports=[
  ['trampoline','Trampoline',svg('<rect x="2" y="7" width="20" height="6" rx="2"/><path d="m5 13-1 5m15-5 1 5M8 7v6m8-6v6"/>')],
  ['dmt','Double Mini',svg('<path d="M2 14 12 8h10v4h-9L4 17ZM8 15v3m12-6v6M12 8v4"/>')]
]

export function arenaPicker(sport,refresh,{links:showLinks=true,storage,onOpen}={}){
  const home=document.querySelector('.games-link')
  const kitHome=document.querySelector('a[data-kit-home]')
  const book=badgeBook(storage)
  const controls=document.createElement('div')
  controls.className='arena-controls'
  controls.setAttribute('role','group')
  controls.setAttribute('aria-label','Arenas')
  controls.innerHTML=`
    <button aria-label="Previous arena" title="Previous arena">${svg('<path d="m15 6-6 6 6 6"/>')}</button>
    <button id="chooseArena" aria-haspopup="dialog" aria-controls="arenas">
      <i class="arena-mark">${stadium}<img alt="">${star}</i>
      <span class="arena-label"><small></small><strong></strong></span>
    </button>
    <button aria-label="Next arena" title="Next arena">${svg('<path d="m9 6 6 6-6 6"/>')}</button>
    <span role="status"></span>`
  const [prev,choose,next,status]=controls.children
  const dialog=document.createElement('dialog')
  dialog.id='arenas'
  dialog.setAttribute('aria-labelledby','arenas-title')
  dialog.innerHTML=`
    <div class="arena-top">
      <h2 id="arenas-title">Choose arena</h2>
      <button class="arena-book" aria-controls="arena-options">
        ${svg('<path d="M10 9 6 2h4l2 4 2-4h4l-4 7"/><circle cx="12" cy="15" r="7"/><path d="m12 12 1 2 2 .3-1.5 1.4.4 2.2-1.9-1-1.9 1 .4-2.2L9 14.3l2-.3Z"/>')}
        Badges <b></b>
      </button>
      <button class="arena-back">${svg('<path d="M20 12H4m7-7-7 7 7 7"/>')} Arenas</button>
      <button aria-label="Close arenas">${svg('<path d="m6 6 12 12M6 18 18 6"/>')}</button>
    </div>
    <button id="choose-leotard"></button>
    <div id="arena-options">
      <div class="arena-progress"><span></span><progress aria-label="Badges collected" max="${championships.length}"></progress><b></b></div>
      <div class="arena-grid"></div>
    </div>
    <div class="arena-sports" role="group" aria-label="Practice in this arena"></div>`
  const grid=dialog.querySelector('.arena-grid'),links=dialog.querySelector('.arena-sports')
  const shelf=dialog.querySelector('#arena-options')
  const collect=dialog.querySelector('.arena-book'),back=dialog.querySelector('.arena-back')
  document.body.append(dialog)

  const room=new T.Group()
  const athlete=readAthlete()
  const params=new URLSearchParams(location.search)
  // Hosted links carry both choices. Old shared runs stay independent of
  // the venue and leotard saved on the recipient's home screen.
  let selected=arenaById(params.get('arena')??storage?.getItem(arenaKey)),replace,timer,finishes
  let prepareRoom,pending
  let leotard=home?arenaById(params.get('leotard')):readLeotard(params,storage),applyPrint
  const showLeotard=wardrobe(dialog.querySelector('#choose-leotard'),entry=>{
    leotard=entry
    applyPrint?.(entry)
    saveLeotard(entry,storage)
    reflect()
    dismiss()
  })
  const options=new Map()
  function option(entry){
    const b=document.createElement('button')
    b.className='arena-option'
    const art=entry===gym?stadium:'<canvas width="104" height="80"></canvas><img alt="">'+star
    b.innerHTML=`<i aria-hidden="true">${art}</i><span><b></b><small></small></span>${check}`
    const title=b.querySelector('b')
    title.textContent=entry.city
    if(entry.year){
      const year=document.createElement('time')
      year.textContent=entry.year
      title.append(' ',year)
    }
    b.querySelector('small').textContent=entry.venue
    b.title=entry===gym?name(entry):entry.venue+' · '+entry.country
    b.onclick=()=>{select(entry);dismiss()}
    options.set(entry,b)
    return b
  }
  for(const series of [worlds,europeans]){
    const column=document.createElement('div')
    const title=document.createElement('h3')
    title.textContent=series
    column.append(title,...championships.filter(e=>e.series===series).map(option))
    grid.append(column)
  }
  grid.append(option(gym))
  links.hidden=!showLinks
  for(const [id,label,icon] of showLinks?sports:[]){
    const link=document.createElement('a')
    link.innerHTML=icon+label
    link.dataset.sport=id
    if(sport===id)link.setAttribute('aria-current','page')
    links.append(link)
  }

  // Draw pins only when first shown, then reuse them in both views.
  function pin(entry){
    const image=options.get(entry).querySelector('img')
    if(!image.src)image.src=badge(entry)
    return image.src
  }
  function showBadges(album){
    dialog.classList.toggle('album',album)
    dialog.querySelector('h2').textContent=album?'My badges':'Choose arena'
    if(album)championships.forEach(pin)
    shelf.scrollTop=0
    if(dialog.open)(album?back:collect).focus()
  }
  function updateBook(){
    const total=championships.length
    collect.querySelector('b').textContent=book.count+'/'+total
    dialog.querySelector('.arena-progress b').textContent=book.count+' / '+total
    dialog.querySelector('progress').value=book.count
    dialog.querySelector('.arena-progress span').textContent=book.count===total?
      'All badges collected!':'Jump in each arena to collect its badge.'
    for(const entry of championships){
      const button=options.get(entry),earned=book.has(entry)
      button.classList.toggle('earned',earned)
      button.setAttribute('aria-label',name(entry)+', '+entry.venue+(earned?', badge earned':', badge available'))
    }
    choose.classList.toggle('earned',book.has(selected))
  }
  function label(){
    controls.classList.remove('awarded')
    choose.querySelector('small').textContent=selected===gym?'Arenas':selected.series===worlds?'Worlds':'Europeans'
  }
  function reflect(){
    function link(url){
      if(!kitHome)return leotardUrl(athleteUrl(arenaUrl(url,selected),athlete),leotard)
      // The portable wardrobe opens on a women's competition kit. Carry
      // even the men's and training defaults between files, since each
      // local page can have different saved settings.
      const next=new URL(url)
      next.searchParams.set('athlete',athlete)
      next.searchParams.set('leotard',leotard.id)
      next.searchParams.set('arena',selected.id)
      return next
    }
    if(kitHome)kitHome.href=link(kitHome.href)
    const url=link(location.href)
    if(!storage&&url.href!==location.href){
      try{history.replaceState(history.state,'',url)}catch{/* Local files can restrict history. */}
    }
    clearTimeout(timer)
    label()
    choose.classList.toggle('gym',selected===gym)
    choose.classList.toggle('earned',book.has(selected))
    if(selected!==gym)choose.querySelector('img').src=pin(selected)
    choose.querySelector('strong').textContent=name(selected)
    choose.title='Choose arena · '+name(selected)
    choose.setAttribute('aria-label','Choose arena, current arena '+name(selected))
    status.textContent=name(selected)
    for(const [entry,button] of options)button.setAttribute('aria-pressed',entry===selected)
    // Hosted pages return to the poster. Downloaded games use relative URLs.
    if(!showLinks)return
    const base=new URL(sport==='trampoline'?'./':'../',url)
    const paths=home?{trampoline:'/trampoline.html',dmt:'/dmt/'}:{trampoline:'',dmt:'dmt/'}
    if(home)home.href=link(new URL('/',url))
    for(const target of links.children){
      const id=target.dataset.sport
      if(id===sport)continue
      const file=url.protocol==='file:'?'index.html':''
      target.href=link(new URL(paths[id]+file,base))
    }
  }
  function select(entry){
    // Next/previous can be pressed again during a download. Keep playing
    // in the current hall until the final request is ready. A stale
    // response must never change physics, badge credit or the URL.
    if(entry===pending)return
    pending=undefined
    choose.removeAttribute('aria-busy')
    if(entry===selected){
      status.textContent=name(selected)
      label()
      return
    }
    const ready=prepareRoom?.(entry)
    if(!ready){installRoom(entry);return}
    pending=entry
    clearTimeout(timer)
    choose.setAttribute('aria-busy','true')
    choose.querySelector('small').textContent='Loading…'
    status.textContent='Loading '+name(entry)
    ready.then(()=>{
      if(entry!==pending)return
      pending=undefined
      choose.removeAttribute('aria-busy')
      installRoom(entry)
    },()=>{
      if(entry!==pending)return
      pending=undefined
      choose.removeAttribute('aria-busy')
      choose.querySelector('small').textContent='Arena unavailable'
      status.textContent='Could not load '+name(entry)+'. Still in '+name(selected)+'.'
      timer=setTimeout(label,3500)
    })
  }
  function installRoom(entry){
    replace(entry)
    selected=entry
    if(home)saveArena(entry.id)
    else storage?.setItem(arenaKey,entry.id)
    reflect()
    refresh()
  }
  function cycle(step,e){
    if(e.detail)e.currentTarget.blur()
    select(arenas[(arenas.indexOf(pending??selected)+step+arenas.length)%arenas.length])
  }
  prev.onclick=e=>cycle(-1,e)
  next.onclick=e=>cycle(1,e)
  // The twenty ticket drawings are only visible inside this dialog.
  choose.addEventListener('click',()=>{
    for(const entry of championships)ticket(options.get(entry).querySelector('canvas'),entry)
  },{once:true})
  choose.onclick=e=>{
    if(e.detail)choose.blur()
    onOpen?.()
    refresh()
    book.sync()
    updateBook()
    showLeotard(leotard,athlete)
    showBadges(false)
    dialog.showModal()
    if(selected!==gym)options.get(selected).focus()
  }
  collect.onclick=()=>showBadges(true)
  back.onclick=()=>showBadges(false)
  // After Escape, a hidden option can keep focus until the next frame
  // and swallow a quick Space press intended for the game.
  function releaseFocus(){
    if(dialog.contains(document.activeElement))document.activeElement.blur()
  }
  function dismiss(){
    releaseFocus()
    dialog.close()
  }
  dialog.oncancel=releaseFocus
  dialog.querySelector('[aria-label="Close arenas"]').onclick=dismiss
  dialog.onclose=refresh
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()
  })
  return {
    athlete,
    async prepare(){
      finishes=await globalThis.trampedCourt
      delete globalThis.trampedCourt
    },
    get open(){return dialog.open},
    get current(){return selected},
    get competing(){return selected!==gym},
    dress(rig){
      applyPrint=fitLeotard(rig)
      applyPrint(leotard)
    },
    earn(){
      if(!book.earn(selected))return
      choose.classList.add('earned')
      // The hurdle earns the badge during a live connection. Keep the
      // venue label steady and let the player see the star after the pass.
      if(sport==='dmt')return
      controls.classList.add('awarded')
      choose.querySelector('small').textContent='Badge earned!'
      status.textContent=name(selected)+' badge earned!'
      timer=setTimeout(label,2500)
    },
    mount(training,install,look){
      prepareRoom=look?.prepareRoom
      replace=entry=>{
        const floor=entry===gym?null:look?.eventFloor?.(entry)??entry
        const group=look?look.room(floor,sport):floor?championship(floor,sport):training({finishes})
        finishes=undefined
        install(group,floor)
        look?.venue(group,floor,sport)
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

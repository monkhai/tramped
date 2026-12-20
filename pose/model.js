import {angles as views,shot} from './turnaround.js'
import {loadDetail} from './textile.js'
import card from '../design/concepts/character-card.png'
import {homeKit,patterns,validKit} from './leotard.js'

const frame=(cy,height,width)=>({cy,height,width,x:0,
  y:shot.targetY+(shot.center-cy)/(shot.scale*Math.cos(shot.pitch))})
export const frames={body:frame(shot.center,1.84,.66),kit:frame(274,.655,.635),head:frame(92,.404,.33)}

const $=id=>document.getElementById(id)
const press=(btn,state)=>btn.setAttribute('aria-pressed',state)
const kitKey='tramped.kit.v1'
export function wardrobe(scene,onOpen){
  const detailReady=loadDetail(card,scene.schedule)
  let kit=homeKit,angle=0,framing='body',enabled=false
  let comparing=window.innerWidth>700
  const refresh=()=>scene.preview(enabled?{yaw:views[angle][1]*Math.PI/180,frame:frames[framing],match}:null)
  const preview=()=>{
    enabled=true
    onOpen()
    document.body.classList.add('inspecting')
    for(const id of ['wardrobe','modelTools'])$(id).hidden=false
    for(const id of ['posePanel','poseTools','handles'])$(id).hidden=true
    press($('model'),true)
    if(location.hash==='#poses')history.replaceState(null,'','#model')
    showComparison()
  }
  const close=()=>{
    if(!enabled)return
    enabled=false
    document.body.classList.remove('inspecting','comparing')
    for(const id of ['wardrobe','modelTools','reference','modelLabels'])$(id).hidden=true
    for(const id of ['posePanel','poseTools'])$(id).hidden=false
    $('handles').hidden=$('joints').getAttribute('aria-pressed')==='false'
    press($('model'),false)
    if(location.hash!=='#poses')history.replaceState(null,'','#poses')
    refresh()
  }
  function showComparison(){
    $('reference').hidden=$('modelLabels').hidden=!comparing
    document.body.classList.toggle('comparing',comparing)
    press($('compare'),comparing)
    refresh()
  }
  function match(unit,height) {
    if(!comparing)return
    const [, ,cx,start,end]=views[angle]
    const mag=unit/shot.scale
    const crop=$('cardCrop')
    crop.style.width=(end-start)*mag+'px'
    crop.style.height=shot.height*mag+'px'
    crop.style.left='calc(50% - '+(cx-start)*mag+'px)'
    crop.style.top=(height/2-frames[framing].cy*mag)+'px'
    $('cardImg').style.width=shot.width*mag+'px'
    $('cardImg').style.left=-start*mag+'px'
  }
  $('cardImg').src=$('fullCard').src=card
  function blend(value){
    $('blendCard').value=value
    $('blendCard').style.setProperty('--v',value+'%')
    $('blendCard').setAttribute('aria-valuetext',value+'% 3D render')
    $('renderedCard').style.opacity=value/100
    press($('artOnly'),value===0)
    press($('renderOnly'),value===100)
  }
  $('blendCard').oninput=e=>blend(e.target.valueAsNumber)
  $('artOnly').onclick=()=>blend(0)
  $('renderOnly').onclick=()=>blend(100)
  let currentPNG=null
  function openSheet(png){
    currentPNG=png
    $('cardTitle').textContent=png?'Athlete · 3D comparison':'Athlete · Character card'
    $('proofTools').hidden=$('renderedCard').hidden=!png
    if(png){
      const url=URL.createObjectURL(png)
      $('saveCard').hidden=location.protocol!=='http:'||location.hostname!=='127.0.0.1'
      $('saveCard').disabled=false
      $('saveCard').textContent='Save to project'
      $('renderedCard').src=$('downloadCard').href=url
      blend(100)
    }
    $('sheet').showModal()
  }
  $('saveCard').onclick=async()=>{
    const button=$('saveCard'), png=currentPNG
    button.disabled=true
    button.textContent='Saving…'
    try{
      const response=await fetch('/api/turnaround',{method:'PUT',headers:{'Content-Type':'image/png'},body:png})
      if(!response.ok)throw Error('Save failed')
      if(currentPNG===png)button.textContent='Saved · athlete.png'
    }catch{
      if(currentPNG!==png)return
      button.disabled=false
      button.textContent='Save failed · Retry'
    }
  }
  $('openCard').onclick=()=>openSheet(null)
  $('closeCard').onclick=()=>$('sheet').close()
  $('sheet').onclick=e=>{if(e.target===$('sheet'))$('sheet').close()}
  $('sheet').onclose=()=>{
    if(location.hash==='#turnaround')history.replaceState(null,'','#model')
    currentPNG=null
    if($('renderedCard').hasAttribute('src')){
      URL.revokeObjectURL($('renderedCard').src)
      $('renderedCard').removeAttribute('src')
      $('downloadCard').removeAttribute('href')
    }
  }
  $('model').onclick=preview
  $('renderSheet').onclick=async ()=>{
    const btn=$('renderSheet')
    btn.disabled=true
    try{
      if(!await detailReady)throw Error('Could not load the surface maps')
      if(!enabled||$('sheet').open)return
      const canvas=scene.renderCard()
      const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
      if(!png)throw Error('Empty render')
      if(enabled&&!$('sheet').open)openSheet(png)
    } catch(error) {
      console.error(error)
      $('kitStatus').textContent='Could not create the PNG. Reload this page and try again.'
    } finally {
      btn.disabled=false
    }
  }
  window.addEventListener('hashchange',()=>{
    if(location.hash==='#turnaround'){
      if(!enabled)preview()
      if(!$('sheet').open)$('renderSheet').click()
      return
    }
    if($('sheet').open)$('sheet').close()
    if(location.hash==='#poses'&&enabled) $('tabs').querySelector('button:not(#model)').click()
    else if(location.hash==='#model'&&!enabled)preview()
  })
  $('compare').onclick=()=>{comparing=!comparing;showComparison()}
  const thumbs=views.map(([name, ,cx],i)=>{
    const b=document.createElement('button')
    b.setAttribute('aria-label',name)
    b.title=name
    b.style.backgroundImage='url('+card+')'
    b.style.backgroundPosition=((cx-140)/(1774-280)*100)+'% center'
    b.onclick=()=>view(i)
    $('thumbnails').append(b)
    return b
  })
  function view(index){
    angle=(index+views.length)%views.length
    $('angleName').textContent=views[angle][0]
    thumbs.forEach((b,i)=>press(b,i===angle))
    if(enabled)refresh()
  }
  view(0)
  $('prevAngle').onclick=()=>view(angle-1)
  $('nextAngle').onclick=()=>view(angle+1)
  window.addEventListener('keydown',e=>{
    if(!enabled||$('sheet').open||e.target.tagName==='INPUT')return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();view(angle+(e.key==='ArrowLeft'?-1:1))}
  })
  const frameButtons=document.querySelectorAll('[data-frame]')
  frameButtons.forEach(b=>b.onclick=()=>{
    framing=b.dataset.frame
    frameButtons.forEach(other=>press(other,other===b))
    refresh()
  })
  const designs=Object.entries(patterns).map(([key,label])=>{
    const b=document.createElement('button')
    b.innerHTML='<svg width="40" height="42" viewBox="0 0 48 52" fill="none"><path fill="var(--base)" stroke="var(--trim)" stroke-width="2" d="M8 2h8q1 16 16 0h8q-2 11 4 18l-4 29H8L4 20Q10 14 8 2Z"/>'+
      (key==='sweep'?'<path fill="var(--panel)" d="M9 48C14 29 36 32 39 13L43 21C39 34 21 34 17 48Z"/>':
        key==='sides'?'<path fill="var(--panel)" d="M5 20l9 8 1 20H9ZM43 20l-9 8-1 20h6Z"/>':'')+'</svg>'+label
    b.onclick=()=>update({...kit,pattern:key})
    $('designs').append(b)
    return [b,key]
  })
  const swatches=Object.entries({body:'Base',accent:'Panels',binding:'Trim'}).map(([key,name])=>{
    const label=document.createElement('label')
    label.innerHTML='<input type="color" aria-label="'+name+' color"><span>'+name+'</span><output></output>'
    const input=label.firstChild
    input.oninput=()=>update({...kit,[key]:input.value})
    $('colors').append(label)
    return [input,label.lastChild,key]
  })
  function update(next,save=true){
    kit=next
    for(const [key,name] of Object.entries({body:'base',accent:'panel',binding:'trim'})){
      $('designs').style.setProperty('--'+name,kit[key])
    }
    for(const [b,k] of designs)press(b,k===kit.pattern)
    for(const [input,out,k] of swatches){
      if(input.value!==kit[k])input.value=kit[k]
      out.value=kit[k].toUpperCase()
      input.parentElement.hidden=k==='accent'&&kit.pattern==='classic'
    }
    scene.dress(kit)
    if(save){
      try{localStorage.setItem(kitKey,JSON.stringify(kit))}
      catch{$('kitStatus').textContent='Browser storage unavailable. Changes last for this session.'}
    }
  }
  $('restoreKit').onclick=()=>update(homeKit)
  try{
    const stored=JSON.parse(localStorage.getItem(kitKey))
    if(validKit(stored))kit=stored
  }catch{}
  update(kit,false)
  if(location.hash==='#turnaround')queueMicrotask(()=>$('renderSheet').click())
  return {preview,close,active:()=>enabled}
}

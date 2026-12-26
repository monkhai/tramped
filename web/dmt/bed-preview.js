import {replay,stepFrame} from './replay.js'
import {tunedBed} from './flat-bed.js'
import {trialSettings} from './pass.js'
import {routines} from './routines.js'

const beds={
  current:['Current','The live game’s spring tension, arm swing and flight.'],
  deep:['Deeper','Softer bed and an earlier arm swing. Keeps the familiar flight and flip timing.'],
  worlds:['Worlds','A deep, fast rebound with a longer flight at real-time speed.']
}
export function dipReading(s){
  if(s.leg!=='Dismount'||s.ended)return null
  const time=Math.round(s.t*1000)+' ms'
  if(s.phase==='bed')return {
    action:s.v<0?'Compression':'Rebound',time,
    motion:Math.round(s.depth*100)+' cm dip'
  }
  return {action:'In flight',time,motion:Math.round(s.roll)+'° turned'}
}

// Measure the same fully powered example in each profile. A player can
// land elsewhere, miss Lift, or open at a different time.
export function stroke(frames){
  const start=frames.findIndex(s=>s.phase==='bed'&&s.leg==='Dismount')
  const lift=frames.findIndex((s,i)=>i>start&&s.phase==='air')
  const land=frames.findIndex(s=>s.ended)
  if(start<0||lift<0||land<0)throw Error('Missing dismount in the example pass')
  const bed=frames.slice(start,lift)
  // The first airborne frame already includes the first 5 ms of flight.
  // Count elapsed ticks from that frame, just as in the video observations.
  return {bed,depth:Math.max(...bed.map(s=>s.depth)),duration:bed.at(-1).t,
    flight:(land-lift)*stepFrame,peak:frames[land].steps.at(-1).peak,
    start:Math.max(0,start-Math.round(.18/stepFrame))}
}

export function bedPreview(meter,clips,capture,apply,pause,allowTrial=false){
  const url=new URL(location.href)
  const mode=url.searchParams.get('bed')
  const hosted=location.protocol==='https:'||location.protocol==='http:'
  // Only the opt-in web link adds a second flight model to the Worlds
  // bed. Each choice gets its own replay, even at the same stiffness.
  const trial=allowTrial&&url.searchParams.get('lab')==='twist'
  const profiles=trial?{...beds,trial:['Trial','Worlds rebound with Trampoline twists and shape timing. Hold A to twist in puck.']}:beds
  const profile=key=>key==='trial'?trialSettings:{flatBed:key}
  let current=mode==='current'||tunedBed(mode)?mode:hosted||trial?'worlds':'current'
  if(trial&&current==='worlds')current='trial'
  if(!hosted&&!mode&&!trial)return {settings:profile(current)}
  // The selector only changes Watch pass. Run always takes live inputs.
  const routine=document.createElement('select')
  routine.id='routine'
  routine.setAttribute('aria-label','Choose an example pass')
  const group=document.createElement('optgroup')
  group.label='After a triple pike ½ out'
  for(const [key,{title}] of Object.entries(routines))group.append(new Option(title,key))
  routine.append(group)
  const rudy=trial&&new Option('Rudy out · Quad tuck','rudy')
  if(rudy)routine.add(rudy)
  const lesson=document.getElementById('lessonName')
  if(lesson)routine.add(new Option(lesson.textContent,'lesson'))
  const requested=url.searchParams.get('routine')
  if(Object.hasOwn(routines,requested)||trial&&requested==='rudy')routine.value=requested
  routine.onchange=()=>routine.blur()
  document.getElementById('watch').before(routine)
  const button=document.createElement('button')
  button.id='bedToggle'
  button.setAttribute('aria-haspopup','dialog')
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9q10 20 20 0M12 2v9m-4-4 4 4 4-4"/></svg><span></span>'
  document.querySelector('header').firstElementChild.after(button)
  const dialog=document.createElement('dialog')
  dialog.id='bedPanel'
  dialog.setAttribute('aria-labelledby','bedTitle')
  dialog.innerHTML=`
    <div class="bed-head"><div><b>DOUBLE MINI</b><h2 id="bedTitle">Flat bed</h2></div>
      <button type="button" aria-label="Close bed settings" data-close>×</button></div>
    <div class="bed-options" role="group" aria-label="Flat bed setting">${Object.entries(profiles)
      .map(([key,[name]])=>`<button data-bed="${key}">${name}</button>`).join('')}</div>
    <p id="bedInfo"></p>
    <div class="bed-graph">
      <div class="bed-stats" aria-live="polite">
        <span>Dip<strong id="bedDip"></strong></span>
        <span>On bed<strong id="bedTime"></strong></span>
        <span>In air<strong id="bedFlight"></strong></span>
        <span>Height<strong id="bedPeak"></strong></span>
      </div>
      <svg viewBox="0 0 320 86" role="img" aria-label="Bed depth over the first quarter second">
        <path class="bed-lines" d="M0 6H320M0 40H320M0 74H320"/>
        <path id="bedOriginal"/><path id="bedCurve"/><circle id="bedBottom" r="4.5"/>
      </svg>
      <div class="bed-ticks"><span>Impact</span><span>250 ms</span></div>
    </div>
    <p class="bed-note">Example pass in game time. The dashed line shows the current bed.</p>
    <div class="bed-actions"><button id="watchDip">Watch dip · ¼×</button>
      <button id="playBed">Play</button></div>`
  document.body.append(dialog)
  const find=q=>dialog.querySelector(q)
  const options=[...dialog.querySelectorAll('[data-bed]')]
  const cache=new Map()
  let selected
  function label(){
    const name=profiles[current][0]
    routine.hidden=profile(current).flatBed!=='worlds'
    if(rudy){
      rudy.hidden=rudy.disabled=current!=='trial'
      if(rudy.hidden&&routine.value==='rudy')routine.value='quad'
    }
    if(lesson)lesson.hidden=!routine.hidden
    button.querySelector('span').textContent=name
    button.setAttribute('aria-label','Flat bed settings, '+name)
  }
  function sample(key){
    if(!cache.has(key)){
      const pass=replay(profile(key),meter,null,clips,capture)
      const {bed,depth,duration,flight,peak,start}=stroke(pass)
      const xy=s=>[320*s.t/.25,6+s.depth*112]
      const path='M'+bed.map(xy).join(' L')+' L320,6'
      const point=xy(bed.find(s=>s.depth===depth))
      cache.set(key,{depth,duration,flight,peak,path,point,frames:pass.slice(start)})
    }
    return cache.get(key)
  }
  function choose(key){
    selected=key
    for(const b of options)b.setAttribute('aria-pressed',String(b.dataset.bed===key))
    const s=sample(key)
    find('#bedInfo').textContent=profiles[key][1]
    find('#bedDip').textContent=Math.round(s.depth*100)+' cm'
    find('#bedTime').textContent=Math.round(s.duration*1000)+' ms'
    find('#bedFlight').textContent=s.flight.toFixed(2)+' s'
    find('#bedPeak').textContent=s.peak.toFixed(2)+' m'
    find('#bedOriginal').setAttribute('d',sample('current').path)
    find('#bedCurve').setAttribute('d',s.path)
    find('#bedBottom').setAttribute('cx',s.point[0])
    find('#bedBottom').setAttribute('cy',s.point[1])
    find('.bed-note').textContent='Example pass in game time.'+
      (key==='current'?'':' The dashed line shows the current bed.')
  }
  function closePanel(){
    // WebKit can keep a hidden option focused until the next paint.
    // Release it before closing so the next Space reaches Run or Replay.
    if(dialog.contains(document.activeElement))document.activeElement.blur()
    dialog.close()
    pause()
  }
  function commit(watch){
    current=selected
    label()
    // Preserve arena and athlete selections made since the page opened.
    const url=new URL(location.href)
    url.searchParams.set('bed',profile(current).flatBed)
    if(trial){
      if(current==='trial')url.searchParams.set('lab','twist')
      else url.searchParams.delete('lab')
      if(current!=='trial'&&url.searchParams.get('routine')==='rudy')url.searchParams.delete('routine')
    }
    if(watch)url.searchParams.set('contact','1')
    else url.searchParams.delete('contact')
    if(hosted)history.replaceState(history.state,'',url)
    closePanel()
    apply(watch?sample(selected).frames:null)
  }
  label()
  button.onclick=()=>{
    button.blur()
    pause()
    choose(current)
    dialog.showModal()
    options.find(b=>b.dataset.bed===selected).focus({preventScroll:true})
  }
  for(const b of options)b.onclick=()=>choose(b.dataset.bed)
  find('[data-close]').onclick=closePanel
  dialog.oncancel=e=>{e.preventDefault();closePanel()}
  find('#watchDip').onclick=()=>commit(true)
  find('#playBed').onclick=()=>commit(false)
  return {get settings(){return profile(current)},get open(){return dialog.open},
    get routine(){return routine.hidden?undefined:routine.value},
    start(){if(url.searchParams.get('contact')==='1')apply(sample(current).frames)}}
}

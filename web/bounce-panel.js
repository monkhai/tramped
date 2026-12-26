import {controls,defaults,flightTune,labLog,readTune,
  straightControls,straightDefaults,straightRates,exampleStraight} from './bounce-lab.js'
import {defaultFlipCarry,defaultBrakeMs} from './twist-trial.js'

const icon=body=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+body+'</svg>'
const sliders=icon('<path d="M3 6h4m4 0h10M3 12h11m4 0h3M3 18h7m4 0h7"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="18" r="2"/>')
const share=icon('<path d="m9 15 6-6M8 10 5 13a4.2 4.2 0 0 0 6 6l3-3m-4-8 3-3a4.2 4.2 0 0 1 6 6l-3 3"/>')
const save=icon('<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>')
const collapse=icon('<path d="M4 4h16v16H4zM15 4v16m-7-11 3 3-3 3"/>')
const reset=icon('<path d="M4 10a8 8 0 1 1 2 8M4 4v6h6"/>')

function slider(key,ranges=controls){
  const {label,min,max,step,help}=ranges[key]
  return `<div class="lab-range" title="${help}">
    <label for="lab-${key}">${label}</label><output for="lab-${key}"></output>
    <input id="lab-${key}" type="range" min="${min}" max="${max}" step="${step}" aria-description="${help}">
  </div>`
}

function returnKeysToGame(root){
  // Tab users can adjust a slider with arrows. Pointer edits immediately
  // return the arrow keys to the athlete, even while Space stays down.
  root.addEventListener('keydown',e=>{
    if(e.target.matches('input')&&e.key.startsWith('Arrow')||
       e.target.matches('button,input[type=checkbox]')&&e.code==='Space')e.stopPropagation()
  })
  root.addEventListener('click',e=>{
    if(e.detail)e.target.closest('button,input')?.blur()
  })
  root.addEventListener('pointerup',e=>e.target.closest('button,input')?.blur())
}

// Both values are sampled at the next opening, even if edited in flight.
export function openingControls(params,change){
  const ranges={
    flipCarry:{label:'Flip carry',min:0,max:25,step:.25,value:defaultFlipCarry,unit:'%',
      help:'Flip speed left after braking. At 0% the flip stops when braking finishes.'},
    brakeMs:{label:'Brake time',min:0,max:400,step:5,value:defaultBrakeMs,unit:' ms',
      help:'Time to reach the selected carry after opening. At 0 ms the speed drops immediately.'}
  }
  const values={...readTune(params,ranges)}
  const root=document.createElement('aside')
  root.className='coast-control'
  root.innerHTML=Object.keys(ranges).map(key=>slider(key,ranges)).join('')
  for(const [key,{unit,max}] of Object.entries(ranges)){
    const input=root.querySelector('#lab-'+key),output=root.querySelector('output[for="lab-'+key+'"]')
    input.value=values[key]
    function display(){
      output.value=input.value+unit
      input.setAttribute('aria-valuetext',output.value)
      input.style.setProperty('--fill',100*input.valueAsNumber/max+'%')
    }
    display()
    input.oninput=()=>{
      display()
      values[key]=input.valueAsNumber
      change(key,values[key])
    }
  }
  root.onchange=()=>{
    const url=new URL(location.href)
    for(const [key,value] of Object.entries(values))url.searchParams.set(key,value)
    try{history.replaceState(history.state,'',url)}catch{/* Local files may restrict history. */}
  }
  returnKeysToGame(root)
  document.querySelector('.stage-status').prepend(root)
  return {root,values}
}

function straightMarkup(){
  return `
    <div class="lab-tuning">
      <fieldset><legend>Layout</legend>
        <label class="lab-auto">Auto jump<input type="checkbox" role="switch"></label>
        ${slider('fullAt',straightControls)}
        <p class="lab-explain"></p>
        ${slider('straightSpeed',straightControls)}
        <p>Speed at full charge, relative to Free Play.</p>
      </fieldset>
      <section class="lab-compare" aria-label="Straight flip speed">
        <div class="lab-caption"></div>
        <div class="lab-source"></div>
        ${['Original','Trial'].map(name=>`<div class="lab-bar">${name}<b></b><i></i></div>`).join('')}
      </section>
    </div>`
}

// Compare both settings at the same layout entry. The paired numbers
// track the sliders, even while the current flight keeps its original tune.
function compareStraight(root,sample,tune){
  const rates=straightRates(sample,tune)
  const maximum=Math.max(...rates,1)
  root.querySelector('.lab-caption').textContent=sample.jump?'Layout #'+String(sample.jump).padStart(2,'0'):'Example'
  root.querySelector('.lab-source').textContent=sample.charge+'% charge'
  root.querySelectorAll('.lab-bar').forEach((bar,i)=>{
    bar.querySelector('b').textContent=rates[i]+'°/s'
    bar.querySelector('i').style.width=100*rates[i]/maximum+'%'
  })
}

function panelMarkup(straight){
  return `
    <div class="lab-head">
      <h2>${sliders}${straight?'Straight':'Bounce lab'}</h2>
      <button class="lab-fold" aria-label="Collapse bounce lab" aria-controls="lab-body" aria-expanded="true">${collapse}</button>
    </div>
    <div id="lab-body">
      <div class="lab-mode" role="group" aria-label="Compare physics">
        <button data-model="original" title="Regular High Bounce">Original</button>
        ${straight?'<button data-model="straight" title="Adjust straight rotation only">Trial</button>':`
        <button data-model="timing" title="Original flips with lab takeoff and twist">Timing</button>
        <button data-model="tuned" title="Adjust all eight settings">Tuned</button>`}
      </div>
      <p class="lab-note" role="status"></p>
      ${straight?straightMarkup():`<div class="lab-tuning">
        <fieldset><legend>Takeoff</legend>
          <label class="lab-auto">Auto jump<input type="checkbox" role="switch"></label>${['build','window','carry','layout'].map(k=>slider(k)).join('')}</fieldset>
        <fieldset><legend>In flight</legend>${['pike','tuck','fold','twist'].map(k=>slider(k)).join('')}
          <section class="lab-twist" aria-label="Last twist">
            <div class="lab-caption">Last twist <b></b><span></span></div>
            <div class="lab-values">
              <span title="Time from takeoff until the body starts turning">Start<b>—</b></span>
              <span title="Time spent getting into position before turning">Prep<b>—</b></span>
              <span title="Cruising twist speed in turns per game second">Turns/s<b>—</b></span>
            </div>
          </section>
        </fieldset>
      </div>
      <section class="lab-trace" aria-label="Last flip takeoff">
        <div class="lab-caption">Last flip <b></b><span title="Peak somersault speed"></span></div>
        <svg class="lab-plot" aria-hidden="true" viewBox="0 0 210 36">
          <path class="lab-base" d="M4 5H206"/>
          <rect rx="3" y="2" height="32"/>
          <path class="lab-mid" d="M105 2V34"/>
          <path class="lab-stroke"/>
          <circle r="4" cy="29"/>
        </svg>
        <div class="lab-values">
          <span title="Arrow release relative to the bottom of the bed">Release<b>—</b></span>
          <span title="Takeoff power retained by release timing">Timing<b>—</b></span>
          <span title="Rotation transferred into the new flip">Carry<b>—</b></span>
        </div>
      </section>`}
      <div class="lab-actions">
        <button class="lab-copy" title="Copy a link to these settings">${share}<span>Copy link</span></button>
        <button class="lab-save" disabled title="Download this run as JSONL">${save}Save run</button>
        <button class="lab-reset" title="Reset lab settings" aria-label="Reset lab settings">${reset}</button>
      </div>
      <input readonly hidden class="lab-link" aria-label="Link to these settings">
    </div>`
}

// Draw the previous release against its actual compression and rise times.
// The shape of the bed is schematic. No live prompts over the athlete.
function trace(root,set){
  const find=q=>root.querySelector(q)
  const {releaseMs=0,window=0,bottomMs=160,riseMs=160}=set??{}
  const scale=100/Math.max(1,bottomMs,riseMs,Math.abs(releaseMs),window/2)
  const x=t=>105+t*scale
  const range=find('rect')
  range.setAttribute('x',x(-window/2))
  range.setAttribute('width',window*scale)
  const start=x(-bottomMs),end=x(riseMs)
  find('.lab-stroke').setAttribute('d',`M${start} 5 Q${105-bottomMs*scale*.5} 30 105 30 Q${105+riseMs*scale*.5} 30 ${end} 5`)
  const dot=find('circle')
  dot.setAttribute('cx',x(releaseMs))
  const u=Math.min(1,Math.abs(releaseMs)/Math.max(1,releaseMs<0?bottomMs:riseMs))
  dot.setAttribute('cy',30-25*u*u)
  root.classList.toggle('empty',!set)
  find('.lab-caption b').textContent=set?'#'+String(set.jump).padStart(2,'0'):''
  const signed=v=>v>0?'+'+v:String(v).replace('-','−')
  const values=set?[signed(releaseMs)+' ms',Math.round(set.timing)+'%',signed(Math.round(set.carry))+'%']:[]
  root.querySelectorAll('.lab-values b').forEach((b,i)=>b.textContent=values[i]??'—')
}

export function tuneUrl(href,tune,model){
  const url=new URL(href)
  const straight='straightSpeed' in tune
  const initial=straight?straightDefaults:defaults
  url.searchParams.set('lab',straight?'straight':'1')
  if(model==='original'||model==='timing')url.searchParams.set('model',model)
  else url.searchParams.delete('model')
  for(const key of Object.keys(initial)){
    if(tune[key]===initial[key])url.searchParams.delete(key)
    else url.searchParams.set(key,tune[key])
  }
  return url.href
}

export function bouncePanel(params,change,jump){
  const straight=params.get('lab')==='straight'
  const ranges=straight?straightControls:controls
  const initial=straight?straightDefaults:defaults
  const trial=straight?'straight':'tuned'
  let model=params.get('model')
  if(model!=='original'&&(straight||model!=='timing'))model=trial
  let tune=readTune(params,ranges),selected=flightTune(tune,model)
  let game=null,active=true,last,lastTwist,timer
  const root=document.createElement('aside')
  root.id='bounce-lab'
  root.setAttribute('aria-label','Bounce lab')
  root.classList.toggle('lab-straight',straight)
  root.innerHTML=panelMarkup(straight)
  document.body.classList.add('lab-page')
  document.body.append(root)
  const find=q=>root.querySelector(q)
  const note=find('.lab-note'),copy=find('.lab-copy'),file=find('.lab-save')
  const fold=find('.lab-fold'),body=find('#lab-body'),link=find('.lab-link')
  const modes=root.querySelectorAll('[data-model]'),auto=find('.lab-auto input')
  auto.onchange=()=>jump(auto.checked)
  const speed=find('.lab-trace .lab-caption span'),twist=find('.lab-twist')
  const compare=find('.lab-compare')
  let previousSpin
  const labs=Object.keys(ranges).map(k=>[k,find('#lab-'+k)])
  const url=()=>tuneUrl(location.href,tune,model)
  function sync(){
    for(const button of modes){
      button.setAttribute('aria-pressed',String(button.dataset.model===model))
      button.disabled=!active
    }
    root.classList.toggle('original',model==='original')
    if(straight){
      last=undefined
      find('.lab-explain').textContent=tune.fullAt?
        'At '+tune.fullAt/2+'% charge you get half the boost.':'Every charge gets the same layout boost.'
    }else twist.hidden=model!=='timing'
    for(const [k,input] of labs){
      const {min,max,step,unit}=ranges[k]
      const value=tune[k],label=value.toFixed(step<1?2:0)+unit
      input.value=value
      input.parentElement.hidden=model==='timing'&&!(k in selected)
      input.disabled=!active||!selected||input.parentElement.hidden
      input.previousElementSibling.value=label
      input.setAttribute('aria-valuetext',label)
      input.style.setProperty('--fill',100*(value-min)/(max-min)+'%')
    }
    auto.disabled=!active
    find('.lab-reset').disabled=!active
    link.hidden=true
  }
  function apply(){
    selected=flightTune(tune,model)
    sync()
    change(selected)
    try{history.replaceState(history.state,'',url())}catch{/* A local file may restrict history. */}
  }
  for(const [k,input] of labs){
    input.oninput=()=>{
      tune=Object.freeze({...tune,[k]:+input.value})
      apply()
    }
  }
  for(const button of modes)button.onclick=()=>{
    model=button.dataset.model
    apply()
  }
  find('.lab-reset').onclick=()=>{tune=initial;if(model==='original')model=trial;apply()}
  fold.onclick=()=>{
    body.hidden=!body.hidden
    root.classList.toggle('folded',body.hidden)
    fold.setAttribute('aria-expanded',String(!body.hidden))
    fold.setAttribute('aria-label',body.hidden?'Open bounce lab':'Collapse bounce lab')
  }
  returnKeysToGame(root)
  copy.onclick=async()=>{
    const href=url()
    try{
      await navigator.clipboard.writeText(href)
      copy.querySelector('span').textContent='Copied'
      clearTimeout(timer)
      timer=setTimeout(()=>copy.querySelector('span').textContent='Copy link',1500)
    }catch{
      link.value=href
      link.hidden=false
      link.select()
      link.scrollIntoView({block:'nearest'})
    }
  }
  file.onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([labLog(game)],{type:'application/x-ndjson'}))
    a.download='trampoline-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.jsonl'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  sync()
  return {
    get tune(){return selected},
    display(player,demo){
      game=player
      const enabled=!demo&&game.releaseTiming
      if(active!==enabled){active=enabled;sync()}
      const message=demo?'Demo uses original physics':!active?'Switch to High Bounce to tune':
        game.count&&game.phase==='air'&&game.tune!==selected?'Applies at next takeoff':
        straight?(model==='original'?'Free Play physics':'Only layout changes'):
        model==='original'?'Original High Bounce physics':
        model==='timing'?'Original flips · Timed takeoff':'Changes apply at takeoff'
      if(note.textContent!==message)note.textContent=message
      if(auto.checked!==game.settings.auto)auto.checked=game.settings.auto
      file.disabled=!active||!game.history
      if(straight){
        if(active&&(last!==game.lastStraight||previousSpin!==game.fullSpin)){
          last=game.lastStraight
          previousSpin=game.fullSpin
          compareStraight(compare,last??exampleStraight(game.fullSpin),tune)
        }
        return
      }
      const peak=game.lastRate?'Peak '+Math.round(game.lastRate)+'°/s':''
      if(speed.textContent!==peak)speed.textContent=peak
      if(game.lastSet!==last){
        last=game.lastSet
        trace(find('.lab-trace'),last)
      }
      if(game.lastTwist!==lastTwist){
        lastTwist=game.lastTwist
        const t=lastTwist
        twist.querySelector('.lab-caption b').textContent=t?'#'+String(t.jump).padStart(2,'0'):''
        twist.querySelector('.lab-caption span').textContent=t?(t.shape==='puck'?'Puck':'Straight'):''
        const values=t?[(t.startMs/1000).toFixed(2)+' s',t.prepMs+' ms',t.turnsPerSecond.toFixed(2)]:[]
        twist.querySelectorAll('.lab-values b').forEach((b,i)=>b.textContent=values[i]??'—')
      }
    }
  }
}

import {MathUtils} from 'three'
import {angles,degrees,names,stillPose} from '../../web/visuals/stills.js'
import {stage} from './stage.js'
import {motions,tracks,sequences,timeline,title,level} from './motion.js'
import {loadPaintings,paint,sheets,nearest} from './artwork.js'
import {cameraControls} from './camera.js'
import {framing as project} from './framing.js'
import {icon} from './icons.js'

const $=id=>document.getElementById(id)
const all=selector=>[...document.querySelectorAll(selector)]
const pressed=(el,value)=>el.setAttribute('aria-pressed',String(value))
const clamp=MathUtils.clamp
const body=document.body
const sheetBounds=__BOUNDS__

function button(parent,name,action){
  const b=document.createElement('button')
  b.setAttribute('aria-label',name)
  b.title=name
  b.onclick=action
  parent.append(b)
  return b
}

function thumbnail(b){
  const canvas=document.createElement('canvas')
  b.append(canvas)
  return canvas
}

function resize(el,ratio){
  const width=Math.max(1,Math.round(el.clientWidth*ratio))
  const height=Math.max(1,Math.round(el.clientHeight*ratio))
  if(el.width!==width||el.height!==height){
    el.width=width
    el.height=height
    return true
  }
  return false
}

async function main(){
  const canvas=$('model'),paper=$('paper'),scrub=$('scrub')
  const [model]=await Promise.all([stage(canvas),loadPaintings()])
  const get=motions()
  const camera=cameraControls(document.querySelector('.panes'),()=>{spin(false);request()})
  const {view}=camera
  let clip,still,at,reference
  let lastMotion='takeoff-tuck-straight'
  let base=false,lock=false,spinning=false,loop=false,playing=false,fresh=true
  let lastTime=0,lastDrawn='',heldUntil=0,frame=0,framing=0,refKey=''
  const modes=all('button[data-mode]')
  for(const el of all('[data-icon]')){
    icon(el,el.dataset.icon)
    if(el.hasAttribute('aria-label'))el.title=el.getAttribute('aria-label')
  }
  // The standalone build has no scripting API. The optional capture
  // build uses the same stage, motion and lighting for offline renders.
  if(__CAPTURE__){
    window.draw=({name='tuck',id,at=0,original=false,angle=0,width=800,height=900,...options}={})=>{
      const f=id?timeline(get,id).sample(at):{pose:stillPose(name),rotation:level(name)}
      model.place(f.pose,f.rotation,original)
      return model.draw({width,height,angle,...options})
    }
  }

  const thumbnails=angles.map(a=>{
    const b=button($('views'),a+'°',()=>camera.snap(a))
    return {button:b,canvas:thumbnail(b),angle:a}
  })
  function chooseReference(name){
    if(reference===name)return
    reference=name
    $('ref-name').textContent=names[name]
    for(const {canvas,angle} of thumbnails){
      resize(canvas,2)
      paint(canvas,name,angle,{padding:.83})
    }
  }
  function request(){
    if(!frame)frame=requestAnimationFrame(render)
  }
  const stopAt=()=>clip?.stops.find(s=>s.at===at)
  function counter(){
    const value=playing?Math.round(at):Number(at.toFixed(2))
    $('counter').value=value+' / '+clip.last
  }
  function setFrame(next,select=false){
    at=clamp(next,0,clip.last)
    if(select&&stopAt())chooseReference(stopAt().name)
    scrub.value=at
    scrub.setAttribute('aria-valuetext',at.toFixed(2)+' of '+clip.last)
    $('timeline').style.setProperty('--pct',100*at/clip.last+'%')
    counter()
    $('back').disabled=at<=0
    $('next').disabled=at>=clip.last
    clip.stops.forEach((stop,i)=>pressed($('stops').children[i],stop.at===at))
    request()
  }
  function play(on){
    if(still)return
    playing=on
    if(clip)counter()
    if(on){
      if(fresh||at===clip.last)setFrame(0)
      fresh=false
      heldUntil=performance.now()+((!lock&&framing<1)||at===0?300:0)
    }
    icon($('play'),on?'pause':'play')
    const label=on?'Pause':'Play'
    $('play').setAttribute('aria-label',label)
    $('play').title=label+' (space)'
    request()
  }
  function spin(on){
    spinning=on
    pressed($('spin'),on)
    request()
  }
  function seek(n){
    if(still)return
    play(false)
    fresh=false
    setFrame(n,true)
  }
  function jog(direction,quarter){
    if(still)return cycle(direction)
    const steps=quarter?4:1
    const round=direction<0?Math.ceil:Math.floor
    seek((round(at*steps)+direction)/steps)
  }
  function select(id,pose){
    play(false)
    spin(false)
    still=sheets.includes(id)?id:null
    clip=still?null:timeline(get,id)
    $('take').value=id
    $('take-label').textContent=$('take').selectedOptions[0].textContent
    body.dataset.still=String(!!still)
    // The scale lock belongs to the motion controls. Frame a standalone
    // sheet fully, then restore the lock on returning to a recording.
    framing=Number(!still&&lock)
    fresh=true
    lastDrawn=''
    if(still){
      $('pose-number').value=1+otherPoses.indexOf(still)+' / '+otherPoses.length
      chooseReference(still)
      request()
      return
    }
    lastMotion=id
    const focus=clip.stops.find(s=>s.name===pose)??clip.stops[1]
    chooseReference(focus.name)
    $('ticks').replaceChildren()
    $('stops').replaceChildren()
    scrub.max=clip.last
    for(let i=0;i<=clip.last;i++){
      const t=document.createElement('i')
      if(clip.stops.some(s=>s.at===i))t.className='key'
      $('ticks').append(t)
    }
    for(const stop of clip.stops){
      const b=button($('stops'),'Go to '+names[stop.name],()=>seek(stop.at))
      b.textContent=names[stop.name]
      b.style.left=100*stop.at/clip.last+'%'
    }
    setFrame(focus.at)
  }
  function changeBase(){
    base=!base
    pressed($('base'),base)
    $('base').textContent=base?'Show sculpt':'Show base'
    $('base').title=base?'Show the pose sculpt':'Show the original fitted mesh'
    $('live-label').textContent=base?'Base mesh':'Live 3D'
    request()
  }
  function setMode(key){
    body.dataset.mode=key
    for(const el of modes)pressed(el,el.dataset.mode===key)
    request()
  }

  // Render once per requested frame. Panning, comparing and spinning
  // reuse the exact same posed surface. There is no idle drawing loop.
  function render(now){
    frame=0
    const elapsed=Math.max(0,now-lastTime)
    const dt=Math.min(60,elapsed)
    const mode=body.dataset.mode
    if(spinning)view.angle=(view.angle+dt*.032)%360
    if(playing&&now>=heldUntil){
      if(at===clip.last){
        setFrame(0)
        heldUntil=now+270
      }else{
        const duration=Math.min(elapsed,now-heldUntil)
        setFrame(at+duration*.001*Number($('rate').value)/clip.period)
        if(at===clip.last){
          if(loop)heldUntil=now+540
          else{
            play(false)
            chooseReference(clip.stops.at(-1).name)
          }
        }
      }
    }
    lastTime=now
    const target=Number(!still&&(lock||playing))
    const step=matchMedia('(prefers-reduced-motion: reduce)').matches?1:dt/240
    framing+=clamp(target-framing,-step,step)
    const key=[still??clip.id,at,base].join('/')
    if(lastDrawn!==key){
      const sample=still?{pose:stillPose(still),rotation:level(still)}:clip.sample(at)
      model.place(sample.pose,sample.rotation,base)
      lastDrawn=key
    }
    const pixelRatio=Math.min(devicePixelRatio,2,2304/Math.max(canvas.clientWidth,canvas.clientHeight))
    const width=Math.max(1,Math.round(canvas.clientWidth*pixelRatio))
    const height=Math.max(1,Math.round(canvas.clientHeight*pixelRatio))
    const locked=MathUtils.smoothstep(framing,0,1)
    model.draw({width,height,...view,locked})
    const angle=nearest(view.angle)
    if(mode!=='model'){
      const overlay=mode==='overlay'
      const resized=resize(paper,pixelRatio)
      const rect=locked?project(sheetBounds[reference][angle/45],{
        width:paper.width,height:paper.height,...view,angle,locked
      }).rect:undefined
      const k=[mode,reference,angle,view.panX,view.panY,view.zoom,rect?.height,rect?.x,rect?.y].join('/')
      if(resized||k!==refKey){
        paint(paper,reference,angle,{...view,rect})
        $('ref-name').textContent=names[reference]+' · '+angle+'°'
        refKey=k
      }
      paper.style.opacity=overlay?Number($('opacity').value)/100:1
    }
    $('bearing').value=degrees(view.angle)+'°'
    $('reset').textContent=Math.round(view.zoom*100)+'%'
    $('minus').disabled=view.zoom<=.55
    $('plus').disabled=view.zoom>=4
    for(const {button,angle:a} of thumbnails)pressed(button,angle===a)
    if(playing||spinning||framing!==target)request()
  }

  for(const el of modes)el.onclick=()=>setMode(el.dataset.mode)
  const poses={takeoff:'takeoff-tuck-straight',tuck:'takeoff-tuck-straight',
    pike:'takeoff-pike-straight',straight:'takeoff-tuck-straight'}
  const otherPoses=sheets.filter(name=>!poses[name])
  for(const [label,options] of [
    ['Sequences',Object.entries(sequences)],['Transitions',tracks.map(id=>[id,title(id)])],
    ['Other poses',otherPoses.map(name=>[name,names[name]])]
  ]){
    const group=document.createElement('optgroup')
    group.label=label
    for(const [id,text] of options)group.append(new Option(text,id))
    $('take').append(group)
  }
  for(const name of sheets){
    const b=button($('sheets'),names[name],()=>{
      $('library').close()
      select(poses[name]??name,name)
      camera.reset()
    })
    b.dataset.name=name
    thumbnail(b)
    b.append(names[name])
  }
  $('take').onchange=e=>{select(e.target.value);camera.reset()}
  function cycle(n){
    const index=(otherPoses.indexOf(still)+n+otherPoses.length)%otherPoses.length
    select(otherPoses[index])
    camera.reset()
  }
  $('prior-pose').onclick=()=>cycle(-1)
  $('next-pose').onclick=()=>cycle(1)
  $('resume').onclick=()=>{select(lastMotion);camera.reset()}
  $('poses').onclick=()=>{
    play(false)
    spin(false)
    $('library').showModal()
    for(const b of $('sheets').children){
      pressed(b,reference===b.dataset.name)
      resize(b.firstChild,2)
      paint(b.firstChild,b.dataset.name,nearest(view.angle))
    }
  }
  $('help').onclick=()=>{play(false);spin(false);$('guide').showModal()}
  for(const el of all('[data-close]'))el.onclick=()=>el.closest('dialog').close()
  for(const d of all('dialog'))d.onclick=e=>{
    const r=d.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()
  }
  $('full').hidden=!document.fullscreenEnabled
  $('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
  document.onfullscreenchange=()=>{
    const full=!!document.fullscreenElement
    icon($('full'),full?'shrink':'expand')
    $('full').setAttribute('aria-label',full?'Exit full screen':'Full screen')
    $('full').title=$('full').getAttribute('aria-label')
  }
  $('base').onclick=changeBase
  $('opacity').oninput=e=>{$('blend').querySelector('output').value=e.target.value+'%';request()}
  $('spin').onclick=()=>spin(!spinning)
  $('minus').onclick=()=>camera.zoom(view.zoom/1.25)
  $('plus').onclick=()=>camera.zoom(view.zoom*1.25)
  $('reset').onclick=camera.reset
  $('play').onclick=()=>play(!playing)
  $('back').onclick=e=>jog(-1,e.shiftKey)
  $('next').onclick=e=>jog(1,e.shiftKey)
  scrub.oninput=()=>seek(Number(scrub.value))
  $('rate').onchange=e=>{$('rate-label').textContent=e.target.selectedOptions[0].textContent}
  $('loop').onclick=()=>{loop=!loop;pressed($('loop'),loop)}
  $('lock').onclick=()=>{lock=!lock;pressed($('lock'),lock);request()}
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]')||e.target.matches('select,#opacity'))return
    const actions={
      ArrowLeft:()=>jog(-1,e.shiftKey),ArrowRight:()=>jog(1,e.shiftKey),
      BracketLeft:()=>camera.snap(nearest(view.angle)-45),BracketRight:()=>camera.snap(nearest(view.angle)+45),
      Digit0:camera.reset,KeyB:changeBase,Space:()=>play(!playing)
    }
    if(actions[e.code]){
      if(e.code==='Space'&&e.target.matches('button:focus-visible'))return
      e.preventDefault()
      actions[e.code]()
    }
  })
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){play(false);spin(false)}
  })
  new ResizeObserver(()=>{chooseReferenceSize();request()}).observe(canvas)
  function chooseReferenceSize(){
    for(const {canvas,angle} of thumbnails)if(resize(canvas,2))paint(canvas,reference,angle,{padding:.83})
  }
  canvas.addEventListener('webglcontextrestored',()=>{lastDrawn='';request()})
  select('takeoff-tuck-straight')
  await new Promise(resolve=>requestAnimationFrame(resolve))
  $('notice').hidden=true
  body.dataset.ready='true'
}
main().catch(e=>{
  $('notice').textContent='The athlete could not load. Check WebGL 2 support and reload the study.'
  console.error(e)
})

// One live canvas, including when someone wants a clean recording.
// No fullscreen permission, second renderer or changes to the game clock.
// Backquote is outside both the bindable controls and the replay keys.
export function pictureOnly(canvas,ranked,resize){
  const main=canvas.closest('main')
  function set(on){
    if(on===main.classList.contains('picture-only'))return
    if(on&&(ranked?.pending||document.querySelector('dialog[open]')))return
    main.classList.toggle('picture-only',on)
    resize()
  }
  const toggle=()=>set(!main.classList.contains('picture-only'))
  const leave=()=>set(false)
  canvas.addEventListener('dblclick',toggle)
  addEventListener('keydown',event=>{
    if(event.altKey||event.metaKey||event.ctrlKey||event.isComposing)return
    if(event.code==='Backquote'){
      if(!event.repeat)toggle()
    }else if(main.classList.contains('picture-only')){
      if(event.code==='Tab')leave()
      if(event.code==='Escape'){
        // This Escape reveals the controls. A second one uses the
        // normal pause or replay action.
        event.preventDefault()
        event.stopImmediatePropagation()
        leave()
      }
    }
  },true)
  addEventListener('blur',leave)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)leave()})
}

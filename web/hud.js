// Repeating an attribute write still notifies DOM and accessibility observers.
// Keep the controls and live readings current without resending the same value.
export function attr(element,key,value){
  const next=String(value)
  if(element.getAttribute(key)!==next)element.setAttribute(key,next)
}

export function flipCharge(button,power){
  const charge=Math.max(0,power*Number(button.dataset.flip))
  const fill=charge*100+'%'
  if(button.style.getPropertyValue('--charge')===fill)return
  button.style.setProperty('--charge',fill)
  button.classList.toggle('full-charge',charge>=1)
}

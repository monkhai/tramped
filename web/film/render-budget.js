const key='tramped.reduceGPU',interval=1000/60

// Limit only the picture. Keep the simulation, audio, input timestamps
// and ranked heartbeat on their original clocks at every refresh rate.
export function renderBudget(toggle,redraw){
  let next=0
  try{toggle.checked=localStorage.getItem(key)==='1'}catch{/* Storage is optional offline. */}
  toggle.onchange=()=>{
    try{localStorage.setItem(key,toggle.checked?'1':'0')}catch{/* Apply to this page. */}
    next=0
    redraw()
  }
  return {
    get reduced(){return toggle.checked},
    due(now,force){
      if(!toggle.checked)return true
      if(!force&&now+.5<next)return false
      // Advance the deadline, not the last callback. This keeps 60 Hz
      // on a 144 Hz display and tolerates small timestamp fluctuations.
      next=(force||now-next>=interval?now:next)+interval
      return true
    }
  }
}

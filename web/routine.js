// The review film uses key presses only. The same input sequence works
// in the browser. Never set a flight height, position or landing angle here.
export function routine(s){
  if(s.phase==='ready'&&s.count===0)s.press('Space')
  const u=s.t/s.duration,n=s.count
  if(n===5&&s.phase==='air'&&u>.87)s.press('ArrowLeft')
  if(n===6&&s.phase==='air'&&u>.87)s.press('ArrowRight')
  if(s.phase==='bed'){
    if(n===2)s.press('KeyD')
    if(n===3)s.press('KeyS')
    if(n===5&&u>.50){s.release('ArrowLeft');s.press('KeyS')}
    if(n===6&&u>.50){s.release('ArrowRight');s.press('KeyD')}
    return
  }
  if(n===3&&u>.56)s.release('KeyD')
  if(n===4&&u>.61)s.release('KeyS')
  if(n===5&&s.phase==='air'&&s.t===0){s.press('ArrowUp');s.release('ArrowUp')}
  if(n===6&&u>.56)s.release('KeyS')
  if(n===7&&u>.45)s.release('KeyD')
  if(n===8)s.release('Space')
}

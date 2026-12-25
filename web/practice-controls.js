// A retry can keep Jump held. Keep the original source IDs as well, so
// lifting the last finger or key still releases Jump after the reset.
export function clearControls(physical, pointers, keepJump = false) {
  let jumpHeld = false
  for (const inputs of [physical, pointers]) {
    for (const [id, action] of inputs) {
      if (keepJump && action === 'Space') jumpHeld = true
      else inputs.delete(id)
    }
  }
  return jumpHeld
}

export function chargeLabel({hand,armed,charge}) {
  if (hand) return charge>=1?'Full power':'Charge '+Math.min(99,Math.round(charge*100))+'%'
  return armed?'Flip queued':''
}

export function missFeedback(landing, fallback) {
  if (landing?.reason !== 'Rotation unfinished' || !Number.isFinite(landing.flip))
    return landing?.reason || fallback
  const angle = Math.round(Math.abs(landing.flip)*360)
  // A rotation starting horizontal first reaches upright after either
  // a quarter or three quarters, depending on the direction of travel.
  const body=landing.from==='front'||landing.from==='back'
  const offset=body?(landing.from===landing.direction?270:90):0
  if (Math.abs(angle-offset)%360===180) return angle+'° · Half a turn from upright'
  const target=offset+360*Math.max(body?0:1,Math.round((angle-offset)/360))
  const gap = Math.abs(target-angle)
  return angle+'° · '+gap+'° '+(angle < target ? 'short of ' : 'past ')+target+'°'
}


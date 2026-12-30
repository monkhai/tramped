import {MathUtils} from 'three'

const {clamp,lerp,smoothstep}=MathUtils
const across=Array.from({length:6},(_,j)=>Math.sin(Math.PI*(j+1)/7))

// The heavy contact grid keeps ringing throughout flight. On the private
// display grid, hand the unloaded cloth to two damped modes instead. The
// contact projection still has the last word under the athlete.
export function freeBed(frame,support,release,time){
  const {columns,rows,heights}=frame.surface
  let free=smoothstep(frame.hullY,-.32,0)
  // The seat and hands can ride the sheet well above rest. Keep the
  // support plane through those contacts and blend across each boundary.
  if(support!=='feet'){
    const transition=smoothstep(frame.t,0,.04)
    free*=frame.phase==='bed'?1-transition:transition
  }
  if(!free)return
  const age=release?time-release.time:-1
  if(age<=0||age>=1.2){
    for(let k=0;k<heights.length;k++)heights[k]*=1-free
    return
  }

  // About 130 ms between crests, with a smaller ripple between them.
  // See free-bed.md for the frame marks and the scale estimate.
  const phase=2*Math.PI*7.5*age-1.18
  const amplitude=.007*clamp(release.speed,0,11)*Math.exp(-3.4*age)*
    smoothstep(age,0,.012)*(1-smoothstep(age,.9,1.2))
  const main=.65*amplitude*Math.cos(phase),ripple=.35*amplitude*Math.cos(2*phase)

  // Start over the released patch. Let the short side and long side
  // equalise as the vibration spreads, independently of airborne travel.
  // The first zero samples outside the Hermite grid are fixed at the rails.
  const hit=clamp(release.x/4.2,-.5,.5)*Math.exp(-8*age)
  const half=.5+.5/columns
  for(let i=0;i<columns;i++){
    const x=(i+.5)/columns-.5
    const angle=Math.PI/2*(x-hit)/(x<hit?half+hit:half-hit)
    const along=main*Math.cos(angle)+ripple*Math.cos(3*angle)
    for(let j=0,k=i;j<rows;j++,k+=columns){
      heights[k]=lerp(heights[k],along*across[j],free)
    }
  }
}

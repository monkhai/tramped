import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

// The renderer places these cushions in floor coordinates. The fall solver
// sees their rounded cross sections in the flip plane, relative to the bed.
export const platformPad={x:3.535,y:1.164,length:1.87,thickness:.234,width:2.65,angle:0}
export const platformWedge={x:2.67,y:1.254,length:.61,thickness:.075,width:2.61,angle:.13}
export const padCorner=.019

export const platformColliders=[platformPad,platformWedge].map(({x,y,length,thickness,angle})=>{
  const sin=Math.sin(angle),cos=Math.cos(angle)
  const halfLength=length/2-padCorner,halfThickness=thickness/2-padCorner
  return {x,y:y-TRAMPOLINE.height,halfLength,halfThickness,sin,cos,
    reach:cos*halfLength+sin*halfThickness+padCorner}
})

// Estimate the top face for the handoff from flight. The articulated solver
// resolves contact at the rounded edges and under the overhang.
export function platformTop(x,radius=0){
  let top=-Infinity
  for(const pad of platformColliders){
    const center=Math.abs(x)-pad.x
    if(Math.abs(center)<=pad.reach+radius){
      // Use the highest part of the inclined cushion beneath the body.
      const dx=Math.min(pad.reach,center+radius)
      top=Math.max(top,pad.y+(pad.halfThickness+padCorner+dx*pad.sin)/pad.cos)
    }
  }
  return top
}

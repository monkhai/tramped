// World metres. x=0 is the outer edge of the first red marker, y=0 the gym floor.
// FIG Apparatus Norms TRA 2, pp. 95–99. Bed measurements run ALONG the slope.
export const runway=20, trackHeight=.025, mountHeight=.45, flatHeight=.70
export const barHeight=.134
export const bedLength=2.85, bedWidth=.92, hinge=1.095
export const penaltyStart=.9, penaltyEnd=1.29, endBand=.13
export const rise=flatHeight-mountHeight
export const incline=Math.asin(rise/hinge)
export const corner=hinge*Math.cos(incline)
export const end=corner+bedLength-hinge
export const mat=end+.04, matHeight=.30, matLength=6, matWidth=3
export const mountCenter=(penaltyStart+endBand)*.5
export const flatCenter=(penaltyEnd+bedLength-endBand)*.5
export const start=-runway+.35
export const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(v,hi))
export function smooth(x){const t=clamp(x);return t*t*(3-2*t)}
export function fromBed(s){return s<=hinge?s*Math.cos(incline):corner+s-hinge}
export function along(x){return x<=corner?x/Math.cos(incline):hinge+x-corner}
export function bed(x){return mountHeight+rise*clamp(x/corner)}
export function region(x){
  if(x<0)return 'runway'
  if(x>end)return x<mat?'gap':x<=mat+matLength?'mat':'beyond'
  const s=along(x)
  if(s<endBand||s>bedLength-endBand)return 'end'
  if(s<penaltyStart)return 'mount'
  if(s<penaltyEnd)return 'middle'
  return 'flat'
}
// TRA Code of Points §3.1 includes the middle stripe in both areas.
// The red end strips are part of the respective ends, not holes in the bed.
export const mountArea=x=>x>=0&&x<=fromBed(penaltyEnd)
// The webbing can catch a descending foot just below its leading edge.
export const canPlantMount=(x,clearance)=>mountArea(x)&&clearance>=-.065
export const returnArea=x=>x>=fromBed(penaltyStart)&&x<=end
export function zone(x){
  const d=x-mat
  if(d<0||d>matLength)return ''
  if(d>=.70&&d<=3.20)return 'A'
  return d<=4?'B':'C'
}
export function floor(x){
  if(x<0)return x>=-runway?trackHeight:0
  if(x<=end)return bed(x)
  if(x<mat)return .2
  if(x<=mat+matLength)return matHeight
  return x<=mat+matLength+2?.2:0
}

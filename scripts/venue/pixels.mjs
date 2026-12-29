// Resampling translucent hair on Metal can round a channel either way.
// Compare decoded PNGs. Limit both the magnitude and the number of errors
// so neither a new highlight nor a one-step change of dye can pass.
export function samePixels(a,b){
  if(a.width!==b.width||a.height!==b.height||a.data.length!==b.data.length)return false
  const limit=Math.min(8,Math.floor((a.data.length-1)/10000))
  let rounded=0
  for(let i=0;i<a.data.length;i++){
    const delta=Math.abs(a.data[i]-b.data[i])
    if(!delta)continue
    if(delta>1||++rounded>limit)return false
  }
  return true
}

// An input or heartbeat can consume a tick before the animation callback.
// Draw from the actual pair and fraction even when at() did no work.
// On a stop, show any final tick once. A camera change or resize can
// then redraw the same frozen instant without moving the athlete.
export function pictureProgress(game){
  let total,last=1
  return (fraction,dirty)=>{
    const time=game.fall?.t??game.total
    const same=total===time
    if(fraction==null||game.fall)fraction=same?last:1
    if(!dirty&&same&&fraction===last)return null
    total=time
    last=fraction
    return fraction
  }
}

export function rankedSpring(game){
  const progress=pictureProgress(game)
  // The inherited cameraDrop getter and springFrame both read fraction.
  // Only this per-attempt view owns a writable version of it.
  const view=Object.create(game,{fraction:{value:1,writable:true}})
  return (fraction,dirty)=>{
    const u=progress(fraction,dirty)
    if(u===null)return null
    view.fraction=u
    return view
  }
}

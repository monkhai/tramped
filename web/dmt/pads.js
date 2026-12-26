export const shapes=['KeyS','KeyD','KeyF']
export const flips=['ArrowLeft','ArrowRight']
export const controls=[...shapes,...flips,'ArrowUp']

// One owner per control. Ignore a second direction while charging, since
// overlapping opposite arrows would otherwise commit an unwanted flip.
export function pads(send,enabled=controls){
  const fingers=new Map()
  const shapeKeys=enabled.filter(key=>key.startsWith('Key'))
  function down(id,key,time){
    if(!enabled.includes(key)||fingers.has(id))return
    for(const other of fingers.values()){
      if(other===key||shapeKeys.includes(other)&&shapeKeys.includes(key)||
          flips.includes(other)&&flips.includes(key))return
    }
    if(send(key,true,time)!==false)fingers.set(id,key)
  }
  function up(id,time){
    const key=fingers.get(id)
    if(!key)return
    fingers.delete(id)
    send(key,false,time)
  }
  function slide(id,key,time){
    const current=fingers.get(id)
    if(!shapeKeys.includes(current)||!shapeKeys.includes(key)||key===current)return
    up(id,time)
    down(id,key,time)
  }
  // Never translate a platform cancellation into an arrow release.
  return {down,up,slide,clear:()=>fingers.clear(),owns:id=>fingers.has(id)}
}

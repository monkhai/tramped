export const shapes=['KeyS','KeyD','KeyF']
export const flips=['ArrowLeft','ArrowRight']
export const controls=[...shapes,...flips,'ArrowUp']

// One owner per control. Ignore a second direction while charging, since
// overlapping opposite arrows would otherwise commit an unwanted flip.
export function pads(send,trial=()=>false){
  const shape=key=>shapes.includes(key)||trial()&&key==='KeyA'
  const fingers=new Map()
  function down(id,key,time,twist){
    if(fingers.has(id))return
    if(!controls.includes(key)&&!(trial()&&key==='KeyA'))return
    for(const other of fingers.values()){
      if(other===key||!trial()&&shape(other)&&shape(key)||
          flips.includes(other)&&flips.includes(key))return
    }
    const accepted=twist===undefined?send(key,true,time):send(key,true,time,twist)
    if(accepted!==false)fingers.set(id,key)
  }
  function up(id,time){
    const key=fingers.get(id)
    if(!key)return
    fingers.delete(id)
    send(key,false,time)
  }
  function slide(id,key,time){
    const current=fingers.get(id)
    if(!shape(current)||!shape(key)||key===current)return
    if(trial()&&[...fingers.values()].includes(key))return
    up(id,time)
    down(id,key,time)
  }
  // Never translate a platform cancellation into an arrow release.
  return {down,up,slide,clear:()=>fingers.clear(),owns:id=>fingers.has(id)}
}

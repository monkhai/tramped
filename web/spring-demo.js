import {maxStats,springDefaults} from './spring-flight.js'

// Everything here goes through the same inputs as Free Play. The two
// charges are measured from first confirmed contact with the bed.
export const springDemo={
  seconds:8.44,
  input(g){
    if(g.phase==='ready')g.press('Space')
    const ms=Math.round(g.t*1000)
    if(g.phase==='bed'&&(g.count===2||g.count===3)){
      if(ms===20)g.press('ArrowLeft')
      if(ms===(g.count===2?210:270))g.release('ArrowLeft')
    }
    if(g.phase==='air'&&g.count===4){
      if(ms<635)g.press('KeyS')
      else g.release('KeyS')
    }
    if(g.count===5)g.release('Space')
  }
}

// Start charging on the second descent. Queue one flip during contact
// and open the tuck late in flight.
export const tripleTuck={
  label:'Triple tuck',seconds:5.64,speed:springDefaults.speed,
  settings:{...maxStats,unload:true},
  input(g){
    if(g.phase==='ready')g.press('Space')
    if(g.count===2&&g.stage==='fall')g.press('ArrowLeft')
    if(g.count===2&&g.phase==='bed'&&g.hand&&g.t>=.12){
      g.release('ArrowLeft')
      g.press('KeyS')
    }
    // A stronger third jump leaves more airtime after opening.
    const openAt=g.settings.progressive?1.365:1.5
    if(g.count===3&&g.phase==='air'&&g.t>=openAt-1e-9)g.release('KeyS')
    if(g.count===3&&g.phase==='bed')g.release('Space')
  }
}

// Five plain jumps, then a full, double and full twist. Keep Space
// down and tap Up on the rise, exactly as in a player-controlled run.
export const heightRun={
  label:'Height run',seconds:15.91,speed:springDefaults.speed,
  settings:{...maxStats,unload:true,recover:true},
  input(g){
    if(g.phase==='ready')g.press('Space')
    if(g.phase!=='air'||g.count<6||g.count>8)return
    const ms=Math.round(g.t*1000)-70
    if(ms<0||ms>=(g.count===7?400:200))return
    if(ms%100===0)g.press('ArrowUp')
    if(ms%100===50)g.release('ArrowUp')
  }
}

// Keep the earlier High bounce timings available for side-by-side play.
export const strongHeightRun={
  ...heightRun,seconds:18.24,settings:{...heightRun.settings,progressive:true}
}
export const strongTripleTuck={
  ...tripleTuck,seconds:6.76,settings:strongHeightRun.settings
}

// A normal High Bounce run with no flips. Hold pike into the bed, then
// release it as the seat takes the load. Skip only the two setup jumps.
export const seatDrop={
  label:'Seat drop',seconds:8.69,speed:springDefaults.speed,
  settings:strongHeightRun.settings,
  input(g){
    if(g.phase==='ready')g.press('Space')
    if(g.count===3&&g.phase==='air'&&g.t>.2&&!g.keys.has('KeyD'))g.press('KeyD')
    if(g.phase==='bed'&&g.support==='seat')g.release('KeyD')
  },
  warmUp(g){
    while(g.total<4.83-1e-9){this.input(g);g.step()}
  }
}

// Keep the player's current settings for a direct twist-speed comparison.
export function twistDemo(settings){
  return {
    label:'Full twist',settings:{...settings},speed:settings.speed,seconds:settings.progressive?2.49:2.15,
    input(g){
      if(g.phase==='ready')g.press('Space')
      if(g.count!==1||g.phase!=='air')return
      const ms=Math.round(g.t*1000)
      if(ms===50||ms===160)g.press('ArrowUp')
      if(ms===100||ms===210)g.release('ArrowUp')
    }
  }
}

import {maxStats,springDefaults} from './spring-flight.js'
import {label} from './keys.js'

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
  },
  hint(g){
    if(!g.count)return g.phase==='bed'?'The push loads the springs':'Initial drop'
    if(g.count<3)return 'Takeoff · '+g.takeoffSpeed.toFixed(2)+' m/s'
    if(g.count===3)return g.phase==='bed'?'Back contact · half jump power':'Back drop'
    if(g.count===4)return g.phase==='bed'?'Feet contact':'Back pullover'
    return 'Release jump to coast'
  }
}

// Start charging on the second descent. Queue one flip during contact
// and hold a direct tuck through the green cue plus a short reaction time.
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
  },
  hint(g,map){
    if(g.lastLanding?.jump===3)return ''
    if(g.count===3&&g.phase==='bed')return 'Feet first · '+Math.round(g.pendingLanding.flip*360)+'°'
    if(g.count===3){
      if(!g.keys.has('KeyS'))return 'Open for landing'
      if(g.openNow)return 'Release '+label(map.KeyS)+' to open'
      return 'Hold '+label(map.KeyS)+' · '+Math.floor(Math.abs(g.angle-g.startAngle)/(2*Math.PI))+' of 3 turns'
    }
    if(g.armed)return 'Release '+label(map.ArrowLeft)+' and hold '+label(map.KeyS)
    if(g.hand)return 'Hold '+label(map.ArrowLeft)+' to charge'
    return 'Hold '+label(map.Space)+' · two setup bounces'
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
  },
  hint(g,map){
    if(g.phase==='bed'&&g.count>=6)return ''
    if(g.count>=6&&g.stage==='rise'){
      const taps=g.count===7?4:2
      return 'Tap '+label(map.ArrowUp)+' × '+taps+' · '+(taps===4?'double twist':'full twist')
    }
    if(g.stage==='fall'&&g.count)return 'Jump '+g.count+' · '+g.peak.toFixed(2)+' m'
    return 'Keep holding '+label(map.Space)+' to build height'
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
  },
  hint(g,map){
    if(g.count<3)return ''
    if(g.count===3&&g.phase==='air')return 'Hold '+label(map.KeyD)+' through the landing'
    if(g.phase==='bed'&&g.support==='seat')return 'Palms down · fingers forward'
    if(g.count===4&&g.phase==='air')return 'Release '+label(map.KeyD)+' to return to feet'
    return ''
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
    },
    hint(g,map){
      if(!g.count)return 'Tap '+label(map.ArrowUp)+' twice for a full twist'
      if(g.count===1&&g.phase==='air'&&g.twist<1)return 'Twist power · '+Math.round(g.settings.twist*100)+'%'
      return ''
    }
  }
}

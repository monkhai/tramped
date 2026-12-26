import {releaseDefaults} from './release-flight.js'

// The two full twists use the same taps and the same athlete settings.
// Only the shape and release time change between the two takeoffs.
const flips={
  4:{key:'KeyF',release:65},
  6:{key:'KeyA',release:85}
}
function input(game){
  if(game.phase==='ready'&&!game.count)game.press('Space')
  if(game.phase!=='air')return
  if(flips[game.count+1]&&game.stage==='fall')game.press('ArrowLeft')
  const flip=flips[game.count]
  if(!flip)return
  const ms=Math.round(game.t*1000)
  if(game.count===6&&ms===0)game.release('Space')
  if(ms===flip.release){
    game.release('ArrowLeft')
    game.press(flip.key)
  }
  if(ms===240||ms===415)game.press('ArrowUp')
  if(ms===290||ms===465)game.release('ArrowUp')
  if(ms===850)game.release(flip.key)
}

export const timedTwists={
  label:'Twist timing',speed:releaseDefaults.speed,seconds:9.25,input,
  warmUp(game){
    // Show one plain approach bounce before each trick.
    while(game.count<3&&game.total<5){
      input(game)
      game.step()
    }
  },
  hint(game){
    if(game.phase!=='air')return ''
    if(game.count===3)return 'Straight → twist speeds up the flip'
    if(game.count===5)return 'Puck → twist slows the flip'
    if(!game.spin||game.activeShape==='open')return ''
    const entry=game.count===4?'Straight':'Puck'
    const shape=game.activeShape==='twist'?entry+' → twist':entry
    return shape+' · '+Math.round(Math.abs(game.rotation)*180/Math.PI)+'°/s flip'
  }
}

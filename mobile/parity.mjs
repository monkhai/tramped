import {SpringFlight,springDefaults,maxStats} from '../web/spring-flight.js'
import {SpringBed} from '../web/spring-bed.js'
import {encodeBed,encodeStep} from '../engine/bed.js'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const opts={...springDefaults,...maxStats,unload:true,recover:true,progressive:true}
const input=[],out=[]
class ReferenceBed extends SpringBed {
  advance(...args){
    const data=encodeBed(this)
    encodeStep(data,this,...args)
    input.push(Buffer.from(data.buffer))
    const touch=super.advance(...args)
    out.push(this.world.bodies.flatMap(n=>[...n.pos,...n.vel,...n.omega,...n.q]))
    return touch
  }
}
class RecordedFlight extends SpringFlight {
  createDynamics(options){return new ReferenceBed(options)}
}
const game=new RecordedFlight(opts)
game.press('Space')
for(let i=0;i<1550;i++){
  if(i===630)game.press('ArrowLeft')
  if(i===710){game.release('ArrowLeft');game.press('KeyD')}
  if(i===745){game.release('KeyD');game.press('KeyF')}
  if(i===820)game.press('ArrowUp')
  game.step()
  if(game.phase==='miss'){game.reset();game.press('Space')}
}
const result=spawnSync(process.argv[2],[String(input[0].length/8)],{input:Buffer.concat(input),maxBuffer:30000000})
assert.equal(result.status,0)
let count=0,max=0,athlete=0
for(let i=0;i<out.length;i++)for(let j=0;j<793;j++){
  const diff=Math.abs(result.stdout.readDoubleLE((i*793+j)*8)-out[i][j])
  if(diff!==0){if(!count)console.log('first',i,j,diff);count++;max=Math.max(max,diff);if(j>=780)athlete++}
}
console.log({steps:out.length,count,max,athlete})
assert.equal(count,0)

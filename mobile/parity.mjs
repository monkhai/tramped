import {SpringFlight,springDefaults,maxStats} from '../studies/physics/spring-flight.js'
import {nativeAdvance} from './native-bed.js'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const opts={...springDefaults,...maxStats,unload:true,recover:true,progressive:true}
const game=new SpringFlight(opts)
let input=[],out=[]
globalThis.arenaStep=d=>input.push(Buffer.from(new Uint8Array(d.buffer)))
game.press('Space')
for(let i=0;i<1550;i++){
  const b=game.dynamics,original=b.advance
  b.advance=function(...args){
    const a=this.athlete
    const shadow=Object.create(this)
    shadow.athlete=structuredClone({pos:a.pos,q:a.q,vel:a.vel,omega:a.omega,inertia:a.inertia,mass:a.mass})
    shadow.surface={heights:new Float64Array(60)}
    nativeAdvance.apply(shadow,args)
    const result=original.apply(this,args)
    out.push(this.world.bodies.flatMap(n=>[...n.pos,...n.vel,...n.omega,...n.q]))
    return result
  }
  if(i===630)game.press('ArrowLeft')
  if(i===710){game.release('ArrowLeft');game.press('KeyD')}
  if(i===745){game.release('KeyD');game.press('KeyF')}
  if(i===820)game.press('ArrowUp')
  game.step()
  b.advance=original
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

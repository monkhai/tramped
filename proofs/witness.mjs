// Reconstruct the same pre-solve state for every counterfactual. These
// experiments run in memory and are never registered with the game.
import assert from 'node:assert/strict'
import {SpringBed} from '../web/spring-bed.js'
import {SpringFlight} from '../web/spring-flight.js'
import {strongHeightRun} from '../web/spring-demo.js'

function probe(source,args,options={},substeps=1,disableContact=false){
  const bed=new SpringBed({...source.options,...options},null)
  bed.grid.restore(source.grid.snapshot())
  bed.form=source.form.slice()
  for(const key of ['pos','vel','q','omega','inertia'])
    bed.athlete[key]=source.athlete[key].slice()
  if(disableContact)bed.world.contactGenerators.length=0
  const node=bed.grid.nodes[35]
  const height=node.pos[1],velocity=node.vel[1]
  for(let i=0;i<substeps;i++)bed.advance(args[0]/substeps,...args.slice(1))
  return {mass:node.mass,damping:node.linearDamping,dt:args[0],height,velocity,
    impulse:bed.world.contacts.filter(c=>c.b===node).reduce((s,c)=>s+c.lambdaN,0),
    force:node.force[1],travel:node.pos[1]-height,endVelocity:node.vel[1]}
}

const game=new SpringFlight(strongHeightRun.settings)
game.press('Space')
for(let i=1;i<890;i++)game.step()
const before=game.bodyHeight,bed=game.dynamics,advance=bed.advance.bind(bed)
let data
bed.advance=(...args)=>{
  const base=probe(bed,args)
  const withoutContacts=probe(bed,args,{},1,true)
  const inelastic=probe(bed,args,{contactRestitution:0})
  const linear=probe(bed,args,{progressive:false})
  const refined=probe(bed,args,{},4)
  assert.equal(base.impulse,0)
  assert.equal(base.travel,withoutContacts.travel)
  assert.equal(base.travel,inelastic.travel)
  assert.ok(linear.travel>.22&&linear.travel<.23)
  assert.ok(refined.travel<.08)
  data={base,withoutContacts:withoutContacts.travel,inelastic:inelastic.travel,
    withoutDeepSpring:linear.travel,fourSubsteps:refined.travel}
  return advance(...args)
}
game.step()
const node=bed.grid.nodes[35]
assert.equal(node.pos[1]-data.base.height,data.base.travel)
data.bodyTravel=game.bodyHeight-before
assert.ok(data.bodyTravel>0&&data.bodyTravel<.0013)

// The isolated step improves with smaller substeps. Check what that same
// intervention would do to the actual jump timing across four landings.
// The controller still runs every 5 ms and observes the last substep.
function jumpRun(n){
  const g=new SpringFlight(strongHeightRun.settings)
  const dynamics=g.dynamics,solve=dynamics.advance.bind(dynamics)
  if(n>1)dynamics.advance=(dt,angle,spin,locked,rebound)=>{
    let touching
    for(let j=0;j<n;j++){
      touching=solve(dt/n,angle,spin,locked,rebound)
      spin=dynamics.athlete.omega[2]
      angle+=spin*dt/n
    }
    return touching
  }
  const takeoff=[],peak=[]
  g.press('Space')
  for(let i=1;i<=2100&&peak.length<4;i++){
    g.step()
    if(g.count>takeoff.length)takeoff.push(i)
    if(g.lastLanding?.jump===peak.length+1)peak.push(g.lastLanding.peak)
  }
  assert.equal(peak.length,4)
  return {takeoff,peak}
}
data.originalRun=jumpRun(1)
data.subdividedRun=jumpRun(4)
assert.equal(data.originalRun.takeoff[3],1363)
assert.equal(data.subdividedRun.takeoff[3],1350)
assert.ok(data.subdividedRun.peak[3]-data.originalRun.peak[3]>.28)
console.log(JSON.stringify(data,null,2))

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
console.log(JSON.stringify(data,null,2))

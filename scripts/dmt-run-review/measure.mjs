// Compare both approaches using the fitted athlete and one immutable Mount
// replay. The two original imports supply the same track and phase clock.
import {execFileSync} from 'node:child_process'
import {displayRig} from '../../web/visuals/rig.js'
import {measure} from '../../web/anatomy.js'
import {bodyMeter} from '../../web/flight.js'
import {replay} from '../../web/dmt/replay.js'
import {stepIndex,runSpeed} from '../../web/dmt/approach.js'
import {footProfile} from '../../web/dmt/landing-motion.js'
import {stride} from '../../web/dmt/stride.js'

const game=new URL('../../web/dmt/',import.meta.url)
const source=execFileSync('git',['show','ca82af03736044374d4ac0f9f80fbd1aba50217e:web/dmt/stride.js'],
  {cwd:game,encoding:'utf8'}).replace(/from '(\.[^']+)'/g,(_,file)=>"from '"+new URL(file,game).href+"'")
const before=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const meter=bodyMeter(),roll=footProfile(meter),frames=replay({},meter)
function sample(motion){
  const rig=displayRig(),plants=[]
  let last,knee=0
  for(const f of frames){
    if(!f.run)break
    const legs=motion(f),pose=legs.pose??f.pose
    rig.applyPose(pose,false,0,legs)
    const body=measure(rig),raw=-body.minY
    const y=raw+legs.weight*(Math.max(raw,legs.hipHeight)-raw)
    const i=stepIndex(f.x),side=rig.sides[i%2],m=side.ankle.matrixWorld.elements
    const pitch=(side.thigh.rotation.z+side.knee.rotation.z+side.ankle.rotation.z)*180/Math.PI-pose.lean
    const sole=roll(pitch)
    const entry=plants[i]??={x:[],speed:f.vx}
    if(Math.abs(m[13]+y-sole.h)<.006)entry.x.push(f.x-(1-legs.weight)*body.center.x+m[12]-sole.dx)
    const angles=rig.sides.map(j=>j.knee.rotation.z)
    if(last)angles.forEach((a,i)=>{knee=Math.max(knee,Math.abs(a-last[i])*180/Math.PI)})
    last=angles
  }
  let widest=0,kneeAtGather,ankleLead,contact
  for(const [tick,f] of frames.entries()){
    if(!['bed','hurdle'].includes(f.phase))continue
    const legs=motion(f)
    rig.applyPose(legs?.pose??f.pose,true,0,legs?.placement?.contact?null:legs)
    const [left,right]=rig.sides
    const points=s=>s.hand.matrixWorld.elements
    const a=points(left),b=points(right)
    widest=Math.max(widest,Math.hypot(a[12]-b[12],a[13]-b[13],a[14]-b[14]))
    if(tick===620)kneeAtGather=left.knee.matrixWorld.elements[13]
    if(f.phase==='bed'){
      contact=tick
      ankleLead=left.ankle.matrixWorld.elements[12]
      break
    }
  }
  const drift=({x})=>1000*(Math.max(...x)-Math.min(...x))
  const full=plants.slice(0,-1).filter(p=>p.speed===runSpeed)
  return {
    'first plant (mm)':drift(plants[0]).toFixed(1),
    'complete full-speed plants':full.length,
    'worst full-speed slip (mm)':Math.max(...full.map(drift)).toFixed(1),
    'maximum knee change (deg/tick)':knee.toFixed(2),
    'lead knee above hip, frame 620 (cm)':(kneeAtGather*100).toFixed(1),
    'max hand separation (cm)':(widest*100).toFixed(1),
    'ankle ahead of hip at contact (cm)':(ankleLead*100).toFixed(1),
    'contact tick':contact
  }
}
console.table({reviewed:sample(before.stride),proposed:sample(stride)})

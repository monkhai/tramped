import {Vector3} from 'three'
import {createAthlete} from '../pose/athlete.js'
import {takeoffPose} from '../transition/motion.js'
import {math} from '../engine/runtime.js'

// Approximate game weights. The trunk and head carry 57%, each arm 5%,
// and each leg 16.5%. Columns are joint pair, mass fraction, distance of
// the segment center from the first joint as a fraction, and radius in m.
const trunk = [
  ['hip', 'lumbar', .12, .40, .125],
  ['lumbar', 'middle', .08, .50, .107],
  ['middle', 'chest', .09, .50, .117],
  ['chest', 'neck', .20, .46, .145],
  ['neck', 'head', .08, .52, .093]
]
const limbs = [
  ['shoulder', 'elbow', .028, .44, .055],
  ['elbow', 'wrist', .016, .43, .042],
  ['wrist', 'hand', .006, .46, .033],
  ['thigh', 'knee', .105, .43, .085],
  ['knee', 'ankle', .046, .43, .057],
  ['ankle', 'toe', .014, .40, .042]
]

// Cache the anatomy and the matrix references, never a sampled pose. Only
// the three translation components of each endpoint change on a new tick.
const segments=new WeakMap()
function massProperties(rig){
  let entry=segments.get(rig)
  if(!entry){
    const packet=new Float64Array(7+9*(trunk.length+rig.sides.length*limbs.length))
    const endpoints=[]
    function append(joints,parts){
      for(const [start,end,mass,f,radius] of parts){
        packet.set([mass,f,radius],7+9*endpoints.length)
        endpoints.push([joints[start],joints[end]])
      }
    }
    append(rig.joints,trunk)
    for(const side of rig.sides)append(side,limbs)
    segments.set(rig,entry={packet,endpoints})
  }
  const {packet:d,endpoints}=entry
  const hip=rig.joints.hip.matrixWorld.elements
  d[0]=hip[12];d[1]=hip[13];d[2]=hip[14]
  for(let i=0,k=10;i<endpoints.length;i++,k+=9){
    const a=endpoints[i][0].matrixWorld.elements,b=endpoints[i][1].matrixWorld.elements
    d[k]=a[12];d[k+1]=a[13];d[k+2]=a[14]
    d[k+3]=b[12];d[k+4]=b[13];d[k+5]=b[14]
  }
  math.mass(d)
  return d
}

// The socks are rigid children of the ankles. Their geometry includes the
// heel, arch and toe past the toe joint, even in a transforms-only pose.
const feet = new WeakMap()
export function sockSupport(rig) {
  if (!feet.has(rig)) {
    const meshes = []
    for (const {ankle} of rig.sides) ankle.traverse(m => {
      if (m.isMesh && m.material.name === 'Rib knit socks') meshes.push(m)
    })
    if (meshes.length !== 2) throw new Error('Expected two sock meshes on the athlete rig')
    feet.set(rig, {meshes})
  }
  const entry=feet.get(rig),{meshes}=entry
  const n=meshes[0].geometry.attributes.position.array.length
  if(math?.bindSupport&&n===meshes[1].geometry.attributes.position.array.length){
    if(entry.backend!==math||entry.count!==n){
      // Share the two levels of bounds and last contact indices with
      // arenaSupport. Both feet can change orientation on every query.
      const blocks=Math.ceil(n/(3*16)),groups=Math.ceil(blocks/16)
      entry.job=math.bindSupport(36+2*n+12*(blocks+groups)+2)
      entry.count=n
      entry.backend=math
      entry.job.data[34]=n
      entry.versions=[-1,-1]
      entry.attributes=[]
    }
    const {data:d,run}=entry.job
    for(let i=0;i<2;i++){
      const p=meshes[i].geometry.attributes.position
      d.set(meshes[i].matrixWorld.elements,16*i)
      // Metal keeps the contact profile from the bind pose. The web
      // display mesh changes when the toes roll and when a stride plants.
      if(!entry.attributes[i]||(!math.bindSoles&&(entry.attributes[i]!==p||entry.versions[i]!==p.version))){
        d.set(p.array,36+i*n)
        d[35]=1
        entry.attributes[i]=p
        entry.versions[i]=p.version
      }
    }
    run()
    return {minY:d[32],footX:d[33]}
  }
  let minY = Infinity
  for (const mesh of meshes) {
    const a = mesh.geometry.attributes.position.array, m = mesh.matrixWorld.elements
    for (let i = 0; i < a.length; i += 3) {
      const y = m[1]*a[i] + m[5]*a[i+1] + m[9]*a[i+2] + m[13]
      if (y < minY) minY = y
    }
  }
  // A 2 mm contact patch keeps the support point from jumping between
  // heel and ball as the sole rolls through flat. Keep the exact depth.
  let x = 0, weight = 0
  for (const mesh of meshes) {
    const a = mesh.geometry.attributes.position.array, m = mesh.matrixWorld.elements
    for (let i = 0; i < a.length; i += 3) {
      const y = m[1]*a[i] + m[5]*a[i+1] + m[9]*a[i+2] + m[13]
      const gap = y - minY
      if (gap >= .002) continue
      const w = (1 - gap / .002) ** 2
      x += w * (m[0]*a[i] + m[4]*a[i+1] + m[8]*a[i+2] + m[12])
      weight += w
    }
  }
  return {minY, footX: x / weight}
}

// Call after rig.applyPose. All positions are world metres. The moment per
// kg is about the world Z axis through the athlete's current center of mass.
export function measure(rig,part) {
  if(math?.mass){
    const d=massProperties(rig)
    if(part==='inertia')return d[6]
    const center=new Vector3(d[3],d[4],d[5])
    return part==='center'?{center}:{center,inertia:d[6],...sockSupport(rig)}
  }
  const origin = new Vector3().setFromMatrixPosition(rig.joints.hip.matrixWorld)
  const center = new Vector3()
  let moment = 0
  function add(joints, segments) {
    for (const [start, end, mass, f, radius] of segments) {
      const a = joints[start].matrixWorld.elements, b = joints[end].matrixWorld.elements
      const dx = b[12]-a[12], dy = b[13]-a[13], dz = b[14]-a[14]
      const x = a[12]-origin.x + f*dx, y = a[13]-origin.y + f*dy
      center.x += mass*x
      center.y += mass*y
      center.z += mass*(a[14]-origin.z + f*dz)

      // A circular cylinder with linearly varying density has axial
      // variance L²(1/12 - (f - 1/2)²). Project the length and cross-section
      // onto XY so a limb pointing along Z retains its finite width.
      const xy = dx*dx + dy*dy
      const axial = xy * (1/12 - (f - .5)**2)
      const cross = radius**2 / 4 * (1 + dz*dz/(xy + dz*dz))
      moment += mass * (x*x + y*y + axial + cross)
    }
  }
  add(rig.joints, trunk)
  for (const side of rig.sides) add(side, limbs)
  const inertia = moment - center.x**2 - center.y**2
  if(part==='inertia')return inertia
  if(part==='center')return {center:center.add(origin)}
  return {center: center.add(origin), inertia, ...sockSupport(rig)}
}

export function makeInertiaTable(poses) {
  const rig = createAthlete({contactsOnly:true})
  function inertia(pose) {
    rig.applyPose(pose, true)
    return measure(rig,'inertia')
  }
  const base = inertia(poses.straight)
  return {
    straight: 1,
    tuck: inertia(poses.tuck) / base,
    pike: inertia(poses.pike) / base,
    takeoff: inertia(takeoffPose(poses.straight)) / base
  }
}

// The independent rotation study uses the same segment measurements in 3D.
export {trunk as trunkSegments, limbs as limbSegments}

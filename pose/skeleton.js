import * as THREE from 'three'

const rad = Math.PI / 180
const smooth = THREE.MathUtils.smoothstep

export function node(parent, x=0, y=0, z=0) {
  const o = new THREE.Group()
  o.position.set(x,y,z)
  parent.add(o)
  return o
}

// The measured and displayed rigs share joint transforms. A native rig
// attaches its baked limbs in addBody and skips procedural leg building.
export function createSkeleton(finish,addBody,addLeg) {
  const root = new THREE.Group()
  root.name = 'Gymnast'
  const hip=node(root), base=node(hip)
  const lumbar=node(base,0,.155)
  const middle=node(lumbar,0,.105)
  const chest=node(middle,0,.11)
  // Split the rib-to-shoulder span on the fitted gymnast. Keep the neck
  // and clavicle fits in their existing local coordinates. The physics
  // rig and saved pose format still use the original spine channels.
  const upperChest=finish?.upperSpine&&node(chest,0,.08)
  const collar=upperChest?node(upperChest,0,-upperChest.position.y):chest
  const neck=node(collar,0,.22)
  const head=node(neck, .013, .28)
  const joints={hip,lumbar,middle,chest,neck,head}
  if(upperChest)joints.upperChest=upperChest
  const bend=[]
  const sides = [1,-1].map(s=>{
    const thigh=node(base,0,0,s*.078)
    const knee=node(thigh,0,-.445,-s*.021)
    const ankle=node(knee,0,-.43,-s*.016)
    const toe=node(ankle,.18,-.055,0)
    const shoulder=node(collar,0,.16,.188*s)
    const elbow=node(shoulder,0,-.30)
    const wrist=node(elbow,0,-.255)
    const hand=node(wrist,0,-.179)
    if(s===1) Object.assign(joints,{shoulder,elbow,wrist,hand,knee,ankle,toe})
    if(addLeg)bend.push(addLeg(base,thigh,knee,ankle,s))
    return {s,thigh,knee,ankle,shoulder,elbow,wrist,hand,toe}
  })
  for(const [name,joint] of Object.entries(joints))joint.name=name

  const {deform,dress}=addBody(root,base,joints,sides,finish)
  bend.push(deform)

  function applyPose(p={}, transformsOnly=false, minimumCurl=0, stride=null) {
    const a=k=>(p[k]??0)*rad
    // Keep pelvis tilt distinct from hip flexion. Positive back angles
    // round the torso forward and negative angles arch it backward.
    hip.rotation.set(a('leanSide'),a('leanTwist'),0,'YXZ')
    base.rotation.z=-a('lean')
    for(const key of ['lumbar','middle','chest','neck']){
      joints[key].rotation.set(a(key+'Side'),a(key+'Twist'),-a(key),'ZXY')
    }
    if(upperChest)upperChest.rotation.z=-a('upperChest')
    // Let each clavicle rise on an arc during the overhead reach. The
    // chest-to-shoulder distance stays fixed, including during scrubbing.
    const lift=.064*smooth(a('shoulder'),65*rad,175*rad)
    const high=.16*Math.cos(lift)+.188*Math.sin(lift)
    const wide=.188*Math.cos(lift)-.16*Math.sin(lift)
    for(const {s,thigh,knee,ankle,shoulder,elbow,wrist} of sides){
      // X points forward, Y up, Z to the side. Mirroring only the two
      // off-plane axes keeps the arms and legs paired around the midline.
      thigh.rotation.set(-s*a('hipSide'),-s*a('hipTwist'),a('hip')+a('lean'),'ZXY')
      knee.rotation.set(-s*a('kneeSide'),-s*a('kneeTwist'),-a('knee'),'ZXY')
      ankle.rotation.set(-s*a('ankleSide'),-s*a('ankleTwist'),-a('ankle'),'ZXY')
      shoulder.position.set(0,high,s*wide)
      shoulder.rotation.set(-s*a('spread'),-s*a('shoulderTwist'),a('shoulder'),'ZXY')
      elbow.rotation.set(-s*a('elbowSide'),-s*a('elbowTwist'),a('elbow'),'ZXY')
      if(stride){
        // Independent sagittal joint angles during a running stride.
        const limb=s>0?stride.near:stride.far
        for(const [joint,angle] of [[thigh,limb.hip+(p.lean??0)],[knee,-limb.knee],[ankle,-limb.ankle],
            [shoulder,limb.shoulder],[elbow,limb.elbow]]){
          joint.rotation.z+=(angle*rad-joint.rotation.z)*stride.weight
        }
      }
      wrist.rotation.set(-s*a('wristSide'),-s*a('wristTwist'),a('wrist'),'ZXY')
    }
    finish?.arms?.(sides,p)
    root.updateMatrixWorld(true)
    if(!transformsOnly&&!finish?.contactsOnly){
      for(const {knee,ankle,wrist,hand} of sides){
        const point=new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld)
        const shin=new THREE.Line3(new THREE.Vector3().setFromMatrixPosition(knee.matrixWorld),
          new THREE.Vector3().setFromMatrixPosition(ankle.matrixWorld))
        const dist=shin.closestPointToPoint(point,true,new THREE.Vector3()).distanceTo(point)
        wrist.userData.curl(Math.max(minimumCurl,(1-smooth(dist,.095,.235))*smooth(a('knee'),.25,1.4)))
      }
      for(const update of bend)update()
    }
  }
  return {root,joints,applyPose,sides,dress}
}

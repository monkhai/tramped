import {Euler,Quaternion,Vector3} from 'three'

// Hinge centres from the fitted hand, in mm forward, down and inward
// from the wrist. Little finger through thumb, proximal to distal.
const pivots=[
  [-29.7,78.1,13.9], [-35.2,100.1,21.3], [-38,117.8,35.5],
  [-14.5,90.7,8.3], [-17.9,117.3,14.4], [-20.5,143,33.5],
  [4.7,96.5,7.2], [2.8,130.3,14.3], [-0.2,156.4,28],
  [22.1,93.3,10.3], [24,125.7,17.5], [21.6,147.8,28.8],
  [20.2,36.1,25], [34.7,61.2,32.6], [39.6,91.9,37.2]
]

// Additional joint rotations over the relaxed grip in the bind mesh.
// First the palm, then three bends per digit and thumb opposition.
// The trouser and bare shin profiles need different contact angles.
const fold=[0,0,0,63,72.2,34.8,61.4,72.1,33.9,70.35,83.6,42.5,57.3,79.5,43.9,33.3,-5.4,37.4,36.3]
const tuck=[11.7,13.9,-19.5,-1.2,2.1,8.7,11.4,16.1,16.4,21.9,15,9.8,3.5,14,10.2,-22.9,-17.1,8.8,14.1]
const tuckF=[28.7,18.6,-12.5,-10.2,13.2,15.6,14.9,7.8,10.8,25.4,11.5,10.7,14.8,18.5,13.1,-24.1,-21.4,19.7,8.8]
const pike=[-1.05,-19,-9.3,-3.3,-6.2,0.4,-2.4,-4.8,-0.4,6.3,-13,-5,4.6,-12,-5.1,-2.2,-3.4,13.9,7.6]
const pikeF=[7.2,-16.1,7.7,1.8,0.7,2.9,7,-4.3,2.4,3.2,-3.2,2.7,-9,-4.2,4.2,-10.4,-11.8,1,3]
const seat=[20.9,0.6,-1.3,-27.1,-27.4,-11.2,-23.8,-28.2,-10.2,-22.9,-23.2,-8.4,-25.6,-20.1,-7.9,-24.1,-5.3,-0.2,-0.2]
const tuckLeft=[11.8,14.1,-17.7,2.3,2.7,7.8,10.6,16.1,14.5,23.3,15.7,10,4.2,13.7,10.1,-22.4,-17.1,8.8,14.1]
const pikeLeft=[-0.9,-19.6,-9.3,-2.7,-6.5,0.4,-2.3,-4.8,-0.3,6.6,-13.8,-4.9,4.5,-11.9,-5.2,-4.5,-3,14.2,7.9]

export function bindGrip(bind,palm,s,female){
  const radians=Math.PI/180,rx=new Vector3(s,0,0),rz=new Vector3(0,0,-1)
  const angles=new Euler(),previous=new Vector3(),basis=new Quaternion()
  palm.cup=new Quaternion()
  const digits=[]
  let parent
  for(let i=0;i<pivots.length;i++){
    const [x,y,z]=pivots[i]
    const position=new Vector3(x,-y,-s*z).multiplyScalar(.001)
    if(i%3===0){
      parent=palm
      previous.set(0,0,0)
    }
    position.sub(previous)
    previous.add(position)
    const quaternion=new Quaternion()
    parent=bind({position,quaternion},parent)
    digits.push(quaternion)
  }
  // The two trouser panels have independent folds under the fingertips.
  const curl=female?tuckF:s===1?tuck:tuckLeft
  const support=female?pikeF:s===1?pike:pikeLeft
  let a=0,b=0,c=0,d=0
  function angle(i){
    return radians*(a*curl[i]+b*support[i]+c*fold[i]+d*seat[i])
  }
  return function fit({grab=0,cradle=0,hold=0,sit=0}={}){
    if(a===grab&&b===cradle&&c===hold&&d===sit)return
    a=grab
    b=cradle
    c=hold
    d=sit
    palm.cup.setFromEuler(angles.set(s*angle(0),-s*angle(1),-angle(2)))
    for(let i=0;i<12;i++)digits[i].setFromAxisAngle(rx,angle(i+3))
    digits[12].setFromAxisAngle(rx,angle(15)).multiply(basis.setFromAxisAngle(rz,angle(16)))
    digits[13].setFromAxisAngle(rz,angle(17))
    digits[14].setFromAxisAngle(rz,angle(18))
  }
}

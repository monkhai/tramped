import {Vector2,Vector3,Vector4,MathUtils} from 'three'
import profile from './shading.json' with {type:'json'}
import femaleProfile from './female-shading.json' with {type:'json'}
import {stillPose} from './stills.js'
import {fittedPose} from './positions.js'

// Each frozen pose carries its own light visibility and registered detail.
// Interpolate the nearest studies from joint angles. This also works during
// a scrub, when an athlete changes shape in mid-turn, and on interrupted keys.
const features={hip:42,knee:52,shoulder:50,spread:32,elbow:55,lumbar:25,hold:.57,sit:.42,ankle:22}
const keys=Object.keys(features)
const studies=profile.order.map(name=>{
  const p=fittedPose(stillPose(name),Number(name==='puck'))
  return keys.map(k=>p[k]??0)
})

export function weights(p,out=new Float32Array(studies.length)){
  let total=0
  for(let i=0;i<out.length;i++){
    let d=.095
    for(let j=0;j<keys.length;j++){
      const key=keys[j]
      const distance=((p[key]??0)-studies[i][j])/features[key]
      d+=distance*distance
    }
    total+=out[i]=1/(d*d)
  }
  for(let i=0;i<out.length;i++)out[i]/=total
  return out
}

// Contact is much later than the initial fold. Fade the hand shadow
// in as the palm closes. Below half a byte of influence leave the
// original pose blend alone, including all ten fully held studies.
export function openLight(weight,closure){
  return weight*MathUtils.smoothstep(weight,0.0005,0.002)*
    (1-MathUtils.smoothstep(closure,.53,1))
}

export function selectDetails(weights,studies){
  // As two candidate poses trade third place, taper that contribution
  // continuously through zero, instead of swapping whole wrinkle maps.
  let i=-1,j=-1,k=-1,fourth=0
  for(let t=0;t<weights.length;t++){
    if(k>=0&&weights[t]<=weights[k]){fourth=Math.max(fourth,weights[t]);continue}
    if(k>=0)fourth=weights[k]
    if(i<0||weights[t]>weights[i]){k=j;j=i;i=t}
    else if(j<0||weights[t]>weights[j]){k=j;j=t}
    else k=t
  }
  const q=Math.max(.24,weights[i]+weights[j]+weights[k]-3*fourth)
  studies[0].set(i%4/4,Math.floor(i/4)/3,(weights[i]-fourth)/q)
  studies[1].set(j%4/4,Math.floor(j/4)/3,(weights[j]-fourth)/q)
  studies[2].set(k%4/4,Math.floor(k/4)/3,(weights[k]-fourth)/q)
}

// Each rig owns its uniforms. WebGL reads these objects directly. Metal
// copies their values into its light buffer only when the pose changes.
export function poseLight(female){
  const {order}=female?femaleProfile:profile
  const tuck=order.indexOf('tuck'),pike=order.indexOf('pike')
  const mixes=new Float32Array(order.length)
  const shapeA={value:new Vector4()},shapeB={value:new Vector4()},shapeC={value:new Vector4()}
  const shapes={shapeA,shapeB,shapeC}
  const studies=[new Vector3(),new Vector3(),new Vector3()]
  const fold=new Vector2()
  const detail={jointFold:{value:fold},overheadReach:{value:0},elbowBend:{value:0},
    studyA:{value:studies[0]},studyB:{value:studies[1]},studyC:{value:studies[2]}}
  function update(p){
    weights(p,mixes)
    detail.overheadReach.value=p.reach??0
    detail.elbowBend.value=MathUtils.smoothstep(p.elbow,23,99)
    const radians=Math.PI/180
    fold.set(MathUtils.smoothstep((p.hip+(p.lean??0))*radians,.12,1.78),
      MathUtils.smoothstep(p.knee*radians,.18,2.38))
    selectDetails(mixes,studies)
    shapeA.value.fromArray(mixes)
    shapeB.value.fromArray(mixes,4)
    shapeC.value.set(mixes[8],mixes[9],openLight(mixes[tuck],p.grab),openLight(mixes[pike],p.cradle))
  }
  function bind(rig,publish){
    const pose=rig.applyPose
    rig.applyPose=(source,transformsOnly,wrap,stride)=>{
      const p=pose(source,transformsOnly,wrap,stride)
      if(!transformsOnly){
        update(p)
        publish?.(shapes,detail)
      }
      return p
    }
  }
  return {shapes,detail,bind}
}

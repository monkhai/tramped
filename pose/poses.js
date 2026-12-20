import startingSet from '../design/poses/starting-poses.json' with {type:'json'}

// All angles are relative degrees. A positive spread moves both limbs outward.
// Side and twist angles are reflected between left and right. The pelvis can
// tilt without pulling the thighs away from their selected forward angle.
export const groups = [
  ['Spine','spine', [
    ['Pelvis','lean','leanSide','leanTwist',[-80,100],[-45,45],[-90,90]],
    ['Lower back','lumbar','lumbarSide','lumbarTwist',[-40,70],[-30,30],[-45,45]],
    ['Mid back','middle','middleSide','middleTwist',[-40,70],[-30,30],[-45,45]],
    ['Upper back','chest','chestSide','chestTwist',[-45,70],[-35,35],[-50,50]],
    ['Head','neck','neckSide','neckTwist',[-75,80],[-60,60],[-90,90]]
  ]],
  ['Legs','leg', [
    ['Hips','hip','hipSide','hipTwist',[-55,175],[-35,135],[-100,100]],
    ['Knees','knee','kneeSide','kneeTwist',[0,160],[-30,30],[-90,90]],
    ['Ankles','ankle','ankleSide','ankleTwist',[-30,80],[-60,60],[-90,90]]
  ]],
  ['Arms','arm', [
    ['Shoulders','shoulder','spread','shoulderTwist',[-80,225],[-45,170],[-140,140]],
    ['Elbows','elbow','elbowSide','elbowTwist',[0,155],[-45,45],[-120,120]],
    ['Wrists','wrist','wristSide','wristTwist',[-90,90],[-80,80],[-150,150]]
  ]]
]
export const limits = Object.fromEntries(groups.flatMap(([, ,rows])=>rows.flatMap(row=>
  [1,2,3].map(i=>[row[i],row[i+3]]))))
export const names = {tuck:'Tuck', pike:'Pike', straight:'Straight'}
// Save writes to per-shape files. Reset uses the original set from Pose Studio.
export const initial = startingSet.poses

export function valid(p) {
  return p && typeof p === 'object' && Object.keys(p).length === Object.keys(limits).length &&
    Object.entries(limits).every(([k, [min,max]])=>Number.isFinite(p[k]) && p[k]>=min && p[k]<=max)
}

// Review a proposal in a separate tab without writing over a saved pose.
// A draft overrides the starting angles only, never a previous user's edits.
export function readDraft(search){
  const params=new URLSearchParams(search)
  const id=params.get('draft')
  if(!Object.hasOwn(names,id)||params.getAll('draft').length!==1)return null
  params.delete('draft')
  const pose={...initial[id]}
  if(!params.size)return null
  for(const [key,value] of params){
    if(!Object.hasOwn(limits,key)||params.getAll(key).length!==1||!value.trim())return null
    pose[key]=Number(value)
  }
  return valid(pose)?{id,pose}:null
}

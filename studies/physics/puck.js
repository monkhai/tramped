import straight from '../../design/poses/straight.json' with {type:'json'}

// Working puck for the practice athlete. Angles are flexion from neutral.
// The thighs stay clear of the chest, with the arms drawn in for twisting.
export const puck=Object.freeze({
  ...straight,lean:4,lumbar:4,middle:3,chest:3,neck:-3,
  hip:77,knee:91,ankle:73,shoulder:19,spread:14,shoulderTwist:-18,
  elbow:144,elbowSide:-6,wrist:19,wristSide:-15,wristTwist:64
})

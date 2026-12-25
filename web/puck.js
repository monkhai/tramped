import straight from '../design/poses/straight.json' with {type:'json'}

// The quarter turn uses the same fold and keeps the layout's arm extension.
export const puckWithStraightArms=Object.freeze({
  ...straight,lean:4,lumbar:4,middle:3,chest:3,neck:-3,
  hip:77,knee:91,ankle:73,spread:14
})

// Draw the arms in for a half twist.
export const puck=Object.freeze({
  ...puckWithStraightArms,shoulder:19,shoulderTwist:-18,
  elbow:144,elbowSide:-6,wrist:19,wristSide:-15,wristTwist:64
})

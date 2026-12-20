import straight from '../../design/poses/straight.json' with {type:'json'}

// Surface names describe what touches the bed. 'Front' means stomach.
// The center of mass reaches a lower point on a horizontal landing than
// it does at toe contact. Heights are in metres above the flat webbing.
export const feetHeight=1.197643
const rad=Math.PI/180
export const drops={
  front:{
    height:.159,
    touch:{...straight,hip:-4,knee:36,ankle:54,lumbar:-4,middle:-2,chest:-3,neck:-18,
      shoulder:75,spread:66,elbow:99,wrist:-3},
    bent:{...straight,hip:-13,knee:55,ankle:52,lumbar:-10,middle:-8,chest:-8,neck:-11,
      shoulder:66,spread:99,elbow:105,wrist:3}
  },
  back:{
    height:.237,
    touch:{...straight,hip:38,knee:25,ankle:54,lumbar:5,middle:5,chest:7,neck:14,
      shoulder:64,spread:12,elbow:14},
    bent:{...straight,hip:64,knee:36,ankle:52,lumbar:11,middle:10,chest:12,neck:10,
      shoulder:42,spread:11,elbow:18}
  }
}
export const dropDistance=surface=>surface==='feet'?0:feetHeight-drops[surface].height
export const flatAngle=(surface,yaw)=>surface==='feet'?0:
  (surface==='back'?1:-1)*(Math.cos(yaw)>0?1:-1)*Math.PI/2

// The feet have missed their contact plane. Check where this trajectory
// will be when the torso reaches the bed. Count only an open, completed
// skill with room for both ends of the body, including lateral drift.
export function approachDrop(game){
  if(game.turns.length||game.heldShape||game.puckWeight>.1)return null
  if(game.action!=='drop'&&(game.pose.hip>30||game.pose.knee>38))return null
  if(Math.abs(Math.sin(game.angle))<.62)return null
  const surface=Math.sin(game.angle)*Math.cos(game.yaw)>0?'back':'front'
  const speed=-game.v
  const time=(Math.sqrt(speed*speed+2*game.gravity*dropDistance(surface))-speed)/game.gravity
  const finish=game.angle+game.rotation*time
  const flat=flatAngle(surface,game.yaw)
  const error=Math.atan2(Math.sin(finish-flat),Math.cos(finish-flat))
  if(Math.abs(error)>(surface==='back'?27:23)*rad)return null
  if(Math.abs(game.x+game.vx*time)>1.13)return null
  return {surface,begin:game.t,pose:game.pose,time,flat:finish-error}
}

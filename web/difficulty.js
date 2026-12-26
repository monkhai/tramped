// FIG Trampoline Code of Points 2025–2028, §17.1 and §21.4.3.
// All difficulty values are integer tenths. Angles are in turns.
export function judgedHalfTwists(turns){
  return Math.max(0,Math.ceil(2*turns-.5))
}

export function elementDifficulty(quarters,halfTwists,pikeOrStraight,backward,shapedJumpOrSeatDrop){
  const somersaults=Math.floor(quarters/4)
  if(somersaults>=5)return 0
  if(quarters===0&&halfTwists===0)return shapedJumpOrSeatDrop?1:0

  const base=[0,5,10,16,22][somersaults]+quarters%4
  const position=pikeOrStraight?(somersaults>=2?somersaults:somersaults===1&&halfTwists===0?1:0):0
  const direction=backward?(somersaults===2?1:somersaults===3?2:quarters===16?3:0):0
  const extraTwist=somersaults===2?Math.max(0,halfTwists-4):
    somersaults===3?2*Math.max(0,halfTwists-2):somersaults===4?2*halfTwists:0
  return base+halfTwists+position+direction+extraTwist
}

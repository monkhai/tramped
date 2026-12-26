// X increases down the runway. Zero is the near edge of the table.
// Heights, speeds and times are in metres and simulated seconds.
export const tableLength=1.2,tableWidth=.95,matLength=6,matWidth=2.5
export const deck=.225,boardLength=1.2,boardWidth=.60,handMat=.05
export const rad=Math.PI/180
export const mix=(a,b,u)=>a+(b-a)*u

// Turns are in quarter turns relative to the board. A side-on entry
// finishes squaring the shoulders during support. The handedness of
// the quarter-on distinguishes a Kasamatsu from a twisting Tsukahara.
export const entries=[
  {id:'handspring',name:'Handspring',on:0},
  {id:'tsukahara',name:'Tsukahara',on:-1},
  {id:'half-on',name:'Half-on',on:2},
  {id:'kasamatsu',name:'Kasamatsu',on:1,kas:true},
  {id:'full-on',name:'Full-on',on:4},
  {id:'yurchenko',name:'Yurchenko',on:0,round:true},
  {id:'roundoff-half',name:'Round-off ½ on',on:2,round:true},
  {id:'roundoff-three-quarter',name:'Round-off ¾ on',on:3,round:true},
  {id:'roundoff-full',name:'Round-off full on',on:4,round:true}
]
export function entryFor(id){
  return entries.find(e=>e.id===id)??entries.find(e=>e.id==='yurchenko')
}
export function nextTurn(e){
  const group=entries.filter(other=>other.round===e.round)
  return group[(group.indexOf(e)+1)%group.length]
}
export const boardYaw=e=>e.round?Math.PI:0
export const tableYaw=e=>boardYaw(e)+e.on*Math.PI/2
export const launchYaw=e=>tableYaw(e)+(e.on%2)*Math.PI/2
export const backward=e=>Math.cos(launchYaw(e))<0

// Elite approach speeds are measured AT the board, after the round-off.
// The three families have different angles into support and different
// ratios of horizontal carry to lift (see README, Motion references).
const handspring={speed:7.80,passive:3.45,spin:9.41,pitch:116,release:171.5,contact:.15,vx:3.30,vy:3.91}
const side={speed:7.45,passive:3.69,spin:9.82,pitch:121,release:172,contact:.15,vx:3.60,vy:3.64}
const roundoff={speed:5.61,passive:3.84,spin:10.14,pitch:130,release:167,contact:.16,vx:3.84,vy:3.48}
export const family=e=>e.round?roundoff:Math.abs(e.on)===1||e.on===2?side:handspring

// Watch examples only. These are instructions for the replay driver.
// The live simulation receives key edges, never a desired skill.
const flights=[
  {id:'layout',name:'Layout',flips:1},
  {id:'puck',name:'Puck',flips:1,fold:'puck',charge:.78},
  {id:'tuck',name:'Tuck',flips:1,fold:'tuck',charge:.44},
  {id:'pike',name:'Pike',flips:1,fold:'pike',charge:.52},
  {id:'double-tuck',name:'Double tuck',flips:2,fold:'tuck'},
  {id:'double-pike',name:'Double pike',flips:2,fold:'pike'},
  {id:'repulsion',name:'No salto',flips:0,charge:0},
  {id:'yamashita',name:'Yamashita',flips:0,fold:'pike',charge:0}
]
// A Kasamatsu needs the additional full twist in second flight.
export function flightsFor(e){
  if(e.kas)return flights.filter(f=>f.flips===1&&f.id!=='puck').map(f=>({
    ...f,twists:1,charge:f.fold==='tuck'?.55:f.fold==='pike'?.68:1
  }))
  const choices=flights.filter(f=>{
    if(f.id==='yamashita')return e.id==='handspring'
    if(e.id==='roundoff-three-quarter')return f.flips===1
    if(e.on===4)return f.flips<=1
    return true
  })
  const twists={handspring:1.5,tsukahara:2,yurchenko:2.5,'roundoff-half':1.5}
  choices.push({id:'twisting-layout',name:'Twisting layout',flips:1,twists:twists[e.id]??1})
  return choices
}

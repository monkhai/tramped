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
export const turnOn=e=>['','¼ turn','½ turn','¾ turn','Full turn'][Math.abs(e.on)]||
  (e.round?'Back handspring':'Front handspring')
export const boardYaw=e=>e.round?Math.PI:0
export const tableYaw=e=>boardYaw(e)+e.on*Math.PI/2
export const launchYaw=e=>tableYaw(e)+(e.on%2)*Math.PI/2
export const backward=e=>Math.cos(launchYaw(e))<0

// Elite approach speeds are measured AT the board, after the round-off.
// The three families have different angles into support and different
// ratios of horizontal carry to lift (see README, Motion references).
const handspring={run:7.80,speed:7.80,spin:9.36,pitch:116,release:171.5,contact:.15,vx:3.30,vy:3.91}
const side={run:7.55,speed:7.45,spin:9.79,pitch:121,release:172,contact:.15,vx:3.60,vy:3.64}
const roundoff={run:7.65,speed:5.61,spin:10.23,pitch:130,release:167,contact:.16,vx:3.84,vy:3.48}
export const family=e=>e.round?roundoff:Math.abs(e.on)===1||e.on===2?side:handspring

// Presets select the effort at the table. Only the player's opening
// and the resulting contact determine how many saltos actually finish.
const flights=[
  {id:'layout',name:'Layout',flips:1},
  {id:'tuck',name:'Tuck',flips:1,fold:'tuck',effort:.65},
  {id:'pike',name:'Pike',flips:1,fold:'pike',effort:.70},
  {id:'double-tuck',name:'Double tuck',flips:2,fold:'tuck'},
  // Straight legs carry more inertia. Commit the extra effort at the
  // block so the gymnast can finish opening before the feet arrive.
  {id:'double-pike',name:'Double pike',flips:2,fold:'pike',effort:1.03},
  {id:'repulsion',name:'No salto',flips:0},
  {id:'yamashita',name:'Yamashita',flips:0,fold:'pike',effort:.72}
]
// The Kasamatsu's built-in twist spends part of flight in a slower,
// longer shape. Set the extra impulse before release, never mid-flight.
export function flightsFor(e){
  if(e.kas)return flights.filter(f=>f.flips===1).map(f=>
    f.fold?{...f,effort:f.fold==='tuck'?.72:.8}:f)
  return flights.filter(f=>{
    if(f.id==='yamashita')return e.id==='handspring'
    if(e.id==='roundoff-three-quarter')return f.flips===1
    if(e.on===4)return f.flips<=1
    return true
  })
}

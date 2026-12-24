// Camera studies for inspecting the moving meshes under actual game light.
import {stage} from './scene.js'
import {pikeReview} from '../scripts/athlete/pike-review.js'
import {bodyMeter,poses} from './flight.js'
import {SpringFlight,springDefaults,maxStats} from './spring-flight.js'
import {strongTripleTuck,seatDrop,twistDemo} from './spring-demo.js'
const canvas=document.createElement('canvas')
let world
const shots={
  ready:{live:0,w:1520,h:650},
  flight:{live:1.2,w:1520,h:650},
  takeoff:{live:.55,w:1520,h:650},
  contact:{live:2.08,w:1520,h:650},
  angle:{live:0,w:1440,h:830,az:.55},
  follow:{live:1.2,w:1520,h:650,az:.49,zoom:1.92},
  gym:{pose:'tuck',angle:2.04,span:2.96,focus:1.04,lift:1.46,y:1.61,w:1672,h:941},
  hero:{pose:'tuck',angle:2.06,span:2.65,focus:.866,lift:.44,y:1.34,distance:7.35,w:1728,h:972},
  turn:{live:5.4,w:1520,h:650},
  landingView:{seat:1338,w:1520,h:650},
  layout:{pose:'straight',span:2.27,dy:-.21,w:690,h:1210},
  front:{pose:'straight',span:2.27,dy:-.21,w:690,h:1210,az:1.57},
  quarter:{pose:'straight',span:2.27,dy:-.21,w:690,h:1210,az:.80},
  rise:{pose:'takeoff',span:2.68,dy:-.074,w:690,h:1210,az:.83},
  tuck:{pose:'tuck',span:1.14,dy:-.108,w:940,h:960},
  tuckThree:{pose:'tuck',span:1.14,dy:-.108,w:940,h:960,az:.94},
  tuckFace:{pose:'tuck',span:1.14,dy:-.108,w:940,h:960,az:1.57},
  pike:{pose:'pike',span:.85,angle:-.15,w:1440,h:772},
  pikeThree:{pose:'pike',span:.89,angle:-.15,w:1440,h:772,az:.94},
  puck:{pose:'puck',span:1.68,dy:-.03,w:760,h:980,az:.88},
  feet:{pose:'straight',span:.386,dy:-1.039,w:800,h:760,lift:.04},
  feetThree:{pose:'straight',span:.386,dy:-1.039,w:800,h:760,az:.98,lift:.04},
  rails:{pose:'straight',span:3.45,lift:6,focus:-.15,y:4,az:.47,w:1552,h:970},
  bed:{pose:'straight',span:2.68,lift:2.36,focus:.02,y:3,az:0,w:1640,h:720},
  landing:{pose:'straight',span:2.38,lift:4.6,focus:.08,y:1.20,az:.45,w:1440,h:740},
}
const samples=[],seats=[]
const seatFrames=[1268,1281,1296,1312,1326,1338,1353,1370,1383,1416,1458,1697]
for(const [id,tick] of seatFrames.entries()){
  const focus=[2.19,1.78,1.10,.33,-.14,-.57,-.17,.38,.99,2.24,3.14,1.14][id]
  shots['seat'+id]={seat:tick,focus,lift:5.7,distance:5.4,az:.48,span:1.22,w:1170,h:880}
}
const snap=g=>({...g,x:g.x,surface:{...g.surface,heights:g.surface.heights.slice()}})
function seatRecord(){
  const g=new SpringFlight(seatDrop.settings,bodyMeter())
  seatDrop.warmUp(g)
  for(let i=Math.round(g.total*200);i<1760;i++){
    seatDrop.input(g)
    seats[i]=snap(g)
    g.step()
  }
}
const rotation=[]
function twistRecord(){
  const demo=twistDemo({...springDefaults,...maxStats,progressive:true,recover:true,unload:true})
  const g=new SpringFlight(demo.settings,bodyMeter())
  for(let i=0;i<=510;i++){
    demo.input(g)
    rotation.push(snap(g))
    g.step()
  }
}
function record(){
  const g=new SpringFlight(strongTripleTuck.settings,bodyMeter())
  for(let i=0;i<=1400;i++){
    strongTripleTuck.input(g)
    samples.push(snap(g))
    g.step()
  }
}

// Play the unmodified High Bounce simulation. Record only keyboard
// actions and let each physics tick determine the shape and rotation.
const pikes=[]
function pikeRecord(){
  const g=new SpringFlight(strongTripleTuck.settings,bodyMeter())
  for(let i=0;i<=Math.round(200*pikeReview.seconds);i++){
    pikeReview.input(g)
    if(i>=760)pikes[i]=snap(g)
    g.step()
  }
  const result=pikes.find(frame=>frame?.pendingLanding?.jump===3)?.pendingLanding
  if(!result?.ok||result.to!=='feet'||result.shape!=='pike'||Math.abs(result.flip*360-1080)>1)
    throw Error('Triple pike did not finish on its feet')
}

function pikeCamera(tick,close){
  if(!close)return {az:0,shot:{distance:10.4,lift:1.74,span:5.2}}
  const ease=(a,b)=>{
    const t=Math.min(1,Math.max(0,(tick-a)/(b-a)))
    return t*t*(3-2*t)
  }
  const folded=ease(933,1014)*(1-ease(1234,1288))
  const az=.57-.42*ease(976,1150)+.47*ease(1168,1318)
  return {az,shot:{distance:6.4,lift:1.38,span:3.15-1.09*folded}}
}
const routines={pike:pikes,seat:seats,twist:rotation,tuck:samples}

window.renderStudy={
  async start(athlete){
    record()
    seatRecord()
    twistRecord()
    world=await stage(canvas,true,undefined,athlete)
    return Object.keys(shots)
  },
  motion(name,tick,close){
    if(name==='pike'&&!pikes.length)pikeRecord()
    const sample=routines[name]?.[tick]
    if(!sample||sample.fall)throw Error('Unexpected frame '+name+' '+tick)
    world.resize(1152,name==='pike'?1320:1008)
    let shot,az=0
    if(name==='pike'){
      const camera=pikeCamera(tick,close)
      az=camera.az
      shot=camera.shot
    }else if(close){
      if(name==='seat'){
        az=.52
        const w=Math.min(1,Math.max(0,(Math.abs(tick-1340)-45)/65))
        shot={distance:5.4,lift:5.69,span:1.32+.52*w*w*(3-2*w)}
      }else{
        az=.57
        // Widen the review camera as the legs straighten for touchdown.
        const q=Math.max(0,Math.min(1,(tick-1168)/54))
        shot={distance:6,lift:1.47,span:name==='twist'?2.65:1.56+1.05*q*q*(3-2*q)}
      }
    }
    const info=world.render(sample,az,close?2:1,shot)
    return {info,pixels:canvas.toDataURL('image/jpeg',.972).split(',')[1]}
  },
  draw(id){
    const shot=shots[id]
    if(!shot)throw Error('Unknown render '+id)
    const {w,h,pose,az=0,angle=0,live,y=2.48,dy=0,lift=.28,focus=y+dy,zoom=1,span}=shot
    world.resize(w,h)
    const sample=shot.seat?seats[shot.seat]:live!=null?samples[Math.round(live*200)]:{
      phase:'air',settings:{progressive:true},h:y-1.2,x:0,t:.5,duration:1,airY:y,angle,yaw:0,
      pose:poses[pose],puckWeight:+(pose==='puck')
    }
    const info=world.render(sample,az,zoom,span?{span,focus,lift,distance:shot.distance}:undefined)
    return {info,pixels:canvas.toDataURL('image/png').split(',')[1]}
  }
}

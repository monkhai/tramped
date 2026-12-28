import {Color} from 'three'

// The shadow camera follows the gymnast, so each key offset must leave
// clearance on both sides of the subject inside its .25–11 m frustum.
// Use the same vectors for live light, the webbing and the static decals.
function bank(offset,colour,intensity){
  const [x,y,z]=offset
  return {offset,colour,intensity,slope:[x/y,z/y],
    floor:new Color(colour).multiplyScalar(intensity*y/Math.hypot(x,y,z))}
}

function lighting(key,rim,sky,ground,ambient){
  const fill=new Color(sky).multiplyScalar(ambient)
  const channel=lamp=>lamp.floor.toArray().map((value,i)=>
    (value/total[i]).toFixed(5)).join(',')
  const total=fill.add(key.floor).add(rim.floor).toArray()
  const luminance=({floor:{r,g,b}})=>.2126*r+.7152*g+.0722*b
  const direct=luminance(key)+luminance(rim)
  for(const lamp of [key,rim]){
    lamp.fraction=channel(lamp)
    const [x,z]=lamp.slope
    lamp.cast={dx:-x,dz:-z,weight:.39*luminance(lamp)/direct}
  }
  return {key,rim,sky,ground,ambient}
}

export const gymLights=lighting(
  bank([2.6,5.4,6.6],0xf9faff,2.40),
  bank([-5,6,-3.5],0xffedd6,2.04),
  0xe4eeff,0xffdbb7,1.49
)

// The warm front row reaches the gymnast's face as well as the floor.
// A cooler row cuts a rim along the far shoulder against the gallery.
export const eventLights=lighting(
  bank([2.8,6.8,5.85],0xfff1e3,3.98),
  bank([-4.8,5.65,-5.78],0xcfe1ff,2.55),
  0xe3eeff,0xb8cfea,1.06
)

// Integrate the projected solid angle of each row, once at each of
// the irradiance stations. The area lights in bake.py illuminate the
// deck but do not themselves appear in the Cycles reflection probes.
// Keep the two projections separate. An athlete level with the gym
// windows gets strong side light and very little light from above.
function incident(event,front,x,y){
  const distance=event?6:front?16:13
  const half=event?30:front?20:25
  const centre=event?16.5:front?11.1:10.5
  const height=event?1.3:front?1.8:3
  const tilt=event?Math.atan2(15.5,distance):0
  const sin=Math.sin(tilt),cos=Math.cos(tilt)
  let forward=0,up=0
  for(let j=0;j<3;j++){
    const across=(j-1)*height/3
    const z=distance-across*sin,h=centre-y+across*cos
    const facing=z*cos+h*sin
    for(let cx=-half;cx<=half;cx+=event?10:5){
      for(let i=0;i<4;i++){
        const dx=cx+(i-1.5)*(event?2:1.05)-x
        const d2=dx*dx+z*z+h*h
        const weight=facing/(d2*d2)
        forward+=weight*z
        up+=weight*Math.max(0,h)
      }
    }
  }
  return {forward,up}
}

// Normalize each axis at the reflection probe. The two directional
// lights stand in for neighbouring sources as well, so let the nearest
// row supply 40% of the variation with a soft limit at 24%.
export function bankResponse(event,front){
  const white=incident(event,front,0,2.65)
  const gain=(value,reference)=>1+.24*Math.tanh((value/reference-1)*(.4/.24))
  return (x,y)=>{
    const {forward,up}=incident(event,front,x,y)
    return [gain(forward,white.forward),gain(up,white.up)]
  }
}

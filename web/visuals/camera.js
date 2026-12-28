import {MathUtils} from 'three'

const {clamp,lerp}=MathUtils

// The visible span is proportional to 1 / zoom. Blend from the usual
// framing at 1× to centre tracking when the span has halved at 2×.
export function zoomFollow(zoom){
  return clamp(2-2/zoom,0,1)
}

// Integral of smoothstep. Start and stop the vertical pan without a
// corner in its velocity or acceleration. Above the blend, leave some
// of the athlete's rise visible even at the top of a very high bounce.
export function followHeight(y,rest,gain,start,end){
  if(y<=start)return rest
  if(y>=end)return rest+gain*(y-(start+end)/2)
  const u=(y-start)/(end-start)
  return rest+gain*(end-start)*u*u*u*(1-.5*u)
}

// Body drops need a higher sightline to see over the front pad. Estimate
// the approach once per fixed tick. Changes of mind late in a pike, or a
// miss during contact, cannot instantly change the camera's elevation.
function bodyApproach(g){
  if(g.fall)return true
  if(g.phase==='bed')return g.support!=='feet'
  if(g.phase!=='air'||g.v>=0)return false
  const gap=Math.max(0,g.airY-.35)
  const eta=2*gap/(Math.sqrt(g.v*g.v+19.6*gap)-g.v)
  if(eta>.56)return false
  if(g.nextShape==='pike')return Math.abs(g.spin)<3
  // Opening out of a flip changes the spin at the end of the blend.
  // Extrapolating the tucked rate through it predicts a spurious drop.
  if(g.activeShape!=='open'||g.nextShape!=='open'||g.turns.length)return false
  return Math.abs(Math.sin(g.angle+g.spin*eta))>.80
}

// Two cascaded first-order responses. Both weights are carried with the
// input replay checkpoint. No display-frame history or time lag applies
// to ordinary vertical tracking, the controller or the landing itself.
export function advanceView(g,dt){
  const a=-Math.expm1(-dt/.12)
  g.dropTarget=lerp(g.dropTarget,Number(bodyApproach(g)),a)
  g.dropView=lerp(g.dropView,g.dropTarget,a)
}

// At the standard 5.24 m framing, hold still below 60 cm and gradually
// follow 92% of the vertical travel by 3.2 m. Keep the extra height in
// portrait as headroom. The close-up needs to follow almost the full arc.
export function panHeight(y,span){
  const tight=clamp((5.24-span)/2.4,0,1)
  const spare=Math.max(0,span-5.24)
  const rest=lerp(1.50,.20,tight)+Math.min(4.8,.49*spare)
  const gain=Math.max(0,lerp(.92,.99,tight)-.15*spare)
  return followHeight(y,rest,gain,lerp(.60,-.75,tight),lerp(3.20,1,tight))
}

export function springCamera(camera,state,azimuth,zoom,magnification){
  const close=zoom>1,wide=zoom<1
  // One fixed lens per view. Keep room for the hands and pointed toes
  // even at the phone slider's 2x setting in landscape.
  const scale=magnification??1
  const base=close?6.42/zoom:wide?6.88:magnification===undefined?5.24:5.54
  const span=Math.max(base,(close?2.8:6.42)/camera.aspect)/scale
  const tight=clamp((5.24-span)/2.4,0,1)
  const height=panHeight(state.airY,span)
  // Clear the rail at contact and keep the lens below the rafters.
  const lift=(state.cameraDrop??0)*(1-MathUtils.smoothstep(height,1.76,6.40))
  const focus=height-lift*lerp(.74,.28,tight)
  const radius=Math.hypot(10.4,1.74)
  const pitch=lerp(1.74-.72*tight,6.32,lift)
  const distance=Math.sqrt(radius*radius-pitch*pitch)
  const x=(state.fall?.x??state.x)*(close?1:1-1/(scale*scale))
  camera.position.set(x+distance*Math.sin(azimuth),focus+pitch,distance*Math.cos(azimuth))
  camera.lookAt(x,focus,0)
  camera.fov=2*Math.atan(span*.5/radius)*MathUtils.RAD2DEG
  camera.updateProjectionMatrix()
}

import {MathUtils} from 'three'
import {bindSoleSheet} from '../../engine/surface.js'
import {poses} from '../flight.js'
import {drops} from '../drops.js'
import {feetBend,seatPose} from '../spring-flight.js'
import {seatSupport} from './seat.js'

const {clamp,lerp,smoothstep}=MathUtils

// A rigid collision patch can unload in a single step. The woven sheet
// spans several patches. Reconstruct that sheet once, in metres, for the
// cloth, springs, held pose, palms, shadow and height readout together.
// The physics grid remains the source of impulses and landing decisions.
export function contactLevel(y){
  // The frame is lower than the simulation's floor. Compress the depth
  // progressively, with unit slope where the hull crosses the rest bed.
  return y>=0?y:y/(1-.20*y)
}

export function patchRadiusSquared(dx,dz){
  return (Math.max(0,dx-.42)/.50)**2+(Math.max(0,dz-.17)/.55)**2
}

export function sheetWeight(level,r2){
  return (1-smoothstep(r2,0,2)*smoothstep(level,-.76,-.18))*
    (1-smoothstep(level,.35,.60))
}

export function projectNode(raw,level,r2){
  // Project to the nearest admissible height. On the loaded patch the
  // interval closes to a point, so a spring cannot kick the athlete up.
  // A shallow or unloaded patch can sag below the body as it leaves.
  const upper=level/(1+r2)
  const lower=upper-Math.max(0,level+.20)
  // The support spreads across the whole bed in deep compression. Let
  // the edges ring independently again as the athlete unloads the sheet.
  return lerp(raw,clamp(raw,lower,upper),sheetWeight(level,r2))
}

export function contactSheet(trampoline,frameHeight){
  const surface={columns:10,rows:6,heights:new Float64Array(60)}
  const room=frameHeight-.04-.9
  return state=>{
    const {x,hullY,surface:{columns,rows,heights}}=state
    if(columns!==surface.columns||rows!==surface.rows||heights.length!==surface.heights.length)
      throw new TypeError('Expected the 10 × 6 trampoline grid')
    const level=contactLevel(hullY)
    let depth=0
    for(let j=0,k=0;j<rows;j++)for(let i=0;i<columns;i++,k++){
      // Same material coordinates as the 4.2 × 2 m Hermite grid. Keep
      // the two centre rows and both columns bracketing x on one plane.
      const dx=Math.abs((i-(columns-1)/2)*4.2/columns-x)
      const dz=Math.abs((j-(rows-1)/2)*2/rows)
      const r2=patchRadiusSquared(dx,dz)
      const y=heights[k]
      const raw=y>=-.9?y:-.9+room*Math.tanh((y+.9)/room)
      const height=projectNode(raw,level,r2)
      surface.heights[k]=height
      depth=Math.max(depth,-height)
    }
    trampoline.setSurface(surface)
    const clearance=Math.max(0,level-trampoline.heightAt(x,0))
    return {depth,clearance}
  }
}

// Three's PlaneGeometry splits each quad from the far-right to the
// near-left corner. Sample the very triangles that reach WebGL and Metal.
export function triangleHeight(a,b,c,d,u,v){
  return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v)
}

// Taking the lowest sock vertex and then sampling the bed under it fails
// on a slope. A heel-to-toe switch can move that sample 20 cm sideways.
// Instead take the maximum required lift over BOTH complete sock meshes.
export function soleSupport(rig,bed){
  const {width,height,widthSegments:nx,heightSegments:nz}=bed.geometry.parameters
  const row=nx+1,dx=nx/width,dz=nz/height
  const cloth=bed.geometry.attributes.position.array
  const socks=[]
  for(const {ankle} of rig.sides)ankle.traverse(m=>{
    if(m.isMesh&&m.material.name==='Rib knit socks')socks.push(m)
  })
  if(socks.length!==2)throw new Error('Expected both sock meshes')
  const native=bindSoleSheet(socks,bed)
  if(native)return native
  return (x,other)=>{
    let lift=other
    for(const sock of socks){
      const m=sock.matrixWorld.elements,p=sock.geometry.attributes.position.array
      for(let k=0;k<p.length;k+=3){
        const a=p[k],b=p[k+1],c=p[k+2]
        const y=m[1]*a+m[5]*b+m[9]*c+m[13]
        const u=clamp((x+m[0]*a+m[4]*b+m[8]*c+m[12])*dx+nx/2,0,nx)
        const v=clamp((m[2]*a+m[6]*b+m[10]*c+m[14])*dz+nz/2,0,nz)
        const i=Math.min(nx-1,Math.floor(u)),j=Math.min(nz-1,Math.floor(v))
        const q=3*(j*row+i)+1,r=q+3*row
        const surface=triangleHeight(cloth[q],cloth[q+3],cloth[r],cloth[r+3],u-i,v-j)
        lift=Math.max(lift,surface-y)
      }
    }
    return lift
  }
}

// A coasting athlete can briefly separate below standing height. A 5 ms
// flight cannot contain a full overhead reach followed by an arm circle.
// Scale the reach by the preceding compression. That measurement stays
// fixed from the bottom of the stroke through the whole airborne arc.
export function armReach(state){
  if(state.powered||!state.stroke)return 1
  return smoothstep(state.stroke.entry-state.stroke.low,.23,.65)
}

// The controller confirms reversals over several ticks. Follow the actual
// stroke, retaining the amount of knee bend reached on a short contact.
// This pose is never fed back into inertia, scoring or the input clock.
export function armRise(elapsed){
  return smoothstep(elapsed,0,.13)
}

export function feetPose(state){
  const {touch,entry,low,time}=state.stroke
  const fromSeat=state.liftoffSupport==='seat'&&touch.hip>0&&touch.lumbar===0&&
    Math.abs(touch.knee*seatPose.hip-touch.hip*seatPose.knee)<.001
  const start=fromSeat?poses.straight:touch
  const load=smoothstep(entry-low,0,.94)
  const rise=armRise(state.total-time)
  const reach=armReach(state)
  if(rise===1&&reach===1)return poses.takeoff
  const pose={}
  for(const key in feetBend){
    const held=lerp(start[key],feetBend[key],load)
    pose[key]=lerp(held,lerp(poses.straight[key],poses.takeoff[key],reach),rise)
  }
  return pose
}

// The front landing has bent elbows with the hands by the head. Starting
// that movement after impact would sweep the hands through the bed and
// lever the entire body up. Prepare while there is still room to move.
export function flatPose(state){
  let side,from,to,u
  if(state.phase==='bed'&&drops[state.support]){
    side=state.support
    from=drops[side].touch
    to=drops[side].bent
    const {entry,low,time}=state.stroke
    u=smoothstep(entry-low,0,.72)*(1-armRise(state.total-time))
  }else{
    if(state.phase!=='air'||state.v>=0||state.turns.length||state.nextShape!=='open')return state.pose
    // Predict the orientation at a flat landing. A rotating ellipsoid's
    // current lowest point may still be a foot. Its height or an angular
    // speed cutoff would switch the reach on and off during the last turn.
    const gap=Math.max(0,state.airY-.35)
    const time=2*gap/(Math.sqrt(state.v**2+2*(state.gravity??9.8)*gap)-state.v)
    if(time>=.21)return state.pose
    const direction=Math.sin(state.angle+state.spin*time)*Math.cos(state.yaw)
    side=direction<0?'front':'back'
    u=smoothstep(Math.abs(direction),.60,.83)*(1-smoothstep(time,.035,.21))
    from=state.pose
    to=drops[side].touch
  }
  if(!u)return from
  if(u===1)return to
  const pose={}
  for(const key in to)pose[key]=lerp(from[key]??to[key],to[key],u)
  return pose
}

// The last contact tick can already have a positive gap, especially after
// a seat or flat drop. Use one placement law on both sides of liftoff.
export function releaseHeight(height,airY,gap){
  const free=lerp(height,airY,smoothstep(gap,0,.8))
  return Math.max(height-gap,free)
}

export function soleClearance(gap,airY,support,weight){
  return lerp(gap,Math.max(gap,airY-support),weight)
}

export function localClearance(level,extent,support){
  return Math.max(0,level+extent-support)
}

export function springPlacement(state,joints,heightAt,sit,{height:support,extent}){
  if(state.planted)return {height:support,plant:0}
  // A knee or a hand can land half a metre from the centre. Compute the
  // gap to the same support that sets the height. Mixing in the motion of
  // a different patch adds a second, unrelated impulse.
  const localGap=localClearance(contactLevel(state.hullY),extent,support)
  // The collision ellipsoid can reach the sheet while the gymnast is
  // opening a tuck and the real socks are still in the air. Do not pull
  // the mass centre down to make up that missing leg length.
  const upright=smoothstep(Math.cos(state.angle),.65,.95)
  const weight=upright*smoothstep(state.hullY,-.60,-.30)
  const gap=soleClearance(localGap,state.airY,support,weight)
  // Compute the two support heights independently. A late pike moves
  // the feet away from the sheet before the pelvis can take the load.
  const normal=releaseHeight(support+gap,state.airY,gap)
  return seatSupport(state,joints,heightAt,sit,normal)
}

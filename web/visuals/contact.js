import {MathUtils} from 'three'
import {bindSoleSheet} from '../../engine/surface.js'
import {poses} from '../flight.js'
import {drops} from '../drops.js'
import {feetBend,seatPose} from '../spring-flight.js'
import {frontRadius,frontChestRadius} from './front.js'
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
    const {hullY,surface:{columns,rows,heights}}=state
    const x=state.supportX??state.x
    if(columns!==surface.columns||rows!==surface.rows||heights.length!==surface.heights.length)
      throw new TypeError('Expected the 10 × 6 trampoline grid')
    const level=state.supportLevel??contactLevel(hullY)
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

// Transfer the collision gap to the lowest part of the posed athlete.
export function springSupport(rig,{bed,heightAt}){
  const supportSocks=soleSupport(rig,bed)
  const trunk=[['lumbar',.105],['middle',.117],['head',.096]]
  const limbs=[['elbow',.042],['wrist',.030],['hand',.024],['knee',.058]]
  return ({x,clearance,airY,frontWeight=0},minY)=>{
    let extent=-minY,height=-Infinity
    function support(joint,radius){
      const m=joint.matrixWorld.elements
      const reach=radius-m[13]
      extent=Math.max(extent,reach)
      height=Math.max(height,heightAt(x+m[12],m[14])+reach)
    }
    support(rig.joints.hip,lerp(.115,frontRadius(rig.female),frontWeight))
    support(rig.joints.chest,lerp(.132,frontChestRadius(rig.female),frontWeight))
    for(const [key,radius] of trunk)support(rig.joints[key],radius)
    for(const side of rig.sides)for(const [key,radius] of limbs)support(side[key],radius)
    if(clearance<.8||airY<=2)height=supportSocks(x,height)
    return {height,extent}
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

// Predict the orientation at a flat landing. A rotating ellipsoid's
// current lowest point may still be a foot. Its height or an angular
// speed cutoff would switch the reach on and off during the last turn.
// Negative progress prepares the front drop. Its easing runs on the
// fixed clock, so releasing or interrupting the reach can take time.
export function flatApproach(state){
  if(state.phase!=='air'||state.v>=0||state.turns.length||state.nextShape!=='open')return 0
  const gap=Math.max(0,state.airY-.35)
  const time=2*gap/(Math.sqrt(state.v**2+2*(state.gravity??9.8)*gap)-state.v)
  if(time>=.32)return 0
  const direction=Math.sin(state.angle+state.spin*time)*Math.cos(state.yaw)
  const strength=smoothstep(Math.abs(direction),.60,.83)
  if(direction<0)return -strength*clamp((.32-time)/(.32-.035),0,1)
  return strength*(1-smoothstep(time,.035,.21))
}

// Front drops are fitted once, against the actual sheet in frontView.
export function backPose(state,approach){
  let from,to,u
  if(state.phase==='bed'&&state.support==='back'){
    from=drops.back.touch
    to=drops.back.bent
    const {entry,low,time}=state.stroke
    u=smoothstep(entry-low,0,.72)*(1-armRise(state.total-time))
  }else{
    if(approach<=0)return state.pose
    u=approach
    from=state.pose
    to=drops.back.touch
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

const tuckStart=12,tuckEnd=64

// In a late pike the collision shape can shorten while the feet are
// still swinging through vertical. Let the sheet move under the socks.
// Sample the actual blend again if a new input interrupted the approach.
export function pikeSupport(frame,meter,pose=frame.pose){
  if(frame.v>=0||frame.airY>=1.6||!meter?.sole)return
  // A late shape change can reach the bed before the limbs finish
  // moving. Carry their support into the first part of compression.
  const load=frame.phase==='air'?1:frame.phase==='bed'?1-smoothstep(frame.t,0,.08):0
  if(!load)return
  // The key may already be up or a tuck selected while the back is
  // still rounded and the knees are straight. Give way to drop poses.
  const {hip,knee,lumbar}=pose
  const drop=Math.max(frame.seatWeight,frame.frontWeight,frame.backWeight)
  const fold=smoothstep(hip,5,28)*smoothstep(lumbar??0,0,6)*(1-smoothstep(knee,tuckStart,tuckEnd))*(1-drop)
  // When the entry is interrupted, its legs can still extend far below
  // the new tuck. Fade their support even as the last bit of pike goes.
  const carry=1-smoothstep(frame.freeWeight??1,.5,1)
  const weight=Math.max(fold,carry)*load*(1-smoothstep(frame.airY,1.3,1.6))
  if(!weight)return
  const foot=meter.sole(pose,-frame.yaw,frame.visualAngle)
  const level=frame.supportLevel??contactLevel(frame.hullY)
  const difference=level+foot.height-(frame.approachY??frame.airY)
  if(difference>0)frame.supportLevel=level-difference*weight
  frame.pikeWeight=weight
}

export function springPlacement(state,joints,heightAt,sit,{height:support,extent}){
  if(state.planted)return {height:support,plant:0}
  // A knee or a hand can land half a metre from the centre. Compute the
  // gap to the same support that sets the height. Mixing in the motion of
  // a different patch adds a second, unrelated impulse.
  const localGap=localClearance(state.supportLevel??contactLevel(state.hullY),extent,support)
  // The collision ellipsoid can reach the sheet while the gymnast is
  // opening a tuck and the real socks are still in the air. Do not pull
  // the mass centre down to make up that missing leg length.
  // An inverted gymnast can also shorten the visible reach by bringing
  // the hands down. Keep that motion independent of the falling centre.
  const vertical=smoothstep(Math.abs(Math.cos(state.angle)),.65,.95)
  // Touchdown can restore the standing collision radius in a single
  // tick while the knees are still against the chest. Wait for the
  // actual legs to extend before following that deeper support.
  const folding=state.phase==='air'&&state.nextShape==='tuck'
  const folded=smoothstep(state.pose?.knee??0,folding?tuckStart:60,folding?tuckEnd:110)
  // When the chest levels out ahead of the collision body, its lower
  // edge can rise again while the gymnast is still falling. Keep the
  // airborne centre until the body comes down to front-drop height.
  const front=state.v<0?smoothstep(state.frontWeight??0,0,.5)*smoothstep(state.airY,.45,1):0
  const weight=Math.max(front,Math.min(1,folded+(state.pikeWeight??0)),vertical*smoothstep(state.hullY,-.60,-.30))
  // The legs can swing through the vertical during a last-second
  // pike. Use their actual distance from the sheet while they fold.
  // Carrying the collision gap on top of that reach lifts the body twice.
  const gap=lerp(soleClearance(localGap,state.airY,support,weight),Math.max(0,state.airY-support),state.pikeWeight??0)
  // Compute the two support heights independently. A late pike moves
  // the feet away from the sheet before the pelvis can take the load.
  const normal=releaseHeight(support+gap,state.airY,gap)
  return seatSupport(state,joints,heightAt,sit,normal)
}

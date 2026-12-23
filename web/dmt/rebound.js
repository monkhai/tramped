import {RigidWorld} from '../../studies/decomp/sim/rigid.js'
import {bedSolver} from '../../engine/bed.js'
import {loadFit,SpringBed,matTop,stable} from '../spring-bed.js'
import {landingVelocity} from '../spring-flight.js'
import {mountHeight,barHeight,bedLength,bedWidth,along,clamp,mountCenter,flatCenter,incline} from './course.js'

// The same node/constraint solver used by Free Play, in the plane tangent
// to the loaded part of the bed. Solve its stiffer springs at 600 Hz while
// leaving the player, input and animation clocks at their normal 200 Hz.
const columns=10,rows=4
const fabric=Object.freeze({
  sx:bedLength+.4,sz:bedWidth+.4,numX:columns*2,numZ:rows*2,
  th:.105*columns/bedLength
})
const settings=Object.freeze({...loadFit,fabric,springScale:5.6})
export const contactPlane=matTop+1.17
export const substeps=3
export const ringTime=.36

// A full-size bed has anchors across both short ends. On the DMT the
// inner longitudinal bands are free to move. Only the four corners fan
// out diagonally to the side rails. Keep the solver's existing spring
// law, preload ratio, material points and interior web of constraints.
function openEnds(grid){
  const removed=new Set()
  for(const spring of grid.springs){
    if(spring.kind!=='out'||Math.abs(spring.offA[0])<grid.bx*.4)continue
    const node=spring.A
    if(node.j!==0&&node.j!==grid.nZ-1){
      removed.add(spring)
      continue
    }
    const x=Math.sign(node.pos[0])*(bedLength*.5+.32)
    const z=Math.sign(node.pos[2])*.89
    const dx=x-node.pos[0],dz=z-node.pos[2],span=Math.hypot(dx,dz)
    // Pull through the centre of each corner patch. An eccentric load
    // spins that node around its vertical axis, winding up the webbing.
    const r=Math.min(grid.dx,grid.dz)*.45
    spring.offA=[dx*r/span,0,dz*r/span]
    spring.anchor=[x,node.pos[1],z]
    spring.L0=(span-r)*grid.T.outS
  }
  const keep=s=>!removed.has(s)
  grid.springs=grid.springs.filter(keep)
  for(const node of grid.nodes)node.springs=node.springs.filter(keep)
}

export class MiniBed extends SpringBed {
  constructor(options=settings,kernel){
    super(options)
    openEnds(this.grid)
    // A very short hurdle can load the free edge directly above the
    // padded floor tube. Include the pad as a static contact in the same
    // solver. Allow 31 mm for the thickness and compliance of the patch.
    const leading=this.grid.nodes.filter(node=>node.i===0)
    const stop=this.grid.T.height-mountHeight+barHeight+.031,margin=.009
    this.world.contactGenerators.push(()=>{
      const hits=[]
      for(const a of leading){
        const pen=stop-a.pos[1]
        if(pen>-margin)hits.push({a,b:null,point:a.pos,normal:[0,1,0],pen})
      }
      return hits
    })
    // Between contacts one body is in free fall. Use the same impulse,
    // gravity, drag, quantization and position integration as SpringBed.
    this.free=new RigidWorld()
    this.free.addBody(this.athlete)
    if(new.target===MiniBed&&options===settings)this.solver=bedSolver(this,kernel,{height:stop,margin})
    if(!this.solver)this.rest=this.grid.snapshot()
  }
  fly(dt,x,y,vx,v,spin){
    const a=this.athlete
    a.pos[0]=x
    a.pos[1]=y
    a.vel[0]=vx
    a.vel[1]=v
    a.omega[2]=spin
    this.free.update(dt)
    stable(a.pos)
    stable(a.vel)
    stable(a.omega)
    return a
  }
  plant(x,velocity){
    const a=this.athlete
    this.morph('lift',1,1)
    a.pos[0]=along(x)-bedLength*.5
    a.pos[1]=contactPlane
    a.vel[0]=0
    a.vel[1]=velocity
    a.omega.fill(0)
  }
  load(dt,returning){
    let touches=0
    const fixed=this.athlete.pos[0]
    for(let i=0;i<substeps;i++){
      if(this.advance(dt/substeps,0,0,true,returning))touches++
      this.athlete.vel[0]=0
      this.athlete.pos[0]=fixed
    }
    return touches>0
  }
  // A small portion of the sheet keeps moving after takeoff.
  relax(dt,remaining){
    const a=this.athlete
    a.pos[1]=contactPlane+3
    a.vel[1]=0
    for(let i=0;i<substeps;i++)this.advance(dt/substeps,0,0,true)
    // Sleep the unloaded mesh once its visible vibration has decayed.
    // Never freeze a moving node and reuse its velocity on the next jump.
    if(remaining<=dt+1e-8){
      if(this.solver)this.solver.restoreNodes()
      else this.grid.restore(this.rest)
      this.readSurface()
    }
  }
}

// Redirect more of the run on the incline. On both strokes keep more
// of the spring's launch speed and send the extra work mostly upwards.
const practice={redirect:.80,mountRetention:.943,returnRetention:.929,projection:.214}
const worlds={redirect:.98,mountRetention:1,returnRetention:.95,projection:.16}
export const reboundFor=trial=>trial?worlds:practice

// The run is redirected by the incline and the gymnast's block. Resolve
// motion perpendicular and tangent to the bed before applying leg drive.
// Coefficients are game tuning, not measurements of a specific apparatus.
export function block(vx,vy,redirect=practice.redirect){
  const normal=vy*Math.cos(incline)-vx*Math.sin(incline)
  const tangent=vx*Math.cos(incline)+vy*Math.sin(incline)
  return -Math.sqrt(normal*normal+redirect*tangent*tangent)
}

// Residual travel, foot sweep and lean survive each impact. Spotting blocks
// the run, dismounting projects forward. No endpoint or duration is targeted.
export function transfer(leg,foot,vx,tilt,spin,normalSpeed,strictness,projection=practice.projection,lean=0){
  const mount=leg==='Mount'||leg==='Entry'
  const offset=along(foot)-(mount?mountCenter:flatCenter)
  const residual=mount?0:vx*(leg==='Spotter'?.45:.12)
  const correction=landingVelocity(tilt,offset,strictness,'feet',residual,spin)
  const travel=mount?vx*.15:leg==='Spotter'?vx*.25:vx*.32+normalSpeed*projection
  // Some of the approach has already carried the hips over the planted
  // feet. A stronger forward block leaves less run speed to carry away.
  const horizontal=travel+correction-(mount ? .48*lean : 0)
  const available=normalSpeed**2+(mount?0:.55*vx*vx)
  return {vx:horizontal,v:Math.sqrt(Math.max(0,available-horizontal**2))}
}

// Material point displacements are sampled in the same coordinates as plant().
// The short free ends can move. Only the side attachment strips resist shear.
export function displacement(surface,s,z){
  const {columns:n,rows:m,heights:h}=surface
  const u=clamp(s*n/bedLength-.5,0,n-1),v=clamp((z/bedWidth+.5)*m-.5,0,m-1)
  const i=Math.min(n-2,Math.floor(u)),j=Math.min(m-2,Math.floor(v)),a=j*n+i
  const t=u-i,b=v-j
  return ((h[a]*(1-t)+h[a+1]*t)*(1-b)+(h[a+n]*(1-t)+h[a+n+1]*t)*b)
}

// Connect Tramped to the project's numerical spring and rigid-body models.
// The rest surface is 1.3 m above the physics origin. The renderer puts
// the same surface at y=0 and receives displacements in metres.
import {Bed} from '../studies/decomp/sim/bed.js'
import {Body,RigidWorld,ellipsoidBoxTop,qrot,qaxis,add} from '../studies/decomp/sim/rigid.js'
import {bedSolver} from '../engine/bed.js'

const gym=Object.freeze({
  sx:4.6,sz:2.4,numX:20,numZ:12,height:1.3,
  mass:.41,sf:1.3,so:.4,th:.25,limit:12,
  outL:.2,outC:620,outD:.8,outS:.4,inC:800,inD:.8,inS:.6
})
export const standingPlane=2.518
export const matTop=gym.height+.25*.42/2
// Optional contact fit for a bed that lets go as it unloads. These are
// properties of our iterative solver, independent of the athlete's stats.
export const loadFit=Object.freeze({
  unload:true,contactRestitution:.2,contactMargin:.005,contactSoftness:.06
})
const mass=70
// Round only at the solver boundary. Native math libraries differ in
// their last bits and repeated contacts can amplify tiny tilt differences.
export const stableValue=value=>Math.round(value*1e7)/1e7
export function stable(v){
  for(let i=0;i<v.length;i++)v[i]=stableValue(v[i])
}
const inertia=([x,y,z])=>[y*y+z*z,x*x+z*z,x*x+y*y].map(v=>v*mass/12)
// Collision radii, then local X and Y offsets. Yaw mirrors the offset,
// while the body itself stays in the plane of the somersault.
const forms={
  open:[.33,1,.5,.1,-.17],lift:[.3,1,.5,0,-.17],
  back:[.43,.85,.5,.08,0],front:[.43,.8,.5,-.08,.05],
  backLoad:[.3,.85,.5,.08,0],frontLoad:[.3,.8,.5,-.08,.05],
  backPush:[.43,.95,.5,.08,-.05],frontPush:[.43,.8,.5,-.08,.05],
  seat:[.73,.53,.65,.17,.02],pike:[.73,.53,.65,.17,.02],
  straight:[.4,1.2,.65,.1,-.17],twist:[.4,1.2,.65,.05,-.21],
  tuck:[.60,.69,.65,.14,-.15]
}
export const tuckPlane=matTop+forms.tuck[1]-forms.tuck[4]

// Vertical reach of the uncompressed front/back ellipsoid. The display
// can follow the landing without inheriting the solver's transient load
// and push shapes. The horizontal offset always faces the lower side.
export function flatReach(side,angle){
  const [rx,ry,,dx,dy]=forms[side]
  const s=Math.sin(angle),c=Math.cos(angle)
  return Math.hypot(rx*s,ry*c)-Math.abs(dx*s)-dy*c
}

export function seatReach(angle,facing){
  const [rx,ry,,dx,dy]=forms.seat
  const s=Math.sin(angle),c=Math.cos(angle)
  return Math.hypot(rx*s,ry*c)-facing*dx*s-dy*c
}

export class SpringBed {
  constructor(options={},kernel){
    this.options=options
    // Contact parameters fitted jointly to the 50% and 100% recorded
    // takeoffs. Keep the measured spring strengths and athlete stats fixed.
    this.world=new RigidWorld({contactFriction:.01,contactRestitution:.15,
      contactMargin:.007,contactSoftness:.07,...options})
    // An apparatus can change the physical span, mesh density and tension.
    // Keep the solver reference plane and collision thickness identical.
    this.grid=new Bed(options.fabric?{...gym,...options.fabric}:gym,options)
    if(options.progressive){
      // Extra tension only in deep compression. At high impact speeds
      // an opening tuck can otherwise drive the bed through the floor.
      for(const node of this.grid.nodes){
        const springForce=node.forceCallback
        node.forceCallback=(b,dt)=>{
          springForce(b,dt)
          const extra=.52-b.pos[1]
          if(extra>0)b.force[1]+=48000*extra*extra
        }
      }
    }
    this.grid.addTo(this.world)
    this.form=forms.open.slice()
    this.athlete=this.world.addBody(new Body({
      mass,pos:[0,3,0],inertia:inertia(this.form),linearDamping:.0001,
      angularDamping:[0,0,0],forceCallback:b=>b.addForce([0,-9.8*mass,0])
    }))
    Object.assign(this.athlete.lock,{linZ:true,angX:true,angY:true})
    this.world.contactGenerators.push(()=>this.contacts())
    this.surface={columns:this.grid.nX,rows:this.grid.nZ,heights:new Float64Array(this.grid.nodes.length)}
    // Subclasses can change the spring graph before opting in.
    this.solver=new.target===SpringBed?bedSolver(this,kernel):null
  }
  // Capture only the mutable values for the input clock. Rebuild the
  // spring graph lazily if a delayed keyup actually needs to be replayed.
  checkpoint(storage){
    if(this.solver)return this.solver.checkpoint(storage)
    const nodes=this.grid.snapshot(),scale=this.grid.springScale,b=this.athlete
    const values={pos:b.pos.slice(),vel:b.vel.slice(),q:b.q.slice(),omega:b.omega.slice(),inertia:b.inertia.slice()}
    const form=this.form.slice(),options=this.options
    return ()=>{
      const next=new this.constructor(options,null)
      next.grid.restore(nodes)
      next.grid.springScale=scale
      Object.assign(next.athlete,values,{pos:values.pos.slice(),vel:values.vel.slice(),omega:values.omega.slice()})
      next.form=form.slice()
      next.readSurface()
      return next
    }
  }
  morph(name,facing,portion){
    const target=forms[name]
    for(let i=0;i<5;i++){
      const value=i===3?target[i]*facing:target[i]
      this.form[i]+=(value-this.form[i])*portion
    }
    if(portion===1)this.athlete.inertia=inertia(target)
  }
  get ellipse(){
    const {pos,q}=this.athlete,[x,y,z,dx,dy]=this.form
    return {c:add(pos,qrot(q,[dx,dy,0])),q,r:[x,y,z]}
  }
  contacts(){
    // During separation the mesh can catch the soles for a few more
    // frames. Let the unloaded athlete leave freely until the next fall.
    if(this.separating)return []
    const body=this.athlete,e=this.ellipse,out=[]
    const reach=Math.max(...e.r)+.45
    for(const node of this.grid.nodes){
      if(Math.abs(node.pos[0]-e.c[0])>reach||Math.abs(node.pos[1]-e.c[1])>reach||
        Math.abs(node.pos[2])>reach)continue
      const half=[this.grid.bx/2,this.grid.by/2,this.grid.bz/2]
      const hit=ellipsoidBoxTop(e,{pos:node.pos,q:node.q,half},this.world.o.contactMargin)
      if(!hit)continue
      // Approximate the mean normal of the woven surface. Independent
      // tilted box faces otherwise drive a plain jump off the end.
      const normal=this.options.tilted?hit.normal:[0,1,0]
      out.push({...hit,normal,a:body,b:node})
    }
    return out
  }
  readSurface(){
    for(const n of this.grid.nodes)this.surface.heights[n.index]=n.pos[1]-gym.height
  }
  get gap(){
    const {c,q,r}=this.ellipse
    const [sin,cos]=[2*q[0]*q[3],1-2*q[3]*q[3]]
    const reach=Math.hypot(r[0]*sin,r[1]*cos)
    const x=c[0]+(r[1]**2-r[0]**2)*sin*cos/reach
    const {columns,rows,heights}=this.surface
    const col=Math.max(0,Math.min(columns-1,x/this.grid.dx+(columns-1)/2))
    const i=Math.min(columns-2,Math.floor(col)),midRow=Math.floor(rows/2)*columns
    const mid=k=>(heights[midRow-columns+k]+heights[midRow+k])*.5
    const floor=matTop+mid(i)+(col-i)*(mid(i+1)-mid(i))
    return {x,low:c[1]-reach,clearance:c[1]-reach-floor}
  }
  flatSpan(side,angle,facing){
    // Project both the incoming hull and the extended push onto the bed.
    // A back drop lengthens under load, after the centre has already sunk.
    const {c,q,r}=this.ellipse
    const width=Math.hypot(r[0]*(1-2*q[3]**2),r[1]*2*q[0]*q[3])
    const [rx,ry,,dx,dy]=forms[side+'Push']
    const s=Math.sin(angle),cos=Math.cos(angle)
    const center=this.athlete.pos[0]+facing*dx*cos-dy*s
    const extended=Math.hypot(rx*cos,ry*s)
    const left=Math.min(c[0]-width,center-extended)
    const right=Math.max(c[0]+width,center+extended)
    return {x:(left+right)/2,radius:(right-left)/2}
  }
  advance(dt,angle,rate,locked,feetRebound=false){
    const b=this.athlete
    this.separating=this.options.unload&&!locked&&b.vel[1]>0
    b.lock.angZ=locked
    this.grid.beginPhysicsStep()
    if(this.solver){
      this.world.timeStep=dt
      return this.solver.advance(dt,angle,rate,locked,feetRebound)
    }
    b.q=qaxis([0,0,1],angle)
    b.omega[2]=locked?0:rate
    this.world.update(dt)
    for(const body of this.world.bodies){
      stable(body.pos)
      stable(body.vel)
      stable(body.omega)
      stable(body.q)
    }
    this.readSurface()
    if(this.options.unload&&feetRebound&&b.vel[1]>0){
      // Compare total normal impulse this step with the impulse of
      // gravity. SpringFlight still requires four consecutive samples.
      // A sheet can also hit its frame. Count only the athlete’s load.
      const load=this.world.contacts.reduce((sum,c)=>sum+(c.a===b?c.lambdaN:0),0)
      return load>=b.mass*9.8*dt
    }
    return this.world.contacts.some(c=>c.a===b)
  }
}

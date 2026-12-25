// The normal jump controller owns the result. A miss hands the last pose
// and velocities to an articulated body in the athlete's flip plane.
// Paired limbs share a hinge, matching the 3D rig. Units: m, s, radians,
// with mass measured in athletes. The final coordinate is bed height.
import {TRAMPOLINE} from '../studies/trampoline/dimensions.js'
import {bedProfile} from '../studies/trampoline/bed.js'
import {padCorner,platformColliders} from './arenas/platforms.js'
import {feetHeight} from './drops.js'

const dt=1/240,rad=Math.PI/180,half=TRAMPOLINE.bedLength/2
const profile=(x,hit)=>bedProfile(x,0,hit,0,half,TRAMPOLINE.bedWidth/2)
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const X=0,Y=1,hips=2,low=3,mid=4,chest=5,head=6,thigh=7,shin=8,foot=9,arm=10,forearm=11,hand=12,bed=13,N=14
// Parent, pivot height on parent, length, mass, center, radius, and
// contact circles [local x, local y, radius] from hip to head and toes.
// Segment weights and pivots follow anatomy.js and pose/athlete.js.
const links=[
  [null,0,.155,.12,.40,.125,[[0,.02,.123]]],
  [hips,.155,.105,.08,.50,.107,[[0,.02,.104]]],
  [low,.105,.11,.09,.50,.117,[[0,.04,.11]]],
  [mid,.11,.22,.20,.46,.145,[[0,.065,.128],[0,.16,.115]]],
  [chest,.22,.28,.08,.52,.093,[[.014,.172,.117],[.058,.129,.088]]],
  [hips,0,-.445,.21,.43,.085,[[0,-.15,.091],[0,-.32,.078],[0,-.445,.066]]],
  [thigh,-.445,-.43,.092,.43,.057,[[-.012,-.16,.065],[0,-.35,.046]]],
  [shin,-.43,-.055,.028,.40,.042,[[-.018,-.018,.048],[.102,-.05,.04],[.183,-.05,.035]]],
  [chest,.16,-.30,.056,.44,.055,[[0,-.04,.074],[0,-.18,.057],[0,-.30,.046]]],
  [arm,-.30,-.255,.032,.43,.042,[[0,-.10,.046],[0,-.25,.034]]],
  [forearm,-.255,-.179,.012,.46,.033,[[0,-.07,.034],[0,-.145,.025]]]
]
// Each relative joint has a hard range in degrees and a weak, damped
// return to a relaxed angle. Knees and elbows bend in opposite directions.
const hinges=[
  // child, min, max, relaxed, stiffness, damping
  [low,-43,13,-6,1.55,.18],[mid,-30,13,-5,1.7,.19],[chest,-29,14,-4,1.7,.19],
  [head,-38,33,-5,.55,.075],[thigh,-26,135,21,.78,.15],
  [shin,-151,0,-32,.38,.074],[foot,-78,26,-18,.092,.011],
  [arm,-65,188,36,.13,.045],[forearm,0,151,33,.085,.016],[hand,-59,63,5,.023,.002]
]
const vector=()=>new Float64Array(N)
function dot(a,b){
  let s=0
  for(let i=0;i<N;i++)s+=a[i]*b[i]
  return s
}
function add(a,b,k){
  for(let i=0;i<N;i++)a[i]+=b[i]*k
}
// Factor the symmetric mass matrix once per tick. A contact impulse can
// then move every connected segment without ever pulling a joint apart.
function factor(m){
  for(let i=0;i<N;i++)for(let j=0;j<=i;j++){
    let s=m[i][j]
    for(let k=0;k<j;k++)s-=m[i][k]*m[j][k]
    m[i][j]=i===j?Math.sqrt(s):s/m[j][j]
  }
  return rhs=>{
    const v=rhs.slice()
    for(let i=0;i<N;i++){
      for(let j=0;j<i;j++)v[i]-=m[i][j]*v[j]
      v[i]/=m[i][i]
    }
    for(let i=N-1;i>=0;i--){
      for(let j=i+1;j<N;j++)v[i]-=m[j][i]*v[j]
      v[i]/=m[i][i]
    }
    return v
  }
}

// A point carries its velocity derivatives (jx,jy) and the centripetal
// acceleration of each link between it and the pelvis.
function offset(p,i,x,y,q,v){
  const c=Math.cos(q[i]),s=Math.sin(q[i]),w2=v[i]*v[i]
  const dx=x*c-y*s,dy=x*s+y*c,jx=p.jx.slice(),jy=p.jy.slice()
  jx[i]-=dy;jy[i]+=dx
  return {x:p.x+dx,y:p.y+dy,jx,jy,ax:p.ax-w2*dx,ay:p.ay-w2*dy}
}
function skeleton(q,v){
  const root={x:q[X],y:q[Y],jx:vector(),jy:vector(),ax:0,ay:0}
  root.jx[X]=root.jy[Y]=1
  const pivots=[],centers=[]
  let x=0,y=0,vx=0,vy=0
  for(let i=hips;i<bed;i++){
    const [parent,at,len,m,f]=links[i-hips]
    const pivot=pivots[i]=at?offset(pivots[parent],parent,0,at,q,v):root
    const p=centers[i]=offset(pivot,i,i===foot?.18*f:i===head?.013*f:0,len*f,q,v)
    x+=m*p.x;y+=m*p.y;vx+=m*dot(p.jx,v);vy+=m*dot(p.jy,v)
  }
  return {pivots,centers,x,y,vx,vy}
}

function rigidContact(c,nx,ny,gap,contacts,wing=false){
  const normal=vector(),tangent=vector()
  add(normal,c.jx,nx);add(normal,c.jy,ny)
  add(tangent,c.jx,ny);add(tangent,c.jy,-nx)
  contacts.push({normal,tangent,gap,wing})
}

// Also collide with the sides of the pads. A limb hanging over an edge
// must not jump to pad height as soon as it swings back toward the bed.
function padContact(c,radius,contacts){
  const side=Math.sign(c.x),x=Math.abs(c.x),end=TRAMPOLINE.length/2
  if(x<half-radius-.1||x>end+radius+.1)return
  const inside=x<(half+end)/2
  const dx=inside?half-x:x-end,dy=c.y-TRAMPOLINE.endPadTop
  const distance=dx>0&&dy>0?Math.hypot(dx,dy):Math.max(dx,dy)
  if(distance>radius+.1)return
  const horizontal=dx>0&&dy>0?dx/distance:Number(dx>dy)
  const nx=side*(inside?-1:1)*horizontal,ny=Math.sqrt(1-horizontal**2)
  rigidContact(c,nx,ny,distance-radius,contacts)
}

function platformContact(c,radius,contacts){
  const side=Math.sign(c.x),x=Math.abs(c.x)
  for(const pad of platformColliders){
    const dx=x-pad.x,dy=c.y-pad.y
    if(Math.abs(dx)>pad.reach+radius+.1)continue
    // Measure the circle against the cushion in the cushion's own axes.
    // Using a finite box lets a limb slide off or pass below the overhang.
    const {sin,cos}=pad
    const along=cos*dx+sin*dy,up=cos*dy-sin*dx
    const a=Math.abs(along)-pad.halfLength,b=Math.abs(up)-pad.halfThickness
    const ax=Math.max(0,a),ay=Math.max(0,b),outside=Math.hypot(ax,ay)
    const gap=outside+Math.min(0,Math.max(a,b))-padCorner-radius
    if(gap>.1)continue
    const nx=(outside?ax/outside:Number(a>b))*(along<0?-1:1)
    const ny=(outside?ay/outside:Number(b>=a))*(up<0?-1:1)
    rigidContact(c,side*(cos*nx-sin*ny),sin*nx+cos*ny,gap,contacts,true)
  }
}

export class Fall{
  constructor(game,terrain=null){
    this.terrain=terrain
    this.safetyPlatforms=game.safetyPlatforms??false
    const a=game.angle,p=game.pose
    const sign=this.sign=Math.cos(game.yaw)<0?-1:1
    this.initial=p
    this.startYaw=game.yaw
    this.gravity=game.gravity
    this.bedX=terrain?terrain.hit:clamp(game.x,-half+.22,half-.22)
    this.t=this.buffer=this.quiet=0
    this.relaxedAt=terrain?.rigidContact?0:null
    this.settled=false
    const q=this.q=vector(),v=this.v=vector()
    q[hips]=sign*a-p.lean*rad
    q[low]=q[hips]-p.lumbar*rad
    q[mid]=q[low]-p.middle*rad
    q[chest]=q[mid]-p.chest*rad
    q[head]=q[chest]-p.neck*rad
    q[thigh]=sign*a+p.hip*rad
    q[shin]=q[thigh]-p.knee*rad
    q[foot]=q[shin]-p.ankle*rad
    q[arm]=q[chest]+p.shoulder*rad
    q[forearm]=q[arm]+p.elbow*rad
    q[hand]=q[forearm]+p.wrist*rad
    // Start a protective reach when the chest is tipping face down.
    this.reach=clamp(-Math.sin(q[chest])*2,0,1)
    v.fill(sign*game.rotation,hips,bed)
    const body=skeleton(q,v)
    q[X]=sign*game.x-body.x;q[Y]=(game.airY??feetHeight)-body.y
    v[X]=sign*game.vx-body.vx;v[Y]=game.v-body.vy
    this.body=skeleton(q,v)
    this.readPose()
  }
  setSafetyPlatforms(enabled){
    if(this.safetyPlatforms===enabled)return
    this.safetyPlatforms=enabled
    this.settled=false
    this.quiet=0
  }
  advance(seconds){
    if(this.settled)return
    this.buffer+=seconds
    while(this.buffer+1e-10>=dt&&!this.settled){
      this.buffer-=dt
      this.step()
    }
    this.readPose()
  }
  step(){
    const {q,v,body}=this
    const mass=Array.from({length:N},vector),force=vector(),contacts=[]
    // Gravity and inertia in joint coordinates. Test round contact
    // patches against the same sloped profile as the rendered webbing.
    for(let i=hips;i<bed;i++){
      const [,,len,m,f,r,points]=links[i-hips],p=body.centers[i]
      const length2=i===foot?len*len+.18**2:len*len
      mass[i][i]+=m*(length2*(1/12-(f-.5)**2)+r*r/4)
      for(let j=0;j<=i;j++){
        if(!p.jx[j]&&!p.jy[j])continue
        force[j]-=m*(p.jx[j]*p.ax+p.jy[j]*(p.ay+this.gravity))
        for(let k=0;k<=j;k++)mass[j][k]+=m*(p.jx[j]*p.jx[k]+p.jy[j]*p.jy[k])
      }
      if(p.y>Math.abs(len)+.45+(this.terrain?.top??0))continue
      for(const [dx,dy,radius] of points){
        const c=offset(body.pivots[i],i,dx,dy,q,v)
        const x=c.x,dist=Math.abs(x),hit=this.sign*this.bedX
        if(this.terrain){
          const worldX=this.sign*x,ground=this.terrain
          // An overhang has a front and an underside. A height field
          // alone would teleport a limb below the lip onto the top.
          if(ground.rigidContact){
            const face=ground.rigidContact(worldX,c.y,radius,this.t)
            if(face)rigidContact(c,this.sign*face.nx,face.ny,face.gap,contacts)
            continue
          }
          const amount=ground.profile(worldX)
          const gap=c.y-radius-ground.height(worldX)-q[bed]*amount
          if(gap>.1)continue
          const slope=this.sign*(ground.slope(worldX)+q[bed]*(ground.profile(worldX+.001)-ground.profile(worldX-.001))/.002)
          const normal=c.jy
          normal[bed]=-amount
          add(normal,c.jx,-slope)
          contacts.push({normal,tangent:c.jx,gap})
          continue
        }
        padContact(c,radius,contacts)
        if(this.safetyPlatforms)platformContact(c,radius,contacts)
        const onBed=dist<half
        const scale=onBed?profile(x,hit):0
        const surface=onBed?q[bed]*scale:-TRAMPOLINE.height
        const gap=c.y-radius-surface
        if(gap>.10)continue
        const slope=onBed?q[bed]*(profile(x+.001,hit)-profile(x-.001,hit))/.002:0
        const normal=c.jy
        normal[bed]=-scale
        add(normal,c.jx,-slope)
        contacts.push({normal,tangent:c.jx,gap})
      }
    }
    // The sheet is a light damped spring. Each normal impulse acts on it
    // and the athlete together. Implicit damping keeps the wrists stable.
    const stiffness=this.terrain?.stiffness??98,damping=q[bed]>0?9:2.6
    mass[bed][bed]=.17+dt*(damping+dt*stiffness)
    force[bed]=-stiffness*q[bed]-(damping+dt*stiffness)*v[bed]
    const stops=[]
    const relaxed=this.relaxedAt!==null
    // Once a rigid surface takes the impact, release the reach and let
    // the limbs yield to their momentum and contact forces.
    const reach=relaxed?0:this.reach*clamp(1-this.t/.55,0,1)
    for(const [i,min,max,rest,k,d] of hinges){
      const parent=links[i-hips][0],a=q[i]-q[parent]
      const brace=i===arm?1.5*reach:i===forearm?.55*reach:0
      const stiffness=relaxed&&i>=thigh?k*.35:k
      const b=d+(stiffness+brace)*dt+brace*.09
      const torque=stiffness*(rad*rest-a)+brace*(rad*(i===arm?155:85)-a)-b*(v[i]-v[parent])
      force[i]+=torque;force[parent]-=torque
      mass[i][i]+=dt*b;mass[parent][parent]+=dt*b;mass[i][parent]-=dt*b
      const nearMin=a<min*rad+.19
      if(nearMin||a>max*rad-.19){
        const j=vector()
        j[i]=nearMin?1:-1;j[parent]=-j[i]
        stops.push({j,gap:nearMin?a-min*rad:max*rad-a})
      }
    }
    const solve=factor(mass)
    add(v,solve(force),dt)
    const constraints=[]
    function constrain(j,gap,normal=null){
      const delta=solve(j)
      const target=clamp(-gap*(gap<0?.25:1)/dt,-25,2)
      const row={j,delta,target,scale:1/dot(j,delta),impulse:0,normal}
      constraints.push(row)
      return row
    }
    for(const {j,gap} of stops)constrain(j,gap)
    for(const {normal,tangent,gap,wing} of contacts){
      const push=constrain(normal,gap)
      if(wing)push.wing=true
      constrain(tangent,0,push)
    }
    // Project the impulses onto the allowed hinge motion and Coulomb
    // friction bounds. The sheet can push a limb but cannot pull it down.
    for(let pass=0;pass<12;pass++)for(const row of constraints){
      const {j,delta,target,scale,impulse,normal}=row
      const limit=normal?normal.impulse*.5:0
      const desired=impulse+(target-dot(j,v))*scale
      row.impulse=normal?clamp(desired,-limit,limit):Math.max(0,desired)
      add(v,delta,row.impulse-impulse)
    }
    if(!relaxed&&this.safetyPlatforms&&constraints.some(row=>row.wing&&row.impulse>0))this.relaxedAt=this.t
    this.t+=dt
    // Dissipate the last small oscillations and put a resting body to
    // sleep. No time or energy is passed back into the scored jump.
    const drag=this.terrain?.rigidContact&&!contacts.length?1:Math.exp(-dt*(.12+Math.max(0,this.t-1.1)*3))
    for(let i=0;i<N;i++){
      v[i]=clamp(v[i]*drag,-32,32)
      q[i]+=dt*v[i]
    }
    q[bed]=clamp(q[bed],this.terrain?.low??-1.04,.13)
    this.body=skeleton(q,v)
    const slow=v.every((w,i)=>Math.abs(w)<(i<hips||i===bed?.08:.24))
    this.quiet=slow?this.quiet+dt:0
    this.settled=this.quiet>.16
  }
  readPose(){
    const {q,sign,initial:p}=this
    const u=clamp(this.t/.22,0,1),loose=u*u*(3-2*u)
    this.x=this.body.x*sign;this.y=this.body.y
    this.depth=-q[bed]
    this.yaw=this.startYaw+loose*(Math.round(this.startYaw/Math.PI)*Math.PI-this.startYaw)
    this.angle=sign*(q[hips]+p.lean*rad*(1-loose))
    const pose=this.pose={}
    for(const key in p)pose[key]=p[key]*(1-loose)
    pose.spread+=loose*10
    if(this.relaxedAt!==null){
      // The contacts solve in the flip plane. Let the shoulders and hips
      // relax sideways as the articulated body settles.
      const u=clamp((this.t-this.relaxedAt)/.16,0,1)
      pose.ragdoll=u*u*(3-2*u)
      pose.spread+=22*pose.ragdoll
      pose.hipSide=(pose.hipSide??0)+13*pose.ragdoll
    }
    const bend=(a,b)=>(q[a]-q[b])/rad
    Object.assign(pose,{lumbar:bend(hips,low),middle:bend(low,mid),chest:bend(mid,chest),
      neck:bend(chest,head),hip:bend(thigh,hips)-pose.lean,knee:bend(thigh,shin),
      ankle:bend(shin,foot),shoulder:bend(arm,chest),elbow:bend(forearm,arm),wrist:bend(hand,forearm)})
  }
}

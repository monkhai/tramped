// Coordinates are metres above the runway. Angles in degrees, rightward flips negative.
export const step=1/120
export const start=-8.6, lip=-2.5, joint=-.65, end=1.25, mat=1.38
export const bed=x=>.82+.22*Math.min(0,x-joint)
export const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
const nearest=(n,unit)=>Math.round(n/unit)*unit
export function hurdleX(x,speed){
  // Solve the descending intersection with the inclined bed.
  const v=speed*.8,b=3.65-.22*v
  const disc=b*b-19.62*(.82+.22*(x-joint))
  return disc<0?Infinity:x+v*(b+Math.sqrt(disc))/9.81
}
export class Pass{
  constructor(spotter=false){
    Object.assign(this,{spotter,phase:'ready',x:start,y:0,v:0,t:0,angle:0,yaw:0,twist:0,
      depth:0,shape:'straight',direction:0,completed:[],open:false,quality:1})
  }
  change(phase){this.phase=phase;this.t=0}
  run(){if(this.phase==='ready')this.change('run')}
  release(){
    if(this.phase!=='run')return
    this.target=hurdleX(this.x,this.v)
    this.v*=.8
    this.vy=3.65
    this.change('hurdle')
  }
  tapTwist(){
    if(this.phase==='flight'&&this.twist-this.yaw<360)this.twist+=180
  }
  finish(message,ok=false){
    this.ok=ok
    this.message=message
    this.change('result')
  }
  contact(next){
    this.next=next
    this.y=bed(this.x)
    this.angle=nearest(this.angle,360)
    this.yaw=nearest(this.yaw,180)
    this.twist=this.yaw
    this.shape='straight'
    this.change('bed')
  }
  launch(){
    this.leg=this.next
    const mount=this.leg==='Mount', dismount=this.leg==='Dismount'
    this.vy=(dismount?7.6:6.45)*(.85+.15*this.quality)
    const dx=dismount?4.35:mount?.28-this.x:0
    // Aim the rebound toward the next zone. A tilted touchdown carries through.
    const dy=dismount?.31-this.y:.82-this.y
    const duration=(this.vy+Math.sqrt(this.vy**2-19.62*dy))/9.81
    this.v=dx/duration+(this.drift||0)
    this.baseYaw=this.yaw
    this.angle=0
    this.direction=0
    this.goal=0
    this.open=false
    this.change('flight')
  }
  land(){
    const dismount=this.leg==='Dismount'
    const lean=this.angle-nearest(this.angle,360)
    const turns=Math.abs(nearest(this.angle,360)/360)
    const halves=Math.round((this.yaw-this.baseYaw)/180)
    const error=Math.abs(this.yaw-nearest(this.yaw,180))
    if(dismount&&(this.x<mat||this.x>7.38))return this.finish('Missed the mat')
    if(!dismount&&(this.x<joint+.11||this.x>end-.12))return this.finish('Missed the flat bed')
    if(Math.abs(lean)>32)return this.finish('Off axis · '+Math.round(Math.abs(lean))+'° from upright')
    if(error>32)return this.finish('Twist unfinished')
    if(this.shape==='pike'||this.shape==='tuck'||this.shape==='puck')return this.finish('Open earlier')
    this.completed.push({leg:this.leg,turns,halves})
    this.drift=-lean*.019
    this.quality*=1-Math.abs(lean)*.009
    if(dismount){
      this.y=.31
      this.angle=nearest(this.angle,360)
      this.yaw=nearest(this.yaw,180)
      const center=Math.abs(this.x-4.38)<.72
      this.finish(!center?'Landed outside center':Math.abs(lean)>13?'Small step':'Stuck it',true)
    }else this.contact(this.spotter&&this.leg==='Mount'?'Spotter':'Dismount')
  }
  tick(k){
    const dt=step
    this.t+=dt
    switch(this.phase){
      case 'run':
        this.v=Math.min(4.8,this.v+5.6*dt)
        this.x+=this.v*dt
        if(this.x>=lip-.2)this.finish('Release Space earlier')
        break
      case 'hurdle':
        this.x+=this.v*dt
        this.y+=dt*(this.vy-4.905*dt)
        this.vy-=9.81*dt
        if(this.vy<0&&this.y<=bed(this.x)){
          if(this.target<lip+.09||this.x<lip+.08){
            if(this.y<=0){this.y=0;this.finish('Hold Space longer')}
          }else if(this.target>joint-.11||this.x>joint-.1)this.finish('Release Space earlier')
          else{
            this.quality=1-Math.abs(this.x+1.66)*.23
            this.contact('Mount')
          }
        }
        break
      case 'bed':{
        const u=Math.min(1,this.t/.19)
        this.depth=.32*Math.sin(Math.PI*u)
        this.y=bed(this.x)-this.depth
        if(u===1)this.launch()
        break
      }
      case 'flight':{
        this.x+=this.v*dt
        this.y+=dt*(this.vy-4.905*dt)
        this.vy-=9.81*dt
        const entry=this.spotter&&this.leg==='Mount'
        const dir=entry?0:Number(k.ArrowLeft||false)-Number(k.ArrowRight||false)
        if(!this.direction&&dir&&this.t<.45)this.direction=dir
        if(entry)this.twist=this.yaw
        const twisting=this.yaw<this.twist
        this.yaw=Math.min(this.twist,this.yaw+dt*540)
        // Holding a direction links flips. Releasing commits to a whole turn.
        const progress=Math.abs(this.angle)
        if(dir===this.direction&&dir&&progress>=this.goal-40)this.goal+=360
        const remaining=this.goal-progress
        const opening=this.vy<0&&this.y<(this.leg==='Dismount'?.31:.82)+.76
        this.open=opening||remaining<60&&!dir
        this.shape=entry||this.open||k.KeyF?'straight':k.KeyS?(twisting?'puck':'tuck'):k.KeyD&&!twisting?'pike':'straight'
        const speed={straight:343,tuck:650,pike:555,puck:515}[this.shape]
        this.angle+=this.direction*Math.min(remaining,dt*speed)
        const floor=this.leg==='Dismount'?.31:.82
        if(this.vy<0&&this.y<=floor){this.y=floor;this.land()}
        break
      }
    }
  }
}

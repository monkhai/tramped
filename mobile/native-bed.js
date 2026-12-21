import {SpringBed} from '../web/spring-bed.js'

// Preserve the game graph and fixed tick. Transfer its constants only once.
function prepare(b){
  const grid=b.grid, springs=grid.springs, node=grid.nodes[0], o=b.world.o
  const d=b.packed=new Float64Array(840+11*springs.length)
  d[1]=springs.length;d[4]=node.mass;d.set(node.inertia,5)
  d.set([grid.bx/2,grid.by/2,grid.bz/2,grid.joints[0].limit,o.contactMargin,o.contactRestitution,o.contactSoftness],16)
  for(let i=0;i<springs.length;i++){
    const s=springs[i]
    d.set([s.A.index,s.B?.index??-1,...s.offA,...(s.offB??s.anchor),s.L0,s.k,s.c],840+11*i)
  }
  for(let i=0;i<60;i++){
    const n=grid.nodes[i],k=47+13*i
    d.set(n.pos,k);d.set(n.vel,k+3);d.set(n.omega,k+6);d.set(n.q,k+9)
  }
  b.state=d.subarray(0,840)
  b.cursor=0
  b.history=Array.from({length:32},()=>makeSlot(b.options))
  return d
}
export function nativeAdvance(dt,angle,rate,locked,rebound=false){
  const d=this.packed??prepare(this),a=this.athlete,k=827
  d[0]=dt;d[2]=locked;d[3]=!locked&&a.vel[1]>0
  d.set(a.inertia,8);d.set(this.form,11)
  d.set(a.pos,k);d.set(a.vel,k+3);d.set(a.omega,k+6)
  d[k+8]=locked?0:rate;d[k+9]=Math.cos(angle/2);d[k+10]=d[k+11]=0;d[k+12]=Math.sin(angle/2)
  globalThis.arenaStep(d)
  for(let i=0;i<3;i++){a.pos[i]=d[k+i];a.vel[i]=d[k+3+i];a.omega[i]=d[k+6+i]}
  for(let i=0;i<4;i++)a.q[i]=d[k+9+i]
  for(let i=0;i<60;i++)this.surface.heights[i]=d[48+13*i]-1.3
  return rebound&&a.vel[1]>0?d[24]>=a.mass*9.8*dt:d[23]>0
}
// Restart is a hard input-clock boundary. Preserve the pristine dynamic
// values while reusing the unchanged graph, history slots and spring data.
// A new configuration still constructs its own reference bed.
export function startBed(previous,options={}){
  if(previous?.initial&&previous.options.progressive===options.progressive&&
     previous.options.unload===options.unload){
    previous.cursor=0
    return restore(previous,previous.initial)
  }
  const b=new SpringBed(options)
  prepare(b)
  b.initial=b.state.slice()
  snapshot(b,b.initial)
  return b
}
function snapshot(b,snap){
  const a=b.athlete
  snap.set(b.state)
  snap.set(a.pos,827);snap.set(a.vel,830);snap.set(a.omega,833);snap.set(a.q,836)
  snap.set(b.form,11);snap.set(a.inertia,8)
}
function restore(next,snap){
  const p=next.packed
  p.set(snap)
  const b=next.athlete
  for(let i=0;i<3;i++){b.pos[i]=p[827+i];b.vel[i]=p[830+i];b.omega[i]=p[833+i];b.inertia[i]=p[8+i]}
  for(let i=0;i<4;i++)b.q[i]=p[836+i]
  for(let i=0;i<5;i++)next.form[i]=p[11+i]
  for(let i=0;i<60;i++)next.surface.heights[i]=p[48+13*i]-1.3
  return next
}
function makeSlot(options){
  const snap=new Float64Array(840)
  return {snap,restore:()=>restore(startBed(null,options),snap)}
}
export function useNativeBed(){
  SpringBed.prototype.advance=nativeAdvance
  SpringBed.prototype.checkpoint=function(){
    if(!this.packed)prepare(this)
    const slot=this.history[this.cursor++%32]
    snapshot(this,slot.snap)
    return slot.restore
  }
}

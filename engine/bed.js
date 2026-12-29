// Packet shared by iOS and WebAssembly. All distances are in metres.
//  0..24   step, inertia, shape, contact settings and contact results
// 25..29   node count, spring scale, progressive tension, pad height and margin
// 47..826  up to 60 nodes, each with position, velocity, angular velocity and q
// 827..839 athlete, in the same format as a node
// 840..    immutable spring connections, local offsets and coefficients
const nodes=47,stride=13,player=nodes+60*stride,springs=player+stride
const properties=['pos','vel','omega','q']
const supported=new Set(['unload','progressive','contactMargin','contactRestitution','contactSoftness','springScale'])
let active=null

// Select the engine for new beds only. A replay captures its own engine.
// The mobile build reserves checkpoint slots when the bed is created.
// A frame keeps its own slot until it leaves the replay window.
export function setBedKernel(step,{historySlots=0,bindBed}={}){
  if(step!=null&&typeof step!=='function')throw new TypeError('Expected a spring step function')
  const previous=active
  active=step?{step,historySlots,bindBed}:null
  return ()=>{active=previous}
}

export function bedSolver(bed,kernel=active,pad){
  if(!kernel)return null
  const {grid,options}=bed
  if(grid.nX!==10||grid.nZ!==(pad?4:6)||grid.springs.length>=400)return null
  if(Object.keys(options).some(k=>!supported.has(k)&&!(pad&&k==='fabric')))return null
  return new Solver(bed,kernel,pad)
}

function writeBody(d,k,body){
  d.set(body.pos,k);d.set(body.vel,k+3);d.set(body.omega,k+6);d.set(body.q,k+9)
}
function writeAthlete(d,b){
  d.set(b.athlete.inertia,8);d.set(b.form,11)
  d[26]=b.grid.springScale
  writeBody(d,player,b.athlete)
}

// These two pure encoders also let the native parity check submit a fresh
// reference state for every tick without changing the reference simulation.
export function encodeBed(b,pad,packet){
  const grid=b.grid,node=grid.nodes[0],o=b.world.o
  const d=packet??new Float64Array(springs+11*grid.springs.length)
  d[1]=grid.springs.length;d[4]=node.mass;d.set(node.inertia,5)
  d.set([grid.bx/2,grid.by/2,grid.bz/2,grid.joints[0].limit,o.contactMargin,o.contactRestitution,o.contactSoftness],16)
  d.set([grid.nodes.length,grid.springScale,!!b.options.progressive,pad?.height??0,pad?.margin??0],25)
  for(let i=0;i<grid.springs.length;i++){
    const s=grid.springs[i]
    d.set([s.A.index,s.B?.index??-1,...s.offA,...(s.offB??s.anchor),s.L0,s.k,s.c],springs+11*i)
  }
  for(const n of grid.nodes)writeBody(d,nodes+stride*n.index,n)
  writeAthlete(d,b)
  return d
}
export function encodeStep(d,b,dt,angle,rate,locked){
  const a=b.athlete,k=player
  d[0]=dt;d[2]=!!locked;d[3]=!!b.options.unload&&!locked&&a.vel[1]>0
  // DMT selects tension at impact. The packet, including a late-input
  // checkpoint made at that boundary, must carry the current value.
  d[26]=b.grid.springScale
  d.set(a.inertia,8);d.set(b.form,11)
  d.set(a.pos,k);d.set(a.vel,k+3);d.set(a.omega,k+6)
  d[k+8]=locked?0:rate
  d[k+9]=Math.cos(angle/2);d[k+12]=Math.sin(angle/2)
  // Axis [0,0,1] multiplied by the sine retains -0 on backward turns.
  d[k+10]=d[k+11]=0*d[k+12]
}

function slot(Bed,options,kernel){
  const snap=new Float64Array(springs)
  return {snap,restore:()=>new Bed(options,kernel).solver.restore(snap)}
}

class Solver {
  constructor(bed,kernel,pad){
    this.bed=bed
    this.kernel=kernel
    const job=kernel.bindBed?.(springs+11*bed.grid.springs.length)
    const d=this.packet=encodeBed(bed,pad,job?.data)
    this.step=job?.run??kernel.step
    // Node views keep height queries and diagnostics in sync without
    // copying hundreds of numbers on every substep. Even when Wasm uses
    // scratch memory, the packet stays with this particular bed.
    for(const n of bed.grid.nodes){
      const start=nodes+n.index*stride
      for(let i=0;i<4;i++)n[properties[i]]=d.subarray(start+i*3,start+(i===3?stride:(i+1)*3))
    }
    this.state=d.subarray(0,springs)
    this.initial=this.state.slice()
    this.rest=this.initial.subarray(nodes,player)
    this.history=Array.from({length:kernel.historySlots},()=>slot(bed.constructor,bed.options,kernel))
  }
  advance(dt,angle,rate,locked,rebound){
    const b=this.bed,d=this.packet,a=b.athlete
    encodeStep(d,b,dt,angle,rate,locked)
    this.step(d)
    this.publish()
    return b.options.unload&&rebound&&a.vel[1]>0?d[24]>=a.mass*9.8*dt:d[23]>0
  }
  publish(){
    const b=this.bed,a=b.athlete,d=this.packet
    for(let i=0;i<3;i++){
      a.pos[i]=d[player+i];a.vel[i]=d[player+3+i];a.omega[i]=d[player+6+i]
    }
    for(let i=0;i<4;i++)a.q[i]=d[player+9+i]
    b.readSurface()
  }
  restoreNodes(){
    this.packet.set(this.rest,nodes)
  }
  checkpoint(storage){
    const {history,bed}=this
    // A clock frame owns its storage until the release window expires.
    // Independent callers still get a fresh immutable snapshot.
    let entry
    if(storage){
      if(storage.owner!==this){
        storage.owner=this
        storage.slot=history.pop()??slot(bed.constructor,bed.options,this.kernel)
      }
      entry=storage.slot
    }else entry=slot(bed.constructor,bed.options,this.kernel)
    entry.snap.set(this.state)
    // The flight controller can change momentum or shape between steps.
    writeAthlete(entry.snap,bed)
    return entry.restore
  }
  restore(snap){
    this.state.set(snap)
    const b=this.bed
    b.grid.springScale=snap[26]
    for(let i=0;i<3;i++)b.athlete.inertia[i]=snap[8+i]
    for(let i=0;i<5;i++)b.form[i]=snap[11+i]
    this.publish()
    return b
  }
  restart(options){
    const old=this.bed.options
    if(this.kernel!==active||Object.keys(old).length!==Object.keys(options).length||
       Object.keys(old).some(key=>old[key]!==options[key]))return null
    return this.restore(this.initial)
  }
}

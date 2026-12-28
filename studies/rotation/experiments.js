import {defaults} from './solve.js'
import {clamp,poses} from './motion.js'

const names=Object.keys(poses)
export const labels={
  push:'Push start',close:'First shape start',first:'First shape',middle:'Second shape',last:'Final shape',
  change:'Change after toe-off',duration:'Transition time',depth:'Fold depth',hold:'Middle hold',
  arms:'Arm action',sweep:'Arm sweep',drop:'Previous height',travel:'Horizontal speed',
  lean:'Entry lean',incoming:'Incoming momentum'
}
const actions={rest:'Natural',sweep:'Tilt',wrap:'Tilt + wrap'}
export function pretty(k,v) {
  if(choices[k])return v==='hold'?'Keep pose':actions[v]||title(v)
  const unit=ranges[k][3]
  return String(v)+(['%','°'].includes(unit)?'':' ')+unit
}
export const choices={
  first:names, middle:[...names,'hold'], last:[...names,'hold'],
  arms:['rest','sweep','wrap']
}
// Each group starts from a feet-first example arrival. Large incoming
// momentum requires a different attitude to stay on the feet. The two
// sliders then vary each quantity independently around that example.
export const arrivals={
  quiet:{name:'Upright',incoming:0,lean:-.75},
  front:{name:'Front',incoming:60,lean:-18.7},
  back:{name:'Back',incoming:-60,lean:18.25}
}
export const arrival=h=>h>30?'front':h< -30?'back':'quiet'
export function limits(k,h){
  const [min,max,step,unit]=ranges[k]
  const example=arrivals[arrival(h)]
  const offset=(k==='lean'||k==='incoming')?example[k]-arrivals.quiet[k]:0
  return [min+offset,max+offset,step,unit]
}
// Min, max, visible increment and unit.
export const ranges={
  push:[105,170,1,'ms'],close:[160,490,5,'ms'],drop:[2.5,5.5,.05,'m'],
  travel:[-.05,.35,.01,'m/s'],lean:[-1.5,0,.05,'°'],incoming:[-2,2,.1,'kg·m²/s'],
  change:[100,1550,5,'ms'],duration:[150,360,5,'ms'],depth:[50,100,1,'%'],
  hold:[0,1350,5,'ms'],sweep:[-80,80,1,'°']
}
export const minHold=arms=>({rest:0,sweep:300,wrap:840})[arms]

export const experiments={
  takeoff:{title:'Takeoff',time:380,group:'takeoff',plot:'momentum',
    shared:{depth:80,change:750,last:'hold'},trial:{push:145}},
  shape:{title:'Shape change',time:970,group:'shape',plot:'rate',
    shared:{first:'straight',depth:80,last:'straight',middle:'pike'},base:{middle:'hold'}},
  twist:{title:'Twist',time:1050,group:'twist',plot:'turns',
    shared:{arms:'sweep',hold:805,depth:80},base:{sweep:0}},
  depth:{title:'Fold depth',time:510,group:'shape',plot:'rate',
    // Fixed after the first-clip fit. Keep links and experiments stable
    // if more footage is added to the evidence table later.
    shared:{push:116,change:750,last:'hold'},trial:{depth:80}}
}

export function settings(raw={}) {
  const o={...defaults}
  const h=Number.isFinite(+raw.incoming)?+raw.incoming:0
  o.lean=arrivals[arrival(h)].lean
  for(const [k,values] of Object.entries(choices))if(values.includes(raw[k]))o[k]=raw[k]
  for(const k of Object.keys(ranges)){
    const [a,b,step]=limits(k,h)
    if(raw[k]==null||raw[k]===''||!Number.isFinite(+raw[k]))continue
    o[k]=Number(clamp(Math.round(+raw[k]/step)*step,a,b).toFixed(3))
  }
  if(o.middle==='hold')o.arms='rest'
  o.hold=Math.max(minHold(o.arms),o.hold)
  return o
}

export function preset(id) {
  const {shared,base,trial}=experiments[id]
  return [settings({...shared,...base}),settings({...shared,...trial})]
}

// A copied link records both complete attempts, even after pinning a new
// baseline. Ignore unknown fields and never treat URL values as markup.
export function comparisonUrl(url,{id,pair,plot,time,view,speed,zoom}) {
  const u=new URL(url)
  const query=new URLSearchParams({v:'1',id,plot,time:String(Math.round(time)),view,speed:String(speed)})
  if(zoom)query.set('zoom','bed')
  pair.forEach((o,i)=>{
    for(const [key,value] of Object.entries(settings(o)))query.set((i?'b.':'a.')+key,value)
  })
  u.hash=query.toString()
  return u.href
}

export function comparison(url,plots) {
  const p=new URLSearchParams(new URL(url).hash.slice(1))
  const id=Object.hasOwn(experiments,p.get('id'))?p.get('id'):'shape'
  const info=experiments[id]
  const pair=preset(id)
  if(p.get('v')==='1'){
    for(const [i,prefix] of ['a.','b.'].entries()){
      const data={...pair[i]}
      for(const k of Object.keys(data))if(p.has(prefix+k))data[k]=p.get(prefix+k)
      pair[i]=settings(data)
    }
  }
  const speed=Number(p.get('speed'))
  return {id,pair,zoom:p.get('zoom')==='bed',plot:plots.includes(p.get('plot'))?p.get('plot'):info.plot,
    view:p.get('view')==='side'||(!p.has('view')&&p.get('plot')==='torsoRate')?'side':'angle',
    time:p.has('time')&&Number.isFinite(+p.get('time'))?+p.get('time'):info.time,
    speed:[.25,.5,1].includes(speed)?speed:.5}
}

export const title=s=>s[0].toUpperCase()+s.slice(1)
export function description(o) {
  const entry=title(o.first)
  if(o.middle==='hold')return entry
  const motion=o.arms==='rest'?'':o.arms==='wrap'?' · Wrap':o.sweep===0?' · Wide':' · Tilt'
  return [entry,title(o.middle)+motion,...(o.last==='hold'?[]:[title(o.last)])].join(' → ')
}

export function phase(run,ms) {
  const {o,bottom,launch,end,frames}=run
  if(ms<frames[0].ms)return 'Waiting'
  if(ms>=end.ms)return 'First contact'
  if(ms<bottom.ms)return 'Loading'
  if(ms<0)return 'Rebound'
  if(ms<o.change || o.middle==='hold')
    return ms+launch.t*1000<o.close+o.duration?'Takeoff':title(o.first)
  const t=ms-o.change-o.duration
  if(t<0)return 'To '+o.middle
  if(t<o.hold){
    if(o.arms!=='rest')return o.arms==='wrap'?'Arm wrap':!o.sweep?'Arms wide':'Arm sweep'
    return title(o.middle)
  }
  if(o.last==='hold')return title(o.middle)
  return t<o.hold+o.duration?'To '+o.last:title(o.last)
}

const round=x=>Number(x.toFixed(6))
export function csv(runs){
  const keys=Object.keys(defaults)
  const rows=[['trial','from_toe_off_ms','from_touch_ms','stage','com_x_m','com_y_m','com_z_m',
    'vx_m_s','vy_m_s','bed_depth_m','normal_avg_N','shear_avg_N','torque_z_avg_Nm',
    'forward_H_kg_m2_s','I_zz_kg_m2','flip_deg','flip_deg_s','torso_side_deg_s','twist_rev','twist_rev_s',
    'tilt_deg','hip_deg','knee_deg','ankle_deg','shoulder_deg','spread_deg','elbow_deg',
    'arm_sweep_deg','qx','qy','qz','qw',...keys.map(k=>'input_'+k)]]
  for(const [i,run] of runs.entries()){
    for(const f of run.frames)rows.push([i?'B':'A',f.ms,f.t*1000,phase(run,f.ms),...f.center.toArray(),
      f.velocity.x,f.velocity.y,f.depth,f.force,f.shear,f.torque,f.momentum,f.inertia,f.flip,f.rate,f.torsoRate,
      f.twist,f.turns,f.tilt,f.shape.pose.hip,f.shape.pose.knee,f.shape.pose.ankle,f.shape.pose.shoulder,
      f.shape.pose.spread,f.shape.pose.elbow,f.shape.pose.sweep??0,
      ...f.q.toArray(),...keys.map(k=>run.o[k])])
  }
  return rows.map(row=>row.map(v=>typeof v==='number'?round(v):v).join(',')).join('\n')+'\n'
}

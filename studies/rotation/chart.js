import {clamp} from './motion.js'

export const metrics={
  rate:['Flip speed','°/s',0],
  torsoRate:['Torso speed · side','°/s',0],
  flip:['Total flip','°',0],
  turns:['Twist speed',' rev/s',2],
  twist:['Total twist',' rev',2],
  tilt:['Tilt','°',1],
  height:['Height from toe-off',' m',2],
  momentum:['Angular momentum',' kg·m²/s',1],
  inertia:['Moment of inertia',' kg·m²',2],
  force:['Bed force',' N',0],
  forwardTorque:['Bed torque',' N·m',0],
  depth:['Bed depth',' m',2]
}
const format=(v,d=0)=>Number(v.toFixed(d))===0?'0':v.toFixed(d).replace('-','−')
const palette=['#047779','#df5521']

export function chart(svg,seek,pointer,values) {
  function draw(runs,k,zoom) {
    const {clientWidth:w,clientHeight:h}=svg.parentElement
    if(w<100||h<40)return ()=>{}
    const start=Math.floor(Math.min(...runs.map(r=>r.frames[0].ms)))
    const end=zoom?150:Math.ceil(Math.max(...runs.map(r=>r.end.ms)))
    const series=runs.map(r=>zoom?r.frames.filter(f=>f.ms<=end+1e-6):r.frames)
    const data=series.flatMap(frames=>frames.map(f=>f[k])).filter(Number.isFinite)
    const lo=Math.min(...data,0),hi=Math.max(...data,0)
    const rough=hi-lo<1e-6 ? .5 : (hi-lo)/3
    const power=10**Math.floor(Math.log10(rough))
    const step=power*[1,2,2.5,5,10].find(x=>x*power>=rough)
    const low=lo< -1e-6?Math.floor(lo/step)*step:0
    const high=hi>1e-6?Math.ceil(hi/step)*step:low<0?0:step
    const ticks=Math.round((high-low)/step)
    const decimals=Math.max(0,-Math.floor(Math.log10(step)))+Number(!Number.isInteger(step*10**Math.max(0,-Math.floor(Math.log10(step)))))
    const left=8+Math.max(format(low,decimals).length,format(high,decimals).length,3)*6
    const width=w-left-16,top=12,height=h-35
    const x=t=>left+(t-start)/(end-start)*width
    const y=v=>top+(high-v)*height/(high-low)
    const text=(a,b,s,anchor='middle')=>`<text x="${a}" y="${b}" fill="#526672" text-anchor="${anchor}">${s}</text>`
    const line=(x1,y1,x2,y2,c)=>`<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${c}"/>`
    const paths=[`<rect x="${left}" y="${top}" width="${x(0)-left}" height="${height}" fill="#eef2f4"/>`]
    for(let i=0;i<=ticks;i++){
      const v=low+i*step,b=y(v)
      paths.push(text(left-5,b+3,format(v,decimals),'end'))
      paths.push(line(left,b,left+width,b,Math.abs(v)<1e-6?'#becdd3':'#e3e9eb'))
    }
    paths.push(line(x(0),top,x(0),top+height,'#96aab5'),text(x(0),h-5,'Toe-off'))
    if(zoom){
      for(let t=-300;t<=100;t+=100)if(t>=start&&t)paths.push(text(x(t),h-5,format(t)+'ms'))
      const b=runs[1], origin=b.frames[0].ms
      const events=[[origin+b.o.push,'Push B'],[origin+b.o.close,'Shape B']]
      let last=-100
      for(const [ms,name] of events)if(ms<=end){
        const at=x(ms)
        paths.push(`<path stroke="#b84a23" opacity=".66" stroke-dasharray="3 3" d="M${at} ${top}V${top+height}"/>`)
        if(at-last>50)paths.push(text(at,top-3,name,at+26>w?'end':'middle'))
        last=at
      }
    }else{
      for(let t=500;t<=end;t+=500)paths.push(text(x(t),h-5,format(t/1000,1)+'s'))
    }
    // Draw the dashed reference last so two coincident traces stay visible.
    for(const i of [1,0]){
      const path=series[i].map((f,j,frames)=>{
        if(f[k]==null)return ''
        return (frames[j-1]?.[k]==null?'M':'L')+x(f.ms).toFixed(2)+' '+y(f[k]).toFixed(2)
      }).join('')
      paths.push(`<path d="${path}" stroke="${palette[i]}" fill="none" stroke-width="2.2"
        stroke-linejoin="round" stroke-dasharray="${i?'none':'6 4'}"/>`)
    }
    svg.innerHTML=paths.join('')
    seek.min=start
    seek.max=end
    seek.style.left=left+'px'
    seek.style.width=width+'px'
    pointer.style.top=top+'px'
    pointer.style.height=height+'px'
    const [,unit,precision]=metrics[k]
    return (samples,t)=>{
      seek.value=t
      seek.setAttribute('aria-valuetext',format(t)+' ms from toe-off')
      pointer.style.left=x(t)+'px'
      samples.forEach((sample,i)=>{
        const on=sample[k]!=null && t>=runs[i].frames[0].ms-1 && t<=runs[i].end.ms+1
        const dot=pointer.children[i]
        dot.hidden=!on
        if(on)dot.style.top=clamp(y(sample[k])-top,0,height)+'px'
        values.children[i].textContent=on?format(sample[k],precision)+unit:'—'
      })
    }
  }
  for(const x of ['A','B'])values.insertAdjacentHTML('beforeend','<span class="val" aria-label="'+x+'"></span>')
  return draw
}

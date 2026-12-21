import {runPhase,runSpeed} from './approach.js'
import {clamp} from './course.js'

// Short original impact sounds. Synthesize each one once, on opt-in, so no
// network, audio permission or decode work is needed during a pass.
const sounds=['step','plant','spring','foam','fall']
const tau=2*Math.PI
export function sample(kind,rate){
  const step=kind==='step',spring=kind==='spring',bed=kind==='plant'
  const length=step?.32:bed||spring?.6:.48
  const data=new Float32Array(Math.ceil(rate*length))
  let seed=42+sounds.indexOf(kind),low=0,mid=0,fine=0,peak=0
  const filter=f=>1-Math.exp(-tau*f/rate)
  const bass=filter(140),cloth=filter(760),high=filter(4800)
  const decay=step?42:bed?27:19
  const base=step?86:bed?71:kind==='fall'?56:48
  const over=step?95:bed?79:45
  for(let i=0;i<data.length;i++){
    const t=i/rate
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const noise=seed/2147483648-1
    low+=bass*(noise-low)
    mid+=cloth*(noise-mid)
    fine+=high*(noise-fine)
    const attack=1-Math.exp(-t*1050)
    const thud=Math.sin(tau*(base*t+over*(1-Math.exp(-t*68))/68))
    const contact=.46*thud+.085*Math.sin(tau*base*2.16*t)+low*4.9
    const snap=(fine-mid)*Math.exp(-t*(step?125:68))
    const brush=(mid-low)*Math.exp(-t*(step?42:20))
    let signal=(spring?.13:.9)*contact*Math.exp(-t*decay)+.38*snap+1.26*brush
    // Softer secondary contact of the sole and the vinyl cover.
    const tail=Math.max(0,t-(step?.026:.043))
    signal+=(1-Math.exp(-tail*320))*Math.exp(-tail*(step?58:26))*
      ((fine-mid)*(step?.12:.19)+(mid-low)*.41+.95*low)
    if(bed||spring){
      const pitch=spring?1.17:1
      // A damped wire note and a quieter pair of high, inharmonic modes.
      const phase=tau*pitch*(t+.0035*(1-Math.exp(-t*57)))
      signal+=(spring?.078:.049)*Math.exp(-t*8)*
        (Math.sin(phase*178)+.53*Math.sin(phase*293)+.21*Math.sin(phase*697))
      signal+=.14*(fine-mid)*Math.exp(-t*15)
    }
    const s=signal*attack*clamp((length-t)/.03)
    data[i]=s
    peak=Math.max(peak,Math.abs(s))
  }
  // A few early gym-wall reflections, kept quiet enough to preserve timing.
  for(const [delay,level] of [[.019,.14],[.037,.09],[.063,.065],[.101,.04]]){
    const lag=Math.floor(rate*delay)
    for(let i=data.length-1;i>=lag;i--)data[i]+=data[i-lag]*level
  }
  for(let i=0;i<data.length;i++)data[i]*=.74/peak*clamp((length-i/rate)/.03)
  return data
}

const stepIndex=x=>Math.floor(2*(runPhase(x)+.005))
// Trigger at a stride crossing or change of physical state. Scrubbing a
// timeline, resetting or dropping frames never queues a burst of old sounds.
export function impact(previous,s){
  if(!previous||s.total<=previous.total||s.total-previous.total>.15)return
  if(s.run&&previous.run){
    const i=stepIndex(s.x)
    if(i!==stepIndex(previous.x))return ['step',.22+.23*clamp(s.vx/runSpeed),i%2?.98:1.06]
  }
  if(previous.phase!==s.phase){
    if(s.phase==='hurdle')return ['step',.58,.9]
    if(s.phase==='bed')return ['plant',s.leg==='Mount'||s.leg==='Entry'?.72:.84,1]
    if(s.flight&&previous.phase==='bed')return ['spring',.21,s.v>6?1.06:.95]
    if(s.phase==='landed')return ['foam',.45+.49*s.landingLoad,1.15-.15*s.landingLoad]
    if(s.phase==='miss')return ['fall',.7,.93]
  }
  if(s.phase==='landed'&&s.footfalls>previous.footfalls)return ['step',.28+.1*s.landingLoad,.92]
}

export function gymSound(){
  let context,bank,master,enabled=false,previous=null
  function toggle(){
    if(!context){
      if(!window.AudioContext)return false
      context=new AudioContext({latencyHint:'interactive'})
      master=context.createGain()
      master.connect(context.destination)
      bank={}
      for(const name of sounds){
        const a=sample(name,context.sampleRate)
        const buffer=context.createBuffer(1,a.length,context.sampleRate)
        buffer.copyToChannel(a,0)
        bank[name]=buffer
      }
    }
    enabled=!enabled
    if(enabled&&context.state==='suspended')context.resume().catch(()=>{})
    master.gain.setTargetAtTime(enabled?.72:0,context.currentTime,.01)
    previous=null
    return enabled
  }
  function update(s,playing){
    if(!enabled)return
    const hit=playing&&impact(previous,s)
    previous=s
    if(!hit||context.state!=='running')return
    const [name,level,rate]=hit
    const voice=context.createBufferSource(),volume=context.createGain()
    voice.buffer=bank[name]
    voice.playbackRate.value=rate
    volume.gain.value=level
    voice.connect(volume).connect(master)
    voice.onended=()=>{voice.disconnect();volume.disconnect()}
    voice.start()
  }
  return {toggle,update}
}

import {sample} from '../dmt/sound.js'
import {runPhase,runSpeed} from '../dmt/approach.js'

const step=x=>Math.floor(2*(runPhase(x-10)+.005))
export function contact(previous,s){
  if(!previous||s.total<=previous.total||s.total-previous.total>.15)return
  if(s.phase==='run'&&previous.phase==='run'){
    const i=step(s.x)
    if(i!==step(previous.x))return ['step',.26+.17*s.vx/runSpeed,i%2?.96:1.04]
  }
  if(previous.phase!==s.phase){
    if(s.phase==='hurdle')return ['step',.55,.93]
    if(s.phase==='link'&&s.type==='roundoff')return ['step',.6,1.04]
    if(s.phase==='punch')return ['plant',.57+s.quality*.19,s.type==='whip'?1.18:1.08]
    if(s.phase==='salto')return ['spring',.12,.87]
    if(s.phase==='landed')return ['foam',.49+.36*s.landingLoad,1.09]
    if(s.phase==='miss')return ['fall',.7,.93]
  }
  if(s.support==='hands'&&previous.support!=='hands')return ['step',.61,1.49]
  if(s.footfalls>previous.footfalls)return ['step',.4,.92]
}
export function audio(){
  let context,bank,master,enabled=false,previous=null
  function toggle(){
    if(!context){
      if(!window.AudioContext)return false
      context=new AudioContext({latencyHint:'interactive'})
      master=context.createGain()
      master.connect(context.destination)
      bank={}
      for(const name of ['step','plant','spring','foam','fall']){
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
    const hit=playing&&contact(previous,s)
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

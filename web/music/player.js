// Use confirmed landings. The athlete crosses the same height twice in
// flight and a provisional contact can still turn into a miss.
export function arrangement({game,board,example}){
  if(board.ended||game.phase==='miss')return null
  const peak=game.lastLanding?.peak??0
  // The spring solver continues making very small passive hops at rest.
  if(!example&&!game.settings.auto){
    if(game.phase==='ready')return null
    if(game.lastLanding&&peak<.35&&!game.powered&&!game.keys.has('Space'))return null
  }
  const bass=peak>=2 ? 1 : 0
  const drums=peak>=4 ? 1 : peak>=3 ? .55 : 0
  const melody=board.chain>=2 ? 1 : board.chain ? .72 : 0
  return [1,bass,drums,melody]
}

export function practiceMusic(toggle,description){
  const key='tramped.music.v1'
  let context,worker,tracks,origin,beat,levels,fade
  function save(){
    try{localStorage.setItem(key,toggle.checked?'1':'0')}catch{/* Optional on file URLs. */}
  }
  function dispose(){
    clearTimeout(fade)
    if(worker){
      worker.onmessage=worker.onerror=null
      worker.terminate()
    }
    context?.close().catch(()=>{})
    context=worker=tracks=levels=fade=null
  }
  function unavailable(){
    dispose()
    toggle.checked=false
    toggle.disabled=true
    description.textContent='Music is unavailable in this browser.'
  }
  function install({data}){
    worker.terminate()
    worker=null
    try{
      beat=data.beat
      tracks=data.parts.map((samples,i)=>{
        const source=context.createBufferSource(),volume=context.createGain()
        // Firefox can snapshot the buffer when it is assigned to the source.
        const buffer=context.createBuffer(1,samples.length,data.rate)
        buffer.copyToChannel(samples,0)
        source.buffer=buffer
        source.loop=true
        volume.gain.value=levels?.[i]??0
        source.connect(volume).connect(context.destination)
        return {source,gain:volume.gain}
      })
      origin=context.currentTime+.025
      for(const track of tracks)track.source.start(origin)
    }catch{unavailable()}
  }
  function prepare(){
    if(context)return
    try{
      context=new AudioContext({latencyHint:'playback'})
      const url=URL.createObjectURL(new Blob([__MUSIC_WORKER__],{type:'text/javascript'}))
      try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      worker.onerror=event=>{event.preventDefault();unavailable()}
      worker.onmessage=install
    }catch{unavailable()}
  }
  function mix(next){
    if(tracks){
      const now=context.currentTime
      const eighth=beat/2
      const edge=origin+Math.ceil((now-origin)/eighth)*eighth
      // Ease in just before the next eighth note. No beat timer or
      // per-frame automation, even if rendering a frame takes a while.
      const at=next&&levels?Math.max(now,edge-.08):now
      for(const [i,{gain}] of tracks.entries()){
        if(levels&&next&&levels[i]===next[i])continue
        gain.cancelScheduledValues(now)
        gain.setTargetAtTime(next?.[i]??0,at,next ? .028 : .036)
      }
    }
    levels=next
  }
  function suspend(){
    fade=null
    context.suspend().catch(()=>{})
  }
  function pause(){
    if(!levels&&!fade)return
    clearTimeout(fade)
    mix(null)
    suspend()
  }
  function resume(){
    const active=context
    active.resume().catch(()=>{
      // Muting can close a context with a pending request to resume.
      if(active===context&&levels)unavailable()
    })
  }
  function update(run){
    if(!toggle.checked)return
    const next=arrangement(run)
    if(!next){
      if(!levels)return
      mix(null)
      fade=setTimeout(suspend,200)
      return
    }
    prepare()
    if(!context)return
    clearTimeout(fade)
    fade=null
    const start=!levels
    mix(next)
    if(start)resume()
  }
  if(!window.AudioContext||!window.Worker)unavailable()
  else{
    try{toggle.checked=localStorage.getItem(key)==='1'}catch{/* Start silent. */}
    toggle.onchange=()=>{
      if(toggle.checked){
        // A trusted tap can unlock audio while the pause menu is open.
        prepare()
        if(context)suspend()
      }else dispose()
      save()
    }
    // On touch devices a saved opt-in can first be unlocked on release.
    addEventListener('pointerup',()=>{if(levels&&context.state!=='running')resume()})
  }
  return {update,pause}
}
